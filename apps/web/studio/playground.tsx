"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { type CSSProperties, useCallback, useEffect, useMemo, useState } from "react";
import { JIRA_QUEUE, type JiraBacklogPayload, type JiraSyncOutput } from "../lib/jobs";
import { DiscoveryPanel } from "./DiscoveryPanel";
import { GoogleSignInCard, VisitorBadge, useGoogleVisitor } from "./GoogleSignInGate";
import { ClientKgView, FreelancerKgView, KgHeader, MatchView } from "./KgViews";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { PlanPanel } from "./PlanPanel";
import { ProfilePanel } from "./ProfilePanel";
import { EstimatePanel, PitchPanel } from "./ResultsPanel";
import { type FieldId, buildAdvice } from "./advisor";
import { type Translate, buildBacklog } from "./backlog";
import { ClientRequirementsGraphViz, FreelanceGraphViz, MethodologyGraphViz } from "./graphs";
import { type Knowledge, buildKnowledge, exampleKnowledge, factsFromKnowledge } from "./kg";
import { clientTriples, freelancerTriples } from "./kg/adapters";
import { REALISTIC_SCENARIOS } from "./presets";
import { buildProcess } from "./process";
import { ErrorBanner, Tabs, panelId, tabId, useTheme } from "./ui";
import { useQueueJob } from "./useQueueJob";
import { useStudio } from "./useStudio";

type Step = "cv" | "brief" | "plan" | "estimate" | "pitch";
type GraphTab = "project" | "freelance" | "client" | "match";

const STEP_ORDER: Step[] = ["cv", "brief", "plan", "estimate", "pitch"];
const ZOOMS = [0.75, 1, 1.25, 1.5, 2, 2.5];

export function McpPlayground({ freelancerSlug }: { freelancerSlug?: string }) {
  const s = useStudio(freelancerSlug);
  const isPublic = Boolean(freelancerSlug);
  const isClientView = isPublic || s.viewMode === "client";
  const auth = useGoogleVisitor();
  const { theme, toggle } = useTheme();
  const t = useTranslations();
  const locale = useLocale();

  const [step, setStep] = useState<Step>("cv");
  const [visitedPastPlan, setVisitedPastPlan] = useState(false);
  const [visitedEstimate, setVisitedEstimate] = useState(false);
  const [priorityField, setPriorityField] = useState<FieldId | undefined>();
  const [zoomIdx, setZoomIdx] = useState(1);
  const [fullscreen, setFullscreen] = useState(false);
  const [showGraphs, setShowGraphs] = useState(false);
  const [subView, setSubView] = useState<"visual" | "tables">("visual");

  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFullscreen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fullscreen]);

  // Recommendations are derived (deterministically) from the engine's plan + the CV + the client's answers.
  const advice = useMemo(
    () =>
      s.plan && s.estimate
        ? buildAdvice({
            plan: s.plan,
            estimate: s.estimate,
            facts: s.facts,
            cahier: s.cahier,
            fieldAnswers: s.fieldAnswers,
            history: s.discoveryLog,
            vocabulary: s.vocab.vocabulary,
            ...(s.plan.profile ? { profile: s.plan.profile } : {}),
          })
        : null,
    [s.plan, s.estimate, s.facts, s.cahier, s.fieldAnswers, s.discoveryLog, s.vocab.vocabulary],
  );

  // Knowledge graph: the real-world example (when its preset is selected) or the live session — same rules either way.
  const preset = REALISTIC_SCENARIOS.find((p) => p.id === s.selectedPreset);
  const hasExample = Boolean(preset && "kgExample" in preset && preset.kgExample);
  const [kgChoice, setKgChoice] = useState<Knowledge["source"]>("example");
  // biome-ignore lint/correctness/useExhaustiveDependencies: switch back to the example whenever another preset is picked
  useEffect(() => setKgChoice("example"), [s.selectedPreset]);
  const kgSource: Knowledge["source"] = hasExample ? kgChoice : "live";
  const example = useMemo(() => exampleKnowledge(), []);
  const live = useMemo(
    () =>
      buildKnowledge(
        advice && s.plan
          ? clientTriples({
              profile: s.plan.profile,
              advice,
              vocabulary: s.vocab.vocabulary,
              cahier: s.cahier,
              context: s.plan.inferredContext ?? {},
              hasIntegrationStep: s.plan.planNodes.some((n) => n.id === "integration"),
              now: new Date(`${s.todayIso}T10:00:00Z`),
            })
          : [],
        freelancerTriples(
          s.facts,
          s.vocab.vocabulary,
          { ...s.rates, maxHoursWeek: s.availabilityHours },
          s.freelancerName,
        ),
        "live",
        [],
        { today: s.todayIso },
      ),
    [
      advice,
      s.plan,
      s.cahier,
      s.facts,
      s.vocab.vocabulary,
      s.rates,
      s.availabilityHours,
      s.freelancerName,
      s.todayIso,
    ],
  );
  const knowledge = kgSource === "example" ? example : live;
  // the graph shows the CV facts plus the skills the rules inherit from them (F1)
  const graphFacts = useMemo(
    () =>
      kgSource === "example"
        ? factsFromKnowledge(example, "all")
        : [...s.facts, ...factsFromKnowledge(live, "inferred")],
    [kgSource, example, live, s.facts],
  );

  const process = useMemo(
    () => (s.plan && advice ? buildProcess(s.plan, advice) : []),
    [s.plan, advice],
  );

  // standard vocabulary: skills are always shown (graphs, Jira) under their canonical name
  const labelOf = useCallback(
    (skill: string) => s.vocab.vocabulary.labelOf(skill),
    [s.vocab.vocabulary],
  );

  // Approval → backlog in Jira (epics, stories/tasks, sub-tasks, due dates, "blocks" links), done by the worker.
  // A backlog has ~50–150 sequential API calls, hence the long timeout and slower polling.
  const jira = useQueueJob<JiraBacklogPayload, JiraSyncOutput>(JIRA_QUEUE, {
    timeoutMs: 300_000,
    pollMs: 1500,
  });
  const syncJira = () => {
    if (!s.plan || !s.estimate || !advice) return;
    const translate: Translate = (key, params) => t(key as never, params as never);
    void jira.start(
      buildBacklog({
        plan: s.plan,
        estimate: s.estimate,
        advice,
        graph: s.graph,
        engagementId: s.engagementId,
        version: s.planVersion,
        locale: locale === "fr" ? "fr" : "en",
        startDate: new Date(),
        t: translate,
        labelOf,
      }),
    );
  };
  const approvePlan = () => {
    s.handleApprovePlan();
    syncJira();
  };
  // a re-analysis resets the approval → forget the previous sync result
  // biome-ignore lint/correctness/useExhaustiveDependencies: only react to the approval flag
  useEffect(() => {
    if (!s.approved) jira.reset();
  }, [s.approved]);

  const done: Record<Step, boolean> = {
    cv: isClientView ? s.chat.length > 0 : s.facts.length > 0,
    brief: Boolean(s.plan) && !s.plan?.nextQuestion,
    plan: s.approved || (Boolean(s.plan) && (visitedPastPlan || s.reviewLog.length > 0)),
    estimate: Boolean(s.estimate) && visitedEstimate,
    pitch: Boolean(s.pitch),
  };

  const stepItems = STEP_ORDER.map((id, i) => ({
    id,
    done: done[id],
    label: (
      <StepLabel
        n={i + 1}
        text={t(id === "cv" ? (isClientView ? "steps.ask" : "steps.cv") : `steps.${id}`, {
          name: s.freelancerName,
        })}
      />
    ),
  }));

  // Citation chip clicked: reveal the graph pane (if hidden) and highlight the fact's node.
  const onCite = (factId: string) => {
    setShowGraphs(true);
    s.focusFact(factId);
  };
  // "Ask the client" on a missing requirement: jump to the brief with that question first.
  const onAskField = (field: FieldId) => {
    setPriorityField(field);
    setStep("brief");
  };

  const graphItems: { id: GraphTab; label: string }[] = [
    { id: "project", label: t("graphs.tabProject") },
    { id: "freelance", label: t("graphs.tabFreelance") },
    { id: "client", label: t("graphs.tabClient") },
    { id: "match", label: t("graphs.tabMatch") },
  ];
  const tab = s.activeGraphTab;

  const stepIndex = STEP_ORDER.indexOf(step);
  const prev = STEP_ORDER[stepIndex - 1];
  const next = STEP_ORDER[stepIndex + 1];
  const zoom = ZOOMS[zoomIdx] ?? 1;

  return (
    <main className={`shell ${s.isEmbed ? "embed" : ""}`} id="main">
      <div className="notice beta-alert" role="status">
        ⚠ {t("common.betaAlert")}
      </div>
      {isClientView && auth.ready && auth.visitor && (
        <div className="row between">
          <VisitorBadge visitor={auth.visitor} onSignOut={auth.signOut} />
          <Link href="/guide" className="btn-ghost small" style={{ textDecoration: "none" }}>
            {t("guide.toc.overview")} · {t("guide.toc.gdpr")}
          </Link>
        </div>
      )}
      {!s.isEmbed && (
        <header className="app-header">
          <div>
            <h1>
              {isClientView
                ? t("header.publicTitle", { name: s.freelancerName })
                : t("header.studioTitle", { name: s.freelancerName })}
            </h1>
            <p className="muted">
              {isClientView
                ? t("header.publicTagline", { name: s.freelancerName })
                : t("header.studioTagline")}
            </p>
          </div>
          <div className="row header-actions">
            {!isPublic && !s.lockedClientView && (
              <div className="view-switcher" role="group" aria-label={t("header.viewSwitch")}>
                <button
                  type="button"
                  className="chip"
                  aria-pressed={s.viewMode === "freelancer"}
                  onClick={() => s.setViewMode("freelancer")}
                >
                  {t("header.freelancerView")}
                </button>
                <button
                  type="button"
                  className="chip"
                  aria-pressed={s.viewMode === "client"}
                  onClick={() => s.setViewMode("client")}
                >
                  {t("header.clientView")}
                </button>
              </div>
            )}
            {isClientView && (
              <button
                type="button"
                className="btn-ghost"
                title={t("header.resetClientTitle")}
                onClick={() => {
                  s.handleResetClientSession();
                  setKgChoice("live");
                }}
              >
                ↺ {t("header.resetClient")}
              </button>
            )}
            <LanguageSwitcher />
            <button
              type="button"
              className="btn-ghost"
              onClick={toggle}
              aria-label={t(theme === "dark" ? "header.themeToLight" : "header.themeToDark")}
            >
              {theme === "dark" ? t("header.light") : t("header.dark")}
            </button>
            {!isClientView && (
              <div className="popover-wrap">
                <button
                  type="button"
                  className="btn-ghost"
                  aria-expanded={s.showConfig}
                  aria-controls="model-settings"
                  onClick={() => s.setShowConfig((v) => !v)}
                >
                  ⚙ {s.provider}:{s.model}
                </button>
                {s.showConfig && (
                  <section
                    id="model-settings"
                    className="popover studio-card stack"
                    aria-label={t("header.settings")}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") s.setShowConfig(false);
                    }}
                  >
                    <label className="field">
                      <span className="muted">{t("header.provider")}</span>
                      <input
                        className="studio-input"
                        value={s.provider}
                        onChange={(e) => s.setProvider(e.target.value)}
                      />
                    </label>
                    <label className="field">
                      <span className="muted">{t("header.model")}</span>
                      <input
                        className="studio-input"
                        value={s.model}
                        onChange={(e) => s.setModel(e.target.value)}
                      />
                    </label>
                    <label className="field">
                      <span className="muted">{t("header.apiKey")}</span>
                      <input
                        type="password"
                        autoComplete="off"
                        className="studio-input"
                        value={s.apiKey}
                        onChange={(e) => s.setApiKey(e.target.value)}
                      />
                    </label>
                  </section>
                )}
              </div>
            )}
          </div>
        </header>
      )}

      {s.error && (
        <ErrorBanner
          message={s.error}
          onDismiss={s.dismissError}
          onRetry={s.canRetry ? s.retry : undefined}
        />
      )}

      {isClientView && !auth.visitor ? (
        auth.ready ? (
          <GoogleSignInCard onCredential={auth.signInWithCredential} />
        ) : null
      ) : (
        <div className={`layout ${showGraphs ? "" : "single"}`}>
          {/* ---------- Guided steps ---------- */}
          <section className="studio-card stack steps">
            <Tabs
              items={stepItems}
              value={step}
              onChange={(nextStep) => {
                if (nextStep === "estimate") setVisitedEstimate(true);
                setStep(nextStep);
              }}
              label={t("steps.nav")}
              prefix="step"
              className="stepper"
            />

            <div
              role="tabpanel"
              id={panelId("step", step)}
              aria-labelledby={tabId("step", step)}
              tabIndex={0}
              className="step-body"
            >
              {step === "cv" && <ProfilePanel s={s} isPublic={isClientView} onCite={onCite} />}
              {step === "brief" && (
                <DiscoveryPanel
                  s={s}
                  advice={advice}
                  priorityField={priorityField}
                  showPresets={true}
                />
              )}
              {step === "plan" && (
                <PlanPanel
                  s={s}
                  advice={advice}
                  isClientView={isClientView}
                  onCite={onCite}
                  onAskField={onAskField}
                  onGoToBrief={() => setStep("brief")}
                  onGoToPitch={() => setStep("pitch")}
                  jira={jira.state}
                  knowledge={knowledge}
                  process={process}
                  onApprove={approvePlan}
                  onSyncJira={syncJira}
                />
              )}
              {step === "estimate" && <EstimatePanel s={s} onGoToBrief={() => setStep("brief")} />}
              {step === "pitch" && (
                <PitchPanel
                  s={s}
                  isClientView={isClientView}
                  onCite={onCite}
                  onGoToPlan={() => setStep("plan")}
                />
              )}
            </div>

            <div className="row between step-nav">
              <button
                type="button"
                className="btn-ghost"
                disabled={!prev}
                onClick={() => prev && setStep(prev)}
              >
                {t("common.back")}
              </button>
              <div className="row">
                <button
                  type="button"
                  className="btn-ghost"
                  aria-expanded={showGraphs}
                  onClick={() => setShowGraphs((v) => !v)}
                >
                  {showGraphs ? t("steps.hideGraphs") : t("steps.showGraphs")}
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  title={t("header.resetClientTitle")}
                  onClick={() => {
                    s.handleResetClientSession();
                    setVisitedPastPlan(false);
                    setVisitedEstimate(false);
                    setKgChoice("live");
                    setStep("cv");
                  }}
                >
                  ↺ {t("header.resetClient")}
                </button>
              </div>
              <button
                type="button"
                className={done[step] ? "btn-primary" : "btn-ghost"}
                disabled={!next}
                onClick={() => {
                  if (!next) return;
                  if (step === "plan") setVisitedPastPlan(true);
                  if (next === "estimate" || step === "estimate") setVisitedEstimate(true);
                  setStep(next);
                }}
              >
                {t("common.next")}
              </button>
            </div>
          </section>

          {/* ---------- Graph pane: one graph at a time, chosen with the selector ---------- */}
          {showGraphs && (
            <aside
              className={`studio-card graph-pane stack ${s.isAnimating ? "live" : ""} ${fullscreen ? "fullscreen" : ""}`}
              aria-label={t("graphs.title")}
              {...(fullscreen ? { role: "dialog", "aria-modal": true } : {})}
            >
              <div className="row between">
                <div className="row">
                  <h2>{t("graphs.title")}</h2>
                  {s.plan?.entryNode && tab === "project" && (
                    <span className="chip static">
                      {t("graphs.entry")} <strong>{s.plan.entryNode}</strong>
                    </span>
                  )}
                </div>
                <div className="row" role="group" aria-label={t("graphs.controls")}>
                  <button
                    type="button"
                    className="btn-ghost icon"
                    aria-label={t("graphs.zoomOut")}
                    disabled={zoomIdx === 0}
                    onClick={() => setZoomIdx((i) => Math.max(0, i - 1))}
                  >
                    −
                  </button>
                  <span className="muted zoom-value" aria-live="polite">
                    {Math.round(zoom * 100)}%
                  </span>
                  <button
                    type="button"
                    className="btn-ghost icon"
                    aria-label={t("graphs.zoomIn")}
                    disabled={zoomIdx === ZOOMS.length - 1}
                    onClick={() => setZoomIdx((i) => Math.min(ZOOMS.length - 1, i + 1))}
                  >
                    +
                  </button>
                  <button type="button" className="btn-ghost" onClick={() => setZoomIdx(1)}>
                    {t("graphs.fit")}
                  </button>
                  <button
                    type="button"
                    className="btn-ghost"
                    aria-pressed={fullscreen}
                    onClick={() => setFullscreen((v) => !v)}
                  >
                    {fullscreen ? t("graphs.closeFullscreen") : t("graphs.fullscreen")}
                  </button>
                </div>
              </div>

              <Tabs
                items={graphItems}
                value={tab}
                onChange={s.setActiveGraphTab}
                label={t("graphs.views")}
                prefix="graph"
                className="pills"
              />

              <div
                role="tabpanel"
                id={panelId("graph", tab)}
                aria-labelledby={tabId("graph", tab)}
                className="graph-canvas"
                style={{ "--zoom": zoom } as CSSProperties}
              >
                {tab === "project" && (
                  <MethodologyGraphViz graph={s.graph} plan={s.plan} labelOf={labelOf} />
                )}
                {tab === "freelance" && (
                  <div className="stack">
                    <div className="row between">
                      <div className="row" role="group" aria-label={t("graphs.views")}>
                        <button
                          type="button"
                          className="chip"
                          aria-pressed={subView === "visual"}
                          onClick={() => setSubView("visual")}
                        >
                          {t("graphs.subVisual")}
                        </button>
                        <button
                          type="button"
                          className="chip"
                          aria-pressed={subView === "tables"}
                          onClick={() => setSubView("tables")}
                        >
                          {t("graphs.subTables")}
                        </button>
                      </div>
                      <KgHeader k={knowledge} hasExample={hasExample} onSource={setKgChoice} />
                    </div>
                    {subView === "visual" ? (
                      <FreelanceGraphViz
                        facts={graphFacts}
                        citedFactIds={s.citedFactIds}
                        availabilityHours={s.availabilityHours}
                        focus={s.focus}
                        vocabulary={s.vocab.vocabulary}
                        economics={knowledge.skills}
                        hubLabel={isClientView ? s.freelancerName : t("graphs.hubMe")}
                      />
                    ) : (
                      <FreelancerKgView
                        k={knowledge}
                        freelancerName={s.freelancerName}
                        isClientView={isClientView}
                      />
                    )}
                  </div>
                )}
                {tab === "client" && (
                  <div className="stack">
                    <div className="row between">
                      <div className="row" role="group" aria-label={t("graphs.views")}>
                        <button
                          type="button"
                          className="chip"
                          aria-pressed={subView === "visual"}
                          onClick={() => setSubView("visual")}
                        >
                          {t("graphs.subVisual")}
                        </button>
                        <button
                          type="button"
                          className="chip"
                          aria-pressed={subView === "tables"}
                          onClick={() => setSubView("tables")}
                        >
                          {t("graphs.subTables")}
                        </button>
                      </div>
                      <KgHeader k={knowledge} hasExample={hasExample} onSource={setKgChoice} />
                    </div>
                    {subView === "visual" ? (
                      <ClientRequirementsGraphViz
                        profile={s.plan?.profile}
                        fieldAnswers={s.fieldAnswers}
                        onAsk={onAskField}
                      />
                    ) : (
                      <ClientKgView k={knowledge} />
                    )}
                  </div>
                )}
                {tab === "match" && (
                  <div className="stack">
                    <KgHeader k={knowledge} hasExample={hasExample} onSource={setKgChoice} />
                    <MatchView
                      k={knowledge}
                      freelancerName={s.freelancerName}
                      isClientView={isClientView}
                    />
                  </div>
                )}
              </div>
            </aside>
          )}
        </div>
      )}
    </main>
  );
}

function StepLabel({ n, text }: { n: number; text: string }) {
  return (
    <>
      <span className="step-num" aria-hidden="true">
        {n}
      </span>
      {text}
    </>
  );
}
