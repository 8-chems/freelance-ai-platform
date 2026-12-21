import { listProp } from "./csv";
import type { Triple } from "./types";

export type PriceItem = { name: string; amount: number; unit: "per hour" | "fixed"; currency: string; appliesTo: string; covers: string[] };
export type SkillRow = {
  skill: string;
  level?: number;
  years?: number;
  origin: "asserted" | "inferred";
  /** the F1 explanation when inherited ("Prophet implies Machine learning") */
  via?: string;
  proven: boolean;
};
export type ProjectRow = { id: string; title: string; type: string; domain: string; rating: number | null; onTime: boolean; skills: string[]; tasks: string[] };
export type FreelancerView = {
  name: string;
  location: string | null;
  languages: string[];
  skills: SkillRow[];
  /** child → parents (SUBSKILL_OF) */
  parents: Map<string, string[]>;
  certificates: string[];
  projects: ProjectRow[];
  rateCard: PriceItem[];
  availability: { fromDate: string; maxHours: number; load: number; capacity: number } | null;
  gdprReady: boolean;
  domainExperience: Map<string, number>;
  taskExperience: Map<string, number>;
  reputation: { mean: number; onTimeShare: number } | null;
};

const by = (all: Triple[], s: string, p: string) => all.filter((t) => t.subject === s && t.predicate === p);

export function freelancerView(all: Triple[]): FreelancerView | null {
  const name = all.find((t) => t.predicate === "HAS_SKILL")?.subject;
  if (!name) return null;

  const parents = new Map<string, string[]>();
  for (const t of all.filter((x) => x.predicate === "SUBSKILL_OF")) parents.set(t.subject, [...(parents.get(t.subject) ?? []), t.object]);

  const proven = new Set(by(all, name, "PROVEN_IN").map((t) => t.object));
  const skills: SkillRow[] = by(all, name, "HAS_SKILL").map((t) => ({
    skill: t.object,
    ...(t.props.level ? { level: Number(t.props.level) } : {}),
    ...(t.props.years ? { years: Number(t.props.years) } : {}),
    origin: t.status,
    ...(t.status === "inferred" ? { via: t.explanation } : {}),
    proven: proven.has(t.object),
  }));

  const projects: ProjectRow[] = by(all, name, "WORKED_ON").map((w) => {
    const id = w.object;
    const rated = by(all, id, "RATED")[0];
    return {
      id,
      title: w.props.title ?? id,
      type: by(all, id, "OF_TYPE")[0]?.object ?? "",
      domain: by(all, id, "IN_DOMAIN")[0]?.object ?? "",
      rating: rated ? Number(rated.object) : null,
      onTime: rated?.props.on_time === "yes",
      skills: by(all, id, "USED_SKILL").map((t) => t.object),
      tasks: by(all, id, "INCLUDED_TASK").map((t) => t.object),
    };
  });

  const rateCard: PriceItem[] = [];
  const card = by(all, name, "HAS_RATE_CARD")[0]?.object;
  for (const item of card ? by(all, card, "HAS_PRICE_ITEM") : []) {
    const amount = Number(item.props.amount);
    if (!Number.isFinite(amount)) continue;
    rateCard.push({
      name: item.object,
      amount,
      unit: item.props.unit === "fixed" ? "fixed" : "per hour",
      currency: item.props.currency ?? "EUR",
      appliesTo: by(all, item.object, "APPLIES_TO")[0]?.object ?? "",
      covers: listProp(item.props.covers),
    });
  }

  const av = by(all, name, "HAS_AVAILABILITY")[0];
  const maxHours = Number(av?.props.max_hours_week);
  const load = Number(av?.props.current_load ?? 0);
  const availability = av && Number.isFinite(maxHours) ? { fromDate: av.props.from_date ?? "", maxHours, load, capacity: maxHours - load } : null;

  const count = (pred: string) => new Map(by(all, name, pred).map((t) => [t.object, Number(t.props.projects ?? 1)] as const));
  const ratings = projects.filter((p) => p.rating !== null);
  const mean = ratings.length ? Math.round((ratings.reduce((a, p) => a + (p.rating as number), 0) / ratings.length) * 10) / 10 : null;

  return {
    name,
    location: by(all, name, "LOCATED_IN")[0]?.object ?? null,
    languages: listProp((by(all, name, "SPEAKS")[0]?.object ?? "").replace(/, /g, ";")),
    skills,
    parents,
    certificates: by(all, name, "HAS_CERTIFICATE").map((t) => t.object),
    projects,
    rateCard,
    availability,
    gdprReady: by(all, name, "IS").some((t) => t.object === "GDPR-ready"),
    domainExperience: count("HAS_DOMAIN_EXPERIENCE"),
    taskExperience: count("HAS_TASK_EXPERIENCE"),
    reputation: mean === null ? null : { mean, onTimeShare: ratings.filter((p) => p.onTime).length / ratings.length },
  };
}

export type ClientView = {
  client: string;
  request: string;
  goal: string | null;
  kpi: string | null;
  projectType: string;
  domain: string | null;
  dataset: { name: string; quality: string | null; sensitivity: string | null; region: string | null; storage: string | null } | null;
  integrations: string[];
  deliverables: string | null;
  budget: { amount: number; currency: string } | null;
  deadline: string | null;
  gdpr: boolean;
  risks: string[];
  tasks: { name: string; rule: string }[];
  skills: string[];
  effort: [number, number] | null;
};

export function clientView(all: Triple[]): ClientView | null {
  const typeT = all.find((t) => t.predicate === "HAS_PROJECT_TYPE");
  if (!typeT) return null;
  const req = typeT.subject;
  const client = all.find((t) => t.predicate === "SUBMITS" && t.object === req)?.subject ?? "Client";
  const goal = by(all, req, "HAS_GOAL")[0]?.object ?? null;
  const dsName = by(all, req, "HAS_DATASET")[0]?.object;
  const budget = by(all, req, "HAS_BUDGET")[0];
  const amount = Number(budget?.props.amount);
  const effort = /^(\d+)-(\d+) h/.exec(by(all, req, "ESTIMATED_EFFORT")[0]?.object ?? "");
  return {
    client,
    request: req,
    goal,
    kpi: goal ? (by(all, goal, "MEASURED_BY")[0]?.object ?? null) : null,
    projectType: typeT.object,
    domain: by(all, req, "IN_DOMAIN")[0]?.object ?? null,
    dataset: dsName
      ? {
          name: dsName,
          quality: by(all, dsName, "HAS_QUALITY")[0]?.object ?? null,
          sensitivity: by(all, dsName, "HAS_SENSITIVITY")[0]?.object ?? null,
          region: by(all, dsName, "IN_REGION")[0]?.object ?? null,
          storage: by(all, dsName, "STORED_IN")[0]?.object ?? null,
        }
      : null,
    integrations: by(all, req, "MUST_INTEGRATE_WITH").map((t) => t.object),
    deliverables: by(all, req, "EXPECTS")[0]?.object ?? null,
    budget: budget && Number.isFinite(amount) ? { amount, currency: budget.props.currency ?? "EUR" } : null,
    deadline: by(all, req, "HAS_DEADLINE")[0]?.props.date ?? null,
    gdpr: by(all, req, "REQUIRES_COMPLIANCE").some((t) => t.object === "GDPR"),
    risks: by(all, req, "HAS_RISK").map((t) => t.object),
    tasks: by(all, req, "REQUIRES_TASK").map((t) => ({ name: t.object, rule: t.rule })),
    skills: by(all, req, "REQUIRES_SKILL").map((t) => t.object),
    effort: effort ? [Number(effort[1]), Number(effort[2])] : null,
  };
}
