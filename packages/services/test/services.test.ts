import type { Fact } from "@freelance/ontology";
import { describe, expect, it } from "vitest";
import {
  estimateProjectPlan,
  generateClientPitch,
  planProjectFromRequirements,
} from "../src/index";

const tenantCtx = { tenantId: "00000000-0000-0000-0000-000000000001" };

const sampleFacts: Fact[] = [
  {
    id: "11111111-1111-1111-1111-111111111111",
    tenantId: tenantCtx.tenantId,
    subjectId: "freelancer",
    predicate: "HAS_SKILL",
    objectId: "data-science",
    level: "expert",
    yearsUsed: 6,
    source: { quote: "6 years building ML and churn models" },
    extractionConfidence: 0.95,
    verification: "confirmed",
    validFrom: "2020-01-01T00:00:00Z",
    validTo: null,
  },
  {
    id: "22222222-2222-2222-2222-222222222222",
    tenantId: tenantCtx.tenantId,
    subjectId: "freelancer",
    predicate: "HAS_SKILL",
    objectId: "machine-learning",
    level: "proficient",
    yearsUsed: 5,
    source: { quote: "Deployed XGBoost churn classifiers" },
    extractionConfidence: 0.92,
    verification: "confirmed",
    validFrom: "2021-01-01T00:00:00Z",
    validTo: null,
  },
];

describe("mcp plugin services", () => {
  it("plans a project from cahier des charges and matches freelancer capabilities", () => {
    const plan = planProjectFromRequirements(tenantCtx, {
      requirementsText: "Predict customer churn from CRM data",
      context: { has_data: true, uses_llm: false },
      facts: sampleFacts,
    });

    expect(plan.entryNode).toBe("problem_framing");
    expect(plan.planNodes.length).toBeGreaterThan(2);
    expect(plan.capabilityReport.problem_framing?.[0]?.status).toBe("independent");
  });

  it("computes deterministic PERT/Monte Carlo estimates in integer cents", () => {
    const est = estimateProjectPlan(tenantCtx, {
      defaultHourlyRateCents: 10000,
      currency: "EUR",
    });

    expect(est.effortHours.p80).toBeGreaterThanOrEqual(est.effortHours.p50);
    expect(est.price.p50Cents).toBeGreaterThan(0);
    expect(est.price.currency).toBe("EUR");
    expect(est.assumptions[0]).toMatch(/Estimate, not a quotation/i);
  });

  it("generates a combined client pitch with cited facts, plan of work, and estimate", async () => {
    const pitch = await generateClientPitch(
      { ...tenantCtx, llm: { apiKey: "" } },
      {
        clientGoal: "Reduce B2B SaaS churn",
        facts: sampleFacts,
        context: { has_data: true, uses_llm: false },
      },
    );

    expect(pitch.citedFacts).toHaveLength(2);
    expect(pitch.planOfWork.length).toBeGreaterThan(2);
    expect(pitch.estimate.price.p80Cents).toBeGreaterThanOrEqual(pitch.estimate.price.p50Cents);
    expect(pitch.disclaimer).toMatch(/not a binding quotation/i);
  });
});
