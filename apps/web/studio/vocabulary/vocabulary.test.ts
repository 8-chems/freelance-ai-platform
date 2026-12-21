import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BASE_VOCABULARY as V, DOMAIN_IDS, TERM_TYPES, Vocabulary, addAlias, addCustomTerm, normalize, parseCustomData, removeCustomTerm, type Term,
} from "./vocabulary";
import base from "./base.json";

const id = (raw: string, predicate?: string) => V.resolve(raw, predicate ? { predicate } : {}).term?.id ?? null;

test("shipped vocabulary is consistent: unique ids, no alias collisions, valid references", () => {
  const terms = base.terms as Term[];
  assert.ok(terms.length >= 150);
  assert.equal(new Set(terms.map((t) => t.id)).size, terms.length, "unique ids");
  const owner = new Map<string, string>();
  for (const t of terms) {
    assert.ok(TERM_TYPES.includes(t.type) && DOMAIN_IDS.includes(t.domain), t.id);
    assert.ok(t.id.startsWith(`${t.type}.`) || t.id.split(".")[0] === t.type, `${t.id} id prefix should match its type ${t.type}`);
    for (const k of new Set([normalize(t.label), ...(t.aliases ?? []).map(normalize)])) {
      assert.ok(k, `${t.id} has an empty key`);
      assert.ok(!owner.has(k) || owner.get(k) === t.id, `"${k}" is claimed by both ${owner.get(k)} and ${t.id}`);
      owner.set(k, t.id);
    }
    if (t.broader) assert.ok(terms.some((x) => x.id === t.broader), `${t.id}: unknown broader ${t.broader}`);
  }
  for (const t of terms) { // no cycles
    const seen = new Set<string>();
    for (let cur: Term | undefined = t; cur; cur = terms.find((x) => x.id === cur?.broader)) { assert.ok(!seen.has(cur.id), `cycle at ${t.id}`); seen.add(cur.id); }
  }
});

test("normalize: accents, case, punctuation, versions", () => {
  assert.equal(normalize("  Régression   Logistique "), "regression logistique");
  assert.equal(normalize("Python 3.11"), "python");
  assert.equal(normalize("Node.js"), "node.js");
  assert.equal(normalize("scikit-learn"), "scikit learn");
  assert.equal(normalize("CI/CD"), "ci cd");
  assert.equal(normalize("HTML & CSS"), "html css");
  assert.equal(normalize("HTML/CSS"), "html css");
  assert.equal(normalize("Recherche et développement"), "recherche developpement");
});

test("existing terms are reused: labels, aliases, spacing variants, versions (EN)", () => {
  assert.equal(id("XGBoost"), "model.xgboost");
  assert.equal(id("xgboost"), "model.xgboost");
  assert.equal(id("XG Boost"), "model.xgboost");
  assert.equal(id("Scikit Learn"), "library.scikit-learn");
  assert.equal(id("sklearn"), "library.scikit-learn");
  assert.equal(id("Python 3.11"), "language.python");
  assert.equal(id("python3"), "language.python");
  assert.equal(id("Amazon Web Services"), "cloud.aws");
  assert.equal(id("GCP"), "cloud.gcp");
  assert.equal(id("AWS ECS Fargate"), "platform.aws-ecs-fargate");
  assert.equal(id("Postgres"), "database.postgresql");
  assert.equal(id("Postgre SQL"), "database.postgresql");
  assert.equal(id("k8s"), "devops.kubernetes");
  assert.equal(id("CI/CD pipelines"), "method.ci-cd");
  assert.equal(id("PySpark"), "tool.spark");
  assert.equal(id("LLMs"), "concept.llm");
});

test("existing terms are reused: French labels and aliases", () => {
  assert.equal(id("Régression logistique"), "model.logistic-regression");
  assert.equal(id("Apprentissage automatique"), "concept.machine-learning");
  assert.equal(id("RGPD"), "regulation.gdpr");
  assert.equal(id("Prévision de la demande"), "usecase.demand-forecasting");
  assert.equal(id("Pipelines de données"), "method.etl");
  assert.equal(id("Entrepôt de données"), "concept.data-warehouse");
  assert.equal(id("Séries temporelles"), "concept.time-series");
  assert.equal(id("Gestion de projet"), "method.project-management");
  assert.equal(id("Protection des données"), "concept.data-protection");
  assert.equal(id("Data profiling"), "method.data-profiling");
  assert.equal(id("Time series forecasting"), "concept.time-series-forecasting");
});

test("typos are tolerated, but ambiguous or short ones are not guessed", () => {
  const r = V.resolve("Tensorflw");
  assert.equal(r.term?.id, "library.tensorflow");
  assert.ok(r.status === "existing" && r.matchedBy === "fuzzy");
  assert.equal(id("Kuberntes"), "devops.kubernetes");
  assert.equal(V.resolve("Lightgbn").term?.id, "model.lightgbm");
  assert.equal(V.resolve("Rustt").status, "new"); // too short to guess
});

test("terms inside longer phrases are found; the most specific one is primary", () => {
  const r = V.resolve("Experience with XGBoost and LightGBM models");
  assert.ok(r.term && r.status === "existing" && r.matchedBy === "contained");
  const all = new Set([r.term.id, ...r.related.map((t) => t.id)]);
  assert.ok(all.has("model.xgboost") && all.has("model.lightgbm"));
  assert.equal(id("Python scripting for ETL"), "language.python");
});

test("short or ambiguous words never match inside other phrases", () => {
  assert.equal(V.resolve("Go-to-market strategy").status, "new");
  assert.equal(V.resolve("Rapid prototyping").status, "new"); // not "API"
  assert.equal(V.resolve("Bi-directional sync").status, "new"); // not "BI"
  assert.equal(id("Go"), "language.go"); // …but the exact label works
  assert.equal(id("R"), "language.r");
});

test("unknown labels become proposals with a sensible type/domain and close suggestions", () => {
  const r = V.resolve("HTML & CSS", { predicate: "HAS_SKILL" });
  assert.equal(r.status, "new");
  if (r.status !== "new") return;
  assert.deepEqual(r.proposal, { label: "HTML & CSS", type: "concept", domain: "dom-other" });
  assert.equal(V.resolve("Great Expectations", { predicate: "USES_TOOL" }).status === "new" && (V.resolve("Great Expectations", { predicate: "USES_TOOL" }) as { proposal: { type: string } }).proposal.type, "tool");
  assert.equal((V.resolve("Churn model for telco", { predicate: "WORKED_ON" }) as { term?: Term }).term?.id, "usecase.churn-prediction"); // reuse, not a new term

  const g = V.resolve("Gradient boosted models", { predicate: "HAS_SKILL" });
  assert.equal(g.status, "new");
  if (g.status === "new") {
    assert.ok(g.suggestions.some((t) => t.id === "method.gradient-boosting"), "suggests the existing term to map to");
    assert.equal(g.proposal.domain, "dom-ml");
  }
});

test("new terms are refused when an existing one fits; otherwise added once and then reused", () => {
  const dup = addCustomTerm(V, { label: "xg-boost", type: "model", domain: "dom-ml" });
  assert.ok(!dup.ok && dup.reason === "exists" && dup.existing?.id === "model.xgboost");
  const aliasClash = addCustomTerm(V, { label: "Quantum Annealing", type: "method", domain: "dom-ml", aliases: ["sklearn"] });
  assert.ok(!aliasClash.ok && aliasClash.reason === "alias_conflict");
  assert.ok(!addCustomTerm(V, { label: "   ", type: "method", domain: "dom-ml" }).ok);

  const added = addCustomTerm(V, { label: "HTML & CSS", type: "concept", domain: "dom-other", aliases: ["Front-end basics"] });
  assert.ok(added.ok);
  if (!added.ok) return;
  const v2 = new Vocabulary(undefined, added.custom);
  const r = v2.resolve("html and css");
  assert.ok(r.status === "custom" && r.term.id === "custom.html-css");
  assert.equal(v2.resolve("front end basics").term?.id, "custom.html-css");
  assert.equal(addCustomTerm(v2, { label: "HTML/CSS", type: "concept", domain: "dom-other" }).ok, false); // second attempt is refused
  const gone = new Vocabulary(undefined, removeCustomTerm(added.custom, "custom.html-css"));
  assert.equal(gone.resolve("HTML & CSS").status, "new");
});

test("mapping a label to an existing term is remembered (alias), conflicts are refused", () => {
  const ok = addAlias(V, "method.gradient-boosting", "Gradient boosted models");
  assert.ok(ok.ok);
  if (!ok.ok) return;
  const v2 = new Vocabulary(undefined, ok.custom);
  const r = v2.resolve("gradient boosted models");
  assert.ok(r.status === "existing" && r.term.id === "method.gradient-boosting" && r.matchedBy === "mapped");
  const bad = addAlias(V, "model.xgboost", "LightGBM");
  assert.ok(!bad.ok && bad.reason === "conflict" && bad.existing?.id === "model.lightgbm");
  assert.ok(!addAlias(V, "nope.nope", "x").ok);
  assert.ok(addAlias(V, "model.xgboost", "xgboost").ok); // already means that → no-op
});

test("scan finds the standard terms mentioned in free text (EN + FR)", () => {
  const ids = V.mentioned("Predict customer churn with XGBoost on AWS, data in Snowflake and CSV files");
  for (const x of ["usecase.churn-prediction", "model.xgboost", "cloud.aws", "platform.snowflake", "concept.csv"]) assert.ok(ids.has(x), x);
  const fr = V.mentioned("Déployer sur Google Cloud avec Docker, conforme au RGPD, prévision de la demande");
  for (const x of ["cloud.gcp", "devops.docker", "regulation.gdpr", "usecase.demand-forecasting"]) assert.ok(fr.has(x), x);
  assert.ok(V.mentioned("we use xgboost", true).has("method.gradient-boosting")); // broader term via lineage
  assert.ok(!V.mentioned("Go-to-market in the R&D team").has("language.go"));
});

test("terms carry provider / use case / source metadata used by the advisor", () => {
  assert.equal(V.get("platform.aws-ecs-fargate")?.provider, "aws");
  assert.equal(V.get("usecase.churn-prediction")?.useCase, "tabular_ml");
  assert.equal(V.get("system.sharepoint")?.source, true);
  assert.deepEqual(V.lineage("model.xgboost").map((t) => t.id), ["model.xgboost", "method.gradient-boosting", "concept.predictive-modeling", "concept.machine-learning"]);
  assert.deepEqual(V.lineage("model.prophet").map((t) => t.label), ["Prophet", "Time series forecasting", "Machine learning"]); // same chain as the real-world graph
  assert.deepEqual(V.lineage("devops.docker").map((t) => t.label), ["Docker", "MLOps"]);
});

test("imported custom data is validated", () => {
  const good = { terms: [{ id: "custom.foo", label: "Foo", type: "tool", domain: "dom-ops", aliases: ["foo bar"] }], aliases: { "model.xgboost": ["xgb"] } };
  assert.ok(parseCustomData(good));
  assert.equal(parseCustomData({ ...good, terms: [{ ...good.terms[0], id: "model.hack" }] }), null); // can't overwrite shipped ids
  assert.equal(parseCustomData({ ...good, terms: [{ ...good.terms[0], type: "weird" }] }), null);
  assert.equal(parseCustomData({ terms: "x", aliases: {} }), null);
  assert.equal(parseCustomData(null), null);
});
