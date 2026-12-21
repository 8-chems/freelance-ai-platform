import { Fact, MethodologyGraph } from "@freelance/ontology";
import {
  type TenantContext,
  discoverProjectWithAi,
  estimateProjectPlan,
  generateClientPitch,
  getMethodologyGraph,
  ingestCvFacts,
  planProjectFromRequirements,
  queryFreelancerProfile,
} from "@freelance/services";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";

export const TOOLS = [
  "get_methodology_graph",
  "ingest_cv_facts",
  "query_freelancer_profile",
  "discover_project_intelligent",
  "plan_project_from_requirements",
  "estimate_project_plan",
  "generate_client_pitch",
] as const;
export type ToolName = (typeof TOOLS)[number];
export type McpContext = TenantContext;

function jsonResult(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
  };
}

/**
 * Create a client-configurable MCP server exposing all freelancer sales & delivery skills:
 * CV fact extraction, grounded Q&A with citations, methodology work planning, PERT/Monte Carlo estimation, and client pitch generation.
 */
export function createFreelanceMcpServer(ctx: McpContext) {
  const server = new McpServer({
    name: "freelance-ai-plugin",
    version: "1.0.0",
  });

  server.registerTool(
    "get_methodology_graph",
    {
      title: "Get Methodology Graph",
      description: "Return the methodology graph nodes and transitions for visualization.",
      inputSchema: {},
    },
    async () => jsonResult(getMethodologyGraph()),
  );

  server.registerTool(
    "ingest_cv_facts",
    {
      title: "Ingest CV Facts",
      description:
        "Extract structured, citable skills and experience facts from raw CV or portfolio text.",
      inputSchema: {
        cvText: z.string().min(10).describe("Raw CV, resume, or portfolio text"),
        section: z
          .enum(["experience", "education", "projects", "other"])
          .optional()
          .describe("CV section label"),
      },
    },
    async ({ cvText, section }) => {
      const result = await ingestCvFacts(ctx, { cvText, section });
      return jsonResult(result);
    },
  );

  server.registerTool(
    "query_freelancer_profile",
    {
      title: "Query Freelancer Profile (Grounded)",
      description:
        "Answer a client question about the freelancer's experience using only verified facts with [fact:<uuid>] citations.",
      inputSchema: {
        question: z.string().min(2).describe("Client question about skills or past work"),
        facts: z.array(Fact).describe("Verified freelancer facts to ground the answer"),
      },
    },
    async ({ question, facts }) => {
      const result = await queryFreelancerProfile(ctx, { question, facts });
      return jsonResult(result);
    },
  );

  server.registerTool(
    "discover_project_intelligent",
    {
      title: "Intelligent AI Project Discovery",
      description:
        "Use LLM reasoning to extract client objectives, KPIs, budget, deadline, data type/quality, model/tool preferences, and validation needs; jump to the matching graph state; and generate the next contextual question.",
      inputSchema: {
        cahierText: z.string().min(5).describe("Client requirements / cahier des charges"),
        facts: z.array(Fact).optional().describe("Extracted freelancer CV facts"),
        history: z
          .array(z.object({ question: z.string(), answer: z.string() }))
          .optional()
          .describe("Previous discovery Q&A turns"),
        context: z.record(z.string(), z.unknown()).optional(),
        availabilitySummary: z.string().optional(),
        hoursPerWeek: z.number().positive().optional(),
        defaultHourlyRateCents: z.number().int().positive().optional(),
        currency: z.string().length(3).optional(),
      },
    },
    async (args) => {
      const result = await discoverProjectWithAi(ctx, args);
      return jsonResult(result);
    },
  );

  server.registerTool(
    "plan_project_from_requirements",
    {
      title: "Plan Work from Cahier des Charges",
      description:
        "Turn client requirements into an ordered methodology plan of work, capability match against freelancer facts, and missing discovery questions.",
      inputSchema: {
        requirementsText: z
          .string()
          .optional()
          .describe("Client requirements / cahier des charges summary"),
        context: z
          .record(z.string(), z.unknown())
          .optional()
          .describe("Structured context fields (e.g. has_data, uses_llm, deadline)"),
        facts: z.array(Fact).optional().describe("Freelancer facts for capability matching"),
        graph: MethodologyGraph.optional().describe("Optional custom methodology graph"),
        collaboratorSkills: z.array(z.string()).optional(),
      },
    },
    async (args) => {
      const result = planProjectFromRequirements(ctx, args);
      return jsonResult(result);
    },
  );

  server.registerTool(
    "estimate_project_plan",
    {
      title: "Estimate Effort & Budget (PERT / Monte Carlo)",
      description:
        "Compute deterministic P50/P80 effort hours, calendar days, and integer-cent price ranges for a planned set of tasks. Always an estimate, not a quotation.",
      inputSchema: {
        nodeIds: z.array(z.string()).optional().describe("Selected methodology node IDs"),
        graph: MethodologyGraph.optional(),
        defaultHourlyRateCents: z.number().int().positive().optional(),
        ratesBySkillCents: z.record(z.string(), z.number().int().positive()).optional(),
        currency: z.string().length(3).optional(),
        hoursPerWeek: z.number().positive().optional(),
        riskAllowancePct: z.number().min(0).max(100).optional(),
      },
    },
    async (args) => {
      const result = estimateProjectPlan(ctx, args);
      return jsonResult(result);
    },
  );

  server.registerTool(
    "generate_client_pitch",
    {
      title: "Generate Client Pitch (CV + Plan + Estimate)",
      description:
        "Combine cited freelancer experiences, a methodology plan of work tailored to the cahier des charges, and a transparent PERT/Monte Carlo estimate.",
      inputSchema: {
        clientGoal: z.string().min(3).describe("Client goal or cahier des charges"),
        facts: z.array(Fact).describe("Freelancer CV facts for citations and capability match"),
        context: z.record(z.string(), z.unknown()).optional(),
        defaultHourlyRateCents: z.number().int().positive().optional(),
        currency: z.string().length(3).optional(),
        graph: MethodologyGraph.optional(),
      },
    },
    async (args) => {
      const result = await generateClientPitch(ctx, args);
      return jsonResult(result);
    },
  );

  return server;
}

/** Handle a Web Standard HTTP request (POST/GET/DELETE) for the MCP Streamable HTTP transport. */
export async function handleMcpHttpRequest(ctx: McpContext, req: Request): Promise<Response> {
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });
  const server = createFreelanceMcpServer(ctx);
  await server.connect(transport);
  return transport.handleRequest(req);
}
