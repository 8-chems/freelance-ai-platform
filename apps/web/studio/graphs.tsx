"use client";

import { useTranslations } from "next-intl";
import { type CSSProperties, useCallback, useEffect, useMemo, useState } from "react";
import type { FieldId } from "./advisor";
import {
  type EdgeState,
  FL,
  type InferenceIssue,
  NODE_H,
  NODE_W,
  layoutFreelance,
  layoutMethodology,
  reviewInference,
  worstCapability,
} from "./graphModel";
import { type SkillEconomics, weeksLabel } from "./kg/economics";
import {
  CAP_COLOR,
  type ClientProfile,
  type GraphFact,
  type MethodologyGraph,
  type PlanResult,
} from "./types";
import { type Resolution, type Vocabulary, isStandardPredicate } from "./vocabulary/vocabulary";

export * from "./types";

const truncate = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Greedy word wrap into at most `maxLines` lines of ~`max` characters. */
function wrap(text: string, max: number, maxLines: number): string[] {
  const lines: string[] = [];
  let cur = "";
  for (const word of text.split(/\s+/)) {
    if (!cur) cur = word;
    else if (`${cur} ${word}`.length <= max) cur = `${cur} ${word}`;
    else {
      lines.push(cur);
      cur = word;
    }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = truncate(`${kept[maxLines - 1]} ${lines.slice(maxLines).join(" ")}`, max);
    return kept;
  }
  return lines.map((l) => truncate(l, max));
}

/* ==================================================================== */
/* Freelancer knowledge graph                                           */
/* ==================================================================== */

export function FreelanceGraphViz({
  facts,
  citedFactIds,
  availabilityHours,
  focus,
  vocabulary,
  economics,
  hubLabel,
}: {
  facts: GraphFact[];
  citedFactIds: Set<string>;
  availabilityHours: number;
  focus?: { id: string; n: number } | null;
  vocabulary: Vocabulary;
  /** rate and achievement period per skill (from the knowledge graph) */
  economics?: Map<string, SkillEconomics>;
  /** Personalized hub label (e.g. "Me" or freelancer's name) */
  hubLabel?: string;
}) {
  const t = useTranslations("graphs");
  const tk = useTranslations("kg");
  const tv = useTranslations("vocab");
  const td = useTranslations("domain");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const resolve = useCallback((f: GraphFact) => vocabulary.resolveFact(f), [vocabulary]);
  const broaderOf = useCallback(
    (termId: string) => {
      const term = vocabulary.get(termId);
      return term?.broader ? vocabulary.get(term.broader)?.label : undefined;
    },
    [vocabulary],
  );
  const fullLayout = useMemo(
    () => layoutFreelance(facts, resolve, broaderOf),
    [facts, resolve, broaderOf],
  );
  const filteredFacts = useMemo(() => {
    if (categoryFilter === "all") return facts;
    if (categoryFilter === "inferred") return facts.filter((f) => f.id.startsWith("kg-inferred-"));
    return facts.filter((f) => {
      const r = resolve(f);
      const cat = f.predicate === "WORKED_ON" ? "project" : r.term ? r.term.type : r.proposal.type;
      return cat === categoryFilter;
    });
  }, [facts, categoryFilter, resolve]);
  const layout = useMemo(
    () =>
      categoryFilter === "all" ? fullLayout : layoutFreelance(filteredFacts, resolve, broaderOf),
    [categoryFilter, fullLayout, filteredFacts, resolve, broaderOf],
  );
  const rows = useMemo(() => layout.blocks.flatMap((b) => b.rows), [layout]);
  const selected = rows.find((r) => r.fact.id === selectedKey) ?? null;

  // A citation chip was clicked: select the node that contains that fact and bring it into view.
  useEffect(() => {
    if (!focus) return;
    const row = rows.find((r) => r.members.some((m) => m.id === focus.id));
    if (!row) return;
    setSelectedKey(row.fact.id);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document
      .getElementById(`fact-node-${row.fact.id}`)
      ?.scrollIntoView({
        block: "nearest",
        inline: "center",
        behavior: reduce ? "auto" : "smooth",
      });
  }, [focus, rows]);

  if (facts.length === 0) {
    return (
      <div className="log">
        <p className="muted">{t.rich("emptyCv", { b: (c) => <strong>{c}</strong> })}</p>
      </div>
    );
  }

  const W = FL.factX + FL.factW + 4;
  const curve = (x1: number, y1: number, x2: number, y2: number) => {
    const mx = (x1 + x2) / 2;
    return `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`;
  };
  const catLabel = (cat: string) =>
    cat === "project" ? t("catProject") : tv(`type.${cat}` as never);

  return (
    <div className="stack">
      {/* Category & Taxonomy filter chips */}
      <div className="row" role="group" aria-label={t("categoryFilter")}>
        <button
          type="button"
          className="chip"
          aria-pressed={categoryFilter === "all"}
          onClick={() => setCategoryFilter("all")}
        >
          {t("catAll")} ({fullLayout.total})
        </button>
        {fullLayout.categoryCounts.map(({ category, count }) => (
          <button
            key={category}
            type="button"
            className="chip"
            aria-pressed={categoryFilter === category}
            onClick={() => setCategoryFilter((prev) => (prev === category ? "all" : category))}
          >
            {catLabel(category)} ({count})
          </button>
        ))}
      </div>

      <div className="log">
        <svg
          className="gsvg"
          viewBox={`0 0 ${W} ${layout.height}`}
          style={{ "--w": `${W}px` } as CSSProperties}
          role="group"
          aria-label={t("freelanceTitle")}
        >
          {/* Layer 1: Hub */}
          <g>
            <rect
              x={FL.hubX}
              y={layout.hubY - 40}
              width={FL.hubW}
              height={80}
              rx={12}
              fill="#1b1f33"
              stroke="#6366f1"
              strokeWidth={2}
            />
            <text
              x={FL.hubX + FL.hubW / 2}
              y={layout.hubY - 6}
              textAnchor="middle"
              fontSize={13.5}
              fontWeight={700}
              fill="#f4f4f5"
            >
              {truncate(hubLabel || t("hubName"), 14)}
            </text>
            <text
              x={FL.hubX + FL.hubW / 2}
              y={layout.hubY + 14}
              textAnchor="middle"
              fontSize={11.5}
              fill="#a1a1aa"
            >
              {availabilityHours}h/wk
            </text>
            <text
              x={FL.hubX + FL.hubW / 2}
              y={layout.hubY + 30}
              textAnchor="middle"
              fontSize={11.5}
              fill="#a1a1aa"
            >
              {t("factsCount", { count: layout.total })}
            </text>
          </g>

          {/* Layer 2 (Domains) & Layer 3 (Taxonomy / Category Parents) */}
          {layout.blocks.map((b) => {
            const dy = b.y + b.h / 2;
            return (
              <g key={b.domain.id}>
                <path
                  d={curve(FL.hubX + FL.hubW, layout.hubY, FL.domX, dy)}
                  fill="none"
                  stroke={b.domain.color}
                  strokeOpacity={0.55}
                  strokeWidth={2}
                />
                {b.groups.map((tg) => (
                  <g key={`tg-${b.domain.id}-${tg.label}`}>
                    <path
                      d={curve(FL.domX + FL.domW, dy, FL.taxX, tg.y)}
                      fill="none"
                      stroke={b.domain.color}
                      strokeOpacity={0.45}
                      strokeWidth={1.6}
                    />
                    {tg.rows.map((r) => {
                      const cited = citedFactIds.has(r.fact.id);
                      return (
                        <path
                          key={`e-${r.fact.id}`}
                          d={curve(FL.taxX + FL.taxW, tg.y, FL.factX, r.y + FL.rowH / 2)}
                          fill="none"
                          stroke={cited ? "#fbbf24" : b.domain.color}
                          strokeOpacity={cited ? 1 : 0.4}
                          strokeWidth={cited ? 2.4 : 1.4}
                          strokeDasharray={tg.isInferredParent ? undefined : "4 3"}
                          className={cited ? "edge-flow" : undefined}
                        />
                      );
                    })}
                    <rect
                      x={FL.taxX}
                      y={tg.y - 18}
                      width={FL.taxW}
                      height={36}
                      rx={8}
                      fill="#161926"
                      stroke={tg.isInferredParent ? "#818cf8" : b.domain.color}
                      strokeOpacity={0.75}
                      strokeWidth={1.4}
                    />
                    <text
                      x={FL.taxX + FL.taxW / 2}
                      y={tg.y - 1}
                      textAnchor="middle"
                      fontSize={11.5}
                      fontWeight={600}
                      fill="#e4e4e7"
                    >
                      {truncate(tg.isInferredParent ? tg.label : catLabel(tg.label), 21)}
                    </text>
                    <text
                      x={FL.taxX + FL.taxW / 2}
                      y={tg.y + 12}
                      textAnchor="middle"
                      fontSize={9.5}
                      fill={tg.isInferredParent ? "#a5b4fc" : "#a1a1aa"}
                    >
                      {tg.isInferredParent
                        ? `SUBSKILL_OF · ${tg.rows.length}`
                        : `${tg.rows.length}`}
                    </text>
                  </g>
                ))}
                <rect
                  x={FL.domX}
                  y={dy - 26}
                  width={FL.domW}
                  height={52}
                  rx={10}
                  fill="#12141d"
                  stroke={b.domain.color}
                  strokeWidth={2}
                />
                <text
                  x={FL.domX + FL.domW / 2}
                  y={dy - 4}
                  textAnchor="middle"
                  fontSize={12.5}
                  fontWeight={700}
                  fill="#f4f4f5"
                >
                  {truncate(td(b.domain.id), 20)}
                </text>
                <text
                  x={FL.domX + FL.domW / 2}
                  y={dy + 14}
                  textAnchor="middle"
                  fontSize={11}
                  fill={b.domain.color}
                >
                  {t("linked", { count: b.rows.length })}
                </text>
              </g>
            );
          })}

          {layout.blocks.flatMap((b) =>
            b.rows.map(({ fact, members, res, y }) => {
              const cited = members.some((m) => citedFactIds.has(m.id));
              const isSel = selectedKey === fact.id;
              const isFocus = focus ? members.some((m) => m.id === focus.id) : false;
              const low = fact.extractionConfidence < 0.6;
              const pct = Math.round(fact.extractionConfidence * 100);
              const label = res.term ? res.term.label : res.proposal.label;
              const eco = economics?.get(label);
              const ecoText = (e: SkillEconomics) => {
                const rate = Math.round(e.ratePerHour);
                const weeks = weeksLabel(e.weeks);
                if (!weeks) return tk("rateOnly", { rate, cur: e.currency });
                return tk(e.fixedOnly ? "rateFixed" : "ratePeriod", {
                  rate,
                  cur: e.currency,
                  weeks,
                });
              };
              const predicate = predicateText(fact.predicate, tv);
              const sub = [
                predicate,
                fact.level,
                fact.yearsUsed ? t("years", { n: fact.yearsUsed }) : null,
              ]
                .filter(Boolean)
                .join(" · ");
              return (
                <g
                  key={fact.id}
                  id={`fact-node-${fact.id}`}
                  className={`node-enter ${cited ? "node-cited" : ""}`}
                  style={{ cursor: "pointer" }}
                  role="button"
                  tabIndex={0}
                  aria-pressed={isSel}
                  aria-label={t("factAria", { name: label, predicate })}
                  onClick={() => setSelectedKey(fact.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelectedKey(fact.id);
                    }
                  }}
                >
                  <title>{`${label} — ${pct}%`}</title>
                  <rect
                    x={FL.factX}
                    y={y}
                    width={FL.factW}
                    height={FL.rowH}
                    rx={8}
                    fill={isSel ? "#242842" : "#12141d"}
                    stroke={isFocus ? "#ffffff" : cited ? "#fbbf24" : isSel ? "#a5b4fc" : "#2f3550"}
                    strokeWidth={isFocus ? 3 : cited || isSel ? 2 : 1.2}
                    strokeDasharray={low ? "5 3" : undefined}
                  />
                  <rect
                    x={FL.factX}
                    y={y}
                    width={5}
                    height={FL.rowH}
                    rx={2}
                    fill={b.domain.color}
                  />
                  <text x={FL.factX + 16} y={y + 19} fontSize={13} fontWeight={600} fill="#f4f4f5">
                    {truncate(label, 28)}
                  </text>
                  <text x={FL.factX + 16} y={y + 35} fontSize={11} fill="#a1a1aa">
                    {truncate(sub, res.status === "new" ? 24 : 34)}
                  </text>
                  {eco && (
                    <text
                      x={FL.factX + 16}
                      y={y + 49}
                      fontSize={11}
                      fontWeight={600}
                      fill="#a5b4fc"
                    >
                      {ecoText(eco)}
                    </text>
                  )}
                  <text
                    x={FL.factX + FL.factW - 10}
                    y={y + 19}
                    textAnchor="end"
                    fontSize={11.5}
                    fontWeight={600}
                    fill={
                      fact.id.startsWith("kg-inferred-") ? "#a5b4fc" : low ? "#fbbf24" : "#86efac"
                    }
                  >
                    {fact.id.startsWith("kg-inferred-") ? "F1" : `${pct}%`}
                  </text>
                  {res.status === "new" && (
                    <g>
                      <rect
                        x={FL.factX + FL.factW - 44}
                        y={y + 25}
                        width={34}
                        height={14}
                        rx={7}
                        fill="#fbbf24"
                      />
                      <text
                        x={FL.factX + FL.factW - 27}
                        y={y + 35.5}
                        textAnchor="middle"
                        fontSize={9.5}
                        fontWeight={700}
                        fill="#1c1917"
                      >
                        {tv("newBadge")}
                      </text>
                    </g>
                  )}
                </g>
              );
            }),
          )}
        </svg>
      </div>

      <ul className="legend" aria-label={t("legendFreelance")}>
        <li>
          <span className="swatch" style={{ borderColor: "#fbbf24" }} aria-hidden="true" />
          {t("legendCited")}
        </li>
        <li>
          <span className="swatch dashed" aria-hidden="true" />
          {t("legendLow")}
        </li>
        <li>%: {t("legendConfidence")}</li>
        <li>
          <span className="pill-new" aria-hidden="true">
            {tv("newBadge")}
          </span>
          {tv("legendNew")}
        </li>
      </ul>

      <div className="detail" aria-live="polite">
        {selected ? (
          <FactDetail
            row={selected}
            eco={economics?.get(
              selected.res.term ? selected.res.term.label : selected.res.proposal.label,
            )}
            lineage={
              selected.res.term ? vocabulary.lineage(selected.res.term.id).map((x) => x.label) : []
            }
          />
        ) : (
          <p className="muted">{t("selectHint")}</p>
        )}
      </div>
    </div>
  );
}

/** Standard predicates are translated; anything else is shown as-is so it can be reviewed. */
function predicateText(predicate: string, tv: ReturnType<typeof useTranslations>): string {
  return isStandardPredicate(predicate)
    ? tv(`predicate.${predicate}`)
    : predicate.replace(/_/g, " ").toLowerCase();
}

function FactDetail({
  row,
  eco,
  lineage = [],
}: {
  row: { fact: GraphFact; members: GraphFact[]; res: Resolution };
  eco?: SkillEconomics | undefined;
  lineage?: string[];
}) {
  const t = useTranslations("graphs");
  const tk = useTranslations("kg");
  const tv = useTranslations("vocab");
  const { fact, members, res } = row;
  const label = res.term ? res.term.label : res.proposal.label;
  const originals = [...new Set(members.map((m) => m.objectId))].filter((o) => o !== label);
  const type = res.term ? res.term.type : res.proposal.type;
  const quote = members.map((m) => m.source.quote).find(Boolean) ?? "";
  return (
    <>
      <div className="row">
        <strong>{label}</strong>
        <span className={`badge status-${res.status}`}>{tv(`status.${res.status}`)}</span>
        <span className="badge">{tv(`type.${type}`)}</span>
        <span className="badge">{predicateText(fact.predicate, tv)}</span>
        {!isStandardPredicate(fact.predicate) && (
          <span className="badge status-new">{tv("nonStandardPredicate")}</span>
        )}
        {fact.level && <span className="badge">{fact.level}</span>}
        {fact.yearsUsed ? <span className="badge">{t("years", { n: fact.yearsUsed })}</span> : null}
        <span className="badge">
          {t("confidence", { pct: Math.round(fact.extractionConfidence * 100) })}
        </span>
      </div>
      {lineage.length > 1 && (
        <p className="muted">
          {t("taxonomyPath")}: <strong>{lineage.join(" → ")}</strong>
        </p>
      )}
      {eco && (
        <p>
          <strong>
            {tk(eco.fixedOnly ? "fixedEq" : "perHourValue", {
              rate: Math.round(eco.ratePerHour),
              cur: eco.currency,
            })}
          </strong>
          {eco.weeks ? ` · ${tk("weeks", { range: weeksLabel(eco.weeks) })}` : ""}{" "}
          <span className="muted">
            ({eco.tasks.join(", ")} · {tk("hours", { min: eco.hours[0], max: eco.hours[1] })})
          </span>
        </p>
      )}
      {res.status !== "new" && res.matchedBy !== "label" && (
        <p className="muted">{tv("matchedAs", { how: tv(`by.${res.matchedBy}`) })}</p>
      )}
      {originals.length > 0 && (
        <p className="muted">{tv("originalLabels", { labels: originals.join(", ") })}</p>
      )}
      {fact.extractionConfidence < 0.6 && <p className="warn">{t("lowConfidence")}</p>}
      {quote ? <blockquote>{quote}</blockquote> : <p className="muted">{t("noQuote")}</p>}
    </>
  );
}

/* ==================================================================== */
/* Client requirements (cards instead of a tiny star graph)             */
/* ==================================================================== */

export function ClientRequirementsGraphViz({
  profile,
  fieldAnswers,
  onAsk,
}: {
  profile?: ClientProfile | undefined;
  fieldAnswers?: Partial<Record<FieldId, string>>;
  onAsk?: (field: FieldId) => void;
}) {
  const t = useTranslations("graphs");
  const a = fieldAnswers ?? {};
  const join = (parts: (string | null | undefined)[], sep: string) =>
    parts.filter(Boolean).join(sep) || null;

  const items: {
    id: FieldId;
    label: string;
    color: string;
    value: string | null;
    hint?: string;
  }[] = [
    {
      id: "objectives",
      label: t("fieldObjectives"),
      color: "#38bdf8",
      value: join(profile?.objectives ?? [], " · "),
    },
    {
      id: "kpis",
      label: t("fieldKpis"),
      color: "#22d3ee",
      value: join(profile?.kpis ?? [], " · "),
    },
    {
      id: "data",
      label: t("fieldData"),
      color: "#10b981",
      value: join([profile?.dataType ?? a.data, profile?.dataQualityOrAmount ?? a.quality], " — "),
      ...(profile?.dataType && !(profile.dataQualityOrAmount ?? a.quality)
        ? { hint: t("hintQuality") }
        : {}),
    },
    {
      id: "deadline",
      label: t("fieldDeadline"),
      color: "#f59e0b",
      value: profile?.deadline ?? a.deadline ?? null,
    },
    {
      id: "budget",
      label: t("fieldBudget"),
      color: "#fbbf24",
      value: profile?.budget ?? a.budget ?? null,
    },
    {
      id: "tools",
      label: t("fieldTools"),
      color: "#a78bfa",
      value: join(
        profile?.preferredModelsOrTools?.length
          ? profile.preferredModelsOrTools
          : a.tools
            ? [a.tools]
            : [],
        ", ",
      ),
    },
    {
      id: "validation",
      label: t("fieldValidation"),
      color: "#f472b6",
      value: join(profile?.validationRequirements ?? [], ", "),
    },
  ];
  const known = items.filter((i) => i.value).length;

  return (
    <div className="stack">
      <div className="req-head">
        <div className="row between">
          <strong>{t("clientTitle")}</strong>
          <span className="muted">{t("reqKnown", { known, total: items.length })}</span>
        </div>
        <div
          className="meter"
          role="img"
          aria-label={t("reqKnown", { known, total: items.length })}
        >
          <span style={{ width: `${(known / items.length) * 100}%` }} />
        </div>
      </div>
      <ul className="req-grid">
        {items.map((i) => (
          <li
            key={i.id}
            className={`req-card ${i.value ? "known" : "missing"}`}
            style={{ borderLeftColor: i.color }}
          >
            <div className="row between">
              <span className="req-label">
                <span aria-hidden="true">{i.value ? "✓" : "?"}</span> {i.label}
              </span>
              {!i.value && onAsk && (
                <button type="button" className="btn-ghost small" onClick={() => onAsk(i.id)}>
                  {t("ask")}
                </button>
              )}
            </div>
            <div className="req-value">
              {i.value ?? <span className="muted">{t("missing")}</span>}
            </div>
            {i.hint && <div className="warn small-text">{i.hint}</div>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ==================================================================== */
/* Project methodology graph + inference review                         */
/* ==================================================================== */

const EDGE_STYLE: Record<
  EdgeState,
  { stroke: string; width: number; dash?: string; opacity: number }
> = {
  taken: { stroke: "#818cf8", width: 2.8, opacity: 1 },
  unknown: { stroke: "#fbbf24", width: 2.4, dash: "7 4", opacity: 1 },
  skipped: { stroke: "#f87171", width: 1.6, dash: "2 5", opacity: 0.85 },
  idle: { stroke: "#475569", width: 1.4, opacity: 0.7 },
};

const SEVERITY_ICON: Record<InferenceIssue["severity"], string> = {
  ok: "✓",
  info: "ℹ",
  warn: "⚠",
  error: "✕",
};

export function MethodologyGraphViz({
  graph,
  plan,
  labelOf = (x) => x,
}: {
  graph: MethodologyGraph | null;
  plan: PlanResult | null;
  /** maps a skill name to its standard vocabulary label */
  labelOf?: (skill: string) => string;
}) {
  const t = useTranslations("graphs");
  const ti = useTranslations("inference");
  const tc = useTranslations("capability");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const ctx = plan?.inferredContext;
  const active = useMemo(() => new Set(plan?.planNodes.map((n) => n.id) ?? []), [plan]);
  const layout = useMemo(
    () => (graph ? layoutMethodology(graph, active, ctx ?? {}) : null),
    [graph, active, ctx],
  );
  const issues = useMemo(
    () => (graph && layout ? reviewInference(graph, plan, layout) : []),
    [graph, plan, layout],
  );

  if (!graph || !layout) {
    return (
      <div className="log">
        <p className="muted">{t("methodLoading")}</p>
      </div>
    );
  }

  const selected = graph.nodes.find((n) => n.id === selectedId) ?? null;
  const planNode = plan?.planNodes.find((n) => n.id === selectedId);
  const outgoing = layout.edges.filter((e) => e.from === selectedId);
  const nameOf = (id: string) => graph.nodes.find((n) => n.id === id)?.name ?? id;
  const entryId = plan?.entryNode ?? null;
  const markers: [EdgeState, string][] = [
    ["taken", "#818cf8"],
    ["unknown", "#fbbf24"],
    ["skipped", "#f87171"],
    ["idle", "#475569"],
  ];

  return (
    <div className="stack">
      <div className="log">
        <svg
          className="gsvg"
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          style={{ "--w": `${layout.width}px` } as CSSProperties}
          role="group"
          aria-label={t("methodTitle")}
        >
          <defs>
            {markers.map(([state, color]) => (
              <marker
                key={state}
                id={`arrow-${state}`}
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="10"
                markerHeight="10"
                markerUnits="userSpaceOnUse"
                orient="auto"
              >
                <path d="M0 0 L10 5 L0 10 z" fill={color} />
              </marker>
            ))}
          </defs>

          {/* idle edges first so the planned path draws on top */}
          {[...layout.edges]
            .sort((x, y) => Number(x.state !== "idle") - Number(y.state !== "idle"))
            .map((e) => {
              const st = EDGE_STYLE[e.state];
              return (
                <path
                  key={e.id}
                  d={e.path}
                  fill="none"
                  stroke={st.stroke}
                  strokeWidth={st.width}
                  strokeDasharray={st.dash}
                  strokeOpacity={st.opacity}
                  markerEnd={`url(#arrow-${e.state})`}
                />
              );
            })}

          {layout.nodes.map(({ id, x, y, node }) => {
            const isActive = active.has(id);
            const blocked = plan?.blockedAtNodeId === id;
            const isSel = selectedId === id;
            const worst = worstCapability(plan?.capabilityReport?.[id]);
            const stroke = blocked
              ? "#ef4444"
              : isSel
                ? "#ffffff"
                : isActive
                  ? "#6366f1"
                  : "#3a4056";
            const lines = wrap(node.name, 24, 2);
            return (
              <g
                key={id}
                style={{ cursor: "pointer" }}
                role="button"
                tabIndex={0}
                aria-pressed={isSel}
                aria-label={`${node.name}${isActive ? "" : ` (${t("notInPlan")})`}`}
                className={blocked ? "node-blocked" : undefined}
                onClick={() => setSelectedId(isSel ? null : id)}
                onKeyDown={(ev) => {
                  if (ev.key === "Enter" || ev.key === " ") {
                    ev.preventDefault();
                    setSelectedId(isSel ? null : id);
                  }
                }}
              >
                <rect
                  x={x}
                  y={y}
                  width={NODE_W}
                  height={NODE_H}
                  rx={12}
                  fill={isActive ? "#1b1f33" : "#12141d"}
                  stroke={stroke}
                  strokeWidth={isActive || isSel || blocked ? 2.2 : 1.2}
                  opacity={isActive ? 1 : 0.72}
                />
                {lines.map((l, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: static short list
                  <text
                    key={i}
                    x={x + 14}
                    y={y + 24 + i * 16}
                    fontSize={13.5}
                    fontWeight={600}
                    fill={isActive ? "#f4f4f5" : "#a1a1aa"}
                  >
                    {l}
                  </text>
                ))}
                <text x={x + 14} y={y + NODE_H - 10} fontSize={11.5} fill="#a1a1aa">
                  {t("hoursRange", {
                    min: Math.round(node.hours.min),
                    max: Math.round(node.hours.max),
                  })}
                </text>
                {worst && (
                  <g>
                    <title>
                      {tc(worst as "independent" | "upskill" | "collaborate" | "unsupported")}
                    </title>
                    <circle
                      cx={x + NODE_W - 18}
                      cy={y + NODE_H - 16}
                      r={7}
                      fill={CAP_COLOR[worst] ?? "#64748b"}
                    />
                  </g>
                )}
                {entryId === id && (
                  <g>
                    <rect x={x + 10} y={y - 10} width={54} height={18} rx={9} fill="#6366f1" />
                    <text
                      x={x + 37}
                      y={y + 3}
                      textAnchor="middle"
                      fontSize={10.5}
                      fontWeight={700}
                      fill="#fff"
                    >
                      {t("start")}
                    </text>
                  </g>
                )}
                {blocked && (
                  <g>
                    <rect
                      x={x + NODE_W - 78}
                      y={y - 10}
                      width={68}
                      height={18}
                      rx={9}
                      fill="#ef4444"
                    />
                    <text
                      x={x + NODE_W - 44}
                      y={y + 3}
                      textAnchor="middle"
                      fontSize={10.5}
                      fontWeight={700}
                      fill="#fff"
                    >
                      {t("blocked")}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {/* condition labels on top, with a backing plate so they stay readable */}
          {layout.edges
            .filter((e) => e.text)
            .map((e) => {
              const color = EDGE_STYLE[e.state].stroke;
              const glyph = e.cond === "true" ? "✓" : e.cond === "false" ? "✗" : "?";
              if (e.lane) {
                // lane edges: just a badge (full condition in the tooltip and in the step details)
                return (
                  <g key={`l-${e.id}`}>
                    <title>{e.text}</title>
                    <circle cx={e.label.x} cy={e.label.y} r={9} fill="#0b0d14" stroke={color} />
                    <text
                      x={e.label.x}
                      y={e.label.y + 4}
                      textAnchor="middle"
                      fontSize={11}
                      fontWeight={700}
                      fill={color}
                    >
                      {glyph}
                    </text>
                  </g>
                );
              }
              const text = truncate(`${glyph} ${e.text}`, 34);
              const w = text.length * 6.4 + 14;
              return (
                <g key={`l-${e.id}`}>
                  <title>{e.text}</title>
                  <rect
                    x={e.label.x - w / 2}
                    y={e.label.y - 10}
                    width={w}
                    height={20}
                    rx={10}
                    fill="#0b0d14"
                    stroke={color}
                    strokeOpacity={0.85}
                  />
                  <text
                    x={e.label.x}
                    y={e.label.y + 4}
                    textAnchor="middle"
                    fontSize={11}
                    fill={e.state === "idle" ? "#a1a1aa" : color}
                  >
                    {text}
                  </text>
                </g>
              );
            })}
        </svg>
      </div>

      <ul className="legend" aria-label={t("legendMethod")}>
        <li>
          <span className="lg-line" style={{ background: "#818cf8" }} aria-hidden="true" />
          {t("edgeTaken")}
        </li>
        <li>
          <span className="lg-line dashed" style={{ color: "#fbbf24" }} aria-hidden="true" />
          {t("edgeUnknown")}
        </li>
        <li>
          <span className="lg-line dotted" style={{ color: "#f87171" }} aria-hidden="true" />
          {t("edgeSkipped")}
        </li>
        <li>
          <span className="lg-line" style={{ background: "#475569" }} aria-hidden="true" />
          {t("edgeIdle")}
        </li>
        {Object.entries(CAP_COLOR).map(([name, color]) => (
          <li key={name}>
            <span className="dot" style={{ background: color }} aria-hidden="true" />
            {tc(name as "independent" | "upskill" | "collaborate" | "unsupported")}
          </li>
        ))}
      </ul>

      <div className="detail" aria-live="polite">
        {selected ? (
          <>
            <div className="row">
              <strong>{selected.name}</strong>
              <span className="badge">{selected.category}</span>
              <span className="badge">
                {t("hoursDetail", {
                  min: Math.round(selected.hours.min),
                  likely: Math.round(selected.hours.likely),
                  max: Math.round(selected.hours.max),
                })}
              </span>
              {!planNode && <span className="badge">{t("notInPlan")}</span>}
            </div>
            <div className="row">
              <span className="muted">{t("skills")}</span>
              {selected.requiredSkills.length === 0 && (
                <span className="muted">{t("noSkills")}</span>
              )}
              {selected.requiredSkills.map((skill) => {
                const st = plan?.capabilityReport?.[selected.id]?.find(
                  (c) => c.skill === skill,
                )?.status;
                return (
                  <span
                    key={skill}
                    className="badge"
                    style={st ? { borderColor: CAP_COLOR[st] } : undefined}
                  >
                    {st && (
                      <span
                        className="dot"
                        style={{ background: CAP_COLOR[st] }}
                        aria-hidden="true"
                      />
                    )}
                    {labelOf(skill)}
                    {st
                      ? ` · ${tc(st as "independent" | "upskill" | "collaborate" | "unsupported")}`
                      : ""}
                  </span>
                );
              })}
            </div>
            {outgoing.length > 0 && (
              <ul className="next-steps">
                {outgoing.map((e) => (
                  <li key={e.id}>
                    → <strong>{nameOf(e.to)}</strong>{" "}
                    <span className="muted">{e.text ? `(${e.text})` : `(${t("always")})`}</span>{" "}
                    <span style={{ color: EDGE_STYLE[e.state].stroke }}>
                      {t(`state_${e.state}`)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <p className="muted">{t("clickNode")}</p>
        )}
      </div>

      <section className="inference" aria-label={t("inferenceTitle")}>
        <h3>{t("inferenceTitle")}</h3>
        <ul>
          {issues.map((i) => (
            <li key={`${i.code}-${JSON.stringify(i.params)}`} className={`issue ${i.severity}`}>
              <span aria-hidden="true">{SEVERITY_ICON[i.severity]}</span>
              <span>{ti(i.code, i.params)}</span>
            </li>
          ))}
        </ul>
        {plan?.reasoning && (
          <details>
            <summary className="muted">{t("reasoning")}</summary>
            <p className="muted">{plan.reasoning}</p>
          </details>
        )}
      </section>
    </div>
  );
}
