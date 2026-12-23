import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first, run, newId } from "../lib/db";
import { audit } from "../lib/audit";
import { requireAuth, requireTenant, requireRole } from "../middleware/auth";
import { classScope, studentScopeSql } from "../lib/access";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
app.use("*", async (c, next) => { const r = requireAuth(c); if (r) return r; const t = requireTenant(c); if (t) return t; await next(); });
const manage = (c: any) => requireRole("owner","admin","teacher","staff")(c);

// Vehicles
app.get("/transport/vehicles", async (c) => {
  const t = c.get("tenant")!;
  const rows = await all(c.env.DB, "SELECT * FROM transport_vehicles WHERE tenant_id=? ORDER BY registration_no", [t.tenantId]);
  return c.json({ vehicles: rows });
});
app.post("/transport/vehicles", async (c) => {
  const t = c.get("tenant")!;
  const r = manage(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const id = newId("veh");
  await run(c.env.DB, "INSERT INTO transport_vehicles (id, tenant_id, registration_no, capacity, driver_name, status) VALUES (?,?,?,?,?,?)",
    [id, t.tenantId, body?.registrationNo || "REG", body?.capacity || null, body?.driverName || null, "active"]);
  return c.json({ id }, 201);
});

// Routes
app.get("/transport/routes", async (c) => {
  const t = c.get("tenant")!;
  const rows = await all(c.env.DB, "SELECT r.*, v.registration_no FROM transport_routes r LEFT JOIN transport_vehicles v ON v.id=r.vehicle_id WHERE r.tenant_id=? ORDER BY r.name", [t.tenantId]);
  return c.json({ routes: rows });
});
app.post("/transport/routes", async (c) => {
  const t = c.get("tenant")!;
  const r = manage(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const id = newId("trt");
  await run(c.env.DB, "INSERT INTO transport_routes (id, tenant_id, name, vehicle_id, fee) VALUES (?,?,?,?,?)",
    [id, t.tenantId, body?.name || "Route", body?.vehicleId || null, body?.fee || null]);
  return c.json({ id }, 201);
});

// Student transport allocation
app.post("/transport/allocate", async (c) => {
  const t = c.get("tenant")!;
  const r = manage(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const id = newId("stt");
  await run(c.env.DB, "INSERT INTO student_transport (id, tenant_id, student_id, route_id) VALUES (?,?,?,?)",
    [id, t.tenantId, body?.studentId, body?.routeId]);
  return c.json({ id }, 201);
});

// Boarding houses
app.get("/boarding/houses", async (c) => {
  const t = c.get("tenant")!;
  const rows = await all(c.env.DB, "SELECT * FROM boarding_houses WHERE tenant_id=? ORDER BY name", [t.tenantId]);
  return c.json({ houses: rows });
});
app.post("/boarding/houses", async (c) => {
  const t = c.get("tenant")!;
  const r = manage(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const id = newId("bh");
  await run(c.env.DB, "INSERT INTO boarding_houses (id, tenant_id, name) VALUES (?,?,?)", [id, t.tenantId, body?.name || "House"]);
  return c.json({ id }, 201);
});

// Rooms
app.get("/boarding/rooms", async (c) => {
  const t = c.get("tenant")!;
  const houseId = c.req.query("houseId");
  let sql = "SELECT * FROM boarding_rooms WHERE tenant_id=?";
  const params: any[] = [t.tenantId];
  if (houseId) { sql += " AND house_id=?"; params.push(houseId); }
  const rows = await all(c.env.DB, sql, params);
  return c.json({ rooms: rows });
});
app.post("/boarding/rooms", async (c) => {
  const t = c.get("tenant")!;
  const r = manage(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const id = newId("br");
  await run(c.env.DB, "INSERT INTO boarding_rooms (id, tenant_id, house_id, name, capacity) VALUES (?,?,?,?,?)",
    [id, t.tenantId, body?.houseId, body?.name || "Room", body?.capacity || null]);
  return c.json({ id }, 201);
});

// Bed allocation
app.post("/boarding/allocate", async (c) => {
  const t = c.get("tenant")!;
  const r = manage(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const id = newId("ba");
  await run(c.env.DB, "INSERT INTO boarding_allocations (id, tenant_id, student_id, room_id, bed_no, status) VALUES (?,?,?,?,?,?)",
    [id, t.tenantId, body?.studentId, body?.roomId, body?.bedNo || null, "active"]);
  return c.json({ id }, 201);
});

// Health visits
app.get("/health", async (c) => {
  const t = c.get("tenant")!;
  const limit = studentScopeSql(classScope(c.get("access"), "health.read"), t.tenantId, "h.student_id");
  const rows = await all(c.env.DB, `SELECT h.*, s.first_name, s.last_name FROM health_visits h JOIN students s ON s.id=h.student_id WHERE h.tenant_id=?${limit.sql} ORDER BY h.visited_at DESC`, [t.tenantId, ...limit.params]);
  return c.json({ visits: rows });
});
app.post("/health", async (c) => {
  const t = c.get("tenant")!;
  const r = manage(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const id = newId("hv");
  const user = c.get("user")!;
  await run(c.env.DB, "INSERT INTO health_visits (id, tenant_id, student_id, complaint, treatment, referred, recorded_by) VALUES (?,?,?,?,?,?,?)",
    [id, t.tenantId, body?.studentId, body?.complaint || "Complaint", body?.treatment || null, body?.referred ? 1 : 0, user.id]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "health.visit_recorded", targetType: "health_visit", targetId: id });
  return c.json({ id }, 201);
});

// Sports houses
app.get("/sports/houses", async (c) => {
  const t = c.get("tenant")!;
  const rows = await all(c.env.DB, "SELECT * FROM sports_houses WHERE tenant_id=? ORDER BY name", [t.tenantId]);
  return c.json({ houses: rows });
});
app.post("/sports/houses", async (c) => {
  const t = c.get("tenant")!;
  const r = manage(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const id = newId("sh");
  await run(c.env.DB, "INSERT INTO sports_houses (id, tenant_id, name, color) VALUES (?,?,?,?)",
    [id, t.tenantId, body?.name || "House", body?.color || null]);
  return c.json({ id }, 201);
});

// Sports teams
app.get("/sports/teams", async (c) => {
  const t = c.get("tenant")!;
  const rows = await all(c.env.DB, "SELECT * FROM sports_teams WHERE tenant_id=? ORDER BY name", [t.tenantId]);
  return c.json({ teams: rows });
});
app.post("/sports/teams", async (c) => {
  const t = c.get("tenant")!;
  const r = manage(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const id = newId("stm");
  await run(c.env.DB, "INSERT INTO sports_teams (id, tenant_id, name, sport, coach_user_id) VALUES (?,?,?,?,?)",
    [id, t.tenantId, body?.name || "Team", body?.sport || null, body?.coachUserId || null]);
  return c.json({ id }, 201);
});

// Club memberships
app.get("/clubs", async (c) => {
  const t = c.get("tenant")!;
  const limit = studentScopeSql(classScope(c.get("access"), "studentlife.read"), t.tenantId, "cm.student_id");
  const rows = await all(c.env.DB, `SELECT cm.*, s.first_name, s.last_name FROM club_memberships cm JOIN students s ON s.id=cm.student_id WHERE cm.tenant_id=?${limit.sql} ORDER BY cm.club_name`, [t.tenantId, ...limit.params]);
  return c.json({ memberships: rows });
});
app.post("/clubs", async (c) => {
  const t = c.get("tenant")!;
  const r = manage(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const id = newId("clm");
  await run(c.env.DB, "INSERT INTO club_memberships (id, tenant_id, student_id, club_name, role) VALUES (?,?,?,?,?)",
    [id, t.tenantId, body?.studentId, body?.clubName || "Club", body?.role || "member"]);
  return c.json({ id }, 201);
});

export default app;