import { motion, useReducedMotion } from "motion/react";
import { Reveal, settle } from "./Transitions.js";
import type { AgentPhase, AuditEvent, ShiftCheckpoint } from "../types.js";

export interface AgentStageSpec {
  id: AgentPhase;
  step: string;
  label: string;
  sub: string;
  reads: string;
  writes: string;
  invariant: string;
}

export const PIPELINE_STAGES: AgentStageSpec[] = [
  {
    id: "scout",
    step: "01",
    label: "Scout",
    sub: "git diff / AST",
    reads: "Target src/ tree and previous headCommit",
    writes: "Deterministic moduleQueue in checkpoint.json",
    invariant: "Read-only scan skipped once queue is committed.",
  },
  {
    id: "sealer",
    step: "02",
    label: "Sealer",
    sub: "os.tmpdir()",
    reads: "Exported .d.ts signatures, JSDoc, and test file",
    writes: "Isolated temp folder with renamed identifiers",
    invariant: "Orphaned temp folders purged on crash restart.",
  },
  {
    id: "twin-builder",
    step: "03",
    label: "Twin",
    sub: "Tirion / LLM",
    reads: "Sealed contract.d.ts and renamed tests only",
    writes: "Independent blind twin plus Canary score",
    invariant: "Similarity above 0.80 withholds twin automatically.",
  },
  {
    id: "fuzzer",
    step: "04",
    label: "Fuzzer",
    sub: "fast-check",
    reads: "Original module and sealed blind twin",
    writes: "Deterministic seed, path, and counterexample",
    invariant: "Worker timeout plus TZ=UTC double re-run check.",
  },
  {
    id: "adjudicator",
    step: "05",
    label: "Judge",
    sub: "lazy twin 2",
    reads: "Diverging counterexample and Sealer v2 variant",
    writes: "2-Twin suspected bug or spec gap verdict",
    invariant: "Second twin spawns only on confirmed divergence.",
  },
  {
    id: "scribe",
    step: "06",
    label: "Scribe",
    sub: "additive test",
    reads: "Adjudicated divergence and target test path",
    writes: "Additive test file with zero src/ edits",
    invariant: "Tagged @pins-current-behavior or @doppelganger-suspected-bug.",
  },
  {
    id: "gatekeeper",
    step: "07",
    label: "Gate",
    sub: "HTML report",
    reads: "Completed module verdicts and Sonar diff",
    writes: "Standalone morning dossier HTML and PR record",
    invariant: "Idempotent PR and Sonar task guards prevent duplicates.",
  },
];

interface PipelineSchematicProps {
  checkpoint: ShiftCheckpoint;
  events: AuditEvent[];
  selectedAgent: AgentPhase;
  onSelectAgent: (agent: AgentPhase) => void;
}

export function PipelineSchematic({
  checkpoint,
  events,
  selectedAgent,
  onSelectAgent,
}: PipelineSchematicProps) {
  const reduced = useReducedMotion();
  const phaseIndex = PIPELINE_STAGES.findIndex((stage) => stage.id === checkpoint.activePhase);
  const progress = checkpoint.status === "completed"
    ? 1
    : Math.max(0, phaseIndex) / (PIPELINE_STAGES.length - 1);
  const activeStage = PIPELINE_STAGES.find((s) => s.id === selectedAgent) ?? PIPELINE_STAGES[2];

  const stageEvents = events.filter((e) => e.agent === activeStage.id);
  const latestEvent = stageEvents[stageEvents.length - 1];

  return (
    <Reveal aria-label="Seven-agent pipeline schematic" className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="dg-section-title">Seven-agent pipeline</h2>
        <span className="font-mono-tabular text-xs" style={{ color: "var(--mute)" }}>
          Click a stage
        </span>
      </div>

      <div
        className="rounded-xl border overflow-hidden"
        style={{ borderColor: "var(--line)", backgroundColor: "var(--bg)" }}
      >
        <div className="px-4 sm:px-6 pt-6 pb-4 overflow-x-auto">
          <svg
            viewBox="0 0 980 156"
            className="w-full min-w-[780px] h-[156px] block mx-auto"
            role="group"
            aria-label="Seven-agent Omega workflow from Scout to Gatekeeper"
          >
            {/* Base connecting hairline */}
            <line
              x1="76"
              y1="44"
              x2="904"
              y2="44"
              stroke="var(--line)"
              strokeWidth="1.2"
            />
            <motion.line
              initial={reduced ? false : { pathLength: 0 }}
              animate={{ pathLength: progress }}
              transition={reduced ? { duration: 0 } : { ...settle, duration: 0.65 }}
              x1="76"
              y1="44"
              x2="904"
              y2="44"
              stroke="var(--ink)"
              strokeWidth="1.4"
            />

            {/* Outcome drop lines */}
            <line x1="352" y1="74" x2="352" y2="112" stroke="var(--line)" strokeWidth="1.2" />
            <rect x="294" y="114" width="116" height="28" rx="14" fill="var(--panel)" />
            <text
              x="352"
              y="132"
              textAnchor="middle"
              fill="var(--mute)"
              fontSize="12"
              fontWeight="700"
              fontFamily="var(--sans)"
            >
              canary &gt; 0.80
            </text>

            <line x1="490" y1="74" x2="490" y2="112" stroke="var(--green)" strokeWidth="1.2" />
            <rect x="440" y="114" width="100" height="28" rx="14" fill="var(--green-bg)" />
            <text
              x="490"
              y="132"
              textAnchor="middle"
              fill="var(--green-ink)"
              fontSize="12"
              fontWeight="700"
              fontFamily="var(--sans)"
            >
              verified
            </text>

            <line x1="628" y1="74" x2="628" y2="112" stroke="var(--red)" strokeWidth="1.2" />
            <rect x="562" y="114" width="132" height="28" rx="14" fill="var(--red-bg)" />
            <text
              x="628"
              y="132"
              textAnchor="middle"
              fill="var(--red-ink)"
              fontSize="12"
              fontWeight="700"
              fontFamily="var(--sans)"
            >
              bug or spec gap
            </text>

            {PIPELINE_STAGES.map((stage, idx) => {
              const x = 15 + idx * 138;
              const isSelected = stage.id === activeStage.id;
              const isLiveActive = checkpoint.status === "running" && checkpoint.activePhase === stage.id;
              const strokeColor = isSelected
                ? "var(--ink)"
                : isLiveActive
                  ? "var(--green)"
                  : "var(--line)";

              return (
                <g
                  key={stage.id}
                  onClick={() => onSelectAgent(stage.id)}
                  className="dg-stage"
                  aria-pressed={isSelected}
                  aria-current={isLiveActive ? "step" : undefined}
                  style={{ cursor: "pointer" }}
                  role="button"
                  tabIndex={0}
                  aria-label={`${stage.label}: ${stage.sub}`}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelectAgent(stage.id);
                    }
                  }}
                >
                  <rect
                    x={x}
                    y={14}
                    width="122"
                    height="60"
                    rx="10"
                    fill={isSelected ? "var(--paper)" : "var(--bg)"}
                    stroke={strokeColor}
                    strokeWidth={isSelected ? "2" : "1"}
                  />
                  {isLiveActive && (
                    <circle cx={x + 61} cy="14" r="4" fill="var(--green)" stroke="var(--bg)" strokeWidth="1.5" />
                  )}
                  <text
                    x={x + 12}
                    y={37}
                    fill="var(--ink)"
                    fontSize="13.5"
                    fontWeight="800"
                    fontFamily="var(--sans)"
                  >
                    {stage.label}
                  </text>
                  <text
                    x={x + 110}
                    y={36}
                    textAnchor="end"
                    fill="var(--mute)"
                    fontSize="11.5"
                    fontFamily="var(--mono)"
                  >
                    {stage.step}
                  </text>
                  <text
                    x={x + 12}
                    y={58}
                    fill="var(--mute)"
                    fontSize="10.5"
                    fontFamily="var(--mono)"
                  >
                    {stage.sub}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Selected stage contract strip */}
        <div
          key={activeStage.id}
          className="dg-fade grid grid-cols-1 md:grid-cols-3 border-t text-xs"
          style={{ borderColor: "var(--line-soft)", backgroundColor: "var(--panel)" }}
        >
          <div className="px-5 py-3.5 space-y-1">
            <div className="font-mono-tabular" style={{ color: "var(--mute)" }}>
              {activeStage.step} {activeStage.label} reads
            </div>
            <div className="font-semibold" style={{ color: "var(--ink)" }}>
              {activeStage.reads}
            </div>
          </div>
          <div
            className="px-5 py-3.5 space-y-1 border-t md:border-t-0 md:border-l"
            style={{ borderColor: "var(--line-soft)" }}
          >
            <div className="font-mono-tabular" style={{ color: "var(--mute)" }}>
              Writes
            </div>
            <div className="font-semibold" style={{ color: "var(--ink)" }}>
              {activeStage.writes}
            </div>
          </div>
          <div
            className="px-5 py-3.5 space-y-1 border-t md:border-t-0 md:border-l"
            style={{ borderColor: "var(--line-soft)" }}
          >
            <div className="font-mono-tabular" style={{ color: "var(--mute)" }}>
              {latestEvent ? `Last telemetry (${stageEvents.length})` : "Crash invariant"}
            </div>
            <div className="font-semibold leading-snug" style={{ color: "var(--ink)" }}>
              {(latestEvent ? latestEvent.message : activeStage.invariant).replace(/\s*—\s*/g, ": ")}
            </div>
          </div>
        </div>
      </div>
    </Reveal>
  );
}
