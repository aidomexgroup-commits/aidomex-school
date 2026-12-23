// Stage 7: every protected route, every school role, and every kind of foreign id.
import { beforeEach, describe, expect, it } from "vitest";
import { can, classScope, loadAccess } from "../../src/lib/access";
import { POLICY, type Rule } from "../../src/lib/access-policy";
import { addTeacher, createTestEnv, deviceHeaders, provisionSchool, registerDevice, workerFetch } from "./harness";

let env: any, db: any, A: any, B: any, parent: any, teacher: any;
const q = (sql: string, ...p: any[]) => env.DB.prepare(sql).bind(...p).run();

async function call(headers: Record<string, string>, key: string, id = "nothing", body: any = {}, query = "") {
  const [method, path] = key.split(" ");
  const res = await workerFetch(env, `http://localhost${path.replace(/:[a-zA-Z]+/g, id)}${query}`, {
    method, headers: { "Content-Type": "application/json", ...headers }, body: method === "GET" ? undefined : JSON.stringify(body),
  });
  return { status: res.status, text: await res.text() };
}
const as = (token: string, slug = "alpha") => ({ Authorization: `Bearer ${token}`, "X-Tenant-Slug": slug });
const routes = (...kinds: Rule["kind"][]) => Object.entries(POLICY).filter(([, r]) => kinds.includes(r.kind));

/** a_kid1, a_kid2, b_kid1 ...: the number is the class, the letter the school. */
async function seed(p: string, t: string) {
  await q("INSERT INTO subjects (id,tenant_id,name) VALUES (?,?,'Maths')", `${p}_s1`, t);
  for (const n of [1, 2]) {
    const id = (x: string) => `${p}_${x}${n}`;
    await q("INSERT INTO classes (id,tenant_id,name) VALUES (?,?,?)", id("c"), t, `P${n}`);
    await q("INSERT INTO students (id,tenant_id,first_name,last_name,class_id) VALUES (?,?,?,'Private',?)", id("kid"), t, `${p.toUpperCase()}-Kid${n}`, id("c"));
    await q("INSERT INTO attendance (id,tenant_id,student_id,class_id,date,status) VALUES (?,?,?,?,'2026-12-01','absent')", id("at"), t, id("kid"), id("c"));
    await q("INSERT INTO invoices (id,tenant_id,student_id,reference,amount) VALUES (?,?,?,?,500)", id("inv"), t, id("kid"), `R${n}`);
    await q("INSERT INTO payment_intents (id,tenant_id,invoice_id,amount,channel) VALUES (?,?,?,500,'card')", id("pi"), t, id("inv"));
    await q("INSERT INTO report_cards (id,tenant_id,student_id,class_id,status) VALUES (?,?,?,?,'published')", id("rc"), t, id("kid"), id("c"));
    await q("INSERT INTO assessments (id,tenant_id,title,class_id,subject_id,status) VALUES (?,?,'Exam',?,?,'open')", id("as"), t, id("c"), `${p}_s1`);
    await q("INSERT INTO assessment_results (id,tenant_id,assessment_id,student_id,raw_mark,status) VALUES (?,?,?,?,50,'draft')", id("ar"), t, id("as"), id("kid"));
    await q("INSERT INTO courses (id,tenant_id,title,class_id) VALUES (?,?,'Course',?)", id("co"), t, id("c"));
    await q("INSERT INTO assignments (id,tenant_id,course_id,title) VALUES (?,?,?,'Homework')", id("hw"), t, id("co"));
    await q("INSERT INTO staff (id,tenant_id,full_name,national_id) VALUES (?,?,?,?)", id("stf"), t, "Colleague", `${p.toUpperCase()}-NATIONAL`);
    await q("INSERT INTO guardians (id,tenant_id,student_id,full_name,link_status) VALUES (?,?,?,'Guardian','pending')", id("g"), t, id("kid"));
    await q("INSERT INTO departments (id,tenant_id,name) VALUES (?,?,?)", id("d"), t, `Dept ${n}`);
  }
}
const KINDS = ["kid", "c", "at", "inv", "pi", "rc", "as", "ar", "co", "hw", "stf", "g", "d"];

/** Every row of every table with a school column, as text. */
function rows(tenantId: string, keep: (row: string) => boolean = () => true) {
  const tables = db.prepare("SELECT m.name FROM sqlite_master m WHERE m.type='table' AND m.name <> 'audit_logs' AND EXISTS (SELECT 1 FROM pragma_table_info(m.name) WHERE name='tenant_id') ORDER BY 1").all().map((r: any) => r.name);
  expect(tables.length).toBeGreaterThan(50);
  return tables.flatMap((t: string) => db.prepare(`SELECT * FROM "${t}" WHERE tenant_id = ?`).all(tenantId).map((r: any) => `${t} ${JSON.stringify(r)}`).filter(keep));
}

beforeEach(async () => {
  const t = await createTestEnv();
  env = t.env; db = t.d1._raw;
  A = await provisionSchool(env, { name: "Alpha", slug: "alpha", email: "owner-a@test.local" });
  B = await provisionSchool(env, { name: "Beta", slug: "beta", email: "owner-b@test.local" });
  await seed("a", A.tenantId); await seed("b", B.tenantId);
  teacher = await addTeacher(env, A, "teacher@test.local", "teacher");
  parent = await addTeacher(env, A, "parent@test.local", "parent");
  await q("INSERT INTO class_subjects (id,tenant_id,class_id,subject_id,teacher_user_id) VALUES ('a_cs1',?,'a_c1','a_s1',?)", A.tenantId, teacher.userId);
  await q("UPDATE guardians SET user_id=?, link_status='approved' WHERE id='a_g1'", parent.userId);
});

/** The route itself allows less than its permission: an unknown class or child, or an owner's or administrator's decision. */
const NARROWER = [
  "bursar POST /api/finance/payroll", "teacher GET /api/grading/analytics/class/:classId", "parent GET /api/portal/students/:id/attendance",
  "student GET /api/portal/students/:id/attendance", "parent GET /api/portal/parent/homework", "parent GET /api/portal/parent/timetable",
];

describe("every protected route", () => {
  it("is refused to a visitor, and to somebody who has signed out", async () => {
    const protectedRoutes = Object.keys(POLICY).filter((k) => POLICY[k].kind !== "public");
    await workerFetch(env, "http://localhost/api/auth/logout", { method: "POST", headers: as(A.token) });
    const wrong: string[] = [];
    for (const key of protectedRoutes) for (const [who, h] of [["visitor", { "X-Tenant-Slug": "alpha" }], ["signed out", as(A.token)]] as const) {
      const { status } = await call(h as any, key);
      if (status !== 401) wrong.push(`${who} ${key} -> ${status}`);
    }
    expect(wrong).toEqual([]);
  });

  it("answers each school role exactly as its permissions say", async () => {
    const roles = db.prepare("SELECT DISTINCT role FROM role_permissions ORDER BY 1").all().map((r: any) => r.role);
    expect(roles).toEqual(expect.arrayContaining(["owner", "admin", "teacher", "parent"]));
    const wrong: string[] = [];
    for (const role of ["owner", "admin", "bursar", "teacher", "parent", "student", "staff"]) {
      const { token, userId } = await addTeacher(env, A, `${role}@roles.test`, role);
      const access = (await loadAccess(env.DB, A.tenantId, userId, role))!;
      for (const [key, rule] of routes("permission")) {
        if (rule.kind !== "permission") continue;
        const allowed = can(access, ...rule.anyOf);
        const res = await call(as(token), key);
        const refused = res.status === 403 && res.text === '{"error":"forbidden"}';
        if (NARROWER.includes(`${role} ${key}`)) { if (!refused) wrong.push(`${role} ${key} is no longer refused`); } else if (allowed ? refused || res.status === 401 || res.status >= 500 : !refused) wrong.push(`${role} ${key} should be ${allowed ? "open" : "refused"} -> ${res.status} ${res.text.slice(0, 80)}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("is in the published permission table", async () => {
    const roles = ["owner", "admin", "bursar", "staff", "teacher", "parent", "student"];
    const access = await Promise.all(roles.map(async (role) => {
      const userId = role === "teacher" ? teacher.userId : role === "parent" ? parent.userId : (await addTeacher(env, A, `${role}@table.test`, role)).userId;
      return (await loadAccess(env.DB, A.tenantId, userId, role))!;
    }));
    const cell = (rule: Rule, i: number) => {
      if (rule.kind === "member") return "member";
      if (rule.kind !== "permission" || !can(access[i], ...rule.anyOf)) return "";
      if (!rule.anyOf.some((p) => !p.startsWith("portal.") && p !== "self.read" && can(access[i], p))) return "own";
      return classScope(access[i], ...rule.anyOf) === "all" ? "yes" : "classes";
    };
    const table = (kinds: Rule["kind"][]) => routes(...kinds).map(([k, r]) => `| ${k.replace(" /api", " ")} | ${roles.map((_, i) => cell(r, i)).join(" | ")} |`).join("\n");
    const list = (...kinds: Rule["kind"][]) => routes(...kinds).map(([k, r]) => `- \`${k}\`${r.kind === "platform" ? ` (${r.permission}${r.fresh ? ", recent sign-in" : ""})` : ""}`).join("\n");
    await expect(`# API permission table

Made by \`test/offline/proof.test.ts\` from the rules the server uses. The test fails
when the rules and this file differ; \`npm run test:offline -- proof -u\` writes it again.

- **yes**: the whole school. **classes**: assigned classes only. **own**: the person's
  own records or approved children only. **member**: every active member, limited in the
  route itself (for example, only messages sent to them). Empty: refused.
- Job roles given in **Staff & Invitations** add their own rights to the "staff" and "teacher" columns.
- Some routes allow less than this table says. A bursar cannot create a payroll run, for example.

## School routes

| Route | ${roles.join(" | ")} |
|---|${roles.map(() => "---|").join("")}
${table(["permission", "member"])}

## Any signed-in person, own data only

${list("session")}

## Desktop app: registered device of an active member

${list("device")}

## Platform staff only

${list("platform")}

## Public

${list("public")}
`).toMatchFileSnapshot("../../docs/iam/permission-table.md");
  });

  it("of the desktop app needs a device of an active member", async () => {
    const device = await registerDevice(env, A, "device-key-0001");
    const wrong: string[] = [];
    const sweep = async (who: string, h: any) => { for (const [key] of routes("device")) { const s = (await call(h, key)).status; if (s !== 401 && s !== 403) wrong.push(`${who} ${key} -> ${s}`); } };
    await sweep("other school", as(B.token)); await sweep("parent", as(parent.token));
    await sweep("false token", { ...deviceHeaders(device), Authorization: "Bearer false" });
    expect((await call(deviceHeaders(device), "GET /api/sync/entitlements")).status).toBe(200);
    await q("UPDATE memberships SET status='suspended' WHERE user_id=?", A.userId); await sweep("suspended", deviceHeaders(device));
    await q("UPDATE memberships SET status='active'"); await q("UPDATE sync_devices SET status='revoked', revoked_at='2026-01-01'"); await sweep("revoked device", deviceHeaders(device));
    expect(wrong).toEqual([]);
  });
});

const plausible = {
  status: "approved", action: "approve", decision: "approved", reason: "a written reason", title: "Changed", name: "Changed", firstName: "Changed", lastName: "Changed",
  fullName: "Changed", body: "Changed", amount: 1, marks: 1, grade: "A", score: 1, date: "2026-12-02", category: "x", records: [], caption: "Changed", role: "owner", tenantId: "x", permissions: ["*"],
  receivedOn: "2026-12-01", key: "7b0c9f0e-3b7e-4d0a-9d55-0d6f1c2a3b4c",
};
const references = (p: string, n: number) => ({
  studentId: `${p}_kid${n}`, classId: `${p}_c${n}`, assessmentId: `${p}_as${n}`, courseId: `${p}_co${n}`, assignmentId: `${p}_hw${n}`, invoiceId: `${p}_inv${n}`, staffId: `${p}_stf${n}`, reportCardId: `${p}_rc${n}`, ids: [`${p}_g${n}`],
});

/** Calls every route with these ids in the address, the query and the body. */
async function attack(token: string, p: string, n: number, leak: RegExp) {
  const found: string[] = [];
  const refs = references(p, n);
  const query = `?${new URLSearchParams({ ...refs, ids: "", date: "2026-12-01", child: refs.studentId, tenantId: B.tenantId, role: "owner" })}`;
  for (const [key] of routes("permission", "member", "session")) {
    if (key === "POST /api/auth/school/register") continue;
    for (const id of key.includes(":") ? KINDS.map((k) => `${p}_${k}${n}`) : [""]) {
      for (const body of key.startsWith("GET") ? [{}] : [plausible, { ...plausible, ...refs }]) {
        const res = await call(as(token), key, id, body, query);
        if (leak.test(res.text)) found.push(`${key} ${id} shows ${leak.exec(res.text)![0]}`);
        if (res.status >= 500) found.push(`${key} ${id} -> ${res.status}`);
      }
    }
  }
  return found;
}

describe("changing an id", () => {
  for (const who of ["owner", "teacher", "parent"]) {
    it(`gives the ${who} nothing of another school, and changes nothing there`, async () => {
      const before = rows(B.tenantId);
      const token = { owner: A, teacher, parent }[who]!.token;
      expect(await attack(token, "b", 1, /B-Kid|B-NATIONAL/)).toEqual([]);
      expect(rows(B.tenantId)).toEqual(before);
    });
  }

  for (const who of ["teacher", "parent"]) {
    it(`gives the ${who} nothing of another class or child, and changes nothing there`, async () => {
      const other = (row: string) => /"a_[a-z]+2"/.test(row);
      const before = rows(A.tenantId, other);
      // The words looked for do appear when somebody is allowed to see them.
      expect((await call(as(A.token), "GET /api/students")).text).toContain("A-Kid2");
      expect(before.length).toBeGreaterThan(KINDS.length - 2);
      expect(await attack({ teacher, parent }[who]!.token, "a", 2, /A-Kid2|A-NATIONAL/)).toEqual([]);
      expect(rows(A.tenantId, other)).toEqual(before);
    });
  }
});
