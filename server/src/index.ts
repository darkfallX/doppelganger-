import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { loadLocalEnv, getIntEnv } from "../../engine/src/env.js";
import { listRuns, readAuditEvents, readCheckpoint } from "../../engine/src/checkpoint.js";
import { buildStandaloneMorningReportHtml } from "../../engine/src/reportHtml.js";
import { getDriverAvailability } from "../../engine/src/drivers.js";
import { evaluateCustomInputPair } from "../../engine/src/fuzzer.js";
import { applyHumanDecisionToCase } from "../../engine/src/omegaPipeline.js";
import {
  resolveGitBinary,
  resolvePortableRepoPath,
  scoutTargetModules,
} from "../../engine/src/scout.js";
import { computeHeadlineSummary } from "../../engine/src/types.js";

const PROJECT_ROOT = path.resolve(import.meta.dirname, "../..");
loadLocalEnv(PROJECT_ROOT);

const PORT = getIntEnv("DOPPELGANGER_PORT", 4173);
const RUNS_ROOT = path.resolve(PROJECT_ROOT, process.env.DOPPELGANGER_RUNS_DIR || "runs");
const DIST_WEB = path.resolve(PROJECT_ROOT, "dist/web");
const FIXTURES_DIR = path.resolve(PROJECT_ROOT, "fixtures");
const TARGET_REPOS_DIR = path.resolve(PROJECT_ROOT, "target-repos");

function isPathWithin(baseDir: string, candidate: string): boolean {
  const rel = path.relative(baseDir, candidate);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

/**
 * Protect localhost mutation endpoints against DNS rebinding, cross-site CSRF,
 * and unauthorized execution when DOPPELGANGER_API_TOKEN is configured.
 */
function verifyLocalMutationRequest(req: http.IncomingMessage): string | null {
  const host = (req.headers.host || "").toLowerCase();
  const allowedHosts = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`, "127.0.0.1", "localhost"]);
  if (!allowedHosts.has(host)) {
    return "Blocked request with non-localhost Host header.";
  }

  const origin = req.headers.origin;
  if (origin) {
    try {
      const parsed = new URL(origin);
      const isLocalOrigin = parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost";
      if (!isLocalOrigin || (parsed.port && parsed.port !== String(PORT))) {
        return "Blocked cross-origin mutation request.";
      }
    } catch {
      return "Blocked request with malformed Origin header.";
    }
  }

  const requiredToken = process.env.DOPPELGANGER_API_TOKEN?.trim();
  if (requiredToken) {
    const auth = req.headers.authorization || "";
    if (auth !== `Bearer ${requiredToken}`) {
      return "Unauthorized: valid Authorization Bearer token required.";
    }
  }

  return null;
}

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(body));
}

function safeRunId(raw: string): string | null {
  const decoded = decodeURIComponent(raw);
  if (!/^[A-Za-z0-9._-]+$/.test(decoded)) return null;
  return decoded;
}

function readRequestBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (chunk: Buffer) => {
      data += chunk.toString("utf8");
      if (data.length > 64_000) reject(new Error("Payload too large"));
    });
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

function spawnShiftProcess(options: {
  mode: "full" | "nightly";
  runId: string;
  repoPath: string;
}): void {
  const cliEntry = path.resolve(PROJECT_ROOT, "engine/src/cli.ts");
  const tsxCli = path.resolve(PROJECT_ROOT, "node_modules/tsx/dist/cli.mjs");
  const args = [
    tsxCli,
    cliEntry,
    `--mode=${options.mode}`,
    `--run-id=${options.runId}`,
    `--repo=${options.repoPath}`,
  ];
  const child = spawn(process.execPath, args, {
    cwd: PROJECT_ROOT,
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  child.unref();
}

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const pathname = reqUrl.pathname;

  if (req.method !== "GET" && req.method !== "HEAD") {
    const authErr = verifyLocalMutationRequest(req);
    if (authErr) {
      sendJson(res, authErr.startsWith("Unauthorized") ? 401 : 403, { error: authErr });
      return;
    }
  }

  if (req.method === "GET" && pathname === "/api/health") {
    const avail = getDriverAvailability();
    const runs = listRuns(RUNS_ROOT);
    const hasRealRun = runs.some((r) => !r.checkpoint.isSampleFixture);
    sendJson(res, 200, {
      ok: true,
      runsRoot: RUNS_ROOT,
      hasRealRun,
      runCount: runs.length,
      driverAvailability: avail,
    });
    return;
  }

  if (req.method === "GET" && pathname === "/api/runs") {
    const runs = listRuns(RUNS_ROOT).map((item) => ({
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
      driver: item.checkpoint.driver,
    }));
    sendJson(res, 200, { runs });
    return;
  }

  const runDetailMatch = /^\/api\/runs\/([^/]+)$/.exec(pathname);
  if (req.method === "GET" && runDetailMatch) {
    const runId = safeRunId(runDetailMatch[1]);
    if (!runId) {
      sendJson(res, 400, { error: "Invalid runId" });
      return;
    }
    const checkpoint = readCheckpoint(RUNS_ROOT, runId);
    if (!checkpoint) {
      sendJson(res, 404, { error: `Run '${runId}' not found` });
      return;
    }
    const events = readAuditEvents(RUNS_ROOT, runId);
    sendJson(res, 200, {
      checkpoint,
      events,
      summary: computeHeadlineSummary(checkpoint),
    });
    return;
  }

  // Live Twin Lab custom shared-input evaluator
  const evalMatch = /^\/api\/runs\/([^/]+)\/eval$/.exec(pathname);
  if (req.method === "POST" && evalMatch) {
    const runId = safeRunId(evalMatch[1]);
    if (!runId) {
      sendJson(res, 400, { error: "Invalid runId" });
      return;
    }
    const checkpoint = readCheckpoint(RUNS_ROOT, runId);
    if (!checkpoint) {
      sendJson(res, 404, { error: `Run '${runId}' not found` });
      return;
    }
    try {
      const raw = await readRequestBody(req);
      const body = JSON.parse(raw) as {
        moduleId?: string;
        functionName?: string;
        args?: unknown[];
      };
      const mod = body.moduleId ? checkpoint.modules[body.moduleId] : undefined;
      if (!mod || !mod.twinCodeSnippet) {
        sendJson(res, 404, { error: "Module or AI twin snapshot not available for live evaluation" });
        return;
      }
      const fnName =
        body.functionName ||
        mod.divergingInput?.functionName ||
        /export declare function ([A-Za-z_$][A-Za-z0-9_$]*)/.exec(mod.sealedStubSnippet || "")?.[1];
      if (!fnName) {
        sendJson(res, 400, { error: "Could not resolve exported function name" });
        return;
      }
      const args = Array.isArray(body.args) ? body.args : [];
      const resolvedRepoRoot = resolvePortableRepoPath(
        PROJECT_ROOT,
        checkpoint.repoPath,
        checkpoint.repoName
      );
      const origAbs = path.resolve(resolvedRepoRoot, mod.moduleId);
      if (!isPathWithin(resolvedRepoRoot, origAbs) || !fs.existsSync(origAbs)) {
        sendJson(res, 404, { error: `Original module path not found on disk: ${mod.moduleId}` });
        return;
      }

      const result = await evaluateCustomInputPair({
        originalAbsPath: origAbs,
        twinCode: mod.twinCodeSnippet,
        functionName: fnName,
        args,
      });
      sendJson(res, 200, {
        moduleId: mod.moduleId,
        functionName: fnName,
        argsJson: JSON.stringify(args),
        ...result,
      });
    } catch (err) {
      sendJson(res, 400, {
        error: err instanceof Error ? err.message : "Failed to evaluate custom input",
      });
    }
    return;
  }

  // Human-in-the-Loop Case Decision -> Permanent Discriminating Test + Differential Killing Proof
  const decideMatch = /^\/api\/runs\/([^/]+)\/cases\/decide$/.exec(pathname);
  if (req.method === "POST" && decideMatch) {
    const runId = safeRunId(decideMatch[1]);
    if (!runId) {
      sendJson(res, 400, { error: "Invalid runId" });
      return;
    }
    try {
      const raw = await readRequestBody(req);
      const body = JSON.parse(raw) as {
        moduleId?: string;
        choice?: "original" | "twin" | "bug";
        rationale?: string;
      };
      if (
        !body.moduleId ||
        (body.choice !== "original" && body.choice !== "twin" && body.choice !== "bug")
      ) {
        sendJson(res, 400, { error: "Provide moduleId and choice ('original' | 'twin' | 'bug')" });
        return;
      }

      const updated = await applyHumanDecisionToCase({
        runsRoot: RUNS_ROOT,
        runId,
        moduleId: body.moduleId,
        choice: body.choice,
        rationale: body.rationale,
      });
      const events = readAuditEvents(RUNS_ROOT, runId);
      sendJson(res, 200, {
        checkpoint: updated.checkpoint,
        module: updated.module,
        events,
        summary: computeHeadlineSummary(updated.checkpoint),
      });
    } catch (err) {
      sendJson(res, 400, {
        error: err instanceof Error ? err.message : "Failed to record decision",
      });
    }
    return;
  }

  const reportMatch = /^\/api\/runs\/([^/]+)\/report\.html$/.exec(pathname);
  if (req.method === "GET" && reportMatch) {
    const runId = safeRunId(reportMatch[1]);
    if (!runId) {
      sendJson(res, 400, { error: "Invalid runId" });
      return;
    }
    const checkpoint = readCheckpoint(RUNS_ROOT, runId);
    if (!checkpoint) {
      sendJson(res, 404, { error: `Run '${runId}' not found` });
      return;
    }
    const events = readAuditEvents(RUNS_ROOT, runId);
    const html = buildStandaloneMorningReportHtml(checkpoint, events);
    const download = reqUrl.searchParams.get("download") === "1";
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      ...(download
        ? {
            "Content-Disposition": `attachment; filename="doppelganger-morning-report-${runId}.html"`,
          }
        : {}),
    });
    res.end(html);
    return;
  }

  const sseMatch = /^\/api\/runs\/([^/]+)\/stream$/.exec(pathname);
  if (req.method === "GET" && sseMatch) {
    const runId = safeRunId(sseMatch[1]);
    if (!runId) {
      sendJson(res, 400, { error: "Invalid runId" });
      return;
    }
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    });

    let lastHash = "";
    const pushSnapshot = () => {
      const checkpoint = readCheckpoint(RUNS_ROOT, runId);
      if (!checkpoint) return;
      const events = readAuditEvents(RUNS_ROOT, runId);
      const nextHash = `${checkpoint.updatedAt}:${events.length}:${checkpoint.status}:${checkpoint.activePhase}:${checkpoint.activeModuleId}`;
      if (nextHash !== lastHash) {
        lastHash = nextHash;
        const payload = JSON.stringify({
          checkpoint,
          events,
          summary: computeHeadlineSummary(checkpoint),
        });
        res.write(`event: snapshot\ndata: ${payload}\n\n`);
      }
    };

    pushSnapshot();
    const timer = setInterval(pushSnapshot, 750);
    req.on("close", () => {
      clearInterval(timer);
    });
    return;
  }

  // Connect public GitHub repository OR start instant corekit-ts investigation
  if (req.method === "POST" && (pathname === "/api/investigate" || pathname === "/api/runs/start")) {
    try {
      const raw = await readRequestBody(req);
      const body = raw
        ? (JSON.parse(raw) as {
            mode?: string;
            runId?: string;
            repo?: string;
            repoUrl?: string;
          })
        : {};
      const mode: "full" | "nightly" = body.mode === "nightly" ? "nightly" : "full";
      const runId =
        body.runId && /^[A-Za-z0-9._-]+$/.test(body.runId)
          ? body.runId
          : `inv-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}`;

      let targetRepoPath = path.resolve(
        PROJECT_ROOT,
        body.repo && typeof body.repo === "string"
          ? body.repo
          : process.env.DOPPELGANGER_TARGET_REPO || "fixtures/corekit-ts"
      );

      if (!isPathWithin(FIXTURES_DIR, targetRepoPath) && !isPathWithin(TARGET_REPOS_DIR, targetRepoPath)) {
        sendJson(res, 403, {
          error: "Local repository paths are restricted to fixtures/ and target-repos/.",
        });
        return;
      }

      if (body.repoUrl && typeof body.repoUrl === "string" && body.repoUrl.trim()) {
        const cleaned = body.repoUrl.trim();
        const ghMatch = /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(
          cleaned
        );
        if (!ghMatch) {
          sendJson(res, 400, {
            error: "Enter a public GitHub HTTPS URL (https://github.com/owner/repo).",
          });
          return;
        }
        const [, owner, repoName] = ghMatch;
        fs.mkdirSync(TARGET_REPOS_DIR, { recursive: true });
        const cloneDir = path.join(TARGET_REPOS_DIR, `${owner}-${repoName}`);
        const gitBin = resolveGitBinary();
        if (!gitBin) {
          sendJson(res, 500, { error: "Git executable not found in standard system directories." });
          return;
        }
        if (!fs.existsSync(cloneDir)) {
          execFileSync(
            gitBin,
            ["clone", "--depth", "1", `https://github.com/${owner}/${repoName}.git`, cloneDir],
            {
              stdio: "ignore",
              windowsHide: true,
              timeout: 45_000,
            }
          );
        } else {
          try {
            execFileSync(gitBin, ["pull", "--ff-only"], {
              cwd: cloneDir,
              stdio: "ignore",
              windowsHide: true,
              timeout: 20_000,
            });
          } catch {
            // Keep existing local snapshot if remote cannot fast-forward
          }
        }

        const scoutPreview = scoutTargetModules({ repoPath: cloneDir, mode: "full" });
        if (scoutPreview.modules.length === 0) {
          sendJson(res, 422, {
            error: `Scout found 0 self-contained TypeScript modules in ${owner}/${repoName}. Supported repositories expose pure TypeScript modules under src/ with exported functions.`,
          });
          return;
        }
        targetRepoPath = cloneDir;
      }

      spawnShiftProcess({ mode, runId, repoPath: targetRepoPath });
      sendJson(res, 202, { started: true, runId, mode, repoPath: targetRepoPath });
    } catch (err) {
      sendJson(res, 400, {
        error: err instanceof Error ? err.message : "Failed to start investigation",
      });
    }
    return;
  }

  // Serve built static frontend assets if dist/web exists
  if (fs.existsSync(DIST_WEB)) {
    const relPath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
    const candidate = path.resolve(DIST_WEB, relPath);
    if (
      candidate.startsWith(DIST_WEB) &&
      fs.existsSync(candidate) &&
      fs.statSync(candidate).isFile()
    ) {
      const ext = path.extname(candidate);
      res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
      fs.createReadStream(candidate).pipe(res);
      return;
    }

    const indexHtml = path.join(DIST_WEB, "index.html");
    if (fs.existsSync(indexHtml)) {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      fs.createReadStream(indexHtml).pipe(res);
      return;
    }
  }

  sendJson(res, 404, { error: "Not found" });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Doppelganger server listening on http://127.0.0.1:${PORT} (runsRoot=${RUNS_ROOT})`);
});
