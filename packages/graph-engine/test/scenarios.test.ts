import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { MethodologyGraph } from "@freelance/ontology";
import { describe, expect, it } from "vitest";
import { explorePaths, resolveEntryPoints, validateGraph } from "../src";

const dir = join(__dirname, "../../../graphs/data-science");
const graph = MethodologyGraph.parse({
  nodes: JSON.parse(readFileSync(join(dir, "v1/nodes.json"), "utf8")),
  transitions: JSON.parse(readFileSync(join(dir, "v1/transitions.json"), "utf8")),
});

describe("data-science v1 graph", () => {
  it("has no validation errors", () => {
    expect(validateGraph(graph).filter((i) => i.level === "error")).toEqual([]);
  });
  for (const file of readdirSync(join(dir, "scenarios"))) {
    const s = JSON.parse(readFileSync(join(dir, "scenarios", file), "utf8"));
    it(`scenario ${s.name}`, () => {
      const entry = resolveEntryPoints(graph, s.context).find((c) => c.eligible);
      expect(entry?.nodeId).toBe(s.expectedEntry);
      const paths = explorePaths(graph, s.expectedEntry, s.context);
      expect(paths.some((p) => s.expectedPathContains.every((id: string) => p.includes(id)))).toBe(
        true,
      );
    });
  }
});
