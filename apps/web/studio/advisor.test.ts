import assert from "node:assert/strict";
import { test } from "node:test";
import { buildAdvice, parseBudget, parseDeadlineDays } from "./advisor";
import { Vocabulary, addCustomTerm, BASE_VOCABULARY } from "./vocabulary/vocabulary";
import type { EstimateResult, Fact } from "./mcp";
import type { MethodNode, PlanResult } from "./types";

const n = (id: string, likely: number, skills: string[] = []): MethodNode => ({ id, name: id, category: "c", requiredSkills: skills, hours: { min: likely * 0.7, likely, max: likely * 1.5 } });
const nodes = [n("problem_framing", 8), n("data_audit", 16), n("modeling", 40), n("deployment", 24), n("handover", 8), n("done", 0)];
const estimate: EstimateResult = { effortHours: { p50: 100, p80: 120 }, calendarDays: { p50: 30, p80: 40 }, price: { currency: "EUR", p50Cents: 1_000_000, p80Cents: 1_200_000 }, assumptions: [] };
const plan = (over: Partial<PlanResult> = {}): PlanResult => ({
  entryNode: "problem_framing", planNodes: nodes, capabilityReport: {}, inferredContext: {}, reachedTerminal: true, blockedAtNodeId: null, nextQuestion: null, ...over,
});
const fact = (objectId: string, id = objectId): Fact => ({ id, objectId, predicate: "HAS_SKILL", source: { quote: "" }, extractionConfidence: 0.9, tenantId: "t", subjectId: "s" });
const profile = (o: Record<string, unknown> = {}) => ({ objectives: ["Reduce churn"], kpis: ["churn %"], deadline: null, budget: null, dataType: "tables", dataQualityOrAmount: "clean", preferredModelsOrTools: [], validationRequirements: [], ...o }) as never;

test("parseBudget", () => {
  assert.deepEqual(parseBudget("€15k–25k"), { currency: "EUR", min: 15000, max: 25000 });
  assert.deepEqual(parseBudget("15-25k EUR"), { currency: "EUR", min: 15000, max: 25000 });
  assert.deepEqual(parseBudget("15 000 €"), { currency: "EUR", max: 15000 });
  assert.deepEqual(parseBudget("up to 20k"), { max: 20000 });
  assert.deepEqual(parseBudget("at least $8,000"), { currency: "USD", min: 8000 });
  assert.deepEqual(parseBudget("entre 10 et 20k €"), { currency: "EUR", min: 10000, max: 20000 });
  assert.equal(parseBudget("to be defined"), null);
  assert.equal(parseBudget(null), null);
});

test("parseDeadlineDays", () => {
  const now = new Date("2026-12-17T00:00:00Z");
  assert.equal(parseDeadlineDays("6 weeks", now), 42);
  assert.equal(parseDeadlineDays("6-8 semaines", now), 56);
  assert.equal(parseDeadlineDays("3 mois", now), 90);
  assert.equal(parseDeadlineDays("45 days", now), 45);
  assert.equal(parseDeadlineDays("2027-01-16", now), 30);
  assert.equal(parseDeadlineDays("fin mars 2027", now), 104); // 31 Mar 2027
  assert.equal(parseDeadlineDays("by end of March", now), 104);
  assert.equal(parseDeadlineDays("Q2 2027", now), 195); // 30 Jun 2027
  assert.equal(parseDeadlineDays("flexible", now), null);
});

test("use cases, stack provenance (client / CV / suggested) and cloud", () => {
  const a = buildAdvice({
    plan: plan(), estimate, cahier: "Predict customer churn with XGBoost, deploy on AWS, GDPR compliant. Data in Snowflake.",
    facts: [fact("LightGBM", "f-lgbm"), fact("AWS ECS", "f-aws")], profile: profile(),
  });
  assert.ok(a.useCases.includes("tabular_ml"));
  const modeling = a.stack.find((g) => g.id === "modeling")!.tools;
  assert.equal(modeling.find((t) => t.name === "XGBoost")!.source, "client"); // named in the brief
  assert.deepEqual(modeling.find((t) => t.name === "LightGBM"), { name: "LightGBM", source: "cv", factId: "f-lgbm", termId: "model.lightgbm" });
  assert.equal(modeling.find((t) => t.name.startsWith("Logistic"))!.source, "suggested");
  assert.equal(a.cloud.provider, "aws");
  assert.equal(a.cloud.source, "client");
  assert.equal(a.cloud.euRegion, true);
  assert.ok(a.data.some((d) => d.id === "privacy"));
  assert.ok(a.data.some((d) => d.id === "sources" && d.params?.list === "Snowflake"));
  assert.ok(a.stack.find((g) => g.id === "cloud")!.tools.some((t) => t.name === "AWS ECS Fargate"));
});

test("cloud falls back to the CV, then to cloud-agnostic", () => {
  const base = { plan: plan(), estimate, cahier: "Forecast weekly demand", profile: profile() };
  const fromCv = buildAdvice({ ...base, facts: [fact("GCP BigQuery", "f-gcp")] });
  assert.deepEqual([fromCv.cloud.provider, fromCv.cloud.source, fromCv.cloud.factId], ["gcp", "cv", "f-gcp"]);
  const none = buildAdvice({ ...base, facts: [] });
  assert.deepEqual([none.cloud.provider, none.cloud.source], ["agnostic", "suggested"]);
});

test("GenAI brief adds the cloud's LLM service and governance tools", () => {
  const a = buildAdvice({ plan: plan({ inferredContext: { uses_llm: true, contains_personal_data: true } }), estimate, cahier: "Internal HR assistant with citations on Azure", facts: [], profile: profile() });
  assert.ok(a.useCases.includes("genai_rag"));
  assert.ok(a.stack.find((g) => g.id === "cloud")!.tools.some((t) => t.name === "Azure OpenAI"));
  assert.ok(a.stack.some((g) => g.id === "governance"));
  assert.ok(a.validation.includes("groundedness"));
});

test("budget fit + tier suggestion", () => {
  const base = { plan: plan(), estimate, cahier: "churn", facts: [] as Fact[] };
  assert.equal(buildAdvice({ ...base, profile: profile({ budget: "€15k" }) }).budget.fit, "fits"); // p80 12k
  assert.equal(buildAdvice({ ...base, profile: profile({ budget: "€11k" }) }).budget.fit, "tight"); // p50 10k ≤ 11k < p80 12k
  const over = buildAdvice({ ...base, profile: profile({ budget: "€7k" }) });
  assert.equal(over.budget.fit, "over");
  assert.equal(over.budget.suggestedTier, "mvp"); // MVP ≈ €6.7k fits €7k
  assert.equal(buildAdvice({ ...base, profile: profile({ budget: "€6k" }) }).budget.suggestedTier, undefined); // nothing fits €6k
});

test("tiers are cumulative and consistent with the estimate", () => {
  const a = buildAdvice({ plan: plan(), estimate, cahier: "churn", facts: [], profile: profile() });
  assert.deepEqual(a.tiers.map((t) => t.id), ["mvp", "production", "handover"]);
  assert.ok(a.tiers[0]!.hours < a.tiers[1]!.hours && a.tiers[1]!.hours <= a.tiers[2]!.hours);
  assert.equal(a.tiers[2]!.hours, 100);
  assert.equal(a.tiers[2]!.priceCents, 1_000_000);
  assert.equal(a.rateEur, 100);
});

test("deadline fit and milestones", () => {
  const now = new Date("2026-12-17T00:00:00Z");
  const base = { plan: plan(), estimate, cahier: "churn", facts: [] as Fact[], now };
  assert.equal(buildAdvice({ ...base, profile: profile({ deadline: "10 weeks" }) }).deadline.fit, "fits"); // 70 ≥ p80 40
  assert.equal(buildAdvice({ ...base, profile: profile({ deadline: "5 weeks" }) }).deadline.fit, "tight"); // 35: p50 30 ≤ 35 < 40
  assert.equal(buildAdvice({ ...base, profile: profile({ deadline: "2 weeks" }) }).deadline.fit, "over");
  assert.equal(buildAdvice({ ...base, profile: profile() }).deadline.fit, "unknown");
  const m = buildAdvice({ ...base, profile: profile() }).milestones;
  assert.equal(m[0]!.startDay, 1);
  assert.equal(m[m.length - 1]!.endDay, 30);
  for (let i = 1; i < m.length; i++) {
    if (nodes[i]!.hours.likely > 0) assert.equal(m[i]!.startDay, m[i - 1]!.endDay + 1);
    assert.ok(m[i]!.endDay <= 30 && m[i]!.endDay >= m[i]!.startDay);
  }
});

test("gaps keep the worst status per skill; missing fields + local answers", () => {
  const a = buildAdvice({
    plan: plan({ capabilityReport: { modeling: [{ skill: "Rust", status: "upskill" }], deployment: [{ skill: "Rust", status: "unsupported" }, { skill: "Python", status: "independent" }] } }),
    estimate, cahier: "churn", facts: [], profile: profile({ objectives: [], budget: null }), fieldAnswers: { budget: "€20k", deadline: "8 weeks" },
  });
  assert.deepEqual(a.gaps, [{ skill: "Rust", status: "unsupported", node: "deployment" }]);
  assert.ok(a.missing.includes("objectives"));
  assert.ok(!a.missing.includes("budget") && !a.missing.includes("deadline")); // answered locally
  assert.equal(a.budget.fit, "fits");
});

test("CV evidence uses standard terms: spelling variants and French labels count", () => {
  const base = { plan: plan(), estimate, profile: profile() };
  const a = buildAdvice({ ...base, cahier: "Predict churn", facts: [fact("XG Boost 2.0", "f-x"), fact("Régression logistique", "f-lr"), fact("Light GBM", "f-l")] });
  const m = a.stack.find((g) => g.id === "modeling")!.tools;
  assert.deepEqual(m.find((t) => t.name === "XGBoost"), { name: "XGBoost", source: "cv", factId: "f-x", termId: "model.xgboost" });
  assert.equal(m.find((t) => t.name === "Logistic regression")!.factId, "f-lr");
  assert.equal(m.find((t) => t.name === "LightGBM")!.factId, "f-l");
});

test("French briefs are understood through the vocabulary (use case, cloud, tools, systems)", () => {
  const a = buildAdvice({
    plan: plan(), estimate, profile: profile(), facts: [],
    cahier: "Prévision de la demande hebdomadaire avec Prophet, hébergée sur Microsoft Azure ; données dans SharePoint et des fichiers CSV.",
  });
  assert.ok(a.useCases.includes("forecasting"));
  assert.deepEqual([a.cloud.provider, a.cloud.source], ["azure", "client"]);
  assert.equal(a.stack.find((g) => g.id === "modeling")!.tools.find((t) => t.name === "Prophet")!.source, "client");
  assert.ok(a.data.some((d) => d.id === "sources" && d.params?.list === "SharePoint, CSV files"));
});

test("a client tool outside the vocabulary is kept and flagged as new; once added to the vocabulary it is standard", () => {
  const input = { plan: plan(), estimate, facts: [] as Fact[], cahier: "Predict churn", profile: profile({ preferredModelsOrTools: ["Great Expectations", "XGBoost", "AWS"] }) };
  const before = buildAdvice(input).stack.find((g) => g.id === "modeling")!.tools;
  assert.deepEqual(before.find((t) => t.name === "Great Expectations"), { name: "Great Expectations", source: "client", isNew: true });
  assert.equal(before.filter((t) => t.name === "XGBoost").length, 1); // no duplicate for a tool that is already listed

  const added = addCustomTerm(BASE_VOCABULARY, { label: "Great Expectations", type: "tool", domain: "dom-de", aliases: ["gx"] });
  assert.ok(added.ok);
  if (!added.ok) return;
  const after = buildAdvice({ ...input, vocabulary: new Vocabulary(undefined, added.custom) }).stack.find((g) => g.id === "modeling")!.tools;
  assert.deepEqual(after.find((t) => t.name === "Great Expectations"), { name: "Great Expectations", source: "client", termId: "custom.great-expectations" });
});

test("skill gaps are shown with their standard names", () => {
  const a = buildAdvice({
    plan: plan({ capabilityReport: { modeling: [{ skill: "sklearn", status: "upskill" }] } }),
    estimate, cahier: "churn", facts: [], profile: profile(),
  });
  assert.deepEqual(a.gaps.map((g) => g.skill), ["scikit-learn"]);
});
