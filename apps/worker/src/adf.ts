import type { DescBlock } from "./contracts.js";

type AdfNode = { type: string; attrs?: Record<string, unknown>; content?: AdfNode[]; text?: string };
export type AdfDoc = { type: "doc"; version: 1; content: AdfNode[] };

const textNodes = (text: string): AdfNode[] => {
  const nodes: AdfNode[] = [];
  text.split("\n").forEach((line, i) => {
    if (i > 0) nodes.push({ type: "hardBreak" });
    if (line.length > 0) nodes.push({ type: "text", text: line }); // ADF forbids empty text nodes
  });
  return nodes;
};

/** Converts simple blocks to Atlassian Document Format (required by the Jira Cloud v3 API). */
export function toAdf(blocks: DescBlock[]): AdfDoc {
  const content: AdfNode[] = [];
  for (const b of blocks) {
    if (b.kind === "ul") {
      const items = b.items.filter((i) => i.trim());
      if (items.length) {
        content.push({
          type: "bulletList",
          content: items.map((i) => ({ type: "listItem", content: [{ type: "paragraph", content: textNodes(i.trim()) }] })),
        });
      }
    } else if (b.text.trim()) {
      content.push(
        b.kind === "h"
          ? { type: "heading", attrs: { level: 3 }, content: textNodes(b.text.trim()) }
          : { type: "paragraph", content: textNodes(b.text.trim()) },
      );
    }
  }
  if (content.length === 0) content.push({ type: "paragraph", content: [] });
  return { type: "doc", version: 1, content };
}
