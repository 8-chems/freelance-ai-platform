"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { type Advice, type FieldId, QUESTION_REPLIES } from "./advisor";
import type { Studio } from "./useStudio";

/**
 * Asks the client about requirements that are still missing (budget, deadline, data, cloud…),
 * one at a time, using canned replies or free text. Answers go back to the engine as discovery
 * history and also feed the plan advisor directly.
 */
export function MissingDetails({
  s,
  advice,
  priorityField,
}: {
  s: Studio;
  advice: Advice;
  priorityField?: FieldId | undefined;
}) {
  const t = useTranslations("advisor");
  const td = useTranslations("discovery");
  const [custom, setCustom] = useState("");
  const busy = s.loading !== null;

  const order =
    priorityField && advice.missing.includes(priorityField)
      ? [priorityField, ...advice.missing.filter((f) => f !== priorityField)]
      : advice.missing;
  const field = order[0];
  if (!field) return null;

  const question = t(`q.${field}.q`);
  const replies = Array.from({ length: QUESTION_REPLIES[field] }, (_, i) => t(`q.${field}.r${i + 1}`));
  const answer = (text: string) => {
    setCustom("");
    void s.handleAnswerField(field, question, text);
  };

  return (
    <div className="question stack">
      <small className="eyebrow">{td("missingTitle")}</small>
      <strong>{question}</strong>
      {replies.length > 0 && (
        <div className="row">
          {replies.map((r) => (
            <button key={r} type="button" className="chip" disabled={busy} onClick={() => answer(r)}>
              {r}
            </button>
          ))}
        </div>
      )}
      <form
        className="inline"
        onSubmit={(e) => {
          e.preventDefault();
          if (custom.trim() && !busy) answer(custom.trim());
        }}
      >
        <input
          aria-label={td("customAnswer")}
          className="studio-input"
          placeholder={td("customPlaceholder")}
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
        />
        <button type="submit" className="btn-primary" disabled={busy || !custom.trim()}>
          {td("send")}
        </button>
      </form>
      {order.length > 1 && <small className="muted">{td("moreMissing", { count: order.length - 1 })}</small>}
    </div>
  );
}
