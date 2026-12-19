import path from "node:path";
import { loadLocalEnv } from "./env.js";
import { listRuns } from "./checkpoint.js";
import { runDoppelgangerShift } from "./omegaPipeline.js";
import { computeHeadlineSummary } from "./types.js";

const PROJECT_ROOT = path.resolve(import.meta.dirname, "../..");
loadLocalEnv(PROJECT_ROOT);

function parseArgs(argv: string[]): {
  mode: "full" | "nightly";
  repoPath: string;
  runsRoot: string;
  runId: string;
  sinceCommit?: string;
  resume: boolean;
  fuzzRuns?: number;
  durationTargetMs?: number;
  pollIntervalMs?: number;
} {
  let mode: "full" | "nightly" = "full";
  let repoPath = path.resolve(
    PROJECT_ROOT,
    process.env.DOPPELGANGER_TARGET_REPO || "fixtures/corekit-ts"
  );
  let runsRoot = path.resolve(
    PROJECT_ROOT,
    process.env.DOPPELGANGER_RUNS_DIR || "runs"
  );
  let runId = "";
  let sinceCommit: string | undefined;
  let resume = false;
  let fuzzRuns: number | undefined;
  let durationTargetMs: number | undefined;
  let pollIntervalMs: number | undefined;

  for (const arg of argv) {
    if (arg.startsWith("--mode=")) {
      mode = arg.slice(7) === "nightly" ? "nightly" : "full";
    } else if (arg.startsWith("--repo=")) {
      repoPath = path.resolve(PROJECT_ROOT, arg.slice(7));
    } else if (arg.startsWith("--runs-dir=")) {
      runsRoot = path.resolve(PROJECT_ROOT, arg.slice(11));
    } else if (arg.startsWith("--run-id=")) {
      runId = arg.slice(9);
    } else if (arg.startsWith("--since=")) {
      sinceCommit = arg.slice(8);
    } else if (arg === "--resume") {
      resume = true;
    } else if (arg.startsWith("--fuzz-runs=")) {
      const n = Number.parseInt(arg.slice(12), 10);
      if (Number.isFinite(n) && n > 0) fuzzRuns = n;
    } else if (arg.startsWith("--duration-hours=")) {
      const hours = Number.parseFloat(arg.slice(17));
      if (Number.isFinite(hours) && hours > 0) {
        durationTargetMs = Math.round(hours * 3600 * 1000);
      }
    } else if (arg.startsWith("--duration-seconds=")) {
      const secs = Number.parseFloat(arg.slice(19));
      if (Number.isFinite(secs) && secs > 0) {
        durationTargetMs = Math.round(secs * 1000);
      }
    } else if (arg.startsWith("--poll-minutes=")) {
      const mins = Number.parseFloat(arg.slice(15));
      if (Number.isFinite(mins) && mins > 0) {
        pollIntervalMs = Math.round(mins * 60 * 1000);
      }
    } else if (arg.startsWith("--poll-seconds=")) {
      const secs = Number.parseFloat(arg.slice(15));
      if (Number.isFinite(secs) && secs > 0) {
        pollIntervalMs = Math.round(secs * 1000);
      }
    }
  }

  if (!runId) {
    if (resume) {
      const resumable = listRuns(runsRoot).find(
        (r) =>
          !r.checkpoint.isSampleFixture &&
          (r.checkpoint.status === "running" || r.checkpoint.status === "interrupted")
      );
      if (resumable) {
        runId = resumable.runId;
      } else {
        console.log(
          "[Doppelganger] No interrupted or in-progress run found to resume. Pass --run-id=<id> or start a fresh audit with `npm run shift:full`."
        );
        process.exit(0);
      }
    }
    if (!runId) {
      runId = `shift-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}`;
    }
  }

  if (mode === "nightly" && !sinceCommit) {
    const prevCompleted = listRuns(runsRoot).find(
      (r) => !r.checkpoint.isSampleFixture && r.checkpoint.status === "completed"
    );
    if (prevCompleted) {
      sinceCommit = prevCompleted.checkpoint.headCommit;
    }
  }

  return { mode, repoPath, runsRoot, runId, sinceCommit, resume, fuzzRuns, durationTargetMs, pollIntervalMs };
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  const durLabel = opts.durationTargetMs
    ? ` duration=${(opts.durationTargetMs / 3600000).toFixed(2)}h`
    : "";
  console.log(
    `[Doppelganger] Starting ${opts.mode} shift runId=${opts.runId} target=${opts.repoPath}${durLabel}`
  );

  const result = await runDoppelgangerShift({
    mode: opts.mode,
    repoPath: opts.repoPath,
    runsRoot: opts.runsRoot,
    runId: opts.runId,
    sinceCommit: opts.sinceCommit,
    fuzzRuns: opts.fuzzRuns,
    durationTargetMs: opts.durationTargetMs,
    pollIntervalMs: opts.pollIntervalMs,
    onLog: (line) => console.log(line),
  });

  const summary = computeHeadlineSummary(result);
  console.log(`\n${summary.headlineText}`);
  if (result.omegaProofReceipt) {
    console.log(
      `Omega Proof Receipt: ${result.omegaProofReceipt.id} (sha256:${result.omegaProofReceipt.fingerprint.slice(0, 16)}, integrity=${result.omegaProofReceipt.integrity})`
    );
  }
  console.log(`Checkpoint: runs/${result.runId}/checkpoint.json`);
  console.log(`Morning Report: runs/${result.runId}/morning-report.html`);
}

main().catch((err) => {
  console.error("[Doppelganger] Fatal shift error:", err);
  process.exit(1);
});
