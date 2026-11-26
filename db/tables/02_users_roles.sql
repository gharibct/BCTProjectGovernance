-- Users & Roles (UX requirements §4.14 Admin — Users & Roles).
-- Auth is LDAP/Entra-based by default; `password_hash` holds a local scrypt
-- hash for the optional AUTH_TYPE=password mode (null = no local password set,
-- so that user can only sign in under a non-password auth mode). MFA enrollment
-- is tracked here.

CREATE TABLE roles (
    id UUID PRIMARY KEY,
    code TEXT NOT NULL UNIQUE, -- ADMIN, CXO, ACCOUNT_MANAGER, GEO_HEAD, PROJECT_MANAGER, TEAM_MEMBER, DELIVERY_EXCELLENCE, PMO
    name TEXT NOT NULL,
    description TEXT
);

-- 'CXO' covers the C-level executives (CEO, CDO, CHRO, etc.) read-mostly access
-- group described in UX §2 (originally bundled with GEO Head under
-- 'EXECUTIVE' — GEO Head has since split out into its own 'GEO_HEAD' role,
-- alongside the net-new 'ACCOUNT_MANAGER' role).
CREATE TABLE users (
    id UUID PRIMARY KEY,
    ldap_username TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    role_id UUID NOT NULL REFERENCES roles(id),
    -- Optional home Geo / Region of the user (Admin -> Users & Roles). Purely
    -- descriptive; ownership scoping is user_geos / user_accounts, not these.
    geo_id UUID REFERENCES geos(id),
    region_id UUID REFERENCES regions(id),
    is_active BOOLEAN NOT NULL,
    password_hash TEXT,
    entra_oid TEXT, -- Entra object ID, bound on first Entra sign-in (AUTH_TYPE=entra)
    mfa_enrolled BOOLEAN NOT NULL,
    mfa_enrolled_at TIMESTAMPTZ,
    last_login_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX idx_users_role_id ON users(role_id);
CREATE INDEX idx_users_is_active ON users(is_active);
CREATE INDEX idx_users_geo_id ON users(geo_id);
CREATE INDEX idx_users_region_id ON users(region_id);
CREATE UNIQUE INDEX idx_users_entra_oid ON users(entra_oid) WHERE entra_oid IS NOT NULL;

CREATE TRIGGER trg_users_updated_at BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- DE Account Allocation: the Delivery Excellence auditor assigned to an account
-- (independent of projects.delivery_excellence_id). Added here rather than in
-- 01_reference_data.sql because it references users, which is created after it.
ALTER TABLE accounts ADD COLUMN delivery_excellence_id UUID REFERENCES users(id);
ALTER TABLE accounts ADD COLUMN de_allocated_at TIMESTAMPTZ; -- set when a DE is assigned/changed via DE Account Allocation
CREATE INDEX idx_accounts_delivery_excellence_id ON accounts(delivery_excellence_id);
