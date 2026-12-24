import { estimatePath } from "@freelance/estimation";
import {
  type CapabilityReport,
  explorePaths,
  matchCapabilities,
  missingFields,
  nextNodes,
  resolveEntryPoints,
} from "@freelance/graph-engine";
import type { Fact as OntologyFact, MethodNode, MethodologyGraph } from "@freelance/ontology";
import nodesJson from "../../../graphs/data-science/v1/nodes.json";
import transitionsJson from "../../../graphs/data-science/v1/transitions.json";
import { getStoredIdToken } from "./GoogleSignInGate";
import { extractFactsLocally } from "./cvProfile";
import type { Fact } from "./mcp";
import { BASE_VOCABULARY } from "./vocabulary/vocabulary";

const DEFAULT_GRAPH: MethodologyGraph = {
  nodes: nodesJson as MethodNode[],
  transitions: transitionsJson as MethodologyGraph["transitions"],
};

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

function toOntologyFacts(facts: Fact[]): OntologyFact[] {
  const now = new Date().toISOString();
  return facts.map((f) => ({
    id: f.id,
    tenantId: f.tenantId ?? "00000000-0000-0000-0000-000000000001",
    subjectId: f.subjectId ?? "freelancer",
    predicate: ([
      "HAS_SKILL",
      "WORKED_ON",
      "USED_TECHNOLOGY",
      "CAN_PROVIDE_SERVICE",
      "HAS_CERTIFICATION",
    ].includes(f.predicate)
      ? f.predicate
      : "HAS_SKILL") as OntologyFact["predicate"],
    objectId: f.objectId,
    level: (["novice", "working", "proficient", "expert"].includes(f.level ?? "")
      ? f.level
      : "proficient") as OntologyFact["level"],
    ...(f.yearsUsed !== undefined ? { yearsUsed: f.yearsUsed } : {}),
    source: { quote: f.source?.quote ?? "" },
    extractionConfidence: f.extractionConfidence ?? 0.9,
    verification: "self_reported",
    validFrom: now,
    validTo: null,
  }));
}

function expandFactsForMatching(facts: Fact[]): OntologyFact[] {
  const base = toOntologyFacts(facts);
  const expanded = [...base];
  const seen = new Set(base.map((f) => f.objectId.toLowerCase()));
  for (const f of base) {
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

function inferContextFromCahier(
  text?: string,
  history: { question: string; answer: string }[] = [],
): Record<string, unknown> {
  const full = [text ?? "", ...history.map((h) => `${h.question} ${h.answer}`)].join("\n");
  if (!full.trim()) return {};
  const lower = full.toLowerCase();
  const inferred: Record<string, unknown> = {
    business_goal: (text ?? full).split("\n")[0]?.slice(0, 140) || full.slice(0, 140),
  };

  if (
    /\b(no labeled dataset|no clean data|no unified warehouse|must first be collected|greenfield|fragmented|no data yet)\b/.test(
      lower,
    )
  ) {
    inferred.has_data = false;
  } else if (
    /\b(existing data|cleaned snowflake|years of|policy documents in sharepoint|historical tables|sales history|sap|sql|csv)\b/.test(
      lower,
    )
  ) {
    inferred.has_data = true;
  }

  if (
    /\b(no llm|no generative llm|no generative ai|classical time-series|gradient boosting only|no black-box)\b/.test(
      lower,
    )
  ) {
    inferred.uses_llm = false;
  } else if (
    /\b(rag|llm|generative ai|genai|ai assistant|triage|extraction assistant)\b/.test(lower)
  ) {
    inferred.uses_llm = true;
  }

  if (/\b(gdpr|rgpd|pii|personal data|employee|patient|hipaa|loyalty-card)\b/.test(lower)) {
    inferred.contains_personal_data = true;
  }

  const stackMatches = [
    "snowflake",
    "aws",
    "azure",
    "gcp",
    "postgresql",
    "pgvector",
    "hubspot",
    "sap",
    "sharepoint",
    "docker",
    "fastapi",
    "prophet",
    "xgboost",
  ].filter((s) => lower.includes(s));
  if (stackMatches.length > 0) inferred.preferred_tech_stack = stackMatches.join(", ");
  return inferred;
}

function runDiscoveryLocal(args: Record<string, unknown>) {
  const cahierText = typeof args.cahierText === "string" ? args.cahierText : "";
  const facts = Array.isArray(args.facts) ? (args.facts as Fact[]) : [];
  const history = Array.isArray(args.history)
    ? (args.history as { question: string; answer: string }[])
    : [];
  const hoursPerWeek = typeof args.hoursPerWeek === "number" ? args.hoursPerWeek : 30;
  const defaultHourlyRateCents =
    typeof args.defaultHourlyRateCents === "number" ? args.defaultHourlyRateCents : 10000;
  const currency = typeof args.currency === "string" ? args.currency : "EUR";

  const ctx = inferContextFromCahier(cahierText, history);
  const candidates = resolveEntryPoints(DEFAULT_GRAPH, ctx);
  const entry =
    candidates.find((c) => c.eligible)?.nodeId ?? candidates[0]?.nodeId ?? "problem_framing";

  const paths = explorePaths(DEFAULT_GRAPH, entry, ctx, { maxPaths: 5 });
  const reachedTerminal = paths.length > 0;
  let chosenPathIds: string[];
  if (reachedTerminal) {
    chosenPathIds = paths[0] as string[];
  } else {
    chosenPathIds = [entry];
    const visits: Record<string, number> = { [entry]: 1 };
    for (let step = 0; step < 30; step++) {
      const cur = chosenPathIds[chosenPathIds.length - 1] as string;
      const next = nextNodes(DEFAULT_GRAPH, { current: cur, visits }, ctx)[0];
      if (!next) break;
      chosenPathIds.push(next);
      visits[next] = (visits[next] ?? 0) + 1;
    }
  }

  const nodeById = new Map(DEFAULT_GRAPH.nodes.map((n) => [n.id, n]));
  const planNodes = chosenPathIds
    .map((id) => nodeById.get(id))
    .filter((n): n is MethodNode => Boolean(n));
  const capabilityReport: CapabilityReport = matchCapabilities(
    DEFAULT_GRAPH,
    chosenPathIds,
    expandFactsForMatching(facts),
  );

  const estimate = estimatePath(planNodes, {
    rates: { default: defaultHourlyRateCents },
    availability: { hoursPerWeek, clientReviewDays: 1 },
    currency,
    riskPolicy: { allowancePct: 15 },
    externalCosts: 0,
  });

  const lastNodeId = chosenPathIds[chosenPathIds.length - 1] ?? entry;
  const missing = missingFields(
    DEFAULT_GRAPH,
    { current: lastNodeId, visits: { [lastNodeId]: 1 } },
    ctx,
  );
  const firstMissing = missing[0];
  const nextQuestion = firstMissing
    ? {
        field: firstMissing.field,
        reason: firstMissing.reason,
        category: firstMissing.reason === "condition" ? "graph_branch" : "user_needs",
        text:
          nodeById.get(lastNodeId)?.questions.find((q) => q.field === firstMissing.field)?.text ??
          `Please clarify "${firstMissing.field}" for your project.`,
      }
    : null;

  return {
    profile: {
      objectives: [cahierText.split("\n")[0] || "Project delivery"].filter(Boolean),
      kpis: [],
      deadline: null,
      budget: null,
      dataType: null,
      dataQualityOrAmount: null,
      preferredModelsOrTools: [],
      validationRequirements: [],
    },
    reasoning:
      "Analyzed in-browser via deterministic semantic rules and methodology graph (static mode).",
    entryNode: entry,
    planNodes,
    capabilityReport,
    inferredContext: ctx,
    reachedTerminal,
    blockedAtNodeId: reachedTerminal ? null : lastNodeId,
    nextQuestion,
    estimate,
    usedAi: false,
  };
}

const PORTFOLIO_CHAT_PROXY =
  process.env.NEXT_PUBLIC_CHAT_PROXY_URL?.trim() ||
  "https://portfolio-chat.8-chems.workers.dev/chat";

function retrieveRelevantExperience(question: string, facts: Fact[]): Fact[] {
  const tokens = question
    .toLowerCase()
    .split(/[^a-z0-9+#.-]+/)
    .filter((t) => t.length >= 2);
  const mentioned = BASE_VOCABULARY.mentioned(question, true);

  return facts
    .map((f) => {
      const hay = `${f.objectId} ${f.predicate} ${f.source?.quote ?? ""}`.toLowerCase();
      let score = 0;
      for (const tok of tokens) if (hay.includes(tok)) score += 2;
      const res = BASE_VOCABULARY.resolveFact(f);
      if (res.term && mentioned.has(res.term.id)) score += 4;
      return { fact: f, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)
    .map((x) => x.fact);
}

function answerQuestionLocal(
  question: string,
  facts: Fact[],
): { answer: string; citationsValid: boolean } {
  if (facts.length === 0) {
    return {
      answer: "No experience details are loaded yet. Please load a profile first.",
      citationsValid: true,
    };
  }
  const scored = retrieveRelevantExperience(question, facts);

  if (scored.length === 0) {
    return {
      answer: `No direct match found in the documented experience for "${question}". Available areas include:\n${facts
        .slice(0, 5)
        .map((f) => `- **${f.objectId}**`)
        .join("\n")}`,
      citationsValid: true,
    };
  }

  const lines = scored.map(
    (fact) =>
      `- **${fact.objectId}**${fact.level ? ` (${fact.level})` : ""}${fact.yearsUsed ? `, ${fact.yearsUsed} yrs` : ""}: ${fact.source?.quote || fact.predicate}`,
  );
  return {
    answer: `Relevant experience:\n${lines.join("\n")}`,
    citationsValid: true,
  };
}

/** Query the portfolio Cloudflare Worker LLM proxy with retrieved experience context; falls back locally. */
export async function answerQuestionWithProxy(
  question: string,
  facts: Fact[],
): Promise<{ answer: string; citationsValid: boolean }> {
  if (facts.length === 0) {
    return {
      answer: "No experience details are loaded yet. Please load a profile first.",
      citationsValid: true,
    };
  }

  const relevant = retrieveRelevantExperience(question, facts);
  const contextPool = relevant.length > 0 ? relevant : facts.slice(0, 12);
  const contextText = contextPool
    .map(
      (f, i) =>
        `[${i + 1}] ${f.objectId} (${f.predicate}${f.level ? `, ${f.level}` : ""}${f.yearsUsed ? `, ${f.yearsUsed} yrs` : ""}): ${f.source?.quote || f.objectId}`,
    )
    .join("\n");

  const system = [
    "You are an AI portfolio assistant answering client questions about Chemseddine Berbague's services and experience.",
    "Use ONLY the numbered experience passages below as factual evidence. Do not invent skills, employers, metrics, or certifications.",
    "Format the response clearly in concise Markdown using short paragraphs, **bold** key terms, and bullet points.",
    "Do NOT mention 'CV', internal IDs, or bracketed citation markers like [fact:...]. Refer to 'experience' or 'services'.",
    "",
    "Documented experience:",
    contextText,
  ].join("\n");

  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 30000);
    const idToken = getStoredIdToken();
    const res = await fetch(PORTFOLIO_CHAT_PROXY, {
      method: "POST",
      signal: ctl.signal,
      headers: {
        "Content-Type": "application/json",
        ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
      },
      body: JSON.stringify({
        system,
        messages: [{ role: "user", content: question }],
      }),
    });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`Proxy HTTP ${res.status}`);
    const data = (await res.json().catch(() => ({}))) as { content?: string };
    const text = data.content?.trim();
    if (!text) throw new Error("Empty LLM response");
    return { answer: text, citationsValid: true };
  } catch {
    return answerQuestionLocal(question, facts);
  }
}

/** Pure-TypeScript browser execution of all 5 MCP tools (used in static export or offline fallback). */
export async function runLocalMcpTool(
  toolName: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  switch (toolName) {
    case "get_methodology_graph":
      return DEFAULT_GRAPH;
    case "ingest_cv_facts": {
      const cvText = typeof args.cvText === "string" ? args.cvText : "";
      return { facts: extractFactsLocally(cvText, BASE_VOCABULARY) };
    }
    case "query_freelancer_profile": {
      const question = typeof args.question === "string" ? args.question : "";
      const facts = Array.isArray(args.facts) ? (args.facts as Fact[]) : [];
      return await answerQuestionWithProxy(question, facts);
    }
    case "discover_project_intelligent":
      return runDiscoveryLocal(args);
    case "generate_client_pitch": {
      const clientGoal = typeof args.clientGoal === "string" ? args.clientGoal : "";
      const facts = Array.isArray(args.facts) ? (args.facts as Fact[]) : [];
      const discovery = runDiscoveryLocal({
        cahierText: clientGoal,
        facts,
        defaultHourlyRateCents: args.defaultHourlyRateCents,
      });
      const qa =
        facts.length > 0
          ? await answerQuestionWithProxy(
              `Summarize relevant experience and services for: ${clientGoal || "this project"}`,
              facts,
            )
          : null;
      return {
        experienceSummary: qa,
        planOfWork: discovery.planNodes,
        estimate: discovery.estimate,
        disclaimer: "All figures are estimates, not a binding quotation.",
      };
    }
    default:
      throw new Error(`Unknown tool in static mode: ${toolName}`);
  }
}
