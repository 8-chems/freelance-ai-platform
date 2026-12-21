"use client";

import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useEffect, useState } from "react";
import type { ExportFormat, ExportProposalOutput, ExportProposalPayload } from "../lib/jobs";
import { CitedText, stripCitations } from "./CitedText";
import { CAP_COLOR } from "./graphs";
import type { EstimateResult, Fact, PitchResult } from "./mcp";
import { EmptyState, SkeletonLines, Spinner } from "./ui";
import { useExportJob } from "./useExportJob";
import type { Studio } from "./useStudio";

function formatMoney(cents: number, currency: string, locale: string) {
  return new Intl.NumberFormat(locale === "fr" ? "fr-FR" : "en-IE", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(cents / 100);
}

/** Filled part = P50, lighter extension = the extra headroom up to P80. */
function RangeBar({ p50, p80, label }: { p50: number; p80: number; label: string }) {
  const t = useTranslations("estimate");
  const pct = p80 > 0 ? Math.min(100, Math.max(4, (p50 / p80) * 100)) : 100;
  return (
    <div
      className="rangebar"
      role="img"
      aria-label={t("rangeAria", { label, p50, p80 })}
      title={`P50 ${p50} → P80 ${p80}`}
    >
      <span className="rangebar-p50" style={{ width: `${pct}%` }} />
    </div>
  );
}

function Stat({
  label,
  value,
  bar,
  tone,
}: { label: string; value: ReactNode; bar?: ReactNode; tone?: "ok" }) {
  return (
    <div>
      {label}
      <b className={tone}>{value}</b>
      {bar}
    </div>
  );
}

const CAP_LABELS = new Set(["independent", "upskill", "collaborate", "unsupported"]);

export function EstimatePanel({ s, onGoToBrief }: { s: Studio; onGoToBrief: () => void }) {
  const t = useTranslations("estimate");
  const tc = useTranslations("capability");
  const locale = useLocale();
  const { estimate: e, plan } = s;
  const money = (cents: number, currency: string) => formatMoney(cents, currency, locale);

  if (s.loading === "plan" && !e) return <SkeletonLines rows={6} />;

  if (!e || !plan) {
    return (
      <EmptyState
        title={t("emptyTitle")}
        action={
          <button type="button" className="btn-primary" onClick={onGoToBrief}>
            {t("goToBrief")}
          </button>
        }
      >
        {t("emptyBody")}
      </EmptyState>
    );
  }

  const maxHours = Math.max(1, ...plan.planNodes.map((n) => n.hours.max));
  const [firstAssumption, ...otherAssumptions] = e.assumptions;

  return (
    <div className="stack" aria-busy={s.loading === "plan"}>
      <div className="row between">
        <div>
          <h2>{t("title")}</h2>
          <p className="muted">{t("legend")}</p>
        </div>
        {s.loading === "plan" && (
          <span className="muted row" role="status">
            <Spinner /> {t("updating")}
          </span>
        )}
      </div>

      <div className="stats">
        <Stat
          label={t("effort")}
          value={`${t("unitHours", { value: e.effortHours.p50.toFixed(0) })} / ${t("unitHours", { value: e.effortHours.p80.toFixed(0) })}`}
          bar={
            <RangeBar label={t("effortHours")} p50={e.effortHours.p50} p80={e.effortHours.p80} />
          }
        />
        <Stat
          label={t("timeline")}
          value={`${t("unitDays", { value: e.calendarDays.p50 })} / ${t("unitDays", { value: e.calendarDays.p80 })}`}
          bar={
            <RangeBar label={t("calendarDays")} p50={e.calendarDays.p50} p80={e.calendarDays.p80} />
          }
        />
        <Stat
          label={t("price")}
          tone="ok"
          value={`${money(e.price.p50Cents, e.price.currency)} – ${money(e.price.p80Cents, e.price.currency)}`}
          bar={<RangeBar label={t("price")} p50={e.price.p50Cents} p80={e.price.p80Cents} />}
        />
      </div>

      <ol className="plan">
        {plan.planNodes.map((n) => {
          const left = (n.hours.min / maxHours) * 100;
          const width = Math.max(2, ((n.hours.max - n.hours.min) / maxHours) * 100);
          const likely = (n.hours.likely / maxHours) * 100;
          const caps = plan.capabilityReport?.[n.id] ?? [];
          return (
            <li key={n.id}>
              <div className="row between">
                <strong>{n.name}</strong>
                <span className="muted">
                  {n.hours.min}–{n.hours.max}h
                </span>
              </div>
              <div
                className="hours-track"
                role="img"
                aria-label={t("hoursAria", {
                  name: n.name,
                  min: n.hours.min,
                  max: n.hours.max,
                  likely: n.hours.likely,
                })}
              >
                <span className="hours-range" style={{ left: `${left}%`, width: `${width}%` }} />
                <span className="hours-likely" style={{ left: `${likely}%` }} />
              </div>
              <div className="row">
                {caps.length === 0 ? (
                  <span className="muted">{n.requiredSkills.join(", ") || t("general")}</span>
                ) : (
                  caps.map((c) => (
                    <span
                      key={`${c.skill}-${c.status}`}
                      className="badge"
                      style={{ borderColor: CAP_COLOR[c.status] ?? "var(--border-strong)" }}
                    >
                      <span
                        className="dot"
                        style={{ background: CAP_COLOR[c.status] ?? "var(--muted)" }}
                        aria-hidden="true"
                      />
                      {c.skill} · {CAP_LABELS.has(c.status) ? tc(c.status) : c.status}
                    </span>
                  ))
                )}
              </div>
            </li>
          );
        })}
      </ol>

      {firstAssumption && <p className="muted">{firstAssumption}</p>}
      {otherAssumptions.length > 0 && (
        <details>
          <summary className="muted">
            {t("allAssumptions", { count: e.assumptions.length })}
          </summary>
          <ul className="muted">
            {e.assumptions.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function pitchToMarkdown(
  pitch: PitchResult,
  t: ReturnType<typeof useTranslations>,
  money: (cents: number, currency: string) => string,
): string {
  const e: EstimateResult = pitch.estimate;
  const lines = [`# ${t("title")}`, ""];
  if (pitch.experienceSummary)
    lines.push(`## ${t("mdExperience")}`, "", stripCitations(pitch.experienceSummary.answer), "");
  if (pitch.planOfWork.length) {
    lines.push(`## ${t("mdPlan")}`, "");
    for (const n of pitch.planOfWork) lines.push(`- ${n.name} (${n.hours.min}–${n.hours.max}h)`);
    lines.push("");
  }
  lines.push(
    `## ${t("mdEstimate")}`,
    "",
    `- ${t("mdEffort", { p50: e.effortHours.p50.toFixed(0), p80: e.effortHours.p80.toFixed(0) })}`,
    `- ${t("mdTimeline", { p50: e.calendarDays.p50, p80: e.calendarDays.p80 })}`,
    `- ${t("mdPrice", { min: money(e.price.p50Cents, e.price.currency), max: money(e.price.p80Cents, e.price.currency) })}`,
    "",
    `_${pitch.disclaimer}_`,
    "",
  );
  return lines.join("\n");
}

function ApprovalHint({
  t,
  onGoToPlan,
}: { t: ReturnType<typeof useTranslations>; onGoToPlan: () => void }) {
  return (
    <div className="notice warn-box" role="status">
      {t("notApproved")}{" "}
      <button type="button" className="btn-ghost small" onClick={onGoToPlan}>
        {t("reviewPlan")}
      </button>
    </div>
  );
}

export function PitchPanel({
  s,
  isClientView = false,
  onCite,
  onGoToPlan,
}: {
  s: Studio;
  isClientView?: boolean;
  onCite: (factId: string) => void;
  onGoToPlan: () => void;
}) {
  const t = useTranslations("pitch");
  const locale = useLocale();
  const name = s.freelancerName;
  const money = (cents: number, currency: string) => formatMoney(cents, currency, locale);
  const [copied, setCopied] = useState(false);
  const { pitch } = s;
  const facts: Fact[] = s.facts;
  const exportJob = useExportJob();
  const [format, setFormat] = useState<ExportFormat>("md");

  // A new / regenerated pitch invalidates any prepared file.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset only when the pitch changes
  useEffect(() => {
    exportJob.reset();
  }, [pitch]);

  const prepareExport = () => {
    if (!pitch) return;
    const payload: ExportProposalPayload = {
      locale: locale === "fr" ? "fr" : "en",
      format,
      ...(pitch.experienceSummary
        ? { experienceSummary: stripCitations(pitch.experienceSummary.answer) }
        : {}),
      planOfWork: pitch.planOfWork.map((n) => ({
        name: n.name,
        hoursMin: n.hours.min,
        hoursMax: n.hours.max,
      })),
      estimate: {
        effortHours: pitch.estimate.effortHours,
        calendarDays: pitch.estimate.calendarDays,
        price: pitch.estimate.price,
      },
      disclaimer: pitch.disclaimer,
    };
    void exportJob.start(payload);
  };

  const downloadFile = (file: ExportProposalOutput) => {
    const url = URL.createObjectURL(new Blob([file.content], { type: file.mimeType }));
    const a = document.createElement("a");
    a.href = url;
    a.download = file.fileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exp = exportJob.state;
  const busy = s.loading !== null;

  const copy = async () => {
    if (!pitch) return;
    try {
      await navigator.clipboard.writeText(pitchToMarkdown(pitch, t, money));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard unavailable — user can still use Download */
    }
  };

  const download = () => {
    if (!pitch) return;
    const url = URL.createObjectURL(
      new Blob([pitchToMarkdown(pitch, t, money)], { type: "text/markdown" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = t("fileName");
    a.click();
    URL.revokeObjectURL(url);
  };

  if (s.loading === "pitch") return <SkeletonLines rows={5} />;

  if (!pitch) {
    return (
      <div className="stack">
        {s.plan && !s.approved && <ApprovalHint t={t} onGoToPlan={onGoToPlan} />}
        <EmptyState
          title={t("emptyTitle")}
          action={
            <button
              type="button"
              className="btn-primary"
              disabled={busy}
              onClick={s.handleGeneratePitch}
            >
              {t("generate")}
            </button>
          }
        >
          {t("emptyBody")}
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="stack">
      {s.plan && !s.approved && <ApprovalHint t={t} onGoToPlan={onGoToPlan} />}
      <div className="row between">
        <h2>{t("title")}</h2>
        <div className="row">
          <button type="button" className="btn-ghost" onClick={copy}>
            {copied ? t("copied") : t("copy")}
          </button>
          <button type="button" className="btn-ghost" onClick={download}>
            {t("download")}
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={busy}
            onClick={s.handleGeneratePitch}
          >
            {t("regenerate")}
          </button>
        </div>
      </div>

      <div className="export-row row" aria-live="polite">
        <label className="row">
          <span className="muted">{t("exportFormat")}</span>
          <select
            className="studio-input lang-select"
            value={format}
            disabled={exp.status === "working"}
            onChange={(e) => {
              setFormat(e.target.value as ExportFormat);
              exportJob.reset();
            }}
          >
            <option value="md">{t("formatMd")}</option>
            <option value="html">{t("formatHtml")}</option>
          </select>
        </label>
        <button
          type="button"
          className="btn-ghost"
          disabled={exp.status === "working"}
          onClick={prepareExport}
        >
          {exp.status === "working" && <Spinner />}
          {exp.status === "working"
            ? exp.phase === "queued"
              ? t("exportQueued")
              : t("exportActive")
            : t("exportPrepare")}
        </button>
        {exp.status === "ready" && (
          <button type="button" className="btn-primary" onClick={() => downloadFile(exp.output)}>
            ⬇ {t("exportDownload", { fileName: exp.output.fileName })}
          </button>
        )}
        {exp.status === "error" && (
          <span className="warn" role="alert">
            {t(
              exp.reason === "unavailable"
                ? "exportUnavailable"
                : exp.reason === "timeout"
                  ? "exportTimeout"
                  : exp.reason === "expired"
                    ? "exportExpired"
                    : "exportFailed",
            )}
          </span>
        )}
      </div>

      {pitch.experienceSummary && (
        <div className="stack">
          <h3>{isClientView ? t("experienceClient", { name }) : t("experienceSelf")}</h3>
          <p>
            <CitedText text={pitch.experienceSummary.answer} facts={facts} onCite={onCite} />
          </p>
          <small className={pitch.experienceSummary.citationsValid ? "ok" : "warn"}>
            {pitch.experienceSummary.citationsValid ? t("grounded") : t("uncited")}
          </small>
        </div>
      )}

      {pitch.planOfWork.length > 0 && (
        <div className="stack">
          <h3>{t("plan")}</h3>
          <ol className="plan">
            {pitch.planOfWork.map((n) => (
              <li key={n.id}>
                <div className="row between">
                  <strong>{n.name}</strong>
                  <span className="muted">
                    {n.hours.min}–{n.hours.max}h
                  </span>
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}

      <p className="muted">{pitch.disclaimer}</p>
    </div>
  );
}
