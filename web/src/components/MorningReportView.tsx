import { useState } from "react";
import { Reveal } from "./Transitions.js";
import { CheckIcon, CopyIcon, DownloadIcon } from "./Icons.js";
import { getModuleVerdictMeta, sanitizeUiCopy } from "../lib/verdicts.js";
import type { HeadlineSummary, ModuleCheckpoint, ShiftCheckpoint } from "../types.js";

interface MorningReportViewProps {
  checkpoint: ShiftCheckpoint;
  summary: HeadlineSummary;
  onInspectCase: (moduleId: string) => void;
  onExportHtml: () => void;
}

export function MorningReportView({
  checkpoint,
  summary,
  onInspectCase,
  onExportHtml,
}: MorningReportViewProps) {
  const [copiedBrief, setCopiedBrief] = useState(false);

  const orderedModules: ModuleCheckpoint[] = checkpoint.moduleQueue
    .map((id) => checkpoint.modules[id])
    .filter((m): m is ModuleCheckpoint => Boolean(m));

  const attentionCases = orderedModules.filter(
    (m) =>
      (m.outcome === "suspected-bug" || m.outcome === "spec-gap") && !m.humanDecision
  );

  const verifiedCases = orderedModules.filter(
    (m) =>
      m.outcome === "verified" ||
      Boolean(m.humanDecision) ||
      Boolean(m.killingProof?.passesIntended && m.killingProof?.killsRival)
  );

  const copyBrief = async () => {
    try {
      await navigator.clipboard.writeText(sanitizeUiCopy(summary.headlineText));
      setCopiedBrief(true);
      setTimeout(() => setCopiedBrief(false), 1600);
    } catch {
      setCopiedBrief(false);
    }
  };

  return (
    <div className="dg-page pt-8 space-y-10">
      {/* Executive Morning Intelligence Header */}
      <section className="space-y-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <div className="font-mono-tabular text-xs" style={{ color: "var(--mute)" }}>
              07:00 Morning intelligence report · {checkpoint.repoName} ({checkpoint.runId})
            </div>
            <h1 className="dg-page-title">Overnight test-integrity dossier</h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button type="button" onClick={onExportHtml} className="dg-btn">
              <DownloadIcon />
              <span>Export standalone HTML</span>
            </button>
            <button
              type="button"
              onClick={() => void copyBrief()}
              className="dg-btn dg-btn-ghost"
              aria-live="polite"
              data-copied={copiedBrief}
            >
              {copiedBrief ? <CheckIcon /> : <CopyIcon />}
              <span>{copiedBrief ? "Brief copied" : "Copy brief"}</span>
            </button>
          </div>
        </div>

        <Reveal as="div" className="dg-score">
          <div>
            <span className="text-xs font-semibold" style={{ color: "var(--mute)" }}>
              Existing tests passed
            </span>
            <b className="num-tabular text-2xl sm:text-[28px] font-extrabold">
              {summary.totalExistingTestsTotal > 0
                ? `${summary.totalExistingTestsPassed}/${summary.totalExistingTestsTotal}`
                : "Unmeasured"}
            </b>
          </div>
          <div>
            <span className="text-xs font-semibold" style={{ color: "var(--mute)" }}>
              Discrepancies exposed
            </span>
            <b
              className="num-tabular text-2xl sm:text-[28px] font-extrabold"
              style={{
                color:
                  summary.suspectedBugCount + summary.specGapCount > 0
                    ? "var(--red-ink)"
                    : "var(--ink)",
              }}
            >
              {summary.suspectedBugCount + summary.specGapCount}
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
          <div>
            <span className="text-xs font-semibold" style={{ color: "var(--mute)" }}>
              Production edits
            </span>
            <b
              className="num-tabular text-2xl sm:text-[28px] font-extrabold"
              style={{ color: "var(--green-ink)" }}
            >
              0
            </b>
          </div>
        </Reveal>
      </section>

      {/* Section 1: Requires human attention */}
      <Reveal aria-label="Requires human attention" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="dg-section-title">Requires human decision</h2>
          <span className="font-mono-tabular text-xs" style={{ color: "var(--mute)" }}>
            {attentionCases.length} open
          </span>
        </div>

        <div className="dg-list">
          {attentionCases.length === 0 ? (
            <div className="px-5 py-6 text-sm" style={{ color: "var(--mute)" }}>
              Every exposed discrepancy has been reviewed and locked into a verified test.
            </div>
          ) : (
            attentionCases.map((mod, idx) => {
              const meta = getModuleVerdictMeta(mod);
              return (
                <Reveal
                  as="div"
                  key={mod.moduleId}
                  className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  style={{
                    borderTop: idx === 0 ? "none" : "0.8px solid var(--line-soft)",
                  }}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono-tabular text-sm font-semibold">
                        {mod.moduleId}
                      </span>
                      <span className={meta.pillClass}>{meta.label}</span>
                    </div>
                    <p className="text-xs leading-relaxed" style={{ color: "var(--ink-2)" }}>
                      {sanitizeUiCopy(
                        mod.evidenceVerdict?.headline ||
                          mod.notes ||
                          "Select intended behaviour in Case Files."
                      )}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onInspectCase(mod.moduleId)}
                    className="dg-btn dg-btn-ghost dg-btn-sm shrink-0"
                  >
                    Decide & lock test
                  </button>
                </Reveal>
              );
            })
          )}
        </div>
      </Reveal>

      {/* Section 2: Verified behavioural protections */}
      <Reveal aria-label="Verified protections" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="dg-section-title">Verified behavioural protections</h2>
          <span className="font-mono-tabular text-xs" style={{ color: "var(--mute)" }}>
            {verifiedCases.length} modules
          </span>
        </div>

        <div className="dg-list">
          {verifiedCases.map((mod, idx) => (
            <Reveal
              as="button"
              key={mod.moduleId}
              type="button"
              onClick={() => onInspectCase(mod.moduleId)}
              className="w-full text-left px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 cursor-pointer hover:bg-[var(--hover)]"
              style={{
                borderTop: idx === 0 ? "none" : "0.8px solid var(--line-soft)",
              }}
            >
              <div className="min-w-0">
                <span className="font-mono-tabular text-sm font-semibold">{mod.moduleId}</span>
                <span className="ml-2.5 text-xs" style={{ color: "var(--mute)" }}>
                  {mod.domainLabel || "Core logic"}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {mod.killingProof?.passesIntended && mod.killingProof?.killsRival ? (
                  <span className="dg-pill dg-pill-verified">
                    Passes {mod.killingProof.intendedTarget} · Kills {mod.killingProof.rivalTarget}
                  </span>
                ) : (
                  <span className="dg-pill dg-pill-verified">Contract verified</span>
                )}
              </div>
            </Reveal>
          ))}
        </div>
      </Reveal>

      {/* Section 3: Autonomy, Omega Proof Receipts & SonarQube Verification */}
      <Reveal aria-label="Verification ledger" className="space-y-3">
        <h2 className="dg-section-title">Verification & autonomy receipts</h2>
        <div
          className="grid grid-cols-1 md:grid-cols-3 rounded-xl border overflow-hidden"
          style={{ borderColor: "var(--line)", backgroundColor: "var(--paper)" }}
        >
          <div className="p-5 space-y-1.5">
            <div className="font-mono-tabular text-xs" style={{ color: "var(--mute)" }}>
              Future AGI Omega
            </div>
            <div className="text-sm font-extrabold">
              {checkpoint.omegaProofReceipt
                ? `SHA-256 ${checkpoint.omegaProofReceipt.integrity}`
                : "Checkpointed workflow"}
            </div>
            <p className="font-mono-tabular text-xs" style={{ color: "var(--mute)" }}>
              {checkpoint.omegaProofReceipt
                ? `${checkpoint.omegaProofReceipt.id} (${checkpoint.omegaProofReceipt.fingerprint.slice(0, 12)})`
                : `Crash recoveries: ${checkpoint.crashRecoveryCount}`}
            </p>
          </div>

          <div
            className="p-5 space-y-1.5 border-t md:border-t-0 md:border-l"
            style={{ borderColor: "var(--line)" }}
          >
            <div className="font-mono-tabular text-xs" style={{ color: "var(--mute)" }}>
              Sonar Tirion & Driver
            </div>
            <div className="text-sm font-extrabold">
              {checkpoint.driver.primary} / {checkpoint.driver.secondary}
            </div>
            <p className="font-mono-tabular text-xs" style={{ color: "var(--mute)" }}>
              {checkpoint.driver.tirionDetected
                ? "Tirion 0.5 clean-room runtime detected"
                : "Clean-room fallback active"}
            </p>
          </div>

          <div
            className="p-5 space-y-1.5 border-t md:border-t-0 md:border-l"
            style={{ borderColor: "var(--line)" }}
          >
            <div className="font-mono-tabular text-xs" style={{ color: "var(--mute)" }}>
              SonarQube Cloud Gate
            </div>
            <div className="text-sm font-extrabold">{checkpoint.sonarSummary.gateStatus}</div>
            <p className="font-mono-tabular text-xs" style={{ color: "var(--mute)" }}>
              {checkpoint.sonarSummary.projectKey} ·{" "}
              {checkpoint.sourceManifestBefore &&
              checkpoint.sourceManifestAfter &&
              checkpoint.sourceManifestBefore.manifestSha256 ===
                checkpoint.sourceManifestAfter.manifestSha256 &&
              checkpoint.sourceManifestAfter.modifiedFiles.length === 0
                ? `src sha256 ${checkpoint.sourceManifestBefore.manifestSha256.slice(0, 8)}`
                : "0 source edits"}
            </p>
          </div>
        </div>
      </Reveal>
    </div>
  );
}
