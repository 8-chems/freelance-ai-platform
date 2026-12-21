"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FieldId } from "./advisor";
import { BRIEF_TEMPLATE, extractFactsLocally, parseCvImport } from "./cvProfile";
import type { ClientProfile, MethodologyGraph, PlanResult } from "./graphs";
import { DEFAULT_SETTINGS, type FreelancerSettings } from "./kg/adapters";
import {
  type ChatMessage,
  type EstimateResult,
  type Fact,
  type PitchResult,
  callMcpTool,
  extractFactIds,
} from "./mcp";
import { REALISTIC_CV, REALISTIC_SCENARIOS } from "./presets";
import { useVocabulary } from "./useVocabulary";

export type ViewMode = "freelancer" | "client";

function formatSlugName(slug?: string): string {
  if (!slug) return "Alex Martin";
  return slug
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

type DiscoveryResponse = PlanResult & {
  profile: ClientProfile;
  estimate: EstimateResult;
  usedAi: boolean;
};

function newEngagementId(): string {
  const c = globalThis.crypto;
  if (c && "randomUUID" in c) return c.randomUUID();
  return Array.from({ length: 4 }, () =>
    Math.floor(Math.random() * 0xffffffff)
      .toString(16)
      .padStart(8, "0"),
  ).join("-");
}

export function useStudio(freelancerSlug?: string) {
  const [viewMode, setViewMode] = useState<ViewMode>(freelancerSlug ? "client" : "freelancer");
  const [freelancerName, setFreelancerName] = useState<string>(() =>
    freelancerSlug ? formatSlugName(freelancerSlug) : "Expert A",
  );
  const [provider, setProvider] = useState("google");
  const [model, setModel] = useState("gemini-2.5-flash");
  const [apiKey, setApiKey] = useState("");
  const [showConfig, setShowConfig] = useState(false);

  const [activeGraphTab, setActiveGraphTab] = useState<
    "project" | "freelance" | "client" | "match"
  >("project");
  const [manualExpand, setManualExpand] = useState(false);
  const [isAnimating, setIsAnimating] = useState(false);
  const animTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [cvText, setCvText] = useState(REALISTIC_SCENARIOS[0]?.cv ?? REALISTIC_CV);
  const [showCvEditor, setShowCvEditor] = useState(false);
  const [availabilityHours, setAvailabilityHours] = useState(30);
  const [facts, setFacts] = useState<Fact[]>([]);
  const [citedFactIds, setCitedFactIds] = useState<Set<string>>(new Set());

  const [question, setQuestion] = useState("");
  const [chat, setChat] = useState<ChatMessage[]>([]);

  const [selectedPreset, setSelectedPreset] = useState(REALISTIC_SCENARIOS[0]?.id ?? "custom");
  const [cahier, setCahier] = useState(REALISTIC_SCENARIOS[0]?.cahierDesCharges ?? "");
  const [discoveryReply, setDiscoveryReply] = useState("");
  const [discoveryLog, setDiscoveryLog] = useState<{ question: string; answer: string }[]>([]);

  const [graph, setGraph] = useState<MethodologyGraph | null>(null);
  const [plan, setPlan] = useState<PlanResult | null>(null);
  const [estimate, setEstimate] = useState<EstimateResult | null>(null);
  const [pitch, setPitch] = useState<PitchResult | null>(null);

  // Client review loop: answers to the local "missing details" questions, plan versions and approval.
  // One engagement per brief: every plan version of it shares this id (used to label Jira issues).
  const vocab = useVocabulary();

  // freelancer-level settings (rates, capacity, certifications): saved in this browser, reused for every project
  const [todayIso, setTodayIso] = useState("2027-01-15");
  useEffect(() => {
    setTodayIso(new Date().toISOString().slice(0, 10));
  }, []);
  const [rates, setRates] = useState<FreelancerSettings>(() => DEFAULT_SETTINGS("2027-01-15"));
  const [ratesLoaded, setRatesLoaded] = useState(false);
  useEffect(() => {
    try {
      const raw = JSON.parse(
        localStorage.getItem("freelance.rates.v1") ?? "null",
      ) as Partial<FreelancerSettings> | null;
      if (raw && typeof raw === "object") {
        setRates((prev) => ({
          ...prev,
          ...(typeof raw.hourlyRate === "number" && raw.hourlyRate > 0
            ? { hourlyRate: raw.hourlyRate }
            : {}),
          ...(typeof raw.currency === "string" && /^[A-Z]{3}$/.test(raw.currency)
            ? { currency: raw.currency }
            : {}),
          ...(raw.taskRates && typeof raw.taskRates === "object"
            ? {
                taskRates: Object.fromEntries(
                  Object.entries(raw.taskRates).filter(([, v]) => typeof v === "number" && v > 0),
                ),
              }
            : {}),
          ...(typeof raw.euBased === "boolean" ? { euBased: raw.euBased } : {}),
          ...(typeof raw.dataProtectionCertificate === "boolean"
            ? { dataProtectionCertificate: raw.dataProtectionCertificate }
            : {}),
          ...(typeof raw.currentLoad === "number" && raw.currentLoad >= 0
            ? { currentLoad: raw.currentLoad }
            : {}),
        }));
      }
    } catch {
      /* unreadable → defaults */
    }
    setRatesLoaded(true);
  }, []);
  useEffect(() => {
    if (!ratesLoaded) return;
    try {
      localStorage.setItem("freelance.rates.v1", JSON.stringify(rates));
    } catch {
      /* private mode */
    }
  }, [rates, ratesLoaded]);
  const [engagementId, setEngagementId] = useState(newEngagementId);
  const [fieldAnswers, setFieldAnswers] = useState<Partial<Record<FieldId, string>>>({});
  const [planVersion, setPlanVersion] = useState(0);
  const [approved, setApproved] = useState(false);
  const [reviewLog, setReviewLog] = useState<
    { version: number; kind: "feedback" | "approved"; text?: string }[]
  >([]);

  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Citation focus: clicking a citation chip highlights that fact's node in the CV graph.
  // `n` changes on every click so re-clicking the same chip re-triggers the highlight.
  const [focus, setFocus] = useState<{ id: string; n: number } | null>(null);

  // The last user-triggered action, so the error banner can offer "Retry".
  const lastAction = useRef<(() => unknown) | null>(null);
  const track =
    <A extends unknown[]>(fn: (...args: A) => unknown) =>
    (...args: A) => {
      lastAction.current = () => fn(...args);
      return fn(...args);
    };

  const triggerGraphAnimation = useCallback(
    (focusTab?: "project" | "freelance" | "client" | "match") => {
      if (focusTab) setActiveGraphTab(focusTab);
      setIsAnimating(true);
      if (animTimer.current) clearTimeout(animTimer.current);
      animTimer.current = setTimeout(() => setIsAnimating(false), 3000);
    },
    [],
  );

  const clientHeaders = useCallback((): Record<string, string> => {
    const h: Record<string, string> = {};
    if (provider.trim()) h["x-llm-provider"] = provider.trim();
    if (model.trim()) h["x-llm-model"] = model.trim();
    if (apiKey.trim()) h["x-llm-api-key"] = apiKey.trim();
    return h;
  }, [provider, model, apiKey]);

  const runIntelligentDiscovery = useCallback(
    async (
      brief: string,
      history: { question: string; answer: string }[],
      currentFacts: Fact[],
      hoursPerWeek: number,
    ) => {
      const res = await callMcpTool<DiscoveryResponse>(
        "discover_project_intelligent",
        {
          cahierText: brief,
          facts: currentFacts,
          history,
          availabilitySummary: `${hoursPerWeek} hours/week available`,
          hoursPerWeek,
          defaultHourlyRateCents: 10000,
          currency: "EUR",
        },
        clientHeaders(),
      );
      setPlan(res);
      setEstimate(res.estimate);
      // every re-analysis produces a new plan version that the client has to (re)approve
      setPlanVersion((v) => v + 1);
      setApproved(false);
    },
    [clientHeaders],
  );

  // Persist personalized freelancer profile (name, CV text, facts, availability) in localStorage
  const [profileLoaded, setProfileLoaded] = useState(false);
  useEffect(() => {
    try {
      const raw = JSON.parse(localStorage.getItem("freelance.profile.v1") ?? "null") as {
        name?: string;
        cvText?: string;
        facts?: Fact[];
        availabilityHours?: number;
      } | null;
      if (raw && typeof raw === "object") {
        if (typeof raw.name === "string" && raw.name.trim() && !freelancerSlug) {
          setFreelancerName(raw.name.trim());
        }
        if (typeof raw.cvText === "string" && raw.cvText.trim()) setCvText(raw.cvText);
        if (Array.isArray(raw.facts) && raw.facts.length > 0) setFacts(raw.facts);
        if (typeof raw.availabilityHours === "number" && raw.availabilityHours > 0) {
          setAvailabilityHours(raw.availabilityHours);
        }
      }
    } catch {
      /* unreadable → defaults */
    }
    setProfileLoaded(true);
  }, [freelancerSlug]);

  useEffect(() => {
    if (!profileLoaded) return;
    try {
      localStorage.setItem(
        "freelance.profile.v1",
        JSON.stringify({ name: freelancerName, cvText, facts, availabilityHours }),
      );
    } catch {
      /* private mode */
    }
  }, [freelancerName, cvText, facts, availabilityHours, profileLoaded]);

  // Support portfolio integration query params (?view=client|freelancer, ?name=..., ?cvUrl=..., ?theme=light|dark, ?embed=1)
  const [isEmbed, setIsEmbed] = useState(false);
  const [lockedClientView, setLockedClientView] = useState(Boolean(freelancerSlug));
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const qView = params.get("view");
    if (!freelancerSlug && (qView === "client" || qView === "freelancer")) {
      setViewMode(qView);
      if (qView === "client") setLockedClientView(true);
    }
    const qLock = params.get("lockView");
    if (qLock === "1" || qLock === "true") setLockedClientView(true);
    const qName = params.get("name")?.trim();
    if (qName) setFreelancerName(qName);
    const qEmbed = params.get("embed");
    if (qEmbed === "1" || qEmbed === "true") setIsEmbed(true);
    const qTheme = params.get("theme");
    if (qTheme === "light" || qTheme === "dark") {
      document.documentElement.dataset.theme = qTheme;
    }
    const qCvUrl = params.get("cvUrl")?.trim();
    if (qCvUrl) {
      void handleImportJsonUrl(qCvUrl);
    } else if (freelancerSlug === "chems") {
      void handleImportJsonUrl(
        "https://raw.githubusercontent.com/8-chems/myportfolio-src/main/cv.json",
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [freelancerSlug]);

  const loadInitial = useCallback(() => {
    setError(null);
    const initialBrief = REALISTIC_SCENARIOS[0]?.cahierDesCharges ?? "";
    const tasks: [Promise<MethodologyGraph>, Promise<DiscoveryResponse | null>] = [
      callMcpTool<MethodologyGraph>("get_methodology_graph", {}, {}),
      initialBrief
        ? callMcpTool<DiscoveryResponse>(
            "discover_project_intelligent",
            { cahierText: initialBrief, facts: [], history: [], hoursPerWeek: 30 },
            {},
          )
        : Promise.resolve(null),
    ];
    Promise.all(tasks)
      .then(([g, res]) => {
        setGraph(g);
        if (res) {
          setPlan(res);
          setEstimate(res.estimate);
          setPlanVersion(1);
        }
      })
      .catch((e) => {
        lastAction.current = loadInitial;
        setError(e instanceof Error ? e.message : String(e));
      });
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: run once per freelancer slug
  useEffect(() => {
    loadInitial();
  }, [loadInitial]);

  async function handleExtractFacts() {
    setError(null);
    setLoading("ingest");
    try {
      let extracted: Fact[] = [];
      try {
        const res = await callMcpTool<{ facts: Fact[] }>(
          "ingest_cv_facts",
          { cvText, section: "experience" },
          clientHeaders(),
        );
        extracted = res.facts ?? [];
      } catch {
        // Offline / no LLM key fallback: deterministic semantic vocabulary extraction
        extracted = extractFactsLocally(cvText, vocab.vocabulary, { name: freelancerName });
      }
      if (extracted.length === 0) {
        extracted = extractFactsLocally(cvText, vocab.vocabulary, { name: freelancerName });
      }
      setFacts(extracted);
      setShowCvEditor(false);
      setCitedFactIds(new Set());
      await runIntelligentDiscovery(cahier, discoveryLog, extracted, availabilityHours);
      triggerGraphAnimation("freelance");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(null);
    }
  }

  async function applyParsedCv(parsed: ReturnType<typeof parseCvImport>) {
    if (parsed.name) setFreelancerName(parsed.name);
    if (parsed.cvText) setCvText(parsed.cvText);
    if (Object.keys(parsed.settingsPatch).length > 0) {
      setRates((prev) => ({ ...prev, ...parsed.settingsPatch }));
    }
    const hrs = parsed.availabilityHours ?? availabilityHours;
    if (parsed.availabilityHours !== undefined) setAvailabilityHours(hrs);
    setFacts(parsed.facts);
    setCitedFactIds(new Set());
    setShowCvEditor(false);
    await runIntelligentDiscovery(cahier, discoveryLog, parsed.facts, hrs);
    triggerGraphAnimation("freelance");
  }

  async function handleImportJson(rawJsonText: string) {
    setError(null);
    setLoading("ingest");
    try {
      const data = JSON.parse(rawJsonText) as unknown;
      const parsed = parseCvImport(data);
      await applyParsedCv(parsed);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(null);
    }
  }

  async function handleImportJsonUrl(url: string) {
    setError(null);
    setLoading("ingest");
    try {
      let data: unknown;
      if (process.env.NEXT_PUBLIC_STATIC_EXPORT === "1") {
        const direct = await fetch(url, { headers: { Accept: "application/json" } });
        if (!direct.ok) throw new Error(`HTTP ${direct.status}`);
        data = await direct.json();
      } else {
        try {
          const res = await fetch("/api/fetch-cv", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ url }),
          });
          if (res.status === 404 || res.status === 405) {
            const direct = await fetch(url, { headers: { Accept: "application/json" } });
            if (!direct.ok) throw new Error(`HTTP ${direct.status}`);
            data = await direct.json();
          } else {
            const body = (await res.json()) as { data?: unknown; error?: string };
            if (!res.ok || body.error) throw new Error(body.error ?? `HTTP ${res.status}`);
            data = body.data;
          }
        } catch (err) {
          if (err instanceof TypeError) {
            const direct = await fetch(url, { headers: { Accept: "application/json" } });
            if (!direct.ok) throw new Error(`HTTP ${direct.status}`);
            data = await direct.json();
          } else {
            throw err;
          }
        }
      }
      const parsed = parseCvImport(data);
      await applyParsedCv(parsed);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(null);
    }
  }

  function handleAddSkill(input: {
    name: string;
    level: "novice" | "working" | "proficient" | "expert";
    yearsUsed?: number;
  }) {
    const trimmed = input.name.trim();
    if (!trimmed) return;
    const id =
      globalThis.crypto && "randomUUID" in globalThis.crypto
        ? globalThis.crypto.randomUUID()
        : `custom-${Date.now().toString(36)}`;
    const nextFact: Fact = {
      id,
      tenantId: "00000000-0000-0000-0000-000000000001",
      subjectId: freelancerName.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "freelancer",
      predicate: "HAS_SKILL",
      objectId: trimmed,
      level: input.level,
      ...(input.yearsUsed !== undefined ? { yearsUsed: input.yearsUsed } : {}),
      source: { quote: `Added manually by ${freelancerName}` },
      extractionConfidence: 1,
    };
    setFacts((prev) => [...prev, nextFact]);
    triggerGraphAnimation("freelance");
  }

  function handleRemoveFact(id: string) {
    setFacts((prev) => prev.filter((f) => f.id !== id));
    triggerGraphAnimation("freelance");
  }

  function handleUseTemplate() {
    setSelectedPreset("template");
    setCahier(BRIEF_TEMPLATE);
    setDiscoveryLog([]);
    setPlan(null);
    setEstimate(null);
    setPitch(null);
    setFieldAnswers({});
    setEngagementId(newEngagementId());
    setPlanVersion(0);
    setApproved(false);
    setReviewLog([]);
    setError(null);
  }

  async function handleAskQuestion(qText?: string) {
    const q = (qText ?? question).trim();
    if (!q) return;
    setError(null);
    setLoading("qa");
    setChat((prev) => [...prev, { role: "user", text: q }]);
    try {
      const res = await callMcpTool<{ answer: string; citationsValid: boolean }>(
        "query_freelancer_profile",
        { question: q, facts },
        clientHeaders(),
      );
      setCitedFactIds(extractFactIds(res.answer));
      setChat((prev) => [
        ...prev,
        { role: "assistant", text: res.answer, citationsValid: res.citationsValid },
      ]);
      if (!qText) setQuestion("");
      triggerGraphAnimation("freelance");
    } catch (e) {
      setChat((prev) => {
        const last = prev[prev.length - 1];
        return last?.role === "user" && last.text === q ? prev.slice(0, -1) : prev;
      });
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(null);
    }
  }

  function handleResetClientSession() {
    setSelectedPreset("custom");
    setCahier("");
    setDiscoveryLog([]);
    setDiscoveryReply("");
    setPlan(null);
    setEstimate(null);
    setPitch(null);
    setFieldAnswers({});
    setEngagementId(newEngagementId());
    setPlanVersion(0);
    setApproved(false);
    setReviewLog([]);
    setChat([]);
    setCitedFactIds(new Set());
    setError(null);
  }

  function handleNewProject() {
    setSelectedPreset("custom");
    setCahier("");
    setDiscoveryLog([]);
    setPlan(null);
    setEstimate(null);
    setPitch(null);
    setFieldAnswers({});
    setEngagementId(newEngagementId());
    setPlanVersion(0);
    setApproved(false);
    setReviewLog([]);
    setError(null);
  }

  async function handleSelectPreset(presetId: string) {
    const p = REALISTIC_SCENARIOS.find((x) => x.id === presetId);
    if (!p) return;
    setSelectedPreset(p.id);
    // an example that comes with its own CV (e.g. Client X → Expert A) switches the CV; the facts are re-extracted from it
    const cv = p.cv ?? REALISTIC_CV;
    if (cv !== cvText) {
      setCvText(cv);
      setFacts([]);
      setCitedFactIds(new Set());
    }
    setCahier(p.cahierDesCharges);
    setDiscoveryLog([]);
    setFieldAnswers({});
    setEngagementId(newEngagementId());
    setReviewLog([]);
    setPitch(null);
    setError(null);
    setLoading("plan");
    try {
      await runIntelligentDiscovery(p.cahierDesCharges, [], facts, availabilityHours);
      triggerGraphAnimation("project");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(null);
    }
  }

  async function handleAnswerDiscovery(questionText: string, answerText: string): Promise<boolean> {
    const nextLog = [...discoveryLog, { question: questionText, answer: answerText }];
    setDiscoveryLog(nextLog);
    setDiscoveryReply("");
    setPitch(null);
    setError(null);
    setLoading("plan");
    try {
      await runIntelligentDiscovery(cahier, nextLog, facts, availabilityHours);
      triggerGraphAnimation("client");
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setLoading(null);
    }
  }

  /** Answer to one of the local "missing details" questions (also sent to the engine as history). */
  async function handleAnswerField(field: FieldId, questionText: string, answerText: string) {
    const ok = await handleAnswerDiscovery(questionText, answerText);
    if (ok) setFieldAnswers((prev) => ({ ...prev, [field]: answerText }));
  }

  /** Client feedback on the delivered plan → engine re-analysis → new plan version. */
  async function handlePlanFeedback(text: string) {
    const version = planVersion;
    const ok = await handleAnswerDiscovery(`Client feedback on plan v${version}`, text);
    if (ok) setReviewLog((prev) => [...prev, { version, kind: "feedback", text }]);
  }

  function handleApprovePlan() {
    setApproved(true);
    setReviewLog((prev) => [...prev, { version: planVersion, kind: "approved" }]);
  }

  async function handleAvailabilityChange(hours: number) {
    setAvailabilityHours(hours);
    setLoading("plan");
    try {
      await runIntelligentDiscovery(cahier, discoveryLog, facts, hours);
      triggerGraphAnimation("project");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(null);
    }
  }

  async function handleReanalyze() {
    setError(null);
    setLoading("plan");
    try {
      await runIntelligentDiscovery(cahier, discoveryLog, facts, availabilityHours);
      triggerGraphAnimation("project");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(null);
    }
  }

  async function handleGeneratePitch() {
    setError(null);
    setLoading("pitch");
    try {
      const res = await callMcpTool<PitchResult>(
        "generate_client_pitch",
        {
          clientGoal: cahier,
          facts,
          context: plan?.inferredContext ?? {},
          defaultHourlyRateCents: 10000,
          currency: "EUR",
        },
        clientHeaders(),
      );
      if (res.experienceSummary?.answer) {
        setCitedFactIds(extractFactIds(res.experienceSummary.answer));
      }
      setPitch(res);
      triggerGraphAnimation("project");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(null);
    }
  }

  return {
    isEmbed,
    lockedClientView,
    viewMode,
    setViewMode,
    freelancerName,
    setFreelancerName,
    todayIso,
    provider,
    setProvider,
    model,
    setModel,
    apiKey,
    setApiKey,
    showConfig,
    setShowConfig,
    activeGraphTab,
    setActiveGraphTab,
    setManualExpand,
    isAnimating,
    graphExpanded: isAnimating || manualExpand,
    cvText,
    setCvText,
    showCvEditor,
    setShowCvEditor,
    availabilityHours,
    handleAvailabilityChange: track(handleAvailabilityChange),
    facts,
    citedFactIds,
    question,
    setQuestion,
    chat,
    selectedPreset,
    cahier,
    setCahier,
    discoveryReply,
    setDiscoveryReply,
    discoveryLog,
    graph,
    plan,
    estimate,
    pitch,
    loading,
    error,
    dismissError: () => setError(null),
    canRetry: lastAction.current !== null,
    retry: () => {
      const fn = lastAction.current;
      if (fn) void fn();
    },
    focus,
    focusFact: (id: string) => {
      setActiveGraphTab("freelance");
      setFocus((prev) => ({ id, n: (prev?.n ?? 0) + 1 }));
    },
    handleExtractFacts: track(handleExtractFacts),
    handleImportJson: track(handleImportJson),
    handleImportJsonUrl: track(handleImportJsonUrl),
    handleAddSkill,
    handleRemoveFact,
    handleUseTemplate,
    handleAskQuestion: track(handleAskQuestion),
    handleSelectPreset: track(handleSelectPreset),
    handleNewProject,
    handleResetClientSession,
    handleAnswerDiscovery: track(handleAnswerDiscovery),
    vocab,
    rates,
    setRates,
    engagementId,
    fieldAnswers,
    planVersion,
    approved,
    reviewLog,
    handleAnswerField: track(handleAnswerField),
    handlePlanFeedback: track(handlePlanFeedback),
    handleApprovePlan,
    handleGeneratePitch: track(handleGeneratePitch),
    handleReanalyze: track(handleReanalyze),
  };
}

export type Studio = ReturnType<typeof useStudio>;
