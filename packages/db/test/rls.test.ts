import { describe, it } from "vitest";

// TODO (Phase 1, exit criterion): start Postgres with Testcontainers (pgvector image), apply migrations,
// connect as the non-owner `app` role, insert rows for tenant A and B, and assert that
// withTenant(A) cannot read tenant B rows through EVERY repository.
describe("tenant isolation", () => {
  it.todo("tenant A cannot read tenant B rows through every repository");
});
