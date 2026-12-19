import { useCallback, useEffect, useMemo, useState } from "react";
import { CaseFilesView } from "./components/CaseFilesView.js";
import { LiveInvestigationView } from "./components/LiveInvestigationView.js";
import { MorningReportView } from "./components/MorningReportView.js";
import { TopBar, type AppSpace, type RunListItem } from "./components/TopBar.js";
import { TwinLabView } from "./components/TwinLabView.js";
import type {
  AgentPhase,
  AuditEvent,
  HeadlineSummary,
  ShiftCheckpoint,
} from "./types.js";

function computeClientSummary(cp: ShiftCheckpoint): HeadlineSummary {
  const mods = Object.values(cp.modules).filter((m) => m.status === "completed");
  let verifiedCount = 0;
  let specGapCount = 0;
  let suspectedBugCount = 0;
  let contaminatedCount = 0;
  let brittleCount = 0;
  let errorCount = 0;
  let missingProtectionCount = 0;
  let ambiguousCount = 0;
  let totalExistingTestsPassed = 0;
  let totalExistingTestsTotal = 0;
  let discriminatingTestsVerified = 0;
  let humanDecisionsPending = 0;

  for (const mod of mods) {
    totalExistingTestsPassed += mod.existingTestsPassed ?? 0;
    totalExistingTestsTotal += mod.existingTestsTotal ?? 0;
    if (mod.killingProof?.passesIntended && mod.killingProof?.killsRival) {
      discriminatingTestsVerified++;
    }
    if (mod.verdictCategory === "missing-test-protection") missingProtectionCount++;
    if (mod.verdictCategory === "ambiguous-requirement") {
      ambiguousCount++;
      if (!mod.humanDecision) humanDecisionsPending++;
    } else if (
      (mod.verdictCategory === "suspected-existing-bug" || mod.outcome === "suspected-bug") &&
      !mod.humanDecision
    ) {
      humanDecisionsPending++;
    }

    if (mod.outcome === "verified") verifiedCount++;
    else if (mod.outcome === "spec-gap") specGapCount++;
    else if (mod.outcome === "suspected-bug") suspectedBugCount++;
    else if (mod.outcome === "contaminated") contaminatedCount++;
    else if (mod.outcome === "brittle") brittleCount++;
    else errorCount++;
  }

  const totalAudited = mods.length;
  const tightModules = mods.filter(
    (m) =>
      m.outcome === "verified" ||
      ((m.humanDecision?.choice === "original" || m.humanDecision?.choice === "twin") &&
        Boolean(m.killingProof?.passesIntended && m.killingProof?.killsRival))
  ).length;
  const behaviouralTightnessPct =
    totalAudited > 0
      ? Math.max(0, Math.min(100, Math.round((tightModules / totalAudited) * 100)))
      : 0;

  return {
    totalAudited,
    verifiedCount,
    specGapCount,
    suspectedBugCount,
    contaminatedCount,
    brittleCount,
    errorCount,
    missingProtectionCount,
    ambiguousCount,
    totalExistingTestsPassed,
    totalExistingTestsTotal,
    discriminatingTestsVerified,
    humanDecisionsPending,
    behaviouralTightnessPct,
    headlineText: `Tonight: ${totalAudited} modules investigated: ${verifiedCount} verified tight, ${specGapCount} gaps or ambiguities, ${suspectedBugCount} suspected bugs, ${discriminatingTestsVerified} discriminating tests verified.`,
  };
}

function readInitialTheme(): "morning" | "night" {
  try {
    const saved = localStorage.getItem("doppelganger-shift-mode");
    if (saved === "morning" || saved === "night") return saved;
  } catch {
    // ignore storage restriction
  }
  return "morning";
}

export function App() {
  const [activeSpace, setActiveSpace] = useState<AppSpace>("twin-lab");
  const [shiftMode, setShiftMode] = useState<"morning" | "night">(readInitialTheme);
  const [runs, setRuns] = useState<RunListItem[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string>("");
  const [checkpoint, setCheckpoint] = useState<ShiftCheckpoint | null>(null);
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [summary, setSummary] = useState<HeadlineSummary | null>(null);
  const [selectedModuleId, setSelectedModuleId] = useState<string>("");
  const [inspectedCaseId, setInspectedCaseId] = useState<string | null>(null);
  const [selectedAgent, setSelectedAgent] = useState<AgentPhase>("twin-builder");
  const [isStartingRun, setIsStartingRun] = useState(false);
  const [isStaticMode, setIsStaticMode] = useState(false);
  const [staticNotice, setStaticNotice] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const refreshRunsList = useCallback(async (preferredRunId?: string) => {
    try {
      let data: { runs: RunListItem[] } | null = null;
      let staticFallback = false;

      const apiResp = await fetch("/api/runs");
      const contentType = apiResp.headers.get("content-type") || "";
      if (apiResp.ok && contentType.includes("application/json")) {
        data = (await apiResp.json()) as { runs: RunListItem[] };
      } else {
        const staticResp = await fetch("/static-runs/index.json");
        if (!staticResp.ok) throw new Error(`HTTP ${apiResp.status}`);
        data = (await staticResp.json()) as { runs: RunListItem[] };
        staticFallback = true;
      }

      setIsStaticMode(staticFallback);
      setRuns(data.runs);
      setLoadError(null);

      if (preferredRunId) {
        setSelectedRunId(preferredRunId);
      } else if (data.runs.length > 0) {
        setSelectedRunId((curr) =>
          curr && data.runs.some((r) => r.runId === curr) ? curr : data.runs[0].runId
        );
      }
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : "Could not load Doppelgänger investigation runs."
      );
    }
  }, []);

  useEffect(() => {
    void refreshRunsList();
  }, [refreshRunsList]);

  useEffect(() => {
    document.documentElement.setAttribute("data-shift-mode", shiftMode);
    try {
      localStorage.setItem("doppelganger-shift-mode", shiftMode);
    } catch {
      // ignore
    }
  }, [shiftMode]);

  useEffect(() => {
    if (!selectedRunId) return;
    let closed = false;

    const loadInitial = async () => {
      try {
        const url = isStaticMode
          ? `/static-runs/${encodeURIComponent(selectedRunId)}.json`
          : `/api/runs/${encodeURIComponent(selectedRunId)}`;
        const resp = await fetch(url);
        if (!resp.ok) throw new Error(`Failed loading run ${selectedRunId}`);
        const payload = (await resp.json()) as {
          checkpoint: ShiftCheckpoint;
          events: AuditEvent[];
          summary: HeadlineSummary;
        };
        if (closed) return;
        setCheckpoint(payload.checkpoint);
        setEvents(payload.events);
        setSummary(payload.summary);
        setLoadError(null);

        const mods = payload.checkpoint.moduleQueue
          .map((id) => payload.checkpoint.modules[id])
          .filter(Boolean);
        const preferred =
          mods.find((m) => m.moduleId.includes("dateWindow")) ??
          mods.find((m) => m.outcome === "suspected-bug") ??
          mods.find((m) => m.outcome === "spec-gap") ??
          mods[0];
        if (preferred) setSelectedModuleId(preferred.moduleId);
      } catch (err) {
        if (!closed) {
          setLoadError(err instanceof Error ? err.message : "Run load error");
        }
      }
    };

    void loadInitial();

    if (isStaticMode) {
      return () => {
        closed = true;
      };
    }

    const es = new EventSource(`/api/runs/${encodeURIComponent(selectedRunId)}/stream`);
    es.addEventListener("snapshot", (ev) => {
      try {
        const payload = JSON.parse((ev as MessageEvent<string>).data) as {
          checkpoint: ShiftCheckpoint;
          events: AuditEvent[];
          summary: HeadlineSummary;
        };
        setCheckpoint(payload.checkpoint);
        setEvents(payload.events);
        setSummary(payload.summary);
        if (payload.checkpoint.activePhase) {
          setSelectedAgent(payload.checkpoint.activePhase);
        }
        if (payload.checkpoint.status === "completed") {
          void refreshRunsList(payload.checkpoint.runId);
        }
      } catch {
        // ignore malformed SSE frame
      }
    });

    return () => {
      closed = true;
      es.close();
    };
  }, [selectedRunId, isStaticMode, refreshRunsList]);

  const handleSetShiftMode = (next: "morning" | "night") => {
    if (next === shiftMode) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const docWithVt = document as Document & {
      startViewTransition?: (cb: () => void) => void;
    };

    if (!reduced && typeof docWithVt.startViewTransition === "function") {
      docWithVt.startViewTransition(() => {
        document.documentElement.setAttribute("data-shift-mode", next);
        setShiftMode(next);
      });
    } else {
      setShiftMode(next);
    }
  };

  const handleStartInvestigation = async (repoUrl?: string) => {
    if (isStaticMode) {
      const cmd = "npm run shift:full";
      try {
        await navigator.clipboard.writeText(cmd);
      } catch {
        // ignore
      }
      setStaticNotice(`Static judge preview. Run locally: ${cmd}`);
      setTimeout(() => setStaticNotice(null), 5000);
      return;
    }

    setIsStartingRun(true);
    setLoadError(null);
    try {
      const resp = await fetch("/api/investigate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "full", repoUrl }),
      });
      const data = (await resp.json()) as { runId?: string; error?: string };
      if (!resp.ok || !data.runId) {
        throw new Error(data.error || "Could not start investigation");
      }
      setActiveSpace("live");
      setTimeout(() => {
        void refreshRunsList(data.runId);
      }, 450);
    } finally {
      setIsStartingRun(false);
    }
  };

  const handleApplyDecision = async (
    moduleId: string,
    choice: "original" | "twin" | "bug"
  ) => {
    if (!selectedRunId) return;
    const resp = await fetch(
      `/api/runs/${encodeURIComponent(selectedRunId)}/cases/decide`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ moduleId, choice }),
      }
    );
    const data = (await resp.json()) as {
      checkpoint?: ShiftCheckpoint;
      events?: AuditEvent[];
      summary?: HeadlineSummary;
      error?: string;
    };
    if (!resp.ok || !data.checkpoint) {
      throw new Error(data.error || "Failed recording decision");
    }
    setCheckpoint(data.checkpoint);
    if (data.events) setEvents(data.events);
    if (data.summary) setSummary(data.summary);
  };

  const handleExportHtml = () => {
    if (!selectedRunId) return;
    if (isStaticMode) {
      window.open(`/static-runs/${encodeURIComponent(selectedRunId)}-report.html`, "_blank");
      return;
    }
    window.open(
      `/api/runs/${encodeURIComponent(selectedRunId)}/report.html?download=1`,
      "_blank"
    );
  };

  const handleOpenCase = (moduleId: string) => {
    setSelectedModuleId(moduleId);
    setInspectedCaseId(moduleId);
    setActiveSpace("cases");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleSelectSpace = (space: AppSpace) => {
    if (space !== "cases" || activeSpace === "cases") {
      setInspectedCaseId(null);
    }
    setActiveSpace(space);
    window.scrollTo({ top: 0, behavior: "instant" });
  };

  const computedSummary = useMemo(() => {
    if (summary) return summary;
    if (checkpoint) return computeClientSummary(checkpoint);
    return null;
  }, [summary, checkpoint]);

  const openCasesCount = useMemo(() => {
    if (!checkpoint) return 0;
    return Object.values(checkpoint.modules).filter(
      (m) =>
        (m.outcome === "suspected-bug" || m.outcome === "spec-gap") &&
        !(m.humanDecision?.choice === "original" || m.humanDecision?.choice === "twin")
    ).length;
  }, [checkpoint]);

  return (
    <div className="min-h-screen flex flex-col">
      <TopBar
        activeSpace={activeSpace}
        onSelectSpace={handleSelectSpace}
        shiftMode={shiftMode}
        onSetShiftMode={handleSetShiftMode}
        runs={runs}
        selectedRunId={selectedRunId}
        onSelectRunId={(id) => {
          setSelectedRunId(id);
          setInspectedCaseId(null);
        }}
        onExportHtml={handleExportHtml}
        hasCheckpoint={Boolean(checkpoint)}
        openCasesCount={openCasesCount}
      />

      <main className="flex-1 w-full max-w-[1160px] mx-auto px-4 sm:px-6 pb-16">
        {staticNotice && (
          <div
            role="status"
            className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-mono-tabular"
            style={{
              borderColor: "var(--line)",
              backgroundColor: "var(--panel)",
              color: "var(--ink)",
            }}
          >
            <span>{staticNotice}</span>
            <button
              type="button"
              onClick={() => setStaticNotice(null)}
              className="dg-btn dg-btn-ghost dg-btn-sm"
            >
              Dismiss
            </button>
          </div>
        )}

        {loadError && (
          <div
            role="alert"
            className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs"
            style={{
              borderColor: "var(--red)",
              backgroundColor: "var(--red-bg)",
              color: "var(--red-ink)",
            }}
          >
            <span>Server notice: {loadError}</span>
            <button
              type="button"
              onClick={() => void refreshRunsList()}
              className="dg-btn dg-btn-ghost dg-btn-sm"
            >
              Retry
            </button>
          </div>
        )}

        {!checkpoint || !computedSummary ? (
          <section className="pt-8 space-y-6" aria-label="Loading investigation">
            <div className="space-y-3 max-w-[460px]">
              <div className="dg-skeleton h-10 w-3/4" />
              <div className="dg-skeleton h-10 w-2/3" />
            </div>
            <div className="dg-skeleton h-[360px] w-full rounded-xl" />
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="dg-skeleton h-20" />
              <div className="dg-skeleton h-20" />
              <div className="dg-skeleton h-20" />
              <div className="dg-skeleton h-20" />
            </div>
          </section>
        ) : activeSpace === "twin-lab" ? (
          <TwinLabView
            checkpoint={checkpoint}
            summary={computedSummary}
            selectedModuleId={selectedModuleId}
            onSelectModuleId={setSelectedModuleId}
            onInvestigateCase={handleOpenCase}
            onStartInvestigation={handleStartInvestigation}
            isStartingRun={isStartingRun}
            isStaticMode={isStaticMode}
          />
        ) : activeSpace === "live" ? (
          <LiveInvestigationView
            checkpoint={checkpoint}
            events={events}
            selectedAgent={selectedAgent}
            onSelectAgent={setSelectedAgent}
            onInspectCase={handleOpenCase}
          />
        ) : activeSpace === "cases" ? (
          <CaseFilesView
            checkpoint={checkpoint}
            summary={computedSummary}
            inspectedModuleId={inspectedCaseId}
            onInspectModule={setInspectedCaseId}
            onApplyDecision={handleApplyDecision}
            isStaticMode={isStaticMode}
          />
        ) : (
          <MorningReportView
            checkpoint={checkpoint}
            summary={computedSummary}
            onInspectCase={handleOpenCase}
            onExportHtml={handleExportHtml}
          />
        )}
      </main>

      <footer
        className="w-full max-w-[1160px] mx-auto px-4 sm:px-6 py-6 border-t flex flex-wrap items-center justify-between gap-3 text-xs"
        style={{ borderColor: "var(--line-soft)", color: "var(--mute)" }}
      >
        <span>Doppelgänger · Autonomous clean-room software test integrity</span>
        <span className="font-mono-tabular">MIT · Zero production source edits</span>
      </footer>
    </div>
  );
}
