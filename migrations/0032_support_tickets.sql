-- 0032: support tickets.
-- Undo: docs/command/undo/0032_support_tickets.undo.sql

CREATE TABLE IF NOT EXISTS support_tickets (
  id TEXT PRIMARY KEY,
  number INTEGER NOT NULL UNIQUE,
  subject TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('account','school_setup','billing','fault','question','child_safety')),
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high','urgent')),
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','open','waiting','resolved','closed')),
  -- Either a signed-in person or a visitor who gave a name and address.
  user_id TEXT REFERENCES platform_users(id) ON DELETE SET NULL,
  visitor_name TEXT,
  visitor_email TEXT,
  tenant_id TEXT REFERENCES tenants(id) ON DELETE SET NULL,
  shared_with_school INTEGER NOT NULL DEFAULT 0,
  assignee_id TEXT REFERENCES platform_users(id) ON DELETE SET NULL,
  -- First part of the page address only, for example /fees. Never an id.
  opened_from TEXT,
  -- Set while the person waits for an answer. Overdue is counted from here.
  waiting_since TEXT,
  merged_into TEXT REFERENCES support_tickets(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  -- A child-safety report is never shown to a school.
  CHECK (NOT (category = 'child_safety' AND shared_with_school = 1)),
  CHECK (shared_with_school = 0 OR tenant_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_support_tickets_user ON support_tickets (user_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_support_tickets_school ON support_tickets (tenant_id, shared_with_school, updated_at);
CREATE INDEX IF NOT EXISTS idx_support_tickets_status ON support_tickets (status, updated_at);

CREATE TABLE IF NOT EXISTS support_messages (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  from_staff INTEGER NOT NULL DEFAULT 0,
  author_id TEXT REFERENCES platform_users(id) ON DELETE SET NULL,
  -- A note between staff. It never leaves the command center.
  is_private INTEGER NOT NULL DEFAULT 0,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_support_messages_ticket ON support_messages (ticket_id, created_at);

CREATE TABLE IF NOT EXISTS support_files (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  message_id TEXT NOT NULL REFERENCES support_messages(id) ON DELETE CASCADE,
  r2_key TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_support_files_ticket ON support_files (ticket_id);

-- Hours within which staff should answer. An owner can change them.
CREATE TABLE IF NOT EXISTS support_reply_times (
  kind TEXT PRIMARY KEY CHECK (kind IN ('low','normal','high','urgent','child_safety')),
  hours INTEGER NOT NULL CHECK (hours BETWEEN 1 AND 720)
);
INSERT OR IGNORE INTO support_reply_times (kind, hours) VALUES
  ('low',72), ('normal',24), ('high',8), ('urgent',2), ('child_safety',1);

-- The only people who can open child-safety reports. Being an owner is not enough.
CREATE TABLE IF NOT EXISTS child_safety_readers (
  user_id TEXT PRIMARY KEY REFERENCES platform_staff(user_id) ON DELETE CASCADE,
  added_by TEXT NOT NULL,
  added_at TEXT NOT NULL
);
