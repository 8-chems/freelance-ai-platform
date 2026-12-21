import { type McpContext, handleMcpHttpRequest } from "@freelance/mcp-server";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, Mcp-Session-Id, x-tenant-id, x-llm-provider, x-llm-model, x-llm-api-key, x-llm-extract, x-llm-chat, x-llm-plan, x-llm-embed",
};

function contextFromRequest(req: Request): McpContext {
  const h = req.headers;
  const tenantId =
    h.get("x-tenant-id") ?? process.env.DEFAULT_TENANT_ID ?? "00000000-0000-0000-0000-000000000001";

  const provider = h.get("x-llm-provider") ?? undefined;
  const model = h.get("x-llm-model") ?? undefined;
  const apiKey = h.get("x-llm-api-key") ?? undefined;
  const extract = h.get("x-llm-extract") ?? undefined;
  const chat = h.get("x-llm-chat") ?? undefined;
  const plan = h.get("x-llm-plan") ?? undefined;
  const embed = h.get("x-llm-embed") ?? undefined;

  const hasLlmOverride = Boolean(provider || model || apiKey || extract || chat || plan || embed);
  return {
    tenantId,
    llm: hasLlmOverride ? { provider, model, apiKey, extract, chat, plan, embed } : undefined,
  };
}

function withCors(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS_HEADERS)) {
    headers.set(k, v);
  }
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

async function handleMcp(req: Request): Promise<Response> {
  const response = await handleMcpHttpRequest(contextFromRequest(req), req);
  return withCors(response);
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(req: Request) {
  return handleMcp(req);
}

export async function GET(req: Request) {
  return handleMcp(req);
}

export async function DELETE(req: Request) {
  return handleMcp(req);
}
