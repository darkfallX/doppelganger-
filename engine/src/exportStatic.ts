import fs from "node:fs";
import path from "node:path";
import { listRuns, readAuditEvents, readCheckpoint } from "./checkpoint.js";
import { buildStandaloneMorningReportHtml } from "./reportHtml.js";
import { computeHeadlineSummary, type AuditEvent, type ShiftCheckpoint } from "./types.js";

const PROJECT_ROOT = path.resolve(import.meta.dirname, "../..");
const RUNS_ROOT = path.resolve(PROJECT_ROOT, process.env.DOPPELGANGER_RUNS_DIR || "runs");
const DIST_WEB = path.resolve(PROJECT_ROOT, "dist/web");
const OUT_DIR = path.join(DIST_WEB, "static-runs");

const PUBLIC_DEMO_REPOS = new Set(["corekit-ts", "target-lib"]);

function scrubAbsoluteHostPaths(input: string): string {
  return input
    .replace(/[A-Za-z]:\\Users\\[^\s"'`<>]+/g, (match) => {
      const normalized = match.replace(/\\/g, "/");
      const fixturesIdx = normalized.indexOf("/fixtures/");
      if (fixturesIdx >= 0) return normalized.slice(fixturesIdx + 1);
      const runsIdx = normalized.indexOf("/runs/");
      if (runsIdx >= 0) return normalized.slice(runsIdx + 1);
      return "<local-workspace>";
    })
    .replace(/\/(?:Users|home)\/[^\s"'`<>]+/g, (match) => {
      const fixturesIdx = match.indexOf("/fixtures/");
      if (fixturesIdx >= 0) return match.slice(fixturesIdx + 1);
      const runsIdx = match.indexOf("/runs/");
      if (runsIdx >= 0) return match.slice(runsIdx + 1);
      return "<local-workspace>";
    });
}

function toPortableRepoPath(repoPath: string, repoName: string): string {
  const normalized = repoPath.replace(/\\/g, "/");
  const fixturesIdx = normalized.indexOf("/fixtures/");
  if (fixturesIdx >= 0) return normalized.slice(fixturesIdx + 1);
  if (normalized.startsWith("fixtures/")) return normalized;
  if (PUBLIC_DEMO_REPOS.has(repoName)) return `fixtures/${repoName}`;
  return repoName;
}

function sanitizeForStaticExport(
  checkpoint: ShiftCheckpoint,
  events: AuditEvent[]
): { checkpoint: ShiftCheckpoint; events: AuditEvent[] } {
  const portableRepoPath = toPortableRepoPath(checkpoint.repoPath, checkpoint.repoName);
  const allowSourceSnippets =
    Boolean(checkpoint.isSampleFixture) ||
    PUBLIC_DEMO_REPOS.has(checkpoint.repoName) ||
    portableRepoPath.startsWith("fixtures/") ||
    process.env.DOPPELGANGER_EXPORT_SOURCE === "true";

  const sanitizedModules: ShiftCheckpoint["modules"] = {};
  for (const [modId, mod] of Object.entries(checkpoint.modules)) {
    sanitizedModules[modId] = {
      ...mod,
      notes: mod.notes ? scrubAbsoluteHostPaths(mod.notes) : mod.notes,
      evidenceVerdict: mod.evidenceVerdict
        ? {
            ...mod.evidenceVerdict,
            headline: scrubAbsoluteHostPaths(mod.evidenceVerdict.headline),
            reasoning: scrubAbsoluteHostPaths(mod.evidenceVerdict.reasoning),
          }
        : undefined,
      originalCodeSnippet: allowSourceSnippets
        ? mod.originalCodeSnippet
        : "// Source code redacted in static bundle. Run `npm run server` locally to inspect.",
      twinCodeSnippet: allowSourceSnippets
        ? mod.twinCodeSnippet
        : "// Twin implementation redacted in static bundle. Run `npm run server` locally to inspect.",
    };
  }

  const sanitizedCheckpoint: ShiftCheckpoint = {
    ...checkpoint,
    repoPath: portableRepoPath,
    activeStagingDir: null,
    childPids: [],
    modules: sanitizedModules,
    crashHistory: checkpoint.crashHistory.map((rec) => ({
      ...rec,
      cleanedStagingDirs: rec.cleanedStagingDirs.map((dir) => scrubAbsoluteHostPaths(dir)),
    })),
    sonarSummary: {
      ...checkpoint.sonarSummary,
      qualityDiffSummary: scrubAbsoluteHostPaths(checkpoint.sonarSummary.qualityDiffSummary),
    },
  };

  const sanitizedEvents: AuditEvent[] = events.map((ev) => ({
    ...ev,
    message: scrubAbsoluteHostPaths(ev.message),
  }));

  return { checkpoint: sanitizedCheckpoint, events: sanitizedEvents };
}

function main(): void {
  if (!fs.existsSync(DIST_WEB)) {
    throw new Error("dist/web does not exist. Run `npm run build` before `npm run build:static`.");
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const runs = listRuns(RUNS_ROOT);

  const indexPayload = {
    generatedAt: new Date().toISOString(),
    runs: runs.map((item) => ({
      runId: item.runId,
      mode: item.checkpoint.mode,
      repoName: item.checkpoint.repoName,
      status: item.checkpoint.status,
      startedAt: item.checkpoint.startedAt,
      updatedAt: item.checkpoint.updatedAt,
      finishedAt: item.checkpoint.finishedAt,
      crashRecoveryCount: item.checkpoint.crashRecoveryCount,
      isSampleFixture: Boolean(item.checkpoint.isSampleFixture),
      eventCount: item.eventCount,
      summary: computeHeadlineSummary(item.checkpoint),
    })),
  };

  fs.writeFileSync(
    path.join(OUT_DIR, "index.json"),
    `${JSON.stringify(indexPayload, null, 2)}\n`,
    "utf8"
  );

  for (const item of runs) {
    const rawCheckpoint = readCheckpoint(RUNS_ROOT, item.runId);
    if (!rawCheckpoint) continue;
    const rawEvents = readAuditEvents(RUNS_ROOT, item.runId);
    const { checkpoint, events } = sanitizeForStaticExport(rawCheckpoint, rawEvents);
    const summary = computeHeadlineSummary(checkpoint);
    const detailPath = path.join(OUT_DIR, `${item.runId}.json`);
    fs.writeFileSync(
      detailPath,
      `${JSON.stringify({ checkpoint, events, summary }, null, 2)}\n`,
      "utf8"
    );

    const html = buildStandaloneMorningReportHtml(checkpoint, events);
    fs.writeFileSync(path.join(OUT_DIR, `${item.runId}-report.html`), html, "utf8");
  }

  console.log(
    `Exported ${runs.length} sanitized run snapshot(s) to dist/web/static-runs/ for zero-backend static hosting.`
  );
}

main();
