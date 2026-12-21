import type { JiraErrorCode } from "./contracts.js";

export type JiraConfig = { baseUrl: string; email: string; token: string; projectKey: string };

export type ConfigResult =
  | { ok: true; config: JiraConfig }
  | { ok: false; code: Extract<JiraErrorCode, "jira_disabled" | "jira_not_configured">; message: string };

/**
 * Jira is strictly opt-in: JIRA_ENABLED=true plus the four connection variables.
 * Credentials only ever live in the worker's environment — never in job payloads.
 */
export function loadJiraConfig(env: Record<string, string | undefined> = process.env): ConfigResult {
  if (env.JIRA_ENABLED !== "true") {
    return { ok: false, code: "jira_disabled", message: "Jira sync is not enabled on this server (JIRA_ENABLED)." };
  }
  const { JIRA_BASE_URL: base, JIRA_EMAIL: email, JIRA_API_TOKEN: token, JIRA_PROJECT_KEY: key } = env;
  if (!base || !email || !token || !key) {
    return {
      ok: false,
      code: "jira_not_configured",
      message: "Missing JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN or JIRA_PROJECT_KEY.",
    };
  }
  let url: URL;
  try {
    url = new URL(base);
  } catch {
    return { ok: false, code: "jira_not_configured", message: "JIRA_BASE_URL is not a valid URL." };
  }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) {
    return { ok: false, code: "jira_not_configured", message: "JIRA_BASE_URL must use https." };
  }
  if (!/^[A-Z][A-Z0-9_]{1,19}$/.test(key)) {
    return { ok: false, code: "jira_not_configured", message: "JIRA_PROJECT_KEY looks invalid (e.g. PROJ)." };
  }
  return { ok: true, config: { baseUrl: url.origin, email, token, projectKey: key } };
}

/** 4xx that retrying will not fix (bad credentials, bad field, missing project…). */
export class JiraHttpError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
    message: string,
  ) {
    super(message);
    this.name = "JiraHttpError";
  }
  /** Jira's per-field validation messages, e.g. { duedate: "Field 'duedate' cannot be set…" }. */
  get fieldErrors(): Record<string, string> {
    const e = (this.body as { errors?: Record<string, string> } | null)?.errors;
    return e && typeof e === "object" ? e : {};
  }
}

/** Network errors, 429 and 5xx that persisted after local retries → the job should be retried later. */
export class TransientJiraError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TransientJiraError";
  }
}

type Fetch = typeof fetch;
type Sleep = (ms: number) => Promise<void>;

export class JiraClient {
  constructor(
    private readonly cfg: JiraConfig,
    private readonly fetchImpl: Fetch = fetch,
    private readonly sleep: Sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
    private readonly maxAttempts = 4,
  ) {}

  get baseUrl() {
    return this.cfg.baseUrl;
  }

  async request<T = unknown>(method: string, path: string, body?: unknown): Promise<{ status: number; json: T }> {
    const auth = Buffer.from(`${this.cfg.email}:${this.cfg.token}`).toString("base64");
    let lastError = "";
    for (let attempt = 1; attempt <= this.maxAttempts; attempt++) {
      let res: Response;
      try {
        res = await this.fetchImpl(`${this.cfg.baseUrl}${path}`, {
          method,
          headers: {
            Authorization: `Basic ${auth}`,
            Accept: "application/json",
            ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
          },
          ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        });
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
        await this.sleep(Math.min(500 * 2 ** (attempt - 1), 4000));
        continue;
      }

      if (res.status === 429 || res.status >= 500) {
        lastError = `HTTP ${res.status}`;
        const retryAfter = Number(res.headers.get("retry-after"));
        await this.sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 10) * 1000 : Math.min(500 * 2 ** (attempt - 1), 4000));
        continue;
      }

      const text = await res.text();
      let json: unknown = null;
      if (text) {
        try {
          json = JSON.parse(text);
        } catch {
          json = { raw: text.slice(0, 500) };
        }
      }
      if (!res.ok) throw new JiraHttpError(res.status, json, `Jira ${method} ${path} → ${res.status}`);
      return { status: res.status, json: json as T };
    }
    throw new TransientJiraError(`Jira ${method} ${path} kept failing (${lastError})`);
  }
}
