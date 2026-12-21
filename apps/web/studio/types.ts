export type GraphFact = {
  id: string;
  predicate: string;
  objectId: string;
  level?: string;
  yearsUsed?: number;
  source: { quote?: string };
  extractionConfidence: number;
};

export type MethodNode = {
  id: string;
  name: string;
  category: string;
  requiredSkills: string[];
  hours: { min: number; likely: number; max: number };
};

export type Transition = {
  id: string;
  from: string;
  to: string;
  when: unknown;
  kind: string;
};

export type MethodologyGraph = {
  nodes: MethodNode[];
  transitions: Transition[];
};

export type ClientProfile = {
  objectives: string[];
  kpis: string[];
  deadline: string | null;
  budget: string | null;
  dataType: string | null;
  dataQualityOrAmount: string | null;
  preferredModelsOrTools: string[];
  validationRequirements: string[];
};

export type AiNextQuestion = {
  question: string;
  category: string;
  suggestedReplies: string[];
};

export type PlanResult = {
  profile?: ClientProfile;
  reasoning?: string;
  entryNode: string | null;
  planNodes: MethodNode[];
  capabilityReport: Record<string, { skill: string; status: string }[]>;
  inferredContext: Record<string, unknown>;
  reachedTerminal: boolean;
  blockedAtNodeId: string | null;
  nextQuestion: AiNextQuestion | null;
  usedAi?: boolean;
};

export const CAP_COLOR: Record<string, string> = {
  independent: "#10b981",
  upskill: "#f59e0b",
  collaborate: "#38bdf8",
  unsupported: "#ef4444",
};
