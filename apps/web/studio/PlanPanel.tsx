"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import type { JiraSyncOutput } from "../lib/jobs";
import { JiraSyncCard } from "./JiraSyncCard";
import { TaskTable } from "./KgViews";
import { ProcessCard } from "./ProcessCard";
import { QuestionCard } from "./QuestionCard";
import type { Advice, FieldId, Fit, Source, Tier } from "./advisor";
import type { Knowledge } from "./kg";
import type { StageView } from "./process";
import { EmptyState, SkeletonLines, Spinner } from "./ui";
import type { JobState } from "./useQueueJob";
import type { Studio } from "./useStudio";

type PlanSection = "overview" | "stack" | "process" | "review" | "all";
const FEEDBACK_CHIPS = ["budget", "deadline", "tools", "scope", "data", "deploy"] as const;
const SOURCE_ICON: Record<Source, string> = { client: "●", cv: "◆", suggested: "○" };

type TFn = ReturnType<typeof useTranslations>;

function FitBadge({ fit, t }: { fit: Fit; t: TFn }) {
  return <span className={`fit ${fit}`}>{t(`fit.${fit}`)}</span>;
}

export function PlanPanel({
  s,
  advice,
  isClientView = false,
  onCite,
  onAskField,
  onGoToBrief,
  onGoToPitch,
  jira,
  onApprove,
  onSyncJira,
  knowledge,
  process,
}: {
  knowledge: Knowledge;
  process: StageView[];
  jira: JobState<JiraSyncOutput>;
  /** Approves the plan and kicks off the Jira backlog creation. */
  onApprove: () => void;
  onSyncJira: () => void;
  s: Studio;
  advice: Advice | null;
  isClientView?: boolean;
  onCite: (factId: string) => void;
  onAskField: (field: FieldId) => void;
  onGoToBrief: () => void;
  onGoToPitch: () => void;
}) {
  const t = useTranslations("advisor");
  const tr = useTranslations("review");
  const te = useTranslations("estimate");
  const tk = useTranslations("kg");
  const locale = useLocale();
  const [feedback, setFeedback] = useState("");
  const [selectedTierId, setSelectedTierId] = useState<Tier["id"] | null>(null);
  const [section, setSection] = useState<PlanSection>("overview");
  const show = (sName: Exclude<PlanSection, "all">) => section === "all" || section === sName;
  const busy = s.loading !== null;
  const name = s.freelancerName;

  const fmt = (n: number, currency: string) =>
    new Intl.NumberFormat(locale === "fr" ? "fr-FR" : "en-IE", {
      style: "currency",
      currency,
      maximumFractionDigits: 0,
    }).format(n);

  if (s.loading === "plan" && !advice) return <SkeletonLines rows={7} />;
  if (!advice || !s.plan || !s.estimate) {
    return (
      <EmptyState
        title={t("emptyTitle")}
        action={
          <button type="button" className="btn-primary" onClick={onGoToBrief}>
            {te("goToBrief")}
          </button>
        }
      >
        {t("emptyBody")}
      </EmptyState>
    );
  }

  const e = s.estimate;
  const cur = e.price.currency;
  const { budget, deadline } = advice;
  const range =
    budget.min !== undefined && budget.max !== undefined
      ? t("rangeBoth", { min: fmt(budget.min, cur), max: fmt(budget.max, cur) })
      : budget.max !== undefined
        ? t("rangeMax", { max: fmt(budget.max, cur) })
        : budget.min !== undefined
          ? t("rangeMin", { min: fmt(budget.min, cur) })
          : "";
  const suggested = advice.tiers.find((x) => x.id === budget.suggestedTier);

  const sendFeedback = () => {
    const text = feedback.trim();
    if (!text || busy) return;
    setFeedback("");
    void s.handlePlanFeedback(text);
  };
  const addChip = (id: (typeof FEEDBACK_CHIPS)[number]) =>
    setFeedback((prev) => (prev ? `${prev} ${tr(`chip.${id}`)}` : tr(`chip.${id}`)));
  const chooseTier = (tier: Tier) => {
    if (busy) return;
    const msg = tr("askTier", {
      tier: t(`tier.${tier.id}`),
      hours: tier.hours,
      price: fmt(tier.priceCents / 100, cur),
    });
    setSelectedTierId(tier.id);
    setFeedback(msg);
    void s.handlePlanFeedback(msg);
  };

  return (
    <div className="stack" aria-busy={s.loading === "plan"}>
      <div className="row between">
        <div>
          <h2>{t("title")}</h2>
          <p className="muted">
            {isClientView ? t("subtitleClient", { name }) : t("subtitleSelf")}
          </p>
        </div>
        <div className="row">
          {s.loading === "plan" && (
            <span className="muted row" role="status">
              <Spinner /> {te("updating")}
            </span>
          )}
          <span className="badge">{t("version", { n: s.planVersion })}</span>
          {s.approved && <span className="fit fits">✓ {t("approvedBadge")}</span>}
        </div>
      </div>

      <div className="row" role="group" aria-label={t("title")}>
        {(
          [
            ["overview", t("secOverview")],
            ["stack", t("secStack")],
            ["process", t("secProcess")],
            ["review", t("secReview")],
            ["all", t("secAll")],
          ] as [PlanSection, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className="chip"
            aria-pressed={section === id}
            onClick={() => setSection(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {/* ---- at a glance ---- */}
      {show("overview") && (
        <section className="plan-section">
          <h3>{t("glance")}</h3>
          <div className="stats">
            <div>
              {te("effort")}
              <b>
                {te("unitHours", { value: e.effortHours.p50.toFixed(0) })} –{" "}
                {te("unitHours", { value: e.effortHours.p80.toFixed(0) })}
              </b>
            </div>
            <div>
              {te("timeline")}
              <b>
                {te("unitDays", { value: e.calendarDays.p50 })} –{" "}
                {te("unitDays", { value: e.calendarDays.p80 })}
              </b>
            </div>
            <div>
              {te("price")}
              <b className="ok">
                {fmt(e.price.p50Cents / 100, cur)} – {fmt(e.price.p80Cents / 100, cur)}
              </b>
            </div>
          </div>
          <div className="row">
            <span className="muted">{t("useCases")}</span>
            {advice.useCases.length === 0 ? (
              <span className="badge">{t("ucNone")}</span>
            ) : (
              advice.useCases.map((u) => (
                <span key={u} className="badge">
                  {t(`uc.${u}`)}
                </span>
              ))
            )}
          </div>
        </section>
      )}

      {/* ---- budget & deadline ---- */}
      {show("overview") && (
        <section className="plan-section">
          <h3>
            {t("budget")} <FitBadge fit={budget.fit} t={t} />
          </h3>
          <p>
            {budget.fit === "unknown"
              ? t("budgetMsg.unknown")
              : t(`budgetMsg.${budget.fit}`, {
                  p50: fmt(budget.p50, cur),
                  p80: fmt(budget.p80, cur),
                  range,
                })}
          </p>
          {budget.fit === "over" || budget.fit === "tight" ? (
            <p className="muted">
              {suggested
                ? t("budgetMsg.suggest", {
                    tier: t(`tier.${suggested.id}`),
                    price: fmt(suggested.priceCents / 100, cur),
                  })
                : budget.max !== undefined
                  ? t("budgetMsg.noTier")
                  : ""}
            </p>
          ) : null}

          <h3>
            {t("deadline")} <FitBadge fit={deadline.fit} t={t} />
          </h3>
          <p>
            {deadline.fit === "unknown" || deadline.targetDays === undefined
              ? t("deadlineMsg.unknown")
              : t(`deadlineMsg.${deadline.fit}`, {
                  p50: deadline.p50Days,
                  p80: deadline.p80Days,
                  target: deadline.targetDays,
                })}
          </p>
        </section>
      )}

      {/* ---- cost and achievement period per task (rate card ÷ capacity) ---- */}
      {show("stack") && knowledge.clientView && (
        <section className="plan-section">
          <h3>{tk("tasksTitle")}</h3>
          <TaskTable k={knowledge} />
        </section>
      )}

      {/* ---- scope options ---- */}
      {show("overview") && (
        <section className="plan-section">
          <h3>{t("scope")}</h3>
          <p className="muted">{t("scopeHint")}</p>
          <div className="tiers">
            {advice.tiers.map((tier) => {
              const isSelected = selectedTierId === tier.id;
              return (
                <div
                  key={tier.id}
                  className={`tier ${budget.suggestedTier === tier.id ? "suggested" : ""} ${isSelected ? "suggested" : ""}`}
                >
                  <strong>{t(`tier.${tier.id}`)}</strong>
                  <span>
                    {te("unitHours", { value: tier.hours })} · {t("tierDays", { days: tier.days })}
                  </span>
                  <span className="ok">{fmt(tier.priceCents / 100, cur)}</span>
                  {budget.suggestedTier === tier.id && (
                    <span className="fit fits">{t("tierSuggested")}</span>
                  )}
                  <details>
                    <summary className="muted">
                      {t("tierIncludes", { count: tier.nodeNames.length })}
                    </summary>
                    <ul className="muted">
                      {tier.nodeNames.map((n) => (
                        <li key={n}>{n}</li>
                      ))}
                    </ul>
                  </details>
                  {!s.approved && (
                    <button
                      type="button"
                      className={isSelected ? "btn-primary small" : "btn-ghost small"}
                      aria-pressed={isSelected}
                      disabled={busy}
                      onClick={() => chooseTier(tier)}
                    >
                      {isSelected ? `✓ ${t("choose")}` : t("choose")}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* ---- stack ---- */}
      {show("stack") && (
        <section className="plan-section">
          <h3>{t("stack")}</h3>
          <p className="muted source-legend">
            {(["client", "cv", "suggested"] as Source[]).map((k) => (
              <span key={k}>
                <span aria-hidden="true">{SOURCE_ICON[k]}</span>{" "}
                {k === "cv"
                  ? isClientView
                    ? t("src.cvClient", { name })
                    : t("src.cvSelf")
                  : t(`src.${k}`)}
              </span>
            ))}
          </p>
          <div className="row">
            <strong>{t("cloudTitle")}:</strong>
            <span className="badge">{t(`cloud.${advice.cloud.provider}`)}</span>
            <span className="muted">{t(`cloudWhy.${advice.cloud.source}`)}</span>
            {advice.cloud.euRegion && <span className="badge">🇪🇺 {t("euRegion")}</span>}
          </div>
          {advice.stack.map((g) => (
            <div key={g.id} className="stack-group">
              <span className="muted">{t(`group.${g.id}`)}</span>
              <div className="row">
                {g.tools.map((tool) =>
                  tool.factId ? (
                    <button
                      key={tool.name}
                      type="button"
                      className={`tool ${tool.source}`}
                      title={t("srcCvTitle")}
                      onClick={() => onCite(tool.factId as string)}
                    >
                      <span aria-hidden="true">{SOURCE_ICON[tool.source]}</span> {tool.name}
                    </button>
                  ) : (
                    <span
                      key={tool.name}
                      className={`tool ${tool.source}`}
                      title={t(`src.${tool.source}`)}
                    >
                      <span aria-hidden="true">{SOURCE_ICON[tool.source]}</span> {tool.name}
                    </span>
                  ),
                )}
              </div>
            </div>
          ))}
        </section>
      )}

      {/* ---- data & validation ---- */}
      {show("process") && (
        <section className="plan-section">
          <h3>{t("data")}</h3>
          {advice.data.length === 0 ? (
            <p className="muted">{t("dataNone")}</p>
          ) : (
            <ul>
              {advice.data.map((d) => (
                <li key={d.id}>{t(`dataItem.${d.id}`, d.params ?? {})}</li>
              ))}
            </ul>
          )}
          {advice.validation.length > 0 && (
            <>
              <h3>{t("validation")}</h3>
              <ul>
                {advice.validation.map((v) => (
                  <li key={v}>{t(`val.${v}`)}</li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}

      {show("process") && <ProcessCard stages={process} />}

      {/* ---- milestones ---- */}
      {show("process") && (
        <section className="plan-section">
          <h3>{t("milestones")}</h3>
          <ol className="milestones">
            {advice.milestones.map((m) => (
              <li key={m.nodeId}>
                <span className="muted">
                  {m.startDay === m.endDay
                    ? t("milestoneDay", { day: m.startDay })
                    : t("milestoneDays", { from: m.startDay, to: m.endDay })}
                </span>{" "}
                {m.name}
              </li>
            ))}
          </ol>
        </section>
      )}

      {/* ---- gaps & missing ---- */}
      {show("review") && (
        <section className="plan-section">
          <h3>{t("gaps")}</h3>
          {advice.gaps.length === 0 ? (
            <p className="ok">✓ {isClientView ? t("gapNoneClient", { name }) : t("gapNoneSelf")}</p>
          ) : (
            <ul>
              {advice.gaps.map((g) => (
                <li key={g.skill}>
                  {t("gapLine", {
                    skill: g.skill,
                    action: t(`gapAction.${g.status}`),
                    node: g.node,
                  })}
                </li>
              ))}
            </ul>
          )}
          {advice.missing.length > 0 && (
            <>
              <h3>{t("missing")}</h3>
              <p className="muted">{t("missingBody")}</p>
              <div className="row">
                {advice.missing.map((f) => (
                  <button key={f} type="button" className="chip" onClick={() => onAskField(f)}>
                    ? {t(`field.${f}`)}
                  </button>
                ))}
              </div>
            </>
          )}
        </section>
      )}

      {/* ---- client review ---- */}
      {show("review") && (
        <section className="review plan-section">
          <h3>{tr("title")}</h3>
          {s.approved ? (
            <div className="notice success" role="status">
              <strong>✓ {tr("approvedTitle")}</strong>
              <p>{tr("approvedBody", { n: s.planVersion })}</p>
              <button type="button" className="btn-primary" onClick={onGoToPitch}>
                {tr("toPitch")}
              </button>
              <JiraSyncCard state={jira} onCreate={onSyncJira} />
            </div>
          ) : (
            <>
              <p>{tr("prompt")}</p>
              {s.plan.nextQuestion && (
                <>
                  <p className="warn">{tr("needsAnswer")}</p>
                  <QuestionCard s={s} q={s.plan.nextQuestion} />
                </>
              )}
              <div className="row">
                <button
                  type="button"
                  className="btn-primary"
                  disabled={busy || Boolean(s.plan.nextQuestion)}
                  onClick={onApprove}
                >
                  ✓ {tr("satisfied")}
                </button>
              </div>

              <label className="field">
                <span className="muted">{tr("feedbackLabel")}</span>
                <div className="row" role="group" aria-label={tr("quickFeedback")}>
                  {FEEDBACK_CHIPS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      className="chip"
                      disabled={busy}
                      onClick={() => addChip(c)}
                    >
                      {tr(`chipLabel.${c}`)}
                    </button>
                  ))}
                </div>
                <textarea
                  className="studio-input"
                  rows={3}
                  placeholder={tr("feedbackPlaceholder")}
                  value={feedback}
                  onChange={(ev) => setFeedback(ev.target.value)}
                />
              </label>
              <div className="row">
                <button
                  type="button"
                  className="btn-ghost"
                  disabled={busy || !feedback.trim()}
                  onClick={sendFeedback}
                >
                  {s.loading === "plan" && <Spinner />}
                  {s.loading === "plan" ? tr("sending") : `✎ ${tr("requestChanges")}`}
                </button>
              </div>
            </>
          )}

          {s.reviewLog.length > 0 && (
            <div>
              <h3>{tr("history")}</h3>
              <ul className="muted">
                {s.reviewLog.map((entry, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: append-only log
                  <li key={i}>
                    {entry.kind === "approved"
                      ? tr("entry.approved", { n: entry.version })
                      : tr("entry.feedback", { n: entry.version, text: entry.text ?? "" })}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
