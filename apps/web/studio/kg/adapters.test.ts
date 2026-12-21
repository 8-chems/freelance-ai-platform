import assert from "node:assert/strict";
import { test } from "node:test";
import { buildAdvice } from "../advisor";
import type { EstimateResult } from "../mcp";
import type { GraphFact, PlanResult } from "../types";
import { BASE_VOCABULARY as V } from "../vocabulary/vocabulary";
import { DEFAULT_SETTINGS, clientTriples, freelancerTriples } from "./adapters";
import { buildKnowledge, exampleKnowledge } from "./index";
import { tripleKey } from "./types";

const now = new Date("2026-12-19T10:00:00Z");
const fact = (id: string, objectId: string, predicate: string, years?: number, level?: string, quote = ""): GraphFact =>
  ({ id, objectId, predicate, yearsUsed: years, level, extractionConfidence: 0.9, source: { quote } }) as GraphFact;
const facts = [
  fact("1", "Prophet", "HAS_SKILL", 6, "advanced"), fact("2", "Docker", "USES_TOOL", 4, "advanced"), fact("3", "FastAPI", "USES_TOOL", 3, "intermediate"),
  fact("4", "SQL", "HAS_SKILL", 8, "advanced"), fact("5", "pandas", "USES_TOOL", 6), fact("6", "Model validation", "HAS_SKILL", 5, "advanced"),
  fact("7", "Technical writing", "HAS_SKILL", 4), fact("8", "Français", "HAS_SKILL"), fact("9", "Retail", "HAS_SKILL"),
  fact("10", "Demand forecasting", "WORKED_ON", 2, undefined, "Retail demand forecast with Prophet and Docker for a retailer"),
];
const settings = { ...DEFAULT_SETTINGS("2027-01-15"), hourlyRate: 80, taskRates: { "Modeling and experiments": 95 }, maxHoursWeek: 25, currentLoad: 5, dataProtectionCertificate: true };

const nodes = [{ id: "integration", name: "Integration", category: "x", requiredSkills: [], hours: { min: 1, likely: 1, max: 1 } }];
const plan = { planNodes: nodes, inferredContext: { contains_personal_data: true }, capabilityReport: {}, entryNode: "x", reachedTerminal: true, blockedAtNodeId: null, nextQuestion: null } as unknown as PlanResult;
const estimate = { effortHours: { p50: 100, p80: 120 }, calendarDays: { p50: 30, p80: 40 }, price: { currency: "EUR", p50Cents: 1e6, p80Cents: 1.2e6 }, assumptions: [] } as EstimateResult;
const profile = { objectives: ["Reduce stockouts"], kpis: ["forecast error 12%"], deadline: "10 weeks", budget: "€12k", dataType: "SAP sales history", dataQualityOrAmount: "messy and incomplete", preferredModelsOrTools: [], validationRequirements: [] };
const advice = buildAdvice({ plan, estimate, facts: facts as never, cahier: "Weekly demand forecasting for a retail chain, integrate with our SAP ERP. Personal data of EU customers.", profile: profile as never, now });
const clientT = () => clientTriples({ profile: profile as never, advice, vocabulary: V, cahier: "Weekly demand forecasting for a retail chain, integrate with our SAP ERP. Personal data of EU customers.", context: plan.inferredContext, hasIntegrationStep: true, now });

test("the real-world example loads and every rule fires", () => {
  const k = exampleKnowledge();
  assert.equal(k.source, "example");
  assert.equal(k.client.filter((t) => t.status === "inferred").length, 22);
  assert.equal(k.freelancer.filter((t) => t.status === "inferred").length, 19);
  assert.deepEqual(k.ranking.map((r) => [r.candidate, r.total]), [["Expert A", 0.9], ["Expert C", 0.77], ["Expert B", 0]]);
  assert.equal(k.tasks.length, 8);
  assert.equal(k.skills.get("Prophet")!.ratePerHour, 90);
});

test("a live brief becomes client triples that trigger the same rules (project type, GDPR, quality, integration, budget, deadline)", () => {
  const t = clientT();
  const keys = t.map(tripleKey);
  for (const k of [
    "Request HAS_PROJECT_TYPE Forecasting project", "Request IN_DOMAIN Retail", "Dataset STORED_IN SAP", "Dataset HAS_QUALITY low",
    "Dataset HAS_SENSITIVITY personal data", "Dataset IN_REGION EU", "Request MUST_INTEGRATE_WITH SAP", "Request HAS_BUDGET 12,000 EUR",
  ]) assert.ok(keys.includes(k), k);
  assert.equal(t.find((x) => x.predicate === "HAS_DEADLINE")!.props.date, "2027-02-27"); // 70 days after 19 Dec 2026
  assert.deepEqual(t.find((x) => x.predicate === "HAS_BUDGET")!.props, { amount: "12000", currency: "EUR" });
});

test("a live CV becomes freelancer triples: skills with level/years, the hierarchy from the vocabulary, rate card, capacity, projects", () => {
  const t = freelancerTriples(facts, V, settings);
  const keys = t.map(tripleKey);
  assert.ok(keys.includes("Freelancer HAS_SKILL Prophet"));
  assert.deepEqual(t.find((x) => tripleKey(x) === "Freelancer HAS_SKILL Prophet")!.props, { level: "4", years: "6" });
  for (const k of ["Prophet SUBSKILL_OF Time series forecasting", "Time series forecasting SUBSKILL_OF Machine learning", "Docker SUBSKILL_OF MLOps", "FastAPI SUBSKILL_OF API integration", "SQL SUBSKILL_OF Data engineering", "pandas SUBSKILL_OF Data profiling"]) assert.ok(keys.includes(k), k);
  assert.ok(keys.includes("Freelancer SPEAKS French"));
  assert.ok(!keys.some((k) => k.includes("HAS_SKILL Retail")), "a sector is a domain, not a skill");
  assert.ok(keys.includes("P1 OF_TYPE Forecasting project") && keys.includes("P1 IN_DOMAIN Retail") && keys.includes("P1 USED_SKILL Prophet"));
  const price = (task: string) => t.find((x) => x.subject === "Rate card" && x.object === `Price: ${task}`)!.props.amount;
  assert.deepEqual([price("Data audit"), price("Modeling and experiments")], ["80", "95"]); // default vs per-task rate
  assert.deepEqual(t.find((x) => x.predicate === "HAS_AVAILABILITY")!.props, { from_date: "2027-01-15", max_hours_week: "25", current_load: "5" });
});

test("live session: rules, rate & period per skill, and the freelancer's fit score", () => {
  const k = buildKnowledge(clientT(), freelancerTriples(facts, V, settings), "live", [], { today: "2026-12-19" });
  const inferredPreds = k.client.filter((t) => t.status === "inferred").map((t) => `${t.predicate}:${t.object}`);
  assert.ok(inferredPreds.includes("REQUIRES_COMPLIANCE:GDPR") && inferredPreds.includes("HAS_RISK:Data quality risk"));
  assert.ok(inferredPreds.includes("REQUIRES_TASK:Integration") && inferredPreds.includes("REQUIRES_TASK:Privacy review"));
  // F1 gives the freelancer the broader skills, F6 GDPR-ready (EU + certificate)
  const skills = k.freelancerView!.skills;
  assert.ok(skills.some((s) => s.skill === "Machine learning" && s.origin === "inferred" && s.via === "Prophet implies Machine learning"));
  assert.equal(k.freelancerView!.gdprReady, true);
  // rate & achievement period
  const prophet = k.skills.get("Prophet")!;
  assert.deepEqual([prophet.ratePerHour, prophet.weeks], [95, [1, 2]]); // 8–40 h at 20 h/week
  assert.equal(k.skills.get("pandas")!.ratePerHour, 80);
  assert.ok(k.own && !k.own.eliminated);
  assert.equal(k.own!.criteria.find((c) => c.id === "M1")!.explanation, "GDPR required (R3); expert is GDPR-ready (F6)");
  assert.ok(k.own!.criteria.find((c) => c.id === "M2")!.explanation.includes("required skills covered"));
});

test("without the certificate the GDPR gate eliminates the freelancer — and says why", () => {
  const k = buildKnowledge(clientT(), freelancerTriples(facts, V, { ...settings, dataProtectionCertificate: false }), "live");
  assert.equal(k.own!.eliminated, true);
  assert.equal(k.own!.criteria[0]!.explanation, "Eliminated: GDPR is required (R3) but the expert is not GDPR-ready (F6 not satisfied)");
});

test("empty sessions are handled", () => {
  const k = buildKnowledge([], [], "live");
  assert.deepEqual([k.clientView, k.freelancerView, k.own, k.ranking.length, k.tasks.length], [null, null, null, 0, 0]);
});
