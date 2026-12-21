/**
 * The delivery process of a data science project (client · shared touchpoint · data scientist), stage by stage.
 * It is the frame around the methodology steps of the plan: each stage groups some of them, ends in a touchpoint,
 * and three of the touchpoints are decision gates (amber in the reference diagram).
 */
import type { Advice } from "./advisor";
import type { PlanResult } from "./types";

export type StageId = "discovery" | "scoping" | "audit" | "prototype" | "acceptance" | "deployment" | "followup";

export type StageDef = {
  id: StageId;
  /** the touchpoint is a decision gate */
  gate: boolean;
  /** when the gate says "no", work returns to this stage */
  loopBackTo?: StageId;
  /** methodology steps of the plan that belong to this stage */
  nodeIds: string[];
};

export const STAGES: StageDef[] = [
  { id: "discovery", gate: false, nodeIds: ["problem_framing"] },
  { id: "scoping", gate: true, nodeIds: ["go_no_go"] },
  { id: "audit", gate: true, nodeIds: ["privacy_review", "data_audit", "data_collection"] },
  { id: "prototype", gate: false, nodeIds: ["modeling", "llm_evaluation"] },
  { id: "acceptance", gate: true, loopBackTo: "prototype", nodeIds: [] },
  { id: "deployment", gate: false, nodeIds: ["integration", "deployment"] },
  { id: "followup", gate: false, nodeIds: ["handover"] },
];

/** what runs through all stages */
export const THROUGHOUT = ["statusNote", "riskLog", "changeRequest", "glossary", "contacts"] as const;
export type ThroughoutId = (typeof THROUGHOUT)[number];

export type StageView = StageDef & {
  index: number;
  steps: { id: string; name: string }[];
  /** schedule days of the plan (null when no step is scheduled yet) */
  startDay: number | null;
  endDay: number | null;
};

/** Places the plan's steps in the stages and gives each stage its dates from the plan's milestones. */
export function buildProcess(plan: PlanResult, advice: Pick<Advice, "milestones">): StageView[] {
  const stageOf = new Map<string, StageId>();
  for (const s of STAGES) for (const id of s.nodeIds) stageOf.set(id, s.id);
  const days = new Map(advice.milestones.map((m) => [m.nodeId, m]));

  let lastEnd = 1;
  return STAGES.map((def, index) => {
    const steps = plan.planNodes
      .filter((n) => n.hours.likely > 0 && (stageOf.get(n.id) ?? "prototype") === def.id)
      .map((n) => ({ id: n.id, name: n.name }));
    const sched = steps.map((s) => days.get(s.id)).filter((m): m is NonNullable<typeof m> => Boolean(m));
    const startDay = sched.length ? Math.min(...sched.map((m) => m.startDay)) : null;
    const endDay = sched.length ? Math.max(...sched.map((m) => m.endDay)) : null;
    // a stage without work of its own (acceptance) is a meeting at the end of the previous stage
    if (endDay !== null) lastEnd = Math.max(lastEnd, endDay);
    return { ...def, index, steps, startDay: startDay ?? lastEnd, endDay: endDay ?? lastEnd };
  });
}
