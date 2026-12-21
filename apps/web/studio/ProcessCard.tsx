"use client";

import { useTranslations } from "next-intl";
import { type StageView, THROUGHOUT } from "./process";

/** The seven stages of the project, as in the reference diagram: client · shared touchpoint · data scientist. */
export function ProcessCard({ stages }: { stages: StageView[] }) {
  const t = useTranslations("process");
  const days = (s: StageView) => (s.startDay === null || s.endDay === null ? "" : s.startDay === s.endDay ? t("day", { day: s.startDay }) : t("days", { from: s.startDay, to: s.endDay }));
  return (
    <section className="plan-section">
      <h3>{t("title")}</h3>
      <p className="muted">{t("hint")}</p>
      <ol className="stages">
        {stages.map((s) => (
          <li key={s.id} className={`stage ${s.gate ? "gate" : ""}`}>
            <div className="row between">
              <strong>{t("stageN", { n: s.index + 1, title: t(`stage.${s.id}.title`) })}</strong>
              <span className="row">
                {s.gate && <span className="fit tight">{t("gate")}</span>}
                <span className="muted">{days(s)}</span>
              </span>
            </div>
            <div className="stage-cols">
              <div className="col client">
                <span className="muted">{t("client")}</span>
                <p>{t(`stage.${s.id}.client`)}</p>
              </div>
              <div className="col shared">
                <span className="muted">{t("shared")}</span>
                <p>
                  <strong>{t(`stage.${s.id}.touchpoint`)}</strong>
                </p>
                <p className="muted small-text">
                  {t("output")}: {t(`stage.${s.id}.output`)}
                </p>
              </div>
              <div className="col scientist">
                <span className="muted">{t("scientist")}</span>
                <p>{t(`stage.${s.id}.scientist`)}</p>
              </div>
            </div>
            {s.steps.length > 0 && (
              <div className="row">
                <span className="muted">{t("steps")}</span>
                {s.steps.map((x) => (
                  <span key={x.id} className="badge">
                    {x.name}
                  </span>
                ))}
              </div>
            )}
            {s.loopBackTo && <p className="warn small-text">↩ {t("loopBack", { stage: t(`stage.${s.loopBackTo}.title`) })}</p>}
          </li>
        ))}
      </ol>
      <h4>{t("throughoutTitle")}</h4>
      <ul className="compact">
        {THROUGHOUT.map((id) => (
          <li key={id}>
            <strong>{t(`throughout.${id}.title`)}</strong> — <span className="muted">{t(`throughout.${id}.text`)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
