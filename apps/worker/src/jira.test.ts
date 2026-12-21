import assert from "node:assert/strict";
import { test } from "node:test";
import { toAdf } from "./adf.js";
import { type JiraBacklogPayload, parseJiraPayload } from "./contracts.js";
import { JiraClient, TransientJiraError, loadJiraConfig } from "./jira.js";
import { formatEstimate, syncBacklog } from "./jiraSync.js";
import { DEFAULT_TYPES, createMockJira, type MockOptions } from "./jira.testkit.js";

const cfg = { baseUrl: "https://acme.atlassian.net", email: "me@x.io", token: "tok", projectKey: "PROJ" };
const noSleep = async () => {};
const setup = (o: MockOptions = {}) => {
  const mock = createMockJira(o);
  return { mock, client: new JiraClient(cfg, mock.fetch, noSleep) };
};
const p = (text: string) => [{ kind: "p" as const, text }];

const backlog = (version = 1, extra: Partial<JiraBacklogPayload> = {}): JiraBacklogPayload => ({
  engagementId: "11111111-2222-3333-4444-555555555555",
  version,
  locale: "en",
  epics: [
    {
      ref: "e-mvp", summary: "Phase 1 — MVP", description: p("MVP phase"), dueDate: "2027-02-05", dependsOn: [],
      stories: [
        { ref: "s-audit", kind: "task", summary: "Data audit", description: [{ kind: "h", text: "Goal" }, { kind: "ul", items: ["a", "b"] }], dueDate: "2027-01-15", labels: ["data"], dependsOn: [],
          subtasks: [
            { ref: "t-audit-1", summary: "Profile the data", description: p("x"), dueDate: "2027-01-12", estimateHours: 6.5 },
            { ref: "t-audit-2", summary: "Write the report", description: p("y"), dueDate: "2027-01-15", estimateHours: 4 },
          ] },
        { ref: "s-model", kind: "story", summary: "Modeling", description: p("m"), dueDate: "2027-02-05", labels: [], dependsOn: ["s-audit"],
          subtasks: [{ ref: "t-model-1", summary: "Baseline", description: p("z"), dueDate: "2027-02-01", estimateHours: 8 }] },
      ],
    },
    {
      ref: "e-prod", summary: "Phase 2 — Production", description: p("prod"), dueDate: "2027-03-05", dependsOn: ["e-mvp"],
      stories: [
        { ref: "s-deploy", kind: "story", summary: "Deployment", description: p("d"), dueDate: "2027-03-05", labels: [], dependsOn: ["s-model", "s-audit"],
          subtasks: [{ ref: "t-deploy-1", summary: "CI/CD", description: p("c"), estimateHours: 5 }] },
      ],
    },
  ],
  ...extra,
});

test("creates epics → stories/tasks → sub-tasks with deadlines, estimates and correct link direction", async () => {
  const { mock, client } = setup();
  const out = await syncBacklog(backlog(), client, cfg);
  assert.equal(out.ok, true);
  if (!out.ok) return;
  assert.deepEqual(out.counts, { epics: 2, stories: 2, tasks: 1, subtasks: 4, links: 4, reused: 0, superseded: 0 });

  const byRef = (ref: string) => [...mock.issues.values()].find((i) => i.fields.labels.includes(`ref-${ref}`))!;
  // hierarchy via `parent`
  assert.equal(byRef("e-mvp").type.name, "Epic");
  assert.equal(byRef("s-audit").type.name, "Task"); // kind "task"
  assert.equal(byRef("s-model").type.name, "Story");
  assert.equal(byRef("s-audit").fields.parent.key, byRef("e-mvp").key);
  assert.equal(byRef("t-audit-1").type.name, "Sub-task");
  assert.equal(byRef("t-audit-1").fields.parent.key, byRef("s-audit").key);
  assert.equal(byRef("s-deploy").fields.parent.key, byRef("e-prod").key);
  // deadlines + estimates (estimates on sub-tasks only, to avoid double counting)
  assert.equal(byRef("s-model").fields.duedate, "2027-02-05");
  assert.equal(byRef("e-prod").fields.duedate, "2027-03-05");
  assert.deepEqual(byRef("t-audit-1").fields.timetracking, { originalEstimate: "6h 30m" });
  assert.equal(byRef("s-audit").fields.timetracking, undefined);
  // labels: engagement, version, ref, custom
  assert.deepEqual(byRef("s-audit").fields.labels.sort(), ["data", "eng-111111112222", "plan-v1", "ref-s-audit"].sort());
  // dependencies: prerequisite "blocks" dependent
  const blocks = (pre: string, dep: string) => byRef(pre).links.some((l) => l.side === "out" && l.other === byRef(dep).key) && byRef(dep).links.some((l) => l.side === "in" && l.other === byRef(pre).key);
  assert.ok(blocks("s-audit", "s-model"));
  assert.ok(blocks("s-model", "s-deploy"));
  assert.ok(blocks("s-audit", "s-deploy"));
  assert.ok(blocks("e-mvp", "e-prod"));
  assert.ok(!blocks("s-model", "s-audit"));
  assert.equal(out.issues.find((i) => i.ref === "s-model")!.url, `https://acme.atlassian.net/browse/${byRef("s-model").key}`);
});

test("is idempotent: running twice creates nothing new and no duplicate links", async () => {
  const { mock, client } = setup();
  await syncBacklog(backlog(), client, cfg);
  const total = mock.issues.size;
  const linksBefore = [...mock.issues.values()].reduce((a, i) => a + i.links.length, 0);
  const again = await syncBacklog(backlog(), client, cfg);
  assert.equal(mock.issues.size, total);
  assert.equal([...mock.issues.values()].reduce((a, i) => a + i.links.length, 0), linksBefore);
  assert.ok(again.ok && again.counts.reused === total && again.counts.links === 0);
});

test("resumes after a failure half-way without duplicating", async () => {
  const flaky = createMockJira({ failAfterCreates: 4 });
  const client = new JiraClient(cfg, flaky.fetch, noSleep);
  await assert.rejects(() => syncBacklog(backlog(), client, cfg), TransientJiraError);
  assert.equal(flaky.issues.size, 4);
  flaky.state.failAfterCreates = Infinity; // Jira recovers; pg-boss retries the job
  const out = await syncBacklog(backlog(), client, cfg);
  assert.ok(out.ok && out.counts.reused === 4);
  assert.equal(flaky.issues.size, 9); // 2 epics + 3 stories + 4 sub-tasks, each exactly once
  assert.equal(new Set([...flaky.issues.values()].map((i) => i.fields.labels.find((l: string) => l.startsWith("ref-")))).size, 9);
});

test("skips fields that are not on the project's screens and reports a warning once", async () => {
  const { mock, client } = setup({ noScreen: { "Sub-task": ["duedate", "timetracking"] } });
  const out = await syncBacklog(backlog(), client, cfg);
  assert.ok(out.ok);
  if (!out.ok) return;
  assert.equal(out.counts.subtasks, 4);
  assert.equal(out.warnings.length, 2);
  assert.ok([...mock.issues.values()].filter((i) => i.type.subtask).every((i) => !("duedate" in i.fields) && !("timetracking" in i.fields)));
  assert.ok([...mock.issues.values()].filter((i) => !i.type.subtask).every((i) => i.type.hierarchyLevel === 1 || "duedate" in i.fields));
});

test("rides out rate limiting (429 + Retry-After)", async () => {
  const { mock, client } = setup({ throttleFirst: 3 });
  const out = await syncBacklog(backlog(), client, cfg);
  assert.ok(out.ok);
  assert.equal(mock.state.throttled, 3);
});

test("older plan versions are marked superseded and a new backlog is created", async () => {
  const { mock, client } = setup();
  await syncBacklog(backlog(1), client, cfg);
  const v1 = mock.issues.size;
  const out = await syncBacklog(backlog(2), client, cfg);
  assert.ok(out.ok && out.counts.superseded === v1 && out.counts.reused === 0);
  assert.equal(mock.issues.size, v1 * 2);
  const old = [...mock.issues.values()].filter((i) => i.fields.labels.includes("plan-v1"));
  assert.ok(old.every((i) => i.fields.labels.includes("superseded")));
  assert.ok([...mock.issues.values()].filter((i) => i.fields.labels.includes("plan-v2")).every((i) => !i.fields.labels.includes("superseded")));
});

test("paginates search results and supports the classic search endpoint", async () => {
  for (const o of [{ pageSize: 3 }, { pageSize: 2, classicSearchOnly: true }]) {
    const { mock, client } = setup(o);
    await syncBacklog(backlog(), client, cfg);
    const again = await syncBacklog(backlog(), client, cfg);
    assert.ok(again.ok && again.counts.reused === 9, JSON.stringify(o));
    assert.equal(mock.issues.size, 9);
  }
});

test("falls back to Task when there is no Story type, and reports missing types", async () => {
  const noStory = DEFAULT_TYPES.filter((t) => t.name !== "Story");
  const a = setup({ types: noStory });
  const out = await syncBacklog(backlog(), a.client, cfg);
  assert.ok(out.ok);
  const stories = [...a.mock.issues.values()].filter((i) => i.fields.labels.includes("ref-s-model") || i.fields.labels.includes("ref-s-deploy"));
  assert.ok(stories.length === 2 && stories.every((i) => i.type.name === "Task")); // planned as "story" → created as Task

  const b = await syncBacklog(backlog(), setup({ types: DEFAULT_TYPES.filter((t) => !t.subtask) }).client, cfg);
  assert.deepEqual(b, { ok: false, code: "issue_types_missing", message: "The Jira project has no Sub-task issue type." });
  const c = await syncBacklog(backlog(), setup({ types: DEFAULT_TYPES.filter((t) => t.name !== "Epic") }).client, cfg);
  assert.ok(!c.ok && c.code === "issue_types_missing");
});

test("permanent errors come back as codes, not exceptions", async () => {
  const badAuth = new JiraClient({ ...cfg, token: "wrong" }, createMockJira().fetch, noSleep);
  assert.deepEqual(await syncBacklog(backlog(), badAuth, cfg), { ok: false, code: "auth_failed", message: "Jira rejected the credentials (check JIRA_EMAIL / JIRA_API_TOKEN)." });
  const wrongProject = await syncBacklog(backlog(), setup().client, { ...cfg, projectKey: "NOPE" });
  assert.ok(!wrongProject.ok && wrongProject.code === "project_not_found");
});

test("without a Blocks link type the issues are still created and a warning is returned", async () => {
  const { client } = setup({ linkTypes: [{ id: "1", name: "Relates", inward: "relates to", outward: "relates to" }] });
  const out = await syncBacklog(backlog(), client, cfg);
  assert.ok(out.ok && out.counts.links === 0 && out.warnings.some((w) => w.includes("Blocks")));
});

test("config is opt-in and validated", () => {
  const ok = { JIRA_ENABLED: "true", JIRA_BASE_URL: "https://acme.atlassian.net/", JIRA_EMAIL: "a@b.c", JIRA_API_TOKEN: "t", JIRA_PROJECT_KEY: "PROJ" };
  assert.deepEqual(loadJiraConfig(ok), { ok: true, config: { baseUrl: "https://acme.atlassian.net", email: "a@b.c", token: "t", projectKey: "PROJ" } });
  assert.equal((loadJiraConfig({ ...ok, JIRA_ENABLED: undefined }) as { code: string }).code, "jira_disabled");
  assert.equal((loadJiraConfig({ ...ok, JIRA_API_TOKEN: undefined }) as { code: string }).code, "jira_not_configured");
  assert.equal((loadJiraConfig({ ...ok, JIRA_BASE_URL: "http://acme.atlassian.net" }) as { code: string }).code, "jira_not_configured");
  assert.equal(loadJiraConfig({ ...ok, JIRA_BASE_URL: "http://localhost:8080" }).ok, true);
  assert.equal((loadJiraConfig({ ...ok, JIRA_PROJECT_KEY: "bad key" }) as { code: string }).code, "jira_not_configured");
});

test("payload validation rejects cycles, dangling refs, bad dates and oversize input", () => {
  assert.ok(parseJiraPayload(backlog()));
  const clone = () => JSON.parse(JSON.stringify(backlog())) as JiraBacklogPayload;
  const cyc = clone(); cyc.epics[0]!.stories[0]!.dependsOn = ["s-model"]; // audit ↔ model
  assert.equal(parseJiraPayload(cyc), null);
  const dangling = clone(); dangling.epics[0]!.stories[1]!.dependsOn = ["s-nope"];
  assert.equal(parseJiraPayload(dangling), null);
  const self = clone(); self.epics[1]!.dependsOn = ["e-prod"];
  assert.equal(parseJiraPayload(self), null);
  const date = clone(); date.epics[0]!.dueDate = "2027-02-30";
  assert.equal(parseJiraPayload(date), null);
  const dup = clone(); dup.epics[1]!.stories[0]!.ref = "s-model";
  assert.equal(parseJiraPayload(dup), null);
  const label = clone(); label.epics[0]!.stories[0]!.labels = ["has space"];
  assert.equal(parseJiraPayload(label), null);
  const long = clone(); long.epics[0]!.summary = "x".repeat(256);
  assert.equal(parseJiraPayload(long), null);
  assert.equal(parseJiraPayload({ ...backlog(), engagementId: "short" }), null);
  assert.equal(parseJiraPayload(null), null);
});

test("ADF has no empty text nodes and keeps lists and line breaks", () => {
  const doc = toAdf([{ kind: "h", text: "Goal" }, { kind: "p", text: "line 1\n\nline 3" }, { kind: "ul", items: ["a", "  ", "b"] }, { kind: "p", text: "   " }]);
  assert.equal(doc.version, 1);
  assert.deepEqual(doc.content.map((n) => n.type), ["heading", "paragraph", "bulletList"]);
  assert.equal(doc.content[2]!.content!.length, 2);
  const flat = JSON.stringify(doc);
  assert.ok(!flat.includes('"text":""'));
  assert.deepEqual(toAdf([]).content, [{ type: "paragraph", content: [] }]);
  assert.equal(formatEstimate(6.5), "6h 30m");
  assert.equal(formatEstimate(0.01), "1m");
  assert.equal(formatEstimate(8), "8h");
});
