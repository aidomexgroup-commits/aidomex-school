INSERT INTO platform_plans (id, name, price, currency, max_students, modules) VALUES
  ('plan_starter', 'Starter', 0, 'UGX', 200, '["core","attendance","fees"]'),
  ('plan_growth', 'Growth', 500000, 'UGX', 1000, '["core","attendance","fees","admissions","lms","reports"]'),
  ('plan_enterprise', 'Enterprise', 2000000, 'UGX', NULL, '["all"]');

-- default super admin: email admin@aidomex.com, password "ChangeMe123!" (hash placeholder replaced at runtime is not possible; this is a dev seed only)
INSERT INTO platform_users (id, email, password_hash, full_name, is_platform_admin) VALUES
  ('usr_superadmin', 'admin@aidomex.com', 'pbkdf2$100000$c3bb99f35b472c05226b123330599a6b$3559ed1fe10a2916c889690d07cca677ff50d502d521f661721be4203315ed98', 'AIDOMEX Super Admin', 1);
