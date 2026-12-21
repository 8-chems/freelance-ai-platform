import assert from "node:assert/strict";
import { test } from "node:test";
import { parseExportPayload } from "./contracts.js";
import { escapeHtml, renderProposal } from "./render.js";

const base = {
  locale: "en",
  format: "md",
  experienceSummary: "Built churn models.",
  planOfWork: [{ name: "Data audit", hoursMin: 8, hoursMax: 16 }],
  estimate: {
    effortHours: { p50: 120, p80: 150 },
    calendarDays: { p50: 20, p80: 26 },
    price: { p50Cents: 1_200_000, p80Cents: 1_500_000, currency: "EUR" },
  },
  disclaimer: "Non-binding.",
};

test("parse accepts a valid payload and rejects bad ones", () => {
  assert.ok(parseExportPayload(base));
  assert.equal(parseExportPayload({ ...base, locale: "de" }), null);
  assert.equal(parseExportPayload({ ...base, format: "pdf" }), null);
  assert.equal(parseExportPayload({ ...base, planOfWork: "x" }), null);
  assert.equal(parseExportPayload({ ...base, estimate: { ...base.estimate, price: { p50Cents: 1, p80Cents: 2, currency: "euro" } } }), null);
  assert.equal(parseExportPayload({ ...base, disclaimer: "x".repeat(2001) }), null);
  assert.equal(parseExportPayload(null), null);
});

test("markdown (en)", () => {
  const p = parseExportPayload(base)!;
  const out = renderProposal(p);
  assert.equal(out.fileName, "client-pitch.md");
  assert.match(out.content, /^# Client pitch/);
  assert.match(out.content, /- Data audit \(8–16h\)/);
  assert.match(out.content, /Effort: 120h \(P50\) \/ 150h \(P80\)/);
  assert.match(out.content, /Price: .*12.*000.* – .*15.*000/);
});

test("markdown (fr) uses French labels and file name", () => {
  const out = renderProposal(parseExportPayload({ ...base, locale: "fr" })!);
  assert.equal(out.fileName, "proposition-client.md");
  assert.match(out.content, /Plan de travail/);
  assert.match(out.content, /Délai : 20 j \(P50\) \/ 26 j \(P80\)/);
});

test("html escapes user content", () => {
  const p = parseExportPayload({
    ...base,
    format: "html",
    experienceSummary: '<script>alert("x")</script>\n\nSecond & paragraph',
    planOfWork: [{ name: "<img src=x onerror=1>", hoursMin: 1, hoursMax: 2 }],
  })!;
  const out = renderProposal(p);
  assert.equal(out.fileName, "client-pitch.html");
  assert.ok(!out.content.includes("<script>"));
  assert.ok(!out.content.includes("<img"));
  assert.match(out.content, /&lt;script&gt;/);
  assert.match(out.content, /<\/p>\n<p>Second &amp; paragraph/);
  assert.equal(escapeHtml(`&<>"'`), "&amp;&lt;&gt;&quot;&#39;");
});
