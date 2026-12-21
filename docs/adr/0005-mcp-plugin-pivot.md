# ADR 0005: MCP Plugin Pivot (Client-Configurable Extension)
- Status: accepted

## Context
Instead of building a standalone multi-page SaaS platform where freelancers host their profiles and manage everything in a custom UI, the target integration is an **extension / plugin** that connects to a freelancer's **existing chatbot on their own webpage**.

## Decision
1. Expose the core capabilities as a **hosted, client-configurable MCP server** (`packages/mcp-server` mounted at `apps/web/app/api/mcp`) using `@modelcontextprotocol/sdk` (`WebStandardStreamableHTTPServerTransport`).
2. Support **client-side configuration** via HTTP headers (`x-tenant-id`, `x-llm-provider`, `x-llm-model`, `x-llm-api-key`, and per-role `x-llm-*` overrides), falling back to server environment defaults (e.g., Google Gemini free tier for testing).
3. Provide 5 MCP tools covering the full client-convincing workflow:
   - `ingest_cv_facts` (structured CV extraction with verbatim quotes)
   - `query_freelancer_profile` (grounded Q&A with `[fact:<uuid>]` citations)
   - `plan_project_from_requirements` (methodology graph traversal + capability matching + missing discovery questions from the client's *cahier des charges*)
   - `estimate_project_plan` (PERT + seeded Monte Carlo P50/P80 hours, calendar days, and integer-cent pricing)
   - `generate_client_pitch` (combines cited experiences, plan of work, and estimate)
4. Keep the MCP server stateless-capable so it can run on **free-tier hosting** (e.g. Vercel + Neon/Supabase) as well as AWS ECS Fargate (`infra/terraform/`).

## Consequences
- `apps/web` acts primarily as the hosted MCP/API runtime (`/api/mcp`, `/api/health`) rather than a full dashboard UI.
- Existing hard rules (pure engines, Zod at every boundary, `tenantId` from auth/headers not model output, prices computed in code) remain strictly enforced.
