-- =============================================================================
-- HMS Community | runtime database login of the backend (least privilege)
--
-- Run as the PostgreSQL superuser by the one-shot compose service db-init,
-- after the migrations:
--     psql -X -v ON_ERROR_STOP=1 -f db/setup/runtime-login.sql
-- Reads HMS_APP_DB_USER and HMS_APP_DB_PASSWORD from the environment (psql 15+).
-- No password is stored in this file or in a migration.
--
-- Idempotent: creates the login on the first run and re-applies its attributes,
-- password and membership on every run (new and existing volumes; a changed
-- HMS_APP_DB_PASSWORD takes effect on the next start).
--
-- Result: <HMS_APP_DB_USER> LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
--         NOREPLICATION NOBYPASSRLS, member of hms_app and of no other role.
--         Its privileges are exactly those the migrations grant to hms_app:
--         it cannot create, change or drop schema objects, cannot read audit_log
--         directly and cannot bypass the permission and audit triggers.
-- =============================================================================
\set ON_ERROR_STOP on
\getenv app_user HMS_APP_DB_USER
\getenv app_password HMS_APP_DB_PASSWORD

\if :{?app_user}
\else
DO $$ BEGIN RAISE EXCEPTION 'db-init: HMS_APP_DB_USER is not set'; END $$;
\endif
\if :{?app_password}
\else
DO $$ BEGIN RAISE EXCEPTION 'db-init: HMS_APP_DB_PASSWORD is not set'; END $$;
\endif

-- Refuse unsafe settings (never turn the superuser or the group role into the runtime login).
SELECT format('DO $chk$ BEGIN RAISE EXCEPTION %L; END $chk$', 'db-init: ' || problem)
FROM (VALUES
    (1, CASE WHEN :'app_user' !~ '^[a-z_][a-z0-9_]{0,62}$'
             THEN 'HMS_APP_DB_USER must be a lower-case PostgreSQL name (a-z, 0-9, _)' END),
    (2, CASE WHEN :'app_user' IN ('hms_app', 'postgres', current_user)
               OR EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'app_user' AND rolsuper)
             THEN format('%s is a superuser or the group role and cannot be the runtime login', :'app_user') END),
    (3, CASE WHEN char_length(:'app_password') < 12
             THEN 'HMS_APP_DB_PASSWORD must have at least 12 characters' END)
) AS c(n, problem)
WHERE problem IS NOT NULL
ORDER BY n
LIMIT 1
\gexec

-- Group role (created by V1; created here as well when this runs on its own before the first migration).
SELECT 'CREATE ROLE hms_app NOLOGIN'
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hms_app')
\gexec

SELECT format('CREATE ROLE %I LOGIN', :'app_user')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'app_user')
\gexec

SELECT format('ALTER ROLE %I WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT PASSWORD %L',
              :'app_user', :'app_password')
\gexec

-- Member of hms_app only.
SELECT format('REVOKE %I FROM %I', g.rolname, :'app_user')
FROM pg_auth_members m
JOIN pg_roles g ON g.oid = m.roleid
JOIN pg_roles u ON u.oid = m.member
WHERE u.rolname = :'app_user' AND g.rolname <> 'hms_app'
\gexec

SELECT format('GRANT hms_app TO %I', :'app_user')
WHERE NOT EXISTS (SELECT 1 FROM pg_auth_members m
                  JOIN pg_roles g ON g.oid = m.roleid
                  JOIN pg_roles u ON u.oid = m.member
                  WHERE g.rolname = 'hms_app' AND u.rolname = :'app_user')
\gexec

\pset tuples_only on
SELECT format('db-init: runtime login %s ready (superuser=%s, member of hms_app=%s)',
              rolname, rolsuper, pg_has_role(rolname, 'hms_app', 'MEMBER'))
FROM pg_roles WHERE rolname = :'app_user';
