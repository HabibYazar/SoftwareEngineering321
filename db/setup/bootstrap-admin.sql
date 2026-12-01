-- =============================================================================
-- HMS Community | first administrator (deployment step of the local Docker demo)
--
-- Run as the PostgreSQL superuser by the one-shot compose service db-init,
-- after the migrations:
--     psql -X -v ON_ERROR_STOP=1 -f db/setup/bootstrap-admin.sql
-- Reads HMS_BOOTSTRAP_ADMIN_USERNAME and HMS_BOOTSTRAP_ADMIN_PASSWORD (optional:
-- HMS_BOOTSTRAP_ADMIN_FIRST_NAME, HMS_BOOTSTRAP_ADMIN_LAST_NAME) from the
-- environment - the same variables and rules as AdministratorBootstrap in the
-- backend. The backend cannot do this step with its least-privilege login,
-- because security_bootstrap_admin() is revoked from PUBLIC (docs/database/README.md §1).
--
--   * Runs only when both values are set and no administrator exists; existing
--     accounts are never changed. security_bootstrap_admin() itself refuses a
--     second administrator (HS008) and sets must_change_password.
--   * Username ^[a-z0-9._-]{3,50}$ (lower-cased); password 12 characters to 72 bytes.
--   * The password is stored only as a BCrypt hash ({bcrypt} prefix, pgcrypto,
--     cost 12 - the format of db/seed) and is never printed.
--   * An incomplete or invalid setting is reported and skipped; like the
--     backend, it does not stop the stack.
-- =============================================================================
\set ON_ERROR_STOP on
\getenv admin_user HMS_BOOTSTRAP_ADMIN_USERNAME
\getenv admin_password HMS_BOOTSTRAP_ADMIN_PASSWORD
\getenv admin_first HMS_BOOTSTRAP_ADMIN_FIRST_NAME
\getenv admin_last HMS_BOOTSTRAP_ADMIN_LAST_NAME
\if :{?admin_user}
\else
\set admin_user ''
\endif
\if :{?admin_password}
\else
\set admin_password ''
\endif
\if :{?admin_first}
\else
\set admin_first ''
\endif
\if :{?admin_last}
\else
\set admin_last ''
\endif

-- skip_reason stays unset (NULL) when the administrator is to be created.
SELECT CASE
           WHEN btrim(:'admin_user') = '' AND :'admin_password' = ''
               THEN 'not configured (HMS_BOOTSTRAP_ADMIN_USERNAME / HMS_BOOTSTRAP_ADMIN_PASSWORD are empty)'
           WHEN btrim(:'admin_user') = '' OR :'admin_password' = ''
               THEN 'HMS_BOOTSTRAP_ADMIN_USERNAME and HMS_BOOTSTRAP_ADMIN_PASSWORD must be set together'
           WHEN lower(btrim(:'admin_user')) !~ '^[a-z0-9._-]{3,50}$'
               THEN 'the username must match ^[a-z0-9._-]{3,50}$'
           WHEN char_length(:'admin_password') < 12 OR octet_length(convert_to(:'admin_password', 'UTF8')) > 72
               THEN 'the password must be at least 12 characters and at most 72 bytes'
           WHEN EXISTS (SELECT 1 FROM staff_members s JOIN roles r ON r.id = s.role_id WHERE r.code = 'Administrator')
               THEN 'an administrator already exists'
       END AS skip_reason
\gset

\pset tuples_only on
\if :{?skip_reason}
\echo 'db-init: administrator bootstrap skipped:' :skip_reason
\else
CREATE EXTENSION IF NOT EXISTS pgcrypto;
SELECT format('db-init: first administrator %s created (account %s); it must change the password at first login. '
              'Remove HMS_BOOTSTRAP_ADMIN_PASSWORD from .env.', lower(btrim(:'admin_user')), account_id)
FROM (SELECT security_bootstrap_admin(coalesce(nullif(btrim(:'admin_first'), ''), 'Sistem'),
                                      coalesce(nullif(btrim(:'admin_last'), ''), 'Yöneticisi'),
                                      lower(btrim(:'admin_user')),
                                      '{bcrypt}' || crypt(:'admin_password', gen_salt('bf', 12))) AS account_id) AS created;
\endif
