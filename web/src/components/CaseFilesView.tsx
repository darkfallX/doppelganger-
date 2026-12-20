import { useLayoutEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { Indicator, Reveal, settle } from "./Transitions.js";
import { CheckIcon, ChevronLeftIcon, CopyIcon, LockIcon, UnlockIcon } from "./Icons.js";
import {
  getModuleVerdictMeta,
  sanitizeUiCopy,
  shortFileName,
  type CaseFilterGroup,
} from "../lib/verdicts.js";
import type { HeadlineSummary, ModuleCheckpoint, ShiftCheckpoint } from "../types.js";

interface CaseFilesViewProps {
  checkpoint: ShiftCheckpoint;
  summary: HeadlineSummary;
  inspectedModuleId: string | null;
  onInspectModule: (moduleId: string | null) => void;
  onApplyDecision: (
    moduleId: string,
    choice: "original" | "twin" | "bug"
  ) => Promise<void>;
  isStaticMode: boolean;
}

export function CaseFilesView({
  checkpoint,
  summary,
  inspectedModuleId,
  onInspectModule,
  onApplyDecision,
  isStaticMode,
}: CaseFilesViewProps) {
  const [filter, setFilter] = useState<CaseFilterGroup>("all");
  const [veilSealed, setVeilSealed] = useState(false);
  const [copiedTest, setCopiedTest] = useState(false);
  const [decidingChoice, setDecidingChoice] = useState<"original" | "twin" | "bug" | null>(null);
  const [decisionError, setDecisionError] = useState<string | null>(null);

  const orderedModules: ModuleCheckpoint[] = checkpoint.moduleQueue
    .map((id) => checkpoint.modules[id])
    .filter((m): m is ModuleCheckpoint => Boolean(m));

  const activeCase = inspectedModuleId ? checkpoint.modules[inspectedModuleId] : undefined;
  const title = useRef<HTMLHeadingElement>(null);
  const returnTo = useRef<string | null>(null);

  useLayoutEffect(() => {
    setDecisionError(null);
    setCopiedTest(false);
    if (inspectedModuleId) {
      window.scrollTo({ top: 0, behavior: "instant" });
      title.current?.focus({ preventScroll: true });
    } else if (returnTo.current) {
      document.getElementById(returnTo.current)?.focus();
      returnTo.current = null;
    }
  }, [inspectedModuleId]);

  const copyTest = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedTest(true);
      setTimeout(() => setCopiedTest(false), 1600);
    } catch {
      setCopiedTest(false);
    }
  };

  const triggerDecision = async (choice: "original" | "twin" | "bug") => {
    if (!activeCase) return;
    setDecisionError(null);
    if (isStaticMode) {
      setDecisionError("Live decision synthesis requires local server mode (`npm run server`).");
      return;
    }
    setDecidingChoice(choice);
    try {
      await onApplyDecision(activeCase.moduleId, choice);
    } catch (err) {
      setDecisionError(err instanceof Error ? err.message : "Could not record decision");
    } finally {
      setDecidingChoice(null);
    }
  };

  if (activeCase) {
    const meta = getModuleVerdictMeta(activeCase);
    const canary = activeCase.contaminationScore ?? 0;
    const canaryPct = Math.min(100, Math.round(canary * 100));
    const killing = activeCase.killingProof;

    return (
      <section key={activeCase.moduleId} className="dg-case pt-8 space-y-6" aria-label={`Case file for ${activeCase.moduleId}`}>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => onInspectModule(null)}
              className="inline-flex items-center gap-1.5 font-mono-tabular text-xs cursor-pointer hover:underline"
              style={{ color: "var(--mute)" }}
            >
              <ChevronLeftIcon />
              <span>All case files</span>
            </button>
            <div className="flex flex-wrap items-baseline gap-3">
              <h1 ref={title} tabIndex={-1} className="break-all dg-page-title font-mono-tabular">{activeCase.moduleId}</h1>
              {activeCase.domainLabel && (
                <span className="text-xs font-bold" style={{ color: "var(--mute)" }}>
                  {activeCase.domainLabel}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setVeilSealed((v) => !v)}
              className="dg-btn dg-btn-ghost dg-btn-sm"
            >
              {veilSealed ? <UnlockIcon /> : <LockIcon />}
              <span>{veilSealed ? "Show original" : "Seal original"}</span>
            </button>
            <span className={meta.pillClass}>{meta.label}</span>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_312px] gap-7 items-start">
          {/* Left Investigation Sheet + Embedded Test Workshop */}
          <div className="space-y-6 min-w-0">
            <div
              className="rounded-xl border overflow-hidden"
              style={{ borderColor: "var(--line)", backgroundColor: "var(--paper)" }}
            >
              {activeCase.divergingInput && (
                <div className="border-b" style={{ borderColor: "var(--rule)" }}>
                  <div
                    className="px-5 py-3 border-b flex flex-wrap items-center justify-between gap-2 font-mono-tabular text-xs"
                    style={{ borderColor: "var(--rule)", backgroundColor: "var(--panel)" }}
                  >
                    <span className="font-semibold break-all">
                      {activeCase.divergingInput.functionName || activeCase.displayName}(
                      {activeCase.divergingInput.argsJson})
                    </span>
                    <span style={{ color: "var(--mute)" }}>
                      TZ={activeCase.divergingInput.tzUsed} · LC_ALL=
                      {activeCase.divergingInput.localeUsed}
                    </span>
                  </div>

                  <div
                    className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x"
                    style={{ borderColor: "var(--rule)" }}
                  >
                    <div className="p-4 sm:p-5 space-y-1 min-w-0">
                      <div className="font-mono-tabular text-xs" style={{ color: "var(--mute)" }}>
                        Original output
                      </div>
                      <div className="font-mono-tabular text-base sm:text-lg font-semibold break-words [overflow-wrap:anywhere]">
                        {activeCase.divergingInput.originalResult}
                      </div>
                    </div>
                    <div
                      className="p-4 sm:p-5 space-y-1 min-w-0"
                      style={{ backgroundColor: meta.bgTint, borderColor: "var(--rule)" }}
                    >
                      <div className="font-mono-tabular text-xs" style={{ color: meta.inkColor }}>
                        AI Twin 1 output
                      </div>
                      <div
                        className="font-mono-tabular text-base sm:text-lg font-semibold break-words [overflow-wrap:anywhere]"
                        style={{ color: meta.inkColor }}
                      >
                        {activeCase.divergingInput.twin1Result}
                      </div>
                    </div>
                    <div className="p-4 sm:p-5 space-y-1 min-w-0" style={{ borderColor: "var(--rule)" }}>
                      <div className="font-mono-tabular text-xs" style={{ color: "var(--mute)" }}>
                        {activeCase.divergingInput.isOfflineDeterministic
                          ? "Offline demo Twin 2"
                          : activeCase.divergingInput.twin2Independent === false
                            ? "Twin 2 (identical code)"
                            : "Independent Twin 2"}
                      </div>
                      <div className="font-mono-tabular text-base sm:text-lg font-semibold break-words [overflow-wrap:anywhere]">
                        {activeCase.divergingInput.twin2Result ?? "Not needed"}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Evidence-Based AI Verdict */}
              <div className="p-5 sm:p-6 space-y-5">
                <div
                  className="p-4 rounded-xl border space-y-2"
                  style={{ borderColor: "var(--rule)", backgroundColor: "var(--bg)" }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono-tabular text-xs font-semibold" style={{ color: "var(--mute)" }}>
                      AI evidence & reasoning
                    </span>
                    {activeCase.evidenceVerdict && (
                      <span className="font-mono-tabular text-xs" style={{ color: "var(--mute)" }}>
                        Confidence {Math.round(activeCase.evidenceVerdict.confidence * 100)}%
                      </span>
                    )}
                  </div>
                  <h2 className="text-base font-extrabold">
                    {sanitizeUiCopy(
                      activeCase.evidenceVerdict?.headline ||
                        activeCase.notes ||
                        "Behavioural verification summary"
                    )}
                  </h2>
                  <p className="text-sm leading-relaxed" style={{ color: "var(--ink-2)" }}>
                    {sanitizeUiCopy(
                      activeCase.evidenceVerdict?.reasoning ||
                        activeCase.notes ||
                        "Original and blind twin matched across all generated inputs."
                    )}
                  </p>
                </div>

                {/* Human-in-the-Loop Decision Bar */}
                {activeCase.divergingInput && (
                  <div
                    className="p-4 rounded-xl border space-y-3"
                    style={{ borderColor: "var(--line)", backgroundColor: "var(--panel)" }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-extrabold">
                        Select intended behaviour
                      </span>
                      {activeCase.humanDecision && (
                        <span role="status" key={activeCase.humanDecision.choice} className="dg-confirm dg-pill dg-pill-verified">
                          Locked: {activeCase.humanDecision.choice}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={decidingChoice !== null}
                        onClick={() => void triggerDecision("original")}
                          aria-pressed={activeCase.humanDecision?.choice === "original"}
                        className={`dg-btn dg-btn-sm ${activeCase.humanDecision?.choice === "original" ? "" : "dg-btn-ghost"}`}
                      >
                        {decidingChoice === "original" ? (
                          <span className="dg-spin" aria-hidden="true" />
                        ) : null}
                        <span>Original is intended</span>
                      </button>

                      <button
                        type="button"
                        disabled={decidingChoice !== null}
                        onClick={() => void triggerDecision("twin")}
                          aria-pressed={activeCase.humanDecision?.choice === "twin"}
                        className={`dg-btn dg-btn-sm ${activeCase.humanDecision?.choice === "twin" ? "" : "dg-btn-ghost"}`}
                      >
                        {decidingChoice === "twin" ? (
                          <span className="dg-spin" aria-hidden="true" />
                        ) : null}
                        <span>AI Twin is intended</span>
                      </button>

                      <button
                        type="button"
                        disabled={decidingChoice !== null}
                        onClick={() => void triggerDecision("bug")}
                          aria-pressed={activeCase.humanDecision?.choice === "bug"}
                        className={`dg-btn dg-btn-sm ${activeCase.humanDecision?.choice === "bug" ? "" : "dg-btn-ghost"}`}
                      >
                        {decidingChoice === "bug" ? (
                          <span className="dg-spin" aria-hidden="true" />
                        ) : null}
                        <span>Confirm bug (it.fails)</span>
                      </button>
                    </div>

                    {decisionError && (
                      <p role="alert" className="text-xs font-semibold" style={{ color: "var(--red-ink)" }}>
                        {decisionError}
                      </p>
                    )}
                  </div>
                )}

                {/* Code Comparison */}
                <Reveal as="div" className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1.5 min-w-0">
                    <div className="font-mono-tabular text-xs" style={{ color: "var(--mute)" }}>
                      Original source
                    </div>
                    {veilSealed ? (
                      <div
                        className="dg-veil-surface rounded-xl border p-6 text-center font-mono-tabular text-xs"
                        style={{ borderColor: "var(--rule)", color: "var(--mute)" }}
                      >
                        Sealed from AI Twin during generation
                      </div>
                    ) : (
                      <pre className="dg-fade dg-code max-h-[240px]">
                        <code>{activeCase.originalCodeSnippet || "// Not captured"}</code>
                      </pre>
                    )}
                  </div>

                  <div className="space-y-1.5 min-w-0">
                    <div className="font-mono-tabular text-xs" style={{ color: "var(--mute)" }}>
                      AI Twin implementation
                    </div>
                    <pre className="dg-code max-h-[240px]">
                      <code>{activeCase.twinCodeSnippet || "// Excluded or not generated"}</code>
                    </pre>
                  </div>
                </Reveal>

                {activeCase.sealedStubSnippet && (
                  <details className="border-t pt-4" style={{ borderColor: "var(--rule)" }}>
                    <summary
                      className="cursor-pointer font-mono-tabular text-xs font-semibold"
                      style={{ color: "var(--mute)" }}
                    >
                      Inspect sealed .d.ts interface visible to AI Twin
                    </summary>
                    <pre className="dg-code mt-3">
                      <code>{activeCase.sealedStubSnippet}</code>
                    </pre>
                  </details>
                )}
              </div>
            </div>

            {/* Embedded Test Workshop: Generated Test + Differential Killing Proof */}
            {activeCase.generatedTestCode && (
              <Reveal
                aria-label="Test Workshop verification"
                className="rounded-xl border overflow-hidden"
                style={{ borderColor: "var(--line)", backgroundColor: "var(--bg)" }}
              >
                <div
                  className="px-5 py-3.5 border-b flex flex-wrap items-center justify-between gap-3"
                  style={{ borderColor: "var(--line-soft)", backgroundColor: "var(--panel)" }}
                >
                  <div className="space-y-0.5">
                    <div className="text-sm font-extrabold">Test workshop</div>
                    <div className="font-mono-tabular text-xs" style={{ color: "var(--mute)" }}>
                      {activeCase.generatedTestPath || "Additive Vitest artifact"}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void copyTest(activeCase.generatedTestCode!)}
                    className="dg-btn dg-btn-ghost dg-btn-sm"
                    aria-live="polite"
                    data-copied={copiedTest}
                  >
                    {copiedTest ? <CheckIcon /> : <CopyIcon />}
                    <span>{copiedTest ? "Copied test" : "Copy test"}</span>
                  </button>
                </div>

                {/* Differential Killing Proof Stamp Bar */}
                {killing && (
                  <div
                    className="px-5 py-3 border-b flex flex-wrap items-center justify-between gap-3"
                    style={{ borderColor: "var(--line-soft)" }}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`dg-pill ${killing.passesIntended ? "dg-pill-verified" : "dg-pill-bug"}`}
                      >
                        Passes {killing.intendedTarget}
                      </span>
                      <span
                        className={`dg-pill ${killing.killsRival ? "dg-pill-verified" : "dg-pill-gap"}`}
                      >
                        {killing.killsRival
                          ? `Kills ${killing.rivalTarget}`
                          : `${killing.rivalTarget} survived`}
                      </span>
                    </div>
                    <span className="font-mono-tabular text-xs" style={{ color: "var(--mute)" }}>
                      Differential killing proof
                    </span>
                  </div>
                )}

                <div className="p-5">
                  <pre className="dg-code">
                    <code>{activeCase.generatedTestCode}</code>
                  </pre>
                </div>
              </Reveal>
            )}
          </div>

          {/* Right Sticky Record Sidebar */}
          <aside className="lg:sticky lg:top-[80px] space-y-4">
            <div className="dg-list">
              <div
                className="px-4 py-3 border-b text-sm font-extrabold"
                style={{ borderColor: "var(--line-soft)" }}
              >
                Case record
              </div>
              <dl className="grid grid-cols-[auto_1fr] m-0 text-xs">
                {[
                  ["Verdict", meta.label],
                  ["Domain", activeCase.domainLabel || "Core logic"],
                  [
                    "Original tests",
                    activeCase.existingTestsTotal
                      ? `${activeCase.existingTestsPassed ?? 0}/${activeCase.existingTestsTotal} passed`
                      : "Unmeasured",
                  ],
                  [
                    "AI Twin tests",
                    activeCase.twinTestsTotal
                      ? `${activeCase.twinTestsPassed ?? 0}/${activeCase.twinTestsTotal} passed`
                      : activeCase.outcome === "brittle"
                        ? "Failed"
                        : "Unmeasured",
                  ],
                  ["Canary", `${canary.toFixed(2)} / 0.80`],
                  ["Seed", String(activeCase.fastCheckSeed)],
                  ...(activeCase.driverUsed ? [["Driver", activeCase.driverUsed]] : []),
                  ...(activeCase.tirionSessionId
                    ? [["Tirion session", activeCase.tirionSessionId.slice(0, 14)]]
                    : []),
                  ...(activeCase.omegaReceiptFingerprint
                    ? [["Omega SHA-256", activeCase.omegaReceiptFingerprint.slice(0, 12)]]
                    : []),
                  [
                    "Source edits",
                    checkpoint.sourceManifestBefore && checkpoint.sourceManifestAfter
                      ? checkpoint.sourceManifestBefore.manifestSha256 ===
                          checkpoint.sourceManifestAfter.manifestSha256 &&
                        checkpoint.sourceManifestAfter.modifiedFiles.length === 0
                        ? `0 (${checkpoint.sourceManifestBefore.manifestSha256.slice(0, 8)})`
                        : `${checkpoint.sourceManifestAfter.modifiedFiles.length} MODIFIED`
                      : "0",
                  ],
                ].map(([label, val], idx) => (
                  <div key={label} className="contents">
                    <dt
                      className="px-4 py-2.5"
                      style={{
                        color: "var(--mute)",
                        borderTop: idx === 0 ? "none" : "0.8px solid var(--line-soft)",
                      }}
                    >
                      {label}
                    </dt>
                    <dd
                      className="px-4 py-2.5 m-0 text-right font-mono-tabular truncate"
                      style={{
                        color: label === "Source edits" ? "var(--green-ink)" : "var(--ink)",
                        borderTop: idx === 0 ? "none" : "0.8px solid var(--line-soft)",
                      }}
                    >
                      {val}
                    </dd>
                  </div>
                ))}
              </dl>

              <div className="px-4 py-3 border-t space-y-1.5" style={{ borderColor: "var(--line-soft)" }}>
                <div className="flex justify-between font-mono-tabular text-xs">
                  <span style={{ color: "var(--mute)" }}>Canary ceiling</span>
                  <span style={{ color: canary > 0.8 ? "var(--red-ink)" : "var(--ink)" }}>
                    {canary.toFixed(2)}
                  </span>
                </div>
                <div
                  className="relative h-1.5 rounded-full overflow-hidden"
                  style={{ backgroundColor: "var(--line-soft)" }}
                >
                  <div
                    className="dg-meter h-full rounded-full"
                    style={{
                      width: `${canaryPct}%`,
                      backgroundColor: canary > 0.8 ? "var(--red)" : "var(--ink)",
                    }}
                  />
                  <div
                    className="absolute top-0 bottom-0 left-[80%] w-[2px]"
                    style={{ backgroundColor: "var(--red)" }}
                  />
                </div>
              </div>
            </div>

            <div className="dg-list">
              <div
                className="px-4 py-3 border-b text-xs font-bold"
                style={{ borderColor: "var(--line-soft)", color: "var(--mute)" }}
              >
                Switch case
              </div>
              <div className="p-2.5 flex flex-wrap gap-1.5">
                {orderedModules.map((item) => {
                  const active = item.moduleId === activeCase.moduleId;
                  return (
                    <button
                      key={item.moduleId}
                      type="button"
                      onClick={() => onInspectModule(item.moduleId)}
                      className={`dg-btn dg-btn-sm font-mono-tabular ${active ? "" : "dg-btn-ghost"}`}
                    >
                      {shortFileName(item.moduleId).replace(".ts", "")}
                    </button>
                  );
                })}
              </div>
            </div>
          </aside>
        </div>
      </section>
    );
  }

  const filtered = orderedModules.filter((m) => {
    if (filter === "all") return true;
    return getModuleVerdictMeta(m).filterGroup === filter;
  });

  return (
    <section className="dg-page pt-8 space-y-6" aria-label="Case files">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="dg-page-title">Case files</h1>
          <p className="text-sm" style={{ color: "var(--mute)" }}>
            Inspect behavioural disagreements, weigh AI evidence, and turn decisions into verified tests.
          </p>
        </div>
        <span className="font-mono-tabular text-xs" style={{ color: "var(--mute)" }}>
          {summary.discriminatingTestsVerified} discriminating tests verified
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="dg-seg" role="group" aria-label="Filter case files">
          {(
            [
              ["all", "All"],
              ["bug", "Suspected bug"],
              ["ambiguous", "Ambiguous"],
              ["missing", "Missing protection"],
              ["verified", "Verified"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={filter === key}
              onClick={() => setFilter(key)}
            >
              {filter === key && <Indicator id="case-filter" />}
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="dg-list dg-cases">
        {filtered.length === 0 ? (
          <div role="status" className="dg-fade px-6 py-10 text-center text-sm" style={{ color: "var(--mute)" }}>
            No cases match this verdict filter.
          </div>
        ) : (
          filtered.map((mod, idx) => {
            const meta = getModuleVerdictMeta(mod);
            const canary = mod.contaminationScore ?? 0;
            const pct = Math.min(100, Math.round(canary * 100));
            return (
              <motion.button
                layout="position"
                layoutDependency={filter}
                transition={settle}
                id={`case-${mod.moduleId}`}
                key={mod.moduleId}
                type="button"
                onClick={(event) => {
                  returnTo.current = event.currentTarget.id;
                  onInspectModule(mod.moduleId);
                }}
                className="w-full text-left px-4 sm:px-5 py-4 grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1fr)_130px_124px_168px] items-center gap-4 cursor-pointer transition-colors hover:bg-[var(--hover)]"
                style={{
                  borderTop: idx === 0 ? "none" : "0.8px solid var(--line-soft)",
                }}
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="break-all font-mono-tabular text-sm font-semibold">
                      {mod.moduleId}
                    </span>
                    {mod.domainLabel && (
                      <span className="text-xs font-semibold" style={{ color: "var(--mute)" }}>
                        {mod.domainLabel}
                      </span>
                    )}
                  </div>
                  <div className="text-xs leading-snug" style={{ color: "var(--mute)" }}>
                    {sanitizeUiCopy(
                      mod.evidenceVerdict?.headline ||
                        mod.notes ||
                        "Behaviour matched across fuzz budget."
                    )}
                  </div>
                </div>

                <div className="hidden md:block space-y-1">
                  <div
                    className="relative h-1.5 rounded-full overflow-hidden"
                    style={{ backgroundColor: "var(--line-soft)" }}
                  >
                    <div
                      className="dg-meter h-full rounded-full"
                      style={{
                        width: `${pct}%`,
                        backgroundColor: canary > 0.8 ? "var(--red)" : "var(--ink)",
                      }}
                    />
                    <div
                      className="absolute top-0 bottom-0 left-[80%] w-[1.5px]"
                      style={{ backgroundColor: "var(--red)" }}
                    />
                  </div>
                  <div className="font-mono-tabular text-xs" style={{ color: "var(--mute)" }}>
                    canary {canary.toFixed(2)}
                  </div>
                </div>

                <div
                  className="hidden md:block text-right font-mono-tabular text-xs"
                  style={{ color: "var(--mute)" }}
                >
                  {mod.killingProof?.passesIntended && mod.killingProof?.killsRival
                    ? "Kills rival"
                    : mod.existingTestsTotal
                      ? `${mod.existingTestsPassed ?? 0}/${mod.existingTestsTotal} passed`
                      : `${mod.fuzzIterationsCompleted} runs`}
                </div>

                <div className="flex justify-end">
                  <span className={meta.pillClass}>{meta.label}</span>
                </div>
              </motion.button>
            );
          })
        )}
      </div>
    </section>
  );
}
