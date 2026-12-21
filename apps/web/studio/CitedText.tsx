"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import type { Fact } from "./mcp";

const MARKER = /\s?\[fact:([0-9a-f-]{36})\]/g;

/** Remove `[fact:<uuid>]` markers (used for plain-text / markdown export). */
export function stripCitations(text: string): string {
  return text.replace(MARKER, "");
}

/**
 * Renders an AI answer, turning `[fact:<uuid>]` markers into clickable chips.
 * Clicking a chip highlights the matching node in the CV graph.
 */
export function CitedText({
  text,
  facts,
  onCite,
}: {
  text: string;
  facts: Fact[];
  onCite: (factId: string) => void;
}) {
  const t = useTranslations("cite");
  const parts: ReactNode[] = [];
  let last = 0;

  for (const m of text.matchAll(MARKER)) {
    const id = m[1];
    const at = m.index ?? 0;
    if (!id) continue;
    parts.push(text.slice(last, at));
    last = at + m[0].length;

    const fact = facts.find((f) => f.id === id);
    const name = fact?.objectId ?? "?";
    parts.push(" ");
    parts.push(
      <button
        // biome-ignore lint/suspicious/noArrayIndexKey: markers are positional and static
        key={`${id}-${at}`}
        type="button"
        className="cite-chip"
        disabled={!fact}
        title={fact?.source?.quote ?? t("unknown")}
        aria-label={fact ? t("show", { name }) : t("unknown")}
        onClick={() => onCite(id)}
      >
        {name.slice(0, 22)}
      </button>,
    );
  }
  parts.push(text.slice(last));
  return <>{parts}</>;
}
