import type PgBoss from "pg-boss";
import { EXPORT_QUEUE, JIRA_QUEUE, parseExportPayload, parseJiraPayload } from "./contracts.js";
import { JiraClient, TransientJiraError, loadJiraConfig } from "./jira.js";
import { syncBacklog } from "./jiraSync.js";
import { renderProposal } from "./render.js";

export const QUEUES = [
  "ingest-document",
  "embed-entities",
  "generate-proposal",
  EXPORT_QUEUE,
  JIRA_QUEUE,
] as const;
export type QueueName = (typeof QUEUES)[number];

/** A handler receives one job and returns the JSON object stored as the job output. */
export type Handler = (job: PgBoss.Job<unknown>) => Promise<object>;

class NotImplementedError extends Error {
  constructor(queue: string) {
    super(`Queue "${queue}" has no implementation yet (needs @freelance/services)`);
    this.name = "NotImplementedError";
  }
}

/** Unimplemented queues FAIL visibly instead of silently "completing" and losing the work. */
const notImplemented =
  (queue: string): Handler =>
  async () => {
    throw new NotImplementedError(queue);
  };

export const HANDLERS: Record<QueueName, Handler> = {
  "ingest-document": notImplemented("ingest-document"),
  "embed-entities": notImplemented("embed-entities"),
  "generate-proposal": notImplemented("generate-proposal"),

  // Used by the Studio "Pitch" step. Pure + idempotent: same payload → same file.
  [EXPORT_QUEUE]: async (job) => {
    const payload = parseExportPayload(job.data);
    if (!payload) throw new Error("Invalid export-proposal payload");
    return renderProposal(payload);
  },

  // Runs when the client approves the plan: creates epics → stories/tasks → sub-tasks, deadlines and
  // "blocks" links in Jira. Idempotent, so retries resume instead of duplicating. Permanent problems
  // (not enabled, bad credentials, …) are returned as { ok: false, code } so the UI can explain them.
  [JIRA_QUEUE]: async (job) => {
    const payload = parseJiraPayload(job.data);
    if (!payload) return { ok: false, code: "invalid_request", message: "Invalid Jira backlog payload." };
    const cfg = loadJiraConfig();
    if (!cfg.ok) return { ok: false, code: cfg.code, message: cfg.message };
    try {
      return await syncBacklog(payload, new JiraClient(cfg.config), cfg.config, (m) => console.log(`[jira] ${m}`));
    } catch (e) {
      if (e instanceof TransientJiraError) throw e;
      return { ok: false, code: "unexpected", message: e instanceof Error ? e.message : String(e) };
    }
  },
};

/** Per-queue pg-boss options. */
export const QUEUE_OPTIONS: Record<QueueName, Omit<PgBoss.Queue, "name">> = {
  "ingest-document": { retryLimit: 0 },
  "embed-entities": { retryLimit: 0 },
  "generate-proposal": { retryLimit: 0 },
  [EXPORT_QUEUE]: { retryLimit: 2, retryDelay: 2, retryBackoff: true, expireInSeconds: 60 },
  // a backlog is ~50–150 sequential API calls; safe to retry because the sync resumes by label
  [JIRA_QUEUE]: { retryLimit: 3, retryDelay: 15, retryBackoff: true, expireInSeconds: 900 },
};
