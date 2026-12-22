-- Public tenant access: public LMS catalogue and public inquiries.

ALTER TABLE courses ADD COLUMN is_public INTEGER NOT NULL DEFAULT 0;
ALTER TABLE course_resources ADD COLUMN is_public INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public_inquiries (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  subject TEXT,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new', -- new, read, replied, closed
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_public_inquiries_tenant ON public_inquiries(tenant_id);
CREATE INDEX IF NOT EXISTS idx_courses_public ON courses(tenant_id, is_public);
