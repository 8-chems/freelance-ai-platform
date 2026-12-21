import { z } from "zod";
import type { FreelancerSettings } from "./kg/adapters";
import type { Fact } from "./mcp";
import type { Vocabulary } from "./vocabulary/vocabulary";

const SkillEntrySchema = z.object({
  name: z.string().min(1),
  level: z.enum(["novice", "working", "proficient", "expert"]).optional(),
  yearsUsed: z.number().min(0).max(60).optional(),
  lastUsed: z.string().optional(),
  predicate: z
    .enum(["HAS_SKILL", "USES_TOOL", "WORKED_ON", "CAN_PROVIDE_SERVICE", "HAS_CERTIFICATION"])
    .optional(),
  quote: z.string().optional(),
  confidence: z.number().min(0).max(1).optional(),
});

const ProjectEntrySchema = z.object({
  title: z.string().min(1),
  domain: z.string().optional(),
  year: z.union([z.string(), z.number()]).optional(),
  rating: z.number().min(0).max(5).optional(),
  onTime: z.boolean().optional(),
  skills: z.array(z.string()).optional(),
  summary: z.string().optional(),
});

export const PortfolioCvJsonSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  headline: z.string().max(240).optional(),
  location: z.string().max(120).optional(),
  euBased: z.boolean().optional(),
  dataProtectionCertificate: z.boolean().optional(),
  availabilityHours: z.number().min(1).max(80).optional(),
  availableFrom: z.string().optional(),
  hourlyRate: z.number().min(1).optional(),
  currency: z.string().length(3).optional(),
  languages: z.array(z.string()).optional(),
  skills: z.array(SkillEntrySchema).optional(),
  projects: z.array(ProjectEntrySchema).optional(),
  cvText: z.string().optional(),
});

export type PortfolioCvJson = z.infer<typeof PortfolioCvJsonSchema>;

const RawFactSchema = z.object({
  id: z.string().min(1).optional(),
  tenantId: z.string().optional(),
  subjectId: z.string().optional(),
  predicate: z.string().min(1),
  objectId: z.string().min(1),
  level: z.enum(["novice", "working", "proficient", "expert"]).optional(),
  yearsUsed: z.number().optional(),
  lastUsed: z.string().optional(),
  source: z
    .object({
      documentId: z.string().optional(),
      quote: z.string().optional(),
    })
    .optional(),
  extractionConfidence: z.number().min(0).max(1).optional(),
  verification: z.enum(["self_reported", "confirmed", "evidenced"]).optional(),
  validFrom: z.string().optional(),
  validTo: z.string().nullable().optional(),
});

const DEFAULT_TENANT = "00000000-0000-0000-0000-000000000001";

function makeId(prefix: string, idx: number): string {
  const c = globalThis.crypto;
  if (c && "randomUUID" in c) return c.randomUUID();
  return `${prefix}-${idx}-${Date.now().toString(36)}`;
}

export type ParsedCvImport = {
  name?: string;
  headline?: string;
  facts: Fact[];
  settingsPatch: Partial<FreelancerSettings>;
  availabilityHours?: number;
  cvText?: string;
};

/** Parse either a structured Portfolio JSON object or a raw Fact[] array into studio state. */
export function parseCvImport(raw: unknown, tenantId = DEFAULT_TENANT): ParsedCvImport {
  const now = new Date().toISOString();

  if (Array.isArray(raw)) {
    const parsed = z.array(RawFactSchema).min(1).parse(raw);
    const facts: Fact[] = parsed.map((f, i) => ({
      id: f.id ?? makeId("fact", i),
      tenantId: f.tenantId ?? tenantId,
      subjectId: f.subjectId ?? "freelancer",
      predicate: f.predicate,
      objectId: f.objectId,
      ...(f.level ? { level: f.level } : {}),
      ...(f.yearsUsed !== undefined ? { yearsUsed: f.yearsUsed } : {}),
      ...(f.lastUsed ? { lastUsed: f.lastUsed } : {}),
      source: { quote: f.source?.quote ?? "" },
      extractionConfidence: f.extractionConfidence ?? 0.9,
    }));
    return { facts, settingsPatch: {} };
  }

  const doc = PortfolioCvJsonSchema.parse(raw);
  const subjectId = doc.name ? doc.name.toLowerCase().replace(/[^a-z0-9]+/g, "-") : "freelancer";
  const facts: Fact[] = [];
  let idx = 0;

  for (const s of doc.skills ?? []) {
    facts.push({
      id: makeId("skill", idx++),
      tenantId,
      subjectId,
      predicate: s.predicate ?? "HAS_SKILL",
      objectId: s.name,
      level: s.level ?? "proficient",
      ...(s.yearsUsed !== undefined ? { yearsUsed: s.yearsUsed } : {}),
      ...(s.lastUsed ? { lastUsed: s.lastUsed } : {}),
      source: {
        quote:
          s.quote ??
          `${s.name}${s.yearsUsed ? ` (${s.yearsUsed} years)` : ""}${s.level ? `, ${s.level}` : ""}`,
      },
      extractionConfidence: s.confidence ?? 0.95,
    });
  }

  for (const lang of doc.languages ?? []) {
    facts.push({
      id: makeId("lang", idx++),
      tenantId,
      subjectId,
      predicate: "HAS_SKILL",
      objectId: lang,
      source: { quote: `Spoken language: ${lang}` },
      extractionConfidence: 0.98,
    });
  }

  for (const p of doc.projects ?? []) {
    const details = [
      p.domain ? `${p.domain} domain` : "",
      p.skills?.length ? `Used ${p.skills.join(", ")}` : "",
      p.rating !== undefined ? `Rating ${p.rating}/5` : "",
      p.onTime ? "delivered on time" : "",
      p.summary ?? "",
    ]
      .filter(Boolean)
      .join(". ");
    facts.push({
      id: makeId("proj", idx++),
      tenantId,
      subjectId,
      predicate: "WORKED_ON",
      objectId: p.title,
      ...(p.year ? { lastUsed: String(p.year) } : {}),
      source: { quote: details || p.title },
      extractionConfidence: 0.95,
    });
  }

  const settingsPatch: Partial<FreelancerSettings> = {};
  if (doc.euBased !== undefined) settingsPatch.euBased = doc.euBased;
  if (doc.dataProtectionCertificate !== undefined) {
    settingsPatch.dataProtectionCertificate = doc.dataProtectionCertificate;
  }
  if (doc.hourlyRate !== undefined) settingsPatch.hourlyRate = doc.hourlyRate;
  if (doc.currency !== undefined) settingsPatch.currency = doc.currency.toUpperCase();
  if (doc.availableFrom !== undefined) settingsPatch.availableFrom = doc.availableFrom;
  if (doc.availabilityHours !== undefined) settingsPatch.maxHoursWeek = doc.availabilityHours;

  const generatedText =
    doc.cvText ??
    [
      doc.name ? `${doc.name}${doc.headline ? ` — ${doc.headline}` : ""}` : "",
      doc.skills?.length
        ? `Skills:\n${doc.skills
            .map(
              (s) =>
                `- ${s.name}${s.yearsUsed ? ` (${s.yearsUsed} yrs)` : ""}${s.level ? ` [${s.level}]` : ""}`,
            )
            .join("\n")}`
        : "",
      doc.projects?.length
        ? `Projects:\n${doc.projects.map((p) => `- ${p.title}: ${p.summary ?? p.domain ?? ""}`).join("\n")}`
        : "",
    ]
      .filter(Boolean)
      .join("\n\n");

  return {
    ...(doc.name ? { name: doc.name } : {}),
    ...(doc.headline ? { headline: doc.headline } : {}),
    facts,
    settingsPatch,
    ...(doc.availabilityHours !== undefined ? { availabilityHours: doc.availabilityHours } : {}),
    ...(generatedText ? { cvText: generatedText } : {}),
  };
}

/** Export the freelancer's current profile and facts as a portable Portfolio JSON object. */
export function exportPortfolioJson(opts: {
  name: string;
  facts: Fact[];
  rates: FreelancerSettings;
  availabilityHours: number;
  cvText?: string;
}): PortfolioCvJson {
  const skills = opts.facts
    .filter((f) => f.predicate !== "WORKED_ON" && !f.id.startsWith("kg-inferred-"))
    .map((f) => ({
      name: f.objectId,
      predicate: ([
        "HAS_SKILL",
        "USES_TOOL",
        "WORKED_ON",
        "CAN_PROVIDE_SERVICE",
        "HAS_CERTIFICATION",
      ].includes(f.predicate)
        ? f.predicate
        : "HAS_SKILL") as NonNullable<PortfolioCvJson["skills"]>[number]["predicate"],
      ...(f.level && ["novice", "working", "proficient", "expert"].includes(f.level)
        ? { level: f.level as "novice" | "working" | "proficient" | "expert" }
        : {}),
      ...(f.yearsUsed !== undefined ? { yearsUsed: f.yearsUsed } : {}),
      ...(f.source?.quote ? { quote: f.source.quote } : {}),
      confidence: f.extractionConfidence,
    }));

  const projects = opts.facts
    .filter((f) => f.predicate === "WORKED_ON")
    .map((f) => ({
      title: f.objectId,
      ...(f.source?.quote ? { summary: f.source.quote } : {}),
    }));

  return {
    name: opts.name,
    euBased: opts.rates.euBased,
    dataProtectionCertificate: opts.rates.dataProtectionCertificate,
    availabilityHours: opts.availabilityHours,
    availableFrom: opts.rates.availableFrom,
    hourlyRate: opts.rates.hourlyRate,
    currency: opts.rates.currency,
    skills,
    projects,
    ...(opts.cvText ? { cvText: opts.cvText } : {}),
  };
}

/** Deterministic local fallback extractor when no LLM key is configured or for instant CV parsing. */
export function extractFactsLocally(
  cvText: string,
  vocab: Vocabulary,
  opts: { name?: string; tenantId?: string } = {},
): Fact[] {
  const tenantId = opts.tenantId ?? DEFAULT_TENANT;
  const subjectId = opts.name ? opts.name.toLowerCase().replace(/[^a-z0-9]+/g, "-") : "freelancer";
  const lines = cvText
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);

  const byTermId = new Map<string, Fact>();
  const projects: Fact[] = [];
  let inProjects = false;

  for (const line of lines) {
    if (/^(past projects|selected projects|projects|réalisations|projets)/i.test(line)) {
      inProjects = true;
      continue;
    }
    if (/^(skills|compétences|availability|disponibilité|certification)/i.test(line)) {
      inProjects = false;
    }

    const yearsMatch = /(\d+)\s*(?:years?|yrs?|ans?)/i.exec(line);
    const yearsUsed = yearsMatch ? Number(yearsMatch[1]) : undefined;
    const level: Fact["level"] = /\b(expert|principal|staff)\b/i.test(line)
      ? "expert"
      : /\b(advanced|senior|lead|confirmé)\b/i.test(line)
        ? "advanced"
        : /\b(intermediate|mid|intermédiaire)\b/i.test(line)
          ? "intermediate"
          : /\b(novice|junior|beginner|débutant)\b/i.test(line)
            ? "novice"
            : "proficient";

    if (inProjects && /^[-•*]/.test(line)) {
      const cleaned = line.replace(/^[-•*]\s*/, "");
      const title = cleaned.split(/[:(—–-]/)[0]?.trim() || cleaned.slice(0, 60);
      projects.push({
        id: makeId("proj", projects.length),
        tenantId,
        subjectId,
        predicate: "WORKED_ON",
        objectId: title,
        source: { quote: cleaned },
        extractionConfidence: 0.9,
      });
      continue;
    }

    for (const hit of vocab.scan(line)) {
      const prev = byTermId.get(hit.term.id);
      const predicate =
        hit.term.type === "library" ||
        hit.term.type === "tool" ||
        hit.term.type === "platform" ||
        hit.term.type === "cloud" ||
        hit.term.type === "database" ||
        hit.term.type === "devops"
          ? "USES_TOOL"
          : "HAS_SKILL";
      if (!prev || (yearsUsed ?? 0) > (prev.yearsUsed ?? 0)) {
        byTermId.set(hit.term.id, {
          id: prev?.id ?? makeId("local", byTermId.size),
          tenantId,
          subjectId,
          predicate,
          objectId: hit.term.label,
          level,
          ...(yearsUsed !== undefined
            ? { yearsUsed }
            : prev?.yearsUsed !== undefined
              ? { yearsUsed: prev.yearsUsed }
              : {}),
          source: { quote: line.replace(/^[-•*]\s*/, "") },
          extractionConfidence: 0.88,
        });
      }
    }
  }

  return [...byTermId.values(), ...projects];
}

/** Structured Cahier des Charges template for clients starting their own brief. */
export const BRIEF_TEMPLATE = `Client: [Company name, sector, country]

1. DISCOVERY AND FRAMING
Business problem: [What problem are you trying to solve today?]
Goal: [What measurable business outcome do you want?]
Success criterion (KPI): [e.g. reduce forecast error below 12%, >90% groundedness]
Constraints: [Explainability, internal tools, decision maker]

2. SCOPING AND AGREEMENT
Project type: [Forecasting / Classification / RAG Assistant / Document Extraction]
Budget: [e.g. 15,000 EUR]
Deadline: [e.g. 30 June 2027 or 12 weeks]

3. DATA ACCESS AND AUDIT
Existing data: [Where is the data stored? e.g. Snowflake, PostgreSQL, SAP, SharePoint, or no clean data yet]
Data quality: [high / medium / low — missing values, duplicates, scanned PDFs?]
Sensitivity: [Does it contain personal data (GDPR/PII)? Region: EU]

4. PROTOTYPE AND ITERATE
Preferred tools & cloud: [e.g. Python, XGBoost, Prophet, FastAPI, AWS / Azure / GCP / Docker]

5. VALIDATION AND ACCEPTANCE
Acceptance criteria: [How will your team test and sign off on the solution?]

6. DEPLOYMENT AND HANDOVER
Integration: [Which ERP/CRM/portal must it connect to?]
Deliverables: [Model, API, documentation, training sessions]`;
