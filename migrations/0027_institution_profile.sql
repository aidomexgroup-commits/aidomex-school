-- Rich institution onboarding, brand identity, public media and landing pages.
-- Additive only: the existing tenants row remains the single institution record.

ALTER TABLE tenants ADD COLUMN short_name TEXT;
ALTER TABLE tenants ADD COLUMN registration_number TEXT;
ALTER TABLE tenants ADD COLUMN institution_category TEXT;
ALTER TABLE tenants ADD COLUMN municipality TEXT;
ALTER TABLE tenants ADD COLUMN physical_address TEXT;
ALTER TABLE tenants ADD COLUMN postal_address TEXT;
ALTER TABLE tenants ADD COLUMN official_phone TEXT;
ALTER TABLE tenants ADD COLUMN alt_phone TEXT;
ALTER TABLE tenants ADD COLUMN official_email TEXT;
ALTER TABLE tenants ADD COLUMN website TEXT;
ALTER TABLE tenants ADD COLUMN year_established INTEGER;
ALTER TABLE tenants ADD COLUMN ownership_category TEXT;
ALTER TABLE tenants ADD COLUMN operating_status TEXT NOT NULL DEFAULT 'operating';
ALTER TABLE tenants ADD COLUMN brand_tagline TEXT;
ALTER TABLE tenants ADD COLUMN brand_motto TEXT;
ALTER TABLE tenants ADD COLUMN brand_primary TEXT DEFAULT '#092C70';
ALTER TABLE tenants ADD COLUMN brand_secondary TEXT DEFAULT '#0753C8';
ALTER TABLE tenants ADD COLUMN brand_accent TEXT DEFAULT '#F9B900';
ALTER TABLE tenants ADD COLUMN font_preference TEXT DEFAULT 'manrope';
ALTER TABLE tenants ADD COLUMN logo_presentation TEXT DEFAULT 'left';
ALTER TABLE tenants ADD COLUMN header_style TEXT DEFAULT 'light';
ALTER TABLE tenants ADD COLUMN about_json TEXT;
ALTER TABLE tenants ADD COLUMN academic_profile_json TEXT;
ALTER TABLE tenants ADD COLUMN admissions_profile_json TEXT;
ALTER TABLE tenants ADD COLUMN social_links_json TEXT;
ALTER TABLE tenants ADD COLUMN public_page_json TEXT;
ALTER TABLE tenants ADD COLUMN public_page_status TEXT NOT NULL DEFAULT 'draft';
ALTER TABLE tenants ADD COLUMN profile_updated_at TEXT;

-- Existing opted-in tenants keep their public page live after the migration.
UPDATE tenants SET public_page_status = 'published' WHERE is_public_listing = 1;

CREATE TABLE IF NOT EXISTS tenant_media_assets (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  r2_key TEXT NOT NULL UNIQUE,
  file_name TEXT,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  width INTEGER,
  height INTEGER,
  category TEXT,
  caption TEXT,
  description TEXT,
  alt_text TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_cover INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_tenant_media_tenant_kind ON tenant_media_assets(tenant_id, kind, sort_order);
CREATE INDEX IF NOT EXISTS idx_tenants_public_page ON tenants(public_page_status, is_public_listing);
