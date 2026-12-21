import assert from "node:assert/strict";
import { test } from "node:test";
import { parseRules, parseTriples } from "./csv";
import { CLIENT_X_CSV } from "./data/clientX";
import { EXPERT_A_CSV } from "./data/expertA";
import { RULES_CSV } from "./data/rules";
import { derive, indexTriples, inferClient, inferFreelancer } from "./engine";
import type { Triple } from "./types";

const client = parseTriples(CLIENT_X_CSV);
const freelancer = parseTriples(EXPERT_A_CSV);
const asserted = (ts: Triple[]) => ts.filter((t) => t.status === "asserted");
const inferred = (ts: Triple[]) => ts.filter((t) => t.status === "inferred");
const shape = (t: Triple) => JSON.stringify([t.subject, t.predicate, t.object, t.rule, t.premises, t.explanation, t.props]);

function diff(actual: Triple[], expected: Triple[]) {
  const a = actual.map(shape);
  const e = expected.map(shape);
  return { missing: e.filter((x) => !a.includes(x)), extra: a.filter((x) => !e.includes(x)) };
}

test("the CSV files parse completely (quotes, commas inside fields, covers=A;B;C)", () => {
  assert.equal(client.length, 38);
  assert.equal(freelancer.length, 76);
  assert.equal(asserted(client).length, 16);
  assert.equal(asserted(freelancer).length, 57);
  const budget = client.find((t) => t.predicate === "HAS_BUDGET")!;
  assert.deepEqual(budget.props, { amount: "12000", currency: "EUR" });
  assert.equal(budget.object, "12,000 EUR");
  const pkg = freelancer.find((t) => t.object === "Price: Forecasting project package")!;
  assert.equal(pkg.props.covers, "Data audit;Data collection and cleaning;Modeling and experiments;Evaluation;Deployment;Handover and docs");
  assert.equal(pkg.props.amount, "9000");
  assert.equal(parseRules(RULES_CSV).length, 21);
});

test("client graph: from the asserted facts only, every inferred triple of the real-world file is reproduced exactly", () => {
  const got = inferClient(asserted(client));
  const d = diff(got, inferred(client));
  assert.deepEqual(d, { missing: [], extra: [] });
  assert.deepEqual(got.map(shape), inferred(client).map(shape), "same triples in the same order");
  assert.equal(got.length, 22);
});

test("freelancer graph: every inferred triple (F1–F7) of the real-world file is reproduced exactly", () => {
  const got = inferFreelancer(asserted(freelancer));
  const d = diff(got, inferred(freelancer));
  assert.deepEqual(d, { missing: [], extra: [] });
  assert.deepEqual(got.map(shape), inferred(freelancer).map(shape), "same triples in the same order");
  assert.equal(got.length, 19);
});

test("rules react to the facts: change the data and the inferences change with it", () => {
  const tweak = (fn: (t: Triple) => void) => {
    const copy = asserted(client).map((t) => ({ ...t, props: { ...t.props } }));
    copy.forEach(fn);
    return inferClient(copy);
  };
  const objects = (ts: Triple[], p: string) => ts.filter((t) => t.predicate === p).map((t) => t.object);

  const clean = tweak((t) => { if (t.predicate === "HAS_QUALITY") t.object = "high"; });
  assert.ok(!objects(clean, "REQUIRES_TASK").includes("Data collection and cleaning"));
  assert.ok(!objects(clean, "HAS_RISK").includes("Data quality risk"));

  const outsideEu = tweak((t) => { if (t.predicate === "IN_REGION") t.object = "US"; });
  assert.ok(!objects(outsideEu, "REQUIRES_COMPLIANCE").length);
  assert.ok(!objects(outsideEu, "REQUIRES_TASK").includes("Privacy review"));

  const noIntegration = asserted(client).filter((t) => t.predicate !== "MUST_INTEGRATE_WITH");
  assert.ok(!objects(inferClient(noIntegration), "REQUIRES_TASK").includes("Integration"));

  const bigBudget = tweak((t) => { if (t.predicate === "HAS_BUDGET") t.props.amount = "20000"; });
  assert.ok(!objects(bigBudget, "HAS_RISK").includes("Budget risk")); // 15,980 ≤ 20,000
  assert.equal(objects(bigBudget, "ESTIMATED_COST_BAND")[0], "3,230-15,980 EUR at 85 EUR/h"); // the cost band does not depend on the budget
});

test("provenance: a conclusion can be traced back to asserted facts", () => {
  const all = [...asserted(client), ...inferClient(asserted(client))];
  const idx = indexTriples(all);
  const skill = all.find((t) => t.predicate === "REQUIRES_SKILL" && t.object === "Data protection")!;
  const tree = derive(skill, idx);
  assert.equal(tree.text, "Request R1 REQUIRES_SKILL Data protection");
  const task = tree.children[0]!; // Request R1 REQUIRES_TASK Privacy review (R3)
  assert.equal(task.triple?.rule, "R3");
  assert.deepEqual(task.children.map((c) => c.text), ["Sales history HAS_SENSITIVITY personal data", "Sales history IN_REGION EU"]);
  assert.ok(task.children.every((c) => c.triple?.status === "asserted" && c.children.length === 0));
  // text premises that are not triples are kept as leaves
  const cost = derive(all.find((t) => t.predicate === "ESTIMATED_COST_BAND")!, idx);
  assert.ok(cost.children.some((c) => c.triple === null && c.text === "benchmark rate 85 EUR/h"));
});
