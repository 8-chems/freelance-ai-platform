import type { GraphFact } from "../types";
import { type MatchRow, parseMatchRows, parseTriples } from "./csv";
import { CLIENT_X_CSV } from "./data/clientX";
import { EXPERT_A_CSV } from "./data/expertA";
import { MATCH_EXPLANATIONS_CSV } from "./data/matchExplanations";
import { RULES_CSV } from "./data/rules";
import { type SkillEconomics, type TaskEconomics, clientTaskEconomics, skillEconomics } from "./economics";
import { indexTriples, withInference } from "./engine";
import { type MatchResult, importMatchRows, matchCandidate, rank } from "./match";
import { type RuleDef, type Triple } from "./types";
import { type ClientView, type FreelancerView, clientView, freelancerView } from "./views";
import { parseRules } from "./csv";

export type Knowledge = {
  source: "example" | "live";
  client: Triple[];
  freelancer: Triple[];
  clientView: ClientView | null;
  freelancerView: FreelancerView | null;
  tasks: TaskEconomics[];
  skills: Map<string, SkillEconomics>;
  /** every candidate, best first (eliminated last) */
  ranking: MatchResult[];
  /** the freelancer of this graph, scored by rules M1–M7 */
  own: MatchResult | null;
  index: Map<string, Triple>;
};

export const RULES: RuleDef[] = parseRules(RULES_CSV);

/** Runs every rule on the asserted facts and derives the views the UI needs. */
export function buildKnowledge(
  clientAsserted: Triple[],
  freelancerAsserted: Triple[],
  source: Knowledge["source"],
  published: MatchResult[] = [],
  opts: { today?: string } = {},
): Knowledge {
  const client = withInference(clientAsserted, "client");
  const freelancer = withInference(freelancerAsserted, "freelancer");
  const cv = clientView(client);
  const fv = freelancerView(freelancer);
  const own = cv && fv ? matchCandidate(cv, fv, opts) : null;
  const others = published.filter((p) => !own || p.candidate !== own.candidate);
  return {
    source,
    client,
    freelancer,
    clientView: cv,
    freelancerView: fv,
    tasks: cv && fv ? clientTaskEconomics(cv, fv) : [],
    skills: fv ? skillEconomics(fv) : new Map(),
    ranking: rank([...(own ? [own] : []), ...others]),
    own,
    index: indexTriples([...client, ...freelancer]),
  };
}

const onlyAsserted = (csv: string) => parseTriples(csv).filter((t) => t.status === "asserted");

/** The real-world example: Client X (retail demand forecast) and Expert A, with the published results of Experts B and C. */
export function exampleKnowledge(): Knowledge {
  const published = importMatchRows(parseMatchRows(MATCH_EXPLANATIONS_CSV)).filter((r) => r.candidate !== "Expert A");
  return buildKnowledge(onlyAsserted(CLIENT_X_CSV), onlyAsserted(EXPERT_A_CSV), "example", published);
}

const LEVEL_WORD: Record<number, string> = { 1: "beginner", 2: "basic", 3: "intermediate", 4: "advanced", 5: "expert" };

/**
 * Skills of the knowledge graph as graph facts, so inherited skills (F1) and the example's skills show up as nodes.
 * `only: "inferred"` adds just the inherited ones to a live CV; `"all"` replaces the CV (real-world example).
 */
export function factsFromKnowledge(k: Knowledge, only: "inferred" | "all"): GraphFact[] {
  return (k.freelancerView?.skills ?? [])
    .filter((s) => only === "all" || s.origin === "inferred")
    .map((s) => ({
      id: `kg-${s.origin}-${s.skill}`,
      predicate: "HAS_SKILL",
      objectId: s.skill,
      ...(s.origin === "inferred" ? { level: "inherited (F1)" } : s.level ? { level: LEVEL_WORD[s.level] ?? String(s.level) } : {}),
      ...(s.years ? { yearsUsed: s.years } : {}),
      extractionConfidence: 1,
      source: { quote: s.origin === "inferred" ? (s.via ?? "") : "" },
    })) as GraphFact[];
}

export type { MatchRow };
