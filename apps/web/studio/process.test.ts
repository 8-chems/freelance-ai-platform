import assert from "node:assert/strict";
import { test } from "node:test";
import { buildProcess } from "./process";
import type { MethodNode, PlanResult } from "./types";

const n = (id: string, likely: number): MethodNode => ({ id, name: id, category: "x", requiredSkills: [], hours: { min: likely, likely, max: likely } });
const plan = { planNodes: [n("problem_framing", 8), n("go_no_go", 4), n("data_audit", 16), n("modeling", 40), n("deployment", 16), n("handover", 8), n("mystery_step", 4), n("done", 0)] } as unknown as PlanResult;
const ms = (id: string, a: number, b: number) => ({ nodeId: id, name: id, startDay: a, endDay: b });
const milestones = [ms("problem_framing", 1, 3), ms("go_no_go", 4, 5), ms("data_audit", 6, 12), ms("modeling", 13, 30), ms("deployment", 31, 36), ms("handover", 37, 40), ms("mystery_step", 41, 42)];

test("plan steps are placed in the stages; stages get their dates from the milestones", () => {
  const stages = buildProcess(plan, { milestones });
  const by = Object.fromEntries(stages.map((s) => [s.id, s]));
  assert.deepEqual(stages.map((s) => s.id), ["discovery", "scoping", "audit", "prototype", "acceptance", "deployment", "followup"]);
  assert.deepEqual(by.audit!.steps.map((s) => s.id), ["data_audit"]);
  assert.deepEqual([by.discovery!.startDay, by.discovery!.endDay], [1, 3]);
  assert.deepEqual([by.prototype!.startDay, by.prototype!.endDay], [13, 42]); // modeling + the unknown step (assigned to prototype)
  assert.ok(by.prototype!.steps.some((s) => s.id === "mystery_step"), "unknown steps default to the prototype stage");
  assert.ok(!stages.flatMap((s) => s.steps).some((s) => s.id === "done"), "zero-effort markers are not steps");
});

test("a stage with no work of its own (acceptance) is a meeting at the end of the work before it", () => {
  const by = Object.fromEntries(buildProcess(plan, { milestones }).map((s) => [s.id, s]));
  assert.deepEqual(by.acceptance!.steps, []);
  assert.deepEqual([by.acceptance!.startDay, by.acceptance!.endDay], [42, 42]);
  assert.ok(by.acceptance!.gate && by.acceptance!.loopBackTo === "prototype");
  assert.ok(by.deployment!.startDay! >= by.acceptance!.endDay! - 12);
});
