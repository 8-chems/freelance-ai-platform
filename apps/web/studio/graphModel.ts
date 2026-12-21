/**
 * Pure graph logic (no React): condition evaluation, layered layout, path inference review,
 * and semantic domain classification. Kept separate so it can be unit-tested.
 */
import type { GraphFact, MethodNode, MethodologyGraph, PlanResult } from "./types";

/* ====================================================================== */
/* 1. Mini json-logic (the subset used by methodology transition `when`)   */
/* ====================================================================== */

const UNKNOWN = Symbol("unknown");
type Val = unknown;
type Ctx = Record<string, unknown>;

function getVar(path: string, ctx: Ctx): Val {
  let cur: unknown = ctx;
  for (const part of path.split(".")) {
    if (cur !== null && typeof cur === "object" && part in (cur as object)) {
      cur = (cur as Record<string, unknown>)[part];
    } else {
      return UNKNOWN;
    }
  }
  return cur;
}

const truthy = (v: Val) => !(v === false || v === 0 || v === "" || v === null || v === undefined);

function looseEq(a: Val, b: Val): boolean {
  if (a === b) return true;
  if (a == null || b == null || typeof a === "object" || typeof b === "object") return false;
  return String(a) === String(b);
}

function evaluate(node: unknown, ctx: Ctx): Val {
  if (Array.isArray(node)) return node.map((n) => evaluate(n, ctx));
  if (node === null || typeof node !== "object") return node;
  const entries = Object.entries(node as Record<string, unknown>);
  if (entries.length !== 1) return UNKNOWN;
  const [op, raw] = entries[0] as [string, unknown];
  const args = Array.isArray(raw) ? raw : [raw];

  switch (op) {
    case "var": {
      const path = args[0];
      if (typeof path !== "string") return UNKNOWN;
      const v = getVar(path, ctx);
      return v === UNKNOWN && args.length > 1 ? args[1] : v;
    }
    case "and": {
      let unknown = false;
      for (const a of args) {
        const v = evaluate(a, ctx);
        if (v === UNKNOWN) unknown = true;
        else if (!truthy(v)) return false;
      }
      return unknown ? UNKNOWN : true;
    }
    case "or": {
      let unknown = false;
      for (const a of args) {
        const v = evaluate(a, ctx);
        if (v === UNKNOWN) unknown = true;
        else if (truthy(v)) return true;
      }
      return unknown ? UNKNOWN : false;
    }
    case "!":
    case "!!": {
      const v = evaluate(args[0], ctx);
      if (v === UNKNOWN) return UNKNOWN;
      return op === "!" ? !truthy(v) : truthy(v);
    }
    case "==":
    case "===":
    case "!=":
    case "!==": {
      const a = evaluate(args[0], ctx);
      const b = evaluate(args[1], ctx);
      if (a === UNKNOWN || b === UNKNOWN) return UNKNOWN;
      const eq = op === "===" || op === "!==" ? a === b || looseEq(a, b) : looseEq(a, b);
      return op.startsWith("!") ? !eq : eq;
    }
    case ">":
    case ">=":
    case "<":
    case "<=": {
      const a = evaluate(args[0], ctx);
      const b = evaluate(args[1], ctx);
      if (a === UNKNOWN || b === UNKNOWN) return UNKNOWN;
      const x = Number(a);
      const y = Number(b);
      if (Number.isNaN(x) || Number.isNaN(y)) return false;
      return op === ">" ? x > y : op === ">=" ? x >= y : op === "<" ? x < y : x <= y;
    }
    case "in": {
      const needle = evaluate(args[0], ctx);
      const hay = evaluate(args[1], ctx);
      if (needle === UNKNOWN || hay === UNKNOWN) return UNKNOWN;
      if (typeof hay === "string") return hay.includes(String(needle));
      if (Array.isArray(hay)) return hay.some((h) => looseEq(h, needle));
      return false;
    }
    default:
      return UNKNOWN;
  }
}

export type CondResult = "none" | "true" | "false" | "unknown";

/** Evaluates a transition condition against the inferred project context. */
export function evalCondition(when: unknown, ctx: Ctx): CondResult {
  if (when === null || when === undefined || when === true) return "none";
  const v = evaluate(when, ctx);
  if (v === UNKNOWN) return "unknown";
  return truthy(v) ? "true" : "false";
}

/** Names of context variables a condition depends on. */
export function conditionVars(when: unknown, acc = new Set<string>()): Set<string> {
  if (Array.isArray(when)) {
    for (const w of when) conditionVars(w, acc);
  } else if (when !== null && typeof when === "object") {
    for (const [op, raw] of Object.entries(when as Record<string, unknown>)) {
      if (op === "var") {
        const p = Array.isArray(raw) ? raw[0] : raw;
        if (typeof p === "string") acc.add(p);
      } else {
        conditionVars(raw, acc);
      }
    }
  }
  return acc;
}

const OP_LABEL: Record<string, string> = {
  "==": "=",
  "===": "=",
  "!=": "≠",
  "!==": "≠",
  ">": ">",
  ">=": "≥",
  "<": "<",
  "<=": "≤",
};

/** Human-readable rendering of a condition ("" when unconditional). */
export function describeCondition(when: unknown): string {
  if (when === null || when === undefined || when === true) return "";
  const show = (n: unknown): string => {
    if (n === null || typeof n !== "object") return String(n);
    if (Array.isArray(n)) return n.map(show).join(", ");
    const entries = Object.entries(n as Record<string, unknown>);
    if (entries.length !== 1) return "…";
    const [op, raw] = entries[0] as [string, unknown];
    const args = Array.isArray(raw) ? raw : [raw];
    if (op === "var") return String(args[0]);
    if (op in OP_LABEL) return `${show(args[0])} ${OP_LABEL[op]} ${show(args[1])}`;
    if (op === "and") return args.map(show).join(" AND ");
    if (op === "or") return args.map(show).join(" OR ");
    if (op === "!") return `NOT ${show(args[0])}`;
    if (op === "!!") return show(args[0]);
    if (op === "in") return `${show(args[0])} in ${show(args[1])}`;
    return JSON.stringify(n).slice(0, 40);
  };
  // A bare `{"var": "x"}` reads better as "x = true".
  if (typeof when === "object" && when !== null && "var" in when) return `${show(when)} = true`;
  return show(when);
}

/* ====================================================================== */
/* 2. Capability helpers                                                  */
/* ====================================================================== */

const CAP_RANK: Record<string, number> = {
  independent: 0,
  collaborate: 1,
  upskill: 2,
  unsupported: 3,
};

/** The most limiting status among a node's skills (the old UI only looked at the first skill). */
export function worstCapability(
  list: { skill: string; status: string }[] | undefined,
): string | null {
  if (!list || list.length === 0) return null;
  let worst = list[0]?.status ?? "independent";
  for (const c of list) if ((CAP_RANK[c.status] ?? 0) > (CAP_RANK[worst] ?? 0)) worst = c.status;
  return worst;
}

/* ====================================================================== */
/* 3. Layered layout for the methodology graph (top → bottom)              */
/* ====================================================================== */

export const NODE_W = 196;
export const NODE_H = 68;
const H_GAP = 30;
const V_GAP = 56;
const MARGIN = 24;

export type EdgeState = "taken" | "skipped" | "unknown" | "idle";

export type PlacedNode = { id: string; x: number; y: number; layer: number; node: MethodNode };
export type PlacedEdge = {
  id: string;
  from: string;
  to: string;
  back: boolean;
  /** Routed through the right-hand side lane (loop-backs and edges that skip layers) → drawn with a compact badge. */
  lane: boolean;
  path: string;
  label: { x: number; y: number };
  text: string;
  cond: CondResult;
  state: EdgeState;
};
export type MethodLayout = {
  nodes: PlacedNode[];
  edges: PlacedEdge[];
  width: number;
  height: number;
};

export function layoutMethodology(
  graph: MethodologyGraph,
  activeIds: Set<string>,
  ctx: Ctx,
): MethodLayout {
  const ids = graph.nodes.map((n) => n.id);
  const idSet = new Set(ids);
  const transitions = graph.transitions.filter(
    (t) => idSet.has(t.from) && idSet.has(t.to) && t.from !== t.to,
  );

  // --- 1. break cycles (DFS back edges) ---
  const out = new Map<string, string[]>();
  const indeg = new Map<string, number>(ids.map((i) => [i, 0]));
  for (const t of transitions) {
    out.set(t.from, [...(out.get(t.from) ?? []), t.to]);
    indeg.set(t.to, (indeg.get(t.to) ?? 0) + 1);
  }
  const roots = ids.filter((i) => (indeg.get(i) ?? 0) === 0);
  const color = new Map<string, 0 | 1 | 2>();
  const backEdges = new Set<string>();
  const visit = (u: string) => {
    color.set(u, 1);
    for (const v of out.get(u) ?? []) {
      if (color.get(v) === 1) backEdges.add(`${u}->${v}`);
      else if (!color.get(v)) visit(v);
    }
    color.set(u, 2);
  };
  for (const r of roots.length ? roots : ids.slice(0, 1)) if (!color.get(r)) visit(r);
  for (const i of ids) if (!color.get(i)) visit(i);

  // --- 2. longest-path layering on the DAG ---
  const dag = transitions.filter((t) => !backEdges.has(`${t.from}->${t.to}`));
  const layer = new Map<string, number>(ids.map((i) => [i, 0]));
  for (let pass = 0; pass < ids.length; pass++) {
    let changed = false;
    for (const t of dag) {
      const next = (layer.get(t.from) ?? 0) + 1;
      if (next > (layer.get(t.to) ?? 0)) {
        layer.set(t.to, next);
        changed = true;
      }
    }
    if (!changed) break;
  }

  // --- 3. order inside layers (one barycenter pass, stable) ---
  const maxLayer = Math.max(0, ...layer.values());
  const byLayer: string[][] = Array.from({ length: maxLayer + 1 }, () => []);
  for (const i of ids) byLayer[layer.get(i) ?? 0]?.push(i);
  const order = new Map<string, number>();
  byLayer[0]?.forEach((id, idx) => order.set(id, idx));
  for (let l = 1; l <= maxLayer; l++) {
    const row = byLayer[l] ?? [];
    const score = (id: string) => {
      const preds = dag.filter((t) => t.to === id).map((t) => order.get(t.from) ?? 0);
      return preds.length ? preds.reduce((a, b) => a + b, 0) / preds.length : ids.indexOf(id);
    };
    row.sort((a, b) => score(a) - score(b) || ids.indexOf(a) - ids.indexOf(b));
    row.forEach((id, idx) => order.set(id, idx));
  }

  // --- 4. coordinates ---
  const widest = Math.max(1, ...byLayer.map((r) => r.length));
  const innerW = widest * NODE_W + (widest - 1) * H_GAP;
  const isLane = (t: { from: string; to: string }) =>
    backEdges.has(`${t.from}->${t.to}`) || (layer.get(t.to) ?? 0) - (layer.get(t.from) ?? 0) > 1;
  const laneIds = transitions.filter(isLane).map((t) => t.id);
  const gutter = laneIds.length ? 22 + laneIds.length * 16 : 0;
  const width = innerW + MARGIN * 2 + gutter;
  const pos = new Map<string, { x: number; y: number }>();
  byLayer.forEach((row, l) => {
    const rowW = row.length * NODE_W + (row.length - 1) * H_GAP;
    const x0 = MARGIN + (innerW - rowW) / 2;
    row.forEach((id, i) =>
      pos.set(id, { x: x0 + i * (NODE_W + H_GAP), y: MARGIN + l * (NODE_H + V_GAP) }),
    );
  });
  const height = MARGIN * 2 + (maxLayer + 1) * NODE_H + maxLayer * V_GAP;

  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
  const nodes: PlacedNode[] = ids.map((id) => ({
    id,
    x: pos.get(id)?.x ?? 0,
    y: pos.get(id)?.y ?? 0,
    layer: layer.get(id) ?? 0,
    node: nodeById.get(id) as MethodNode,
  }));

  // --- 5. edges (spread anchor points so parallel edges don't overlap) ---
  const outFwd = new Map<string, string[]>();
  const inFwd = new Map<string, string[]>();
  for (const t of dag.filter((x) => !isLane(x))) {
    outFwd.set(t.from, [...(outFwd.get(t.from) ?? []), t.id]);
    inFwd.set(t.to, [...(inFwd.get(t.to) ?? []), t.id]);
  }
  const anchor = (list: string[] | undefined, id: string, cx: number) => {
    const k = list?.length ?? 1;
    const i = Math.max(0, list?.indexOf(id) ?? 0);
    return cx + (i - (k - 1) / 2) * Math.min(26, (NODE_W - 40) / Math.max(1, k - 1));
  };

  const edges: PlacedEdge[] = transitions.map((t) => {
    const a = pos.get(t.from) as { x: number; y: number };
    const b = pos.get(t.to) as { x: number; y: number };
    const back = backEdges.has(`${t.from}->${t.to}`);
    const lane = isLane(t);
    const cond = evalCondition(t.when, ctx);
    const bothActive = activeIds.has(t.from) && activeIds.has(t.to);
    // Loop-backs (iteration) are only "on the path" when their condition is explicitly true.
    const state: EdgeState = back
      ? cond === "true"
        ? "taken"
        : cond === "false"
          ? "skipped"
          : "idle"
      : cond === "false"
        ? "skipped"
        : bothActive
          ? cond === "unknown"
            ? "unknown"
            : "taken"
          : "idle";

    let path: string;
    let label: { x: number; y: number };
    if (lane) {
      // leave A on its right side, run down/up a dedicated lane, enter B on its right side
      const k = laneIds.indexOf(t.id);
      const laneX = MARGIN + innerW + 22 + k * 16;
      const x1 = a.x + NODE_W;
      const y1 = a.y + NODE_H / 2;
      const x2 = b.x + NODE_W + 2;
      const y2 = b.y + NODE_H / 2;
      path = `M ${x1} ${y1} C ${laneX + 14} ${y1}, ${laneX + 14} ${y2}, ${x2} ${y2}`;
      label = { x: laneX + 8, y: (y1 + y2) / 2 };
    } else {
      const x1 = anchor(outFwd.get(t.from), t.id, a.x + NODE_W / 2);
      const y1 = a.y + NODE_H;
      const x2 = anchor(inFwd.get(t.to), t.id, b.x + NODE_W / 2);
      const y2 = b.y;
      const dy = (y2 - y1) / 2;
      path = `M ${x1} ${y1} C ${x1} ${y1 + dy}, ${x2} ${y2 - dy}, ${x2} ${y2 - 2}`;
      label = { x: (x1 + x2) / 2, y: (y1 + y2) / 2 };
    }
    return {
      id: t.id,
      from: t.from,
      to: t.to,
      back,
      lane,
      path,
      label,
      text: describeCondition(t.when),
      cond,
      state,
    };
  });

  return { nodes, edges, width, height };
}

/* ====================================================================== */
/* 4. Inference review                                                    */
/* ====================================================================== */

export type IssueSeverity = "ok" | "info" | "warn" | "error";
export type InferenceIssue = {
  code:
    | "ok"
    | "noPlan"
    | "unknownNode"
    | "noEntry"
    | "unreachable"
    | "conflict"
    | "blocked"
    | "noTerminal"
    | "gaps"
    | "missingContext"
    | "branchSkipped";
  severity: IssueSeverity;
  params: Record<string, string | number>;
};

export function reviewInference(
  graph: MethodologyGraph,
  plan: PlanResult | null,
  layout: MethodLayout,
): InferenceIssue[] {
  if (!plan) return [{ code: "noPlan", severity: "info", params: {} }];

  const issues: InferenceIssue[] = [];
  const nameOf = (id: string) => graph.nodes.find((n) => n.id === id)?.name ?? id;
  const known = new Set(graph.nodes.map((n) => n.id));
  const active = new Set(plan.planNodes.map((n) => n.id));

  for (const id of active) {
    if (!known.has(id)) issues.push({ code: "unknownNode", severity: "error", params: { id } });
  }

  const entry = plan.entryNode ?? plan.planNodes[0]?.id ?? null;
  if (!plan.entryNode) issues.push({ code: "noEntry", severity: "warn", params: {} });

  // reachability from the entry through transitions that are usable in this context
  const usable = layout.edges.filter((e) => e.state === "taken" || e.state === "unknown");
  const reach = new Set<string>(entry ? [entry] : []);
  for (let i = 0; i < graph.nodes.length; i++) {
    let grew = false;
    for (const e of usable) {
      if (reach.has(e.from) && !reach.has(e.to)) {
        reach.add(e.to);
        grew = true;
      }
    }
    if (!grew) break;
  }
  // A plan step that cannot be reached is a *conflict* when the only way in is a transition
  // whose condition is false in this context; otherwise it is simply unreachable.
  // (A ruled-out edge between two active steps is fine when the target is reached another way.)
  for (const id of active) {
    if (!known.has(id) || reach.has(id)) continue;
    const blocker = layout.edges.find(
      (e) => e.to === id && e.state === "skipped" && active.has(e.from),
    );
    if (blocker) {
      issues.push({
        code: "conflict",
        severity: "error",
        params: { from: nameOf(blocker.from), to: nameOf(id), cond: blocker.text },
      });
    } else {
      issues.push({ code: "unreachable", severity: "warn", params: { name: nameOf(id) } });
    }
  }

  if (plan.blockedAtNodeId) {
    issues.push({
      code: "blocked",
      severity: "error",
      params: { name: nameOf(plan.blockedAtNodeId) },
    });
  } else if (!plan.reachedTerminal) {
    issues.push({ code: "noTerminal", severity: "warn", params: {} });
  }

  // capability gaps
  const gapSkills = new Set<string>();
  for (const n of plan.planNodes) {
    for (const c of plan.capabilityReport?.[n.id] ?? []) {
      if (c.status !== "independent") gapSkills.add(c.skill);
    }
  }
  if (gapSkills.size) {
    issues.push({
      code: "gaps",
      severity: "warn",
      params: { count: gapSkills.size, skills: [...gapSkills].slice(0, 6).join(", ") },
    });
  }

  // which context variables are missing for branching decisions out of active nodes?
  const missing = new Set<string>();
  const ctx = plan.inferredContext ?? {};
  const byId = new Map(graph.transitions.map((t) => [t.id, t]));
  for (const e of layout.edges) {
    if (e.back || !active.has(e.from) || e.cond !== "unknown") continue; // loop conditions are not planning gaps
    for (const v of conditionVars(byId.get(e.id)?.when)) {
      if (!(v in ctx)) missing.add(v);
    }
  }
  if (missing.size) {
    issues.push({
      code: "missingContext",
      severity: "info",
      params: { vars: [...missing].join(", ") },
    });
  }

  const skipped = layout.edges.filter((e) => e.state === "skipped" && active.has(e.from)).length;
  if (skipped) issues.push({ code: "branchSkipped", severity: "info", params: { count: skipped } });

  if (!issues.some((i) => i.severity === "error" || i.severity === "warn")) {
    issues.unshift({ code: "ok", severity: "ok", params: {} });
  }
  return issues;
}

/* ====================================================================== */
/* 5. Freelancer knowledge graph: domains come from the standard vocabulary */
/* ====================================================================== */

import type { DomainId, Resolution } from "./vocabulary/vocabulary";
export type { DomainId } from "./vocabulary/vocabulary";

export type DomainDef = { id: DomainId; color: string };

/** Display order and colours of the domains (ids and meaning are defined by the vocabulary). */
export const DOMAINS: DomainDef[] = [
  { id: "dom-ml", color: "#10b981" },
  { id: "dom-llm", color: "#a78bfa" },
  { id: "dom-de", color: "#38bdf8" },
  { id: "dom-ops", color: "#f59e0b" },
  { id: "dom-gov", color: "#f472b6" },
];
export const OTHER_DOMAIN: DomainDef = { id: "dom-other", color: "#94a3b8" };
const DOMAIN_BY_ID = new Map<DomainId, DomainDef>([...DOMAINS, OTHER_DOMAIN].map((d) => [d.id, d]));

/** A fact's domain = its standard term's domain; for a proposed new term, the suggested domain. */
export function domainOf(res: Resolution): DomainDef {
  const id = res.term ? res.term.domain : res.proposal.domain;
  return DOMAIN_BY_ID.get(id) ?? OTHER_DOMAIN;
}

/** `fact` is the strongest evidence; `members` are all facts merged into this node. */
export type FactRow = {
  fact: GraphFact;
  members: GraphFact[];
  res: Resolution;
  y: number;
  /** broader parent label in the taxonomy (from vocabulary.broader or SUBSKILL_OF) */
  parentLabel?: string;
  /** semantic term category (language, library, model, method, cloud, regulation, sector, spoken, etc.) */
  category: string;
};
export type TaxonomyGroup = {
  label: string;
  isInferredParent: boolean;
  y: number;
  rows: FactRow[];
};
export type DomainBlock = {
  domain: DomainDef;
  y: number;
  h: number;
  rows: FactRow[];
  /** hierarchical sub-groups (parent concept or category) inside this domain */
  groups: TaxonomyGroup[];
};
export type FreelanceLayout = {
  blocks: DomainBlock[];
  height: number;
  hubY: number;
  total: number;
  categoryCounts: { category: string; count: number }[];
};

export const FL = {
  hubX: 10,
  hubW: 102,
  domX: 142,
  domW: 132,
  taxX: 304,
  taxW: 148,
  factX: 482,
  factW: 248,
  rowH: 54,
  rowGap: 8,
  blockGap: 22,
  top: 20,
};

/**
 * Groups facts by the domain of their standard term, then by their broader taxonomy parent or category.
 * Facts that map to the same standard term (e.g. "xgboost", "XG Boost", "XGBoost 2.0") are merged into ONE node.
 */
export function layoutFreelance(
  facts: GraphFact[],
  resolve: (f: GraphFact) => Resolution,
  broaderOf?: (termId: string) => string | undefined,
): FreelanceLayout {
  type Merged = {
    fact: GraphFact;
    members: GraphFact[];
    res: Resolution;
    key: string;
    category: string;
    parentLabel?: string;
  };
  const merged = new Map<string, Merged>();
  for (const f of facts) {
    const res = resolve(f);
    const key = res.term ? res.term.id : `new:${res.proposal.label.toLowerCase()}`;
    const prev = merged.get(key);
    const members = [...(prev?.members ?? []), f];
    const better =
      !prev ||
      (f.yearsUsed ?? 0) > (prev.fact.yearsUsed ?? 0) ||
      ((f.yearsUsed ?? 0) === (prev.fact.yearsUsed ?? 0) &&
        f.extractionConfidence > prev.fact.extractionConfidence);
    const category =
      f.predicate === "WORKED_ON" ? "project" : res.term ? res.term.type : res.proposal.type;
    const parentLabel = res.term && broaderOf ? broaderOf(res.term.id) : undefined;
    merged.set(
      key,
      better
        ? { fact: f, members, res, key, category, ...(parentLabel ? { parentLabel } : {}) }
        : { ...(prev as Merged), members },
    );
  }

  const catCounts = new Map<string, number>();
  const groups = new Map<DomainId, { domain: DomainDef; items: Merged[] }>();
  for (const m of merged.values()) {
    catCounts.set(m.category, (catCounts.get(m.category) ?? 0) + 1);
    const d = domainOf(m.res);
    const g = groups.get(d.id) ?? { domain: d, items: [] };
    g.items.push(m);
    groups.set(d.id, g);
  }
  const ordered = [...DOMAINS, OTHER_DOMAIN]
    .map((d) => groups.get(d.id))
    .filter((g) => g !== undefined);

  let y = FL.top;
  const blocks: DomainBlock[] = [];
  for (const g of ordered) {
    // Sort by parentLabel / category so taxonomy siblings sit together
    const sorted = g.items.slice().sort((a, b) => {
      const pa = a.parentLabel ?? `~${a.category}`;
      const pb = b.parentLabel ?? `~${b.category}`;
      return (
        pa.localeCompare(pb) ||
        (b.fact.yearsUsed ?? 0) - (a.fact.yearsUsed ?? 0) ||
        b.fact.extractionConfidence - a.fact.extractionConfidence
      );
    });

    const rowsH = sorted.length * FL.rowH + (sorted.length - 1) * FL.rowGap;
    const h = Math.max(rowsH, 52);
    const rows: FactRow[] = sorted.map((m, i) => ({
      fact: m.fact,
      members: m.members,
      res: m.res,
      category: m.category,
      ...(m.parentLabel ? { parentLabel: m.parentLabel } : {}),
      y: y + (h - rowsH) / 2 + i * (FL.rowH + FL.rowGap),
    }));

    // Build taxonomy sub-groups inside the domain
    const taxMap = new Map<string, { label: string; isInferredParent: boolean; rows: FactRow[] }>();
    for (const r of rows) {
      const tLabel = r.parentLabel ?? r.category;
      const isInf = Boolean(r.parentLabel);
      const cur = taxMap.get(tLabel) ?? { label: tLabel, isInferredParent: isInf, rows: [] };
      cur.rows.push(r);
      taxMap.set(tLabel, cur);
    }
    const taxGroups: TaxonomyGroup[] = [...taxMap.values()].map((tg) => ({
      ...tg,
      y: (tg.rows[0]!.y + tg.rows[tg.rows.length - 1]!.y + FL.rowH) / 2,
    }));

    blocks.push({ domain: g.domain, y, h, rows, groups: taxGroups });
    y += h + FL.blockGap;
  }
  const height = Math.max(120, y - FL.blockGap + FL.top);
  const categoryCounts = [...catCounts.entries()]
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => b.count - a.count);
  return { blocks, height, hubY: height / 2, total: merged.size, categoryCounts };
}
