# Runbook
- Local: `docker compose -f infra/docker-compose.yml up -d`, then run `infra/init.sql` once to create the non-owner `app` role.
- Migrations: `pnpm db:generate`, then apply `packages/db/migrations/0001_rls.sql` after the generated schema migration. Never edit an applied migration.
- App connects with DATABASE_URL (role `app`); migrations use DATABASE_MIGRATION_URL (owner).
- Import-boundary rule to add: apps -> services -> (ai, db, graph-engine, estimation, documents) -> ontology.
