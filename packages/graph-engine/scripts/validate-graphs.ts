import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { MethodologyGraph } from "@freelance/ontology";
import { validateGraph } from "../src/index";

const root = join(process.cwd(), "../../graphs");
let failed = false;
for (const domain of readdirSync(root)) {
  for (const version of readdirSync(join(root, domain)).filter((v) => /^v\d+/.test(v))) {
    const dir = join(root, domain, version);
    if (!existsSync(join(dir, "nodes.json"))) continue;
    const graph = MethodologyGraph.parse({
      nodes: JSON.parse(readFileSync(join(dir, "nodes.json"), "utf8")),
      transitions: JSON.parse(readFileSync(join(dir, "transitions.json"), "utf8")),
    });
    const issues = validateGraph(graph);
    for (const i of issues)
      console.log(`${domain}/${version} [${i.level}] ${i.code}: ${i.message}`);
    if (issues.some((i) => i.level === "error")) failed = true;
    else console.log(`${domain}/${version}: OK`);
  }
}
process.exit(failed ? 1 : 0);
