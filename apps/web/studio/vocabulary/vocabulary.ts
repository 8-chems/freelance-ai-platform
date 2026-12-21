/**
 * Controlled vocabulary: ONE canonical list of skills, tools, models, platforms, regulations, use cases…
 * reused by every graph, plan and Jira description.
 *
 * Rule: never invent a label when an existing term can express it. A label is resolved in this order
 *   1. exact label / alias (English + French, accent/case/punctuation-insensitive)
 *   2. spacing / hyphenation variants  ("XG Boost", "scikit learn")
 *   3. terms contained in a longer phrase ("Python scripting for ETL")
 *   4. small typos                      ("Tensorflw")
 * and only when none matches is a NEW term proposed — which can be mapped to an existing one (adding an alias)
 * or accepted as a custom term. Custom terms and aliases are saved and reused next time.
 */
import base from "./base.json";

export type DomainId = "dom-ml" | "dom-llm" | "dom-de" | "dom-ops" | "dom-gov" | "dom-other";
export const DOMAIN_IDS: DomainId[] = ["dom-ml", "dom-llm", "dom-de", "dom-ops", "dom-gov", "dom-other"];

export type TermType =
  | "language" | "library" | "model" | "concept" | "method" | "regulation" | "database" | "tool"
  | "devops" | "platform" | "cloud" | "system" | "usecase" | "sector" | "spoken";
export const TERM_TYPES: TermType[] = [
  "language", "library", "model", "concept", "method", "regulation", "database", "tool",
  "devops", "platform", "cloud", "system", "usecase", "sector", "spoken",
];

export type Provider = "aws" | "gcp" | "azure" | "eu" | "onprem";
export type UseCaseHint = "tabular_ml" | "forecasting" | "genai_rag" | "doc_intelligence" | "analytics_bi" | "vision";

export type Term = {
  id: string;
  label: string;
  type: TermType;
  domain: DomainId;
  aliases?: string[];
  /** more general term (XGBoost → Gradient boosting) */
  broader?: string;
  /** cloud provider this service belongs to */
  provider?: Provider;
  /** the advisor use case this term implies */
  useCase?: UseCaseHint;
  /** a system where client data typically lives (Snowflake, SharePoint, CSV…) */
  source?: boolean;
  /** added by a user, not shipped in base.json */
  custom?: boolean;
};

/** Predicates the extraction is expected to use. Anything else is flagged for review. */
export const STANDARD_PREDICATES = ["HAS_SKILL", "USES_TOOL", "WORKED_ON", "CAN_PROVIDE_SERVICE"] as const;
export type StandardPredicate = (typeof STANDARD_PREDICATES)[number];
export const isStandardPredicate = (p: string): p is StandardPredicate => (STANDARD_PREDICATES as readonly string[]).includes(p);

export type CustomData = { terms: Term[]; aliases: Record<string, string[]> };
export const EMPTY_CUSTOM: CustomData = { terms: [], aliases: {} };

export type MatchedBy = "label" | "alias" | "mapped" | "compact" | "contained" | "fuzzy";
export type Proposal = { label: string; type: TermType; domain: DomainId };
export type Resolution =
  | { status: "existing" | "custom"; term: Term; matchedBy: MatchedBy; confidence: number; related: Term[]; original: string }
  | { status: "new"; term: null; proposal: Proposal; suggestions: Term[]; original: string };

/* ------------------------------------------------------------------ text helpers */

/** accent-, case- and punctuation-insensitive key; drops version numbers ("Python 3.11" → "python"). */
export function normalize(raw: string): string {
  const folded = raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9+#.]+/g, " ")
    .replace(/\.+(?=\s|$)/g, "")
    .trim();
  const tokens = folded.split(/\s+/).filter(Boolean);
  // version numbers and connectors ("&", "and", "et") are not content: "HTML & CSS" ≡ "HTML/CSS" ≡ "html and css"
  const kept = tokens.length > 1 ? tokens.filter((t) => !/^v?\d+(\.\d+)*$/.test(t) && t !== "and" && t !== "et") : tokens;
  return (kept.length ? kept : tokens).join(" ");
}

const slug = (s: string) => normalize(s).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "term";
const cleanLabel = (raw: string) => raw.replace(/\s+/g, " ").trim().replace(/^[-•*]\s*/, "");

/** Single-token keys this short or this ambiguous only match when they ARE the whole label. */
const AMBIGUOUS_SHORT = new Set(["go", "r", "bi", "c", "pg", "tf", "ts", "js", "py", "it"]);

/** Damerau–Levenshtein distance with an early exit above `max`. */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) (d[0] as number[])[j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min((d[i - 1] as number[])[j]! + 1, (d[i] as number[])[j - 1]! + 1, (d[i - 1] as number[])[j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, (d[i - 2] as number[])[j - 2]! + 1);
      (d[i] as number[])[j] = v;
    }
  }
  return (d[a.length] as number[])[b.length] as number;
}

/** Heuristics used ONLY to suggest a domain/type for a proposed new term. */
const DOMAIN_HINTS: [DomainId, RegExp][] = [
  ["dom-llm", /\b(llm\w*|rag|gpt\w*|prompt\w*|embedding\w*|agent\w*|genai|generative|retrieval|vector)\b/],
  ["dom-gov", /\b(gdpr|rgpd|pii|compliance|conformite|privacy|confidentialite|security|securite|governance|gouvernance|audit)\b/],
  ["dom-de", /\b(sql|etl|elt|pipeline\w*|warehouse|spark|kafka|airflow|database|data lake|bi|dashboard\w*)\b/],
  ["dom-ops", /\b(cloud|docker|kubernetes|deploy\w*|devops|ci|cd|api\w*|server\w*|infra\w*|monitoring)\b/],
  ["dom-ml", /\b(ml|model\w*|predict\w*|forecast\w*|prevision\w*|regression|classification|clustering|statistic\w*|neural|learning|apprentissage)\b/],
];
const TYPE_BY_PREDICATE: Record<string, TermType> = { USES_TOOL: "tool", HAS_SKILL: "concept", WORKED_ON: "usecase", CAN_PROVIDE_SERVICE: "concept" };

/* ------------------------------------------------------------------ vocabulary */

type Entry = { term: Term; via: "label" | "alias" | "mapped" };

export class Vocabulary {
  readonly terms: Term[];
  private readonly byId = new Map<string, Term>();
  private readonly exact = new Map<string, Entry>();
  private readonly compact = new Map<string, Entry>();
  private readonly maxTokens: number;

  constructor(baseTerms: Term[] = base.terms as Term[], readonly custom: CustomData = EMPTY_CUSTOM) {
    this.terms = [...baseTerms, ...custom.terms.map((t) => ({ ...t, custom: true }))];
    for (const t of this.terms) this.byId.set(t.id, t);

    const add = (key: string, entry: Entry) => {
      if (key && !this.exact.has(key)) this.exact.set(key, entry);
    };
    for (const t of this.terms) {
      add(normalize(t.label), { term: t, via: "label" });
      for (const a of t.aliases ?? []) add(normalize(a), { term: t, via: "alias" });
    }
    for (const [id, aliases] of Object.entries(custom.aliases)) {
      const t = this.byId.get(id);
      if (t) for (const a of aliases) add(normalize(a), { term: t, via: "mapped" });
    }
    // compact index (spacing / hyphen variants); keys that would be ambiguous are dropped
    const dropped = new Set<string>();
    for (const [key, entry] of this.exact) {
      const ck = key.replace(/ /g, "");
      if (ck.length < 4) continue;
      const prev = this.compact.get(ck);
      if (prev && prev.term.id !== entry.term.id) dropped.add(ck);
      else this.compact.set(ck, entry);
    }
    for (const ck of dropped) this.compact.delete(ck);
    this.maxTokens = Math.max(1, ...[...this.exact.keys()].map((k) => k.split(" ").length));
  }

  get(id: string): Term | undefined {
    return this.byId.get(id);
  }

  /** the term and all its broader terms, nearest first */
  lineage(id: string): Term[] {
    const out: Term[] = [];
    let cur = this.byId.get(id);
    while (cur && !out.includes(cur)) {
      out.push(cur);
      cur = cur.broader ? this.byId.get(cur.broader) : undefined;
    }
    return out;
  }

  /** Every term mentioned in a text (whole-token matches, longest first). */
  scan(text: string): { term: Term; via: Entry["via"]; start: number; tokens: number; key: string }[] {
    const tokens = normalize(text).split(" ").filter(Boolean);
    const found: { term: Term; via: Entry["via"]; start: number; tokens: number; key: string }[] = [];
    for (let i = 0; i < tokens.length; ) {
      let hit: { entry: Entry; n: number; key: string } | null = null;
      for (let n = Math.min(this.maxTokens, tokens.length - i); n >= 1 && !hit; n--) {
        const key = tokens.slice(i, i + n).join(" ");
        const entry = this.exact.get(key);
        if (!entry) continue;
        if (n === 1 && (key.length <= 2 || AMBIGUOUS_SHORT.has(key))) continue;
        hit = { entry, n, key };
      }
      if (hit) {
        found.push({ term: hit.entry.term, via: hit.entry.via, start: i, tokens: hit.n, key: hit.key });
        i += hit.n;
      } else i++;
    }
    return found;
  }

  /** ids of every term mentioned in `text` (plus their broader terms when `withBroader`). */
  mentioned(text: string, withBroader = false): Set<string> {
    const ids = new Set<string>();
    for (const m of this.scan(text)) for (const t of withBroader ? this.lineage(m.term.id) : [m.term]) ids.add(t.id);
    return ids;
  }

  resolve(raw: string, hint: { predicate?: string } = {}): Resolution {
    const original = raw;
    const key = normalize(raw);
    const found = (e: Entry, matchedBy: MatchedBy, confidence: number, related: Term[] = []): Resolution => ({
      status: e.term.custom ? "custom" : "existing",
      term: e.term,
      matchedBy: matchedBy === "label" || matchedBy === "alias" || matchedBy === "mapped" ? e.via : matchedBy,
      confidence,
      related: related.filter((t, i, a) => t.id !== e.term.id && a.findIndex((x) => x.id === t.id) === i),
      original,
    });
    if (!key) return this.propose(raw, hint);

    const hit = this.exact.get(key);
    if (hit) return found(hit, hit.via, 1);

    const ck = key.replace(/ /g, "");
    const viaCompact = ck.length >= 4 ? this.compact.get(ck) : undefined;
    if (viaCompact) return found(viaCompact, "compact", 0.95);

    if (key.includes(" ")) {
      const matches = this.scan(raw);
      if (matches.length) {
        const score = (m: (typeof matches)[number]) => m.tokens * 100 + m.key.length;
        const sorted = [...matches].sort((a, b) => score(b) - score(a));
        const primary = sorted[0] as (typeof matches)[number];
        const entry = this.exact.get(normalize(primary.term.label)) ?? { term: primary.term, via: primary.via };
        return found({ term: primary.term, via: entry.via }, "contained", 0.7, sorted.slice(1).map((m) => m.term));
      }
    }

    if (ck.length >= 6) {
      const max = ck.length >= 10 ? 2 : 1;
      let best: { entry: Entry; d: number } | null = null;
      let tie = false;
      for (const [k, entry] of this.compact) {
        if (k.length < 6 || k[0] !== ck[0]) continue;
        const d = editDistance(ck, k, max);
        if (d > max) continue;
        if (!best || d < best.d) {
          best = { entry, d };
          tie = false;
        } else if (d === best.d && entry.term.id !== best.entry.term.id) tie = true;
      }
      if (best && !tie) return found(best.entry, "fuzzy", 0.8);
    }
    return this.propose(raw, hint);
  }

  resolveFact(f: { objectId: string; predicate: string }): Resolution {
    return this.resolve(f.objectId, { predicate: f.predicate });
  }

  /** canonical label for display (falls back to a cleaned original when nothing matches) */
  labelOf(raw: string): string {
    const r = this.resolve(raw);
    return r.term ? r.term.label : cleanLabel(raw);
  }

  private propose(raw: string, hint: { predicate?: string }): Resolution {
    const label = cleanLabel(raw);
    const key = normalize(raw);
    const domain = DOMAIN_HINTS.find(([, re]) => re.test(key))?.[0] ?? "dom-other";
    const type = (hint.predicate && TYPE_BY_PREDICATE[hint.predicate]) || "concept";
    return { status: "new", term: null, proposal: { label, type, domain }, suggestions: this.search(raw, 3, 0.4), original: raw };
  }

  /** Terms most similar to a query (token overlap or small edit distance) — for "map to an existing term". */
  search(query: string, limit = 8, minScore = 0.2): Term[] {
    const q = normalize(query);
    if (!q) return [];
    const qTokens = new Set(q.split(" ").filter((t) => t.length >= 2));
    const qc = q.replace(/ /g, "");
    const scored = new Map<string, number>();
    for (const [key, entry] of this.exact) {
      let s = 0;
      if (key === q) s = 1;
      else if (key.startsWith(q) || q.startsWith(key)) s = 0.85;
      else if (key.includes(q)) s = 0.7;
      const kTokens = key.split(" ");
      const inter = kTokens.filter((t) => qTokens.has(t)).length;
      if (inter) s = Math.max(s, inter / new Set([...kTokens, ...qTokens]).size);
      const kc = key.replace(/ /g, "");
      if (qc.length >= 4 && kc.length >= 4) {
        const d = editDistance(qc, kc, 3);
        if (d <= 3) s = Math.max(s, 1 - d / Math.max(qc.length, kc.length));
      }
      if (s >= minScore && s > (scored.get(entry.term.id) ?? 0)) scored.set(entry.term.id, s);
    }
    return [...scored.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, limit)
      .map(([id]) => this.byId.get(id) as Term);
  }
}

export const BASE_VOCABULARY = new Vocabulary();

/* ------------------------------------------------------------------ governed changes */

export type AddResult =
  | { ok: true; custom: CustomData; term: Term }
  | { ok: false; reason: "invalid" | "exists" | "alias_conflict"; existing?: Term };

/** Adds a custom term ONLY if neither its label nor any alias already resolves to an existing term. */
export function addCustomTerm(
  vocab: Vocabulary,
  input: { label: string; type: TermType; domain: DomainId; aliases?: string[] },
): AddResult {
  const label = cleanLabel(input.label);
  if (!label || label.length > 80 || !normalize(label) || !TERM_TYPES.includes(input.type) || !DOMAIN_IDS.includes(input.domain)) {
    return { ok: false, reason: "invalid" };
  }
  const hit = vocab.resolve(label);
  if (hit.term) return { ok: false, reason: "exists", existing: hit.term };
  const aliases: string[] = [];
  for (const a of input.aliases ?? []) {
    const clean = cleanLabel(a);
    if (!clean || normalize(clean) === normalize(label)) continue;
    const r = vocab.resolve(clean);
    if (r.term) return { ok: false, reason: "alias_conflict", existing: r.term };
    aliases.push(clean);
  }
  let id = `custom.${slug(label)}`;
  for (let i = 2; vocab.get(id); i++) id = `custom.${slug(label)}-${i}`;
  const term: Term = { id, label, type: input.type, domain: input.domain, ...(aliases.length ? { aliases } : {}) };
  return { ok: true, custom: { terms: [...vocab.custom.terms, term], aliases: vocab.custom.aliases }, term: { ...term, custom: true } };
}

export type AliasResult =
  | { ok: true; custom: CustomData }
  | { ok: false; reason: "invalid" | "unknown_term" | "conflict"; existing?: Term };

/** "This label means that existing term": remembered, so it is never proposed as new again. */
export function addAlias(vocab: Vocabulary, termId: string, alias: string): AliasResult {
  const clean = cleanLabel(alias);
  if (!clean || !normalize(clean)) return { ok: false, reason: "invalid" };
  if (!vocab.get(termId)) return { ok: false, reason: "unknown_term" };
  const hit = vocab.resolve(clean);
  if (hit.term) return hit.term.id === termId ? { ok: true, custom: vocab.custom } : { ok: false, reason: "conflict", existing: hit.term };
  const existing = vocab.custom.aliases[termId] ?? [];
  return { ok: true, custom: { terms: vocab.custom.terms, aliases: { ...vocab.custom.aliases, [termId]: [...existing, clean] } } };
}

export function removeCustomTerm(custom: CustomData, id: string): CustomData {
  const aliases = { ...custom.aliases };
  delete aliases[id];
  return { terms: custom.terms.filter((t) => t.id !== id), aliases };
}

/** Validates imported JSON (never trust a file): returns null when anything is off. */
export function parseCustomData(input: unknown): CustomData | null {
  if (typeof input !== "object" || input === null) return null;
  const { terms, aliases } = input as { terms?: unknown; aliases?: unknown };
  if (!Array.isArray(terms) || terms.length > 2000 || typeof aliases !== "object" || aliases === null) return null;
  const outTerms: Term[] = [];
  for (const t of terms) {
    if (typeof t !== "object" || t === null) return null;
    const { id, label, type, domain, aliases: al } = t as Record<string, unknown>;
    if (typeof id !== "string" || !/^custom\.[a-z0-9-]{1,60}$/.test(id)) return null;
    if (typeof label !== "string" || !label.trim() || label.length > 80) return null;
    if (!TERM_TYPES.includes(type as TermType) || !DOMAIN_IDS.includes(domain as DomainId)) return null;
    if (al !== undefined && (!Array.isArray(al) || al.length > 50 || !al.every((a) => typeof a === "string" && a.length <= 80))) return null;
    outTerms.push({ id, label: label.trim(), type: type as TermType, domain: domain as DomainId, ...(al ? { aliases: al as string[] } : {}) });
  }
  const outAliases: Record<string, string[]> = {};
  for (const [id, list] of Object.entries(aliases as Record<string, unknown>)) {
    if (!Array.isArray(list) || list.length > 100 || !list.every((a) => typeof a === "string" && a.length <= 80)) return null;
    outAliases[id] = list as string[];
  }
  return { terms: outTerms, aliases: outAliases };
}
