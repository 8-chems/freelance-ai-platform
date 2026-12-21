# Knowledge graph (rules R1–R7, F1–F7, M1–M7)

`data/*.ts` are verbatim copies of the real-world CSV files (Client X, Expert A, the rules, the published match explanations).

| file | role |
|---|---|
| `csv.ts` | RFC-4180 parser, `properties` parser (`covers=A;B;C`), triples / rules / match rows |
| `ontology.ts` | benchmark knowledge: project type → tasks, task → skill, hours per task, benchmark rate, weights |
| `engine.ts` | derives every **inferred** triple (with rule, premises, explanation) from the **asserted** ones; `derive()` builds the "Why?" tree |
| `views.ts` | read models (`ClientView`, `FreelancerView`) built from asserted + inferred triples |
| `economics.ts` | **rate** and **achievement period** per task and per skill (rate card ÷ capacity, inherited through the skill hierarchy) |
| `match.ts` | M1–M7: gate, skills, price (package vs per-task), schedule, experience, reputation, weighted score |
| `adapters.ts` | turns a live session (CV facts, brief, rate settings) into the same asserted triples |
| `index.ts` | `buildKnowledge()` and `exampleKnowledge()` |

## Why you can trust it
`engine.test.ts` / `match.test.ts` run the rules on the **asserted** triples only and require the result to equal the published
CSV exactly: all 22 + 19 inferred triples (rule, premises, explanation, order) and Expert A's score (0.9) criterion by criterion.

## Changing the benchmarks
Edit `TASKS` / `PROJECT_TYPES` in `ontology.ts`. The hour ranges are calibrated so that Client X still totals 38–188 h and
3,230–15,980 EUR — the golden tests fail if you break that, which is the signal to re-check the published data.

## Rate and achievement period
* **rate** of a skill = hours-weighted hourly rate of the tasks that need that skill *or a broader one* (Prophet → Time series
  forecasting → Machine learning → "Modeling and experiments" at 90 EUR/h). Fixed prices are shown as an hourly equivalent.
* **achievement period** = the same tasks' hour range ÷ the freelancer's capacity (max hours − committed hours), in weeks.
* a task with no price in the rate card uses the benchmark rate and is flagged (`*`).
