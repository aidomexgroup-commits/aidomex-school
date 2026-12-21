-- Public directory opt-in for schools
ALTER TABLE tenants ADD COLUMN is_public_listing INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tenants ADD COLUMN admissions_open INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tenants ADD COLUMN public_description TEXT;
ALTER TABLE tenants ADD COLUMN public_contact_email TEXT;
ALTER TABLE tenants ADD COLUMN public_contact_phone TEXT;
ALTER TABLE tenants ADD COLUMN public_address TEXT;
ALTER TABLE tenants ADD COLUMN public_country TEXT;
ALTER TABLE tenants ADD COLUMN public_region TEXT;
ALTER TABLE tenants ADD COLUMN public_district TEXT;
ALTER TABLE tenants ADD COLUMN institution_type TEXT DEFAULT 'other';

CREATE INDEX IF NOT EXISTS idx_tenants_public_listing ON tenants(is_public_listing);