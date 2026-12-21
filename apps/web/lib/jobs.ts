/**
 * Job contracts shared with the web app.
 *
 * KEEP IN SYNC with apps/web/lib/jobs.ts (identical copy — move both into
 * packages/config or a dedicated @freelance/contracts package when convenient).
 */

export const EXPORT_QUEUE = "export-proposal" as const;

export type ExportFormat = "md" | "html";
export type ExportLocale = "en" | "fr";

/** Snapshot of what the Studio "Pitch" step shows (citation markers already removed). */
export type ExportProposalPayload = {
  locale: ExportLocale;
  format: ExportFormat;
  experienceSummary?: string;
  planOfWork: { name: string; hoursMin: number; hoursMax: number }[];
  estimate: {
    effortHours: { p50: number; p80: number };
    calendarDays: { p50: number; p80: number };
    price: { p50Cents: number; p80Cents: number; currency: string };
  };
  disclaimer: string;
};

/** Stored as the job output; the UI turns it into a download. */
export type ExportProposalOutput = {
  fileName: string;
  mimeType: string;
  content: string;
};

export const MAX_PAYLOAD_BYTES = 100_000;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && Math.abs(v) < 1e12 ? v : null;
const str = (v: unknown, max: number): string | null =>
  typeof v === "string" && v.length <= max ? v : null;

function pair(v: unknown, a: string, b: string): { [k: string]: number } | null {
  if (!isRecord(v)) return null;
  const x = num(v[a]);
  const y = num(v[b]);
  return x === null || y === null ? null : { [a]: x, [b]: y };
}

/** Strict runtime validation — used by the web API (reject early) and the worker (defense in depth). */
export function parseExportPayload(input: unknown): ExportProposalPayload | null {
  if (!isRecord(input)) return null;
  const { locale, format } = input;
  if (locale !== "en" && locale !== "fr") return null;
  if (format !== "md" && format !== "html") return null;

  const disclaimer = str(input.disclaimer, 2000);
  if (disclaimer === null) return null;

  let experienceSummary: string | undefined;
  if (input.experienceSummary !== undefined) {
    const s = str(input.experienceSummary, 8000);
    if (s === null) return null;
    experienceSummary = s;
  }

  if (!Array.isArray(input.planOfWork) || input.planOfWork.length > 50) return null;
  const planOfWork: ExportProposalPayload["planOfWork"] = [];
  for (const item of input.planOfWork) {
    if (!isRecord(item)) return null;
    const name = str(item.name, 200);
    const hoursMin = num(item.hoursMin);
    const hoursMax = num(item.hoursMax);
    if (name === null || hoursMin === null || hoursMax === null) return null;
    planOfWork.push({ name, hoursMin, hoursMax });
  }

  const est = input.estimate;
  if (!isRecord(est)) return null;
  const effort = pair(est.effortHours, "p50", "p80");
  const days = pair(est.calendarDays, "p50", "p80");
  const priceRaw = est.price;
  if (!effort || !days || !isRecord(priceRaw)) return null;
  const p50Cents = num(priceRaw.p50Cents);
  const p80Cents = num(priceRaw.p80Cents);
  const currency = str(priceRaw.currency, 3);
  if (p50Cents === null || p80Cents === null || !currency || !/^[A-Z]{3}$/.test(currency)) return null;

  return {
    locale,
    format,
    ...(experienceSummary !== undefined ? { experienceSummary } : {}),
    planOfWork,
    estimate: {
      effortHours: { p50: effort.p50 as number, p80: effort.p80 as number },
      calendarDays: { p50: days.p50 as number, p80: days.p80 as number },
      price: { p50Cents, p80Cents, currency },
    },
    disclaimer,
  };
}

/* ====================================================================== */
/* Jira backlog sync                                                       */
/* ====================================================================== */

export const JIRA_QUEUE = "create-jira-issues" as const;

/** Rich text is sent as simple blocks (never raw ADF) and converted to ADF by the worker. */
export type DescBlock = { kind: "h" | "p"; text: string } | { kind: "ul"; items: string[] };

export type BacklogSubtask = {
  ref: string;
  summary: string;
  description: DescBlock[];
  dueDate?: string; // YYYY-MM-DD
  estimateHours?: number;
};
export type BacklogStory = {
  ref: string;
  /** "story" = delivers a client-visible capability, "task" = enabling / administrative step. */
  kind: "story" | "task";
  summary: string;
  description: DescBlock[];
  dueDate?: string;
  labels: string[];
  subtasks: BacklogSubtask[];
  /** refs of stories that must be finished first ("is blocked by"). */
  dependsOn: string[];
};
export type BacklogEpic = {
  ref: string;
  summary: string;
  description: DescBlock[];
  dueDate?: string;
  stories: BacklogStory[];
  /** refs of epics that must be finished first. */
  dependsOn: string[];
};
export type JiraBacklogPayload = {
  /** Stable id of the engagement (brief) — all versions of the plan share it. */
  engagementId: string;
  /** Plan version being approved; older versions are marked "superseded" in Jira. */
  version: number;
  locale: ExportLocale;
  epics: BacklogEpic[];
};

export type JiraErrorCode =
  | "jira_disabled"
  | "jira_not_configured"
  | "auth_failed"
  | "forbidden"
  | "project_not_found"
  | "issue_types_missing"
  | "invalid_request"
  | "unexpected";

export type JiraCreatedIssue = {
  ref: string;
  key: string;
  type: "epic" | "story" | "task" | "subtask";
  summary: string;
  url: string;
  reused: boolean;
};
export type JiraSyncOutput =
  | {
      ok: true;
      projectKey: string;
      issues: JiraCreatedIssue[];
      counts: { epics: number; stories: number; tasks: number; subtasks: number; links: number; reused: number; superseded: number };
      warnings: string[];
    }
  | { ok: false; code: JiraErrorCode; message: string };

export const JIRA_LIMITS = { epics: 10, stories: 60, subtasks: 300, summary: 255, text: 8000, blocks: 40, items: 40 } as const;

const REF = /^[a-z0-9][a-z0-9-]{0,60}$/;
const LABEL = /^[A-Za-z0-9_.-]{1,50}$/;

function parseDate(v: unknown): string | undefined | null {
  if (v === undefined) return undefined;
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v ? null : v;
}

function parseBlocks(v: unknown): DescBlock[] | null {
  if (!Array.isArray(v) || v.length > JIRA_LIMITS.blocks) return null;
  const out: DescBlock[] = [];
  for (const b of v) {
    if (!isRecord(b)) return null;
    if (b.kind === "h" || b.kind === "p") {
      const text = str(b.text, JIRA_LIMITS.text);
      if (text === null) return null;
      out.push({ kind: b.kind, text });
    } else if (b.kind === "ul") {
      if (!Array.isArray(b.items) || b.items.length > JIRA_LIMITS.items) return null;
      const items: string[] = [];
      for (const it of b.items) {
        const s = str(it, 1000);
        if (s === null) return null;
        items.push(s);
      }
      out.push({ kind: "ul", items });
    } else return null;
  }
  return out;
}

function parseRefs(v: unknown): string[] | null {
  if (!Array.isArray(v) || v.length > 30) return null;
  const refs: string[] = [];
  for (const r of v) {
    if (typeof r !== "string" || !REF.test(r)) return null;
    refs.push(r);
  }
  return refs;
}

/** Strict validation of the backlog the web app sends (also run again inside the worker). */
export function parseJiraPayload(input: unknown): JiraBacklogPayload | null {
  if (!isRecord(input)) return null;
  const { engagementId, version, locale } = input;
  if (typeof engagementId !== "string" || !/^[a-z0-9-]{8,64}$/.test(engagementId)) return null;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1 || version > 999) return null;
  if (locale !== "en" && locale !== "fr") return null;
  if (!Array.isArray(input.epics) || input.epics.length === 0 || input.epics.length > JIRA_LIMITS.epics) return null;

  const seen = new Set<string>();
  const claim = (ref: string) => (seen.has(ref) ? false : (seen.add(ref), true));
  let storyCount = 0;
  let subCount = 0;
  const epics: BacklogEpic[] = [];

  for (const e of input.epics) {
    if (!isRecord(e)) return null;
    const ref = typeof e.ref === "string" && REF.test(e.ref) ? e.ref : null;
    const summary = str(e.summary, JIRA_LIMITS.summary);
    const description = parseBlocks(e.description);
    const dueDate = parseDate(e.dueDate);
    const dependsOn = parseRefs(e.dependsOn);
    if (!ref || !claim(ref) || !summary || !description || dueDate === null || !dependsOn) return null;
    if (!Array.isArray(e.stories) || e.stories.length === 0) return null;

    const stories: BacklogStory[] = [];
    for (const s of e.stories) {
      if (!isRecord(s)) return null;
      const sref = typeof s.ref === "string" && REF.test(s.ref) ? s.ref : null;
      const ssum = str(s.summary, JIRA_LIMITS.summary);
      const sdesc = parseBlocks(s.description);
      const sdue = parseDate(s.dueDate);
      const sdeps = parseRefs(s.dependsOn);
      if (!sref || !claim(sref) || !ssum || !sdesc || sdue === null || !sdeps) return null;
      if (s.kind !== "story" && s.kind !== "task") return null;
      if (!Array.isArray(s.labels) || s.labels.length > 10 || !s.labels.every((l) => typeof l === "string" && LABEL.test(l))) return null;
      if (!Array.isArray(s.subtasks) || s.subtasks.length > 20) return null;
      if (++storyCount > JIRA_LIMITS.stories) return null;

      const subtasks: BacklogSubtask[] = [];
      for (const t of s.subtasks) {
        if (!isRecord(t)) return null;
        const tref = typeof t.ref === "string" && REF.test(t.ref) ? t.ref : null;
        const tsum = str(t.summary, JIRA_LIMITS.summary);
        const tdesc = parseBlocks(t.description);
        const tdue = parseDate(t.dueDate);
        const est = t.estimateHours === undefined ? undefined : num(t.estimateHours);
        if (!tref || !claim(tref) || !tsum || !tdesc || tdue === null || est === null) return null;
        if (est !== undefined && (est < 0 || est > 1000)) return null;
        if (++subCount > JIRA_LIMITS.subtasks) return null;
        subtasks.push({
          ref: tref,
          summary: tsum,
          description: tdesc,
          ...(tdue ? { dueDate: tdue } : {}),
          ...(est !== undefined ? { estimateHours: est } : {}),
        });
      }
      stories.push({
        ref: sref,
        kind: s.kind,
        summary: ssum,
        description: sdesc,
        ...(sdue ? { dueDate: sdue } : {}),
        labels: s.labels as string[],
        subtasks,
        dependsOn: sdeps,
      });
    }
    epics.push({ ref, summary, description, ...(dueDate ? { dueDate } : {}), stories, dependsOn });
  }

  // dependencies must point at existing items of the same level, never at themselves, and never form a cycle
  const storyRefs = new Set(epics.flatMap((e) => e.stories.map((s) => s.ref)));
  const epicRefs = new Set(epics.map((e) => e.ref));
  const acyclic = (nodes: { ref: string; dependsOn: string[] }[], valid: Set<string>) => {
    for (const n of nodes) if (n.dependsOn.some((d) => !valid.has(d) || d === n.ref)) return false;
    const state = new Map<string, 1 | 2>();
    const byRef = new Map(nodes.map((n) => [n.ref, n]));
    const visit = (r: string): boolean => {
      if (state.get(r) === 2) return true;
      if (state.get(r) === 1) return false;
      state.set(r, 1);
      for (const d of byRef.get(r)?.dependsOn ?? []) if (!visit(d)) return false;
      state.set(r, 2);
      return true;
    };
    return nodes.every((n) => visit(n.ref));
  };
  if (!acyclic(epics, epicRefs)) return null;
  if (!acyclic(epics.flatMap((e) => e.stories), storyRefs)) return null;

  return { engagementId, version, locale, epics };
}
