import { z } from "zod";

export const Fact = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  subjectId: z.string(),
  predicate: z.enum([
    "HAS_SKILL",
    "WORKED_ON",
    "USED_TECHNOLOGY",
    "CAN_PROVIDE_SERVICE",
    "HAS_CERTIFICATION",
  ]),
  objectId: z.string(),
  level: z.enum(["novice", "working", "proficient", "expert"]).optional(),
  yearsUsed: z.number().optional(),
  lastUsed: z.string().optional(),
  source: z.object({ documentId: z.string().uuid().optional(), quote: z.string().optional() }),
  extractionConfidence: z.number().min(0).max(1),
  verification: z.enum(["self_reported", "confirmed", "evidenced"]),
  validFrom: z.string(),
  validTo: z.string().nullable(),
});
export type Fact = z.infer<typeof Fact>;

export const MethodNode = z.object({
  id: z.string(),
  name: z.string(),
  category: z.enum([
    "discovery",
    "assessment",
    "decision",
    "development",
    "validation",
    "integration",
    "deployment",
    "documentation",
    "milestone",
    "terminal",
  ]),
  requiredInputs: z.array(z.string()),
  questions: z.array(z.object({ field: z.string(), text: z.string(), required: z.boolean() })),
  requiredSkills: z.array(z.string()),
  hours: z.object({ min: z.number(), likely: z.number(), max: z.number() }),
  optional: z.boolean().default(false),
  maxVisits: z.number().default(1),
});
export type MethodNode = z.infer<typeof MethodNode>;

export const Transition = z.object({
  id: z.string(),
  from: z.string(),
  to: z.string(),
  when: z.unknown(),
  priority: z.number().default(0),
  kind: z.enum(["sequence", "alternative", "loop", "parallel_split", "join"]),
});
export type Transition = z.infer<typeof Transition>;

export const MethodologyGraph = z.object({
  nodes: z.array(MethodNode),
  transitions: z.array(Transition),
});
export type MethodologyGraph = z.infer<typeof MethodologyGraph>;

/** ProjectContext (G3): every field is { value, status, source, confidence, updatedAt }. Never force a value. */
export const ContextField = z.object({
  value: z.unknown().optional(),
  status: z.enum(["known", "unknown", "not_applicable", "later"]),
  source: z.string().optional(),
  confidence: z.number().min(0).max(1).optional(),
  updatedAt: z.string(),
});
export type ContextField = z.infer<typeof ContextField>;
export const ProjectContext = z.record(z.string(), ContextField);
export type ProjectContext = z.infer<typeof ProjectContext>;

/** Money: integer cents + currency. Dates: ISO 8601 UTC. */
export const Money = z.object({ currency: z.string().length(3), cents: z.number().int() });
export type Money = z.infer<typeof Money>;

export const CapabilityStatus = z.enum(["independent", "upskill", "collaborate", "unsupported"]);
export type CapabilityStatus = z.infer<typeof CapabilityStatus>;
