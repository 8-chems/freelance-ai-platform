import assert from "node:assert/strict";
import { test } from "node:test";
import en from "../messages/en.json";
import fr from "../messages/fr.json";
import { parseJiraPayload } from "../lib/jobs";
import { buildAdvice } from "./advisor";
import { SUBTASK_COUNT, buildBacklog, dueDate, nextBusinessDay, splitHours, transitiveReduction, type Translate } from "./backlog";
import type { EstimateResult } from "./mcp";
import type { MethodNode, MethodologyGraph, PlanResult } from "./types";

const translator = (messages: unknown): Translate => (key, params = {}) => {
  let cur: any = messages;
  for (const part of key.split(".")) cur = cur?.[part];
  assert.equal(typeof cur, "string", `missing message: ${key}`);
  return (cur as string).replace(/\{(\w+)\}/g, (_, k) => String(params[k] ?? `{${k}}`));
};

const n = (id: string, name: string, min: number, likely: number, max: number, skills: string[] = []): MethodNode => ({ id, name, category: "x", requiredSkills: skills, hours: { min, likely, max } });
const nodes = [
  n("problem_framing", "Problem framing", 4, 8, 12), n("go_no_go", "Go / No-go", 2, 4, 6), n("privacy_review", "Privacy review", 4, 8, 14, ["GDPR"]),
  n("data_audit", "Data audit", 8, 16, 28, ["SQL"]), n("modeling", "Modeling", 24, 40, 70, ["XGBoost", "MLOps"]),
  n("integration", "Integration", 12, 24, 40), n("deployment", "Deployment", 8, 16, 30, ["AWS"]), n("handover", "Handover", 4, 8, 12), n("done", "Done", 0, 0, 0),
];
const T = (id: string, from: string, to: string, when: unknown = null) => ({ id, from, to, when, kind: "x" });
const graph: MethodologyGraph = { nodes, transitions: [
  T("a", "problem_framing", "go_no_go"), T("b", "go_no_go", "privacy_review", { "==": [{ var: "contains_personal_data" }, true] }),
  T("c", "privacy_review", "data_audit"), T("d", "go_no_go", "data_audit"), // d is implied by b→c (transitive)
  T("e", "data_audit", "modeling"), T("f", "modeling", "integration"), T("g", "integration", "deployment"),
  T("h", "deployment", "handover"), T("i", "handover", "done"), T("j", "deployment", "modeling", { "==": [{ var: "drift" }, true] }),
] };
const plan: PlanResult = {
  entryNode: "problem_framing", planNodes: nodes, capabilityReport: { modeling: [{ skill: "XGBoost", status: "independent" }, { skill: "MLOps", status: "upskill" }] },
  inferredContext: { contains_personal_data: true }, reachedTerminal: true, blockedAtNodeId: null, nextQuestion: null,
  profile: { objectives: ["Reduce churn"], kpis: ["churn %"], deadline: "10 weeks", budget: "€20k", dataType: "CRM", dataQualityOrAmount: "clean", preferredModelsOrTools: [], validationRequirements: [] },
} as unknown as PlanResult;
const estimate: EstimateResult = { effortHours: { p50: 124, p80: 150 }, calendarDays: { p50: 40, p80: 52 }, price: { currency: "EUR", p50Cents: 1_240_000, p80Cents: 1_500_000 }, assumptions: [] };
const now = new Date("2026-12-18T10:00:00Z"); // a Friday
const advice = buildAdvice({ plan, estimate, facts: [], cahier: "Predict churn with XGBoost on AWS", now });
const input = { plan, estimate, advice, graph, engagementId: "11111111-2222-3333-4444-555555555555", version: 2, locale: "en" as const, startDate: now, t: translator(en) };

test("date helpers: next business day, weekend due dates, hour splitting, transitive reduction", () => {
  assert.equal(nextBusinessDay(new Date("2026-12-18T10:00:00Z")).toISOString().slice(0, 10), "2026-12-21"); // Fri → Mon
  assert.equal(nextBusinessDay(new Date("2026-12-14T10:00:00Z")).toISOString().slice(0, 10), "2026-12-15"); // Mon → Tue
  const start = new Date("2026-12-21T00:00:00Z"); // Monday
  assert.equal(dueDate(start, 1), "2026-12-21");
  assert.equal(dueDate(start, 6), "2026-12-25"); // Saturday 26th → Friday 25th
  assert.equal(dueDate(start, 7), "2026-12-25"); // Sunday 27th → Friday 25th
  assert.equal(dueDate(start, 8), "2026-12-28");
  assert.deepEqual(splitHours(8, 4), [2, 2, 2, 2]);
  assert.equal(splitHours(16, 5).reduce((a, b) => a + b, 0), 16);
  assert.ok(splitHours(1, 4).every((h) => h >= 0.5));
  assert.deepEqual(transitiveReduction([["a", "b"], ["b", "c"], ["a", "c"], ["c", "d"], ["a", "d"]]).sort(), [["a", "b"], ["b", "c"], ["c", "d"]].sort());
});

test("builds phases, steps, sub-tasks and passes the worker's validation", () => {
  const b = buildBacklog(input);
  assert.ok(parseJiraPayload(b), "payload must be valid for the worker");
  assert.equal(b.version, 2);
  const epics = Object.fromEntries(b.epics.map((e) => [e.ref, e]));
  assert.ok(epics["e-mvp"] && epics["e-production"] && epics["e-handover"] && epics["e-governance"]);
  assert.deepEqual(b.epics.map((e) => e.ref), ["e-mvp", "e-production", "e-handover", "e-governance"]);
  assert.deepEqual(epics["e-governance"].dependsOn, []);
  assert.equal(epics["e-mvp"].summary, "Phase 1 — Proof of concept / MVP");
  assert.deepEqual(epics["e-production"].dependsOn, ["e-mvp"]);
  assert.deepEqual(epics["e-handover"].dependsOn, ["e-production"]);

  const stories = b.epics.flatMap((e) => e.stories);
  assert.ok(!stories.some((s) => s.summary === "Done"), "zero-effort 'done' marker is not an issue");
  const kind = Object.fromEntries(stories.map((s) => [s.ref, s.kind]));
  assert.equal(kind["s-modeling"], "story");
  assert.equal(kind["s-deployment"], "story");
  assert.equal(kind["s-data-audit"], "task");
  assert.equal(kind["s-problem-framing"], "task");
  const modeling = stories.find((s) => s.ref === "s-modeling")!;
  assert.equal(modeling.subtasks.length, 5);
  assert.ok(Math.abs(modeling.subtasks.reduce((a, t) => a + (t.estimateHours ?? 0), 0) - 40) < 0.01);
  const text = JSON.stringify(modeling.description);
  assert.ok(text.includes("MLOps — needs upskilling") && text.includes("XGBoost — covered by the freelancer"));
  assert.ok(text.includes("Acceptance criteria") && text.includes("Cannot start before: Integration") === false);
  assert.ok(JSON.stringify(epics["e-mvp"].description).includes("Reduce churn")); // overview on the first epic
});

test("dependencies come from the methodology graph, reduced, and never include the back-edge", () => {
  const b = buildBacklog(input);
  const deps = Object.fromEntries(b.epics.flatMap((e) => e.stories).map((s) => [s.ref, s.dependsOn]));
  assert.deepEqual(deps["s-go-no-go"], ["s-problem-framing"]);
  assert.deepEqual(deps["s-privacy-review"], ["s-go-no-go"]);
  assert.deepEqual(deps["s-data-audit"], ["s-privacy-review"]); // go_no_go → data_audit is implied by the longer path
  assert.deepEqual(deps["s-modeling"], ["s-data-audit"]); // deployment → modeling (drift loop) ignored
  assert.deepEqual(deps["s-handover"], ["s-deployment"]); // "done" marker is routed through, not linked
  assert.deepEqual(deps["s-problem-framing"], []);
});

test("without a methodology graph, steps are chained in plan order", () => {
  const b = buildBacklog({ ...input, graph: null });
  const deps = Object.fromEntries(b.epics.flatMap((e) => e.stories).map((s) => [s.ref, s.dependsOn]));
  assert.deepEqual(deps["s-go-no-go"], ["s-problem-framing"]);
  assert.deepEqual(deps["s-handover"], ["s-deployment"]);
  assert.ok(parseJiraPayload(b));
});

test("deadlines: business days only, ordered, inside each step's window, within the plan", () => {
  const b = buildBacklog(input);
  const all = b.epics.flatMap((e) => [e.dueDate, ...e.stories.flatMap((s) => [s.dueDate, ...s.subtasks.map((t) => t.dueDate)])]);
  assert.ok(all.every((d) => d && ![0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay())), "no weekend due dates");
  assert.ok(all.every((d) => d! >= "2026-12-21"), "nothing before the first business day");
  const last = [...all].sort().pop()!;
  assert.ok(last <= "2027-02-05", `P50 is 40 days from 21 Dec → ${last}`); // 21 Dec + 39 d = 29 Jan, +weekend slack
  for (const e of b.epics) for (const s of e.stories) {
    assert.ok(s.subtasks.every((t) => t.dueDate! <= s.dueDate!), `${s.ref}: sub-tasks end by the story's due date`);
    if (s.subtasks.length === 0) continue; // governance practices have no sub-tasks
    assert.equal(s.subtasks.at(-1)!.dueDate, s.dueDate);
    const dues = s.subtasks.map((t) => t.dueDate!);
    assert.deepEqual([...dues].sort(), dues);
  }
  assert.equal(b.epics[0]!.dueDate, b.epics[0]!.stories.map((s) => s.dueDate!).sort().pop());
});

test("French backlog uses French text and is still valid", () => {
  const b = buildBacklog({ ...input, locale: "fr", t: translator(fr) });
  assert.ok(parseJiraPayload(b));
  assert.equal(b.locale, "fr");
  assert.equal(b.epics[0]!.summary, "Phase 1 — Preuve de concept / MVP");
  assert.ok(b.epics[0]!.stories[0]!.subtasks[0]!.summary.length > 0);
});

test("unknown steps get generic sub-tasks", () => {
  const custom = { ...plan, planNodes: [...nodes.slice(0, 2), n("custom_step", "Custom step", 2, 6, 9), n("done", "Done", 0, 0, 0)] } as PlanResult;
  const adv = buildAdvice({ plan: custom, estimate, facts: [], cahier: "x", now });
  const b = buildBacklog({ ...input, plan: custom, advice: adv, graph: null });
  const s = b.epics.flatMap((e) => e.stories).find((x) => x.ref === "s-custom-step")!;
  assert.deepEqual(s.subtasks.map((t) => t.summary), ["Plan “Custom step”", "Carry out “Custom step”", "Review “Custom step” with the client"]);
  assert.ok(parseJiraPayload(b));
});

test("every known step has a goal and all its sub-task texts in both languages", () => {
  for (const [lang, messages] of [["en", en], ["fr", fr]] as const) {
    const t = translator(messages);
    for (const [id, count] of Object.entries(SUBTASK_COUNT)) {
      assert.ok(t(`jira.goalFor.${id}`).length > 10, `${lang} goal ${id}`);
      for (let i = 1; i <= count; i++) assert.ok(t(`jira.sub.${id}.${i}`).length > 3, `${lang} sub ${id}.${i}`);
      assert.throws(() => t(`jira.sub.${id}.${count + 1}`), /missing message/, `${id} has exactly ${count} sub-tasks`);
    }
  }
});

test("governance epic: a touchpoint per stage, blocked by the stage's steps and the previous touchpoint; practices run throughout", () => {
  const b = buildBacklog(input);
  const gov = b.epics.find((e) => e.ref === "e-governance")!;
  const touch = gov.stories.filter((s) => s.ref.startsWith("s-touch-"));
  assert.deepEqual(touch.map((s) => s.ref), ["discovery", "scoping", "audit", "prototype", "acceptance", "deployment", "followup"].map((x) => `s-touch-${x}`));
  assert.deepEqual(touch.map((s) => s.summary), ["Kickoff workshop", "Go / no-go meeting", "Data findings review", "Demo every 1–2 weeks, weekly status", "Acceptance review", "Go-live plan + training sessions", "Closing meeting + retrospective"]);
  const by = Object.fromEntries(touch.map((s) => [s.ref, s]));
  assert.deepEqual(by["s-touch-discovery"]!.dependsOn, ["s-problem-framing"]);
  assert.deepEqual(by["s-touch-scoping"]!.dependsOn.sort(), ["s-go-no-go", "s-touch-discovery"].sort());
  assert.deepEqual(by["s-touch-audit"]!.dependsOn.sort(), ["s-data-audit", "s-privacy-review", "s-touch-scoping"].sort());
  // the acceptance review has no work of its own: it follows the prototype steps (modeling) and the previous demo touchpoint
  assert.deepEqual(by["s-touch-acceptance"]!.dependsOn.sort(), ["s-modeling", "s-touch-prototype"].sort());
  assert.deepEqual(by["s-touch-followup"]!.dependsOn.sort(), ["s-handover", "s-touch-deployment"].sort());
  // gates are labelled and explain the loop back
  assert.ok(by["s-touch-acceptance"]!.labels.includes("decision-gate"));
  assert.ok(!by["s-touch-discovery"]!.labels.includes("decision-gate"));
  assert.ok(JSON.stringify(by["s-touch-acceptance"]!.description).includes("work goes back to “Prototype and iterate”"));
  assert.ok(JSON.stringify(by["s-touch-audit"]!.description).includes("Grants data access and domain experts"));
  // the acceptance review is dated no earlier than the modeling step it follows
  const modeling = b.epics.flatMap((e) => e.stories).find((s) => s.ref === "s-modeling")!;
  assert.ok(by["s-touch-acceptance"]!.dueDate! >= modeling.dueDate!);
  assert.ok(by["s-touch-discovery"]!.dueDate! <= by["s-touch-scoping"]!.dueDate!);
  // practices
  const practices = gov.stories.filter((s) => s.ref.startsWith("s-gov-"));
  assert.equal(practices.length, 5);
  assert.ok(practices.every((p) => p.dependsOn.length === 0 && p.labels.includes("governance")));
  assert.ok(practices.some((p) => p.summary === "Throughout: Weekly status note"));
  assert.ok(parseJiraPayload(b), "valid for the worker (no cycles, refs unique, limits respected)");
});

test("French governance epic uses the French process texts", () => {
  const b = buildBacklog({ ...input, locale: "fr", t: translator(fr) });
  const gov = b.epics.find((e) => e.ref === "e-governance")!;
  assert.equal(gov.summary, "Gouvernance & points de contact");
  assert.equal(gov.stories.find((s) => s.ref === "s-touch-discovery")!.summary, "Atelier de lancement");
  assert.ok(parseJiraPayload(b));
});
