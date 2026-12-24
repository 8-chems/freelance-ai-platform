"use client";

import type { ReactNode } from "react";
import type { Fact } from "./mcp";

const MARKER = /\s?\[fact:([0-9a-f-]{36})\]/g;

/** Remove `[fact:<uuid>]` markers (used for display and plain-text / markdown export). */
export function stripCitations(text: string): string {
  return text.replace(MARKER, "");
}

/** Render inline markdown (`**bold**`, `*italic*`, `` `code` ``) safely into React nodes. */
function renderInline(line: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const tokenRe = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g;
  let last = 0;
  let idx = 0;

  for (const m of line.matchAll(tokenRe)) {
    const at = m.index ?? 0;
    if (at > last) nodes.push(line.slice(last, at));
    const raw = m[0];
    if (raw.startsWith("**") && raw.endsWith("**")) {
      nodes.push(<strong key={`${keyPrefix}-b-${idx++}`}>{raw.slice(2, -2)}</strong>);
    } else if (raw.startsWith("`") && raw.endsWith("`")) {
      nodes.push(<code key={`${keyPrefix}-c-${idx++}`}>{raw.slice(1, -1)}</code>);
    } else if (raw.startsWith("*") && raw.endsWith("*")) {
      nodes.push(<em key={`${keyPrefix}-i-${idx++}`}>{raw.slice(1, -1)}</em>);
    }
    last = at + raw.length;
  }
  if (last < line.length) nodes.push(line.slice(last));
  return nodes;
}

/**
 * Renders an AI answer with clean Markdown formatting (headings, bullets, numbered lists,
 * bold, italic, inline code) and without `[fact:<uuid>]` citation markers.
 */
export function CitedText({
  text,
}: {
  text: string;
  facts?: Fact[];
  onCite?: (factId: string) => void;
}) {
  const cleaned = stripCitations(text).replace(/\r\n/g, "\n").trim();
  const lines = cleaned.split("\n");
  const blocks: ReactNode[] = [];

  let i = 0;
  let bIdx = 0;
  while (i < lines.length) {
    const raw = lines[i] ?? "";
    const trimmed = raw.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Heading (#, ##, ###)
    const headingMatch = /^#{1,4}\s+(.*)$/.exec(trimmed);
    if (headingMatch) {
      blocks.push(<h4 key={`h-${bIdx++}`}>{renderInline(headingMatch[1] ?? "", `h-${bIdx}`)}</h4>);
      i++;
      continue;
    }

    // Unordered list (- item or * item)
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: ReactNode[] = [];
      let itemIdx = 0;
      while (i < lines.length && /^[-*•]\s+/.test((lines[i] ?? "").trim())) {
        const content = (lines[i] ?? "").trim().replace(/^[-*•]\s+/, "");
        items.push(
          <li key={`ul-${bIdx}-${itemIdx++}`}>{renderInline(content, `ul-${bIdx}-${itemIdx}`)}</li>,
        );
        i++;
      }
      blocks.push(<ul key={`ul-${bIdx++}`}>{items}</ul>);
      continue;
    }

    // Ordered list (1. item)
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: ReactNode[] = [];
      let itemIdx = 0;
      while (i < lines.length && /^\d+\.\s+/.test((lines[i] ?? "").trim())) {
        const content = (lines[i] ?? "").trim().replace(/^\d+\.\s+/, "");
        items.push(
          <li key={`ol-${bIdx}-${itemIdx++}`}>{renderInline(content, `ol-${bIdx}-${itemIdx}`)}</li>,
        );
        i++;
      }
      blocks.push(<ol key={`ol-${bIdx++}`}>{items}</ol>);
      continue;
    }

    // Paragraph (consecutive non-empty, non-list lines)
    const pLines: string[] = [];
    while (i < lines.length) {
      const t = (lines[i] ?? "").trim();
      if (!t || /^#{1,4}\s+/.test(t) || /^[-*•]\s+/.test(t) || /^\d+\.\s+/.test(t)) break;
      pLines.push(t);
      i++;
    }
    blocks.push(
      <p key={`p-${bIdx++}`}>
        {pLines.map((pl, j) => (
          <span key={`pl-${bIdx}-${j}`}>
            {j > 0 && <br />}
            {renderInline(pl, `pl-${bIdx}-${j}`)}
          </span>
        ))}
      </p>,
    );
  }

  return <div className="ai-prose">{blocks}</div>;
}
