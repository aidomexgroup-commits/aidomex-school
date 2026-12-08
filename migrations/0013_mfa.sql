-- MFA for privileged roles
ALTER TABLE platform_users ADD COLUMN mfa_secret TEXT;
ALTER TABLE platform_users ADD COLUMN mfa_enabled INTEGER NOT NULL DEFAULT 0;