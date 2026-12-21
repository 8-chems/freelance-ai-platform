import { randomUUID } from "node:crypto";
import {
  type ClientLlmConfig,
  type DiscoveryTurn,
  type ProposalNarrativeOutput,
  analyzeProjectDiscovery,
  answerWithCitations,
  extractKnowledge,
  generateProposalNarrative,
  mergeLlmEnv,
} from "@freelance/ai";
import { estimatePath } from "@freelance/estimation";
import {
  type CapabilityReport,
  explorePaths,
  matchCapabilities,
  missingFields,
  nextNodes,
  resolveEntryPoints,
  validateGraph,
} from "@freelance/graph-engine";
import type { Fact, MethodNode, MethodologyGraph } from "@freelance/ontology";
import { DEFAULT_METHODOLOGY_GRAPH } from "./default-graph";

// Application services (use cases). The ONLY layer that calls db + ai + engine together.
// Services take tenantId from the authenticated context, never from model output or request bodies.
export type TenantContext = {
  tenantId: string;
  userId?: string;
  llm?: ClientLlmConfig;
};

function runtimeEnv(ctx: TenantContext) {
  return mergeLlmEnv(process.env, ctx.llm);
}

/** Extract structured, citable Fact candidates from raw CV text. */
export async function ingestCvFacts(
  ctx: TenantContext,
  input: {
    cvText: string;
    section?: "experience" | "education" | "projects" | "other";
    documentId?: string;
  },
) {
  const result = await extractKnowledge(
    { chunk: input.cvText, section: input.section ?? "experience" },
    runtimeEnv(ctx),
  );
  const now = new Date().toISOString();
  const facts: Fact[] = result.facts.map((c) => ({
    id: randomUUID(),
    tenantId: ctx.tenantId,
    subjectId: c.subjectId,
    predicate: c.predicate,
    objectId: c.objectId,
    level: c.level,
    yearsUsed: c.yearsUsed,
    lastUsed: c.lastUsed,
    source: { documentId: input.documentId, quote: c.quote },
    extractionConfidence: c.extractionConfidence,
    verification: "self_reported",
    validFrom: now,
    validTo: null,
  }));
  return { facts, usage: result.usage };
}

/** Grounded Q&A over the freelancer's CV facts with verified [fact:<uuid>] citations. */
export async function queryFreelancerProfile(
  ctx: TenantContext,
  input: { question: string; facts: Fact[] },
) {
  return answerWithCitations(input.question, input.facts, runtimeEnv(ctx));
}

const SKILL_ALIASES: Record<string, string[]> = {
  "data-science": [
    "python",
    "pandas",
    "numpy",
    "prophet",
    "churn",
    "forecasting",
    "time series",
    "scoring",
    "analytics",
    "statistics",
    "data science",
    "data profiling",
    "technical writing",
  ],
  "machine-learning": [
    "xgboost",
    "lightgbm",
    "pytorch",
    "scikit-learn",
    "prophet",
    "time series forecasting",
    "predictive modeling",
    "model validation",
    "ml",
    "rag",
    "llm",
    "langgraph",
    "gemini",
    "openai",
    "machine learning",
  ],
  "data-engineering": [
    "spark",
    "dbt",
    "snowflake",
    "postgresql",
    "pgvector",
    "etl",
    "sql",
    "pandas",
    "pipeline",
    "data engineering",
    "data profiling",
  ],
  "data-governance": [
    "gdpr",
    "pii",
    "rls",
    "row-level security",
    "eu ai act",
    "compliance",
    "privacy",
    "governance",
    "data protection",
  ],
  backend: [
    "api",
    "rest",
    "typescript",
    "node",
    "fastapi",
    "api integration",
    "rds",
    "s3",
    "postgresql",
    "backend",
  ],
  mlops: ["aws", "ecs", "docker", "ci/cd", "kubernetes", "mlops", "fargate", "deployment"],
};

function expandFactsForMatching(facts: Fact[]): Fact[] {
  const expanded = [...facts];
  const seen = new Set(facts.map((f) => f.objectId.toLowerCase()));
  for (const f of facts) {
    const text = `${f.objectId} ${f.source?.quote ?? ""}`.toLowerCase();
    for (const [canonical, keywords] of Object.entries(SKILL_ALIASES)) {
      if (!seen.has(canonical) && keywords.some((kw) => text.includes(kw))) {
        seen.add(canonical);
        expanded.push({
          ...f,
          predicate: "HAS_SKILL",
          objectId: canonical,
          level: f.level ?? "proficient",
        });
      }
    }
  }
  return expanded;
}

/** Extract explicit signals from a realistic Cahier des Charges without guessing ambiguous fields. */
export function inferContextFromCahier(text?: string): Record<string, unknown> {
  if (!text) return {};
  const lower = text.toLowerCase();
  const inferred: Record<string, unknown> = {
    business_goal: text.split("\n")[0]?.slice(0, 140) || text.slice(0, 140),
  };

  if (
    /\b(no labeled dataset|no clean data|no unified warehouse|must first be collected|greenfield|fragmented)\b/.test(
      lower,
    )
  ) {
    inferred.has_data = false;
  } else if (
    /\b(existing data|cleaned snowflake|years of|policy documents in sharepoint|historical tables)\b/.test(
      lower,
    )
  ) {
    inferred.has_data = true;
  }

  if (/\b(no llm|no generative llm|classical time-series|gradient boosting only)\b/.test(lower)) {
    inferred.uses_llm = false;
  } else if (
    /\b(rag|llm|generative ai|genai|ai assistant|triage|extraction assistant)\b/.test(lower)
  ) {
    inferred.uses_llm = true;
  }

  if (/\b(gdpr|pii|personal data|employee|patient|hipaa)\b/.test(lower)) {
    inferred.contains_personal_data = true;
  }

  const stackMatches = [
    "snowflake",
    "aws",
    "postgresql",
    "pgvector",
    "hubspot",
    "sap",
    "sharepoint",
  ].filter((s) => lower.includes(s));
  if (stackMatches.length > 0) {
    inferred.preferred_tech_stack = stackMatches.join(", ");
  }

  return inferred;
}

/** Return the built-in methodology graph (nodes + transitions). */
export function getMethodologyGraph(): MethodologyGraph {
  return DEFAULT_METHODOLOGY_GRAPH;
}

/** Build a methodology-driven plan of work from client requirements ("cahier des charges"). */
export function planProjectFromRequirements(
  _ctx: TenantContext,
  input: {
    requirementsText?: string;
    context?: Record<string, unknown>;
    facts?: Fact[];
    graph?: MethodologyGraph;
    collaboratorSkills?: string[];
    availability?: { hoursPerWeek?: number; targetWeeks?: number };
  },
) {
  const graph = input.graph ?? DEFAULT_METHODOLOGY_GRAPH;
  const issues = validateGraph(graph);
  const errors = issues.filter((i) => i.level === "error");
  if (errors.length > 0) {
    throw new Error(`Invalid methodology graph: ${errors.map((e) => e.message).join("; ")}`);
  }

  const inferredFromText = inferContextFromCahier(input.requirementsText);
  const context: Record<string, unknown> = {
    ...inferredFromText,
    ...(input.context ?? {}),
  };

  const candidates = resolveEntryPoints(graph, context);
  const entry = candidates.find((c) => c.eligible)?.nodeId ?? candidates[0]?.nodeId;
  if (!entry) {
    return {
      entryNode: null,
      candidates,
      planNodes: [] as MethodNode[],
      capabilityReport: {} as CapabilityReport,
      missingQuestions: [] as { field: string; reason: string; text: string; category: string }[],
      nextQuestion: null as {
        field: string;
        reason: string;
        text: string;
        category: string;
      } | null,
      inferredContext: context,
      reachedTerminal: false,
      blockedAtNodeId: null as string | null,
    };
  }

  const paths = explorePaths(graph, entry, context, { maxPaths: 5 });
  let chosenPathIds: string[];
  const reachedTerminal = paths.length > 0;
  if (reachedTerminal) {
    chosenPathIds = paths[0] as string[];
  } else {
    chosenPathIds = [entry];
    const visits: Record<string, number> = { [entry]: 1 };
    for (let step = 0; step < 30; step++) {
      const cur = chosenPathIds[chosenPathIds.length - 1] as string;
      const next = nextNodes(graph, { current: cur, visits }, context)[0];
      if (!next) break;
      chosenPathIds.push(next);
      visits[next] = (visits[next] ?? 0) + 1;
    }
  }

  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
  const planNodes = chosenPathIds
    .map((id) => nodeById.get(id))
    .filter((n): n is MethodNode => Boolean(n));

  const lastNodeId = chosenPathIds[chosenPathIds.length - 1] ?? entry;
  const questionTextByField = new Map<string, string>([
    ["uses_llm", "Does this project require an LLM / generative AI component?"],
    ["has_data", "Do you already have accessible historical data for this project?"],
    ["contains_personal_data", "Does the dataset contain personal or regulated data (GDPR/PII)?"],
    ["business_goal", "What primary business outcome & ROI are you targeting?"],
  ]);
  for (const n of graph.nodes) {
    for (const q of n.questions) {
      questionTextByField.set(q.field, q.text);
    }
  }

  const seenFields = new Set<string>();
  const missingQuestions: { field: string; reason: string; text: string; category: string }[] = [];
  // Prioritize the current frontier node first, then earlier nodes
  for (const nid of [...chosenPathIds].reverse()) {
    for (const mf of missingFields(graph, { current: nid, visits: { [nid]: 1 } }, context)) {
      if (!seenFields.has(mf.field)) {
        seenFields.add(mf.field);
        missingQuestions.push({
          ...mf,
          category: mf.reason === "condition" ? "graph_branch" : "user_needs",
          text: questionTextByField.get(mf.field) ?? `Provide value for ${mf.field}`,
        });
      }
    }
  }

  const capabilityReport = matchCapabilities(
    graph,
    chosenPathIds,
    expandFactsForMatching(input.facts ?? []),
    input.collaboratorSkills ?? [],
  );

  // Add freelancer skill-gap & availability discovery questions if relevant
  const skillGaps = Object.entries(capabilityReport).flatMap(([nid, items]) =>
    items
      .filter((i) => i.status === "unsupported" || i.status === "collaborate")
      .map((i) => ({ nodeId: nid, skill: i.skill })),
  );
  if (skillGaps.length > 0 && context.collaborator_preference === undefined) {
    const firstGap = skillGaps[0];
    missingQuestions.push({
      field: "collaborator_preference",
      reason: "freelance_skills",
      category: "freelance_skills",
      text: `The "${firstGap?.nodeId}" phase requires "${firstGap?.skill}", which isn't evidenced in the CV yet. Will your internal team handle it or should the freelancer bring a partner?`,
    });
  }

  if (
    input.availability?.hoursPerWeek === undefined &&
    context.availability_hours_per_week === undefined
  ) {
    missingQuestions.push({
      field: "availability_hours_per_week",
      reason: "availability",
      category: "availability",
      text: "What weekly pace fits your timeline (e.g. 15h/week part-time, 30h/week standard, 40h/week sprint)?",
    });
  }

  return {
    entryNode: entry,
    candidates,
    planNodes,
    capabilityReport,
    missingQuestions,
    nextQuestion: missingQuestions[0] ?? null,
    inferredContext: context,
    reachedTerminal,
    blockedAtNodeId: reachedTerminal ? null : lastNodeId,
  };
}

/** Compute deterministic PERT / Monte Carlo effort and integer-cent price estimates. */
export function estimateProjectPlan(
  _ctx: TenantContext,
  input: {
    nodeIds?: string[];
    graph?: MethodologyGraph;
    defaultHourlyRateCents?: number;
    ratesBySkillCents?: Record<string, number>;
    currency?: string;
    hoursPerWeek?: number;
    clientReviewDays?: number;
    riskAllowancePct?: number;
    externalCostsCents?: number;
  },
) {
  const graph = input.graph ?? DEFAULT_METHODOLOGY_GRAPH;
  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
  const nodes =
    input.nodeIds && input.nodeIds.length > 0
      ? input.nodeIds.map((id) => nodeById.get(id)).filter((n): n is MethodNode => Boolean(n))
      : graph.nodes.filter((n) => n.category !== "terminal");

  const defaultRate = input.defaultHourlyRateCents ?? 10000;
  return estimatePath(nodes, {
    rates: { default: defaultRate, ...(input.ratesBySkillCents ?? {}) },
    availability: {
      hoursPerWeek: input.hoursPerWeek ?? 30,
      clientReviewDays: input.clientReviewDays ?? 1,
    },
    currency: input.currency ?? "EUR",
    riskPolicy: { allowancePct: input.riskAllowancePct ?? 15 },
    externalCosts: input.externalCostsCents ?? 0,
  });
}

/**
 * Intelligent, LLM-driven project discovery: extracts client requirements (objectives, KPIs, budget,
 * deadline, data type/quality, preferred models/tools, validation), jumps to the appropriate node
 * in the methodology graph, and generates the next contextual discovery question.
 */
export async function discoverProjectWithAi(
  ctx: TenantContext,
  input: {
    cahierText: string;
    facts?: Fact[];
    history?: DiscoveryTurn[];
    context?: Record<string, unknown>;
    availabilitySummary?: string;
    hoursPerWeek?: number;
    defaultHourlyRateCents?: number;
    currency?: string;
    graph?: MethodologyGraph;
  },
) {
  const graph = input.graph ?? DEFAULT_METHODOLOGY_GRAPH;
  const facts = input.facts ?? [];
  const env = runtimeEnv(ctx);

  let analysis: Awaited<ReturnType<typeof analyzeProjectDiscovery>> | null = null;
  try {
    analysis = await analyzeProjectDiscovery(
      {
        cahierText: input.cahierText,
        graph,
        facts,
        history: input.history ?? [],
        availabilitySummary: input.availabilitySummary,
      },
      env,
    );
  } catch {
    analysis = null;
  }

  const fallbackCtx = inferContextFromCahier(input.cahierText);
  const llmCtx: Record<string, unknown> = {};
  if (analysis) {
    if (analysis.contextUpdates.business_goal) {
      llmCtx.business_goal = analysis.contextUpdates.business_goal;
    }
    if (analysis.contextUpdates.has_data !== null) {
      llmCtx.has_data = analysis.contextUpdates.has_data;
    }
    if (analysis.contextUpdates.contains_personal_data !== null) {
      llmCtx.contains_personal_data = analysis.contextUpdates.contains_personal_data;
    }
    if (analysis.contextUpdates.uses_llm !== null) {
      llmCtx.uses_llm = analysis.contextUpdates.uses_llm;
    }
  }

  const mergedContext: Record<string, unknown> = {
    ...(analysis ? llmCtx : fallbackCtx),
    ...(input.context ?? {}),
  };

  const entryScores = analysis?.recommendedEntryNode ? { [analysis.recommendedEntryNode]: 10 } : {};
  const candidates = resolveEntryPoints(graph, mergedContext, entryScores);
  const entry =
    candidates.find((c) => c.eligible)?.nodeId ?? candidates[0]?.nodeId ?? "problem_framing";

  const paths = explorePaths(graph, entry, mergedContext, { maxPaths: 5 });
  const reachedTerminal = paths.length > 0;
  let chosenPathIds: string[];
  if (reachedTerminal) {
    chosenPathIds = paths[0] as string[];
  } else {
    chosenPathIds = [entry];
    const visits: Record<string, number> = { [entry]: 1 };
    for (let step = 0; step < 30; step++) {
      const cur = chosenPathIds[chosenPathIds.length - 1] as string;
      const next = nextNodes(graph, { current: cur, visits }, mergedContext)[0];
      if (!next) break;
      chosenPathIds.push(next);
      visits[next] = (visits[next] ?? 0) + 1;
    }
  }

  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
  const planNodes = chosenPathIds
    .map((id) => nodeById.get(id))
    .filter((n): n is MethodNode => Boolean(n));

  const capabilityReport = matchCapabilities(graph, chosenPathIds, expandFactsForMatching(facts));

  const estimate = estimateProjectPlan(ctx, {
    nodeIds: planNodes.map((n) => n.id),
    graph,
    defaultHourlyRateCents: input.defaultHourlyRateCents ?? 10000,
    hoursPerWeek: input.hoursPerWeek ?? 30,
    currency: input.currency ?? "EUR",
  });

  const lastNodeId = chosenPathIds[chosenPathIds.length - 1] ?? entry;

  return {
    profile: analysis?.profile ?? {
      objectives: [input.cahierText.split("\n")[0] ?? "Project delivery"],
      kpis: [],
      deadline: null,
      budget: null,
      dataType: null,
      dataQualityOrAmount: null,
      preferredModelsOrTools: [],
      validationRequirements: [],
    },
    reasoning:
      analysis?.reasoning ??
      "Analyzed brief signals to determine initial project state (add LLM key for full AI reasoning).",
    entryNode: entry,
    planNodes,
    capabilityReport,
    inferredContext: mergedContext,
    reachedTerminal,
    blockedAtNodeId: reachedTerminal ? null : lastNodeId,
    nextQuestion: analysis?.nextQuestion ?? null,
    estimate,
    usedAi: analysis !== null,
  };
}

/** Combine grounded CV citations, methodology plan of work, and PERT/Monte Carlo estimate. */
export async function generateClientPitch(
  ctx: TenantContext,
  input: {
    clientGoal: string;
    facts: Fact[];
    context?: Record<string, unknown>;
    defaultHourlyRateCents?: number;
    currency?: string;
    graph?: MethodologyGraph;
  },
) {
  const plan = planProjectFromRequirements(ctx, {
    requirementsText: input.clientGoal,
    context: input.context,
    facts: input.facts,
    graph: input.graph,
  });

  const estimate = estimateProjectPlan(ctx, {
    nodeIds: plan.planNodes.map((n) => n.id),
    graph: input.graph,
    defaultHourlyRateCents: input.defaultHourlyRateCents,
    currency: input.currency,
  });

  const qa =
    input.facts.length > 0 && ctx.llm?.apiKey !== ""
      ? await queryFreelancerProfile(ctx, {
          question: `Summarize relevant experience for: ${input.clientGoal}`,
          facts: input.facts,
        }).catch(() => null)
      : null;

  const currency = input.currency ?? "EUR";
  const fmt = (cents: number) => `${Math.round(cents / 100)} ${currency}`;
  let narrative: ProposalNarrativeOutput | null = null;
  if (ctx.llm?.apiKey !== "") {
    narrative = await generateProposalNarrative(
      {
        clientGoal: input.clientGoal,
        planNodes: plan.planNodes,
        facts: input.facts,
        estimateSummary: {
          p50Hours: estimate.effortHours.p50,
          p80Hours: estimate.effortHours.p80,
          p50Days: estimate.calendarDays.p50,
          p80Days: estimate.calendarDays.p80,
          p50Price: fmt(estimate.price.p50Cents),
          p80Price: fmt(estimate.price.p80Cents),
        },
      },
      runtimeEnv(ctx),
    ).catch(() => null);
  }

  return {
    experienceSummary: qa,
    narrative,
    citedFacts: input.facts,
    planOfWork: plan.planNodes.map((n) => ({
      id: n.id,
      name: n.name,
      category: n.category,
      requiredSkills: n.requiredSkills,
      hours: n.hours,
    })),
    capabilityReport: plan.capabilityReport,
    missingQuestions: plan.missingQuestions,
    reachedTerminal: plan.reachedTerminal,
    blockedAtNodeId: plan.blockedAtNodeId,
    estimate,
    disclaimer: "All figures are estimates, not a binding quotation.",
  };
}
