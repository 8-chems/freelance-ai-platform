import { toAdf } from "./adf.js";
import type { DescBlock, JiraBacklogPayload, JiraCreatedIssue, JiraErrorCode, JiraSyncOutput } from "./contracts.js";
import { type JiraClient, JiraHttpError, type JiraConfig, TransientJiraError } from "./jira.js";

type IssueType = { id: string; name: string; subtask?: boolean; hierarchyLevel?: number };
type Found = { id: string; key: string; labels: string[] };

const fail = (code: JiraErrorCode, message: string): JiraSyncOutput => ({ ok: false, code, message });

function describeError(e: JiraHttpError): string {
  const errs = [...Object.entries(e.fieldErrors).map(([k, v]) => `${k}: ${v}`), ...(((e.body as { errorMessages?: string[] } | null)?.errorMessages) ?? [])];
  return errs.length ? errs.join("; ").slice(0, 400) : e.message;
}

function mapHttpError(e: JiraHttpError, what: string): JiraSyncOutput {
  if (e.status === 401) return fail("auth_failed", "Jira rejected the credentials (check JIRA_EMAIL / JIRA_API_TOKEN).");
  if (e.status === 403) return fail("forbidden", `The Jira user is not allowed to ${what}.`);
  if (e.status === 404 && what === "read the project") return fail("project_not_found", "Jira project not found (check JIRA_PROJECT_KEY and permissions).");
  if (e.status === 400) return fail("invalid_request", `Jira rejected the request: ${describeError(e)}`);
  return fail("unexpected", `${e.message}: ${describeError(e)}`);
}

/** "2h 30m" — Jira's original-estimate format. */
export function formatEstimate(hours: number): string {
  const total = Math.max(1, Math.round(hours * 60));
  const h = Math.floor(total / 60);
  const m = total % 60;
  return [h ? `${h}h` : "", m ? `${m}m` : ""].filter(Boolean).join(" ");
}

export async function syncBacklog(
  payload: JiraBacklogPayload,
  client: JiraClient,
  cfg: JiraConfig,
  log: (msg: string) => void = () => {},
): Promise<JiraSyncOutput> {
  const eng = `eng-${payload.engagementId.replace(/-/g, "").slice(0, 12)}`;
  const ver = `plan-v${payload.version}`;
  const warnings: string[] = [];
  const url = (key: string) => `${client.baseUrl}/browse/${key}`;

  try {
    /* ---------- 1. project + issue types ---------- */
    let types: IssueType[];
    try {
      types = (await client.request<{ issueTypes?: IssueType[] }>("GET", `/rest/api/3/project/${cfg.projectKey}`)).json.issueTypes ?? [];
    } catch (e) {
      if (e instanceof JiraHttpError) return mapHttpError(e, "read the project");
      throw e;
    }
    const epicT = types.find((t) => t.hierarchyLevel === 1) ?? types.find((t) => /^epic$/i.test(t.name));
    const subT = types.find((t) => t.subtask) ?? types.find((t) => /sub-?task/i.test(t.name));
    const storyT = types.find((t) => /^story$/i.test(t.name) && !t.subtask);
    const taskT = types.find((t) => /^task$/i.test(t.name) && !t.subtask);
    if (!epicT) return fail("issue_types_missing", "The Jira project has no Epic issue type.");
    if (!subT) return fail("issue_types_missing", "The Jira project has no Sub-task issue type.");
    if (!storyT && !taskT) return fail("issue_types_missing", "The Jira project has neither a Story nor a Task issue type.");
    const typeFor = (k: "story" | "task") => (k === "story" ? (storyT ?? taskT) : (taskT ?? storyT)) as IssueType;

    /* ---------- 2. what already exists for this engagement (idempotency / resume) ---------- */
    const search = async (jql: string): Promise<Found[]> => {
      const out: Found[] = [];
      type Hit = { id: string; key: string; fields?: { labels?: string[] } };
      const collect = (hits: Hit[]) => {
        for (const h of hits) out.push({ id: h.id, key: h.key, labels: h.fields?.labels ?? [] });
      };
      try {
        let token: string | undefined;
        do {
          const { json } = await client.request<{ issues?: Hit[]; nextPageToken?: string }>("POST", "/rest/api/3/search/jql", {
            jql,
            fields: ["labels"],
            maxResults: 100,
            ...(token ? { nextPageToken: token } : {}),
          });
          collect(json.issues ?? []);
          token = json.nextPageToken;
        } while (token);
      } catch (e) {
        if (!(e instanceof JiraHttpError) || (e.status !== 404 && e.status !== 410)) throw e;
        out.length = 0; // older sites: classic search endpoint
        let startAt = 0;
        for (;;) {
          const { json } = await client.request<{ issues?: Hit[]; total?: number }>("POST", "/rest/api/3/search", { jql, fields: ["labels"], startAt, maxResults: 100 });
          const hits = json.issues ?? [];
          collect(hits);
          startAt += hits.length;
          if (hits.length === 0 || startAt >= (json.total ?? 0)) break;
        }
      }
      return out;
    };

    const mine = await search(`project = ${cfg.projectKey} AND labels = "${eng}"`);
    const existing = new Map<string, Found>();
    for (const f of mine) {
      if (!f.labels.includes(ver)) continue;
      const refLabel = f.labels.find((l) => l.startsWith("ref-"));
      if (refLabel) existing.set(refLabel.slice(4), f);
    }

    /* ---------- 3. create the hierarchy ---------- */
    const unsupported = new Set<string>(); // `${typeId}:${field}` the project's screens don't accept
    const issues: JiraCreatedIssue[] = [];
    const keyByRef = new Map<string, string>();
    const reusedKeys = new Set<string>();

    const create = async (
      ref: string,
      kind: JiraCreatedIssue["type"],
      type: IssueType,
      summary: string,
      description: DescBlock[],
      labels: string[],
      parentKey: string | null,
      optional: Record<string, unknown>,
    ): Promise<string> => {
      const found = existing.get(ref);
      if (found) {
        issues.push({ ref, key: found.key, type: kind, summary, url: url(found.key), reused: true });
        keyByRef.set(ref, found.key);
        reusedKeys.add(found.key);
        return found.key;
      }
      const base = {
        project: { key: cfg.projectKey },
        issuetype: { id: type.id },
        summary: summary.slice(0, 255),
        description: toAdf(description),
        labels: [...new Set([eng, ver, `ref-${ref}`, ...labels])],
        ...(parentKey ? { parent: { key: parentKey } } : {}),
      };
      const withOptional = (skip: Set<string>) =>
        Object.fromEntries(Object.entries(optional).filter(([k]) => !unsupported.has(`${type.id}:${k}`) && !skip.has(k)));
      const post = (opt: Record<string, unknown>) => client.request<{ id: string; key: string }>("POST", "/rest/api/3/issue", { fields: { ...base, ...opt } });

      // Optional fields (due date, time tracking) may not be on the project's screens. Jira can report only one
      // offending field per response, so drop them as they are reported and retry until the issue is accepted.
      let res: { id: string; key: string } | null = null;
      for (let attempt = 0; attempt <= Object.keys(optional).length && !res; attempt++) {
        try {
          res = (await post(withOptional(new Set()))).json;
        } catch (e) {
          const bad = e instanceof JiraHttpError && e.status === 400 ? Object.keys(e.fieldErrors).filter((k) => k in optional && !unsupported.has(`${type.id}:${k}`)) : [];
          if (!(e instanceof JiraHttpError) || bad.length === 0) throw e;
          for (const k of bad) {
            unsupported.add(`${type.id}:${k}`);
            const w = `Field “${k}” is not available for ${type.name} in this project — it was skipped.`;
            if (!warnings.includes(w)) warnings.push(w);
          }
        }
      }
      if (!res) throw new JiraHttpError(400, { errors: {} }, "Jira kept rejecting optional fields");
      issues.push({ ref, key: res.key, type: kind, summary, url: url(res.key), reused: false });
      keyByRef.set(ref, res.key);
      log(`created ${res.key} (${kind}) ${ref}`);
      return res.key;
    };

    for (const epic of payload.epics) {
      const epicKey = await create(epic.ref, "epic", epicT, epic.summary, epic.description, [], null, epic.dueDate ? { duedate: epic.dueDate } : {});
      for (const story of epic.stories) {
        const storyKey = await create(story.ref, story.kind, typeFor(story.kind), story.summary, story.description, story.labels, epicKey, story.dueDate ? { duedate: story.dueDate } : {});
        for (const sub of story.subtasks) {
          await create(sub.ref, "subtask", subT, sub.summary, sub.description, [], storyKey, {
            ...(sub.dueDate ? { duedate: sub.dueDate } : {}),
            ...(sub.estimateHours ? { timetracking: { originalEstimate: formatEstimate(sub.estimateHours) } } : {}),
          });
        }
      }
    }

    /* ---------- 4. dependencies ("Blocks" links) ---------- */
    let links = 0;
    const pairs: { dependent: string; prerequisite: string }[] = [];
    for (const e of payload.epics) for (const d of e.dependsOn) pairs.push({ dependent: e.ref, prerequisite: d });
    for (const s of payload.epics.flatMap((e) => e.stories)) for (const d of s.dependsOn) pairs.push({ dependent: s.ref, prerequisite: d });

    if (pairs.length) {
      const { json } = await client.request<{ issueLinkTypes?: { id: string; name: string; inward: string; outward: string }[] }>("GET", "/rest/api/3/issueLinkType");
      const lt = json.issueLinkTypes ?? [];
      const blocks = lt.find((t) => /^blocks$/i.test(t.name)) ?? lt.find((t) => /block/i.test(t.outward) || /block/i.test(t.inward));
      if (!blocks) {
        warnings.push("No “Blocks” issue-link type exists in this Jira — dependencies were not created.");
      } else {
        const linkedCache = new Map<string, Set<string>>();
        const linkedTo = async (key: string): Promise<Set<string>> => {
          const hit = linkedCache.get(key);
          if (hit) return hit;
          const set = new Set<string>();
          type L = { type?: { id?: string }; inwardIssue?: { key: string }; outwardIssue?: { key: string } };
          const res = await client.request<{ fields?: { issuelinks?: L[] } }>("GET", `/rest/api/3/issue/${key}?fields=issuelinks`);
          for (const l of res.json.fields?.issuelinks ?? []) {
            if (l.type?.id !== blocks.id) continue;
            if (l.inwardIssue) set.add(l.inwardIssue.key);
            if (l.outwardIssue) set.add(l.outwardIssue.key);
          }
          linkedCache.set(key, set);
          return set;
        };
        for (const { dependent, prerequisite } of pairs) {
          const dKey = keyByRef.get(dependent);
          const pKey = keyByRef.get(prerequisite);
          if (!dKey || !pKey) continue;
          if (reusedKeys.has(dKey) && (await linkedTo(dKey)).has(pKey)) continue; // already linked on a previous run
          try {
            // "P blocks D": the prerequisite is the OUTWARD issue, the dependent the INWARD one ("is blocked by")
            await client.request("POST", "/rest/api/3/issueLink", { type: { name: blocks.name }, inwardIssue: { key: dKey }, outwardIssue: { key: pKey } });
            links++;
          } catch (e) {
            if (!(e instanceof JiraHttpError)) throw e;
            warnings.push(`Could not link ${pKey} → ${dKey}: ${describeError(e)}`);
          }
        }
      }
    }

    /* ---------- 5. older plan versions of this engagement ---------- */
    let superseded = 0;
    const stale = (await search(`project = ${cfg.projectKey} AND labels = "${eng}" AND labels != "${ver}" AND labels != "superseded"`)).slice(0, 300);
    for (const f of stale) {
      try {
        await client.request("PUT", `/rest/api/3/issue/${f.key}`, { update: { labels: [{ add: "superseded" }] } });
        superseded++;
      } catch (e) {
        if (!(e instanceof JiraHttpError)) throw e;
        warnings.push(`Could not mark ${f.key} as superseded: ${describeError(e)}`);
      }
    }

    const count = (t: JiraCreatedIssue["type"]) => issues.filter((i) => i.type === t).length;
    return {
      ok: true,
      projectKey: cfg.projectKey,
      issues,
      counts: { epics: count("epic"), stories: count("story"), tasks: count("task"), subtasks: count("subtask"), links, reused: issues.filter((i) => i.reused).length, superseded },
      warnings,
    };
  } catch (e) {
    if (e instanceof TransientJiraError) throw e; // let pg-boss retry — the sync is idempotent
    if (e instanceof JiraHttpError) return mapHttpError(e, "create issues");
    return fail("unexpected", e instanceof Error ? e.message : String(e));
  }
}
