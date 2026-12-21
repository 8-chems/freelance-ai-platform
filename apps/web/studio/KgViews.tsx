"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { type Knowledge, RULES } from "./kg";
import { type SkillEconomics, type TaskEconomics, weeksLabel } from "./kg/economics";
import { type Derivation, derive } from "./kg/engine";
import { fmtDate, fmtNum } from "./kg/format";
import type { MatchResult } from "./kg/match";
import type { Triple } from "./kg/types";

/* ---------------------------------------------------------------- shared */

export function RuleBadge({ rule }: { rule: string }) {
  if (!rule) return null;
  const def = RULES.find((r) => r.rule === rule);
  return (
    <span
      className="rule-badge"
      title={def ? `${def.name} — if ${def.if} → then ${def.then}` : rule}
    >
      {rule}
    </span>
  );
}

function DerivationNode({ d }: { d: Derivation }) {
  const t = useTranslations("kg");
  const inferred = d.triple?.status === "inferred";
  return (
    <li>
      <span>{d.text}</span>{" "}
      {inferred ? (
        <RuleBadge rule={d.triple?.rule ?? ""} />
      ) : (
        <span className="muted">· {t("leaf")}</span>
      )}
      {inferred && d.triple?.explanation && (
        <div className="muted small-text">{d.triple.explanation}</div>
      )}
      {d.children.length > 0 && (
        <ul className="why-tree">
          {d.children.map((c, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: premises are positional
            <DerivationNode key={i} d={c} />
          ))}
        </ul>
      )}
    </li>
  );
}

/** One inferred triple with its rule and an expandable derivation down to the stated facts. */
export function InferredRow({ triple, k }: { triple: Triple; k: Knowledge }) {
  const t = useTranslations("kg");
  const [open, setOpen] = useState(false);
  return (
    <li className="inferred-row">
      <div className="row">
        <span className="muted">{triple.predicate.replace(/_/g, " ").toLowerCase()}</span>
        <strong>{triple.object}</strong>
        <RuleBadge rule={triple.rule} />
        <button
          type="button"
          className="btn-ghost small"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? t("hideWhy") : t("why")}
        </button>
      </div>
      {open && (
        <ul className="why-tree">
          <DerivationNode d={derive(triple, k.index)} />
        </ul>
      )}
    </li>
  );
}

export function KgSourceToggle({
  source,
  hasExample,
  onChange,
}: {
  source: Knowledge["source"];
  hasExample: boolean;
  onChange: (s: Knowledge["source"]) => void;
}) {
  const t = useTranslations("kg");
  if (!hasExample) return null;
  return (
    <div className="row" role="group" aria-label={t("title")}>
      {(["example", "live"] as const).map((s) => (
        <button
          key={s}
          type="button"
          className="chip"
          aria-pressed={source === s}
          onClick={() => onChange(s)}
        >
          {t(s === "example" ? "sourceExample" : "sourceLive")}
        </button>
      ))}
    </div>
  );
}

export function KgHeader({
  k,
  hasExample,
  onSource,
}: { k: Knowledge; hasExample: boolean; onSource: (s: Knowledge["source"]) => void }) {
  const t = useTranslations("kg");
  return (
    <div className="stack">
      <KgSourceToggle source={k.source} hasExample={hasExample} onChange={onSource} />
      <p className="muted">{t(k.source === "example" ? "exampleNote" : "liveNote")}</p>
    </div>
  );
}

const money = (n: number, cur: string) => `${fmtNum(n)} ${cur}`;
const range = (a: number, b: number, cur: string) =>
  a === b ? money(a, cur) : `${fmtNum(a)}–${fmtNum(b)} ${cur}`;

function useRateText() {
  const t = useTranslations("kg");
  return {
    task: (e: TaskEconomics) =>
      e.item?.unit === "fixed"
        ? t("fixedEq", { rate: Math.round(e.ratePerHour), cur: e.currency })
        : t("perHourValue", { rate: Math.round(e.ratePerHour), cur: e.currency }),
    skill: (e: SkillEconomics) =>
      e.fixedOnly
        ? t("fixedEq", { rate: Math.round(e.ratePerHour), cur: e.currency })
        : t("perHourValue", { rate: Math.round(e.ratePerHour), cur: e.currency }),
  };
}

export function RulesLegend() {
  const t = useTranslations("kg");
  return (
    <details>
      <summary className="muted">{t("rulesTitle", { count: RULES.length })}</summary>
      <ul className="rules-list">
        {RULES.map((r) => (
          <li key={r.rule}>
            <RuleBadge rule={r.rule} /> <strong>{r.name}</strong>
            <div className="muted small-text">
              {t("ruleIf")} {r.if} → {t("ruleThen")} {r.then}
            </div>
          </li>
        ))}
      </ul>
    </details>
  );
}

/* ---------------------------------------------------------------- client */

/** Tasks of the request with rate, cost and achievement period for the freelancer (rules R1–R7 + rate card ÷ capacity). */
export function TaskTable({ k }: { k: Knowledge }) {
  const t = useTranslations("kg");
  const rate = useRateText();
  const c = k.clientView;
  if (!c) return null;
  const ruleOf = new Map(c.tasks.map((x) => [x.name, x.rule]));
  const totals = k.tasks.reduce(
    (a, e) => ({
      h: [a.h[0] + e.hours[0], a.h[1] + e.hours[1]] as [number, number],
      c: [a.c[0] + e.cost[0], a.c[1] + e.cost[1]] as [number, number],
    }),
    { h: [0, 0] as [number, number], c: [0, 0] as [number, number] },
  );
  const cap = k.freelancerView?.availability?.capacity ?? 0;
  const totalWeeks =
    cap > 0 && totals.h[1] > 0
      ? ([Math.ceil(totals.h[0] / cap), Math.ceil(totals.h[1] / cap)] as [number, number])
      : null;
  const cur = k.tasks[0]?.currency ?? "EUR";
  return (
    <div className="table-wrap">
      <table className="kg-table">
        <thead>
          <tr>
            <th>{t("colTask")}</th>
            <th>{t("colSkill")}</th>
            <th>{t("colHours")}</th>
            <th>{t("colRate")}</th>
            <th>{t("colCost")}</th>
            <th>{t("colPeriod")}</th>
            <th>{t("colRule")}</th>
          </tr>
        </thead>
        <tbody>
          {k.tasks.map((e) => (
            <tr key={e.task}>
              <td>{e.task}</td>
              <td>{e.skill}</td>
              <td>{t("hours", { min: e.hours[0], max: e.hours[1] })}</td>
              <td title={e.fallback ? t("fallbackRate") : undefined}>
                {rate.task(e)}
                {e.fallback ? " *" : ""}
              </td>
              <td>{range(e.cost[0], e.cost[1], e.currency)}</td>
              <td>{e.weeks ? t("weeks", { range: weeksLabel(e.weeks) }) : "—"}</td>
              <td>
                <RuleBadge rule={ruleOf.get(e.task) ?? ""} />
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={2}>{t("total")}</td>
            <td>{t("hours", { min: totals.h[0], max: totals.h[1] })}</td>
            <td />
            <td>{range(totals.c[0], totals.c[1], cur)}</td>
            <td>{totalWeeks ? t("weeks", { range: weeksLabel(totalWeeks) }) : "—"}</td>
            <td />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

export function ClientKgView({ k }: { k: Knowledge }) {
  const t = useTranslations("kg");
  const c = k.clientView;
  if (!c) return <p className="notice muted">{t("noRequest")}</p>;

  const inferred = k.client.filter(
    (x) => x.status === "inferred" && x.predicate !== "REQUIRES_TASK",
  );
  const stated = k.client.filter((x) => x.status === "asserted");
  const costBand = k.client.find((x) => x.predicate === "ESTIMATED_COST_BAND")?.object;

  return (
    <div className="stack">
      <div className="kg-summary">
        <div>
          <span className="muted">{t("summaryEffort")}</span>
          <b>{c.effort ? t("hours", { min: c.effort[0], max: c.effort[1] }) : "—"}</b>
        </div>
        <div>
          <span className="muted">{t("summaryCost")}</span>
          <b>{costBand ?? "—"}</b>
        </div>
        <div>
          <span className="muted">{t("summaryCompliance")}</span>
          <b>{c.gdpr ? "GDPR" : t("none")}</b>
        </div>
        <div>
          <span className="muted">{t("summaryRisks")}</span>
          <b className={c.risks.length ? "warn" : ""}>
            {c.risks.length ? c.risks.join(", ") : t("none")}
          </b>
        </div>
      </div>

      <h3>{t("tasksTitle")}</h3>
      <TaskTable k={k} />

      <h3>{t("inferredTitle")}</h3>
      <ul className="inferred-list">
        {inferred.map((x) => (
          <InferredRow key={`${x.predicate}-${x.object}`} triple={x} k={k} />
        ))}
      </ul>

      <details>
        <summary className="muted">{t("assertedFacts", { count: stated.length })}</summary>
        <ul className="muted">
          {stated.map((x) => (
            <li key={`${x.subject}-${x.predicate}-${x.object}`}>
              {x.subject} · {x.predicate.replace(/_/g, " ").toLowerCase()} · {x.object}
            </li>
          ))}
        </ul>
      </details>
      <RulesLegend />
    </div>
  );
}

/* ---------------------------------------------------------------- freelancer */

export function FreelancerKgView({
  k,
  freelancerName,
  isClientView = false,
}: {
  k: Knowledge;
  freelancerName?: string;
  isClientView?: boolean;
}) {
  const t = useTranslations("kg");
  const rate = useRateText();
  const f = k.freelancerView;
  if (!f) return <p className="notice muted">{t("noFreelancer")}</p>;

  const displayName = isClientView ? freelancerName || f.name : t("meLabel");
  const skills = [...f.skills].sort(
    (a, b) =>
      Number(a.origin === "inferred") - Number(b.origin === "inferred") ||
      (b.years ?? 0) - (a.years ?? 0),
  );
  const inferred = k.freelancer.filter(
    (x) => x.status === "inferred" && x.predicate !== "HAS_SKILL",
  );
  const pkg = f.rateCard.find((p) => p.covers.length > 0);

  return (
    <div className="stack">
      <div className="kg-summary">
        <div>
          <span className="muted">{t("capacity")}</span>
          <b>
            {f.availability
              ? t("capacityValue", {
                  hours: f.availability.capacity,
                  date: fmtDate(f.availability.fromDate),
                })
              : "—"}
          </b>
        </div>
        <div>
          <span className="muted">{t("reputation")}</span>
          <b>
            {f.reputation
              ? t("reputationValue", {
                  mean: f.reputation.mean.toFixed(1),
                  onTime: Math.round(f.reputation.onTimeShare * 100),
                })
              : "—"}
          </b>
        </div>
        <div>
          <span className="muted">GDPR</span>
          <b className={f.gdprReady ? "ok" : "warn"}>
            {f.gdprReady ? t("gdprReady") : t("notGdpr")}
          </b>
        </div>
      </div>

      <h3>{t("freelancerTitleNamed", { name: displayName })}</h3>
      <div className="table-wrap">
        <table className="kg-table">
          <thead>
            <tr>
              <th>{t("colSkillF")}</th>
              <th>{t("colLevel")}</th>
              <th>{t("colYears")}</th>
              <th>{t("colHow")}</th>
              <th>{t("colRate")}</th>
              <th>{t("colPeriod")}</th>
            </tr>
          </thead>
          <tbody>
            {skills.map((s) => {
              const e = k.skills.get(s.skill);
              return (
                <tr key={s.skill} className={s.origin === "inferred" ? "inferred" : undefined}>
                  <td>
                    {s.skill}{" "}
                    {s.proven && (
                      <span className="proven" title={t("provenTitle")}>
                        ★ {t("proven")}
                      </span>
                    )}
                  </td>
                  <td>{s.level ? t("levelN", { n: s.level }) : "—"}</td>
                  <td>{s.years ?? "—"}</td>
                  <td>
                    {s.origin === "inferred"
                      ? t("howInherited", { why: s.via ?? "" })
                      : t("howAsserted")}
                  </td>
                  <td title={e?.fallback ? t("fallbackRate") : undefined}>
                    {e ? `${rate.skill(e)}${e.fallback ? " *" : ""}` : "—"}
                  </td>
                  <td>{e?.weeks ? t("weeks", { range: weeksLabel(e.weeks) }) : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {(f.domainExperience.size > 0 || f.taskExperience.size > 0) && (
        <div className="stack">
          <h3>{t("experience")}</h3>
          {f.domainExperience.size > 0 && (
            <div className="row">
              <span className="muted">{t("domains")}</span>
              {[...f.domainExperience].map(([d, n]) => (
                <span key={d} className="badge">
                  {d} · {t("projectsN", { count: n })}
                </span>
              ))}
            </div>
          )}
          {f.taskExperience.size > 0 && (
            <div className="row">
              <span className="muted">{t("taskExp")}</span>
              {[...f.taskExperience].map(([task, n]) => (
                <span key={task} className="badge">
                  {task} · {t("projectsN", { count: n })}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      <h3>{t("rateCardTitle")}</h3>
      {f.rateCard.length === 0 ? (
        <p className="muted">{t("noRateCard")}</p>
      ) : (
        <ul className="muted compact">
          {f.rateCard.map((p) => (
            <li key={p.name}>
              {p.unit === "fixed"
                ? t("priceFixed", {
                    name: p.name.replace(/^Price: /, ""),
                    amount: fmtNum(p.amount),
                    cur: p.currency,
                  })
                : t("priceHourly", {
                    name: p.name.replace(/^Price: /, ""),
                    amount: fmtNum(p.amount),
                    cur: p.currency,
                  })}
              {p.covers.length > 0 && ` · ${t("packageCovers", { count: p.covers.length })}`}
            </li>
          ))}
          {pkg ? null : null}
        </ul>
      )}

      {inferred.length > 0 && (
        <>
          <h3>{t("inferredTitle")}</h3>
          <ul className="inferred-list">
            {inferred.map((x) => (
              <InferredRow key={`${x.predicate}-${x.object}`} triple={x} k={k} />
            ))}
          </ul>
        </>
      )}
      <RulesLegend />
    </div>
  );
}

/* ---------------------------------------------------------------- matching */

function MatchCard({
  r,
  n,
  own,
  k,
  freelancerName,
  isClientView = false,
}: {
  r: MatchResult;
  n: number;
  own: boolean;
  k: Knowledge;
  freelancerName?: string;
  isClientView?: boolean;
}) {
  const t = useTranslations("kg");
  void k;
  const ownLabel = isClientView ? freelancerName || r.candidate : t("meLabel");
  return (
    <section className={`match-card ${r.eliminated ? "eliminated" : ""}`}>
      <div className="row between">
        <div className="row">
          <strong>
            {t("rank", { n })} {own ? ownLabel : r.candidate}
          </strong>
          {own && (
            <span className="badge">
              {isClientView ? t("candidateSelfClient", { name: ownLabel }) : t("candidateSelfMe")}
            </span>
          )}
          {r.imported && <span className="badge">{t("published")}</span>}
        </div>
        {r.eliminated ? (
          <span className="fit over">{t("eliminated")}</span>
        ) : (
          <span className="score-total">
            {t("total7")} {r.total.toFixed(2)}
          </span>
        )}
      </div>
      <ul className="criteria">
        {r.criteria.map((c) => (
          <li key={c.id}>
            <div className="row between">
              <span>
                <RuleBadge rule={c.id} /> {c.name}{" "}
                <span className="muted">
                  · {c.weight === "hard" ? t("hardGate") : t("weight", { w: c.weight })}
                </span>
                {c.inferenceRules?.map((ir) => (
                  <span key={ir} style={{ marginLeft: 4 }}>
                    <RuleBadge rule={ir} />
                  </span>
                ))}
              </span>
              <b>{c.score.toFixed(2)}</b>
            </div>
            <div className="bar" role="img" aria-label={t("score", { score: c.score.toFixed(2) })}>
              <span
                style={{ width: `${Math.round(c.score * 100)}%` }}
                className={c.score < 0.5 ? "low" : undefined}
              />
            </div>
            <div className="muted small-text">{c.explanation}</div>
            {c.skillDetails && c.skillDetails.length > 0 && (
              <div className="row" style={{ marginTop: 4 }}>
                {c.skillDetails.map((sd) => (
                  <span
                    key={sd.required}
                    className="badge"
                    title={sd.chain.length > 1 ? sd.chain.join(" → SUBSKILL_OF → ") : sd.via}
                  >
                    {sd.matched ? "✓" : "✕"} {sd.required}
                    {sd.via === "inferred_f1" && sd.chain.length > 1
                      ? ` (F1: ${sd.chain[0]} → ${sd.required})`
                      : ""}
                    {sd.via === "certificate_f6" ? " (F6)" : ""}
                    {sd.proven ? " ★" : ""}
                  </span>
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function MatchView({
  k,
  freelancerName,
  isClientView = false,
}: {
  k: Knowledge;
  freelancerName?: string;
  isClientView?: boolean;
}) {
  const t = useTranslations("kg");
  if (k.ranking.length === 0) return <p className="notice muted">{t("noMatch")}</p>;
  return (
    <div className="stack">
      <h3>{t("matchTitle")}</h3>
      <p className="muted">{t("matchHint")}</p>
      {k.ranking.map((r, i) => (
        <MatchCard
          key={r.candidate}
          r={r}
          n={i + 1}
          own={k.own?.candidate === r.candidate}
          k={k}
          freelancerName={freelancerName}
          isClientView={isClientView}
        />
      ))}
      <RulesLegend />
    </div>
  );
}
