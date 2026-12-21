# Standard vocabulary

One list of skills, tools, models, platforms, regulations and use cases — reused by the graphs, the plan advisor
and the Jira backlog. **Do not invent a label when an existing term can express it.**

## How a label is resolved (`vocabulary.ts`)
1. exact label or alias — English and French, accent/case/punctuation-insensitive, versions and "&/and/et" ignored
2. spacing / hyphen variants ("XG Boost", "scikit learn")
3. a term inside a longer phrase ("Python scripting for ETL")
4. a small typo ("Tensorflw")

Only if all four fail is a **new term** proposed. A reviewer then either
* **maps** it to an existing term (stored as an alias, so it is never proposed again), or
* **adds** it as a custom term — refused automatically when an existing term (or alias) already matches.

Custom terms/aliases live in the browser (localStorage) and can be exported/imported as JSON.

## Adding a term to the shipped vocabulary (`base.json`)
Promote reviewed custom terms by copying them into `base.json`:

```json
{ "id": "tool.great-expectations", "label": "Great Expectations", "type": "tool", "domain": "dom-de",
  "aliases": ["gx", "great expectations data tests"], "broader": "method.data-quality" }
```

* `id` = `<type>.<slug>`; unique and **stable** (never rename — graphs and Jira labels refer to it)
* `label` = the one canonical display name; put every other spelling (EN/FR, abbreviations) in `aliases`
* `domain` ∈ `dom-ml | dom-llm | dom-de | dom-ops | dom-gov | dom-other`
* optional: `broader` (more general term), `provider` (`aws|gcp|azure|eu|onprem`), `useCase` (advisor use case), `source: true` (a system where client data lives)

`pnpm test` enforces: unique ids, **no alias claimed by two terms**, valid `broader` references, no cycles, valid types/domains.

## Standard predicates
`HAS_SKILL`, `USES_TOOL`, `WORKED_ON`, `CAN_PROVIDE_SERVICE` (see `STANDARD_PREDICATES`). Anything else the extraction
produces is flagged "non-standard predicate" in the review panel.

## Server side
The extraction (`ingest_cv_facts`) is done by the backend, which can still emit its own labels. The UI therefore
normalizes every label through this vocabulary. To stop the backend inventing labels at the source, make
`@freelance/ontology` load `base.json` and give the extraction prompt the list of canonical `label`s to choose from.
