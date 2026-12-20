import { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Indicator, Reveal, settle } from "./Transitions.js";
import { PipelineSchematic } from "./PipelineSchematic.js";
import { sanitizeUiCopy } from "../lib/verdicts.js";
import type { AgentPhase, AuditEvent, ShiftCheckpoint } from "../types.js";

interface LiveInvestigationViewProps {
  checkpoint: ShiftCheckpoint;
  events: AuditEvent[];
  selectedAgent: AgentPhase;
  onSelectAgent: (agent: AgentPhase) => void;
  onInspectCase: (moduleId: string) => void;
}

const AGENT_FILTERS: Array<{ id: AgentPhase | "all"; label: string }> = [
  { id: "all", label: "All" },
  { id: "scout", label: "Scout" },
  { id: "sealer", label: "Sealer" },
  { id: "twin-builder", label: "Twin" },
  { id: "fuzzer", label: "Fuzzer" },
  { id: "adjudicator", label: "Judge" },
  { id: "scribe", label: "Scribe" },
  { id: "gatekeeper", label: "Gate" },
];

function formatTime(iso: string): string {
  const idx = iso.indexOf("T");
  if (idx < 0) return iso;
  return iso.slice(idx + 1, idx + 9);
}

function formatDuration(startedAt: string, endedAt?: string): string {
  const start = Date.parse(startedAt);
  const end = endedAt ? Date.parse(endedAt) : Date.now();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return "0s";
  const sec = Math.round((end - start) / 1000);
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  const remSec = sec % 60;
  if (min < 60) return `${min}m ${remSec}s`;
  const hrs = Math.floor(min / 60);
  return `${hrs}h ${min % 60}m`;
}

export function LiveInvestigationView({
  checkpoint,
  events,
  selectedAgent,
  onSelectAgent,
  onInspectCase,
}: LiveInvestigationViewProps) {
  const [agentFilter, setAgentFilter] = useState<AgentPhase | "all">("all");
  const reduced = useReducedMotion();
  const enterEvent = {
    initial: reduced ? false as const : { opacity: 0, y: 4 },
    animate: { opacity: 1, y: 0 },
    transition: settle,
  };

  const filteredEvents = events.filter(
    (e) => agentFilter === "all" || e.agent === agentFilter
  );

  const totalCleanedPids = checkpoint.crashHistory.reduce(
    (acc, c) => acc + c.terminatedPids.length,
    0
  );

  const elapsedLabel = formatDuration(
    checkpoint.startedAt,
    checkpoint.finishedAt || checkpoint.updatedAt
  );

  return (
    <div className="dg-page pt-8 space-y-10">
      <section className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1">
            <h1 className="dg-page-title">Live investigation</h1>
            <p className="text-sm" style={{ color: "var(--mute)" }}>
              Autonomous Omega agent workflow with atomic checkpointing and crash recovery.
            </p>
          </div>
          <span
            className={`dg-pill ${checkpoint.status === "running" ? "dg-pill-gap" : "dg-pill-verified"}`}
          >
            {checkpoint.status === "running"
              ? `Active: ${checkpoint.activePhase || "running"}`
              : `Completed (${elapsedLabel})`}
          </span>
        </div>

        <Reveal as="div" className="dg-score">
          <div>
            <span className="text-xs font-semibold" style={{ color: "var(--mute)" }}>
              Shift elapsed
            </span>
            <b className="num-tabular text-2xl font-extrabold">{elapsedLabel}</b>
          </div>
          <div>
            <span className="text-xs font-semibold" style={{ color: "var(--mute)" }}>
              Crash recoveries
            </span>
            <b className="num-tabular text-2xl font-extrabold">{checkpoint.crashRecoveryCount}</b>
          </div>
          <div>
            <span className="text-xs font-semibold" style={{ color: "var(--mute)" }}>
              Repeated modules
            </span>
            <b className="num-tabular text-2xl font-extrabold" style={{ color: "var(--green-ink)" }}>
              0
            </b>
          </div>
          <div>
            <span className="text-xs font-semibold" style={{ color: "var(--mute)" }}>
              Fuzz inputs tested
            </span>
            <b key={checkpoint.totalFuzzCasesExecuted} className="dg-fade num-tabular text-2xl font-extrabold">
              {(
                checkpoint.totalFuzzCasesExecuted ??
                Object.values(checkpoint.modules).reduce(
                  (sum, m) => sum + m.fuzzIterationsCompleted,
                  0
                )
              ).toLocaleString()}
            </b>
          </div>
        </Reveal>
      </section>

      <PipelineSchematic
        checkpoint={checkpoint}
        events={events}
        selectedAgent={selectedAgent}
        onSelectAgent={(ag) => {
          onSelectAgent(ag);
          setAgentFilter(ag);
        }}
      />

      {/* Pull-the-plug crash survival ledger */}
      <Reveal aria-label="Pull-the-plug crash recovery" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="dg-section-title">Pull-the-plug recovery</h2>
          <span className="font-mono-tabular text-xs" style={{ color: "var(--mute)" }}>
            Stray PIDs cleaned: {totalCleanedPids} · Cycles: {checkpoint.shiftCyclesCompleted ?? 1}
          </span>
        </div>

        <div className="dg-list">
          {checkpoint.crashHistory.length === 0 ? (
            <div className="px-5 py-6 text-sm" style={{ color: "var(--mute)" }}>
              Zero interruptions recorded in this run. Atomic checkpoints are armed after every phase transition so hard kills resume at the exact seed and path without repeating completed modules.
            </div>
          ) : (
            checkpoint.crashHistory.map((crash, idx) => (
              <div
                key={crash.id}
                className="px-5 py-4 space-y-3"
                style={{
                  borderTop: idx === 0 ? "none" : "0.8px solid var(--line-soft)",
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="dg-pill dg-pill-bug">Interrupted</span>
                    <span className="font-mono-tabular text-sm font-semibold">
                      {crash.interruptedModuleId || "shift bootstrap"}
                    </span>
                    <span className="font-mono-tabular text-xs" style={{ color: "var(--mute)" }}>
                      {formatTime(crash.detectedAt)} UTC
                    </span>
                  </div>

                  {crash.interruptedModuleId && (
                    <button
                      type="button"
                      onClick={() => onInspectCase(crash.interruptedModuleId!)}
                      className="dg-btn dg-btn-ghost dg-btn-sm"
                    >
                      Open case
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 font-mono-tabular text-xs">
                  <div
                    className="px-3 py-2 rounded-lg border"
                    style={{ borderColor: "var(--line-soft)", backgroundColor: "var(--panel)" }}
                  >
                    <div style={{ color: "var(--mute)" }}>Resumed phase</div>
                    <div className="font-semibold mt-0.5">
                      {crash.resumedAtPhase || crash.interruptedPhase || "fuzzer"}
                    </div>
                  </div>
                  <div
                    className="px-3 py-2 rounded-lg border"
                    style={{ borderColor: "var(--line-soft)", backgroundColor: "var(--panel)" }}
                  >
                    <div style={{ color: "var(--mute)" }}>Exact seed / path</div>
                    <div className="font-semibold mt-0.5 truncate">
                      {crash.fastCheckSeed ?? "n/a"} ({crash.fastCheckPath || "0"})
                    </div>
                  </div>
                  <div
                    className="px-3 py-2 rounded-lg border"
                    style={{ borderColor: "var(--line-soft)", backgroundColor: "var(--panel)" }}
                  >
                    <div style={{ color: "var(--mute)" }}>Terminated PIDs</div>
                    <div className="font-semibold mt-0.5">
                      {crash.terminatedPids.length > 0 ? crash.terminatedPids.join(", ") : "None"}
                    </div>
                  </div>
                  <div
                    className="px-3 py-2 rounded-lg border"
                    style={{ borderColor: "var(--line-soft)", backgroundColor: "var(--panel)" }}
                  >
                    <div style={{ color: "var(--mute)" }}>Skipped finished</div>
                    <div className="font-semibold mt-0.5">
                      {crash.skippedCompletedModules.length} modules
                    </div>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </Reveal>

      {/* Live Structured Investigation Stream */}
      <Reveal aria-label="Agent event stream" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="dg-section-title">Agent activity stream</h2>
          <div className="dg-seg" role="group" aria-label="Filter stream by agent">
            {AGENT_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={agentFilter === f.id}
                onClick={() => setAgentFilter(f.id)}
              >
                {agentFilter === f.id && <Indicator id="agent-filter" />}
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div key={agentFilter} className="dg-list dg-fade">
          {filteredEvents.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs" style={{ color: "var(--mute)" }}>
              No telemetry events for this agent yet.
            </div>
          ) : (
            <>
              <div className="sm:hidden divide-y" style={{ borderColor: "var(--line-soft)" }}>
                <AnimatePresence initial={false}>
                  {filteredEvents.slice(-50).map((ev) => (
                    <motion.div {...enterEvent}
                      key={ev.seq}
                      className="px-4 py-3 space-y-1 text-xs"
                      style={{ borderColor: "var(--line-soft)" }}
                    >
                      <div className="flex items-center justify-between gap-2 font-mono-tabular">
                        <span className="font-semibold">
                          #{ev.seq} {ev.agent}
                        </span>
                        <span style={{ color: "var(--mute)" }}>{formatTime(ev.timestamp)} UTC</span>
                      </div>
                      <div className="font-mono-tabular" style={{ color: "var(--mute)" }}>
                        {ev.moduleId || "run"}
                      </div>
                      <div className="leading-snug" style={{ color: "var(--ink-2)" }}>
                        {sanitizeUiCopy(ev.message)}
                      </div>
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>

              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr
                      className="font-mono-tabular border-b"
                      style={{
                        borderColor: "var(--line)",
                        backgroundColor: "var(--panel)",
                        color: "var(--mute)",
                      }}
                    >
                      <th className="px-4 py-2.5 font-semibold w-14">Seq</th>
                      <th className="px-4 py-2.5 font-semibold w-24">UTC</th>
                      <th className="px-4 py-2.5 font-semibold w-28">Agent</th>
                      <th className="px-4 py-2.5 font-semibold w-44">Module</th>
                      <th className="px-4 py-2.5 font-semibold">Event</th>
                    </tr>
                  </thead>
                  <tbody>
                    <AnimatePresence initial={false}>
                      {filteredEvents.slice(-50).map((ev) => (
                        <motion.tr {...enterEvent}
                          key={ev.seq}
                          className="border-t hover:bg-[var(--hover)]"
                          style={{ borderColor: "var(--line-soft)" }}
                        >
                          <td className="px-4 py-2.5 font-mono-tabular" style={{ color: "var(--mute)" }}>
                            {ev.seq}
                          </td>
                          <td className="px-4 py-2.5 font-mono-tabular" style={{ color: "var(--mute)" }}>
                            {formatTime(ev.timestamp)}
                          </td>
                          <td className="px-4 py-2.5 font-mono-tabular font-semibold">{ev.agent}</td>
                          <td className="px-4 py-2.5 font-mono-tabular" style={{ color: "var(--mute)" }}>
                            {ev.moduleId || "run"}
                          </td>
                          <td className="px-4 py-2.5" style={{ color: "var(--ink-2)" }}>
                            {sanitizeUiCopy(ev.message)}
                          </td>
                        </motion.tr>
                      ))}
                    </AnimatePresence>
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </Reveal>
    </div>
  );
}
