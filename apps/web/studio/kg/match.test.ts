import assert from "node:assert/strict";
import { test } from "node:test";
import { csvObjects, parseMatchRows, parseTriples } from "./csv";
import { CLIENT_X_CSV } from "./data/clientX";
import { EXPERT_A_CSV } from "./data/expertA";
import { MATCH_EXPLANATIONS_CSV } from "./data/matchExplanations";
import {
  clientTaskEconomics,
  lineage,
  skillEconomics,
  taskEconomics,
  weeksLabel,
} from "./economics";
import { withInference } from "./engine";
import { round2 } from "./format";
import { importMatchRows, matchCandidate, priceOptions, rank } from "./match";
import { clientView, freelancerView } from "./views";

const asserted = (csv: string) => parseTriples(csv).filter((t) => t.status === "asserted");
const client = clientView(withInference(asserted(CLIENT_X_CSV), "client"))!;
const expertA = freelancerView(withInference(asserted(EXPERT_A_CSV), "freelancer"))!;
const published = csvObjects(MATCH_EXPLANATIONS_CSV);

test("read models are built from the inferred graphs", () => {
  assert.equal(client.projectType, "Forecasting project");
  assert.deepEqual(client.effort, [38, 188]);
  assert.equal(client.tasks.length, 8);
  assert.equal(client.skills.length, 9);
  assert.deepEqual(client.budget, { amount: 12000, currency: "EUR" });
  assert.equal(client.deadline, "2027-04-30");
  assert.deepEqual(client.risks, ["Data quality risk", "Budget risk"]);
  assert.equal(expertA.skills.length, 7 + 6 + 1); // asserted + inherited (F1) + data protection (F6)
  assert.deepEqual(expertA.availability, {
    fromDate: "2027-01-15",
    maxHours: 25,
    load: 5,
    capacity: 20,
  });
  assert.deepEqual(expertA.reputation, { mean: 4.7, onTimeShare: 1 });
  assert.equal(expertA.gdprReady, true);
  assert.deepEqual(
    expertA.skills
      .filter((s) => s.proven)
      .map((s) => s.skill)
      .sort(),
    ["Machine learning", "Prophet", "Time series forecasting"],
  );
  assert.equal(
    expertA.skills.find((s) => s.skill === "Machine learning")!.via,
    "Prophet implies Machine learning",
  );
});

test("M1–M7: Expert A's score is recomputed from the rules and equals the published explanation, criterion by criterion", () => {
  const res = matchCandidate(client, expertA);
  const rows = published.filter((r) => r.candidate === "Expert A" && r.criterion !== "TOTAL");
  assert.equal(res.criteria.length, rows.length);
  for (const row of rows) {
    const mine = res.criteria.find((k) => row.criterion!.startsWith(k.name))!;
    assert.ok(mine, row.criterion!);
    assert.equal(mine.explanation, row.explanation, `${row.criterion} explanation`);
    assert.equal(mine.score, Number(row.score), `${row.criterion} score`);
    assert.equal(mine.weight, row.weight === "hard" ? "hard" : Number(row.weight));
  }
  assert.equal(
    res.total,
    Number(published.find((r) => r.candidate === "Expert A" && r.criterion === "TOTAL")!.score),
  );
  assert.equal(res.total, 0.9);
});

test("price option: the package beats per-task pricing on the worst case, and the extras are priced from the rate card", () => {
  const [best, other] = priceOptions(client, expertA);
  assert.deepEqual(
    [best!.kind, best!.min, best!.max, best!.expected],
    ["package", 9870, 13160, 11515],
  );
  assert.equal(other!.kind, "per-task");
  assert.ok(other!.max > best!.max);
  assert.equal(other!.max, 14810); // 70·20 + 65·30 + 90·40 + 80·20 + 85·40 + 85·20 + 95·8 + 400
});

test("published candidates B and C are imported as they are; ranking puts the eliminated one last", () => {
  const imported = importMatchRows(parseMatchRows(MATCH_EXPLANATIONS_CSV));
  const byName = Object.fromEntries(imported.map((r) => [r.candidate, r]));
  assert.equal(byName["Expert B"]!.eliminated, true);
  assert.equal(byName["Expert C"]!.total, 0.77);
  assert.equal(
    byName["Expert C"]!.criteria.find((k) => k.id === "M2")!.explanation,
    "8 of 9 required skills covered; missing: MLOps",
  );
  const ranking = rank([
    ...imported.filter((r) => r.candidate !== "Expert A"),
    matchCandidate(client, expertA),
  ]).map((r) => r.candidate);
  assert.deepEqual(ranking, ["Expert A", "Expert C", "Expert B"]);
});

test("what-if: gate, skills, schedule and price all react", () => {
  assert.equal(matchCandidate(client, { ...expertA, gdprReady: false }).eliminated, true);
  const noMlops = { ...expertA, skills: expertA.skills.filter((s) => s.skill !== "MLOps") };
  const r = matchCandidate(client, noMlops);
  assert.equal(
    r.criteria.find((k) => k.id === "M2")!.explanation,
    "8 of 9 required skills covered; missing: MLOps",
  );
  assert.equal(r.criteria.find((k) => k.id === "M2")!.score, 0.89);
  const slow = matchCandidate(client, {
    ...expertA,
    availability: { ...expertA.availability!, capacity: 15 },
  });
  assert.equal(
    slow.criteria.find((k) => k.id === "M4")!.explanation,
    "expected 8 weeks, done 12 Mar 2027; worst case 13 weeks, done 16 Apr 2027; deadline 30 Apr 2027",
  );
  const sched = (deadline: string) =>
    matchCandidate({ ...client, deadline }, expertA).criteria.find((k) => k.id === "M4")!.score;
  assert.deepEqual([sched("2027-04-30"), sched("2027-03-01"), sched("2027-02-01")], [1, 0.7, 0]); // worst case fits / only the expected case fits / neither
  assert.equal(
    matchCandidate(
      { ...client, budget: { amount: 20000, currency: "EUR" } },
      expertA,
    ).criteria.find((k) => k.id === "M3")!.score,
    1,
  );
  assert.equal(round2(0.125), 0.12); // half-even, like the published 0.12
});

test("rate and achievement period per task (rate card ÷ capacity)", () => {
  const t = Object.fromEntries(clientTaskEconomics(client, expertA).map((e) => [e.task, e]));
  assert.deepEqual(
    [
      t["Modeling and experiments"]!.ratePerHour,
      t["Modeling and experiments"]!.cost,
      t["Modeling and experiments"]!.weeks,
    ],
    [90, [720, 3600], [1, 2]],
  );
  assert.deepEqual([t["Privacy review"]!.ratePerHour, t["Privacy review"]!.weeks], [95, [1, 1]]);
  const h = t["Handover and docs"]!; // fixed 400 for 2–10 h → 400/6 h
  assert.deepEqual([h.item?.unit, h.cost, Math.round(h.ratePerHour)], ["fixed", [400, 400], 67]);
  assert.equal(
    clientTaskEconomics(client, expertA).reduce((a, e) => a + e.cost[1], 0),
    14810,
  );
  // a task the rate card doesn't price falls back to the benchmark rate and says so
  const bare = { ...expertA, rateCard: [] };
  assert.ok(taskEconomics(["Evaluation"], bare)[0]!.fallback);
  assert.equal(taskEconomics(["Evaluation"], bare)[0]!.ratePerHour, 85);
});

test("skills carry a rate and an achievement period, inherited through the skill hierarchy", () => {
  assert.deepEqual(lineage("Prophet", expertA.parents), [
    "Prophet",
    "Time series forecasting",
    "Machine learning",
  ]);
  const eco = skillEconomics(expertA);
  const prophet = eco.get("Prophet")!; // Prophet → … → Machine learning → "Modeling and experiments"
  assert.deepEqual(
    [prophet.tasks, prophet.ratePerHour, prophet.weeks],
    [["Modeling and experiments"], 90, [1, 2]],
  );
  assert.equal(weeksLabel(prophet.weeks), "1–2");
  const docker = eco.get("Docker")!; // Docker → MLOps → "Deployment"
  assert.deepEqual([docker.tasks, docker.ratePerHour, docker.weeks], [["Deployment"], 85, [1, 1]]);
  assert.equal(weeksLabel(docker.weeks), "1");
  assert.equal(eco.get("SQL")!.ratePerHour, 65); // → Data engineering → "Data collection and cleaning"
  assert.equal(eco.get("FastAPI")!.ratePerHour, 85);
  assert.equal(eco.get("pandas")!.ratePerHour, 70);
  assert.equal(eco.get("Data protection")!.ratePerHour, 95);
  assert.equal(Math.round(eco.get("Technical writing")!.ratePerHour), 67); // fixed price → hourly equivalent
  assert.ok(eco.get("Technical writing")!.fixedOnly);
  // no capacity → no period, but the rate is still known
  const noCap = skillEconomics({ ...expertA, availability: null }).get("Prophet")!;
  assert.equal(noCap.weeks, null);
  assert.equal(noCap.ratePerHour, 90);
});

test("semantic graph inference details are recorded on M2 skills", () => {
  const res = matchCandidate(client, expertA);
  const m2 = res.criteria.find((c) => c.id === "M2")!;
  assert.ok(m2.inferenceRules?.includes("F1"));
  assert.ok(m2.inferenceRules?.includes("F6"));
  const ml = m2.skillDetails?.find((d) => d.required === "Machine learning");
  assert.equal(ml?.via, "inferred_f1");
  assert.ok(ml?.chain.includes("Prophet") && ml?.chain.includes("Machine learning"));
  const dp = m2.skillDetails?.find((d) => d.required === "Data protection");
  assert.equal(dp?.via, "certificate_f6");
});
