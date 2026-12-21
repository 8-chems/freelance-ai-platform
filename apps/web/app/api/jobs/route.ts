import {
  EXPORT_QUEUE,
  JIRA_QUEUE,
  MAX_PAYLOAD_BYTES,
  parseExportPayload,
  parseJiraPayload,
} from "../../../lib/jobs";
import { getProducer } from "../../../lib/queue";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const JIRA_MAX_BYTES = 250_000;

// Best-effort per-IP limiter (per server instance). Put a real limiter / auth in front for production.
const WINDOW_MS = 60_000;
const LIMITS: Record<string, number> = { [EXPORT_QUEUE]: 20, [JIRA_QUEUE]: 5 };
const hits = new Map<string, number[]>();

function limited(bucket: string, ip: string): boolean {
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5000) hits.clear();
  return recent.length > (LIMITS[bucket] ?? 10);
}

const json = (body: unknown, status: number) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** POST /api/jobs  { type: "export-proposal" | "create-jira-issues", payload } → 202 { id, queue } */
export async function POST(req: Request) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";

  const text = await req.text();
  if (text.length > JIRA_MAX_BYTES) return json({ error: "payload_too_large" }, 413);

  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ error: "invalid_json" }, 400);
  }
  const { type, payload } = (body ?? {}) as { type?: unknown; payload?: unknown };

  let data: object | null;
  if (type === EXPORT_QUEUE) {
    if (text.length > MAX_PAYLOAD_BYTES) return json({ error: "payload_too_large" }, 413);
    data = parseExportPayload(payload);
  } else if (type === JIRA_QUEUE) {
    data = parseJiraPayload(payload);
  } else {
    return json({ error: "unsupported_job_type" }, 400);
  }
  if (!data) return json({ error: "invalid_payload" }, 400);
  if (limited(type as string, ip)) return json({ error: "rate_limited" }, 429);

  try {
    const boss = await getProducer();
    const id = await boss.send(type as string, data);
    if (!id) return json({ error: "queue_unavailable" }, 503);
    return json({ id, queue: type }, 202);
  } catch (err) {
    console.error("[api/jobs] enqueue failed:", err instanceof Error ? err.message : err);
    return json({ error: "queue_unavailable" }, 503);
  }
}
