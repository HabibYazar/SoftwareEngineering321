# Final Docker Deployment Architecture

## Services

The final `compose.yaml` defines five services:

| Service | Responsibility |
|---|---|
| db | PostgreSQL 17 and persistent volume |
| migrate | Flyway 11.7.2 migrations V1-V32 and demo seeds |
| db-init | Runtime database user and optional administrator bootstrap |
| backend | Java 21 Spring Boot modular monolith |
| frontend | React/TypeScript application served by Nginx |

## Startup order

`db -> migrate -> db-init -> backend -> frontend`

Database health is checked before migrations. Migration and
initialization services must finish successfully before
the backend starts. The frontend depends on backend health.

## Security boundaries

The backend connects using the least-privileged application
database account, not the PostgreSQL schema owner.

Only the migration and initialization services receive
the schema-owner database credentials.

The frontend and backend bind to loopback host ports
(default 80 and 8080). PostgreSQL is not exposed on a host port.

This is a local demonstration configuration, not a production
clinical deployment.

## Persistence

PostgreSQL data is stored in the `hms_postgres` named volume.

`docker compose down` preserves database contents.
`docker compose down -v` removes volumes and must not be used
unless database deletion is intentional.

## Running

```bash
docker compose up --build -d
docker compose ps
```
