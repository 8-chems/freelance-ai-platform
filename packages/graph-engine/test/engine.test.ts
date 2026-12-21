import type { MethodologyGraph } from "@freelance/ontology";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { evalCondition, explorePaths, nextNodes, resolveEntryPoints, validateGraph } from "../src";

const mk = (
  id: string,
  category: MethodologyGraph["nodes"][number]["category"] = "development",
) => ({
  id,
  name: id,
  category,
  requiredInputs: [],
  questions: [],
  requiredSkills: [],
  hours: { min: 1, likely: 2, max: 3 },
  optional: false,
  maxVisits: 1,
});
const graph: MethodologyGraph = {
  nodes: [mk("a", "discovery"), mk("b"), mk("c"), mk("end", "terminal")],
  transitions: [
    {
      id: "t1",
      from: "a",
      to: "b",
      when: { "==": [{ var: "hasData" }, true] },
      priority: 1,
      kind: "alternative",
    },
    { id: "t2", from: "a", to: "c", when: null, priority: 0, kind: "alternative" },
    { id: "t3", from: "b", to: "end", when: null, priority: 0, kind: "sequence" },
    { id: "t4", from: "c", to: "end", when: null, priority: 0, kind: "sequence" },
  ],
};

describe("graph-engine", () => {
  it("returns unknown when a field is missing", () => {
    expect(evalCondition({ "==": [{ var: "x" }, 1] }, {})).toBe("unknown");
    expect(evalCondition({ "==": [{ var: "x" }, 1] }, { x: 1 })).toBe(true);
  });
  it("does not take transitions with unknown inputs", () => {
    expect(nextNodes(graph, { current: "a", visits: {} }, {})).toEqual(["c"]);
    expect(nextNodes(graph, { current: "a", visits: {} }, { hasData: true })).toEqual(["b"]);
  });
  it("validates a clean graph", () => {
    expect(validateGraph(graph).filter((i) => i.level === "error")).toEqual([]);
  });
  it("every explored path ends at a terminal node", () => {
    fc.assert(
      fc.property(fc.boolean(), (hasData) => {
        const paths = explorePaths(graph, "a", { hasData });
        return paths.length > 0 && paths.every((p) => p[p.length - 1] === "end");
      }),
    );
  });
  it("resolves entry points by prerequisites", () => {
    const g = {
      ...graph,
      nodes: graph.nodes.map((n) => (n.id === "a" ? { ...n, requiredInputs: ["goal"] } : n)),
    };
    expect(resolveEntryPoints(g, {})[0]?.eligible).toBe(false);
    expect(resolveEntryPoints(g, { goal: "x" })[0]?.eligible).toBe(true);
  });
});
