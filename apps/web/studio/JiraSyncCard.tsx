"use client";

import { useTranslations } from "next-intl";
import type { JiraSyncOutput } from "../lib/jobs";
import { Spinner } from "./ui";
import type { JobState } from "./useQueueJob";

const QUIET_CODES = new Set(["jira_disabled", "jira_not_configured"]);

/** Shows what happened when the approved plan was sent to Jira (created counts, links, warnings, errors). */
export function JiraSyncCard({ state, onCreate }: { state: JobState<JiraSyncOutput>; onCreate: () => void }) {
  const t = useTranslations("jiraSync");

  return (
    <div className="jira-card" aria-live="polite">
      <strong>{t("title")}</strong>

      {state.status === "idle" && (
        <>
          <p className="muted">{t("hint")}</p>
          <button type="button" className="btn-ghost" onClick={onCreate}>
            {t("create")}
          </button>
        </>
      )}

      {state.status === "working" && (
        <p className="row" role="status">
          <Spinner /> {t(state.phase)}
        </p>
      )}

      {state.status === "error" && (
        <>
          <p className="warn">{t(`error.${state.reason}`)}</p>
          <button type="button" className="btn-ghost" onClick={onCreate}>
            ↻ {t("retry")}
          </button>
        </>
      )}

      {state.status === "ready" && !state.output.ok && (
        <>
          <p className={QUIET_CODES.has(state.output.code) ? "muted" : "warn"}>
            {t(`error.${state.output.code}`)}
            {state.output.message ? ` ${state.output.message}` : ""}
          </p>
          {!QUIET_CODES.has(state.output.code) && (
            <button type="button" className="btn-ghost" onClick={onCreate}>
              ↻ {t("retry")}
            </button>
          )}
        </>
      )}

      {state.status === "ready" && state.output.ok && (
        <>
          <p className="ok">✓ {t("done", state.output.counts)}</p>
          {state.output.counts.reused > 0 && <p className="muted">{t("reused", { count: state.output.counts.reused })}</p>}
          {state.output.counts.superseded > 0 && <p className="muted">{t("superseded", { count: state.output.counts.superseded })}</p>}
          <ul className="jira-epics">
            {state.output.issues
              .filter((i) => i.type === "epic")
              .map((i) => (
                <li key={i.ref}>
                  {i.url ? (
                    <a href={i.url} target="_blank" rel="noopener noreferrer">
                      {t("open", { key: i.key })}
                    </a>
                  ) : null}{" "}
                  {i.summary}
                </li>
              ))}
          </ul>
          {state.output.warnings.length > 0 && (
            <details>
              <summary className="warn">
                {t("notes")} ({state.output.warnings.length})
              </summary>
              <ul className="muted">
                {state.output.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </div>
  );
}
