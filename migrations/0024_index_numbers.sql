-- Index numbers for exam bodies (PLE, UCE, UACE)
CREATE TABLE IF NOT EXISTS index_numbers (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  exam_body TEXT NOT NULL, -- UNEB, UNEB-Uganda National Examinations Board
  exam_type TEXT NOT NULL, -- PLE, UCE, UACE
  year INTEGER NOT NULL,
  centre_number TEXT,
  index_number TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', -- pending, verified, released
  results_summary TEXT,
  source TEXT, -- portal, manual, import
  verified_at TEXT,
  verified_by_user_id TEXT REFERENCES platform_users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(tenant_id, student_id, exam_type, year)
);

CREATE INDEX IF NOT EXISTS idx_index_numbers_student ON index_numbers(student_id);
CREATE INDEX IF NOT EXISTS idx_index_numbers_tenant ON index_numbers(tenant_id);
CREATE INDEX IF NOT EXISTS idx_index_numbers_exam ON index_numbers(exam_body, exam_type, year);