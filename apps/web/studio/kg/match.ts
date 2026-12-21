import type { MatchRow } from "./csv";
/**
 * Matching rules M1–M7: gate (GDPR), skills, price, schedule, experience, reputation, weighted ranking.
 * Each criterion returns a score AND the sentence that explains it, so a ranking can always be justified.
 */
import { itemFor } from "./economics";
import { addDaysIso, fmtDate, fmtNum, round2 } from "./format";
import { BENCHMARK_RATE, MATCH_WEIGHTS, TASK_BY_NAME } from "./ontology";
import type { ClientView, FreelancerView, PriceItem } from "./views";

export type SkillMatchDetail = {
  required: string;
  matched: boolean;
  via: "direct" | "inferred_f1" | "certificate_f6" | "missing";
  chain: string[];
  proven: boolean;
};

export type Criterion = {
  id: "M1" | "M2" | "M3" | "M4" | "M5" | "M6";
  name: string;
  weight: number | "hard";
  score: number;
  explanation: string;
  inferenceRules?: string[];
  skillDetails?: SkillMatchDetail[];
};
export type MatchResult = {
  candidate: string;
  eliminated: boolean;
  criteria: Criterion[];
  total: number;
  imported?: boolean;
};

export type PriceOption = {
  kind: "package" | "per-task";
  min: number;
  max: number;
  expected: number;
  label: string;
};

/** M3 helper: every way to buy the work, then the one with the cheapest worst case. */
export function priceOptions(c: ClientView, f: FreelancerView): PriceOption[] {
  const taskNames = c.tasks.map((t) => t.name);
  const hoursOf = (task: string) => (TASK_BY_NAME.get(task)?.hours ?? [0, 0]) as [number, number];
  const priceTask = (task: string): [number, number] => {
    const item = itemFor(f, task);
    const h = hoursOf(task);
    if (!item) return [h[0] * BENCHMARK_RATE.amount, h[1] * BENCHMARK_RATE.amount];
    return item.unit === "fixed"
      ? [item.amount, item.amount]
      : [h[0] * item.amount, h[1] * item.amount];
  };
  const sum = (tasks: string[]): [number, number] =>
    tasks.reduce<[number, number]>(
      (a, t) => [a[0] + priceTask(t)[0], a[1] + priceTask(t)[1]],
      [0, 0],
    );
  const mid = (min: number, max: number) => Math.round((min + max) / 2);

  const options: PriceOption[] = [];
  const [pMin, pMax] = sum(taskNames);
  options.push({
    kind: "per-task",
    min: pMin,
    max: pMax,
    expected: mid(pMin, pMax),
    label: "per-task option",
  });

  const pkg: PriceItem | undefined = f.rateCard.find(
    (p) => p.appliesTo === c.projectType && p.unit === "fixed",
  );
  if (pkg) {
    const extras = taskNames.filter((t) => !pkg.covers.includes(t));
    const [eMin, eMax] = sum(extras);
    options.push({
      kind: "package",
      min: pkg.amount + eMin,
      max: pkg.amount + eMax,
      expected: mid(pkg.amount + eMin, pkg.amount + eMax),
      label: "package option",
    });
  }
  return options.sort((a, b) => a.max - b.max);
}

export function matchCandidate(
  c: ClientView,
  f: FreelancerView,
  opts: { today?: string } = {},
): MatchResult {
  const criteria: Criterion[] = [];
  const cur = c.budget?.currency ?? BENCHMARK_RATE.currency;

  // M1 — hard gate
  if (c.gdpr && !f.gdprReady) {
    criteria.push({
      id: "M1",
      name: "Gate",
      weight: "hard",
      score: 0,
      explanation:
        "Eliminated: GDPR is required (R3) but the expert is not GDPR-ready (F6 not satisfied)",
      inferenceRules: ["R3", "F6"],
    });
    return { candidate: f.name, eliminated: true, criteria, total: 0 };
  }
  criteria.push({
    id: "M1",
    name: "Gate",
    weight: "hard",
    score: 1,
    explanation: c.gdpr ? "GDPR required (R3); expert is GDPR-ready (F6)" : "no hard requirement",
    inferenceRules: c.gdpr ? ["R3", "F6"] : [],
  });

  // M2 — skills (resolved via direct facts, F1 SUBSKILL_OF inheritance, and F6 certification)
  const skillByName = new Map(f.skills.map((s) => [s.skill, s]));
  const ancestorsOf = (skill: string): string[] => {
    const seen: string[] = [];
    const walk = (cur: string) => {
      for (const p of f.parents.get(cur) ?? []) {
        if (!seen.includes(p)) {
          seen.push(p);
          walk(p);
        }
      }
    };
    walk(skill);
    return seen;
  };
  const findLeafChain = (target: string): string[] => {
    for (const s of f.skills) {
      if (s.origin !== "asserted") continue;
      if (ancestorsOf(s.skill).includes(target)) {
        return [
          s.skill,
          ...ancestorsOf(s.skill).slice(0, ancestorsOf(s.skill).indexOf(target) + 1),
        ];
      }
    }
    return [target];
  };

  const skillDetails: SkillMatchDetail[] = c.skills.map((reqSkill) => {
    const direct = skillByName.get(reqSkill);
    if (direct) {
      if (direct.origin === "inferred") {
        const isF6 = reqSkill.toLowerCase() === "data protection" && f.gdprReady;
        return {
          required: reqSkill,
          matched: true,
          via: isF6 ? "certificate_f6" : "inferred_f1",
          chain: isF6
            ? ["Data protection certificate", "EU location", reqSkill]
            : findLeafChain(reqSkill),
          proven: direct.proven,
        };
      }
      return {
        required: reqSkill,
        matched: true,
        via: "direct",
        chain: [reqSkill],
        proven: direct.proven,
      };
    }
    return { required: reqSkill, matched: false, via: "missing", chain: [], proven: false };
  });

  const missing = skillDetails.filter((d) => !d.matched).map((d) => d.required);
  const covered = c.skills.length - missing.length;
  const usedRules = new Set<string>(["R2"]);
  for (const d of skillDetails) {
    if (d.via === "inferred_f1") usedRules.add("F1");
    if (d.via === "certificate_f6") usedRules.add("F6");
    if (d.proven) usedRules.add("F2");
  }
  criteria.push({
    id: "M2",
    name: "Skills",
    weight: MATCH_WEIGHTS.skills,
    score: c.skills.length ? round2(covered / c.skills.length) : 1,
    explanation: `${covered} of ${c.skills.length} required skills covered${missing.length ? `; missing: ${missing.join(", ")}` : ""}`,
    inferenceRules: [...usedRules],
    skillDetails,
  });

  // M3 — price: 1 if the worst case fits the budget, else 1 - overshoot / budget
  const best = priceOptions(c, f)[0];
  if (best && c.budget) {
    const over = Math.max(0, best.max - c.budget.amount);
    criteria.push({
      id: "M3",
      name: "Price",
      weight: MATCH_WEIGHTS.price,
      score: over === 0 ? 1 : Math.max(0, round2(1 - over / c.budget.amount)),
      explanation: `${best.label} ${fmtNum(best.min)}-${fmtNum(best.max)} ${cur} (expected ${fmtNum(best.expected)}) vs budget ${fmtNum(c.budget.amount)}`,
    });
  } else {
    criteria.push({
      id: "M3",
      name: "Price",
      weight: MATCH_WEIGHTS.price,
      score: best ? 0.5 : 0,
      explanation: best ? "no budget stated — price cannot be judged" : "no price available",
    });
  }

  // M4 — schedule: 1 if the worst case ends in time, 0.7 if only the expected case does
  const cap = f.availability?.capacity ?? 0;
  const start = f.availability?.fromDate || opts.today || "";
  if (c.effort && cap > 0 && start) {
    const exp = Math.round((c.effort[0] + c.effort[1]) / 2);
    const wExp = Math.ceil(exp / cap);
    const wMax = Math.ceil(c.effort[1] / cap);
    const doneExp = addDaysIso(start, wExp * 7);
    const doneMax = addDaysIso(start, wMax * 7);
    const dl = c.deadline;
    const score = !dl ? 1 : doneMax <= dl ? 1 : doneExp <= dl ? 0.7 : 0;
    criteria.push({
      id: "M4",
      name: "Schedule",
      weight: MATCH_WEIGHTS.schedule,
      score,
      explanation: `expected ${wExp} weeks, done ${fmtDate(doneExp)}; worst case ${wMax} weeks, done ${fmtDate(doneMax)}; deadline ${dl ? fmtDate(dl) : "none"}`,
    });
  } else {
    criteria.push({
      id: "M4",
      name: "Schedule",
      weight: MATCH_WEIGHTS.schedule,
      score: 0,
      explanation: "no capacity or start date",
    });
  }

  // M5 — experience: 0.5 × domain (max 2 projects) + 0.5 × share of required task types done before
  const domainProjects = c.domain ? (f.domainExperience.get(c.domain) ?? 0) : 0;
  const required = c.tasks.map((t) => t.name);
  const done = required.filter((t) => (f.taskExperience.get(t) ?? 0) > 0).length;
  criteria.push({
    id: "M5",
    name: "Experience",
    weight: MATCH_WEIGHTS.experience,
    score: round2(
      0.5 * (Math.min(domainProjects, 2) / 2) +
        0.5 * (required.length ? done / required.length : 0),
    ),
    explanation: `domain projects ${domainProjects}; ${done} of ${required.length} task types done before`,
  });

  // M6 — reputation
  criteria.push({
    id: "M6",
    name: "Reputation",
    weight: MATCH_WEIGHTS.reputation,
    score: f.reputation ? round2(f.reputation.mean / 5) : 0,
    explanation: f.reputation
      ? `mean rating ${f.reputation.mean.toFixed(1)} of 5`
      : "no rated projects",
  });

  // M7 — ranking score
  const total = round2(
    criteria.reduce((a, k) => a + (k.weight === "hard" ? 0 : k.weight * k.score), 0),
  );
  return { candidate: f.name, eliminated: false, criteria, total };
}

export const rank = (results: MatchResult[]): MatchResult[] =>
  [...results].sort((a, b) => Number(a.eliminated) - Number(b.eliminated) || b.total - a.total);

const CRITERION_ID = /\((M[1-6])\)/;
/** results published in kg_match_explanations.csv (candidates whose full graph we do not have) */
export function importMatchRows(rows: MatchRow[]): MatchResult[] {
  const byCand = new Map<string, MatchRow[]>();
  for (const r of rows) byCand.set(r.candidate, [...(byCand.get(r.candidate) ?? []), r]);
  return [...byCand].map(([candidate, rs]) => {
    const criteria: Criterion[] = rs
      .filter((r) => CRITERION_ID.test(r.criterion))
      .map((r) => ({
        id: (CRITERION_ID.exec(r.criterion)?.[1] ?? "M1") as Criterion["id"],
        name: r.criterion.replace(/\s*\(M\d\)/, ""),
        weight: r.weight === "hard" ? ("hard" as const) : Number(r.weight),
        score: Number(r.score),
        explanation: r.explanation,
      }));
    const total = Number(rs.find((r) => r.criterion === "TOTAL")?.score ?? 0);
    return {
      candidate,
      eliminated: criteria.some((k) => k.id === "M1" && k.score === 0),
      criteria,
      total,
      imported: true,
    };
  });
}
