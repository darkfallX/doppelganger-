import { useLayoutEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Disclosure, Indicator, Reveal } from "./Transitions.js";
import {
  CheckIcon,
  LockIcon,
  PlayIcon,
  ReplayIcon,
  UnlockIcon,
} from "./Icons.js";
import { getModuleVerdictMeta, sanitizeUiCopy, shortFileName } from "../lib/verdicts.js";
import type { HeadlineSummary, ModuleCheckpoint, ShiftCheckpoint } from "../types.js";

interface LiveEvalResult {
  argsJson: string;
  originalResult: string;
  twinResult: string;
  disagreed: boolean;
  deterministic: boolean;
}

interface TwinLabViewProps {
  checkpoint: ShiftCheckpoint;
  summary: HeadlineSummary;
  selectedModuleId: string;
  onSelectModuleId: (id: string) => void;
  onInvestigateCase: (moduleId: string) => void;
  onStartInvestigation: (repoUrl?: string) => Promise<void>;
  isStartingRun: boolean;
  isStaticMode: boolean;
}

export function TwinLabView({
  checkpoint,
  summary,
  selectedModuleId,
  onSelectModuleId,
  onInvestigateCase,
  onStartInvestigation,
  isStartingRun,
  isStaticMode,
}: TwinLabViewProps) {
  const reducedMotion = useReducedMotion();
  const [veilSealed, setVeilSealed] = useState(true);
  const [replayNonce, setReplayNonce] = useState(0);
  const [showConnectForm, setShowConnectForm] = useState(false);
  const [repoUrlInput, setRepoUrlInput] = useState("");
  const [connectError, setConnectError] = useState<string | null>(null);

  const orderedModules: ModuleCheckpoint[] = checkpoint.moduleQueue
    .map((id) => checkpoint.modules[id])
    .filter((m): m is ModuleCheckpoint => Boolean(m));

  const activeMod: ModuleCheckpoint | undefined =
    checkpoint.modules[selectedModuleId] ?? orderedModules[0];

  // Live custom input probing in Twin Lab (pre-populated on first paint)
  const [customArgsInput, setCustomArgsInput] = useState(
    () => activeMod?.divergingInput?.argsJson || "[]"
  );
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [evalError, setEvalError] = useState<string | null>(null);
  const [liveEval, setLiveEval] = useState<LiveEvalResult | null>(null);

  const evaluation = useRef<AbortController | null>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const activeTabRef = useRef<HTMLButtonElement | null>(null);

  const meta = getModuleVerdictMeta(activeMod);
  const canaryScore = activeMod?.contaminationScore ?? 0;
  const canaryPct = Math.min(100, Math.round(canaryScore * 100));
  const isContaminated = canaryScore > 0.8;

  useLayoutEffect(() => {
    setLiveEval(null);
    setEvalError(null);
    setIsEvaluating(false);
    setCustomArgsInput(activeMod?.divergingInput?.argsJson ?? "[]");
    return () => evaluation.current?.abort();
  }, [activeMod?.moduleId, activeMod?.divergingInput?.argsJson]);

  // Keep the selected module visible without scrolling the page on mount.
  useLayoutEffect(() => {
    const tab = activeTabRef.current;
    const strip = tab?.parentElement;
    if (!tab || !strip) return;
    const bounds = strip.getBoundingClientRect();
    const item = tab.getBoundingClientRect();
    const delta = Math.min(0, item.left - bounds.left) + Math.max(0, item.right - bounds.right);
    if (delta) strip.scrollBy({ left: delta, behavior: reducedMotion ? "instant" : "smooth" });
  }, [activeMod?.moduleId, reducedMotion]);

  if (!activeMod) return null;

  const fnName =
    activeMod.divergingInput?.functionName ||
    /export declare function ([A-Za-z_$][A-Za-z0-9_$]*)/.exec(
      activeMod.sealedStubSnippet || ""
    )?.[1] ||
    activeMod.displayName;

  const displayedArgs = liveEval?.argsJson ?? activeMod.divergingInput?.argsJson ?? "[]";
  const comparisonKey = `${activeMod.moduleId}-${replayNonce}-${displayedArgs}`;
  const origOutput =
    liveEval?.originalResult ??
    activeMod.divergingInput?.originalResult ??
    (activeMod.outcome === "verified" ? "Matched" : "Pending");
  const twinOutput =
    liveEval?.twinResult ??
    activeMod.divergingInput?.twin1Result ??
    (activeMod.outcome === "verified" ? "Matched" : "Pending");
  const hasDiscrepancy = liveEval
    ? liveEval.disagreed
    : Boolean(activeMod.divergingInput) ||
      activeMod.outcome === "suspected-bug" ||
      activeMod.outcome === "spec-gap";

  const origTestBadge =
    activeMod.existingTestsTotal && activeMod.existingTestsTotal > 0
      ? `${activeMod.existingTestsPassed ?? 0}/${activeMod.existingTestsTotal} passed`
      : "Tests unmeasured";
  const twinTestBadge =
    activeMod.twinTestsTotal && activeMod.twinTestsTotal > 0
      ? `${activeMod.twinTestsPassed ?? 0}/${activeMod.twinTestsTotal} passed`
      : activeMod.outcome === "brittle"
        ? "Coupled test"
        : "Tests unmeasured";

  const handleRunCustomEval = async () => {
    if (isEvaluating) return;
    if (isStaticMode) {
      setEvalError("Live custom input execution requires local server mode (`npm run server`).");
      return;
    }
    setEvalError(null);
    let parsedArgs: unknown[];
    try {
      const parsed = JSON.parse(customArgsInput) as unknown;
      parsedArgs = Array.isArray(parsed) ? parsed : [parsed];
    } catch {
      setEvalError('Enter valid JSON arguments, e.g. ["2025-02-29"]');
      return;
    }

    const controller = new AbortController();
    evaluation.current = controller;
    setIsEvaluating(true);
    try {
      const resp = await fetch(`/api/runs/${encodeURIComponent(checkpoint.runId)}/eval`, {
        signal: controller.signal,
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          moduleId: activeMod.moduleId,
          functionName: fnName,
          args: parsedArgs,
        }),
      });
      const data = (await resp.json()) as LiveEvalResult & { error?: string };
      if (!resp.ok) {
        throw new Error(data.error || "Live evaluation failed");
      }
      if (controller.signal.aborted) return;
      setLiveEval(data);
      setReplayNonce((n) => n + 1);
    } catch (err) {
      if (!controller.signal.aborted) {
        setEvalError(err instanceof Error ? err.message : "Could not evaluate input");
      }
    } finally {
      if (!controller.signal.aborted) setIsEvaluating(false);
    }
  };

  const handleSubmitConnect = async () => {
    setConnectError(null);
    try {
      await onStartInvestigation(repoUrlInput.trim() || undefined);
      setShowConnectForm(false);
    } catch (err) {
      setConnectError(err instanceof Error ? err.message : "Could not start investigation");
    }
  };

  const handleWatchLiveDemo = () => {
    evaluation.current?.abort();
    setIsEvaluating(false);
    const results = resultsRef.current;
    if (results && results.getBoundingClientRect().bottom > window.innerHeight) {
      results.scrollIntoView({ block: "center", behavior: reducedMotion ? "instant" : "smooth" });
    }
    const firstDiscrepancy =
      orderedModules.find((m) => m.moduleId.includes("dateWindow")) ??
      orderedModules.find((m) => Boolean(m.divergingInput)) ??
      orderedModules[0];
    if (firstDiscrepancy) {
      onSelectModuleId(firstDiscrepancy.moduleId);
      setCustomArgsInput(firstDiscrepancy.divergingInput?.argsJson || "[]");
    }
    setLiveEval(null);
    setEvalError(null);
    setReplayNonce((n) => n + 1);
  };

  const isRunning = checkpoint.status === "running";

  return (
    <div className="pt-7 space-y-12">
      {/* Above-the-fold Hero Strip */}
      <section className="space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5">
          <h1 className="dg-hero-title">
            Your tests passed.
            <br />
            But what did they <span style={{ color: "var(--red)" }}>miss?</span>
          </h1>

          <div className="max-w-[430px] space-y-4">
            <p className="text-[15.5px] leading-relaxed" style={{ color: "var(--ink-2)" }}>
              Doppelgänger rebuilds your software blind, challenges its behaviour, and exposes hidden test gaps while you sleep.
            </p>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={isStartingRun || isRunning}
                onClick={() => setShowConnectForm((v) => !v)}
                aria-expanded={showConnectForm}
                className="dg-btn"
              >
                {isStartingRun || isRunning ? (
                  <span className="dg-spin" aria-hidden="true" />
                ) : (
                  <PlayIcon />
                )}
                <span>{isRunning ? "Investigating" : "Start investigation"}</span>
              </button>

              <button
                type="button"
                onClick={handleWatchLiveDemo}
                className="dg-btn dg-btn-ghost"
              >
                <ReplayIcon />
                <span>Watch live demo</span>
              </button>
            </div>
          </div>
        </div>

        {/* Connect GitHub Repository / Launch Demo Drawer */}
        <Disclosure open={showConnectForm}>
          <div
            className="rounded-xl border p-4 sm:p-5 space-y-3"
            style={{ borderColor: "var(--line)", backgroundColor: "var(--panel)" }}
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-sm font-extrabold">Connect a public GitHub repository</span>
              <span className="font-mono-tabular text-xs" style={{ color: "var(--mute)" }}>
                Leave blank to run the 6-domain demo suite
              </span>
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="url"
                value={repoUrlInput}
                onChange={(e) => setRepoUrlInput(e.target.value)}
                placeholder="https://github.com/owner/typescript-library"
                aria-label="Public GitHub repository URL"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !isStartingRun) void handleSubmitConnect();
                }}
                className="flex-1 min-h-[44px] px-3.5 rounded-lg border font-mono-tabular text-xs outline-none"
                style={{
                  borderColor: "var(--line)",
                  backgroundColor: "var(--bg)",
                  color: "var(--ink)",
                }}
              />
              <button
                type="button"
                disabled={isStartingRun}
                onClick={() => void handleSubmitConnect()}
                className="dg-btn shrink-0"
              >
                {repoUrlInput.trim() ? "Investigate repo" : "Run demo suite"}
              </button>
            </div>
            {connectError && (
              <p role="alert" className="text-xs font-semibold" style={{ color: "var(--red-ink)" }}>
                {connectError}
              </p>
            )}
          </div>
        </Disclosure>

        {/* SIGNATURE HERO OBJECT: Twin Lab Behavioural Comparison Diagram */}
        <section className="dg-chamber" aria-label="Twin Lab behavioural comparison">
          <div
            key={comparisonKey}
            className="dg-scan"
            style={{ backgroundColor: meta.dotColor }}
            aria-hidden="true"
          />

          {/* Top 6-domain module selector bar */}
          <div
            className="px-4 sm:px-5 py-2.5 border-b flex flex-col lg:flex-row lg:items-center justify-between gap-2.5"
            style={{ borderColor: "var(--line)", backgroundColor: "var(--panel)" }}
          >
            <motion.div layoutScroll
              role="tablist"
              aria-label="Investigated modules"
              className="flex items-center gap-1 overflow-x-auto max-w-full [scrollbar-width:none]"
            >
              {orderedModules.map((mod) => {
                const active = mod.moduleId === activeMod.moduleId;
                const mMeta = getModuleVerdictMeta(mod);
                const shortBase = shortFileName(mod.moduleId).replace(/\.ts$/, "");
                return (
                  <button
                    key={mod.moduleId}
                    ref={active ? activeTabRef : undefined}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => onSelectModuleId(mod.moduleId)}
                    tabIndex={active ? 0 : -1}
                    onKeyDown={(e) => {
                      const tabs = Array.from(e.currentTarget.parentElement!.querySelectorAll("button"));
                      const index = tabs.indexOf(e.currentTarget);
                      const next = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 }[e.key];
                      if (next === undefined) return;
                      e.preventDefault();
                      const tab = tabs[(next + tabs.length) % tabs.length];
                      tab.focus({ preventScroll: true });
                      tab.click();
                    }}
                    className="shrink-0 min-h-[36px] px-2.5 rounded-lg font-mono-tabular text-xs inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    style={{
                      color: active ? "var(--ink)" : "var(--mute)",
                      fontWeight: active ? 600 : 500,
                      border: "0.8px solid transparent",
                    }}
                  >
                    {active && <Indicator id="active-module" />}
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: mMeta.dotColor }}
                      aria-hidden="true"
                    />
                    <span>{shortBase}</span>
                  </button>
                );
              })}
            </motion.div>

            <div className="flex items-center justify-between lg:justify-end gap-2 shrink-0">
              <span
                className="inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-full"
                style={{
                  color: checkpoint.isSampleFixture ? "var(--amber)" : "var(--green-ink)",
                  backgroundColor: checkpoint.isSampleFixture
                    ? "var(--amber-bg)"
                    : "var(--green-bg)",
                }}
              >
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{
                    backgroundColor: checkpoint.isSampleFixture ? "var(--amber)" : "var(--green)",
                  }}
                />
                {checkpoint.isSampleFixture
                  ? "Sample run"
                  : isRunning
                    ? "Live run"
                    : "Verified run"}
              </span>

              <button
                type="button"
                onClick={() => setVeilSealed((v) => !v)}
                aria-expanded={!veilSealed}
                className="dg-btn dg-btn-ghost dg-btn-sm"
              >
                {veilSealed ? <UnlockIcon /> : <LockIcon />}
                <span>{veilSealed ? "Inspect code" : "Hide code"}</span>
              </button>
            </div>
          </div>

          {/* Core Behavioural Comparison Body */}
          <div className="p-5 sm:p-7 space-y-5">
            {/* Row 1: ORIGINAL vs CLEAN-ROOM SEAL vs AI TWIN test parity */}
            <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_168px_minmax(0,1fr)] gap-4 items-center">
              <div
                className="p-4 rounded-xl border flex items-center justify-between gap-3"
                style={{ borderColor: "var(--rule)", backgroundColor: "var(--bg)" }}
              >
                <div className="min-w-0">
                  <div className="text-xs font-extrabold uppercase tracking-wider" style={{ color: "var(--mute)" }}>
                    Original
                  </div>
                  <div className="font-mono-tabular text-sm font-semibold truncate mt-0.5">
                    <span className="hidden sm:inline">{activeMod.moduleId}</span>
                    <span className="sm:hidden">{shortFileName(activeMod.moduleId)}</span>
                  </div>
                </div>
                <span className="dg-pill dg-pill-verified shrink-0">{origTestBadge}</span>
              </div>

              {/* Center Clean-Room Seal + Canary gauge */}
              <div className="flex flex-row md:flex-col items-center justify-between md:justify-center gap-2 px-2">
                <span
                  key={comparisonKey}
                  className="dg-stamp dg-seal"
                  style={{
                    borderColor: "var(--ink)",
                    color: "var(--ink)",
                    backgroundColor: "var(--bg)",
                  }}
                >
                  <LockIcon />
                  <span>BLIND SEAL</span>
                </span>
                <div className="w-[128px] md:w-full space-y-1">
                  <div className="flex justify-between font-mono-tabular text-[11.5px]">
                    <span style={{ color: "var(--mute)" }}>Canary</span>
                    <span style={{ color: isContaminated ? "var(--red-ink)" : "var(--ink)" }}>
                      {canaryScore.toFixed(2)}
                    </span>
                  </div>
                  <div
                    className="relative h-1.5 rounded-full overflow-hidden"
                    style={{ backgroundColor: "var(--line-soft)" }}
                  >
                    <div
                      key={comparisonKey}
                      className="dg-meter h-full rounded-full"
                      style={{
                        width: `${canaryPct}%`,
                        backgroundColor: isContaminated ? "var(--red)" : "var(--ink)",
                      }}
                    />
                    <div
                      className="absolute top-0 bottom-0 left-[80%] w-[1.5px]"
                      style={{ backgroundColor: "var(--red)" }}
                    />
                  </div>
                </div>
              </div>

              <div
                className="p-4 rounded-xl border flex items-center justify-between gap-3"
                style={{ borderColor: "var(--rule)", backgroundColor: "var(--bg)" }}
              >
                <div className="min-w-0">
                  <div className="text-xs font-extrabold uppercase tracking-wider" style={{ color: "var(--mute)" }}>
                    AI Twin
                  </div>
                  <div className="font-mono-tabular text-sm font-semibold truncate mt-0.5">
                    {activeMod.domainLabel || "Clean-room build"}
                  </div>
                </div>
                <span
                  className={`dg-pill shrink-0 ${activeMod.outcome === "brittle" ? "dg-pill-neutral" : "dg-pill-verified"}`}
                >
                  {twinTestBadge}
                </span>
              </div>
            </div>

            {/* Row 2: SHARED TEST INPUT BRIDGE (Interactive live probe!) */}
            <div
              className="dg-input-panel rounded-xl border px-4 py-3.5 space-y-2.5"
              style={{ borderColor: "var(--line)", backgroundColor: "var(--panel)" }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono-tabular text-xs font-semibold" style={{ color: "var(--mute)" }}>
                  Shared test input · {fnName}
                </span>
                <span className="font-mono-tabular text-xs" style={{ color: "var(--mute)" }}>
                  TZ=UTC · LC_ALL=C
                </span>
              </div>

              <div className="dg-input-actions flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={customArgsInput}
                  readOnly={isEvaluating}
                  onChange={(e) => setCustomArgsInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void handleRunCustomEval();
                  }}
                  aria-label="Shared test input JSON arguments"
                  className="flex-1 min-h-[40px] px-3 rounded-lg border font-mono-tabular text-sm font-semibold outline-none"
                  style={{
                    borderColor: "var(--line)",
                    backgroundColor: "var(--bg)",
                    color: "var(--ink)",
                  }}
                />
                <button
                  type="button"
                  disabled={isEvaluating}
                  onClick={() => void handleRunCustomEval()}
                  className="dg-btn dg-btn-ghost dg-btn-sm shrink-0"
                >
                  {isEvaluating ? <span className="dg-spin" aria-hidden="true" /> : <PlayIcon />}
                  <span>{isEvaluating ? "Running" : "Test input"}</span>
                </button>
                {liveEval && (
                  <button
                    type="button"
                    disabled={isEvaluating}
                    onClick={() => {
                      setLiveEval(null);
                      setEvalError(null);
                      setCustomArgsInput(activeMod.divergingInput?.argsJson || '["2025-02-29"]');
                    }}
                    className="dg-btn dg-btn-ghost dg-btn-sm shrink-0"
                  >
                    Reset
                  </button>
                )}
              </div>
              {evalError && (
                <p role="alert" className="text-xs font-semibold" style={{ color: "var(--red-ink)" }}>
                  {evalError}
                </p>
              )}
            </div>

            {/* Row 3: SIDE-BY-SIDE COMPETING OUTPUTS */}
            <div ref={resultsRef} aria-live="polite" aria-atomic="true" aria-busy={isEvaluating}
              className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div
                key={`orig-${comparisonKey}-${origOutput}`}
                className="dg-result p-5 rounded-xl border space-y-1.5 min-w-0"
                style={{ borderColor: "var(--rule)", backgroundColor: "var(--bg)" }}
              >
                <div className="font-mono-tabular text-xs" style={{ color: "var(--mute)" }}>
                  Original returned
                </div>
                <div className="font-mono-tabular text-xl sm:text-2xl font-semibold break-words [overflow-wrap:anywhere]">
                  {origOutput}
                </div>
              </div>

              <div
                key={`twin-${comparisonKey}-${twinOutput}`}
                data-disagreed={hasDiscrepancy}
                className="dg-result dg-twin p-5 rounded-xl border space-y-1.5 min-w-0"
                style={{
                  borderColor: hasDiscrepancy ? meta.dotColor : "var(--rule)",
                  backgroundColor: hasDiscrepancy ? meta.bgTint : "var(--bg)",
                }}
              >
                <div
                  className="flex flex-wrap items-center justify-between gap-2 font-mono-tabular text-xs"
                  style={{ color: hasDiscrepancy ? meta.inkColor : "var(--mute)" }}
                >
                  <span>AI Twin returned</span>
                  {activeMod.divergingInput?.twin2Result !== undefined && !liveEval && (
                    <span className="shrink-0">
                      {activeMod.divergingInput.isOfflineDeterministic
                        ? "Offline demo fixture"
                        : activeMod.divergingInput.twin2Independent === false
                          ? "Twin 2 identical"
                          : activeMod.outcome === "suspected-bug"
                            ? "2nd Twin concurred"
                            : activeMod.divergingInput.twin2AgreedWithOriginal
                              ? "2nd Twin matched Original"
                              : "2nd Twin differed"}
                    </span>
                  )}
                </div>
                <div
                  className="font-mono-tabular text-xl sm:text-2xl font-semibold break-words [overflow-wrap:anywhere]"
                  style={{ color: hasDiscrepancy ? meta.inkColor : "var(--ink)" }}
                >
                  {twinOutput}
                </div>
              </div>
            </div>

            {/* Optional unveiled code comparison (off by default to keep hero focused!) */}
            <Disclosure open={!veilSealed}>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                <div className="space-y-1.5 min-w-0">
                  <div className="font-mono-tabular text-xs" style={{ color: "var(--mute)" }}>
                    Original source (hidden from AI Twin)
                  </div>
                  <pre className="dg-code max-h-[210px]">
                    <code>{activeMod.originalCodeSnippet || "// Source not captured"}</code>
                  </pre>
                </div>
                <div className="space-y-1.5 min-w-0">
                  <div className="font-mono-tabular text-xs" style={{ color: "var(--mute)" }}>
                    AI Twin implementation (built from .d.ts + tests)
                  </div>
                  <pre className="dg-code max-h-[210px]">
                    <code>{activeMod.twinCodeSnippet || "// Twin excluded or pending"}</code>
                  </pre>
                </div>
              </div>
            </Disclosure>

            {/* Row 4: DISCREPANCY VERDICT CONVERGENCE BAR */}
            <div
              className="pt-4 border-t flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              style={{ borderColor: "var(--rule)" }}
            >
              <div key={comparisonKey} className="dg-verdict space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="dg-stamp"
                    style={{
                      borderColor: hasDiscrepancy ? meta.dotColor : "var(--green)",
                      color: hasDiscrepancy ? meta.inkColor : "var(--green-ink)",
                      backgroundColor: hasDiscrepancy ? meta.bgTint : "var(--green-bg)",
                    }}
                  >
                    {hasDiscrepancy ? "DISCREPANCY FOUND" : "BEHAVIOUR MATCHED"}
                  </span>
                  {liveEval ? (
                    <span
                      className={
                        liveEval.disagreed ? meta.pillClass : "dg-pill dg-pill-verified"
                      }
                    >
                      {liveEval.disagreed ? "Custom input diverged" : "Custom input matched"}
                    </span>
                  ) : (
                    <>
                      <span className={meta.pillClass}>{meta.label}</span>
                      {activeMod.killingProof?.passesIntended &&
                        activeMod.killingProof?.killsRival && (
                          <span className="dg-pill dg-pill-verified">
                            <CheckIcon className="w-3 h-3" />
                            <span>Kills rival</span>
                          </span>
                        )}
                    </>
                  )}
                </div>
                <p className="text-sm leading-snug" style={{ color: "var(--ink-2)" }}>
                  {liveEval
                    ? liveEval.disagreed
                      ? `Both implementations passed existing tests, yet diverged on ${displayedArgs}.`
                      : `Original and AI Twin produced identical outputs on ${displayedArgs}.`
                    : sanitizeUiCopy(
                        activeMod.evidenceVerdict?.headline ||
                          activeMod.notes ||
                          "Both implementations passed all existing tests on this module."
                      )}
                </p>
              </div>

              <button
                type="button"
                onClick={() => onInvestigateCase(activeMod.moduleId)}
                className="dg-btn shrink-0"
              >
                Investigate case
              </button>
            </div>
          </div>
        </section>
      </section>

      {/* Below the fold: 4-cell Shared-Hairline Investigation Scorecard */}
      <Reveal aria-label="Investigation health summary" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="dg-section-title">Test suite integrity</h2>
          <span className="font-mono-tabular text-xs" style={{ color: "var(--mute)" }}>
            {checkpoint.repoName} ·{" "}
            {orderedModules.find((m) => m.modelUsed)?.modelUsed || checkpoint.driver.primary}
            {checkpoint.omegaProofReceipt
              ? ` · Omega ${checkpoint.omegaProofReceipt.fingerprint.slice(0, 10)}`
              : ""}
          </span>
        </div>

        <div className="dg-score">
          <div>
            <span className="text-xs font-semibold" style={{ color: "var(--mute)" }}>
              Existing tests passed
            </span>
            <b className="num-tabular text-2xl sm:text-[28px] font-extrabold">
              {summary.totalExistingTestsTotal > 0
                ? `${summary.totalExistingTestsPassed}/${summary.totalExistingTestsTotal}`
                : `${summary.totalAudited} modules`}
            </b>
          </div>
          <div>
            <span className="text-xs font-semibold" style={{ color: "var(--mute)" }}>
              Suspected bugs
            </span>
            <b
              className="num-tabular text-2xl sm:text-[28px] font-extrabold"
              style={{ color: summary.suspectedBugCount > 0 ? "var(--red-ink)" : "var(--ink)" }}
            >
              {summary.suspectedBugCount}
            </b>
          </div>
          <div>
            <span className="text-xs font-semibold" style={{ color: "var(--mute)" }}>
              Ambiguous or missing
            </span>
            <b
              className="num-tabular text-2xl sm:text-[28px] font-extrabold"
              style={{ color: summary.specGapCount > 0 ? "var(--amber)" : "var(--ink)" }}
            >
              {summary.specGapCount}
            </b>
          </div>
          <div>
            <span className="text-xs font-semibold" style={{ color: "var(--mute)" }}>
              Discriminating tests
            </span>
            <b
              className="num-tabular text-2xl sm:text-[28px] font-extrabold"
              style={{ color: "var(--green-ink)" }}
            >
              {summary.discriminatingTestsVerified}
            </b>
          </div>
        </div>
      </Reveal>
    </div>
  );
}
