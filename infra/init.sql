-- Non-owner, non-superuser role used by the app (required for RLS to apply).
CREATE ROLE app LOGIN PASSWORD 'app' NOSUPERUSER NOBYPASSRLS;
GRANT CONNECT ON DATABASE freelance TO app;
CREATE EXTENSION IF NOT EXISTS vector;
