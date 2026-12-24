"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { useTheme } from "./ui";

const SECTIONS = ["overview", "steps", "controls", "gdpr", "tips", "faq"] as const;
const STEP_NUMS = ["1", "2", "3", "4", "5"] as const;
const CONTROL_KEYS = ["reset", "graphs", "examples", "langTheme"] as const;
const GDPR_KEYS = ["signIn", "data", "notifications", "never", "rights"] as const;
const TIP_KEYS = ["goal", "data", "timeline", "constraints"] as const;
const FAQ_KEYS = ["binding", "technical", "multiple", "delete"] as const;

export function ClientGuide() {
  const t = useTranslations("guide");
  const { theme, toggle } = useTheme();

  return (
    <main className="shell guide-shell" id="main">
      <div className="notice beta-alert" role="status">
        ⚠ {t("betaNote")}
      </div>

      <header className="app-header">
        <div>
          <h1>{t("title")}</h1>
          <p className="muted" style={{ maxWidth: "68ch" }}>
            {t("subtitle")}
          </p>
        </div>
        <div className="row header-actions">
          <Link href="/client" className="btn-primary" style={{ textDecoration: "none" }}>
            ← {t("backToTool")}
          </Link>
          <LanguageSwitcher />
          <button type="button" className="btn-ghost" onClick={toggle}>
            {theme === "dark" ? t("light") : t("dark")}
          </button>
        </div>
      </header>

      <nav className="studio-card row" aria-label={t("tocLabel")} style={{ flexWrap: "wrap" }}>
        {SECTIONS.map((id) => (
          <a key={id} href={`#${id}`} className="chip" style={{ textDecoration: "none" }}>
            {t(`toc.${id}`)}
          </a>
        ))}
      </nav>

      <div className="stack" style={{ gap: "1rem" }}>
        {/* Overview */}
        <section id="overview" className="studio-card stack">
          <h2>{t("overview.title")}</h2>
          <p>{t("overview.p1")}</p>
          <p className="muted">{t("overview.p2")}</p>
        </section>

        {/* Steps */}
        <section id="steps" className="studio-card stack">
          <div>
            <h2>{t("steps.title")}</h2>
            <p className="muted">{t("steps.subtitle")}</p>
          </div>
          <div className="stack" style={{ gap: "0.75rem" }}>
            {STEP_NUMS.map((n) => (
              <article key={n} className="notice stack" style={{ gap: "0.35rem" }}>
                <strong>
                  {n}. {t(`steps.s${n}.title`)}
                </strong>
                <p style={{ margin: 0 }}>{t(`steps.s${n}.body`)}</p>
              </article>
            ))}
          </div>
        </section>

        {/* Controls */}
        <section id="controls" className="studio-card stack">
          <div>
            <h2>{t("controls.title")}</h2>
            <p className="muted">{t("controls.subtitle")}</p>
          </div>
          <ul className="stack" style={{ margin: 0, paddingLeft: "1.2rem", gap: "0.55rem" }}>
            {CONTROL_KEYS.map((k) => (
              <li key={k}>
                <strong>{t(`controls.${k}.label`)}:</strong> {t(`controls.${k}.body`)}
              </li>
            ))}
          </ul>
        </section>

        {/* GDPR & Privacy */}
        <section id="gdpr" className="studio-card stack">
          <div>
            <h2>{t("gdpr.title")}</h2>
            <p className="muted">{t("gdpr.subtitle")}</p>
          </div>
          <ul className="stack" style={{ margin: 0, paddingLeft: "1.2rem", gap: "0.55rem" }}>
            {GDPR_KEYS.map((k) => (
              <li key={k}>
                <strong>{t(`gdpr.${k}.label`)}:</strong> {t(`gdpr.${k}.body`)}
              </li>
            ))}
          </ul>
        </section>

        {/* Tips */}
        <section id="tips" className="studio-card stack">
          <h2>{t("tips.title")}</h2>
          <ul className="stack" style={{ margin: 0, paddingLeft: "1.2rem", gap: "0.45rem" }}>
            {TIP_KEYS.map((k) => (
              <li key={k}>{t(`tips.${k}`)}</li>
            ))}
          </ul>
        </section>

        {/* FAQ */}
        <section id="faq" className="studio-card stack">
          <h2>{t("faq.title")}</h2>
          <div className="stack" style={{ gap: "0.75rem" }}>
            {FAQ_KEYS.map((k) => (
              <article key={k} className="stack" style={{ gap: "0.2rem" }}>
                <strong>{t(`faq.${k}.q`)}</strong>
                <p className="muted" style={{ margin: 0 }}>
                  {t(`faq.${k}.a`)}
                </p>
              </article>
            ))}
          </div>
        </section>
      </div>

      <footer className="row between" style={{ paddingTop: "0.5rem" }}>
        <span className="muted small-text">{t("footer")}</span>
        <Link href="/client" className="btn-ghost" style={{ textDecoration: "none" }}>
          ← {t("backToTool")}
        </Link>
      </footer>
    </main>
  );
}
