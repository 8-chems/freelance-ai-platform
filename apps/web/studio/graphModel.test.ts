import assert from "node:assert/strict";
import { test } from "node:test";
import {
  conditionVars,
  describeCondition,
  domainOf,
  evalCondition,
  layoutFreelance,
  layoutMethodology,
  reviewInference,
  worstCapability,
} from "./graphModel";
import type { GraphFact, MethodNode, MethodologyGraph, PlanResult } from "./types";
import { BASE_VOCABULARY } from "./vocabulary/vocabulary";

const n = (id: string): MethodNode => ({
  id,
  name: id,
  category: "x",
  requiredSkills: [],
  hours: { min: 1, likely: 2, max: 3 },
});
const graph: MethodologyGraph = {
  nodes: ["framing", "go", "privacy", "audit", "collect", "model", "deploy", "done"].map(n),
  transitions: [
    { id: "t1", from: "framing", to: "go", when: null, kind: "default" },
    {
      id: "t2",
      from: "go",
      to: "privacy",
      when: { "==": [{ var: "contains_personal_data" }, true] },
      kind: "c",
    },
    { id: "t3", from: "go", to: "audit", when: { "==": [{ var: "has_data" }, true] }, kind: "c" },
    {
      id: "t4",
      from: "go",
      to: "collect",
      when: { "==": [{ var: "has_data" }, false] },
      kind: "c",
    },
    { id: "t5", from: "privacy", to: "audit", when: null, kind: "d" },
    { id: "t6", from: "audit", to: "model", when: null, kind: "d" },
    { id: "t7", from: "collect", to: "model", when: null, kind: "d" },
    { id: "t8", from: "model", to: "deploy", when: null, kind: "d" },
    { id: "t9", from: "deploy", to: "done", when: null, kind: "d" },
    {
      id: "t10",
      from: "audit",
      to: "collect",
      when: { "==": [{ var: "has_data" }, "never"] },
      kind: "loop",
    },
    {
      id: "t11",
      from: "deploy",
      to: "framing",
      when: { "==": [{ var: "iterate" }, true] },
      kind: "back",
    },
  ],
};
const ctx = { has_data: true, contains_personal_data: true };
const plan = (over: Partial<PlanResult> = {}): PlanResult => ({
  entryNode: "framing",
  planNodes: ["framing", "go", "privacy", "audit", "model", "deploy", "done"].map(n),
  capabilityReport: {},
  inferredContext: ctx,
  reachedTerminal: true,
  blockedAtNodeId: null,
  nextQuestion: null,
  ...over,
});

test("conditions: evaluation, tri-state and description", () => {
  assert.equal(evalCondition(null, {}), "none");
  assert.equal(evalCondition({ "==": [{ var: "a" }, true] }, { a: true }), "true");
  assert.equal(evalCondition({ "==": [{ var: "a" }, true] }, { a: false }), "false");
  assert.equal(evalCondition({ "==": [{ var: "a" }, true] }, {}), "unknown");
  assert.equal(evalCondition({ and: [{ var: "a" }, { var: "b" }] }, { a: false }), "false"); // short-circuit beats unknown
  assert.equal(evalCondition({ and: [{ var: "a" }, { var: "b" }] }, { a: true }), "unknown");
  assert.equal(evalCondition({ or: [{ var: "a" }, { var: "b" }] }, { a: true }), "true");
  assert.equal(evalCondition({ ">": [{ var: "n" }, 3] }, { n: 5 }), "true");
  assert.equal(evalCondition({ in: ["x", { var: "tags" }] }, { tags: ["x", "y"] }), "true");
  assert.equal(describeCondition({ "==": [{ var: "has_data" }, true] }), "has_data = true");
  assert.equal(
    describeCondition({ and: [{ var: "a" }, { "!": [{ var: "b" }] }] }),
    "a = true AND NOT b".replace("a = true", "a"),
  );
  assert.equal(describeCondition(null), "");
  assert.deepEqual(
    [...conditionVars({ and: [{ "==": [{ var: "a" }, 1] }, { var: "b.c" }] })].sort(),
    ["a", "b.c"],
  );
});

test("worst capability is the most limiting one, not the first", () => {
  assert.equal(
    worstCapability([
      { skill: "a", status: "independent" },
      { skill: "b", status: "unsupported" },
      { skill: "c", status: "upskill" },
    ]),
    "unsupported",
  );
  assert.equal(worstCapability([]), null);
});

test("methodology layout: layers follow transitions, no overlapping nodes, back-edges flagged", () => {
  const active = new Set(plan().planNodes.map((x) => x.id));
  const L = layoutMethodology(graph, active, ctx);
  const layer = Object.fromEntries(L.nodes.map((x) => [x.id, x.layer]));
  assert.ok(
    layer.framing! < layer.go! &&
      layer.go! < layer.privacy! &&
      layer.privacy! < layer.audit! &&
      layer.audit! < layer.model! &&
      layer.model! < layer.deploy! &&
      layer.deploy! < layer.done!,
  );
  for (const a of L.nodes)
    for (const b of L.nodes) {
      if (a.id < b.id && a.layer === b.layer)
        assert.ok(Math.abs(a.x - b.x) >= 196, `${a.id}/${b.id} overlap`);
    }
  assert.equal(L.edges.find((e) => e.id === "t11")!.back, true);
  assert.equal(L.edges.find((e) => e.id === "t2")!.state, "taken");
  assert.equal(L.edges.find((e) => e.id === "t4")!.state, "skipped"); // has_data=true rules out "collect"
  assert.equal(L.edges.find((e) => e.id === "t3")!.state, "taken");
  assert.equal(L.edges.find((e) => e.id === "t11")!.state, "idle");
});

test("inference review: consistent plan is ok; broken plans are reported", () => {
  const mk = (p: PlanResult) => {
    const L = layoutMethodology(graph, new Set(p.planNodes.map((x) => x.id)), p.inferredContext);
    return reviewInference(graph, p, L).map((i) => i.code);
  };
  assert.deepEqual(
    mk(plan()),
    ["ok", "branchSkipped", "missingContext"].filter((c) => c !== "missingContext"),
  );
  assert.ok(mk(plan({ blockedAtNodeId: "model", reachedTerminal: false })).includes("blocked"));
  assert.ok(mk(plan({ reachedTerminal: false })).includes("noTerminal"));
  assert.ok(mk(plan({ entryNode: null })).includes("noEntry"));
  // plan includes "collect" although has_data=true → its incoming transition is ruled out
  const weird = plan({ planNodes: ["framing", "go", "collect", "model"].map(n) });
  const codes = mk(weird);
  assert.ok(codes.includes("conflict") || codes.includes("unreachable"), codes.join());
  assert.ok(mk(plan({ planNodes: [n("framing"), n("ghost")] })).includes("unknownNode"));
  assert.ok(mk(plan({ inferredContext: {} })).includes("missingContext"));
  assert.ok(
    mk(plan({ capabilityReport: { model: [{ skill: "Rust", status: "unsupported" }] } })).includes(
      "gaps",
    ),
  );
});

const fact = (objectId: string, quote = "", extra: Partial<GraphFact> = {}): GraphFact => ({
  id: `${objectId}-${Math.random().toString(36).slice(2, 6)}`,
  predicate: "HAS_SKILL",
  objectId,
  source: { quote },
  extractionConfidence: 0.9,
  ...extra,
});
const resolve = (f: GraphFact) => BASE_VOCABULARY.resolveFact(f);
const domainName = (objectId: string) => domainOf(resolve(fact(objectId))).id;

test("domains come from the standard vocabulary — no regex guessing, no silent ML default", () => {
  assert.equal(domainName("XGBoost"), "dom-ml");
  assert.equal(domainName("HTML & CSS"), "dom-other"); // was ML via substring "ml"
  assert.equal(domainName("Rapid prototyping"), "dom-other"); // was Ops via "api"
  assert.equal(domainName("RAG assistant"), "dom-llm");
  assert.equal(domainName("dbt"), "dom-de");
  assert.equal(domainName("AWS ECS Fargate"), "dom-ops");
  assert.equal(domainName("RGPD"), "dom-gov"); // French alias → GDPR
  assert.equal(domainName("Warehouse tuning"), "dom-de"); // unknown term: the proposal gets a suggested domain from keywords
});

test("freelance layout: variants of one standard term are merged into a single node", () => {
  const facts = [
    fact("XGBoost", "", { yearsUsed: 2 }),
    fact("xgboost 2.0", "", { yearsUsed: 5 }),
    fact("XG Boost"),
    fact("scikit-learn"),
    fact("sklearn"),
  ];
  const L = layoutFreelance(facts, resolve);
  const rows = L.blocks.flatMap((b) => b.rows);
  assert.equal(rows.length, 2);
  assert.equal(L.total, 2);
  assert.equal(rows.find((r) => r.res.term?.id === "model.xgboost")!.fact.yearsUsed, 5); // strongest evidence wins
});

test("freelance layout: every distinct fact is placed and rows never overlap", () => {
  const names = [
    "Python",
    "XGBoost",
    "LightGBM",
    "dbt",
    "Spark",
    "Docker",
    "AWS",
    "GDPR",
    "RAG",
    "Prophet",
    "SHAP",
    "Airflow",
    "Kafka",
    "Terraform",
    "Zebra tool",
    "Quasar thing",
  ];
  const L = layoutFreelance(
    names.map((n) => fact(n)),
    resolve,
  );
  const rows = L.blocks.flatMap((b) => b.rows);
  assert.equal(rows.length, names.length);
  const ys = rows.map((r) => r.y).sort((a, b) => a - b);
  for (let i = 1; i < ys.length; i++) assert.ok(ys[i]! - ys[i - 1]! >= 44, "rows overlap");
});

test("freelance layout: hierarchical taxonomy groups and category counts are derived from vocabulary", () => {
  const broaderOf = (id: string) => {
    const t = BASE_VOCABULARY.get(id);
    return t?.broader ? BASE_VOCABULARY.get(t.broader)?.label : undefined;
  };
  const facts = [
    fact("Python"),
    fact("scikit-learn"),
    fact("XGBoost"),
    fact("Docker"),
    fact("GDPR"),
  ];
  const L = layoutFreelance(facts, resolve, broaderOf);
  assert.ok(L.categoryCounts.length >= 3);
  const mlBlock = L.blocks.find((b) => b.domain.id === "dom-ml")!;
  assert.ok(mlBlock.groups.some((g) => g.isInferredParent && g.label === "Machine learning"));
});
