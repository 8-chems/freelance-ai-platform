import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BRIEF_TEMPLATE,
  exportPortfolioJson,
  extractFactsLocally,
  parseCvImport,
} from "./cvProfile";
import { DEFAULT_SETTINGS } from "./kg/adapters";
import { BASE_VOCABULARY } from "./vocabulary/vocabulary";

test("parseCvImport handles structured Portfolio JSON and round-trips with exportPortfolioJson", () => {
  const input = {
    name: "B. Chems",
    headline: "Senior AI & Data Engineer",
    euBased: true,
    dataProtectionCertificate: true,
    availabilityHours: 25,
    hourlyRate: 95,
    currency: "EUR",
    languages: ["English", "French"],
    skills: [
      { name: "Prophet", level: "expert", yearsUsed: 5 },
      { name: "FastAPI", level: "proficient", yearsUsed: 4 },
    ],
    projects: [
      {
        title: "Retail Demand Forecast",
        domain: "Retail",
        rating: 4.9,
        onTime: true,
        skills: ["Prophet"],
      },
    ],
  };

  const parsed = parseCvImport(input);
  assert.equal(parsed.name, "B. Chems");
  assert.equal(parsed.availabilityHours, 25);
  assert.equal(parsed.settingsPatch.hourlyRate, 95);
  assert.equal(parsed.settingsPatch.dataProtectionCertificate, true);
  assert.equal(parsed.facts.length, 5); // 2 skills + 2 languages + 1 project

  const exported = exportPortfolioJson({
    name: parsed.name ?? "B. Chems",
    facts: parsed.facts,
    rates: { ...DEFAULT_SETTINGS("2027-01-15"), ...parsed.settingsPatch },
    availabilityHours: parsed.availabilityHours ?? 25,
  });
  assert.equal(exported.name, "B. Chems");
  assert.equal(exported.skills?.length, 4);
  assert.equal(exported.projects?.length, 1);
});

test("parseCvImport handles raw Fact[] arrays", () => {
  const parsed = parseCvImport([
    { predicate: "HAS_SKILL", objectId: "XGBoost", level: "expert", yearsUsed: 4 },
  ]);
  assert.equal(parsed.facts.length, 1);
  assert.equal(parsed.facts[0]?.objectId, "XGBoost");
});

test("extractFactsLocally extracts skills, years, and projects without an LLM", () => {
  const cv = `Skills
- Prophet and time series forecasting: 6 years, advanced.
- Docker: 4 years, advanced.

Past projects
- Retail demand forecast (2025): built Prophet forecasts in Docker.`;

  const facts = extractFactsLocally(cv, BASE_VOCABULARY, { name: "Expert A" });
  assert.ok(facts.some((f) => f.objectId === "Prophet" && f.yearsUsed === 6));
  assert.ok(facts.some((f) => f.objectId === "Docker" && f.yearsUsed === 4));
  assert.ok(facts.some((f) => f.predicate === "WORKED_ON"));
});

test("BRIEF_TEMPLATE contains all structured sections for clients", () => {
  for (const section of [
    "DISCOVERY AND FRAMING",
    "SCOPING AND AGREEMENT",
    "DATA ACCESS AND AUDIT",
    "VALIDATION AND ACCEPTANCE",
  ]) {
    assert.ok(BRIEF_TEMPLATE.includes(section), section);
  }
});
