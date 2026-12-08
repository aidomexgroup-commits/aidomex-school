INSERT OR IGNORE INTO role_permissions (role, permission) VALUES
  ('owner','timetable.write'),
  ('admin','timetable.write'),
  ('teacher','academics.classes.write'),
  ('teacher','timetable.write');