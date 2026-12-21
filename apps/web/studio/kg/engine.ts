/**
 * Rule engine for the two knowledge graphs. Given only ASSERTED triples it derives every INFERRED triple, each with its
 * rule, premises and a plain-language explanation:
 *   client      R1 project type → tasks   R2 tasks → skills   R3 GDPR   R4 data quality   R5 integration   R6 effort   R7 cost band & budget risk
 *   freelancer  F1 skill inheritance   F2 proven skill   F3 domain experience   F4 task experience   F5 reputation   F6 GDPR-ready   F7 capacity
 */
import { fmtDate, fmtNum } from "./format";
import { BENCHMARK_RATE, PROJECT_TYPE_BY_NAME, RATING_PROVEN, TASKS, TASK_BY_NAME } from "./ontology";
import { type Triple, tripleKey } from "./types";

const triple = (
  subject: string, predicate: string, object: string, rule: string, premises: string[], explanation: string, props: Record<string, string> = {},
): Triple => ({ subject, predicate, object, status: "inferred", rule, premises, explanation, props });

const eq = (a: string | undefined, b: string) => (a ?? "").trim().toLowerCase() === b.toLowerCase();

/* ============================================================== client */

export function inferClient(asserted: Triple[]): Triple[] {
  const find = (s: string | undefined, p: string) => asserted.filter((t) => t.subject === s && t.predicate === p);
  const first = (s: string | undefined, p: string) => find(s, p)[0];

  const typeTriple = asserted.find((t) => t.predicate === "HAS_PROJECT_TYPE");
  if (!typeTriple) return [];
  const req = typeTriple.subject;
  const projectType = typeTriple.object;
  const typeDef = PROJECT_TYPE_BY_NAME.get(projectType);
  const dataset = first(req, "HAS_DATASET")?.object;
  const quality = first(dataset, "HAS_QUALITY");
  const sensitivity = first(dataset, "HAS_SENSITIVITY");
  const region = first(dataset, "IN_REGION");

  const out: Triple[] = [];

  // R3 — GDPR
  const gdpr = eq(sensitivity?.object, "personal data") && eq(region?.object, "EU");
  if (gdpr && sensitivity && region) {
    out.push(triple(req, "REQUIRES_COMPLIANCE", "GDPR", "R3", [tripleKey(sensitivity), tripleKey(region)], "personal data in the EU requires GDPR compliance"));
  }
  // R4 — data quality risk
  const lowQuality = eq(quality?.object, "low");
  if (lowQuality && quality) {
    out.push(triple(req, "HAS_RISK", "Data quality risk", "R4", [tripleKey(quality)], "low data quality is a delivery risk"));
  }

  // R1 / R3 / R4 / R5 — tasks (first rule that asks for a task is its reason)
  const taskWhy = new Map<string, { rule: string; premises: string[]; explanation: string }>();
  const want = (task: string, rule: string, premises: string[], explanation: string) => {
    if (!taskWhy.has(task)) taskWhy.set(task, { rule, premises, explanation });
  };
  for (const task of typeDef?.coreTasks ?? []) {
    want(task, "R1", [tripleKey(typeTriple)], `${projectType} decomposes into the core task '${task}'`);
  }
  if (lowQuality && quality) want("Data collection and cleaning", "R4", [tripleKey(quality)], "low data quality requires a cleaning task");
  const integ = first(req, "MUST_INTEGRATE_WITH");
  if (integ) want("Integration", "R5", [tripleKey(integ)], "integration with a client system requires an integration task");
  if (gdpr && sensitivity && region) want("Privacy review", "R3", [tripleKey(sensitivity), tripleKey(region)], "GDPR compliance requires a privacy review task");

  const tasks = TASKS.filter((t) => taskWhy.has(t.name));
  const taskTriples = tasks.map((t) => {
    const w = taskWhy.get(t.name) as { rule: string; premises: string[]; explanation: string };
    return triple(req, "REQUIRES_TASK", t.name, w.rule, w.premises, w.explanation);
  });
  out.push(...taskTriples);

  // R2 — skills needed by the tasks (+ the project type's core skill)
  const seenSkills = new Set<string>();
  for (const t of tasks) {
    if (seenSkills.has(t.skill)) continue;
    seenSkills.add(t.skill);
    out.push(triple(req, "REQUIRES_SKILL", t.skill, "R2", [`${req} REQUIRES_TASK ${t.name}`], `needed for: ${t.name}`));
  }
  if (typeDef && !seenSkills.has(typeDef.coreSkill)) {
    out.push(triple(req, "REQUIRES_SKILL", typeDef.coreSkill, "R2", [tripleKey(typeTriple)], `needed for: ${projectType}`));
  }

  // R6 — effort
  if (tasks.length) {
    const min = tasks.reduce((a, t) => a + t.hours[0], 0);
    const max = tasks.reduce((a, t) => a + t.hours[1], 0);
    const mid = Math.round((min + max) / 2);
    out.push(triple(req, "ESTIMATED_EFFORT", `${min}-${max} h (mid ${mid} h)`, "R6", taskTriples.map(tripleKey), "sum of benchmark hour ranges"));

    // R7 — cost band and budget risk
    const rate = BENCHMARK_RATE.amount;
    const cur = BENCHMARK_RATE.currency;
    out.push(triple(req, "ESTIMATED_COST_BAND", `${fmtNum(min * rate)}-${fmtNum(max * rate)} ${cur} at ${rate} ${cur}/h`, "R7", [`${req} ESTIMATED_EFFORT ...`, `benchmark rate ${rate} ${cur}/h`], "effort x benchmark rate"));
    const budget = first(req, "HAS_BUDGET");
    const amount = Number(budget?.props.amount);
    if (budget && Number.isFinite(amount) && max * rate > amount) {
      out.push(triple(req, "HAS_RISK", "Budget risk", "R7", [`cost band upper bound ${fmtNum(max * rate)} > budget ${fmtNum(amount)}`], "upper bound of the cost band exceeds the budget"));
    }
  }
  return out;
}

/* ============================================================== freelancer */

export function inferFreelancer(asserted: Triple[]): Triple[] {
  const expert = asserted.find((t) => t.predicate === "HAS_SKILL")?.subject;
  if (!expert) return [];
  const out: Triple[] = [];

  const parents = new Map<string, string[]>();
  for (const t of asserted.filter((x) => x.predicate === "SUBSKILL_OF")) parents.set(t.subject, [...(parents.get(t.subject) ?? []), t.object]);
  const ancestorsOf = (skill: string): string[] => {
    const seen = new Set<string>();
    const walk = (s: string) => {
      for (const p of parents.get(s) ?? []) if (!seen.has(p)) { seen.add(p); walk(p); }
    };
    walk(skill);
    return [...seen];
  };

  // F1 — skill inheritance
  const asserted_skills = asserted.filter((t) => t.subject === expert && t.predicate === "HAS_SKILL");
  const held = new Set(asserted_skills.map((t) => t.object));
  for (const base of asserted_skills.map((t) => t.object)) {
    const walk = (cur: string, path: string[]) => {
      for (const parent of parents.get(cur) ?? []) {
        if (path.includes(parent)) continue;
        const hops = [...path, parent];
        if (!held.has(parent)) {
          held.add(parent);
          const premises = [`${expert} HAS_SKILL ${base}`];
          let prev = base;
          for (const h of hops) {
            premises.push(`${prev} SUBSKILL_OF ${h}`);
            prev = h;
          }
          out.push(triple(expert, "HAS_SKILL", parent, "F1", premises, `${base} implies ${parent}`));
        }
        walk(parent, hops);
      }
    };
    walk(base, []);
  }

  // past projects
  const projects = asserted.filter((t) => t.subject === expert && t.predicate === "WORKED_ON").map((t) => t.object);
  const of = (p: string, pred: string) => asserted.filter((t) => t.subject === p && t.predicate === pred).map((t) => t.object);
  const rating = (p: string) => Number(of(p, "RATED")[0]);
  const rated = projects.filter((p) => Number.isFinite(rating(p)));

  // F2 — proven skills
  const usedExpanded = new Map<string, Set<string>>();
  for (const p of projects) {
    const used = new Set<string>();
    for (const s of of(p, "USED_SKILL")) {
      used.add(s);
      for (const a of ancestorsOf(s)) used.add(a);
    }
    usedExpanded.set(p, used);
  }
  const provenSkills = [...held]
    .filter((s) => rated.filter((p) => rating(p) >= RATING_PROVEN && usedExpanded.get(p)?.has(s)).length >= 2)
    .sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }));
  for (const s of provenSkills) {
    const ps = rated.filter((p) => rating(p) >= RATING_PROVEN && usedExpanded.get(p)?.has(s));
    out.push(triple(expert, "PROVEN_IN", s, "F2", ps.map((p) => `${p} USED_SKILL (or a sub-skill of) ${s}`), "shown in 2+ past projects rated 4.5 or more"));
  }

  // F3 — domain experience, F4 — task experience (in order of first appearance)
  const groupBy = (pred: string) => {
    const m = new Map<string, string[]>();
    for (const p of projects) for (const v of of(p, pred)) m.set(v, [...(m.get(v) ?? []), p]);
    return m;
  };
  for (const [domain, ps] of groupBy("IN_DOMAIN")) {
    out.push(triple(expert, "HAS_DOMAIN_EXPERIENCE", domain, "F3", ps.map((p) => `${p} IN_DOMAIN ${domain}`), `${ps.length} past project(s) in ${domain}`, { projects: String(ps.length) }));
  }
  for (const [task, ps] of groupBy("INCLUDED_TASK")) {
    out.push(triple(expert, "HAS_TASK_EXPERIENCE", task, "F4", ps.map((p) => `${p} INCLUDED_TASK ${task}`), `task done in ${ps.length} past project(s)`, { projects: String(ps.length) }));
  }

  // F5 — reputation
  if (rated.length) {
    const mean = rated.reduce((a, p) => a + rating(p), 0) / rated.length;
    const onTime = rated.filter((p) => asserted.some((t) => t.subject === p && t.predicate === "RATED" && eq(t.props.on_time, "yes"))).length;
    out.push(triple(expert, "HAS_REPUTATION", `${mean.toFixed(1)} of 5, ${Math.round((onTime / rated.length) * 100)}% on time`, "F5", rated.map((p) => `${p} RATED ${of(p, "RATED")[0]}`), "mean rating and on-time share"));
  }

  // F6 — GDPR-ready
  const cert = asserted.find((t) => t.subject === expert && t.predicate === "HAS_CERTIFICATE");
  const certifies = cert ? asserted.find((t) => t.subject === cert.object && t.predicate === "CERTIFIES" && eq(t.object, "Data protection")) : undefined;
  const loc = asserted.find((t) => t.subject === expert && t.predicate === "LOCATED_IN");
  if (cert && certifies && loc && eq(loc.object, "EU")) {
    out.push(triple(expert, "IS", "GDPR-ready", "F6", [tripleKey(cert), tripleKey(loc)], "data protection certificate and EU location"));
    if (!held.has("Data protection")) {
      held.add("Data protection");
      out.push(triple(expert, "HAS_SKILL", "Data protection", "F6", [tripleKey(certifies)], "certificate certifies the skill"));
    }
  }

  // F7 — capacity
  const av = asserted.find((t) => t.subject === expert && t.predicate === "HAS_AVAILABILITY");
  if (av) {
    const max = Number(av.props.max_hours_week);
    const load = Number(av.props.current_load ?? 0);
    if (Number.isFinite(max)) {
      out.push(triple(expert, "HAS_CAPACITY", `${max - load} h/week from ${fmtDate(av.props.from_date ?? "")}`, "F7", [`max ${max} h/week`, `current load ${load} h/week`], "maximum hours minus current load"));
    }
  }
  return out;
}

/** asserted + inferred in one list (what the UI shows) */
export const withInference = (asserted: Triple[], kind: "client" | "freelancer"): Triple[] => [
  ...asserted,
  ...(kind === "client" ? inferClient(asserted) : inferFreelancer(asserted)),
];

/** The triple that a premise text refers to (if it is one), so a derivation can be followed back to the facts. */
export function indexTriples(all: Triple[]): Map<string, Triple> {
  return new Map(all.map((t) => [tripleKey(t), t]));
}

export type Derivation = { text: string; triple: Triple | null; children: Derivation[] };

/** Why is this true? Expands the premises recursively down to asserted facts. */
export function derive(t: Triple, index: Map<string, Triple>, depth = 0): Derivation {
  const children =
    t.status === "inferred" && depth < 8
      ? t.premises.map((p): Derivation => {
          const src = index.get(p);
          return src ? derive(src, index, depth + 1) : { text: p, triple: null, children: [] };
        })
      : [];
  return { text: tripleKey(t), triple: t, children };
}

export { TASK_BY_NAME };
