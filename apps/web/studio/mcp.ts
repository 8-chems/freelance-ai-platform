import type { GraphFact, MethodNode } from "./graphs";
import { runLocalMcpTool } from "./localEngine";

export type Fact = GraphFact & {
  tenantId: string;
  subjectId: string;
};

export type EstimateResult = {
  effortHours: { p50: number; p80: number };
  calendarDays: { p50: number; p80: number };
  price: { currency: string; p50Cents: number; p80Cents: number };
  assumptions: string[];
};

export type PitchResult = {
  experienceSummary: { answer: string; citationsValid: boolean } | null;
  planOfWork: MethodNode[];
  estimate: EstimateResult;
  disclaimer: string;
};

export type ChatMessage = {
  role: "user" | "assistant";
  text: string;
  citationsValid?: boolean;
};

export function extractFactIds(text: string): Set<string> {
  const ids = new Set<string>();
  for (const m of text.matchAll(/\[fact:([0-9a-f-]{36})\]/g)) {
    if (m[1]) ids.add(m[1]);
  }
  return ids;
}

export async function callMcpTool<T>(
  toolName: string,
  args: Record<string, unknown>,
  headers: Record<string, string>,
): Promise<T> {
  if (process.env.NEXT_PUBLIC_STATIC_EXPORT === "1") {
    return (await runLocalMcpTool(toolName, args)) as T;
  }

  try {
    const res = await fetch("/api/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        ...headers,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: Date.now(),
        method: "tools/call",
        params: { name: toolName, arguments: args },
      }),
    });

    if (res.status === 404 || res.status === 405) {
      return (await runLocalMcpTool(toolName, args)) as T;
    }

    const raw = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${raw}`);

    const dataLine = raw.split("\n").find((l) => l.startsWith("data: "));
    const payload = JSON.parse(dataLine ? dataLine.slice(6) : raw);
    if (payload.error) throw new Error(payload.error.message ?? JSON.stringify(payload.error));
    const text = payload.result?.content?.[0]?.text;
    return (text ? JSON.parse(text) : payload.result) as T;
  } catch (e) {
    if (e instanceof TypeError) {
      return (await runLocalMcpTool(toolName, args)) as T;
    }
    throw e;
  }
}
