-- Additive migration for an already-deployed DB. Adds the optional home Geo /
-- Region of each user (Admin -> Users & Roles). Both nullable; the API checks
-- the Region belongs to the Geo. Descriptive only — Geo Head / Delivery Manager
-- ownership stays in user_geos / user_accounts.
-- Safe to run once. Fresh installs get these columns from tables/02_users_roles.sql.

BEGIN;

ALTER TABLE users ADD COLUMN IF NOT EXISTS geo_id UUID REFERENCES geos(id);
ALTER TABLE users ADD COLUMN IF NOT EXISTS region_id UUID REFERENCES regions(id);
CREATE INDEX IF NOT EXISTS idx_users_geo_id ON users(geo_id);
CREATE INDEX IF NOT EXISTS idx_users_region_id ON users(region_id);

COMMIT;
