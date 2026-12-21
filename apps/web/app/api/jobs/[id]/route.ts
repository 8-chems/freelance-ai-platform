import { EXPORT_QUEUE, JIRA_QUEUE, type JiraSyncOutput } from "../../../../lib/jobs";
import { getProducer } from "../../../../lib/queue";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const QUEUES = new Set<string>([EXPORT_QUEUE, JIRA_QUEUE]);
const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

const KEY = /\b[A-Z][A-Z0-9_]+-\d+\b/g;

/**
 * The public page must not learn the freelancer's Jira workspace (issue keys, URLs, project key, config
 * details). Everything is redacted unless the deployment is private and sets JIRA_EXPOSE_LINKS=true.
 */
function redactJira(out: JiraSyncOutput): JiraSyncOutput {
  if (process.env.JIRA_EXPOSE_LINKS === "true") return out;
  if (!out.ok) return { ok: false, code: out.code, message: "" };
  return {
    ...out,
    projectKey: "",
    issues: out.issues.map((i) => ({ ...i, key: "", url: "" })),
    warnings: out.warnings.map((w) => w.replace(KEY, "…")),
  };
}

/**
 * GET /api/jobs/:id?queue=export-proposal|create-jira-issues
 * → { id, state: "created"|"retry"|"active"|"completed"|"failed"|"cancelled", output? }
 * 404 { state: "expired" } once pg-boss has archived/deleted the job.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const queue = new URL(req.url).searchParams.get("queue") ?? EXPORT_QUEUE;
  if (!QUEUES.has(queue) || !UUID.test(id)) return json({ error: "not_found" }, 404);

  try {
    const boss = await getProducer();
    const job = await boss.getJobById<unknown>(queue, id);
    if (!job) return json({ state: "expired" }, 404);
    let output: unknown;
    if (job.state === "completed") {
      output = queue === JIRA_QUEUE ? redactJira(job.output as JiraSyncOutput) : job.output;
    }
    // Failure details stay in the worker logs.
    return json({ id: job.id, state: job.state, ...(output !== undefined ? { output } : {}) });
  } catch (err) {
    console.error("[api/jobs] status failed:", err instanceof Error ? err.message : err);
    return json({ error: "queue_unavailable" }, 503);
  }
}
