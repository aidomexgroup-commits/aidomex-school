-- Seed Ugandan curriculum framework (NCDC) with levels and subjects
-- Jurisdiction 'jur_ug' already exists from 0003_phase2.sql

INSERT OR IGNORE INTO curriculum_frameworks (id, jurisdiction_id, name, version, effective_from, source_org, source_title, source_url, approval_status)
VALUES ('fw_ncdc_ug', 'jur_ug', 'NCDC National Curriculum', '2020', '2020-01-01', 'NCDC', 'National Curriculum Development Centre', 'https://ncdc.go.ug', 'approved');

-- Levels: Pre-primary
INSERT OR IGNORE INTO curriculum_levels (id, framework_id, code, name, sort_order) VALUES
  ('lvl_nursery1', 'fw_ncdc_ug', 'N1', 'Nursery 1', 1),
  ('lvl_nursery2', 'fw_ncdc_ug', 'N2', 'Nursery 2', 2),
  ('lvl_nursery3', 'fw_ncdc_ug', 'N3', 'Nursery 3', 3);

-- Levels: Primary P1-P7
INSERT OR IGNORE INTO curriculum_levels (id, framework_id, code, name, sort_order) VALUES
  ('lvl_p1', 'fw_ncdc_ug', 'P1', 'Primary 1', 4),
  ('lvl_p2', 'fw_ncdc_ug', 'P2', 'Primary 2', 5),
  ('lvl_p3', 'fw_ncdc_ug', 'P3', 'Primary 3', 6),
  ('lvl_p4', 'fw_ncdc_ug', 'P4', 'Primary 4', 7),
  ('lvl_p5', 'fw_ncdc_ug', 'P5', 'Primary 5', 8),
  ('lvl_p6', 'fw_ncdc_ug', 'P6', 'Primary 6', 9),
  ('lvl_p7', 'fw_ncdc_ug', 'P7', 'Primary 7', 10);

-- Levels: Lower Secondary S1-S4 (O-Level)
INSERT OR IGNORE INTO curriculum_levels (id, framework_id, code, name, sort_order) VALUES
  ('lvl_s1', 'fw_ncdc_ug', 'S1', 'Senior 1', 11),
  ('lvl_s2', 'fw_ncdc_ug', 'S2', 'Senior 2', 12),
  ('lvl_s3', 'fw_ncdc_ug', 'S3', 'Senior 3', 13),
  ('lvl_s4', 'fw_ncdc_ug', 'S4', 'Senior 4', 14);

-- Levels: Upper Secondary S5-S6 (A-Level)
INSERT OR IGNORE INTO curriculum_levels (id, framework_id, code, name, sort_order) VALUES
  ('lvl_s5', 'fw_ncdc_ug', 'S5', 'Senior 5', 15),
  ('lvl_s6', 'fw_ncdc_ug', 'S6', 'Senior 6', 16);

-- Primary subjects (P1-P7)
INSERT OR IGNORE INTO curriculum_subjects (id, framework_id, level_id, name, code) VALUES
  ('subj_eng_p', 'fw_ncdc_ug', NULL, 'English', 'ENG'),
  ('subj_math_p', 'fw_ncdc_ug', NULL, 'Mathematics', 'MATH'),
  ('subj_sci_p', 'fw_ncdc_ug', NULL, 'Science', 'SCI'),
  ('subj_ss_p', 'fw_ncdc_ug', NULL, 'Social Studies', 'SS'),
  ('subj_re_p', 'fw_ncdc_ug', NULL, 'Religious Education', 'RE'),
  ('subj_ll_p', 'fw_ncdc_ug', NULL, 'Local Language', 'LL'),
  ('subj_pe_p', 'fw_ncdc_ug', NULL, 'Physical Education', 'PE'),
  ('subj_art_p', 'fw_ncdc_ug', NULL, 'Art and Craft', 'ART');

-- Lower Secondary subjects (S1-S4)
INSERT OR IGNORE INTO curriculum_subjects (id, framework_id, level_id, name, code) VALUES
  ('subj_eng_ls', 'fw_ncdc_ug', NULL, 'English Language', 'ENG'),
  ('subj_math_ls', 'fw_ncdc_ug', NULL, 'Mathematics', 'MATH'),
  ('subj_phys_ls', 'fw_ncdc_ug', NULL, 'Physics', 'PHY'),
  ('subj_chem_ls', 'fw_ncdc_ug', NULL, 'Chemistry', 'CHEM'),
  ('subj_bio_ls', 'fw_ncdc_ug', NULL, 'Biology', 'BIO'),
  ('subj_geo_ls', 'fw_ncdc_ug', NULL, 'Geography', 'GEO'),
  ('subj_hist_ls', 'fw_ncdc_ug', NULL, 'History', 'HIST'),
  ('subj_re_ls', 'fw_ncdc_ug', NULL, 'Religious Education', 'RE'),
  ('subj_lit_ls', 'fw_ncdc_ug', NULL, 'Literature in English', 'LIT'),
  ('subj_ent_ls', 'fw_ncdc_ug', NULL, 'Entrepreneurship', 'ENT'),
  ('subj_ict_ls', 'fw_ncdc_ug', NULL, 'ICT', 'ICT'),
  ('subj_agr_ls', 'fw_ncdc_ug', NULL, 'Agriculture', 'AGR'),
  ('subj_art_ls', 'fw_ncdc_ug', NULL, 'Art and Design', 'ART'),
  ('subj_pe_ls', 'fw_ncdc_ug', NULL, 'Physical Education', 'PE');

-- Upper Secondary subjects (S5-S6)
INSERT OR IGNORE INTO curriculum_subjects (id, framework_id, level_id, name, code) VALUES
  ('subj_phys_us', 'fw_ncdc_ug', NULL, 'Physics', 'PHY'),
  ('subj_chem_us', 'fw_ncdc_ug', NULL, 'Chemistry', 'CHEM'),
  ('subj_bio_us', 'fw_ncdc_ug', NULL, 'Biology', 'BIO'),
  ('subj_math_us', 'fw_ncdc_ug', NULL, 'Mathematics', 'MATH'),
  ('subj_econ_us', 'fw_ncdc_ug', NULL, 'Economics', 'ECON'),
  ('subj_geo_us', 'fw_ncdc_ug', NULL, 'Geography', 'GEO'),
  ('subj_hist_us', 'fw_ncdc_ug', NULL, 'History', 'HIST'),
  ('subj_lit_us', 'fw_ncdc_ug', NULL, 'Literature in English', 'LIT'),
  ('subj_ent_us', 'fw_ncdc_ug', NULL, 'Entrepreneurship', 'ENT'),
  ('subj_ict_us', 'fw_ncdc_ug', NULL, 'ICT', 'ICT'),
  ('subj_agr_us', 'fw_ncdc_ug', NULL, 'Agriculture', 'AGR'),
  ('subj_art_us', 'fw_ncdc_ug', NULL, 'Fine Art', 'ART'),
  ('subj_pe_us', 'fw_ncdc_ug', NULL, 'Physical Education', 'PE'),
  ('subj_re_us', 'fw_ncdc_ug', NULL, 'Religious Education', 'RE');

-- Government policies for education levels (stored as competencies for now)
INSERT OR IGNORE INTO curriculum_competencies (id, framework_id, name, definition) VALUES
  ('comp_primary', 'fw_ncdc_ug', 'Primary Education Policy', 'Uganda government policy: Universal Primary Education (UPE) - free primary education for all children.'),
  ('comp_secondary', 'fw_ncdc_ug', 'Secondary Education Policy', 'Uganda government policy: Universal Secondary Education (USE) - free secondary education for all children.'),
  ('comp_ncdc', 'fw_ncdc_ug', 'NCDC Curriculum Policy', 'National Curriculum Development Centre (NCDC) oversees curriculum development and implementation.'),
  ('comp_assessment', 'fw_ncdc_ug', 'Assessment Policy', 'Uganda National Examinations Board (UNEB) conducts national assessments at PLE, UCE, and UACE levels.');
