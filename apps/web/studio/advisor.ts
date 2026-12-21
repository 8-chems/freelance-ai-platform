/**
 * Deterministic plan advisor. Turns the client's requirements + the freelancer's CV facts +
 * the engine's plan/estimate into concrete, explainable recommendations (stack, models, cloud,
 * data plan, budget & deadline fit, scope options, milestones, skill gaps, missing details).
 *
 * Every suggestion carries its provenance: requested by the client, evidenced in the CV
 * (with the fact id, so the UI can link to the graph), or a best-practice suggestion.
 * No network / LLM involved, so results are reproducible and testable.
 */
import type { EstimateResult, Fact } from "./mcp";
import type { ClientProfile, PlanResult } from "./types";
import { BASE_VOCABULARY, type Resolution, type Term, type Vocabulary } from "./vocabulary/vocabulary";

export type Source = "client" | "cv" | "suggested";
export type Tool = { name: string; source: Source; factId?: string; termId?: string; isNew?: boolean };
export type GroupId = "data" | "modeling" | "cloud" | "ops" | "governance";
export type UseCaseId = "tabular_ml" | "forecasting" | "genai_rag" | "doc_intelligence" | "analytics_bi" | "vision";
export type CloudId = "aws" | "gcp" | "azure" | "eu" | "onprem" | "agnostic";
export type Fit = "unknown" | "fits" | "tight" | "over";
export type TierId = "mvp" | "production" | "handover";
export type FieldId = "objectives" | "kpis" | "data" | "quality" | "deadline" | "budget" | "tools" | "validation";

export type Tier = { id: TierId; nodeIds: string[]; nodeNames: string[]; hours: number; priceCents: number; days: number };
export type Milestone = { nodeId: string; name: string; startDay: number; endDay: number };
export type Gap = { skill: string; status: "upskill" | "collaborate" | "unsupported"; node: string };
export type DataItem = { id: "collect" | "audit" | "privacy" | "askVolume" | "cleaning" | "sources"; params?: Record<string, string> };

/** Number of canned reply options per field in the local "missing details" questions (messages: advisor.q.<field>.r1..rN). */
export const QUESTION_REPLIES: Record<FieldId, number> = {
  objectives: 0, kpis: 0, data: 4, quality: 4, deadline: 4, budget: 4, tools: 4, validation: 4,
};

export type Advice = {
  useCases: UseCaseId[];
  stack: { id: GroupId; tools: Tool[] }[];
  cloud: { provider: CloudId; source: Source; euRegion: boolean; factId?: string };
  tiers: Tier[];
  rateEur: number;
  budget: { fit: Fit; min?: number; max?: number; currency: string; p50: number; p80: number; suggestedTier?: TierId };
  deadline: { fit: Fit; targetDays?: number; p50Days: number; p80Days: number };
  milestones: Milestone[];
  data: DataItem[];
  validation: string[];
  gaps: Gap[];
  missing: FieldId[];
};

/* ---------------------------------------------------------------- helpers */

const fold = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’‘]/g, "'").toLowerCase();

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const hasWord = (text: string, word: string) => new RegExp(`(?:^|[^a-z0-9])${escapeRe(fold(word))}(?:$|[^a-z0-9])`).test(text);

/* ------------------------------------------------------- knowledge base */
/* Tools, models, platforms… are NOT named here: they are vocabulary term ids (studio/vocabulary/base.json),
   so a tool always has the same name, aliases (EN/FR) and domain everywhere in the product. */

const term = (id: string): Term => {
  const t = BASE_VOCABULARY.get(id);
  if (!t) throw new Error(`advisor knowledge base references an unknown vocabulary term: ${id}`);
  return t;
};

type UseCaseKb = {
  detect: RegExp;
  models: string[];
  data: string[];
  ops: string[];
  governance: string[];
  validation: string[];
};

export const USE_CASES: Record<UseCaseId, UseCaseKb> = {
  tabular_ml: {
    detect: /\b(churn|attrition|scoring|score|fraud\w*|risk\w*|risque\w*|classification|predict\w*|propensity|retention|default|credit)\b/,
    models: ["model.logistic-regression", "model.xgboost", "model.lightgbm", "library.shap"],
    data: ["database.postgresql", "tool.dbt", "platform.snowflake"],
    ops: ["library.scikit-learn", "tool.mlflow", "library.fastapi", "devops.docker", "devops.github-actions"],
    governance: [],
    validation: ["timeSplit", "prAuc", "calibration", "businessPilot"],
  },
  forecasting: {
    detect: /\b(forecast\w*|prevision\w*|demand\w*|demande|time[- ]series|serie\w* (?:temporelle|chronologique)\w*|replenish\w*|reappro\w*|stock\w*|inventory)\b/,
    models: ["model.ets", "model.prophet", "model.lightgbm", "model.tft"],
    data: ["database.postgresql", "tool.dbt", "platform.snowflake"],
    ops: ["library.statsforecast", "tool.mlflow", "tool.airflow", "devops.docker"],
    governance: [],
    validation: ["backtest", "wape", "businessPilot"],
  },
  genai_rag: {
    detect: /\b(rag|llms?|chatbot|assistant\w*|genai|generative|generatif\w*|gpt\w*|retrieval|knowledge base|base de connaissances|hallucinat\w*|citation\w*|semantic search)\b/,
    models: ["model.gpt", "model.claude", "model.gemini", "model.mistral", "model.llama", "concept.embeddings", "method.reranking"],
    data: ["database.pgvector", "method.hybrid-search", "library.unstructured", "library.pdfplumber"],
    ops: ["library.langgraph", "library.ai-sdk", "tool.langfuse", "devops.docker"],
    governance: ["library.presidio", "method.guardrails"],
    validation: ["groundedness", "goldenSet", "citationCheck", "humanReview"],
  },
  doc_intelligence: {
    detect: /\b(ocr|extraction|extract\w*|triage|rfp|appels? d'offres?|invoice\w*|factures?|contract\w*|contrats?|parsing)\b/,
    models: ["concept.llm", "tool.tesseract"],
    data: ["database.postgresql", "concept.object-storage"],
    ops: ["library.pydantic", "tool.pg-boss", "tool.celery", "devops.docker"],
    governance: ["library.presidio"],
    validation: ["schemaAccuracy", "goldenSet", "humanReview"],
  },
  analytics_bi: {
    detect: /\b(dashboards?|tableaux? de bord|bi|reporting|metabase|power ?bi|looker|tableau)\b/,
    models: [],
    data: ["tool.dbt", "database.postgresql", "platform.bigquery", "platform.snowflake"],
    ops: ["tool.metabase", "tool.power-bi", "tool.looker"],
    governance: [],
    validation: ["dataQualityGates", "businessPilot"],
  },
  vision: {
    detect: /\b(computer vision|vision par ordinateur|images?|camera\w*|visual inspection|inspection visuelle|defect\w*|object detection)\b/,
    models: ["model.cnn", "model.vit", "model.yolo"],
    data: ["tool.label-studio", "concept.object-storage"],
    ops: ["library.pytorch", "library.onnx", "devops.docker"],
    governance: [],
    validation: ["goldenSet", "humanReview", "businessPilot"],
  },
};

const CLOUD_SERVICES: Record<CloudId, string[]> = {
  aws: ["platform.aws-s3", "platform.aws-ecs-fargate", "platform.aws-rds", "platform.aws-cloudwatch"],
  gcp: ["platform.gcp-storage", "platform.gcp-cloud-run", "platform.bigquery", "platform.gcp-logging"],
  azure: ["platform.azure-blob", "platform.azure-container-apps", "platform.azure-postgres", "platform.azure-monitor"],
  eu: ["cloud.sovereign", "concept.object-storage", "database.postgresql", "devops.kubernetes"],
  onprem: ["devops.kubernetes", "database.postgresql", "tool.prometheus", "tool.grafana"],
  agnostic: ["devops.docker", "database.postgresql", "concept.object-storage", "devops.github-actions"],
};
const CLOUD_LLM: Partial<Record<CloudId, string>> = {
  aws: "platform.aws-bedrock",
  gcp: "platform.gcp-vertex-ai",
  azure: "platform.azure-openai",
};

/* ------------------------------------------------------ money & deadline */

export type MoneyRange = { min?: number; max?: number; currency?: string };

/** Parses "€15k–25k", "15 000 EUR", "up to 20k", "between 10 and 20k €" … */
export function parseBudget(text: string | null | undefined): MoneyRange | null {
  if (!text) return null;
  const s = fold(text).replace(/\u00a0|\u202f/g, " ");
  const currency = /€|\beur\b|euros?/.test(s) ? "EUR" : /\$|\busd\b|dollars?/.test(s) ? "USD" : /£|\bgbp\b/.test(s) ? "GBP" : undefined;

  const re = /(\d{1,3}(?:[ .,]\d{3})+|\d+(?:[.,]\d+)?)\s*(k|m)?(?![a-z0-9])/g;
  const nums: { v: number; suffix: string }[] = [];
  for (const m of s.matchAll(re)) {
    let raw = m[1] as string;
    if (/^\d{1,3}(?:[ .,]\d{3})+$/.test(raw)) raw = raw.replace(/[ .,]/g, "");
    else raw = raw.replace(",", ".");
    const v = Number.parseFloat(raw);
    if (Number.isFinite(v)) nums.push({ v, suffix: m[2] ?? "" });
  }
  if (nums.length === 0) return null;

  const mult = (x: { v: number; suffix: string }) => x.v * (x.suffix === "k" ? 1e3 : x.suffix === "m" ? 1e6 : 1);
  const first = nums[0] as { v: number; suffix: string };
  const second = nums[1];
  // "15-25k": the unit of the second number applies to the first
  const a = second && second.suffix && !first.suffix && first.v < 1000 ? first.v * (second.suffix === "k" ? 1e3 : 1e6) : mult(first);
  const result: MoneyRange = currency ? { currency } : {};
  if (second) {
    const b = mult(second);
    result.min = Math.min(a, b);
    result.max = Math.max(a, b);
  } else if (/\b(at least|minimum|min|from|over|above|exceeding|more than|au moins|a partir de|plus de)\b/.test(s)) {
    result.min = a;
  } else {
    result.max = a; // "20k", "up to 20k", "around 20k" → treated as the ceiling
  }
  return result;
}

const MONTHS: Record<string, number> = {
  january: 0, janvier: 0, february: 1, fevrier: 1, march: 2, mars: 2, april: 3, avril: 3, may: 4, mai: 4, june: 5, juin: 5,
  july: 6, juillet: 6, august: 7, aout: 7, september: 8, septembre: 8, october: 9, octobre: 9, november: 10, novembre: 10,
  december: 11, decembre: 11,
};
const DAY_MS = 86_400_000;

/** Days from `now` until the client's deadline, or null when it can't be understood. */
export function parseDeadlineDays(text: string | null | undefined, now: Date = new Date()): number | null {
  if (!text) return null;
  const s = fold(text);

  const rel = s.match(/(\d+(?:[.,]\d+)?)(?:\s*(?:-|–|to|a)\s*(\d+(?:[.,]\d+)?))?\s*(jours?|days?|semaines?|weeks?|sem\b|mois|months?)/);
  if (rel) {
    const n = Number.parseFloat(((rel[2] ?? rel[1]) as string).replace(",", "."));
    const unit = rel[3] as string;
    const k = /^(j|d)/.test(unit) ? 1 : /^(s|w)/.test(unit) ? 7 : 30;
    return Math.round(n * k);
  }

  const toDays = (d: Date) => Math.ceil((d.getTime() - now.getTime()) / DAY_MS);
  const iso = s.match(/\b(20\d\d)-(\d{2})-(\d{2})\b/);
  if (iso) return toDays(new Date(Date.UTC(+(iso[1] as string), +(iso[2] as string) - 1, +(iso[3] as string))));
  const dmy = s.match(/\b(\d{1,2})[/.](\d{1,2})[/.](20\d\d)\b/);
  if (dmy) return toDays(new Date(Date.UTC(+(dmy[3] as string), +(dmy[2] as string) - 1, +(dmy[1] as string))));

  const q = s.match(/\bq([1-4])(?:\s*(20\d\d))?\b/);
  if (q) {
    const year = q[2] ? +q[2] : now.getUTCFullYear();
    let end = new Date(Date.UTC(year, +(q[1] as string) * 3, 0));
    if (!q[2] && end < now) end = new Date(Date.UTC(year + 1, +(q[1] as string) * 3, 0));
    return toDays(end);
  }

  for (const [name, idx] of Object.entries(MONTHS)) {
    if (hasWord(s, name)) {
      const y = s.match(/\b(20\d\d)\b/);
      let year = y ? +(y[1] as string) : now.getUTCFullYear();
      let end = new Date(Date.UTC(year, idx + 1, 0)); // end of that month
      if (!y && end < now) {
        year += 1;
        end = new Date(Date.UTC(year, idx + 1, 0));
      }
      return toDays(end);
    }
  }
  return null;
}

/* ---------------------------------------------------------------- main */

export type AdvisorInput = {
  profile?: ClientProfile | undefined;
  plan: PlanResult;
  estimate: EstimateResult;
  facts: Fact[];
  cahier: string;
  /** Answers given through the local "missing details" questions, keyed by field. */
  fieldAnswers?: Partial<Record<FieldId, string>>;
  /** Discovery Q&A so far (answers such as "use GCP" or review feedback also inform tool/cloud detection). */
  history?: { question: string; answer: string }[];
  /** Standard vocabulary (shipped terms + the user's custom ones). Defaults to the shipped vocabulary. */
  vocabulary?: Vocabulary;
  now?: Date;
};

const MVP_IDS = new Set(["problem_framing", "go_no_go", "privacy_review", "data_audit", "data_collection", "modeling", "llm_evaluation"]);
const PROD_IDS = new Set(["integration", "deployment"]);

export function buildAdvice(input: AdvisorInput): Advice {
  const { plan, estimate, facts, cahier } = input;
  const vocab = input.vocabulary ?? BASE_VOCABULARY;
  const answers = input.fieldAnswers ?? {};
  const p = input.profile ?? plan.profile;

  // Effective requirements = engine profile, completed by the client's own quick answers.
  const noPreference = /\b(no preference|pas de preference|aucune preference|advise me|conseillez|conseille)\b/.test(fold(answers.tools ?? ""));
  const toolsAnswer = answers.tools && !noPreference ? [answers.tools] : [];
  const eff = {
    objectives: p?.objectives?.length ? p.objectives : answers.objectives ? [answers.objectives] : [],
    kpis: p?.kpis?.length ? p.kpis : answers.kpis ? [answers.kpis] : [],
    dataType: p?.dataType ?? answers.data ?? null,
    quality: p?.dataQualityOrAmount ?? answers.quality ?? null,
    deadline: p?.deadline ?? answers.deadline ?? null,
    budget: p?.budget ?? answers.budget ?? null,
    tools: p?.preferredModelsOrTools?.length ? p.preferredModelsOrTools : toolsAnswer,
    validation: p?.validationRequirements?.length ? p.validationRequirements : answers.validation ? [answers.validation] : [],
  };

  const corpus = fold([cahier, ...eff.objectives, ...eff.kpis, eff.dataType ?? "", eff.quality ?? "", ...eff.tools, ...eff.validation, ...(input.history ?? []).map((h) => h.answer)].join(" \n "));
  const ctx = plan.inferredContext ?? {};

  /* ---- what the client mentions, in standard terms ---- */
  const mentions = vocab.scan([cahier, ...eff.objectives, ...eff.kpis, eff.dataType ?? "", eff.quality ?? "", ...eff.tools, ...eff.validation, ...(input.history ?? []).map((h) => h.answer)].join(" \n "));
  const mentioned = new Set(mentions.map((m) => m.term.id));

  /* ---- use cases: wording rules + the use case implied by standard terms (e.g. "churn", "RAG") ---- */
  const useCases = (Object.keys(USE_CASES) as UseCaseId[]).filter((id) => USE_CASES[id].detect.test(corpus));
  for (const m of mentions) if (m.term.useCase && !useCases.includes(m.term.useCase)) useCases.push(m.term.useCase);
  if (ctx.uses_llm === true && !useCases.includes("genai_rag")) useCases.push("genai_rag");
  if (plan.planNodes.some((n) => n.id === "llm_evaluation") && !useCases.includes("genai_rag")) useCases.push("genai_rag");

  /* ---- CV evidence: facts are resolved to standard terms, so "xgboost", "XG Boost" and "XGBoost 2" all count ---- */
  const idsOf = (r: Resolution) => (r.term ? [r.term, ...r.related] : []);
  const factInfo = facts.map((f) => ({ f, res: vocab.resolveFact(f), quoteIds: vocab.mentioned(f.source?.quote ?? "") }));
  const findFact = (termId: string): Fact | undefined =>
    factInfo.find((x) => idsOf(x.res).some((t) => t.id === termId))?.f ?? factInfo.find((x) => x.quoteIds.has(termId))?.f;

  const toTool = (termId: string): Tool => {
    const t = term(termId);
    if (mentioned.has(termId)) return { name: t.label, source: "client", termId };
    const fact = findFact(termId);
    return fact ? { name: t.label, source: "cv", factId: fact.id, termId } : { name: t.label, source: "suggested", termId };
  };
  const rank: Record<Source, number> = { client: 0, cv: 1, suggested: 2 };
  const uniq = (tools: Tool[]) => {
    const seen = new Set<string>();
    return tools
      .filter((t) => (seen.has(t.name) ? false : (seen.add(t.name), true)))
      .sort((a, b) => rank[a.source] - rank[b.source]);
  };

  /* ---- cloud: provider comes from the vocabulary term (AWS Lambda, BigQuery, Azure Blob… all know their provider) ---- */
  let provider: CloudId = "agnostic";
  let cloudSource: Source = "suggested";
  let cloudFact: string | undefined;
  const explicit = mentions.find((m) => m.term.provider);
  if (explicit?.term.provider) {
    provider = explicit.term.provider;
    cloudSource = "client";
  } else {
    for (const x of factInfo) {
      const hit = idsOf(x.res).find((t) => t.provider);
      if (hit?.provider) {
        provider = hit.provider;
        cloudSource = "cv";
        cloudFact = x.f.id;
        break;
      }
    }
  }
  const euRegion = provider === "eu" || ctx.contains_personal_data === true || /\b(gdpr|rgpd|residence|data residency|eu data|europe\w*)\b/.test(corpus);

  /* ---- stack ---- */
  const kb = useCases.map((u) => USE_CASES[u]);
  const group = (key: "models" | "data" | "ops" | "governance") => uniq(kb.flatMap((k) => k[key]).map(toTool));

  const cloudTools: Tool[] = CLOUD_SERVICES[provider].map((id) => ({ name: term(id).label, source: cloudSource, termId: id, ...(cloudFact ? { factId: cloudFact } : {}) }));
  const llm = CLOUD_LLM[provider];
  if (llm && useCases.includes("genai_rag")) cloudTools.push({ name: term(llm).label, source: cloudSource, termId: llm });

  // anything the client asked for that isn't already in the stack: reuse its standard name, or keep their words and flag it as a new term
  const shown = new Set(kb.flatMap((k) => [...k.models, ...k.data, ...k.ops, ...k.governance]));
  const extraClient: Tool[] = [];
  for (const raw of eff.tools) {
    const r = vocab.resolve(raw);
    if (r.term) {
      if (shown.has(r.term.id) || r.term.provider) continue; // already listed, or a cloud (handled above)
      extraClient.push({ name: r.term.label, source: "client", termId: r.term.id });
    } else {
      extraClient.push({ name: r.proposal.label, source: "client", isNew: true });
    }
  }

  const stack: Advice["stack"] = [
    { id: "data" as const, tools: group("data") },
    { id: "modeling" as const, tools: uniq([...extraClient, ...group("models")]) },
    { id: "cloud" as const, tools: cloudTools },
    { id: "ops" as const, tools: group("ops") },
    { id: "governance" as const, tools: group("governance") },
  ].filter((g) => g.tools.length > 0);

  /* ---- gaps ---- */
  const gapMap = new Map<string, Gap>();
  const worst = { upskill: 1, collaborate: 2, unsupported: 3 } as const;
  for (const n of plan.planNodes) {
    for (const c of plan.capabilityReport?.[n.id] ?? []) {
      if (c.status !== "upskill" && c.status !== "collaborate" && c.status !== "unsupported") continue;
      const prev = gapMap.get(c.skill);
      if (!prev || worst[c.status] > worst[prev.status]) gapMap.set(c.skill, { skill: vocab.labelOf(c.skill), status: c.status, node: n.name });
    }
  }
  const gaps = [...gapMap.values()];

  /* ---- tiers (scope options) ---- */
  const effortP50 = Math.max(estimate.effortHours.p50, 1);
  const rateEur = estimate.price.p50Cents / 100 / effortP50;
  const nodes = plan.planNodes;
  const tierOf = (id: string, idx: number): TierId =>
    MVP_IDS.has(id) ? "mvp" : PROD_IDS.has(id) ? "production" : id === "handover" || id === "done" ? "handover" : idx < nodes.length * 0.6 ? "mvp" : idx < nodes.length * 0.85 ? "production" : "handover";
  const buckets: Record<TierId, typeof nodes> = { mvp: [], production: [], handover: [] };
  nodes.forEach((n, i) => buckets[tierOf(n.id, i)].push(n));
  const totalLikely = Math.max(nodes.reduce((a, n) => a + n.hours.likely, 0), 1);
  const tiers: Tier[] = [];
  let cumHours = 0;
  const cumNodes: typeof nodes = [];
  for (const id of ["mvp", "production", "handover"] as TierId[]) {
    if (buckets[id].length === 0) continue;
    cumNodes.push(...buckets[id]);
    cumHours += buckets[id].reduce((a, n) => a + n.hours.likely, 0);
    const scale = effortP50 / totalLikely; // align PERT likely-hours with the Monte-Carlo P50
    tiers.push({
      id,
      nodeIds: cumNodes.map((n) => n.id),
      nodeNames: cumNodes.map((n) => n.name),
      hours: Math.round(cumHours * scale),
      priceCents: Math.round(cumHours * scale * rateEur * 100),
      days: Math.max(1, Math.round((cumHours / totalLikely) * estimate.calendarDays.p50)),
    });
  }

  /* ---- budget ---- */
  const money = parseBudget(eff.budget);
  const currency = estimate.price.currency;
  const p50 = estimate.price.p50Cents / 100;
  const p80 = estimate.price.p80Cents / 100;
  let budgetFit: Fit = "unknown";
  let suggestedTier: TierId | undefined;
  if (money && (money.max !== undefined || money.min !== undefined) && (!money.currency || money.currency === currency)) {
    if (money.max === undefined) budgetFit = "fits";
    else budgetFit = p80 <= money.max ? "fits" : p50 <= money.max ? "tight" : "over";
    if (budgetFit !== "fits" && money.max !== undefined) {
      const fitting = tiers.filter((t) => t.priceCents / 100 <= (money.max as number));
      suggestedTier = fitting[fitting.length - 1]?.id;
    }
  }

  /* ---- deadline & milestones ---- */
  const target = parseDeadlineDays(eff.deadline, input.now);
  const p50Days = estimate.calendarDays.p50;
  const p80Days = estimate.calendarDays.p80;
  const deadlineFit: Fit = target === null || target <= 0 ? "unknown" : p80Days <= target ? "fits" : p50Days <= target ? "tight" : "over";

  // Cumulative-share rounding keeps the schedule exactly within the P50 duration.
  const milestones: Milestone[] = [];
  let prevEnd = 0;
  let cum = 0;
  for (const n of nodes) {
    cum += n.hours.likely;
    if (n.hours.likely <= 0) {
      // zero-effort marker (e.g. "done") sits on the last working day
      const day = Math.max(1, prevEnd);
      milestones.push({ nodeId: n.id, name: n.name, startDay: day, endDay: day });
      continue;
    }
    const start = prevEnd + 1;
    const end = Math.max(start, Math.round((cum / totalLikely) * p50Days));
    milestones.push({ nodeId: n.id, name: n.name, startDay: start, endDay: end });
    prevEnd = end;
  }

  /* ---- data plan ---- */
  const data: DataItem[] = [];
  const noData = ctx.has_data === false || /\b(no data|aucune donnee|pas de donnees|greenfield|from scratch|a collecter|to be collected|sans donnees)\b/.test(corpus);
  if (noData) data.push({ id: "collect" });
  else if (eff.dataType || ctx.has_data === true) data.push({ id: "audit" });
  if (ctx.contains_personal_data === true || /\b(pii|personal data|donnees personnelles|rgpd|gdpr|patient\w*|sante|health)\b/.test(corpus)) data.push({ id: "privacy" });
  if (!eff.quality && !noData) data.push({ id: "askVolume" });
  if (/\b(dirty|messy|inconsistent|missing values|sale|incomplet\w*|needs? (?:significant )?cleaning|nettoyage)\b/.test(fold(`${eff.quality ?? ""} ${cahier}`))) data.push({ id: "cleaning" });
  const systems = [...new Set(mentions.filter((m) => m.term.source).map((m) => m.term.label))];
  if (systems.length) data.push({ id: "sources", params: { list: systems.join(", ") } });

  /* ---- validation ---- */
  const validation = [...new Set(useCases.flatMap((u) => USE_CASES[u].validation))];

  /* ---- missing details ---- */
  const missing: FieldId[] = [];
  if (eff.objectives.length === 0) missing.push("objectives");
  if (eff.kpis.length === 0) missing.push("kpis");
  if (!eff.dataType) missing.push("data");
  if (!eff.quality) missing.push("quality");
  if (!eff.deadline) missing.push("deadline");
  if (!eff.budget) missing.push("budget");
  if (eff.tools.length === 0 && explicit === undefined && answers.tools === undefined) missing.push("tools");
  if (eff.validation.length === 0) missing.push("validation");

  return {
    useCases,
    stack,
    cloud: { provider, source: cloudSource, euRegion, ...(cloudFact ? { factId: cloudFact } : {}) },
    tiers,
    rateEur: Math.round(rateEur),
    budget: {
      fit: budgetFit,
      ...(money?.min !== undefined ? { min: money.min } : {}),
      ...(money?.max !== undefined ? { max: money.max } : {}),
      currency,
      p50,
      p80,
      ...(suggestedTier ? { suggestedTier } : {}),
    },
    deadline: { fit: deadlineFit, ...(target !== null && target > 0 ? { targetDays: target } : {}), p50Days, p80Days },
    milestones,
    data,
    validation,
    gaps,
    missing,
  };
}
