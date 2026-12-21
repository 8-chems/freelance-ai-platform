import { z } from "zod";

export const DiscoveryProfile = z.object({
  objectives: z.array(z.string()).describe("Business objectives extracted from client brief"),
  kpis: z.array(z.string()).describe("Target KPIs or success metrics"),
  deadline: z.string().nullable().describe("Timeline or deadline constraint if stated"),
  budget: z.string().nullable().describe("Budget constraint if stated"),
  dataType: z.string().nullable().describe("Type of data (tabular, text/PDF, time-series, etc.)"),
  dataQualityOrAmount: z
    .string()
    .nullable()
    .describe("Volume, cleanliness, or availability of data"),
  preferredModelsOrTools: z
    .array(z.string())
    .describe("Required or preferred models, clouds, or tools"),
  validationRequirements: z
    .array(z.string())
    .describe("Compliance, GDPR, accuracy, or human-review gates"),
});

export const DiscoveryAnalysisOutput = z.object({
  profile: DiscoveryProfile,
  contextUpdates: z.object({
    business_goal: z.string().nullable(),
    has_data: z
      .boolean()
      .nullable()
      .describe("True if client states data exists; false if must be collected; null if unclear"),
    contains_personal_data: z.boolean().nullable(),
    uses_llm: z
      .boolean()
      .nullable()
      .describe("True if generative AI/LLM/RAG is needed; false for classic ML; null if unclear"),
  }),
  recommendedEntryNode: z
    .string()
    .describe(
      "Best starting node in the methodology graph based on client's current state (e.g. 'problem_framing' for new projects, 'data_audit' if problem framed & data ready, 'modeling' if data is clean and goal is model performance improvement)",
    ),
  reasoning: z
    .string()
    .describe("Brief explanation of why this entry node and path fit the client brief"),
  nextQuestion: z
    .object({
      question: z
        .string()
        .describe(
          "One smart, non-redundant question tailored to what is still missing (data type/quality, KPIs, budget, deadline, preferred models/tools, validation, or skill/availability alignment)",
        ),
      category: z.enum([
        "data",
        "kpis_objectives",
        "budget_timeline",
        "models_tools",
        "validation",
        "skills_availability",
      ]),
      suggestedReplies: z.array(z.string()).min(2).max(4),
    })
    .nullable()
    .describe(
      "Null only if all key dimensions (data, KPIs, timeline/budget, tech/models, validation) are already clear",
    ),
});

export type DiscoveryProfile = z.infer<typeof DiscoveryProfile>;
export type DiscoveryAnalysisOutput = z.infer<typeof DiscoveryAnalysisOutput>;
