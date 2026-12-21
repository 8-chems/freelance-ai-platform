"use client";

import { useTranslations } from "next-intl";
import { MissingDetails } from "./MissingDetails";
import { QuestionCard } from "./QuestionCard";
import type { Advice, FieldId } from "./advisor";
import { REALISTIC_SCENARIOS } from "./presets";
import { Spinner } from "./ui";
import type { Studio } from "./useStudio";

export function DiscoveryPanel({
  s,
  advice,
  priorityField,
  showPresets = true,
}: {
  s: Studio;
  advice: Advice | null;
  priorityField?: FieldId | undefined;
  showPresets?: boolean;
}) {
  const t = useTranslations("discovery");
  const tp = useTranslations("presets");
  const q = s.plan?.nextQuestion ?? null;
  const busy = s.loading !== null;
  const preset = REALISTIC_SCENARIOS.find((p) => p.id === s.selectedPreset);

  return (
    <div className="stack">
      <div className="row between">
        <div>
          <h2>{t("title")}</h2>
          <p className="muted">{t("subtitle")}</p>
        </div>
        <button type="button" className="btn-primary" disabled={busy} onClick={s.handleReanalyze}>
          {s.loading === "plan" && <Spinner />}
          {s.loading === "plan" ? t("analyzing") : t("analyze")}
        </button>
      </div>

      {showPresets && (
        <div className="stack">
          <div className="row between">
            <span className="muted">{t("example")}</span>
            <div className="row">
              <button
                type="button"
                className="chip"
                aria-pressed={s.selectedPreset === "template"}
                disabled={busy}
                onClick={s.handleUseTemplate}
              >
                {t("useTemplate")}
              </button>
              <button
                type="button"
                className="chip"
                aria-pressed={s.selectedPreset === "custom"}
                disabled={busy}
                onClick={s.handleNewProject}
              >
                {t("blank")}
              </button>
            </div>
          </div>
          <label className="field">
            <select
              aria-label={t("example")}
              className="studio-input"
              disabled={busy}
              value={s.selectedPreset}
              onChange={(e) => {
                const v = e.target.value;
                if (v === "custom") s.handleNewProject();
                else if (v === "template") s.handleUseTemplate();
                else s.handleSelectPreset(v);
              }}
            >
              <option value="template">{t("templateOption")}</option>
              <option value="custom">{t("blank")}</option>
              {REALISTIC_SCENARIOS.map((p) => (
                <option key={p.id} value={p.id}>
                  {tp(`${p.id}.sector`)} · {tp(`${p.id}.label`)}
                </option>
              ))}
            </select>
            {preset && (
              <span className="muted">{t("focus", { hint: tp(`${preset.id}.hint`) })}</span>
            )}
            {s.selectedPreset === "template" && <span className="muted">{t("templateHint")}</span>}
          </label>
        </div>
      )}

      <textarea
        aria-label={t("briefLabel")}
        rows={6}
        className="studio-input"
        placeholder={t("placeholder")}
        value={s.cahier}
        onChange={(e) => s.setCahier(e.target.value)}
      />

      {s.discoveryLog.length > 0 && (
        <div className="log" aria-label={t("history")}>
          {s.discoveryLog.map((item) => (
            <div key={`${item.question}-${item.answer}`}>
              <p className="muted">{t("aiPrefix", { question: item.question })}</p>
              <p>→ {item.answer}</p>
            </div>
          ))}
        </div>
      )}

      {q ? (
        <QuestionCard s={s} q={q} />
      ) : advice && advice.missing.length > 0 ? (
        <MissingDetails s={s} advice={advice} priorityField={priorityField} />
      ) : s.plan ? (
        <div className="notice success" role="status">
          {t("complete")}
        </div>
      ) : (
        <div className="notice">{t.rich("hint", { b: (c) => <strong>{c}</strong> })}</div>
      )}
    </div>
  );
}
