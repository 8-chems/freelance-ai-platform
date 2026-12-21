import type { ExportProposalOutput, ExportProposalPayload } from "./contracts.js";

/** Labels mirror the Studio's `pitch.*` messages so the file matches what the user sees on screen. */
const LABELS = {
  en: {
    title: "Client pitch",
    experience: "Relevant experience",
    plan: "Plan of work",
    estimate: "Estimate",
    effort: (p50: string, p80: string) => `Effort: ${p50}h (P50) / ${p80}h (P80)`,
    timeline: (p50: number, p80: number) => `Timeline: ${p50}d (P50) / ${p80}d (P80)`,
    price: (min: string, max: string) => `Price: ${min} – ${max}`,
    fileBase: "client-pitch",
    intlLocale: "en-IE",
  },
  fr: {
    title: "Proposition client",
    experience: "Expérience pertinente",
    plan: "Plan de travail",
    estimate: "Estimation",
    effort: (p50: string, p80: string) => `Charge : ${p50} h (P50) / ${p80} h (P80)`,
    timeline: (p50: number, p80: number) => `Délai : ${p50} j (P50) / ${p80} j (P80)`,
    price: (min: string, max: string) => `Prix : ${min} – ${max}`,
    fileBase: "proposition-client",
    intlLocale: "fr-FR",
  },
} as const;

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function facts(p: ExportProposalPayload) {
  const l = LABELS[p.locale];
  const money = new Intl.NumberFormat(l.intlLocale, {
    style: "currency",
    currency: p.estimate.price.currency,
    maximumFractionDigits: 0,
  });
  const { effortHours: e, calendarDays: d, price } = p.estimate;
  return {
    l,
    effort: l.effort(e.p50.toFixed(0), e.p80.toFixed(0)),
    timeline: l.timeline(d.p50, d.p80),
    price: l.price(money.format(price.p50Cents / 100), money.format(price.p80Cents / 100)),
    plan: p.planOfWork.map((n) => `${n.name} (${n.hoursMin}–${n.hoursMax}h)`),
  };
}

export function renderMarkdown(p: ExportProposalPayload): string {
  const f = facts(p);
  const lines = [`# ${f.l.title}`, ""];
  if (p.experienceSummary) lines.push(`## ${f.l.experience}`, "", p.experienceSummary, "");
  if (f.plan.length) {
    lines.push(`## ${f.l.plan}`, "");
    for (const item of f.plan) lines.push(`- ${item}`);
    lines.push("");
  }
  lines.push(
    `## ${f.l.estimate}`,
    "",
    `- ${f.effort}`,
    `- ${f.timeline}`,
    `- ${f.price}`,
    "",
    `_${p.disclaimer}_`,
    "",
  );
  return lines.join("\n");
}

export function renderHtml(p: ExportProposalPayload): string {
  const f = facts(p);
  const e = escapeHtml;
  const experience = p.experienceSummary
    ? `<h2>${e(f.l.experience)}</h2>\n${p.experienceSummary
        .split(/\n{2,}/)
        .map((para) => `<p>${e(para).replace(/\n/g, "<br>")}</p>`)
        .join("\n")}`
    : "";
  const plan = f.plan.length
    ? `<h2>${e(f.l.plan)}</h2>\n<ol>${f.plan.map((i) => `<li>${e(i)}</li>`).join("")}</ol>`
    : "";
  return `<!doctype html>
<html lang="${p.locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(f.l.title)}</title>
<style>
  body { font: 16px/1.6 system-ui, -apple-system, "Segoe UI", sans-serif; color: #14161f; max-width: 760px; margin: 2.5rem auto; padding: 0 1.25rem; }
  h1 { font-size: 1.8rem; letter-spacing: -0.02em; margin-bottom: 0.5rem; }
  h2 { font-size: 1.15rem; margin-top: 2rem; border-bottom: 1px solid #dde0ee; padding-bottom: 0.3rem; }
  ul, ol { padding-left: 1.25rem; }
  .disclaimer { color: #565b70; font-size: 0.9rem; margin-top: 2rem; font-style: italic; }
  @media print { body { margin: 0; max-width: none; } }
</style>
</head>
<body>
<h1>${e(f.l.title)}</h1>
${experience}
${plan}
<h2>${e(f.l.estimate)}</h2>
<ul><li>${e(f.effort)}</li><li>${e(f.timeline)}</li><li>${e(f.price)}</li></ul>
<p class="disclaimer">${e(p.disclaimer)}</p>
</body>
</html>
`;
}

export function renderProposal(p: ExportProposalPayload): ExportProposalOutput {
  const base = LABELS[p.locale].fileBase;
  return p.format === "html"
    ? { fileName: `${base}.html`, mimeType: "text/html; charset=utf-8", content: renderHtml(p) }
    : { fileName: `${base}.md`, mimeType: "text/markdown; charset=utf-8", content: renderMarkdown(p) };
}
