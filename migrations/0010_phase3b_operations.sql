-- Phase 3 remainder

-- Transport vehicles
CREATE TABLE IF NOT EXISTS transport_vehicles (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  registration_no TEXT NOT NULL,
  capacity INTEGER,
  driver_name TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_vehicles_tenant ON transport_vehicles(tenant_id);

-- Transport routes
CREATE TABLE IF NOT EXISTS transport_routes (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  vehicle_id TEXT REFERENCES transport_vehicles(id),
  fee REAL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_routes_tenant ON transport_routes(tenant_id);

-- Learner route allocation
CREATE TABLE IF NOT EXISTS student_transport (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  route_id TEXT NOT NULL REFERENCES transport_routes(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_studenttransport_tenant ON student_transport(tenant_id);

-- Boarding houses
CREATE TABLE IF NOT EXISTS boarding_houses (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  warden_user_id TEXT REFERENCES platform_users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_bh_tenant ON boarding_houses(tenant_id);

-- Dormitories/rooms
CREATE TABLE IF NOT EXISTS boarding_rooms (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  house_id TEXT NOT NULL REFERENCES boarding_houses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  capacity INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_br_tenant ON boarding_rooms(tenant_id);

-- Bed allocation
CREATE TABLE IF NOT EXISTS boarding_allocations (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  room_id TEXT NOT NULL REFERENCES boarding_rooms(id) ON DELETE CASCADE,
  bed_no TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_ba_tenant ON boarding_allocations(tenant_id);

-- Health visits
CREATE TABLE IF NOT EXISTS health_visits (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  complaint TEXT NOT NULL,
  treatment TEXT,
  referred INTEGER NOT NULL DEFAULT 0,
  visited_at TEXT NOT NULL DEFAULT (datetime('now')),
  recorded_by TEXT REFERENCES platform_users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_health_tenant ON health_visits(tenant_id);

-- Sports houses
CREATE TABLE IF NOT EXISTS sports_houses (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_sporthouses_tenant ON sports_houses(tenant_id);

-- Sports teams
CREATE TABLE IF NOT EXISTS sports_teams (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  sport TEXT,
  coach_user_id TEXT REFERENCES platform_users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_sportsteams_tenant ON sports_teams(tenant_id);

-- Club membership
CREATE TABLE IF NOT EXISTS club_memberships (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  club_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  joined_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_clubmem_tenant ON club_memberships(tenant_id);