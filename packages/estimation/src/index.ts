import type { MethodNode } from "@freelance/ontology";

// Pure functions only. Every figure is an estimate, not a quotation.

export const pertMean = (h: MethodNode["hours"]) => (h.min + 4 * h.likely + h.max) / 6;
export const pertSd = (h: MethodNode["hours"]) => (h.max - h.min) / 6;

/** Seeded PRNG (mulberry32) so tests are deterministic. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normal(rand: () => number) {
  const u = Math.max(rand(), 1e-12);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

export function percentile(sorted: number[], p: number) {
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[i] as number;
}

export function monteCarloEffort(nodes: MethodNode[], runs = 5000, seed = 42) {
  const rand = rng(seed);
  const totals: number[] = [];
  for (let r = 0; r < runs; r++) {
    let sum = 0;
    for (const n of nodes) {
      const h = n.hours;
      const v = pertMean(h) + pertSd(h) * normal(rand);
      sum += Math.min(h.max, Math.max(h.min, v));
    }
    totals.push(sum);
  }
  totals.sort((a, b) => a - b);
  return { p50: percentile(totals, 0.5), p80: percentile(totals, 0.8) };
}

export type RiskPolicy = { allowancePct: number };
export type EstimateInput = {
  rates: Record<string, number>; // cents per hour by skill group; "default" required
  availability: { hoursPerWeek: number; clientReviewDays?: number };
  externalCosts?: number; // cents
  riskPolicy?: RiskPolicy;
  currency?: string;
  seed?: number;
};

export function estimatePath(path: MethodNode[], input: EstimateInput) {
  const effort = monteCarloEffort(path, 5000, input.seed ?? 42);
  const rateOf = (n: MethodNode) =>
    input.rates[n.requiredSkills[0] ?? "default"] ?? input.rates.default ?? 0;
  const totalLikely = path.reduce((s, n) => s + pertMean(n.hours), 0) || 1;
  const blendedRate = path.reduce((s, n) => s + rateOf(n) * pertMean(n.hours), 0) / totalLikely;
  const risk = 1 + (input.riskPolicy?.allowancePct ?? 0) / 100;
  const ext = input.externalCosts ?? 0;
  const days = (h: number) =>
    Math.ceil(
      (h / Math.max(input.availability.hoursPerWeek, 1)) * 7 +
        (input.availability.clientReviewDays ?? 0) *
          path.filter((n) => n.category === "milestone").length,
    );
  return {
    effortHours: effort,
    calendarDays: { p50: days(effort.p50), p80: days(effort.p80) },
    price: {
      currency: input.currency ?? "EUR",
      p50Cents: Math.round(effort.p50 * blendedRate * risk + ext),
      p80Cents: Math.round(effort.p80 * blendedRate * risk + ext),
    },
    assumptions: [
      "Estimate, not a quotation.",
      `Blended rate derived from skill-group rates; risk allowance ${input.riskPolicy?.allowancePct ?? 0}%.`,
      "Effort from seeded Monte Carlo over three-point node estimates.",
    ],
  };
}

/** Critical path over a task DAG: returns the longest duration. */
export function criticalPathDuration(
  tasks: { id: string; duration: number; dependsOn: string[] }[],
) {
  const memo = new Map<string, number>();
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const finish = (id: string, stack = new Set<string>()): number => {
    if (memo.has(id)) return memo.get(id) as number;
    if (stack.has(id)) throw new Error(`Cycle at ${id}`);
    stack.add(id);
    const t = byId.get(id);
    if (!t) throw new Error(`Unknown task ${id}`);
    const v = t.duration + Math.max(0, ...t.dependsOn.map((d) => finish(d, stack)));
    stack.delete(id);
    memo.set(id, v);
    return v;
  };
  return Math.max(0, ...tasks.map((t) => finish(t.id)));
}
