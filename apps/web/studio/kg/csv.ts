import type { RuleDef, Triple } from "./types";

/** RFC-4180 CSV: quoted fields, escaped quotes, commas/newlines inside quotes, CRLF or LF. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i] as string;
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

export function csvObjects(text: string): Record<string, string>[] {
  const [header, ...rows] = parseCsv(text);
  if (!header) return [];
  return rows.map((r) => Object.fromEntries(header.map((h, i) => [h.trim(), r[i] ?? ""])));
}

/** "amount=9000;unit=fixed;covers=A;B;C" → { amount, unit, covers: "A;B;C" } (a segment without "=" continues the previous value). */
export function parseProps(raw: string): Record<string, string> {
  const props: Record<string, string> = {};
  let last: string | null = null;
  for (const seg of raw.split(";")) {
    const eq = seg.indexOf("=");
    if (eq > 0 && /^[a-z_]+$/i.test(seg.slice(0, eq))) {
      last = seg.slice(0, eq).trim();
      props[last] = seg.slice(eq + 1);
    } else if (last && seg !== "") props[last] += `;${seg}`;
  }
  return props;
}

export const listProp = (v: string | undefined) => (v ? v.split(";").map((x) => x.trim()).filter(Boolean) : []);

export function parseTriples(text: string): Triple[] {
  return csvObjects(text).map((r) => ({
    subject: r.subject ?? "",
    predicate: r.predicate ?? "",
    object: r.object ?? "",
    status: r.status === "inferred" ? "inferred" : "asserted",
    rule: r.rule ?? "",
    premises: r.premises ? r.premises.split(" | ") : [],
    explanation: r.explanation ?? "",
    props: parseProps(r.properties ?? ""),
  }));
}

export function parseRules(text: string): RuleDef[] {
  return csvObjects(text).map((r) => ({
    rule: r.rule ?? "",
    graph: (r.graph as RuleDef["graph"]) ?? "client",
    name: r.name ?? "",
    if: r.if ?? "",
    then: r.then ?? "",
  }));
}

export type MatchRow = { candidate: string; criterion: string; weight: string; score: string; explanation: string };
export const parseMatchRows = (text: string): MatchRow[] => csvObjects(text) as unknown as MatchRow[];
