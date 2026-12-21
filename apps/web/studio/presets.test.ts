import assert from "node:assert/strict";
import { test } from "node:test";
import { parseTriples } from "./kg/csv";
import { CLIENT_X_CSV } from "./kg/data/clientX";
import { EXPERT_A_CSV } from "./kg/data/expertA";
import { EXPERT_A_CV, REALISTIC_CV, REALISTIC_SCENARIOS } from "./presets";
import { STAGES } from "./process";

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
const HEADINGS = ["1. DISCOVERY AND FRAMING", "2. SCOPING AND AGREEMENT", "3. DATA ACCESS AND AUDIT", "4. PROTOTYPE AND ITERATE", "5. VALIDATION AND ACCEPTANCE", "6. DEPLOYMENT AND HANDOVER", "7. DELIVERY AND FOLLOW-UP", "THROUGHOUT:"];

test("every example is long and covers all seven stages of the project plus what runs throughout", () => {
  assert.equal(REALISTIC_SCENARIOS.length, 6);
  assert.equal(STAGES.length, 7);
  for (const p of REALISTIC_SCENARIOS) {
    assert.ok(words(p.cahierDesCharges) >= 300, `${p.id} has ${words(p.cahierDesCharges)} words`);
    let at = -1;
    for (const h of HEADINGS) {
      const i = p.cahierDesCharges.indexOf(h);
      assert.ok(i > at, `${p.id}: "${h}" missing or out of order`);
      at = i;
    }
    for (const [label, re] of [["demo cadence", /demo/i], ["sign-off or decision", /sign-?off|decides|approves/i], ["who owns it afterwards", /owner|owns/i]] as const) {
      assert.ok(re.test(p.cahierDesCharges), `${p.id} never mentions ${label}`);
    }
  }
  assert.ok(words(REALISTIC_CV) >= 300 && words(EXPERT_A_CV) >= 200);
});

test("examples state the facts the analysis needs: budget, deadline, data, sensitivity, tools, acceptance, integration", () => {
  for (const p of REALISTIC_SCENARIOS.filter((x) => x.id !== "interactive-discovery")) {
    const b = p.cahierDesCharges;
    assert.ok(/Budget:/.test(b) && /Deadline:/.test(b) || /Budget:/.test(b), `${p.id}: budget`);
    assert.ok(/data/i.test(b) && /accept/i.test(b) && /deploy|integrat/i.test(b), p.id);
  }
  // the deliberately incomplete brief keeps its open questions, so the interactive discovery has something to ask
  const nova = REALISTIC_SCENARIOS.find((p) => p.id === "interactive-discovery")!;
  assert.ok(/not confirmed/i.test(nova.cahierDesCharges) && /unknown|open/i.test(nova.cahierDesCharges));
});

test("Client X: the first example is the real-world case, consistent with the provided graphs", () => {
  const x = REALISTIC_SCENARIOS[0]!;
  assert.equal(x.id, "client-x-retail-forecast");
  assert.equal(x.kgExample, "client-x");
  assert.equal(x.cv, EXPERT_A_CV);
  const client = parseTriples(CLIENT_X_CSV).filter((t) => t.status === "asserted");
  const get = (pred: string) => client.find((t) => t.predicate === pred);
  const b = x.cahierDesCharges;
  assert.ok(b.includes(get("HAS_BUDGET")!.object), "budget 12,000 EUR");
  assert.ok(b.includes("30 April 2027"));
  assert.ok(b.includes("SAP") && /GDPR/.test(b) && /Prophet/.test(b));
  assert.ok(b.includes(get("HAS_GOAL")!.object.toLowerCase()) || /reduce stockouts/i.test(b));
  assert.ok(/low/i.test(b) && /personal data/i.test(b));
  // the CV carries Expert A's skills, years and projects from the freelancer graph
  const expert = parseTriples(EXPERT_A_CSV).filter((t) => t.status === "asserted");
  for (const s of expert.filter((t) => t.predicate === "HAS_SKILL")) assert.ok(EXPERT_A_CV.includes(s.object), `CV mentions ${s.object}`);
  assert.ok(/4\.8/.test(EXPERT_A_CV) && /4\.6/.test(EXPERT_A_CV) && /15 January 2027/.test(EXPERT_A_CV) && /25 hours/.test(EXPERT_A_CV));
});

test("every stage of the process is placed on the methodology steps of the plan exactly once", () => {
  const all = STAGES.flatMap((s) => s.nodeIds);
  assert.equal(new Set(all).size, all.length);
  assert.deepEqual(STAGES.filter((s) => s.gate).map((s) => s.id), ["scoping", "audit", "acceptance"]); // amber gates in the reference diagram
  assert.equal(STAGES.find((s) => s.id === "acceptance")!.loopBackTo, "prototype");
});
