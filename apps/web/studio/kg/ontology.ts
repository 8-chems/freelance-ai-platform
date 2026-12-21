/**
 * Benchmark knowledge used by the rules: how a project type decomposes into tasks, which skill each
 * task needs, and how many hours each task typically takes. The numbers are calibrated so that the
 * real-world example (kg_client.csv) yields exactly its published result (38–188 h, 3,230–15,980 EUR at 85 EUR/h).
 */
export type TaskDef = { name: string; skill: string; hours: [number, number] };

/** canonical order = the order tasks are listed in the real-world data */
export const TASKS: TaskDef[] = [
  { name: "Data audit", skill: "Data profiling", hours: [4, 20] },
  { name: "Data collection and cleaning", skill: "Data engineering", hours: [6, 30] },
  { name: "Modeling and experiments", skill: "Machine learning", hours: [8, 40] },
  { name: "Evaluation", skill: "Model validation", hours: [4, 20] },
  { name: "Integration", skill: "API integration", hours: [8, 40] },
  { name: "Deployment", skill: "MLOps", hours: [4, 20] },
  { name: "Handover and docs", skill: "Technical writing", hours: [2, 10] },
  { name: "Privacy review", skill: "Data protection", hours: [2, 8] },
];
export const TASK_BY_NAME = new Map(TASKS.map((t) => [t.name, t]));

export type ProjectTypeDef = { name: string; coreTasks: string[]; coreSkill: string };

const CORE = ["Data audit", "Modeling and experiments", "Evaluation", "Deployment", "Handover and docs"];
export const PROJECT_TYPES: ProjectTypeDef[] = [
  { name: "Forecasting project", coreTasks: CORE, coreSkill: "Time series forecasting" },
  { name: "Classification project", coreTasks: CORE, coreSkill: "Predictive modeling" },
  { name: "Assistant (RAG) project", coreTasks: CORE, coreSkill: "Retrieval-augmented generation (RAG)" },
  { name: "Document extraction project", coreTasks: CORE, coreSkill: "Natural language processing" },
  { name: "Computer vision project", coreTasks: CORE, coreSkill: "Computer vision" },
  { name: "Dashboard project", coreTasks: ["Data audit", "Evaluation", "Deployment", "Handover and docs"], coreSkill: "Data visualization" },
];
export const PROJECT_TYPE_BY_NAME = new Map(PROJECT_TYPES.map((p) => [p.name, p]));

/** advisor use case → project type of the knowledge graph */
export const PROJECT_TYPE_OF_USE_CASE: Record<string, string> = {
  forecasting: "Forecasting project",
  tabular_ml: "Classification project",
  genai_rag: "Assistant (RAG) project",
  doc_intelligence: "Document extraction project",
  vision: "Computer vision project",
  analytics_bi: "Dashboard project",
};

export const BENCHMARK_RATE = { amount: 85, currency: "EUR" } as const;
export const RATING_PROVEN = 4.5;
export const MATCH_WEIGHTS = { skills: 0.4, price: 0.2, schedule: 0.15, experience: 0.15, reputation: 0.1 } as const;
