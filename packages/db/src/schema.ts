import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  text,
  timestamp,
  uuid,
  vector,
} from "drizzle-orm/pg-core";

const id = () => uuid("id").primaryKey().defaultRandom();
const tenantId = () =>
  uuid("tenant_id")
    .notNull()
    .references(() => tenants.id);
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const tenants = pgTable("tenants", {
  id: id(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  createdAt: createdAt(),
});
export const users = pgTable("users", {
  id: id(),
  email: text("email").notNull().unique(),
  name: text("name"),
  createdAt: createdAt(),
});
export const memberships = pgTable("memberships", {
  id: id(),
  tenantId: tenantId(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id),
  role: text("role", { enum: ["owner", "member"] }).notNull(),
});
export const freelancerProfiles = pgTable("freelancer_profiles", {
  id: id(),
  tenantId: tenantId(),
  displayName: text("display_name").notNull(),
  headline: text("headline"),
  language: text("language").notNull().default("fr"),
  currency: text("currency").notNull().default("EUR"),
});
export const documents = pgTable("documents", {
  id: id(),
  tenantId: tenantId(),
  storageKey: text("storage_key").notNull(),
  filename: text("filename").notNull(),
  status: text("status", { enum: ["uploaded", "parsing", "extracted", "failed"] })
    .notNull()
    .default("uploaded"),
  createdAt: createdAt(),
});
export const entities = pgTable(
  "entities",
  {
    id: id(),
    tenantId: tenantId(),
    type: text("type").notNull(),
    canonicalName: text("canonical_name").notNull(),
    aliases: jsonb("aliases").$type<string[]>().notNull().default([]),
    embedding: vector("embedding", { dimensions: 1536 }),
  },
  (t) => [index("entities_embedding_hnsw").using("hnsw", t.embedding.op("vector_cosine_ops"))],
);
export const facts = pgTable("facts", {
  id: id(),
  tenantId: tenantId(),
  subjectId: text("subject_id").notNull(),
  predicate: text("predicate").notNull(),
  objectId: text("object_id").notNull(),
  level: text("level"),
  yearsUsed: real("years_used"),
  lastUsed: text("last_used"),
  sourceDocumentId: uuid("source_document_id").references(() => documents.id),
  sourceQuote: text("source_quote"),
  extractionConfidence: real("extraction_confidence").notNull(),
  verification: text("verification", { enum: ["self_reported", "confirmed", "evidenced"] })
    .notNull()
    .default("self_reported"),
  status: text("status", { enum: ["proposed", "confirmed", "rejected"] })
    .notNull()
    .default("proposed"),
  validFrom: text("valid_from").notNull(),
  validTo: text("valid_to"),
});
export const services = pgTable("services", {
  id: id(),
  tenantId: tenantId(),
  name: text("name").notNull(),
  description: text("description"),
  links: jsonb("links").notNull().default({}),
});
export const methodologyGraphs = pgTable("methodology_graphs", {
  id: id(),
  tenantId: tenantId(),
  domain: text("domain").notNull(),
  version: integer("version").notNull(),
  status: text("status").notNull().default("draft"),
  graph: jsonb("graph").notNull(),
  validationReport: jsonb("validation_report"),
});
export const projects = pgTable("projects", {
  id: id(),
  tenantId: tenantId(),
  title: text("title"),
  status: text("status").notNull().default("lead"),
  createdAt: createdAt(),
});
export const projectContext = pgTable("project_context", {
  id: id(),
  tenantId: tenantId(),
  projectId: uuid("project_id")
    .notNull()
    .references(() => projects.id),
  context: jsonb("context").notNull().default({}),
});
export const sessions = pgTable("sessions", {
  id: id(),
  tenantId: tenantId(),
  projectId: uuid("project_id").references(() => projects.id),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  createdAt: createdAt(),
});
export const messages = pgTable("messages", {
  id: id(),
  tenantId: tenantId(),
  sessionId: uuid("session_id")
    .notNull()
    .references(() => sessions.id),
  role: text("role").notNull(),
  content: text("content").notNull(),
  partial: boolean("partial").notNull().default(false),
  createdAt: createdAt(),
});
export const estimates = pgTable("estimates", {
  id: id(),
  tenantId: tenantId(),
  projectId: uuid("project_id")
    .notNull()
    .references(() => projects.id),
  result: jsonb("result").notNull(),
  createdAt: createdAt(),
});
export const pricingRules = pgTable("pricing_rules", {
  id: id(),
  tenantId: tenantId(),
  skillGroup: text("skill_group").notNull(),
  rateCents: bigint("rate_cents", { mode: "number" }).notNull(),
  currency: text("currency").notNull().default("EUR"),
});
export const tasks = pgTable("tasks", {
  id: id(),
  tenantId: tenantId(),
  projectId: uuid("project_id")
    .notNull()
    .references(() => projects.id),
  name: text("name").notNull(),
  hours: real("hours").notNull(),
});
export const taskDependencies = pgTable("task_dependencies", {
  id: id(),
  tenantId: tenantId(),
  taskId: uuid("task_id")
    .notNull()
    .references(() => tasks.id),
  dependsOnId: uuid("depends_on_id")
    .notNull()
    .references(() => tasks.id),
});
export const proposals = pgTable("proposals", {
  id: id(),
  tenantId: tenantId(),
  projectId: uuid("project_id")
    .notNull()
    .references(() => projects.id),
  status: text("status", { enum: ["draft", "in_review", "approved"] })
    .notNull()
    .default("draft"),
});
export const proposalVersions = pgTable("proposal_versions", {
  id: id(),
  tenantId: tenantId(),
  proposalId: uuid("proposal_id")
    .notNull()
    .references(() => proposals.id),
  version: integer("version").notNull(),
  content: jsonb("content").notNull(),
  aiGenerated: boolean("ai_generated").notNull().default(true),
  createdAt: createdAt(),
});
export const auditLog = pgTable("audit_log", {
  id: id(),
  tenantId: tenantId(),
  actorId: uuid("actor_id"),
  action: text("action").notNull(),
  target: text("target"),
  meta: jsonb("meta"),
  createdAt: createdAt(),
});
export const llmUsage = pgTable("llm_usage", {
  id: id(),
  tenantId: tenantId(),
  role: text("role").notNull(),
  model: text("model").notNull(),
  promptHash: text("prompt_hash").notNull(),
  inputTokens: integer("input_tokens").notNull(),
  outputTokens: integer("output_tokens").notNull(),
  costMicros: bigint("cost_micros", { mode: "number" }).notNull(),
  createdAt: createdAt(),
});

/** Tables that carry tenant_id and must have RLS. Keep in sync with migrations/0001_rls.sql. */
export const TENANT_TABLES = [
  "memberships",
  "freelancer_profiles",
  "documents",
  "entities",
  "facts",
  "services",
  "methodology_graphs",
  "projects",
  "project_context",
  "sessions",
  "messages",
  "estimates",
  "pricing_rules",
  "tasks",
  "task_dependencies",
  "proposals",
  "proposal_versions",
  "audit_log",
  "llm_usage",
] as const;
