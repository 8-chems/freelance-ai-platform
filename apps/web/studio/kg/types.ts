export type TripleStatus = "asserted" | "inferred";

/** One edge of a knowledge graph, with its provenance when it was inferred. */
export type Triple = {
  subject: string;
  predicate: string;
  object: string;
  status: TripleStatus;
  /** rule id (R1…R7, F1…F7) that produced an inferred triple */
  rule: string;
  /** the triples (as "S P O" text) or conditions this one was derived from */
  premises: string[];
  explanation: string;
  props: Record<string, string>;
};

export const tripleKey = (t: Pick<Triple, "subject" | "predicate" | "object">) => `${t.subject} ${t.predicate} ${t.object}`;

export type RuleDef = { rule: string; graph: "client" | "freelancer" | "matching"; name: string; if: string; then: string };
