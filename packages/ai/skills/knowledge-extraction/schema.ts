import { Fact } from "@freelance/ontology";
import { z } from "zod";

export const ExtractionInput = z.object({
  chunk: z.string(),
  section: z.enum(["experience", "education", "projects", "other"]),
});
/** The model can only PROPOSE facts; it never writes to G1. */
export const FactCandidate = Fact.pick({
  subjectId: true,
  predicate: true,
  objectId: true,
  level: true,
  yearsUsed: true,
  lastUsed: true,
  extractionConfidence: true,
}).extend({ quote: z.string() });
export const ExtractionOutput = z.object({ facts: z.array(FactCandidate) });
