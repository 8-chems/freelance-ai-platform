"use client";

import { useTranslations } from "next-intl";
import { useMemo, useRef, useState } from "react";
import type { GraphFact } from "./types";
import type { Studio } from "./useStudio";
import {
  DOMAIN_IDS, TERM_TYPES, isStandardPredicate, type DomainId, type Resolution, type Term, type TermType, type Vocabulary,
} from "./vocabulary/vocabulary";

type Group = { key: string; label: string; predicate: string; res: Extract<Resolution, { status: "new" }>; count: number };
type Feedback = { kind: "ok" | "error"; text: string } | null;

/** Reviews how the CV's labels map onto the standard vocabulary — and lets a human decide, term by term. */
export function VocabularyReview({ s }: { s: Studio }) {
  const t = useTranslations("vocab");
  const { vocabulary, custom, acceptNew, mapTo, remove, exportJson, importJson } = s.vocab;
  const [feedback, setFeedback] = useState<Feedback>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const analysis = useMemo(() => {
    const newGroups = new Map<string, Group>();
    const normalized: { original: string; term: Term }[] = [];
    const nonStandard = new Set<string>();
    let matched = 0;
    for (const f of s.facts as GraphFact[]) {
      const res = vocabulary.resolveFact(f);
      if (!isStandardPredicate(f.predicate)) nonStandard.add(f.predicate);
      if (res.status === "new") {
        const key = res.proposal.label.toLowerCase();
        const g = newGroups.get(key);
        if (g) g.count++;
        else newGroups.set(key, { key, label: res.proposal.label, predicate: f.predicate, res, count: 1 });
      } else {
        matched++;
        if (res.term.label !== f.objectId && !normalized.some((n) => n.original === f.objectId)) normalized.push({ original: f.objectId, term: res.term });
      }
    }
    return { newGroups: [...newGroups.values()], normalized, nonStandard: [...nonStandard], matched, total: s.facts.length };
  }, [s.facts, vocabulary]);

  const onAdd = (input: { label: string; type: TermType; domain: DomainId }) => {
    const r = acceptNew(input);
    if (r.ok) setFeedback({ kind: "ok", text: t("added", { label: r.term.label }) });
    else if (r.reason === "exists") setFeedback({ kind: "error", text: t("errExists", { label: input.label, existing: r.existing?.label ?? "" }) });
    else if (r.reason === "alias_conflict") setFeedback({ kind: "error", text: t("errAliasConflict", { existing: r.existing?.label ?? "" }) });
    else setFeedback({ kind: "error", text: t("errInvalid") });
  };
  const onMap = (term: Term, alias: string) => {
    const r = mapTo(term.id, alias);
    if (r.ok) setFeedback({ kind: "ok", text: t("mapped", { alias, term: term.label }) });
    else if (r.reason === "conflict") setFeedback({ kind: "error", text: t("errConflict", { alias, existing: r.existing?.label ?? "" }) });
    else setFeedback({ kind: "error", text: t("errInvalid") });
  };

  const download = () => {
    const url = URL.createObjectURL(new Blob([exportJson()], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "vocabulary-custom.json";
    a.click();
    URL.revokeObjectURL(url);
  };
  const onImport = async (file: File | undefined) => {
    if (!file) return;
    const result = importJson(await file.text());
    setFeedback(result.ok ? { kind: "ok", text: t("importDone", { added: result.added, rejected: result.rejected }) } : { kind: "error", text: t("importInvalid") });
    if (fileRef.current) fileRef.current.value = "";
  };

  return (
    <section className="vocab-review stack" aria-label={t("title")}>
      <div>
        <h3>{t("title")}</h3>
        <p className="muted">{t("hint")}</p>
      </div>

      <p className={analysis.newGroups.length ? "warn" : "ok"}>
        {t("summary", { matched: analysis.matched, total: analysis.total })}{" "}
        {analysis.newGroups.length ? t("newCount", { count: analysis.newGroups.length }) : t("allStandard")}
      </p>

      {feedback && (
        <p role="status" className={feedback.kind === "ok" ? "ok" : "warn"}>
          {feedback.text}
        </p>
      )}

      {analysis.nonStandard.length > 0 && (
        <div className="notice warn-box">
          <strong>{t("predicatesTitle")}</strong> {t("predicatesHint", { list: analysis.nonStandard.join(", ") })}
        </div>
      )}

      {analysis.newGroups.length > 0 && (
        <div className="stack">
          <strong>{t("newTitle")}</strong>
          {analysis.newGroups.map((g) => (
            <NewTermRow key={g.key} group={g} vocabulary={vocabulary} onAdd={onAdd} onMap={onMap} />
          ))}
        </div>
      )}

      {analysis.normalized.length > 0 && (
        <details>
          <summary className="muted">
            {t("normalizedTitle")} ({analysis.normalized.length})
          </summary>
          <p className="muted">{t("normalizedHint")}</p>
          <ul className="muted">
            {analysis.normalized.map((n) => (
              <li key={n.original}>
                {n.original} → <strong>{n.term.label}</strong>
              </li>
            ))}
          </ul>
        </details>
      )}

      <details>
        <summary className="muted">
          {t("customTitle")} ({custom.terms.length})
        </summary>
        {custom.terms.length === 0 ? (
          <p className="muted">{t("customEmpty")}</p>
        ) : (
          <ul>
            {custom.terms.map((term) => (
              <li key={term.id} className="row">
                <strong>{term.label}</strong>
                <span className="badge">{t(`type.${term.type}`)}</span>
                <button type="button" className="btn-ghost small" onClick={() => remove(term.id)}>
                  {t("remove")}
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="row">
          <button type="button" className="btn-ghost small" onClick={download} disabled={custom.terms.length + Object.keys(custom.aliases).length === 0}>
            ⬇ {t("export")}
          </button>
          <label className="btn-ghost small file-btn">
            ⬆ {t("import")}
            <input ref={fileRef} type="file" accept="application/json" className="sr-only" onChange={(e) => void onImport(e.target.files?.[0])} />
          </label>
        </div>
      </details>
    </section>
  );
}

function NewTermRow({
  group,
  vocabulary,
  onAdd,
  onMap,
}: {
  group: Group;
  vocabulary: Vocabulary;
  onAdd: (input: { label: string; type: TermType; domain: DomainId }) => void;
  onMap: (term: Term, alias: string) => void;
}) {
  const t = useTranslations("vocab");
  const td = useTranslations("domain");
  const [query, setQuery] = useState("");
  const [type, setType] = useState<TermType>(group.res.proposal.type);
  const [domain, setDomain] = useState<DomainId>(group.res.proposal.domain);
  const suggestions = query.trim() ? vocabulary.search(query, 6) : group.res.suggestions;

  return (
    <div className="vocab-row">
      <div className="row between">
        <span>
          <strong>{group.label}</strong>{" "}
          <span className="muted">
            ×{group.count} · {isStandardPredicate(group.predicate) ? t(`predicate.${group.predicate}`) : group.predicate}
          </span>
        </span>
        <span className="pill-new">{t("newBadge")}</span>
      </div>

      <div className="row" role="group" aria-label={t("closest")}>
        <span className="muted">{t("closest")}</span>
        {suggestions.map((term) => (
          <button key={term.id} type="button" className="chip" onClick={() => onMap(term, group.label)}>
            {t("mapHere", { label: term.label })}
          </button>
        ))}
        <input
          aria-label={t("searchPlaceholder")}
          className="studio-input vocab-search"
          placeholder={t("searchPlaceholder")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      <div className="row">
        <label className="row">
          <span className="muted">{t("typeLabel")}</span>
          <select className="studio-input lang-select" value={type} onChange={(e) => setType(e.target.value as TermType)}>
            {TERM_TYPES.map((x) => (
              <option key={x} value={x}>
                {t(`type.${x}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="row">
          <span className="muted">{t("domainLabel")}</span>
          <select className="studio-input lang-select" value={domain} onChange={(e) => setDomain(e.target.value as DomainId)}>
            {DOMAIN_IDS.map((x) => (
              <option key={x} value={x}>
                {td(x)}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="btn-ghost small" onClick={() => onAdd({ label: group.label, type, domain })}>
          ⊕ {t("noneFits")}
        </button>
      </div>
    </div>
  );
}
