/** Untrusted content (CVs, uploads, client messages) is wrapped as DATA, never concatenated into instructions. */
export function wrapUntrusted(label: string, text: string): string {
  const safe = text.replaceAll("</untrusted", "<\\/untrusted");
  return `<untrusted source="${label}">\n${safe}\n</untrusted>`;
}

/** Output filter for public chat: strip links/markup, cap length. */
export function sanitizeAssistantOutput(text: string, maxChars = 2000): string {
  return text
    .replace(/https?:\/\/\S+/g, "[link removed]")
    .replace(/<[^>]+>/g, "")
    .slice(0, maxChars);
}

/** Grounded Q&A validator: every answer sentence must cite fact ids, e.g. "[fact:<uuid>]". */
export function validateCitations(
  answer: string,
  knownFactIds: Set<string>,
): { ok: boolean; unsupported: string[] } {
  const sentences = answer.split(/(?<=[.!?])\s+/).filter((s) => s.trim().length > 0);
  const unsupported = sentences.filter((s) => {
    const ids = [...s.matchAll(/\[fact:([0-9a-f-]{36})\]/g)].map((m) => m[1] as string);
    return ids.length === 0 || ids.some((i) => !knownFactIds.has(i));
  });
  return { ok: unsupported.length === 0, unsupported };
}
