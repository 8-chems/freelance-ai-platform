import { MethodologyGraph } from "@freelance/ontology";
import nodesJson from "../../../graphs/data-science/v1/nodes.json";
import transitionsJson from "../../../graphs/data-science/v1/transitions.json";

export const DEFAULT_METHODOLOGY_GRAPH: MethodologyGraph = MethodologyGraph.parse({
  nodes: nodesJson,
  transitions: transitionsJson,
});
