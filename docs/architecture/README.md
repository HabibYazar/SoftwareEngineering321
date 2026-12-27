# HMS Community - Final Architecture

**Final baseline:** 27 December 2026
**Architecture:** Modular Monolith
**Database schema:** Flyway V1-V32
**Architect:** Habib Yazar

## Final diagrams

- [C4 System Context](c4-context.mmd)
- [C4 Container Diagram](c4-container.mmd)
- [C4 Component Diagram](c4-components.mmd)
- [PostgreSQL V32 ER Diagram](database-er.mmd)
- [Final Clinical Workflow Sequence](mvp-sequence.mmd)

## Architecture

HMS Community consists of a React/TypeScript frontend served
through Nginx, a Java 21/Spring Boot modular-monolith backend
and a PostgreSQL 17 database.

The backend contains authentication, patient management,
staff management, appointments, examinations, medical records,
laboratory, inpatient care, bed management, facility mapping,
audit and analytics functionality.

Domain modules run in one backend deployment and share
a PostgreSQL database while organizing business logic into
service and repository layers.

## Deployment

Docker Compose starts five services in dependency order:

1. db - PostgreSQL
2. migrate - Flyway schema migrations and synthetic demo seeds
3. db-init - least-privilege database account and optional admin
4. backend - Spring Boot application
5. frontend - React application served by Nginx

The backend does not execute Flyway migrations on startup
in the final Compose configuration.

## Database diagram

The ER diagram is generated from the actual PostgreSQL
schema after successful Flyway V32 migration. It includes
physical tables and declared foreign-key relationships.
For readability, representative columns plus PK/FK columns
are displayed.

## Historical documentation

The Sprint 2 diagrams and UML class/sequence diagrams
are retained as historical snapshots of the earlier implementation.

They do not represent the complete final feature scope.

[Historical Sprint 2 architecture](../sprint-2/architecture.md)

## Architecture decisions

- [Modular monolith](../adr/0001-modular-monolith.md)
- [Network deployment](../adr/0002-on-prem-network.md)
- [API-first design](../adr/0004-api-first.md)
