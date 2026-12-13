-- Hand-written: the database role of kitchen-service, with access to its own schema only, like the
-- roles of `service_db_roles` and `service_roles_use_sequences` (the `kitchen` schema did not exist
-- then, so this comes after `kitchen_schema`).
--
-- A role belongs to the whole Postgres server, not to one database: the shadow database of
-- `migrate dev` runs this file again on the same server, so the role is created only if missing.
-- No password here: libs/database/scripts/set-role-passwords.mjs sets it after the migrations,
-- and until then the role cannot log in.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'kitchen_service') THEN
    CREATE ROLE kitchen_service LOGIN;
  END IF;
END $$;

-- Data only (no CREATE, ALTER or DROP): the schema changes through migrations.
-- DEFAULT PRIVILEGES covers tables and sequences that later migrations create in the schema.
GRANT USAGE ON SCHEMA "kitchen" TO kitchen_service;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA "kitchen" TO kitchen_service;
ALTER DEFAULT PRIVILEGES IN SCHEMA "kitchen" GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO kitchen_service;

-- The outbox id is BIGSERIAL: an INSERT needs USAGE on its sequence (nextval only).
GRANT USAGE ON ALL SEQUENCES IN SCHEMA "kitchen" TO kitchen_service;
ALTER DEFAULT PRIVILEGES IN SCHEMA "kitchen" GRANT USAGE ON SEQUENCES TO kitchen_service;
