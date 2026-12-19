import fs from "node:fs";
import path from "node:path";
import { listRuns, readAuditEvents, readCheckpoint } from "./checkpoint.js";
import { buildStandaloneMorningReportHtml } from "./reportHtml.js";
import { computeHeadlineSummary } from "./types.js";

const PROJECT_ROOT = path.resolve(import.meta.dirname, "../..");
const RUNS_ROOT = path.resolve(PROJECT_ROOT, process.env.DOPPELGANGER_RUNS_DIR || "runs");
const DIST_WEB = path.resolve(PROJECT_ROOT, "dist/web");
const OUT_DIR = path.join(DIST_WEB, "static-runs");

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
    const checkpoint = readCheckpoint(RUNS_ROOT, item.runId);
    if (!checkpoint) continue;
    const events = readAuditEvents(RUNS_ROOT, item.runId);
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
    `Exported ${runs.length} run snapshot(s) to dist/web/static-runs/ for zero-backend static hosting.`
  );
}

main();
