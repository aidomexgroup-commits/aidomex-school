# Big Schools — Unified Online + Offline-First Architecture

Big Schools is one platform with one business-logic model and two execution environments:

- **Online (existing, preserved):** Cloudflare Worker (Hono + D1) backend and the React web client in `client/`.
- **Offline desktop:** React + Tauri shell in `src-tauri/` with a local SQLite database (`client/src/offline/`).
- **Synchronisation:** the existing Worker API gained `/api/sync/*` endpoints. There is no second backend.

```
Existing React web app ──┐
                         ├──► Existing Worker API (/api/*, /api/sync/*) ──► D1 + R2
React + Tauri desktop ───┘            ▲
  └─ local SQLite + outbox ───────────┘   incremental changes + idempotent pushes
```

## Shared domain contracts

`shared/domain.js` (+ `shared/domain.d.ts`) is the single source for rules used by both the Worker and the desktop client:

- Subscription packages: Basic (UGX 350/student/term), Standard (700), Advanced (1,000); annual list price is 3 terms; annual prepayment discount is 5%. Legacy plan ids (`plan_starter`, `plan_growth`, `plan_enterprise`) map to the canonical packages so existing tenants keep working.
- Module entitlements and the offline-capable module set (students, staff, attendance, assessments, reports, fees).
- Multi-country education reference data (UG, KE, TZ, RW, NG): education system, terms, curricula, grading bands, staff designations. Institution types decide the departments, levels and programmes (nursery, primary, secondary, vocational, tertiary, other).
- Sync entity rules (field allowlists, required fields, enums, immutability) and conflict policy (`decideConflict`).
- Offline entitlement state (active → grace → expired/read-only/suspended) and grading helper.

## Backend additions (existing Worker)

New migration: `migrations/0020_sync_offline.sql`

| Table | Purpose |
|---|---|
| `platform_keys` | RSA-PSS key pair used to sign entitlement snapshots (private key stays server-side) |
| `sync_devices` | Registered desktop devices, hashed device tokens, revocation, last cursor |
| `sync_events` | Change feed (cursor per event) for incremental downloads |
| `sync_inbox` | Server-side idempotency records for pushed event ids |
| `sync_conflicts` | Open/resolved conflicts with local, base and server payloads |
| `offline_payment_records` | Provisional offline fee payments (`provisional` → `reconciled` / `reversed`) |

Version/device columns were added to existing `students`, `attendance`, `assessment_results` and `subscriptions` tables. Synced records are written to the **existing domain tables** (`students`, `guardians`, `classes`, `attendance`, `assessments` + `assessment_results`, `fee_schedules`), so the online app sees them immediately (verified in `test/integration/sync.test.ts`).

### Sync API (`/api/sync`)

| Method & path | Auth | Purpose |
|---|---|---|
| `POST /devices` | user session | Register/re-register a desktop device; returns device id + one-time device token |
| `GET /devices`, `POST /devices/:id/revoke` | admin session | List and revoke devices |
| `POST /handshake` | device or session | Tenant profile, latest signed entitlement snapshot, minimum desktop version, cursor |
| `GET /entitlements` | device or session | Latest signed entitlement snapshot |
| `PUT /subscription` | admin session only | Change plan/billing on the authoritative server (never accepted from a device) |
| `GET /bootstrap` | device or session | Initial dataset + cursor + entitlement snapshot + grading scheme |
| `GET /changes?since=cursor` | device or session | Incremental tenant-scoped change feed |
| `POST /push` | device or session | Submit outbox events; idempotent, role-checked, entitlement-checked, conflict-aware |
| `GET /conflicts`, `POST /conflicts/:id/resolve` | device / admin session | Review and resolve conflicts (`keep_local`, `keep_server`, `merged`) |
| `POST /payments/:id/reconcile` | admin/bursar session | Verify or reverse a provisional offline payment and publish the change to devices |

Device authentication uses `X-Device-Id` + `Authorization: Bearer <deviceToken>`; tokens are stored as SHA-256 hashes. A revoked device receives `401` immediately and the desktop app locks local writes on its next sync.

### Conflict policy

- **Students:** independent field edits auto-merge; edits to the same field from two devices create a conflict for an administrator. Admission number duplicates are rejected.
- **Attendance:** unique per student and date; identical re-submission is a duplicate, a different status for an existing day is rejected (`DUPLICATE_ATTENDANCE`), stale edits conflict.
- **Assessments:** duplicate marks with a different score create a conflict; assessment history is preserved.
- **Payments:** offline devices can only create provisional records. Updates to an existing payment are conflicts (`financial_record_immutable`); duplicate references are rejected; reconciliation is online-only and emits a change event.
- **Subscriptions / fee structures:** server-authoritative; pushes are rejected (`NOT_SYNCABLE`, `NOT_ALLOWED_FROM_DEVICE`).
- Every push is idempotent by `eventId` (`sync_inbox`), and every sync event is applied once by clients (`applied_events`).

## Offline engine (`client/src/offline/`)

- `driver.ts` — `SqlDriver` contract; Tauri implementation uses explicit IPC commands (`db_select`, `db_execute`, `db_batch`, `db_backup`, `db_integrity_check`, `secure_store_*`). Node tests use an equivalent `node:sqlite` driver.
- `schema.ts` — versioned local SQLite migrations (`schema_migrations`, WAL mode, foreign keys in the Rust layer).
- `store.ts` — `OfflineStore`: local tables mirror the online entities (students, attendance, assessment_results, payments, fee_items, staff, classes, subjects), plus `outbox`, `conflicts`, `applied_events`, `entitlement_snapshot`, `users_cache`, `tenant_profile`. **A record and its outbox event are committed in one transaction.** Repeated edits to the same record coalesce into one pending event.
- Offline auth: `deriveOfflineCredential` creates a PBKDF2-SHA256 verifier with a random salt; only previously authorised users cached on the device can sign in offline. Sessions expire per the entitlement's offline policy and are cleared when a device is revoked.
- Entitlements: the server signs the snapshot with RSA-PSS; the desktop verifies the signature over the exact payload, pins the public key on first use, re-verifies the stored snapshot before every write, and applies active → grace (14 days) → expired (read-only) policy. Module checks happen locally and on the server.
- `sync.ts` — `SyncEngine`: `registerDevice`, `syncNow` (handshake → bootstrap if needed → push outbox → pull changes), `pullChanges` (cursor loop), `pushOutbox` (batch 100, exponential backoff on network failure), `retryFailed`, `fullReconcile`, `status`.
- Backups: `store.backupTo(name)` uses SQLite `VACUUM INTO` (consistent snapshot including outbox), checks `PRAGMA integrity_check`, and stores files in the app's `backups/` folder. Restore is guarded by `evaluateRestore(force)`: a database with unsynchronised changes cannot be replaced without explicit confirmation.

## Desktop shell (`src-tauri/`)

- Tauri v2, capabilities limited to `core:default` (no filesystem, shell, HTTP or process plugins).
- `src-tauri/src/main.rs` owns the SQLite connection (WAL, foreign keys, busy timeout), transactional `db_batch`, backups (restricted to the app backups folder), integrity checks, and secure storage (JSON file with `0600` permissions on Unix).
- CSP allows only local assets, Tauri IPC and `https://www.bigschools.space`.
- Desktop UI entry: `client/desktop.html` + `client/src/desktop/` (offline login/setup wizard, local students, attendance, marks, fees with provisional receipts, sync/conflict/backup dashboard, connectivity indicator). Built with `npm --prefix client run build:desktop` into `client/dist-desktop`.
- Build requirements: Rust toolchain, Tauri v2 system dependencies (Linux: `webkit2gtk-4.1`, `libsoup-3.0`, `librsvg2-dev`, `patchelf`; Windows: WebView2 + MSVC build tools + NSIS/WiX for installers).

```bash
npm --prefix client run build:desktop       # frontend -> client/dist-desktop
cd src-tauri && cargo build --release       # or: npx @tauri-apps/cli build
```

## Offline modules and limits

| Capability | Offline behaviour |
|---|---|
| Students (create, edit, withdraw, search) | Fully offline; queued |
| Attendance (mark/edit/view) | Fully offline; queued |
| Assessments (enter marks, cached grading scheme) | Fully offline; queued |
| Fees (fee structure view, provisional payments, balances) | Offline with deferred reconciliation; provisional receipts clearly marked |
| Staff, classes, subjects | Read-only cache |
| Reports (student lists, registers, marks, statements) | Generated from local data (the web client provides document templates; desktop dashboard lists the underlying data) |
| Admissions, finance, communications, timetable, library, grading, analytics, LMS, transport, e-learning, SMS/WhatsApp, gateways, platform admin, school email | Online-only; shown as unavailable offline |

## Testing

- `npm test` — unit tests including `src/lib/domain.test.ts` (shared contracts).
- `npm run test:integration` — existing Worker/D1 integration suite plus `test/integration/sync.test.ts`.
- `npm run test:offline` — the mandatory offline release gate in Node: real Worker router + real migrations over a `node:sqlite` D1 shim, with the offline engine on a real SQLite file. Covers disconnected student/attendance/mark/payment work, app restart, reconnect and exactly-once sync, duplicate submission, multi-device merge/conflict/resolution, financial immutability, tenant isolation, role limits, entitlements (plan, tamper, grace, expiry, renewal), backup and restore guard, and version checks.

## Known limitations / next steps

- Web-side edits to `students`/`attendance` made through the legacy online APIs do not emit `sync_events` yet; devices see them on bootstrap / full reconcile. Add triggers or shared write helpers before relying on live propagation of web edits.
- Desktop builds were not produced in CI here (no Tauri CLI/network for native installers). Rust code is a scaffold; run `cargo build` and `npx @tauri-apps/cli build` on a build machine.
- Secure storage uses a `0600` file in the app data directory on Unix; a keychain/DPAPI-backed store is recommended for production Windows builds.
- Database encryption at rest (SQLCipher) is not implemented; the local database relies on OS file permissions/disk encryption.
- Attendance/assessment tables in D1 keep their existing single-tenant unique constraints; review before enabling large multi-campus offline attendance volumes.
- A dedicated web UI for conflict resolution and offline reconciliation is not added; use the `/api/sync/conflicts` and `/api/sync/payments/:id/reconcile` endpoints (documented in this file).
