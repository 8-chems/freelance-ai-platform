/**
 * Turns a live session (CV facts, the client brief, the freelancer's rate settings) into the same asserted triples
 * as the real-world CSV files, so the SAME rules (R*, F*, M*) explain it. Only what the user actually provided is asserted.
 */
import type { Advice } from "../advisor";
import { parseBudget, parseDeadlineDays } from "../advisor";
import type { ClientProfile, GraphFact } from "../types";
import type { Vocabulary } from "../vocabulary/vocabulary";
import { addDaysIso, fmtDate, fmtNum } from "./format";
import { PROJECT_TYPE_OF_USE_CASE, TASKS } from "./ontology";
import type { Triple } from "./types";

export type FreelancerSettings = {
  /** default hourly rate, used for every task without its own rate */
  hourlyRate: number;
  currency: string;
  /** optional rate per task type (rate card) */
  taskRates: Record<string, number>;
  euBased: boolean;
  dataProtectionCertificate: boolean;
  maxHoursWeek: number;
  currentLoad: number;
  /** ISO date the freelancer can start */
  availableFrom: string;
};

export const DEFAULT_SETTINGS = (today: string): FreelancerSettings => ({
  hourlyRate: 85,
  currency: "EUR",
  taskRates: {},
  euBased: true,
  dataProtectionCertificate: false,
  maxHoursWeek: 30,
  currentLoad: 0,
  availableFrom: today,
});

const A = (
  out: Triple[],
  subject: string,
  predicate: string,
  object: string,
  props: Record<string, string> = {},
) =>
  out.push({
    subject,
    predicate,
    object,
    status: "asserted",
    rule: "",
    premises: [],
    explanation: "",
    props,
  });

const LEVELS: [RegExp, number][] = [
  [/expert/i, 5],
  [/advanced|senior|confirm/i, 4],
  [/intermediate|mid|inter/i, 3],
  [/beginner|junior|basic|notions?/i, 2],
];
const levelOf = (s: string | undefined) => (s ? (LEVELS.find(([re]) => re.test(s))?.[1] ?? 3) : 3);

export function freelancerTriples(
  facts: GraphFact[],
  vocab: Vocabulary,
  s: FreelancerSettings,
  name = "Freelancer",
): Triple[] {
  const out: Triple[] = [];
  A(out, name, "LOCATED_IN", s.euBased ? "EU" : "Outside EU");

  // skills (merged by standard term) + the languages spoken
  const skills = new Map<string, { years?: number; level: number; termId?: string }>();
  const spoken: string[] = [];
  for (const f of facts) {
    if (f.predicate === "WORKED_ON") continue;
    const res = vocab.resolveFact(f);
    if (res.term?.type === "sector") continue;
    if (res.term?.type === "spoken") {
      spoken.push(res.term.label);
      continue;
    }
    const label = res.term ? res.term.label : res.proposal.label;
    const prev = skills.get(label);
    const years = f.yearsUsed ?? undefined;
    skills.set(label, {
      level: Math.max(prev?.level ?? 0, levelOf(f.level)),
      ...(years !== undefined || prev?.years !== undefined
        ? { years: Math.max(years ?? 0, prev?.years ?? 0) }
        : {}),
      ...(res.term ? { termId: res.term.id } : {}),
    });
  }
  if (spoken.length) A(out, name, "SPEAKS", spoken.join(", "));
  for (const [label, v] of skills) {
    A(out, name, "HAS_SKILL", label, {
      level: String(v.level),
      ...(v.years !== undefined ? { years: String(v.years) } : {}),
    });
  }
  // the skill hierarchy comes from the vocabulary's "broader" links
  const hops = new Set<string>();
  for (const v of skills.values()) {
    if (!v.termId) continue;
    const chain = vocab.lineage(v.termId);
    for (let i = 0; i + 1 < chain.length; i++) {
      const child = (chain[i] as { label: string }).label;
      const parent = (chain[i + 1] as { label: string }).label;
      if (!hops.has(`${child}>${parent}`)) {
        hops.add(`${child}>${parent}`);
        A(out, child, "SUBSKILL_OF", parent);
      }
    }
  }

  if (s.dataProtectionCertificate) {
    A(out, name, "HAS_CERTIFICATE", "Data protection certificate");
    A(out, "Data protection certificate", "CERTIFIES", "Data protection");
  }

  // past work mentioned in the CV (no ratings: only what was stated)
  let n = 0;
  for (const f of facts.filter((x) => x.predicate === "WORKED_ON")) {
    const res = vocab.resolveFact(f);
    const id = `P${++n}`;
    const label = res.term ? res.term.label : res.proposal.label;
    A(out, name, "WORKED_ON", id, { title: label });
    const type = res.term?.useCase ? PROJECT_TYPE_OF_USE_CASE[res.term.useCase] : undefined;
    if (type) A(out, id, "OF_TYPE", type);
    const mentioned = vocab.scan(`${f.objectId} ${f.source?.quote ?? ""}`).map((m) => m.term);
    const sector = mentioned.find((t) => t.type === "sector");
    if (sector) A(out, id, "IN_DOMAIN", sector.label);
    for (const t of [
      ...new Map(
        mentioned
          .filter((t) => !["sector", "spoken", "usecase"].includes(t.type))
          .map((t) => [t.id, t]),
      ).values(),
    ]) {
      A(out, id, "USED_SKILL", t.label);
    }
    const projText = `${f.objectId} ${f.source?.quote ?? ""}`.toLowerCase();
    const taskHints: [RegExp, string][] = [
      [/\b(audit|profil|explorat|qualit)/, "Data audit"],
      [/\b(clean|collect|etl|pipeline|ingest|nettoy)/, "Data collection and cleaning"],
      [
        /\b(model|forecast|churn|scoring|train|rag|xgboost|prophet|lightgbm|pytorch)/,
        "Modeling and experiments",
      ],
      [/\b(evaluat|backtest|validat|faithfulness|benchmark|test)/, "Evaluation"],
      [/\b(integrat|sap|crm|erp|hubspot|sharepoint|connect)/, "Integration"],
      [/\b(deploy|docker|aws|ecs|fastapi|api|prod|ci\/cd)/, "Deployment"],
      [/\b(doc|runbook|handover|train|formation|rédac)/, "Handover and docs"],
      [/\b(gdpr|rgpd|privacy|pii|pseudonym|compliance)/, "Privacy review"],
    ];
    for (const [re, taskName] of taskHints) {
      if (re.test(projText)) A(out, id, "INCLUDED_TASK", taskName);
    }
  }

  A(out, name, "HAS_AVAILABILITY", "Availability", {
    from_date: s.availableFrom,
    max_hours_week: String(s.maxHoursWeek),
    current_load: String(s.currentLoad),
  });
  A(out, name, "HAS_RATE_CARD", "Rate card");
  for (const t of TASKS) {
    A(out, "Rate card", "HAS_PRICE_ITEM", `Price: ${t.name}`, {
      amount: String(s.taskRates[t.name] ?? s.hourlyRate),
      unit: "per hour",
      currency: s.currency,
    });
    A(out, `Price: ${t.name}`, "APPLIES_TO", t.name);
  }
  return out;
}

export type ClientInput = {
  profile?: ClientProfile | undefined;
  advice: Advice;
  vocabulary: Vocabulary;
  cahier: string;
  context: Record<string, unknown>;
  hasIntegrationStep: boolean;
  now: Date;
};

const QUALITY: [RegExp, string][] = [
  [
    /\b(low|poor|messy|dirty|incomplete|inconsistent|missing|desordonn\w*|sale|incomplet\w*|faible|mauvais\w*)\b/i,
    "low",
  ],
  [/\b(high|clean|good|reliable|propre\w*|fiable\w*|bonne?)\b/i, "high"],
];

export function clientTriples(i: ClientInput): Triple[] {
  const out: Triple[] = [];
  const type = i.advice.useCases[0] ? PROJECT_TYPE_OF_USE_CASE[i.advice.useCases[0]] : undefined;
  if (!type) return out;
  const p = i.profile;
  const req = "Request";
  A(out, "Client", "SUBMITS", req);

  for (const [k, goal] of (p?.objectives ?? []).entries()) {
    A(out, req, "HAS_GOAL", goal);
    if (k === 0 && p?.kpis?.length) A(out, goal, "MEASURED_BY", p.kpis.join("; "));
  }
  A(out, req, "HAS_PROJECT_TYPE", type);

  const corpus = [
    i.cahier,
    ...(p?.objectives ?? []),
    ...(p?.kpis ?? []),
    p?.dataType ?? "",
    p?.dataQualityOrAmount ?? "",
    ...(p?.preferredModelsOrTools ?? []),
  ].join(" \n ");
  const mentioned = i.vocabulary.scan(corpus).map((m) => m.term);
  const sector = mentioned.find((t) => t.type === "sector");
  if (sector) A(out, req, "IN_DOMAIN", sector.label);

  // dataset
  const quality = p?.dataQualityOrAmount
    ? (QUALITY.find(([re]) => re.test(p.dataQualityOrAmount as string))?.[1] ?? "medium")
    : null;
  const personal =
    i.context.contains_personal_data === true || i.advice.data.some((d) => d.id === "privacy");
  const sources = mentioned.filter((t) => t.source);
  if (p?.dataType || quality || personal || sources.length) {
    A(out, req, "HAS_DATASET", "Dataset");
    if (sources[0]) A(out, "Dataset", "STORED_IN", sources[0].label);
    if (quality) A(out, "Dataset", "HAS_QUALITY", quality);
    if (personal) A(out, "Dataset", "HAS_SENSITIVITY", "personal data");
    if (i.advice.cloud.euRegion || personal) A(out, "Dataset", "IN_REGION", "EU");
  }

  const system = mentioned.find((t) => t.type === "system");
  if (system && /integrat|connect|plug|erp|crm|intégr/i.test(corpus))
    A(out, req, "MUST_INTEGRATE_WITH", system.label);
  else if (i.hasIntegrationStep) A(out, req, "MUST_INTEGRATE_WITH", "Client systems");

  const money = parseBudget(p?.budget);
  const amount = money?.max ?? money?.min;
  if (money && amount !== undefined) {
    const cur = money.currency ?? "EUR";
    A(out, req, "HAS_BUDGET", `${fmtNum(amount)} ${cur}`, {
      amount: String(amount),
      currency: cur,
    });
  }
  const days = parseDeadlineDays(p?.deadline, i.now);
  if (days !== null && days > 0) {
    const date = addDaysIso(i.now.toISOString().slice(0, 10), days);
    A(out, req, "HAS_DEADLINE", fmtDate(date), { date });
  }
  return out;
}
