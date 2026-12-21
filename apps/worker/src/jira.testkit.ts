/** In-memory fake of the Jira Cloud REST API v3 subset the worker uses — enforces the rules that matter. */
type Type = { id: string; name: string; subtask: boolean; hierarchyLevel: number };
type Issue = { id: string; key: string; type: Type; fields: Record<string, any>; links: { type: string; other: string; side: "in" | "out" }[] };

export const DEFAULT_TYPES: Type[] = [
  { id: "10000", name: "Epic", subtask: false, hierarchyLevel: 1 },
  { id: "10001", name: "Story", subtask: false, hierarchyLevel: 0 },
  { id: "10002", name: "Task", subtask: false, hierarchyLevel: 0 },
  { id: "10003", name: "Sub-task", subtask: true, hierarchyLevel: -1 },
];

export type MockOptions = {
  projectKey?: string;
  email?: string;
  token?: string;
  types?: Type[];
  /** fields that are "not on the screen" for the given issue type name */
  noScreen?: Record<string, string[]>;
  /** respond 429 to the first N requests */
  throttleFirst?: number;
  /** after N successful issue creations every request fails with 500 */
  failAfterCreates?: number;
  linkTypes?: { id: string; name: string; inward: string; outward: string }[];
  pageSize?: number;
  /** pretend the site only has the classic /search endpoint */
  classicSearchOnly?: boolean;
};

export function createMockJira(opts: MockOptions = {}) {
  const projectKey = opts.projectKey ?? "PROJ";
  const types = opts.types ?? DEFAULT_TYPES;
  const issues = new Map<string, Issue>();
  const state = { requests: 0, creates: 0, throttled: 0, failAfterCreates: opts.failAfterCreates ?? Infinity, throttleFirst: opts.throttleFirst ?? 0 };
  const linkTypes = opts.linkTypes ?? [{ id: "10010", name: "Blocks", inward: "is blocked by", outward: "blocks" }, { id: "10011", name: "Relates", inward: "relates to", outward: "relates to" }];
  const expectedAuth = `Basic ${Buffer.from(`${opts.email ?? "me@x.io"}:${opts.token ?? "tok"}`).toString("base64")}`;

  const json = (status: number, body: unknown = null, headers: Record<string, string> = {}) =>
    new Response(body === null ? null : JSON.stringify(body), { status, headers });
  const bad = (errors: Record<string, string>) => json(400, { errorMessages: [], errors });

  const validAdf = (d: any): boolean => {
    if (!d || d.type !== "doc" || d.version !== 1 || !Array.isArray(d.content)) return false;
    const walk = (n: any): boolean => {
      if (n.type === "text") return typeof n.text === "string" && n.text.length > 0;
      return (n.content ?? []).every(walk);
    };
    return d.content.every(walk);
  };

  const matches = (jql: string, iss: Issue) => {
    const labels: string[] = iss.fields.labels ?? [];
    for (const m of jql.matchAll(/labels\s*(=|!=)\s*"([^"]+)"/g)) {
      const has = labels.includes(m[2] as string);
      if (m[1] === "=" && !has) return false;
      if (m[1] === "!=" && has) return false;
    }
    return true;
  };

  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    state.requests++;
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    const headers = init?.headers as Record<string, string>;

    if (state.throttleFirst > 0) {
      state.throttleFirst--;
      state.throttled++;
      return json(429, { message: "slow down" }, { "Retry-After": "1" });
    }
    if (state.creates >= state.failAfterCreates) return json(500, { message: "boom" });
    if (headers.Authorization !== expectedAuth) return json(401, { message: "unauthorized" });

    const path = url.pathname;
    if (method === "GET" && path === `/rest/api/3/project/${projectKey}`) return json(200, { key: projectKey, issueTypes: types });
    if (method === "GET" && path.startsWith("/rest/api/3/project/")) return json(404, { errorMessages: ["No project could be found"] });

    if (method === "POST" && path === "/rest/api/3/issue") {
      const f = body.fields ?? {};
      const type = types.find((t) => t.id === f.issuetype?.id);
      if (f.project?.key !== projectKey) return bad({ project: "project is required" });
      if (!type) return bad({ issuetype: "valid issue type is required" });
      if (typeof f.summary !== "string" || !f.summary.trim() || f.summary.length > 255) return bad({ summary: "summary is required (max 255)" });
      if (!validAdf(f.description)) return bad({ description: "Operation value must be an Atlassian Document" });
      if ((f.labels ?? []).some((l: string) => /\s/.test(l))) return bad({ labels: "labels cannot contain spaces" });
      for (const field of opts.noScreen?.[type.name] ?? []) {
        if (field in f) return bad({ [field]: `Field '${field}' cannot be set. It is not on the appropriate screen, or unknown.` });
      }
      if (f.duedate !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(f.duedate)) return bad({ duedate: "Error parsing date" });
      const parent = f.parent?.key ? issues.get(f.parent.key) : undefined;
      if (f.parent?.key && !parent) return bad({ parent: "parent issue does not exist" });
      if (type.subtask) {
        if (!parent) return bad({ parent: "Sub-tasks must have a parent" });
        if (parent.type.subtask || parent.type.hierarchyLevel === 1) return bad({ parent: "Sub-task parent must be a standard issue" });
      } else if (type.hierarchyLevel === 1) {
        if (parent) return bad({ parent: "Epics cannot have a parent" });
      } else if (parent && parent.type.hierarchyLevel !== 1) return bad({ parent: "Parent must be an epic" });

      const n = issues.size + 1;
      const issue: Issue = { id: String(20000 + n), key: `${projectKey}-${n}`, type, fields: { ...f, labels: f.labels ?? [] }, links: [] };
      issues.set(issue.key, issue);
      state.creates++;
      return json(201, { id: issue.id, key: issue.key });
    }

    if (method === "PUT" && path.startsWith("/rest/api/3/issue/")) {
      const iss = issues.get(path.split("/").pop() as string);
      if (!iss) return json(404, {});
      for (const op of body?.update?.labels ?? []) if (op.add && !iss.fields.labels.includes(op.add)) iss.fields.labels.push(op.add);
      return json(204);
    }
    if (method === "GET" && path.startsWith("/rest/api/3/issue/")) {
      const iss = issues.get(path.split("/").pop() as string);
      if (!iss) return json(404, {});
      return json(200, {
        key: iss.key,
        fields: { issuelinks: iss.links.map((l) => ({ type: { id: l.type }, ...(l.side === "in" ? { inwardIssue: { key: l.other } } : { outwardIssue: { key: l.other } }) })) },
      });
    }
    if (method === "GET" && path === "/rest/api/3/issueLinkType") return json(200, { issueLinkTypes: linkTypes });
    if (method === "POST" && path === "/rest/api/3/issueLink") {
      const lt = linkTypes.find((t) => t.name === body.type?.name);
      const inward = issues.get(body.inwardIssue?.key);
      const outward = issues.get(body.outwardIssue?.key);
      if (!lt || !inward || !outward) return json(404, { errorMessages: ["link type or issue not found"] });
      // "outward blocks inward": the OUTWARD issue is the prerequisite
      outward.links.push({ type: lt.id, other: inward.key, side: "out" });
      inward.links.push({ type: lt.id, other: outward.key, side: "in" });
      return json(201);
    }

    const isNewSearch = path === "/rest/api/3/search/jql";
    if (method === "POST" && (isNewSearch || path === "/rest/api/3/search")) {
      if (isNewSearch && opts.classicSearchOnly) return json(410, { errorMessages: ["removed"] });
      const all = [...issues.values()].filter((i) => matches(body.jql, i));
      const size = opts.pageSize ?? 100;
      const out = (list: Issue[]) => list.map((i) => ({ id: i.id, key: i.key, fields: { labels: i.fields.labels } }));
      if (isNewSearch) {
        const start = body.nextPageToken ? Number(body.nextPageToken) : 0;
        const page = all.slice(start, start + size);
        return json(200, { issues: out(page), ...(start + size < all.length ? { nextPageToken: String(start + size) } : {}) });
      }
      const start = body.startAt ?? 0;
      return json(200, { issues: out(all.slice(start, start + size)), total: all.length });
    }
    return json(404, { errorMessages: [`unhandled ${method} ${path}`] });
  }) as typeof fetch;

  return { fetch: fetchImpl, issues, state, projectKey };
}
