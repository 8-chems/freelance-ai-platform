/**
 * Turns the client-approved plan into a Jira-ready backlog.
 *
 *   Epic      = a delivery phase (MVP → production → handover), only phases that contain work
 *   Story/Task= one methodology step of the plan ("story" if it delivers a client-visible capability, else "task")
 *   Sub-task  = the concrete activities of that step, with hour estimates and due dates
 *   Due dates = the plan's milestone schedule (P50) from the next business day, never on a weekend
 *   Blocks    = the methodology graph's real transitions between included steps (transitively reduced),
 *               plus phase N+1 "is blocked by" phase N
 *
 * Pure and deterministic: the text comes from an injected translator, so it is unit-testable.
 */
import type { Advice } from "./advisor";
import { layoutMethodology } from "./graphModel";
import type { EstimateResult } from "./mcp";
import { type StageView, THROUGHOUT, buildProcess } from "./process";
import type { MethodNode, MethodologyGraph, PlanResult } from "./types";
import type { BacklogEpic, BacklogStory, BacklogSubtask, DescBlock, JiraBacklogPayload } from "../lib/jobs";

export type Translate = (key: string, params?: Record<string, string | number>) => string;

export type BacklogInput = {
  plan: PlanResult;
  estimate: EstimateResult;
  advice: Advice;
  graph: MethodologyGraph | null;
  engagementId: string;
  version: number;
  locale: "en" | "fr";
  /** Approval moment: day 1 of the schedule is the next business day. */
  startDate: Date;
  t: Translate;
  /** Maps a skill name to its standard vocabulary label (defaults to the name as given). */
  labelOf?: (skill: string) => string;
};

const STORY_IDS = new Set(["modeling", "llm_evaluation", "integration", "deployment"]);
export const SUBTASK_COUNT: Record<string, number> = {
  problem_framing: 4, go_no_go: 3, privacy_review: 4, data_audit: 4, data_collection: 4,
  modeling: 5, llm_evaluation: 4, integration: 4, deployment: 4, handover: 3,
};
const STACK_GROUPS: Record<string, ("data" | "modeling" | "cloud" | "ops" | "governance")[]> = {
  data_audit: ["data"], data_collection: ["data"], privacy_review: ["governance"],
  modeling: ["modeling", "ops"], llm_evaluation: ["modeling", "governance"],
  integration: ["ops"], deployment: ["cloud", "ops"],
};
const DATA_STEPS = new Set(["privacy_review", "data_audit", "data_collection"]);
const VALIDATION_STEPS = new Set(["modeling", "llm_evaluation"]);
const TIER_ORDER = ["mvp", "production", "handover"] as const;

/* ---------------------------------------------------------------- dates */

const DAY = 86_400_000;
const utcDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const isWeekend = (d: Date) => d.getUTCDay() === 0 || d.getUTCDay() === 6;

/** First business day strictly after `d`. */
export function nextBusinessDay(d: Date): Date {
  let x = addDays(utcDay(d), 1);
  while (isWeekend(x)) x = addDays(x, 1);
  return x;
}

/** Calendar date of schedule day N (day 1 = start). A weekend due date moves back to Friday (never later than planned, never before start). */
export function dueDate(start: Date, day: number): string {
  let d = addDays(start, Math.max(1, day) - 1);
  while (isWeekend(d) && d.getTime() > start.getTime()) d = addDays(d, -1);
  return iso(d);
}

/* ---------------------------------------------------------------- helpers */

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "step";

/** Splits `total` hours across `n` sub-tasks in 0.5 h steps; the remainder lands on the last one. */
export function splitHours(total: number, n: number): number[] {
  const step = 0.5;
  const base = Math.max(step, Math.round(total / n / step) * step);
  const parts = Array.from({ length: n }, () => base);
  parts[n - 1] = Math.max(step, Math.round((total - base * (n - 1)) / step) * step);
  return parts;
}

/** Removes edges implied by a longer path (A→B→C makes A→C redundant) so Jira isn't flooded with links. */
export function transitiveReduction(edges: [string, string][]): [string, string][] {
  const out = new Map<string, string[]>();
  for (const [a, b] of edges) out.set(a, [...(out.get(a) ?? []), b]);
  const reaches = (from: string, to: string, skip: [string, string]): boolean => {
    const seen = new Set<string>();
    const stack = [from];
    while (stack.length) {
      const u = stack.pop() as string;
      for (const v of out.get(u) ?? []) {
        if (u === skip[0] && v === skip[1]) continue;
        if (v === to) return true;
        if (!seen.has(v)) {
          seen.add(v);
          stack.push(v);
        }
      }
    }
    return false;
  };
  return edges.filter(([a, b]) => !reaches(a, b, [a, b]));
}

/* ---------------------------------------------------------------- builder */

export function buildBacklog(input: BacklogInput): JiraBacklogPayload {
  const { plan, estimate, advice, graph, t } = input;
  const labelOf = input.labelOf ?? ((x: string) => x);
  const start = nextBusinessDay(input.startDate);
  const nodes = plan.planNodes.filter((n) => n.hours.likely > 0);

  // unique, Jira-label-safe refs
  const refOf = new Map<string, string>();
  const used = new Set<string>();
  for (const n of nodes) {
    let ref = `s-${slug(n.id)}`;
    for (let i = 2; used.has(ref); i++) ref = `s-${slug(n.id)}-${i}`;
    used.add(ref);
    refOf.set(n.id, ref);
  }

  /* ---- phase of each step ---- */
  const tierOf = new Map<string, (typeof TIER_ORDER)[number]>();
  for (const tier of advice.tiers) {
    for (const id of tier.nodeIds) if (!tierOf.has(id)) tierOf.set(id, tier.id);
  }
  const milestone = new Map(advice.milestones.map((m) => [m.nodeId, m]));

  /* ---- dependencies from the methodology graph ---- */
  const active = new Set(plan.planNodes.map((n) => n.id));
  let rawEdges: [string, string][] = [];
  if (graph) {
    const layout = layoutMethodology(graph, active, plan.inferredContext ?? {});
    rawEdges = layout.edges.filter((e) => !e.back && (e.state === "taken" || e.state === "unknown")).map((e) => [e.from, e.to]);
  } else {
    rawEdges = nodes.slice(1).map((n, i) => [(nodes[i] as MethodNode).id, n.id]);
  }
  // zero-effort markers ("done") are not issues: route dependencies through them
  const included = new Set(nodes.map((n) => n.id));
  const outEdges = new Map<string, string[]>();
  for (const [a, b] of rawEdges) outEdges.set(a, [...(outEdges.get(a) ?? []), b]);
  const resolve = (from: string, id: string, seen = new Set<string>()): string[] =>
    included.has(id) ? [id] : seen.has(id) ? [] : ((seen.add(id), (outEdges.get(id) ?? []).flatMap((n) => resolve(from, n, seen))));
  const stepEdges = new Set<string>();
  for (const [a, b] of rawEdges) {
    if (!included.has(a)) continue;
    for (const target of resolve(a, b)) if (target !== a) stepEdges.add(`${a}\u0000${target}`);
  }
  const reduced = transitiveReduction([...stepEdges].map((e) => e.split("\u0000") as [string, string]));
  const prerequisites = new Map<string, string[]>(); // step → steps it waits for
  for (const [a, b] of reduced) prerequisites.set(b, [...(prerequisites.get(b) ?? []), a]);
  const nameOf = (id: string) => nodes.find((n) => n.id === id)?.name ?? id;

  /* ---- stories ---- */
  const stackByGroup = new Map(advice.stack.map((g) => [g.id, g.tools.map((x) => x.name)]));
  const buildStory = (n: MethodNode): BacklogStory => {
    const m = milestone.get(n.id);
    const startDay = m?.startDay ?? 1;
    const endDay = m?.endDay ?? Math.max(1, estimate.calendarDays.p50);
    const knownGoal = n.id in SUBTASK_COUNT;

    const description: DescBlock[] = [
      { kind: "h", text: t("jira.goal") },
      { kind: "p", text: knownGoal ? t(`jira.goalFor.${n.id}`) : t("jira.goalGeneric", { name: n.name }) },
      { kind: "h", text: t("jira.effort") },
      { kind: "p", text: t("jira.effortLine", { min: Math.round(n.hours.min), likely: Math.round(n.hours.likely), max: Math.round(n.hours.max) }) },
      { kind: "h", text: t("jira.skills") },
      n.requiredSkills.length
        ? { kind: "ul", items: n.requiredSkills.map((s) => {
            const st = plan.capabilityReport?.[n.id]?.find((c) => c.skill === s)?.status;
            return st ? `${labelOf(s)} — ${t(`jira.cap.${st}`)}` : labelOf(s);
          }) }
        : { kind: "p", text: t("jira.noSkills") },
    ];
    const tools = [...new Set((STACK_GROUPS[n.id] ?? []).flatMap((g) => stackByGroup.get(g) ?? []))].slice(0, 8);
    if (tools.length) description.push({ kind: "h", text: t("jira.tools") }, { kind: "ul", items: tools });
    if (DATA_STEPS.has(n.id) && advice.data.length) {
      const relevant = advice.data.filter((d) => (n.id === "privacy_review" ? d.id === "privacy" : n.id === "data_collection" ? d.id === "collect" || d.id === "sources" : d.id !== "privacy" && d.id !== "collect"));
      if (relevant.length) description.push({ kind: "h", text: t("jira.dataNotes") }, { kind: "ul", items: relevant.map((d) => t(`advisor.dataItem.${d.id}`, d.params ?? {})) });
    }
    const criteria = [t("jira.ac.reviewed"), t("jira.ac.hours")];
    if (VALIDATION_STEPS.has(n.id)) criteria.unshift(...advice.validation.map((v) => t(`advisor.val.${v}`)));
    description.push({ kind: "h", text: t("jira.acceptance") }, { kind: "ul", items: criteria });

    const waits = prerequisites.get(n.id) ?? [];
    if (waits.length) description.push({ kind: "p", text: t("jira.blockedBy", { list: waits.map(nameOf).join(", ") }) });
    description.push({ kind: "p", text: t("jira.generatedBy", { version: input.version }) });

    // sub-tasks spread evenly over the step's window
    const count = SUBTASK_COUNT[n.id] ?? 3;
    const hours = splitHours(n.hours.likely, count);
    const span = Math.max(1, endDay - startDay + 1);
    const subtasks: BacklogSubtask[] = Array.from({ length: count }, (_, i) => ({
      ref: `t-${slug(n.id)}-${i + 1}`.slice(0, 60),
      summary: (knownGoal ? t(`jira.sub.${n.id}.${i + 1}`) : t(`jira.sub.generic.${i + 1}`, { name: n.name })).slice(0, 255),
      description: [{ kind: "p", text: t("jira.subDesc", { story: n.name }) }],
      dueDate: dueDate(start, startDay + Math.ceil((span * (i + 1)) / count) - 1),
      estimateHours: hours[i] as number,
    }));

    return {
      ref: refOf.get(n.id) as string,
      kind: STORY_IDS.has(n.id) ? "story" : "task",
      summary: n.name.slice(0, 255),
      description,
      dueDate: dueDate(start, endDay),
      labels: [`step-${n.id}`.replace(/[^A-Za-z0-9_.-]/g, "-").slice(0, 50)],
      subtasks,
      dependsOn: (prerequisites.get(n.id) ?? []).map((id) => refOf.get(id) as string),
    };
  };

  /* ---- epics = phases that contain work ---- */
  const epics: BacklogEpic[] = [];
  let phaseNo = 0;
  for (const tier of TIER_ORDER) {
    const own = nodes.filter((n) => (tierOf.get(n.id) ?? "mvp") === tier);
    if (own.length === 0) continue;
    phaseNo++;
    const stories = own.map(buildStory);
    const last = stories.map((s) => s.dueDate ?? "").sort().pop();
    const description: DescBlock[] = [
      { kind: "h", text: t("jira.goal") },
      { kind: "p", text: t(`jira.epicGoal.${tier}`) },
      { kind: "h", text: t("jira.includedSteps") },
      { kind: "ul", items: own.map((n) => `${n.name} — ${t("jira.effortLine", { min: Math.round(n.hours.min), likely: Math.round(n.hours.likely), max: Math.round(n.hours.max) })}`) },
    ];
    if (epics.length === 0) description.unshift(...overview(input, start));
    epics.push({
      ref: `e-${tier}`,
      summary: t("jira.epicTitle", { n: phaseNo, name: t(`advisor.tier.${tier}`) }).slice(0, 255),
      description,
      ...(last ? { dueDate: last } : {}),
      stories,
      dependsOn: epics.length ? [(epics[epics.length - 1] as BacklogEpic).ref] : [],
    });
  }

  const governance = governanceEpic(input, start, refOf, buildProcess(plan, advice));
  if (governance) epics.push(governance);

  return { engagementId: input.engagementId, version: input.version, locale: input.locale, epics };
}

/**
 * Governance epic: one touchpoint task per stage of the delivery process (kickoff workshop, go/no-go, data findings review,
 * demos, acceptance review, go-live + training, closing meeting) and the practices that run throughout the project.
 * A touchpoint is blocked by the steps of its stage (or by the last stage that has steps) and by the previous touchpoint.
 */
function governanceEpic(input: BacklogInput, start: Date, refOf: Map<string, string>, stages: StageView[]): BacklogEpic | null {
  const { t } = input;
  if (stages.length === 0) return null;

  const stepRefs = (st: StageView) => st.steps.map((x) => refOf.get(x.id)).filter((r): r is string => Boolean(r));
  const touch: BacklogStory[] = [];
  let lastWithSteps: string[] = [];
  stages.forEach((st, i) => {
    const own = stepRefs(st);
    if (own.length) lastWithSteps = own;
    const name = t(`process.stage.${st.id}.touchpoint`);
    const title = t(`process.stage.${st.id}.title`);
    const end = st.endDay ?? 1;
    const description: DescBlock[] = [
      { kind: "h", text: t("jira.touchpoint") },
      { kind: "p", text: t("jira.touchpointStep", { n: i + 1, title }) },
      { kind: "h", text: t("jira.clientDoes") },
      { kind: "p", text: t(`process.stage.${st.id}.client`) },
      { kind: "h", text: t("jira.scientistDoes") },
      { kind: "p", text: t(`process.stage.${st.id}.scientist`) },
      { kind: "h", text: t("jira.expectedOutput") },
      { kind: "p", text: t(`process.stage.${st.id}.output`) },
    ];
    if (st.steps.length) description.push({ kind: "h", text: t("jira.stageSteps") }, { kind: "ul", items: st.steps.map((x) => x.name) });
    if (st.gate) {
      description.push({ kind: "h", text: t("jira.gateRule") }, { kind: "p", text: st.loopBackTo ? t("jira.gateLoop", { stage: t(`process.stage.${st.loopBackTo}.title`) }) : t("jira.gateGo") });
    }
    description.push({ kind: "p", text: t("jira.generatedBy", { version: input.version }) });

    const blockers = [...(own.length ? own : lastWithSteps), ...(touch.length ? [(touch[touch.length - 1] as BacklogStory).ref] : [])];
    touch.push({
      ref: `s-touch-${st.id}`,
      kind: "task",
      summary: name.slice(0, 255),
      description,
      dueDate: dueDate(start, end),
      labels: ["touchpoint", `stage-${st.id}`, ...(st.gate ? ["decision-gate"] : [])],
      subtasks: [
        { ref: `t-touch-${st.id}-1`, summary: t("jira.prepareTouchpoint", { name }).slice(0, 255), description: [{ kind: "p", text: t("jira.subDesc", { story: name }) }], dueDate: dueDate(start, Math.max(1, end - 1)), estimateHours: 1 },
        { ref: `t-touch-${st.id}-2`, summary: t("jira.holdTouchpoint", { name }).slice(0, 255), description: [{ kind: "p", text: t("jira.subDesc", { story: name }) }], dueDate: dueDate(start, end), estimateHours: 1.5 },
      ],
      dependsOn: [...new Set(blockers)],
    });
  });

  const practices: BacklogStory[] = THROUGHOUT.map((id) => ({
    ref: `s-gov-${id.toLowerCase()}`,
    kind: "task" as const,
    summary: t("jira.throughoutTask", { title: t(`process.throughout.${id}.title`) }).slice(0, 255),
    description: [{ kind: "p", text: t(`process.throughout.${id}.text`) }, { kind: "p", text: t("jira.generatedBy", { version: input.version }) }],
    dueDate: dueDate(start, id === "statusNote" ? 5 : 1),
    labels: ["governance"],
    subtasks: [],
    dependsOn: [],
  }));

  const stories = [...practices, ...touch];
  const last = touch.map((x) => x.dueDate ?? "").sort().pop();
  return {
    ref: "e-governance",
    summary: t("jira.govEpicTitle"),
    description: [{ kind: "h", text: t("jira.goal") }, { kind: "p", text: t("jira.govEpicGoal") }, { kind: "ul", items: THROUGHOUT.map((id) => t(`process.throughout.${id}.title`)) }],
    ...(last ? { dueDate: last } : {}),
    stories,
    dependsOn: [],
  };
}

function overview(input: BacklogInput, start: Date): DescBlock[] {
  const { plan, estimate, advice, t } = input;
  const p = plan.profile;
  const blocks: DescBlock[] = [{ kind: "h", text: t("jira.overview") }];
  const facts: string[] = [];
  if (p?.objectives?.length) facts.push(`${t("jira.objectives")}: ${p.objectives.join("; ")}`);
  if (p?.kpis?.length) facts.push(`${t("jira.kpis")}: ${p.kpis.join("; ")}`);
  if (p?.budget) facts.push(t("jira.clientBudget", { budget: p.budget }));
  if (advice.deadline.targetDays) facts.push(t("jira.clientDeadline", { date: iso(addDays(utcDay(input.startDate), advice.deadline.targetDays)) }));
  if (facts.length) blocks.push({ kind: "ul", items: facts });
  blocks.push({
    kind: "p",
    text: `${t("jira.estimateLine", {
      p50: Math.round(estimate.effortHours.p50), p80: Math.round(estimate.effortHours.p80),
      d50: estimate.calendarDays.p50, d80: estimate.calendarDays.p80,
    })} ${t("jira.datesNote", { start: iso(start), p80date: dueDate(start, estimate.calendarDays.p80) })}`,
  });
  const stack = advice.stack.map((g) => `${t(`advisor.group.${g.id}`)}: ${g.tools.slice(0, 6).map((x) => x.name).join(", ")}`);
  if (stack.length) blocks.push({ kind: "h", text: t("jira.stackTitle") }, { kind: "ul", items: stack });
  if (advice.gaps.length) {
    blocks.push({ kind: "h", text: t("jira.gapsTitle") }, { kind: "ul", items: advice.gaps.map((g) => t("advisor.gapLine", { skill: g.skill, action: t(`advisor.gapAction.${g.status}`), node: g.node })) });
  }
  if (advice.missing.length) {
    blocks.push({ kind: "h", text: t("jira.openPoints") }, { kind: "ul", items: advice.missing.map((f) => t(`advisor.field.${f}`)) });
  }
  return blocks;
}
