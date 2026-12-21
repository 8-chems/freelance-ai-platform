import { z } from "zod";

export const ProposalNarrativeOutput = z.object({
  executiveSummary: z
    .string()
    .describe("2-3 sentence client-facing summary of the goal and proposed solution"),
  approachNarrative: z
    .string()
    .describe("Concise explanation of the technical approach, models/tools, and validation"),
  phaseBlocks: z.array(
    z.object({
      nodeId: z.string(),
      title: z.string(),
      deliverable: z.string().describe("Concrete deliverable produced in this phase"),
    }),
  ),
  assumptionsAndRisks: z.array(z.string()).min(2).max(4),
  nextSteps: z.array(z.string()).min(2).max(3),
});

export type ProposalNarrativeOutput = z.infer<typeof ProposalNarrativeOutput>;
