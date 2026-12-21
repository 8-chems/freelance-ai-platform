"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { CitedText } from "./CitedText";
import { VocabularyReview } from "./VocabularyReview";
import { exportPortfolioJson } from "./cvProfile";
import { TASKS } from "./kg/ontology";
import { EmptyState, Spinner } from "./ui";
import type { Studio } from "./useStudio";

type CvMode = "text" | "json" | "url" | "skills";

export function ProfilePanel({
  s,
  isPublic,
  onCite,
}: {
  s: Studio;
  isPublic?: boolean;
  onCite: (factId: string) => void;
}) {
  const t = useTranslations("profile");
  const busy = s.loading !== null;
  const blocked = busy || s.facts.length === 0;
  const logRef = useRef<HTMLDivElement>(null);
  const name = s.freelancerName;
  const samples = isPublic
    ? [t("sample1Client", { name }), t("sample2Client", { name }), t("sample3Client", { name })]
    : [t("sample1Self"), t("sample2Self"), t("sample3Self")];

  const [cvMode, setCvMode] = useState<CvMode>("text");
  const [jsonInput, setJsonInput] = useState("");
  const [jsonUrl, setJsonUrl] = useState("");
  const [skillName, setSkillName] = useState("");
  const [skillLevel, setSkillLevel] = useState<"novice" | "working" | "proficient" | "expert">(
    "proficient",
  );
  const [skillYears, setSkillYears] = useState("3");
  const [copiedJson, setCopiedJson] = useState(false);

  // Keep the newest message in view.
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll whenever the chat grows or loading toggles
  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [s.chat.length, s.loading]);

  return (
    <div className="stack">
      {!isPublic ? (
        <>
          <div className="row between">
            <div>
              <h2>{t("titleSelf")}</h2>
              <p className="muted">
                {s.facts.length
                  ? t("factsExtracted", { count: s.facts.length })
                  : t("extractPrompt")}
              </p>
            </div>
            <div className="row">
              <button
                type="button"
                className="btn-ghost"
                aria-expanded={s.showCvEditor}
                onClick={() => s.setShowCvEditor((v) => !v)}
              >
                {s.showCvEditor ? t("hideCv") : t("personalizeCv")}
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={busy}
                onClick={s.handleExtractFacts}
              >
                {s.loading === "ingest" && <Spinner />}
                {s.loading === "ingest" ? t("extracting") : t("extract")}
              </button>
            </div>
          </div>

          <div className="fields">
            <label className="field">
              <span className="muted">{t("displayName")}</span>
              <input
                className="studio-input"
                value={s.freelancerName}
                onChange={(e) => s.setFreelancerName(e.target.value)}
                placeholder="Alex Martin"
              />
            </label>
            <div className="field">
              <span className="muted">{t("availability")}</span>
              <div className="row" role="group" aria-label={t("availabilityGroup")}>
                {[15, 30, 40].map((h) => (
                  <button
                    key={h}
                    type="button"
                    className="chip"
                    aria-pressed={s.availabilityHours === h}
                    disabled={busy}
                    onClick={() => s.handleAvailabilityChange(h)}
                  >
                    {t("hoursPerWeek", { hours: h })}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <RatesEditor s={s} />

          {s.showCvEditor && (
            <div className="stack vocab-review">
              <div className="row" role="group" aria-label={t("importModes")}>
                {(["text", "json", "url", "skills"] as CvMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    className="chip"
                    aria-pressed={cvMode === mode}
                    onClick={() => setCvMode(mode)}
                  >
                    {t(`mode.${mode}`)}
                  </button>
                ))}
              </div>

              {cvMode === "text" && (
                <div className="stack">
                  <textarea
                    aria-label={t("cvText")}
                    rows={7}
                    className="studio-input"
                    value={s.cvText}
                    onChange={(e) => s.setCvText(e.target.value)}
                  />
                  <div className="row">
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={busy}
                      onClick={s.handleExtractFacts}
                    >
                      {s.loading === "ingest" && <Spinner />}
                      {t("extract")}
                    </button>
                  </div>
                </div>
              )}

              {cvMode === "json" && (
                <div className="stack">
                  <p className="muted">{t("jsonHint")}</p>
                  <textarea
                    aria-label={t("jsonLabel")}
                    rows={7}
                    className="studio-input"
                    placeholder='{"name":"Alex Martin","euBased":true,"dataProtectionCertificate":true,"skills":[{"name":"Prophet","level":"expert","yearsUsed":5}]}'
                    value={jsonInput}
                    onChange={(e) => setJsonInput(e.target.value)}
                  />
                  <div className="row">
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={busy || !jsonInput.trim()}
                      onClick={() => s.handleImportJson(jsonInput)}
                    >
                      {t("importJson")}
                    </button>
                    <label className="btn-ghost" style={{ cursor: "pointer" }}>
                      {t("uploadJson")}
                      <input
                        type="file"
                        accept=".json,application/json"
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          void file.text().then((txt) => {
                            setJsonInput(txt);
                            void s.handleImportJson(txt);
                          });
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      className="btn-ghost"
                      onClick={() => {
                        const exported = JSON.stringify(
                          exportPortfolioJson({
                            name: s.freelancerName,
                            facts: s.facts,
                            rates: s.rates,
                            availabilityHours: s.availabilityHours,
                            cvText: s.cvText,
                          }),
                          null,
                          2,
                        );
                        setJsonInput(exported);
                        void navigator.clipboard?.writeText(exported).then(() => {
                          setCopiedJson(true);
                          setTimeout(() => setCopiedJson(false), 2000);
                        });
                      }}
                    >
                      {copiedJson ? t("copiedJson") : t("exportJson")}
                    </button>
                  </div>
                </div>
              )}

              {cvMode === "url" && (
                <div className="stack">
                  <p className="muted">{t("urlHint")}</p>
                  <form
                    className="inline"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (jsonUrl.trim() && !busy) void s.handleImportJsonUrl(jsonUrl.trim());
                    }}
                  >
                    <input
                      type="url"
                      aria-label={t("urlLabel")}
                      className="studio-input"
                      placeholder="https://example.com/cv.json"
                      value={jsonUrl}
                      onChange={(e) => setJsonUrl(e.target.value)}
                    />
                    <button
                      type="submit"
                      className="btn-primary"
                      disabled={busy || !jsonUrl.trim()}
                    >
                      {s.loading === "ingest" && <Spinner />}
                      {t("loadUrl")}
                    </button>
                  </form>
                </div>
              )}

              {cvMode === "skills" && (
                <div className="stack">
                  <form
                    className="fields"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!skillName.trim()) return;
                      const yrs = Number.parseInt(skillYears, 10);
                      s.handleAddSkill({
                        name: skillName,
                        level: skillLevel,
                        ...(Number.isFinite(yrs) && yrs > 0 ? { yearsUsed: yrs } : {}),
                      });
                      setSkillName("");
                    }}
                  >
                    <label className="field">
                      <span className="muted">{t("skillName")}</span>
                      <input
                        className="studio-input"
                        placeholder="XGBoost, LangGraph, FastAPI…"
                        value={skillName}
                        onChange={(e) => setSkillName(e.target.value)}
                      />
                    </label>
                    <label className="field">
                      <span className="muted">{t("skillLevel")}</span>
                      <select
                        className="studio-input"
                        value={skillLevel}
                        onChange={(e) => setSkillLevel(e.target.value as typeof skillLevel)}
                      >
                        <option value="novice">novice</option>
                        <option value="working">working</option>
                        <option value="proficient">proficient</option>
                        <option value="expert">expert</option>
                      </select>
                    </label>
                    <label className="field">
                      <span className="muted">{t("skillYears")}</span>
                      <input
                        type="number"
                        min={0}
                        max={40}
                        className="studio-input"
                        value={skillYears}
                        onChange={(e) => setSkillYears(e.target.value)}
                      />
                    </label>
                    <div className="field" style={{ justifyContent: "flex-end" }}>
                      <button type="submit" className="btn-primary" disabled={!skillName.trim()}>
                        {t("addSkill")}
                      </button>
                    </div>
                  </form>
                  {s.facts.length > 0 && (
                    <div className="row">
                      {s.facts.map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          className="chip"
                          title={t("removeSkill")}
                          onClick={() => s.handleRemoveFact(f.id)}
                        >
                          {f.objectId}
                          {f.yearsUsed ? ` (${f.yearsUsed}y)` : ""} ×
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
          {s.facts.length > 0 && <VocabularyReview s={s} />}
          <hr className="divider" />
        </>
      ) : (
        <div className="notice">
          <strong>{name}</strong> ·{" "}
          {t("clientProfileSummary", { count: s.facts.length, hours: s.availabilityHours })}
        </div>
      )}

      <div>
        <h2>{isPublic ? t("askTitleClient", { name }) : t("askTitleSelf")}</h2>
        <p className="muted">{isPublic ? t("askHintClient", { name }) : t("askHintSelf")}</p>
      </div>

      {s.facts.length === 0 && !isPublic ? (
        <EmptyState title={t("emptyTitle")}>
          {t.rich("emptyBody", { b: (c) => <strong>{c}</strong> })}
        </EmptyState>
      ) : (
        <>
          <div className="row" role="group" aria-label={t("suggested")}>
            {samples.map((q) => (
              <button
                key={q}
                type="button"
                className="chip"
                disabled={blocked}
                onClick={() => s.handleAskQuestion(q)}
              >
                {q}
              </button>
            ))}
          </div>

          {(s.chat.length > 0 || s.loading === "qa") && (
            <div className="log" ref={logRef} aria-live="polite" aria-label={t("conversation")}>
              {s.chat.map((m, i) => (
                <div key={`${m.role}-${i}-${m.text.slice(0, 16)}`} className={`bubble ${m.role}`}>
                  {m.role === "assistant" ? (
                    <CitedText text={m.text} facts={s.facts} onCite={onCite} />
                  ) : (
                    m.text
                  )}
                  {m.role === "assistant" && (
                    <small className={m.citationsValid ? "ok" : "warn"}>
                      {m.citationsValid ? t("grounded") : t("uncited")}
                    </small>
                  )}
                </div>
              ))}
              {s.loading === "qa" && (
                <div className="bubble" role="status">
                  <span className="typing" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                  <span className="sr-only">{t("thinking")}</span>
                </div>
              )}
            </div>
          )}

          <form
            className="inline"
            onSubmit={(e) => {
              e.preventDefault();
              if (!blocked) s.handleAskQuestion();
            }}
          >
            <input
              aria-label={t("questionLabel")}
              className="studio-input"
              placeholder={isPublic ? t("placeholderClient", { name }) : t("placeholderSelf")}
              value={s.question}
              onChange={(e) => s.setQuestion(e.target.value)}
            />
            <button type="submit" className="btn-primary" disabled={blocked || !s.question.trim()}>
              {s.loading === "qa" ? <Spinner /> : null}
              {t("ask")}
            </button>
          </form>
        </>
      )}
    </div>
  );
}

function RatesEditor({ s }: { s: Studio }) {
  const t = useTranslations("rates");
  const num = (v: string) => {
    const n = Number.parseFloat(v.replace(",", "."));
    return Number.isFinite(n) && n >= 0 ? n : 0;
  };
  const set = (patch: Partial<Studio["rates"]>) => s.setRates((prev) => ({ ...prev, ...patch }));
  return (
    <details className="vocab-review">
      <summary>
        <strong>{t("title")}</strong>
      </summary>
      <div className="stack">
        <p className="muted">{t("hint")}</p>
        <div className="fields">
          <label className="field">
            <span className="muted">{t("hourly")}</span>
            <input
              type="number"
              min={1}
              className="studio-input"
              value={s.rates.hourlyRate}
              onChange={(e) => set({ hourlyRate: Math.max(1, num(e.target.value)) })}
            />
          </label>
          <label className="field">
            <span className="muted">{t("currency")}</span>
            <input
              className="studio-input"
              maxLength={3}
              value={s.rates.currency}
              onChange={(e) =>
                set({
                  currency:
                    e.target.value
                      .toUpperCase()
                      .replace(/[^A-Z]/g, "")
                      .slice(0, 3) || "EUR",
                })
              }
            />
          </label>
          <label className="field">
            <span className="muted">{t("load")}</span>
            <input
              type="number"
              min={0}
              className="studio-input"
              value={s.rates.currentLoad}
              onChange={(e) => set({ currentLoad: num(e.target.value) })}
            />
          </label>
          <label className="field">
            <span className="muted">{t("from")}</span>
            <input
              type="date"
              className="studio-input"
              value={s.rates.availableFrom}
              onChange={(e) => e.target.value && set({ availableFrom: e.target.value })}
            />
          </label>
        </div>
        <p className="muted">{t("hoursWeek", { hours: s.availabilityHours })}</p>
        <label className="row">
          <input
            type="checkbox"
            checked={s.rates.euBased}
            onChange={(e) => set({ euBased: e.target.checked })}
          />{" "}
          {t("eu")}
        </label>
        <label className="row">
          <input
            type="checkbox"
            checked={s.rates.dataProtectionCertificate}
            onChange={(e) => set({ dataProtectionCertificate: e.target.checked })}
          />{" "}
          {t("cert")}
        </label>
        <details>
          <summary className="muted">{t("taskRates")}</summary>
          <p className="muted">{t("taskHint")}</p>
          <div className="fields">
            {TASKS.map((task) => (
              <label key={task.name} className="field">
                <span className="muted">{task.name}</span>
                <input
                  type="number"
                  min={1}
                  className="studio-input"
                  placeholder={t("taskPlaceholder")}
                  value={s.rates.taskRates[task.name] ?? ""}
                  onChange={(e) => {
                    const v = num(e.target.value);
                    s.setRates((prev) => {
                      const next = { ...prev.taskRates };
                      if (v > 0) next[task.name] = v;
                      else delete next[task.name];
                      return { ...prev, taskRates: next };
                    });
                  }}
                />
              </label>
            ))}
          </div>
        </details>
      </div>
    </details>
  );
}
