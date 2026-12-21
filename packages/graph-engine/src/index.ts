import type {
  CapabilityStatus,
  Fact,
  MethodNode,
  MethodologyGraph,
  Transition,
} from "@freelance/ontology";
import jsonLogic from "json-logic-js";

// Pure functions only: no imports from ai, db or any HTTP library.

export type Context = Record<string, unknown>;
export type NodeId = string;
export type State = { current: NodeId; visits: Record<NodeId, number> };
export type Issue = { level: "error" | "warning"; code: string; message: string; ref?: string };
export type Candidate = {
  nodeId: NodeId;
  score: number;
  eligible: boolean;
  missingInputs: string[];
};
export type Path = NodeId[];
export type Field = {
  field: string;
  reason: "required_input" | "question" | "condition";
  rank: number;
};
export type CapabilityReport = Record<string, { skill: string; status: CapabilityStatus }[]>;

const node = (g: MethodologyGraph, id: NodeId): MethodNode | undefined =>
  g.nodes.find((n) => n.id === id);

function collectVars(rule: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(rule)) {
    for (const r of rule) collectVars(r, out);
  } else if (rule && typeof rule === "object") {
    for (const [k, v] of Object.entries(rule as Record<string, unknown>)) {
      if (k === "var") {
        const name = Array.isArray(v) ? v[0] : v;
        if (typeof name === "string") out.add(name);
      } else collectVars(v, out);
    }
  }
  return out;
}

const isMissing = (ctx: Context, key: string) => ctx[key] === undefined || ctx[key] === null;

/** json-logic evaluation. Returns 'unknown' when a needed field is missing. */
export function evalCondition(rule: unknown, context: Context): boolean | "unknown" {
  if (rule === undefined || rule === null) return true;
  for (const v of collectVars(rule)) if (isMissing(context, v)) return "unknown";
  return Boolean(jsonLogic.apply(rule as never, context));
}

export function unknownFieldsOf(rule: unknown, context: Context): string[] {
  return [...collectVars(rule)].filter((v) => isMissing(context, v));
}

export function validateGraph(graph: MethodologyGraph): Issue[] {
  const issues: Issue[] = [];
  const ids = new Set<string>();
  for (const n of graph.nodes) {
    if (ids.has(n.id))
      issues.push({
        level: "error",
        code: "DUPLICATE_ID",
        message: `Duplicate node id ${n.id}`,
        ref: n.id,
      });
    ids.add(n.id);
  }
  const incoming = new Map<string, number>();
  for (const t of graph.transitions) {
    if (!ids.has(t.from) || !ids.has(t.to))
      issues.push({
        level: "error",
        code: "DANGLING_EDGE",
        message: `Transition ${t.id} points to a missing node`,
        ref: t.id,
      });
    incoming.set(t.to, (incoming.get(t.to) ?? 0) + 1);
    if (t.kind === "loop" && (node(graph, t.to)?.maxVisits ?? 1) < 2)
      issues.push({
        level: "error",
        code: "LOOP_UNBOUNDED",
        message: `Loop ${t.id} targets a node whose maxVisits < 2`,
        ref: t.id,
      });
  }
  const hasSplit = graph.transitions.some((t) => t.kind === "parallel_split");
  const hasJoin = graph.transitions.some((t) => t.kind === "join");
  if (hasSplit && !hasJoin)
    issues.push({ level: "error", code: "MISSING_JOIN", message: "parallel_split without a join" });
  if (!graph.nodes.some((n) => n.category === "terminal"))
    issues.push({ level: "error", code: "NO_TERMINAL", message: "Graph has no terminal node" });
  // reachability from roots (nodes without incoming edges)
  const roots = graph.nodes.filter((n) => !incoming.has(n.id)).map((n) => n.id);
  const seen = new Set<string>(roots);
  const stack = [...roots];
  while (stack.length) {
    const cur = stack.pop() as string;
    for (const t of graph.transitions)
      if (t.from === cur && !seen.has(t.to)) {
        seen.add(t.to);
        stack.push(t.to);
      }
  }
  for (const n of graph.nodes)
    if (!seen.has(n.id))
      issues.push({
        level: "warning",
        code: "UNREACHABLE",
        message: `Node ${n.id} is unreachable`,
        ref: n.id,
      });
  return issues;
}

/** Prerequisite filtering first, then ranking. The LLM may supply scores; the engine decides eligibility. */
export function resolveEntryPoints(
  graph: MethodologyGraph,
  context: Context,
  scores: Record<NodeId, number> = {},
): Candidate[] {
  const hasIncoming = new Set(graph.transitions.map((t) => t.to));
  const pool = graph.nodes.filter((n) => !hasIncoming.has(n.id) || n.id in scores);
  return pool
    .map((n) => {
      const missingInputs = n.requiredInputs.filter((f) => isMissing(context, f));
      return {
        nodeId: n.id,
        score: scores[n.id] ?? 0,
        eligible: missingInputs.length === 0,
        missingInputs,
      };
    })
    .sort((a, b) => Number(b.eligible) - Number(a.eligible) || b.score - a.score);
}

/** Transitions with unknown conditions are NOT taken. Alternatives: highest-priority true one wins. */
export function nextNodes(graph: MethodologyGraph, state: State, context: Context): NodeId[] {
  const out = graph.transitions
    .filter((t) => t.from === state.current)
    .sort((a, b) => b.priority - a.priority);
  const taken: Transition[] = [];
  let altTaken = false;
  for (const t of out) {
    if (evalCondition(t.when, context) !== true) continue;
    if ((state.visits[t.to] ?? 0) >= (node(graph, t.to)?.maxVisits ?? 1)) continue;
    if (t.kind === "alternative") {
      if (altTaken) continue;
      altTaken = true;
    }
    taken.push(t);
  }
  return taken.map((t) => t.to);
}

export function explorePaths(
  graph: MethodologyGraph,
  entry: NodeId,
  context: Context,
  options: { maxDepth?: number; maxPaths?: number } = {},
): Path[] {
  const { maxDepth = 40, maxPaths = 20 } = options;
  const results: Path[] = [];
  const walk = (path: Path, visits: Record<string, number>) => {
    if (results.length >= maxPaths || path.length > maxDepth) return;
    const cur = path[path.length - 1] as string;
    if (node(graph, cur)?.category === "terminal") {
      results.push(path);
      return;
    }
    for (const next of nextNodes(graph, { current: cur, visits }, context))
      walk([...path, next], { ...visits, [next]: (visits[next] ?? 0) + 1 });
  };
  walk([entry], { [entry]: 1 });
  return results;
}

export function missingFields(graph: MethodologyGraph, state: State, context: Context): Field[] {
  const n = node(graph, state.current);
  const fields = new Map<string, Field>();
  const add = (field: string, reason: Field["reason"], rank: number) => {
    if (isMissing(context, field) && !fields.has(field)) fields.set(field, { field, reason, rank });
  };
  for (const f of n?.requiredInputs ?? []) add(f, "required_input", 0);
  for (const q of n?.questions ?? []) {
    if (q.required) add(q.field, "question", 1);
  }
  for (const t of graph.transitions) {
    if (t.from === state.current) {
      for (const f of unknownFieldsOf(t.when, context)) add(f, "condition", 2);
    }
  }
  for (const q of n?.questions ?? []) {
    if (!q.required) add(q.field, "question", 3);
  }
  return [...fields.values()].sort((a, b) => a.rank - b.rank);
}

const LEVEL = { novice: 0, working: 1, proficient: 2, expert: 3 } as const;

export function matchCapabilities(
  graph: MethodologyGraph,
  path: Path,
  facts: Fact[],
  collaboratorSkills: string[] = [],
): CapabilityReport {
  const report: CapabilityReport = {};
  for (const id of path) {
    const n = node(graph, id);
    if (!n) continue;
    report[id] = n.requiredSkills.map((skill) => {
      const f = facts.find(
        (x) => x.predicate === "HAS_SKILL" && x.objectId === skill && x.validTo === null,
      );
      let status: CapabilityStatus;
      if (f?.level && LEVEL[f.level] >= LEVEL.proficient) status = "independent";
      else if (f) status = "upskill";
      else if (collaboratorSkills.includes(skill)) status = "collaborate";
      else status = "unsupported";
      return { skill, status };
    });
  }
  return report;
}
