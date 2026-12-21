"use client";

import { useTranslations } from "next-intl";
import type { AiNextQuestion } from "./types";
import type { Studio } from "./useStudio";

/** The engine's next clarification question, with suggested replies and a free-text answer. */
export function QuestionCard({ s, q }: { s: Studio; q: AiNextQuestion }) {
  const t = useTranslations("discovery");
  const busy = s.loading !== null;
  return (
    <div className="question stack">
      <small className="eyebrow">{t("eyebrow", { category: q.category.replace(/_/g, " ") })}</small>
      <strong>{q.question}</strong>
      <div className="row">
        {q.suggestedReplies.map((reply) => (
          <button
            key={reply}
            type="button"
            className="chip"
            disabled={busy}
            onClick={() => s.handleAnswerDiscovery(q.question, reply)}
          >
            {reply}
          </button>
        ))}
      </div>
      <form
        className="inline"
        onSubmit={(e) => {
          e.preventDefault();
          const a = s.discoveryReply.trim();
          if (a && !busy) s.handleAnswerDiscovery(q.question, a);
        }}
      >
        <input
          aria-label={t("customAnswer")}
          className="studio-input"
          placeholder={t("customPlaceholder")}
          value={s.discoveryReply}
          onChange={(e) => s.setDiscoveryReply(e.target.value)}
        />
        <button type="submit" className="btn-primary" disabled={busy || !s.discoveryReply.trim()}>
          {t("send")}
        </button>
      </form>
    </div>
  );
}
