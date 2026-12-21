# Freelance AI Platform

A TypeScript **client-configurable MCP server & plugin** for freelancers (Data Science and AI first) to integrate with an existing chatbot on their own webpage: CV ingestion into citable facts, grounded Q&A with `[fact:<uuid>]` citations, methodology-driven work planning from a client's *cahier des charges*, and PERT/Monte Carlo effort & budget estimation. (See [ADR 0005](docs/adr/0005-mcp-plugin-pivot.md).)

This repository is the **scaffold** generated from *Implementation plan v1.0 (15 December 2026)*. Some parts are working code with tests, others are deliberate stubs. Section 2 tells you exactly which.

---

## Table of contents

1. [What you need before starting](#1-what-you-need-before-starting)
2. [What is done and what is a stub](#2-what-is-done-and-what-is-a-stub)
3. [Step-by-step setup](#3-step-by-step-setup)
4. [Verify that everything works](#4-verify-that-everything-works)
5. [Run the apps](#5-run-the-apps)
   - [Integrate with your portfolio (step-by-step)](#51-integrate-with-your-portfolio-step-by-step)
6. [Project map](#6-project-map)
7. [The six hard rules](#7-the-six-hard-rules)
8. [Daily workflow](#8-daily-workflow)
9. [Recipes](#9-recipes)
10. [Build order (what to do next)](#10-build-order-what-to-do-next)
11. [Managing the cloud on AWS](#11-managing-the-cloud-on-aws)
12. [Troubleshooting](#12-troubleshooting)
13. [Conventions](#13-conventions)

---

## 1. What you need before starting

| Tool | Version | Check with | Install |
|---|---|---|---|
| Node.js | 20.11 or newer (LTS) | `node -v` | https://nodejs.org or `nvm install 20` |
| pnpm | 9.x (managed by Corepack) | `pnpm -v` | `corepack enable` (ships with Node) |
| Docker + Compose | any recent | `docker compose version` | https://docs.docker.com/get-docker/ |
| Git | any | `git --version` | your package manager |
| AWS CLI v2 | 2.x (for cloud deploys) | `aws --version` | https://docs.aws.amazon.com/cli/ |
| Terraform | 1.6+ (for AWS IaC) | `terraform -v` | https://developer.hashicorp.com/terraform/install |

Optional but useful: `psql` (PostgreSQL client) to inspect the database. If you do not have it, every `psql` command below can be run through Docker instead (both forms are shown).

---

## 2. What is done and what is a stub

| Area | State | Notes |
|---|---|---|
| `packages/ontology` | **Done** | Zod contracts for facts, method nodes, transitions, context fields, money |
| `packages/graph-engine` | **Working, v1** | `validateGraph`, `evalCondition`, `resolveEntryPoints`, `nextNodes`, `explorePaths`, `missingFields`, `matchCapabilities`. 7 tests pass (unit, property, scenario) |
| `packages/estimation` | **Working, v1** | PERT, seeded Monte Carlo (P50/P80), pricing, critical path. 3 tests pass |
| `packages/ai` | **Working, v1** | Model roles + `@ai-sdk/google` (`getLanguageModel`, `getEmbeddingModel`, `mergeLlmEnv`), `extractKnowledge`, `answerWithCitations`, prompt-injection wrapper, output sanitizer, citation validator. 5 tests pass |
| `packages/services` | **Working, v1** | `ingestCvFacts`, `queryFreelancerProfile`, `planProjectFromRequirements`, `estimateProjectPlan`, `generateClientPitch`. 3 tests pass |
| `packages/mcp-server` | **Working, v1** | `createFreelanceMcpServer` registering all 5 MCP tools via `@modelcontextprotocol/sdk` |
| `packages/db` | **Partial** | Drizzle schema for all tables, initial SQL migration generated (`0000_medical_freak.sql`), RLS migration (`0001_rls.sql`), `withTenant` helper. The cross-tenant isolation test is a `todo` |
| `graphs/data-science/v1` | **Sample** | 11 nodes, 12 transitions, one churn-prediction scenario. Replace in Phase 4 |
| `apps/web` | **Working MCP host** | `/api/mcp` (Streamable HTTP MCP endpoint with client-side LLM header overrides + CORS), `/api/health`, `standalone` output, `Dockerfile`, i18n message files |
| `apps/worker` | **Skeleton** | pg-boss starts and registers the 4 queues with placeholder handlers, `build`/`start` scripts, `Dockerfile` |
| `infra/terraform` | **Ready (v1)** | AWS VPC, RDS PostgreSQL 16, S3 uploads bucket, ECR repos, ECS Fargate (`web` + `worker`), ALB, Secrets Manager, CloudWatch Logs |
| `packages/documents`, `services`, `mcp-server`, `config` | **Partial / Skeleton** | `config` env schema validated with Zod; `documents`, `services`, `mcp-server` have contracts and TODO markers |
| Auth, tRPC, React Flow editor, LangGraph agent, proposals export | **Not started** | Phases 1 to 6 of the plan |

> Verified baseline: `pnpm test`, `pnpm graph:validate`, `pnpm typecheck`, `pnpm lint`, `pnpm build`, and `terraform validate` all pass. Local DB runtime tests (Postgres + MinIO via Docker) require starting Docker Compose first.

---

## 3. Step-by-step setup

### Step 1. Unzip and enter the project

```bash
unzip freelance-ai-platform.zip
cd freelance-ai-platform
```

### Step 2. Initialize Git (recommended before anything else)

```bash
git init
git add .
git commit -m "chore: initial scaffold from implementation plan v1.0"
```

### Step 3. Enable pnpm

```bash
corepack enable
pnpm -v        # should print 9.x
```

If `corepack` is not found, install pnpm directly: `npm install -g pnpm@9`.

### Step 4. Install dependencies

```bash
pnpm install
```

What this does:
- Installs every workspace package (`apps/*`, `packages/*`).
- Creates `pnpm-lock.yaml`. **Commit it.** The plan requires pinned versions through the lockfile.
- `.npmrc` sets `minimum-release-age=20160` (14 days in minutes), so releases younger than 14 days are skipped, as the plan requires. If your pnpm version does not support this setting it is ignored; in that case check release dates manually.

### Step 5. Create your environment file

```bash
cp .env.example .env
```

Open `.env` and review each variable:

| Variable | Purpose | Local default |
|---|---|---|
| `DATABASE_URL` | App connection. Uses the **non-owner** role `app` so RLS applies | `postgres://app:app@localhost:5432/freelance` |
| `DATABASE_MIGRATION_URL` | Owner connection, used only for migrations | `postgres://postgres:postgres@localhost:5432/freelance` |
| `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` | Object storage (SeaweedFS S3 locally, Amazon S3 in AWS) | Local defaults in the file |
| `BETTER_AUTH_SECRET` | Session signing secret | change it (`openssl rand -hex 32`) |
| `LLM_EXTRACT`, `LLM_CHAT`, `LLM_PLAN`, `LLM_EMBED` | Model per role, format `provider:model` | placeholders, set when you wire a provider |
| `TURNSTILE_SECRET`, `RESEND_API_KEY` | Bot protection and email | empty until Phase 3 / 5 |

Next.js only reads env files inside `apps/web`, so also run:

```bash
cp .env apps/web/.env.local
```

Never commit `.env` or `.env.local` (both are in `.gitignore`).

### Step 6. Start Postgres and S3 (SeaweedFS)

```bash
docker compose -f infra/docker-compose.yml up -d
docker compose -f infra/docker-compose.yml ps     # both services should be "running"
```

- Postgres (with pgvector) on `localhost:5432`, database `freelance`.
- Local S3-compatible object storage (SeaweedFS) on `localhost:9000`.

### Step 7. Create the app role and enable pgvector (one time)

This step matters: **if the app connects as the table owner or a superuser, Row-Level Security is silently bypassed.** `infra/init.sql` creates the safe `app` role.

> **Which command should I use?**  
> If Postgres is running in Docker (Step 6) and you do **not** have `psql` installed locally, use the **Docker** command below. Only use the direct `psql` command if `psql` is installed on your host machine.

**Through Docker — Windows PowerShell (recommended on Windows):**

```powershell
Get-Content infra/init.sql -Raw | docker compose -f infra/docker-compose.yml exec -T postgres psql -U postgres -d freelance
```

**Through Docker — Bash / macOS / Linux:**

```bash
docker compose -f infra/docker-compose.yml exec -T postgres \
  psql -U postgres -d freelance < infra/init.sql
```

**Direct (only if `psql` is installed locally):**

```bash
psql postgres://postgres:postgres@localhost:5432/freelance -f infra/init.sql
```

Expected output: `CREATE ROLE`, `GRANT`, `CREATE EXTENSION`. If you see `role "app" already exists`, you already did this step.

### Step 8. Generate and apply the database schema

`pnpm db:generate` and `pnpm db:migrate` always run **directly on your host machine** (not inside Docker) and connect to Postgres over `localhost:5432` using `DATABASE_MIGRATION_URL` from `.env`.

1. Load `.env` into your shell first:

   **Windows PowerShell:**
   ```powershell
   Get-Content .env | ForEach-Object {
     if ($_ -match '^([^#][^=]+)=(.*)$') { [Environment]::SetEnvironmentVariable($matches[1].Trim(), $matches[2].Trim(), 'Process') }
   }
   ```

   **Bash / macOS / Linux:**
   ```bash
   set -a; source .env; set +a
   ```

2. Run Drizzle migrations:
   ```bash
   pnpm db:generate     # optional if schema.ts changed; writes SQL into packages/db/migrations/
   pnpm db:migrate      # applies migrations using DATABASE_MIGRATION_URL
   ```

### Step 9. Apply the Row-Level Security migration

`packages/db/migrations/0001_rls.sql` enables and **forces** RLS with a `tenant_isolation` policy on every tenant table, then grants the `app` role access. It is applied via `psql` because it is not generated by `drizzle-kit`.

**Through Docker — Windows PowerShell:**

```powershell
Get-Content packages/db/migrations/0001_rls.sql -Raw | docker compose -f infra/docker-compose.yml exec -T postgres psql -U postgres -d freelance
```

**Through Docker — Bash / macOS / Linux:**

```bash
docker compose -f infra/docker-compose.yml exec -T postgres \
  psql -U postgres -d freelance < packages/db/migrations/0001_rls.sql
```

**Direct (only if `psql` is installed locally):**

```bash
psql "$DATABASE_MIGRATION_URL" -f packages/db/migrations/0001_rls.sql
```

Why it is separate: drizzle-kit does not track this file. Once you are comfortable, convert it into a tracked custom migration with `pnpm --filter @freelance/db exec drizzle-kit generate --custom --name=rls` and paste the SQL in. **Never edit a migration after it has been applied.**

### Step 10. Quick database sanity check

**Through Docker (PowerShell or Bash):**

```bash
docker compose -f infra/docker-compose.yml exec -T postgres \
  psql "postgres://app:app@localhost:5432/freelance" -c "select count(*) from facts;"
```

**Direct (only if `psql` is installed locally):**

```bash
psql "$DATABASE_URL" -c "select count(*) from facts;"
```

Expected: an error `unrecognized configuration parameter "app.tenant_id"` or `0` rows depending on the setting. The error is good news: it proves RLS is active, because a query without a tenant context is refused. Inside the app, queries always run through `withTenant`, which sets `app.tenant_id` first.

---

## 4. Verify that everything works

Run these in order. Each one should end without errors.

```bash
pnpm test               # unit + property + scenario tests
pnpm graph:validate     # validates graphs/*/v*/ against the engine rules
pnpm typecheck          # tsc --noEmit in every package
pnpm lint               # Biome
```

Expected results:
- `pnpm test`: graph-engine 7 passed, estimation 3 passed, ai 2 passed; db shows 1 `todo`; other packages report no tests (this is allowed).
- `pnpm graph:validate`: prints `data-science/v1: OK`.
- `pnpm lint`: the generated code was written compactly, so Biome may complain about formatting. Fix it automatically, then commit:
  ```bash
  pnpm exec biome check --write .
  ```

Run a single package only:

```bash
pnpm --filter @freelance/graph-engine test
pnpm --filter @freelance/estimation test
```

---

## 5. Run the apps

### Web app

```bash
pnpm --filter @freelance/web dev
```

Open http://localhost:3000. You should see the placeholder home page. The route `/f/anything` shows the public-page stub with the AI notice.

### Worker

The worker uses pg-boss, which creates its own `pgboss` schema on first start. The restricted `app` role cannot create schemas, so run the worker with the owner URL locally:

```bash
set -a; source .env; set +a
DATABASE_URL="$DATABASE_MIGRATION_URL" pnpm --filter @freelance/worker dev
```

You should see `worker started`. In production, give pg-boss its own credentials or pre-create its schema.

### MCP Plugin endpoint (`/api/mcp`)

Once `apps/web` is running (locally at `http://localhost:3000/api/mcp` or hosted online), any MCP-compatible chatbot or agent can connect using Streamable HTTP and configure its own tenant + LLM settings via headers:

| Header | Required | Purpose | Example |
|---|---|---|---|
| `x-tenant-id` | Optional (defaults to `DEFAULT_TENANT_ID`) | Freelancer tenant UUID | `00000000-0000-0000-0000-000000000001` |
| `x-llm-provider` | Optional | Override server LLM provider | `google` |
| `x-llm-model` | Optional | Override server model name | `gemini-2.5-flash` |
| `x-llm-api-key` | Optional | Client-supplied LLM API key | `AIza...` |
| `x-llm-extract` / `x-llm-chat` / `x-llm-plan` | Optional | Per-role `provider:model` override | `google:gemini-2.5-pro` |

**Exposed MCP tools:**
1. `ingest_cv_facts` — extract structured, citable facts with verbatim quotes from CV text.
2. `query_freelancer_profile` — grounded Q&A over CV facts with `[fact:<uuid>]` citations.
3. `plan_project_from_requirements` — turn a client's *cahier des charges* into an ordered plan of work, capability match, and next discovery questions.
4. `estimate_project_plan` — deterministic PERT / Monte Carlo P50 & P80 effort hours, calendar days, and integer-cent price ranges.
5. `generate_client_pitch` — combined client-ready pitch (cited experiences + plan of work + estimate).

Example MCP client config (`mcpServers`):

```json
{
  "mcpServers": {
    "freelance-ai-plugin": {
      "url": "https://your-hosted-domain.example/api/mcp",
      "headers": {
        "x-tenant-id": "00000000-0000-0000-0000-000000000001",
        "x-llm-provider": "google",
        "x-llm-model": "gemini-2.5-flash",
        "x-llm-api-key": "YOUR_GEMINI_API_KEY"
      }
    }
  }
}
```

#### Quick local test (no Docker or Postgres required)

1. Start the web server:
   ```bash
   pnpm --filter @freelance/web dev
   ```
2. Verify health and list the 5 MCP tools (PowerShell):
   ```powershell
   Invoke-RestMethod http://localhost:3000/api/health

   Invoke-RestMethod -Method Post -Uri http://localhost:3000/api/mcp `
     -ContentType "application/json" `
     -Headers @{ Accept = "application/json, text/event-stream" } `
     -Body '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
   ```
3. Or with `curl` (Bash / Git Bash):
   ```bash
   curl http://localhost:3000/api/health
   curl -X POST http://localhost:3000/api/mcp \
     -H "Content-Type: application/json" \
     -H "Accept: application/json, text/event-stream" \
     -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
   ```

### Everything at once

```bash
pnpm dev     # Turborepo runs all `dev` scripts in parallel
```

---

## 5.1 Integrate with your portfolio (step-by-step)

You can attach this platform as a live **AI Portfolio & Project Scoping extension** to your personal website (for example [`8-chems/8-chems.github.io`](https://github.com/8-chems/8-chems.github.io/tree/develop) or any static/React/HTML portfolio).

### 0. How it works

```
Visitor's browser (your portfolio, e.g. GitHub Pages)       Freelance AI Platform (Next.js server)
 ┌──────────────────────────────────────────────────┐       ┌────────────────────────────────────────┐
 │ 1. Visitor opens your "AI Assistant" tab/iframe  │       │ /f/<slug>?embed=1&cvUrl=...            │
 │ 2. App loads your public cv.json via /api/fetch-cv├──────►│ • Parses CV + builds semantic graph    │
 │ 3. Visitor asks Q&A, tests examples or template  │       │ • Runs rules (R1–R7, F1–F7, M1–M7)     │
 │ 4. Optional: external chatbot calls /api/mcp     ├──────►│ • Optional LLM key (server env or ⚙)   │
 └──────────────────────────────────────────────────┘       └────────────────────────────────────────┘
```

- **Portfolio stays static**: GitHub Pages only serves your static site + `cv.json`. The Next.js app (`apps/web`) runs on Vercel/Render/AWS and holds any server-side `GOOGLE_GENERATIVE_AI_API_KEY` (never commit keys to a static portfolio repo).
- **Zero-LLM / offline search fallback**: Even without an LLM API key, the app extracts skills deterministically using the controlled vocabulary (`extractFactsLocally`), builds the hierarchical semantic graph, infers capabilities (`F1`–`F7`, `R1`–`R7`, `M1`–`M7`), and computes PERT/Monte Carlo estimates.

### Step 1. Personalize your CV & export `cv.json`

1. Open the app locally (`pnpm --filter @freelance/web dev` → `http://localhost:3000`).
2. Stay in **Freelancer view (Me)** and set **My display name**, **Availability**, and **Rates, capacity and certifications** (including EU location and GDPR certificate if applicable).
3. Click **Personalize CV & skills**:
   - Edit your CV in **Text**, add/remove individual **Skills**, or import an existing **JSON** / **JSON URL**.
   - Click **Extract CV graph** and inspect the **Freelancer CV** graph tab to verify your skills and `SUBSKILL_OF` hierarchy.
4. Switch to the **JSON** tab and click **Copy / Export JSON**.

### Step 2. Host `cv.json` in your portfolio repository

Save the exported JSON as `public/cv.json` (for React/Vite/CRA like `8-chems.github.io`) or `cv.json` at the site root (for plain HTML):

```json
{
  "name": "Your Name",
  "headline": "Data Scientist & AI/MLOps Freelancer",
  "euBased": true,
  "dataProtectionCertificate": true,
  "availabilityHours": 30,
  "hourlyRate": 85,
  "currency": "EUR",
  "languages": ["French", "English"],
  "skills": [
    { "name": "Python", "level": "expert", "yearsUsed": 7 },
    { "name": "Machine Learning", "level": "expert", "yearsUsed": 6 },
    { "name": "RAG", "level": "advanced", "yearsUsed": 3 },
    { "name": "Docker", "level": "advanced", "yearsUsed": 4 }
  ],
  "projects": [
    {
      "title": "Retail Demand Forecast",
      "domain": "Retail",
      "rating": 4.8,
      "onTime": true,
      "skills": ["Prophet", "FastAPI", "Docker"]
    }
  ]
}
```

Push `cv.json` to your portfolio repo so it is publicly reachable (e.g. `https://8-chems.github.io/cv.json`).

### Step 3. Choose your deployment mode (100% Static Files OR Node Server)

#### Option 3A — 100% Static Files (no AWS, no Docker, no Node server) — recommended for `myportfolio-src` → `8-chems.github.io`

All core engines (`graph-engine`, `estimation`, `ontology`, semantic knowledge graph, vocabulary extraction, and grounded Q&A) run **100% in the browser** in static mode (`STATIC_EXPORT=1`).

1. **Automatic CI/CD (`.github/workflows/deploy-static.yml`)**:
   - Every push to `main` builds the static bundle (`NEXT_PUBLIC_BASE_PATH="/ai-studio"`), uploads `apps/web/out` as an artifact, and—when a `PORTFOLIO_PUSH_TOKEN` repo secret (fine-grained PAT with `Contents: Read & Write` on `8-chems/myportfolio-src`) is configured—automatically commits and pushes the new static files into `8-chems/myportfolio-src/public/ai-studio/`.
2. **Manual local export** into your `myportfolio-src` source repo:

   **PowerShell:**
   ```powershell
   $env:NEXT_PUBLIC_BASE_PATH="/ai-studio"
   pnpm --filter @freelance/web build:static -- --out=../../../myportfolio-src/public/ai-studio
   ```

   **Bash / macOS / Linux:**
   ```bash
   NEXT_PUBLIC_BASE_PATH="/ai-studio" \
     pnpm --filter @freelance/web build:static -- --out=../../../myportfolio-src/public/ai-studio
   ```

   *(If you omit `--out=...`, the static files are written to `apps/web/out/` so you can copy them manually into `myportfolio-src/public/ai-studio/`.)*

3. In `myportfolio-src`, build and deploy to `8-chems.github.io` as usual (`npm run deploy` / `gh-pages`). The static Client View will be live at `https://8-chems.github.io/ai-studio/client/` (or `/ai-studio/f/chems/`).

> **Note on Client View isolation:** In `/client/`, `/f/<slug>/`, or `/?view=client`, the **Freelancer view (Me)** switcher and CV/API-key settings are **hidden**, so portfolio visitors only see the Client View.

#### Option 3B — Hosted Node Server (free tier on Vercel or Render, for server-side LLM keys & `/api/mcp`)

Deploy `apps/web` on Vercel or Render (see [Section 11.0](#110-free-tier-hosting-option-recommended-for-testing--early-launch)):
- **Build command**: `pnpm --filter @freelance/web build`
- **Environment variables**: set `GOOGLE_GENERATIVE_AI_API_KEY` and `LLM_EXTRACT` / `LLM_CHAT` / `LLM_PLAN` if you want AI-phrased answers without requiring visitors to enter their own key.
- `apps/web/next.config.ts` already sets `Content-Security-Policy: frame-ancestors 'self' https://8-chems.github.io https://*.github.io http://localhost:*` so your portfolio can embed it in an `<iframe>`.

### Step 4. Embed the Client View in `myportfolio_src`

Point the `<iframe>` to either your static path (`/ai-studio/client/`) or your hosted Next.js URL (`/f/chems`) with the integration query parameters:

| Parameter | Purpose | Example |
|---|---|---|
| `embed=1` | Hides the outer header/theme bar for clean iframe embedding | `embed=1` |
| `name=...` | Sets the freelancer display name (`{name}` instead of generic wording) | `name=Chemseddine%20Berbague` |
| `cvUrl=...` | Automatically fetches & loads your hosted `cv.json` on mount | `cvUrl=https://8-chems.github.io/cv.json` |
| `theme=light\|dark` | Matches your portfolio's active theme | `theme=dark` |
| `view=client\|freelancer` | Forces Client or Freelancer view when linking to `/` (locks Client view when `view=client`) | `view=client` |

**Option A — Static React portfolio (`myportfolio_src` → `8-chems.github.io`):**

Add a section component in `src/components/sections/AiAssistantSection.jsx` and register it in `App.js`:

```jsx
export default function AiAssistantSection() {
  const src =
    "/ai-studio/client/?embed=1&name=Chemseddine%20Berbague&cvUrl=https://8-chems.github.io/cv.json";
  return (
    <section aria-label="AI Project & Skills Assistant">
      <iframe
        src={src}
        title="Chemseddine Berbague — AI Portfolio Assistant"
        style={{ width: "100%", height: "85vh", border: "1px solid var(--border)", borderRadius: "12px" }}
      />
    </section>
  );
}
```

**Option B — Plain HTML portfolio:**

```html
<iframe
  src="https://<your-hosted-app>/f/chems?embed=1&name=Your%20Name&cvUrl=https://your-site.example/cv.json"
  title="AI Portfolio Assistant"
  style="width:100%; height:85vh; border:1px solid #262a3a; border-radius:12px;"
></iframe>
```

### Step 5. (Optional) Connect an existing portfolio chatbot via MCP

If your portfolio already has a chatbot (such as [`8-chems/portfolio-chatbot`](https://github.com/8-chems/portfolio-chatbot)), you can expose the 5 MCP tools (`ingest_cv_facts`, `query_freelancer_profile`, `plan_project_from_requirements`, `estimate_project_plan`, `generate_client_pitch`) over Streamable HTTP at `https://<your-hosted-app>/api/mcp`:
- **How tool loading works**: Your chatbot or agent sends a JSON-RPC `tools/list` request to `/api/mcp` to discover the tools, then `tools/call` when a visitor asks about skills, project scoping, or budget estimates.
- **Browser search / retrieval fallback**: If your static chatbot uses an in-browser embedding/BM25 search tool (like `portfolio-chatbot`'s `vector-search.js`), keep general biography/publications in `ai/knowledge/*.json` and route project-scoping/estimation requests to `/api/mcp` (or link directly to the embedded Client View).

### Step 6. Troubleshooting portfolio integration

| Symptom | Likely cause & fix |
|---|---|
| Iframe shows "Refused to connect" or blank box | Add your portfolio's exact origin to `frame-ancestors` in `apps/web/next.config.ts` and redeploy. |
| `cv.json` fails to load from `cvUrl` | Ensure `cvUrl` is a public `http://` or `https://` URL (private/localhost URLs are blocked by `/api/fetch-cv` SSRF protection) and returns valid JSON. |
| Q&A or discovery works without an LLM key? | Yes — deterministic vocabulary extraction, semantic graph inference (`F1`–`F7`, `R1`–`R7`, `M1`–`M7`), and PERT/Monte Carlo estimates run locally; add an LLM key on the server (or in the `⚙` settings menu) for natural-language phrasing. |
| Client wants to test multiple projects cleanly | Click **Reset inferences** in the Client View header to clear brief, Q&A, plan, and client inferences without removing your skills or graph. |

---

## 6. Project map

```
freelance-ai-platform/
├── apps/
│   ├── web/                 Next.js App Router: MCP Studio UI, /api/mcp, /api/health, Dockerfile
│   │   ├── app/             page.tsx (Studio), layout.tsx, globals.css, f/[slug]/
│   │   ├── app/api/*        health, mcp, chat, trpc, uploads
│   │   ├── studio/          Studio UI components, graph visualizers, presets, useStudio hook
│   │   └── messages/        fr.json, en.json (i18n message files)
│   └── worker/              pg-boss consumers + Dockerfile: ingest-document, embed-entities,
│                            generate-proposal, export-proposal
├── packages/
│   ├── ontology/            Zod contracts (the contract between UI, API, LLM output, DB)
│   ├── graph-engine/        PURE TS: validation, conditions, traversal, entry resolver
│   ├── estimation/          PURE TS: PERT, Monte Carlo, critical path, pricing
│   ├── ai/                  LLM access only here: skills/, prompts/, agents/, guards/, evals/
│   ├── db/                  Drizzle schema, migrations, RLS, withTenant
│   ├── documents/           parsing (PDF/DOCX) and proposal rendering (DOCX/PDF/Mermaid)
│   ├── services/            use cases: the ONLY layer that combines db + ai + engine
│   ├── mcp-server/          external MCP tool definitions (read-only first)
│   └── config/              shared env schema (validated with Zod)
├── graphs/data-science/     methodology graph G2 as JSON: v1/nodes.json, v1/transitions.json,
│                            scenarios/*.json (expected entry points and paths for tests)
├── docs/                    adr/ (decision records), ontology.md, runbook.md
├── infra/                   docker-compose.yml, init.sql, terraform/ (AWS VPC, RDS, S3, ECR, ECS, ALB)
└── .github/workflows/       CI
```

Allowed dependency direction (nothing may depend upward):

```
apps  →  services  →  ai, db, graph-engine, estimation, documents  →  ontology
```

Add an import-boundary lint rule for this early (Biome or `eslint-plugin-boundaries`) so reviews do not rely on memory.

---

## 7. The six hard rules

Enforce these in code review. They come straight from the plan.

1. **Pure engines.** `graph-engine` and `estimation` never import `ai`, `db`, or an HTTP library.
2. **LLM only through `packages/ai`.** Every LLM output is parsed with Zod before use.
3. **`tenantId` comes from the session or the public page slug.** Never from the model or a request body.
4. **Prices, hours and dates are computed in code.** The LLM may only phrase them.
5. **MCP is for external clients only.** Internal calls are plain function calls. MCP uses OAuth with per-tenant scopes.
6. **Money is integer cents plus a currency code. Dates are ISO 8601 UTC.**

---

## 8. Daily workflow

1. `git pull` then `pnpm install` (only if the lockfile changed).
2. Create a branch: `git checkout -b feat/short-name`.
3. Make a small change. Write or update the test first for engine and estimation code.
4. Run `pnpm test`, `pnpm typecheck`, `pnpm lint`. If you touched anything under `graphs/`, also run `pnpm graph:validate`.
5. If you changed a prompt, run its eval before committing (Phase 2 onward).
6. Commit with a Conventional Commit message (`feat:`, `fix:`, `chore:`, `docs:`, `test:`).
7. Open a small pull request. If you changed scope (plan section 1) or a **Decision**, write an ADR first.

---

## 9. Recipes

### 9.1 Add a methodology node

1. Open `graphs/data-science/v1/nodes.json` and add an object matching `MethodNode`:
   ```json
   {
     "id": "risk_workshop",
     "name": "Risk workshop",
     "category": "assessment",
     "requiredInputs": ["business_goal"],
     "questions": [{ "field": "risk_tolerance", "text": "How much risk can the project accept?", "required": true }],
     "requiredSkills": ["data-science"],
     "hours": { "min": 2, "likely": 4, "max": 8 },
     "optional": false,
     "maxVisits": 1
   }
   ```
   Hours live on nodes only (three-point estimate). Never put euro amounts in the graph.
2. Connect it in `transitions.json`. Conditions use json-logic, for example `{ "==": [{ "var": "has_data" }, true] }`. Use `"when": null` for an unconditional edge.
3. If a field in a condition is missing from the context, the engine returns `unknown` and the transition is **not taken**. This is intended.
4. A `loop` edge needs a target node with `maxVisits` of at least 2. A `parallel_split` needs a `join`.
5. Run `pnpm graph:validate` and `pnpm --filter @freelance/graph-engine test`.

### 9.2 Add a planning scenario

Create `graphs/data-science/scenarios/<name>.json`:

```json
{
  "name": "my-scenario",
  "context": { "business_goal": "reduce churn", "has_data": true, "uses_llm": false },
  "expectedEntry": "problem_framing",
  "expectedPathContains": ["go_no_go", "data_audit", "modeling", "done"]
}
```

The scenario test picks it up automatically. The plan's Phase 4 exit criterion is 7 scenarios passing.

### 9.3 Add a database table

1. Add the table to `packages/db/src/schema.ts` with `tenantId()` (copy an existing table).
2. Add its name to `TENANT_TABLES` in the same file.
3. Add the same three statements (`ENABLE`, `FORCE`, `CREATE POLICY`) to a **new** RLS migration file. Do not edit the applied `0001_rls.sql`.
4. `pnpm db:generate && pnpm db:migrate`, then apply your new RLS file.
5. Write the isolation test (tenant A cannot read tenant B) for the new repository.

### 9.4 Add an LLM skill

1. Create `packages/ai/skills/<skill-name>/` with `schema.ts` (input and output Zod), `prompt.v1.md`, `run.ts`, and an eval config.
2. Treat all CV text, uploads and client messages as untrusted: wrap with `wrapUntrusted()` from `packages/ai/guards`.
3. Parse the model output with the Zod schema before returning it.
4. Log every call (prompt hash, model, tokens, cost) to Langfuse and the `llm_usage` table.
5. Add gold-set cases under `packages/ai/evals/` and run promptfoo.

### 9.5 Choose a model per role

Set `LLM_EXTRACT`, `LLM_CHAT`, `LLM_PLAN`, `LLM_EMBED` in `.env` as `provider:model`. `resolveModel(role, env)` in `packages/ai/models.ts` parses them. Mapping a provider to an AI SDK model instance is the first TODO in that file.

### 9.6 Write an ADR

Copy `docs/adr/0000-template.md` to `docs/adr/NNNN-short-title.md` and fill in status, context, decision, consequences. Four are pre-created for the Phase 0 decisions: auth provider, hosting split, LLM providers, skill taxonomy.

---

## 10. Build order (what to do next)

Follow the plan's phases. Concrete first actions for each:

| Phase | Weeks | Start with | Exit criterion |
|---|---|---|---|
| 0. Validation and setup | 2 | Interview 8 to 10 freelancers; build the 30-CV gold set (anonymized); settle the 4 ADRs | Validated target user, signed-off scope |
| 1. Foundations | 2 | Auth (Better Auth organization plugin), tenant creation, dashboard shell, next-intl. Finish `packages/db/test/rls.test.ts` with Testcontainers | Two test tenants cannot see each other's data (automated) |
| 2. Ingestion and graph | 3 | `/api/uploads` presigned URL, `ingest-document` job, `parseDocument`, extraction skill, fact review table, then React Flow editor | Extraction F1 of at least 0.85 on the gold set |
| 3. Query, summaries, public page | 3 | Grounded Q&A with `validateCitations`, service catalog, `/api/chat` with Turnstile and rate limits | Zero unsupported claims on the 50-question set |
| 4. Methodology engine | 3 | Harden `graph-engine`, author the full `data-science/v1` graph (include go/no-go, privacy, LLM evaluation, handover), 7 scenarios | 7 of 7 scenarios pass |
| 5. Discovery agent | 3 | `ProjectContext` with provenance, LangGraph agent with Postgres checkpointer, capability matching, requests inbox | Scripted conversations reach a valid state with no invented fields |
| 6. Estimation and proposals | 3 | Pricing rules UI, G4 execution graph and Gantt, Tiptap review, approval interrupt, DOCX and PDF export | End-to-end churn-prediction proposal, edited and exported |
| 7. Hardening and beta | 2 | Security review, injection tests, GDPR pack, cost per proposal, beta with 5 freelancers | Beta users go from onboarding to proposal unaided |

Timeline: about 21 weeks for one full-time developer, about 14 with two (run phases 3 and 4 in parallel).

---

## 11. Managing the cloud (Free Tier & AWS)

### 11.0 Free-tier hosting option (recommended for testing & early launch)

Because `/api/mcp` can run statelessly (accepting CV facts, requirements, and client-side LLM config per request), you do **not** have to pay for a VPC NAT Gateway or RDS while testing:

| Component | Free-tier option | Notes |
|---|---|---|
| **MCP HTTP Server (`apps/web`)** | **Vercel (Hobby - Free)** or **Render (Free Web Service)** | Deploy `apps/web` from GitHub. Set root directory or build command `pnpm --filter @freelance/web build` and set `GOOGLE_GENERATIVE_AI_API_KEY` + `LLM_*` in env vars (or pass them from the client via `x-llm-*` headers) |
| **PostgreSQL + `pgvector` (optional for persistence)** | **Neon (Free Tier)** or **Supabase (Free Tier)** | Both support `pgvector` out of the box. Run `infra/init.sql`, `pnpm db:migrate`, and `0001_rls.sql` against your Neon/Supabase connection string |
| **LLM API** | **Google AI Studio (Gemini Free Tier)** | Set `LLM_EXTRACT=google:gemini-2.5-flash`, `LLM_CHAT=google:gemini-2.5-flash`, `LLM_PLAN=google:gemini-2.5-pro` |

When you are ready for dedicated AWS infrastructure (private VPC, RDS, S3, ECS Fargate, CloudWatch), use the Terraform stack below.

---

The `infra/terraform/` directory provisions the full AWS stack for this modular monolith so you can manage compute, database, storage, secrets, and logs from one place.

### 11.1 AWS architecture mapping

| Local (`docker-compose.yml`) | AWS service | Purpose |
|---|---|---|
| `apps/web` (`next start`) | **ECS Fargate + ALB** | Runs Next.js standalone server on port 3000 behind an Application Load Balancer with `/api/health` checks |
| `apps/worker` (`pg-boss`) | **ECS Fargate** | Long-running background job consumer in private subnets |
| `postgres` (`pgvector:pg16`) | **Amazon RDS for PostgreSQL 16** | Managed Postgres in private subnets (supports `pgvector` and RLS) |
| `minio` | **Amazon S3** | Encrypted, versioned uploads bucket with CORS for presigned browser uploads |
| `.env` | **AWS Secrets Manager** | Stores `DATABASE_URL`, `DATABASE_MIGRATION_URL`, `BETTER_AUTH_SECRET`, and LLM keys |
| Container stdout | **Amazon CloudWatch Logs** | `/ecs/<project>-<env>-web` and `/ecs/<project>-<env>-worker` (30-day retention) |
| Local Docker images | **Amazon ECR** | Private registries for `web` and `worker` images with scan-on-push |

### 11.2 Authenticate with AWS

Configure your AWS CLI credentials (IAM Identity Center / SSO recommended, or an IAM user profile):

```bash
aws configure sso        # or: aws configure
aws sts get-caller-identity
```

### 11.3 Provision infrastructure with Terraform

```bash
cd infra/terraform
cp terraform.tfvars.example terraform.tfvars
# Edit terraform.tfvars (aws_region, environment, db_instance_class, optional acm_certificate_arn)

terraform init
terraform plan
terraform apply
```

> **Tip for team / production state:** Uncomment the `backend "s3"` block in `infra/terraform/versions.tf` (with your state bucket and DynamoDB lock table) and run `terraform init -migrate-state`.

Save the key outputs after `apply`:

```bash
terraform output
```

### 11.4 Configure production secrets

Terraform creates the Secrets Manager secret (`<project>-<env>/app-env`) with generated database passwords and `BETTER_AUTH_SECRET`, and marks `secret_string` with `ignore_changes` so future Terraform runs never overwrite your real keys. Update `OPENAI_API_KEY` (and `TURNSTILE_SECRET` / `RESEND_API_KEY` when ready):

```bash
# Inspect current secret JSON
aws secretsmanager get-secret-value \
  --secret-id "$(terraform -chdir=infra/terraform output -raw secrets_arn)" \
  --query SecretString --output text

# Update the secret JSON (replace <JSON_PAYLOAD> with the updated JSON string)
aws secretsmanager put-secret-value \
  --secret-id "$(terraform -chdir=infra/terraform output -raw secrets_arn)" \
  --secret-string '<JSON_PAYLOAD>'
```

### 11.5 Build and push Docker images to ECR

Run from the repository root. Replace `<REGION>` (e.g. `eu-north-1`) and `<ACCOUNT_ID>`:

```bash
AWS_REGION=$(terraform -chdir=infra/terraform output -raw cloudwatch_web_log_group >/dev/null && grep aws_region infra/terraform/terraform.tfvars | cut -d'"' -f2)
ECR_WEB=$(terraform -chdir=infra/terraform output -raw ecr_web_url)
ECR_WORKER=$(terraform -chdir=infra/terraform output -raw ecr_worker_url)
ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)

# Log in to ECR
aws ecr get-login-password --region "$AWS_REGION" | \
  docker login --username AWS --password-stdin "$ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com"

# Build and push web
docker build -f apps/web/Dockerfile -t "$ECR_WEB:latest" .
docker push "$ECR_WEB:latest"

# Build and push worker
docker build -f apps/worker/Dockerfile -t "$ECR_WORKER:latest" .
docker push "$ECR_WORKER:latest"
```

In PowerShell:

```powershell
$region = "eu-north-1"
$accountId = aws sts get-caller-identity --query Account --output text
$ecrWeb = terraform -chdir=infra/terraform output -raw ecr_web_url
$ecrWorker = terraform -chdir=infra/terraform output -raw ecr_worker_url

aws ecr get-login-password --region $region | docker login --username AWS --password-stdin "$accountId.dkr.ecr.$region.amazonaws.com"

docker build -f apps/web/Dockerfile -t "${ecrWeb}:latest" .
docker push "${ecrWeb}:latest"

docker build -f apps/worker/Dockerfile -t "${ecrWorker}:latest" .
docker push "${ecrWorker}:latest"
```

Trigger a fresh ECS rollout after pushing new images:

```bash
CLUSTER=$(terraform -chdir=infra/terraform output -raw ecs_cluster_name)
aws ecs update-service --cluster "$CLUSTER" --service "$(terraform -chdir=infra/terraform output -raw ecs_web_service_name)" --force-new-deployment
aws ecs update-service --cluster "$CLUSTER" --service "$(terraform -chdir=infra/terraform output -raw ecs_worker_service_name)" --force-new-deployment
```

### 11.6 Initialize RDS (`app` role, `pgvector`, schema, and RLS)

RDS lives in private subnets (not exposed to the public internet). Run the one-time DB setup and migrations from inside the VPC (via an ECS Exec session on a running task, or an SSM bastion):

1. Connect to the `web` or `worker` task with ECS Exec (`enable_execute_command = true` is already enabled in Terraform):
   ```bash
   TASK_ARN=$(aws ecs list-tasks --cluster "$CLUSTER" --service-name "$(terraform -chdir=infra/terraform output -raw ecs_web_service_name)" --query 'taskArns[0]' --output text)
   aws ecs execute-command --cluster "$CLUSTER" --task "$TASK_ARN" --container web --interactive --command "/bin/sh"
   ```
2. Using `DATABASE_MIGRATION_URL` (the owner connection from Secrets Manager):
   - Create the non-owner `app` role matching the password in `DATABASE_URL` and enable `pgvector` (`CREATE EXTENSION IF NOT EXISTS vector;`).
   - Run `pnpm db:migrate` to apply `packages/db/migrations/0000_*.sql`.
   - Apply `packages/db/migrations/0001_rls.sql` so Row-Level Security is enforced on every tenant table.

### 11.7 Day-2 operations and monitoring

- **Live logs:**
  ```bash
  aws logs tail "$(terraform -chdir=infra/terraform output -raw cloudwatch_web_log_group)" --follow
  aws logs tail "$(terraform -chdir=infra/terraform output -raw cloudwatch_worker_log_group)" --follow
  ```
- **Health check:**
  ```bash
  curl "$(terraform -chdir=infra/terraform output -raw alb_url)/api/health"
  ```
- **Scale services:**
  ```bash
  aws ecs update-service --cluster "$CLUSTER" --service "$(terraform -chdir=infra/terraform output -raw ecs_web_service_name)" --desired-count 2
  ```

### 11.8 Cost control and teardown

- **Pause compute when not testing:** set `web_desired_count = 0` and `worker_desired_count = 0` in `infra/terraform/terraform.tfvars` and run `terraform apply`. You can also stop the RDS instance in the AWS Console (or via `aws rds stop-db-instance`) for up to 7 days at a time.
- **Full teardown:**
  ```bash
  cd infra/terraform
  terraform destroy
  ```
  (Empty the S3 uploads bucket first if it contains objects.)

---

## 12. Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| `pnpm: command not found` | Corepack not enabled | `corepack enable` or `npm i -g pnpm@9` |
| `Unsupported engine` | Node older than 20.11 | `nvm install 20 && nvm use 20` |
| Port 5432 or 9000 already in use | Another Postgres/MinIO running | Stop it, or change the host port in `infra/docker-compose.yml` and in `.env` |
| `role "app" does not exist` | Step 7 skipped | Run `infra/init.sql` (Step 7) |
| `extension "vector" is not available` | Wrong Postgres image | Use the `pgvector/pgvector:pg16` image from the compose file |
| `drizzle-kit` cannot connect | Env not loaded in your shell | `set -a; source .env; set +a` |
| `permission denied for table ...` | RLS file applied before tables exist, or grants missing | Re-run `0001_rls.sql` after `pnpm db:migrate` |
| Queries return nothing / error about `app.tenant_id` | Query ran outside `withTenant` | Wrap the request in `withTenant(db, tenantId, tx => ...)` |
| pg-boss: `permission denied for schema` | Worker connected as `app` | Use the owner URL locally (Section 5) |
| Next.js cannot find env vars | `.env` is at the repo root | `cp .env apps/web/.env.local` |
| `pnpm typecheck` errors on first run | Scaffold was not type-checked end to end | Fix the reported lines (typically missing types or strictness in skeleton files) and commit |
| `pnpm lint` formatting errors | Compact generated code | `pnpm exec biome check --write .` |
| `No test files found` | A package without tests | Expected for some packages; scripts use `--passWithNoTests` |
| `unknown` condition blocks a path | A field in the context is missing | Intended: ask the missing field (`missingFields`) instead of guessing |

---

## 13. Conventions

- Conventional commits, small pull requests, one ADR per significant decision.
- Zod at every boundary: HTTP, LLM output, job payloads, JSON graph files.
- Engine functions return typed results, not exceptions, for expected failures.
- Prompts are versioned files (`prompt.v1.md`, `prompt.v2.md`). Changing a prompt requires running its eval.
- Every user-visible string goes through i18n keys (FR and EN).
- No secrets, real CVs or client data in the repository or in test fixtures. Use anonymized data only.
- Public chat is protected by Turnstile, per-IP and per-session rate limits, a per-tenant daily token budget, and a hard cap on messages per session. Do not ship the public page without them.
- Every figure shown to a client is an **estimate, not a quotation**, and AI-generated proposals are labeled until the freelancer approves them.

---

Source of truth for scope and decisions: *Implementation plan v1.0*. Scope changes need an ADR in `docs/adr/`.