/**
 * Rate and achievement period — the two numbers every skill and task needs next to its level:
 *   rate   = what an hour of this skill costs (from the rate card; fixed prices are converted to an hourly equivalent)
 *   period = how long it takes to achieve at the freelancer's capacity (hours range ÷ hours per week)
 */
import { BENCHMARK_RATE, TASKS, TASK_BY_NAME } from "./ontology";
import type { ClientView, FreelancerView, PriceItem } from "./views";

export type Weeks = [number, number];

export type TaskEconomics = {
  task: string;
  skill: string;
  hours: [number, number];
  /** price item used (null → benchmark rate) */
  item: PriceItem | null;
  ratePerHour: number;
  currency: string;
  cost: [number, number];
  weeks: Weeks | null;
  /** true when the rate card has no price for this task and the benchmark rate was used */
  fallback: boolean;
};

const weeksFor = (hours: [number, number], capacity: number | null | undefined): Weeks | null =>
  capacity && capacity > 0 ? [Math.max(1, Math.ceil(hours[0] / capacity)), Math.max(1, Math.ceil(hours[1] / capacity))] : null;

/** price item that applies to one task (hourly or fixed); the project-type package is handled separately */
export function itemFor(f: FreelancerView, task: string): PriceItem | null {
  return f.rateCard.find((p) => p.appliesTo === task) ?? null;
}

export function taskEconomics(taskNames: string[], f: FreelancerView): TaskEconomics[] {
  const capacity = f.availability?.capacity;
  return TASKS.filter((t) => taskNames.includes(t.name)).map((t) => {
    const item = itemFor(f, t.name);
    const mid = (t.hours[0] + t.hours[1]) / 2;
    const currency = item?.currency ?? BENCHMARK_RATE.currency;
    const cost: [number, number] = !item
      ? [t.hours[0] * BENCHMARK_RATE.amount, t.hours[1] * BENCHMARK_RATE.amount]
      : item.unit === "fixed"
        ? [item.amount, item.amount]
        : [t.hours[0] * item.amount, t.hours[1] * item.amount];
    const ratePerHour = !item ? BENCHMARK_RATE.amount : item.unit === "fixed" ? item.amount / mid : item.amount;
    return { task: t.name, skill: t.skill, hours: t.hours, item, ratePerHour, currency, cost, weeks: weeksFor(t.hours, capacity), fallback: !item };
  });
}

export type SkillEconomics = {
  skill: string;
  /** tasks whose required skill is this skill or one of its broader skills */
  tasks: string[];
  hours: [number, number];
  /** hours-weighted hourly rate (fixed prices converted) */
  ratePerHour: number;
  currency: string;
  fixedOnly: boolean;
  weeks: Weeks | null;
  fallback: boolean;
};

/** the skill and everything it implies (Prophet → Time series forecasting → Machine learning) */
export function lineage(skill: string, parents: Map<string, string[]>): string[] {
  const seen = [skill];
  for (let i = 0; i < seen.length; i++) for (const p of parents.get(seen[i] as string) ?? []) if (!seen.includes(p)) seen.push(p);
  return seen;
}

export function skillEconomics(f: FreelancerView): Map<string, SkillEconomics> {
  const out = new Map<string, SkillEconomics>();
  const capacity = f.availability?.capacity;
  for (const s of f.skills) {
    const implied = lineage(s.skill, f.parents);
    const tasks = TASKS.filter((t) => implied.includes(t.skill));
    if (!tasks.length) continue;
    const econ = taskEconomics(tasks.map((t) => t.name), f);
    const hours: [number, number] = [tasks.reduce((a, t) => a + t.hours[0], 0), tasks.reduce((a, t) => a + t.hours[1], 0)];
    const midHours = tasks.reduce((a, t) => a + (t.hours[0] + t.hours[1]) / 2, 0);
    const midCost = econ.reduce((a, e) => a + (e.cost[0] + e.cost[1]) / 2, 0);
    out.set(s.skill, {
      skill: s.skill,
      tasks: tasks.map((t) => t.name),
      hours,
      ratePerHour: midHours ? midCost / midHours : BENCHMARK_RATE.amount,
      currency: econ[0]?.currency ?? BENCHMARK_RATE.currency,
      fixedOnly: econ.every((e) => e.item?.unit === "fixed"),
      weeks: weeksFor(hours, capacity),
      fallback: econ.some((e) => e.fallback),
    });
  }
  return out;
}

/** "1–2 weeks", "1 week" */
export const weeksLabel = (w: Weeks | null) => (!w ? "" : w[0] === w[1] ? `${w[0]}` : `${w[0]}–${w[1]}`);

/** the client's required tasks with their price and period for this freelancer */
export const clientTaskEconomics = (c: ClientView, f: FreelancerView) => taskEconomics(c.tasks.map((t) => t.name), f);
export { TASK_BY_NAME };
