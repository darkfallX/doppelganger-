import { execFile, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Worker } from "node:worker_threads";
import { pathToFileURL } from "node:url";

const PROJECT_ROOT = path.resolve(import.meta.dirname, "../..");

export interface TwinTestCheckResult {
  passed: boolean;
  output: string;
  passedCount: number;
  totalCount: number;
}

function parseVitestCounts(output: string): { passedCount: number; totalCount: number } {
  const clean = output.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "");
  const m = /Tests\s+(?:(\d+)\s+failed\s*\|\s*)?(\d+)\s+passed\s*\((\d+)\)/i.exec(clean);
  if (m) {
    return {
      passedCount: Number.parseInt(m[2], 10) || 0,
      totalCount: Number.parseInt(m[3], 10) || 0,
    };
  }
  const failOnly = /Tests\s+(\d+)\s+failed\s*\((\d+)\)/i.exec(clean);
  if (failOnly) {
    return { passedCount: 0, totalCount: Number.parseInt(failOnly[2], 10) || 0 };
  }
  return { passedCount: 0, totalCount: 0 };
}

/**
 * Execute the Sealer's package-renamed test suite against the Twin inside `sealDir`
 * using Vitest rooted at PROJECT_ROOT (so zero `node_modules/` ever enters `sealDir`).
 */
export async function runSealedTwinUnitTests(
  renamedTestPath: string,
  onSpawnPid?: (pid: number) => void,
  onExitPid?: (pid: number) => void
): Promise<TwinTestCheckResult> {
  const vitestEntry = path.resolve(PROJECT_ROOT, "node_modules/vitest/vitest.mjs");
  const sealRoot = path.dirname(renamedTestPath);
  const normalizedTarget = path.basename(renamedTestPath);

  const cleanEnv: NodeJS.ProcessEnv = { ...process.env };
  for (const key of Object.keys(cleanEnv)) {
    if (key.startsWith("VITEST")) delete cleanEnv[key];
  }

  return await new Promise<TwinTestCheckResult>((resolve) => {
    const child = spawn(
      process.execPath,
      [
        vitestEntry,
        "run",
        normalizedTarget,
        "--root",
        sealRoot,
        "--no-file-parallelism",
        "--reporter=verbose",
      ],
      {
        cwd: PROJECT_ROOT,
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
        env: {
          ...cleanEnv,
          TZ: "UTC",
          LC_ALL: "C",
          FORCE_COLOR: "0",
          NO_COLOR: "1",
        },
      }
    );

    if (child.pid) onSpawnPid?.(child.pid);

    let out = "";
    child.stdout?.on("data", (d: Buffer) => {
      out += d.toString("utf8");
    });
    child.stderr?.on("data", (d: Buffer) => {
      out += d.toString("utf8");
    });

    const timer = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {
        // ignore
      }
      if (child.pid) onExitPid?.(child.pid);
      resolve({ passed: false, output: `${out}\nTimed out after 30s`, passedCount: 0, totalCount: 0 });
    }, 30_000);

    child.on("close", (code) => {
      clearTimeout(timer);
      if (child.pid) onExitPid?.(child.pid);
      const counts = parseVitestCounts(out);
      resolve({
        passed: code === 0,
        output: out.slice(-2000),
        passedCount: counts.passedCount,
        totalCount: counts.totalCount,
      });
    });
  });
}

export interface DifferentialFuzzResult {
  kind: "verified" | "divergence" | "error";
  completed: number;
  fastCheckSeed: number;
  fastCheckPath: string;
  functionName?: string;
  args?: unknown[];
  argsJson?: string;
  originalResult?: string;
  twin1Result?: string;
  errorMessage?: string;
}

/**
 * Agent 4 — Differential Fuzzer:
 * Spawns `fuzzWorker.ts` inside an isolated Node `worker_threads` Worker using `tsx`
 * with a per-module watchdog timeout and progress callback that checkpoints seed + path.
 */
export async function runDifferentialFuzzWorker(options: {
  moduleId: string;
  originalPath: string;
  twinPath: string;
  contractDts: string;
  testSource: string;
  seed: number;
  fuzzRuns: number;
  resumeCompleted: number;
  timeoutMs: number;
  onProgress?: (completed: number, seed: number, pathStr: string) => void;
}): Promise<DifferentialFuzzResult> {
  const workerFile = path.resolve(import.meta.dirname, "fuzzWorkerBoot.mjs");

  return await new Promise<DifferentialFuzzResult>((resolve) => {
    let settled = false;
    const worker = new Worker(workerFile, {
      execArgv: [],
      workerData: {
        moduleId: options.moduleId,
        originalPath: options.originalPath,
        twinPath: options.twinPath,
        contractDts: options.contractDts,
        testSource: options.testSource,
        seed: options.seed,
        fuzzRuns: options.fuzzRuns,
        resumeCompleted: options.resumeCompleted,
      },
    });

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      void worker.terminate();
      resolve({
        kind: "error",
        completed: options.resumeCompleted,
        fastCheckSeed: options.seed,
        fastCheckPath: String(options.resumeCompleted),
        errorMessage: `Worker fuzzing exceeded ${options.timeoutMs}ms watchdog budget`,
      });
    }, options.timeoutMs);

    worker.on("message", (msg: Record<string, unknown>) => {
      if (msg.type === "progress") {
        options.onProgress?.(
          Number(msg.completed ?? 0),
          Number(msg.fastCheckSeed ?? options.seed),
          String(msg.fastCheckPath ?? "0")
        );
        return;
      }

      if (settled) return;
      settled = true;
      clearTimeout(timer);
      void worker.terminate();

      if (msg.type === "divergence") {
        resolve({
          kind: "divergence",
          completed: Number(msg.completed ?? 1),
          fastCheckSeed: Number(msg.fastCheckSeed ?? options.seed),
          fastCheckPath: String(msg.fastCheckPath ?? "0"),
          functionName: String(msg.functionName ?? ""),
          args: (msg.args as unknown[]) ?? [],
          argsJson: String(msg.argsJson ?? "[]"),
          originalResult: String(msg.originalResult ?? ""),
          twin1Result: String(msg.twin1Result ?? ""),
        });
      } else if (msg.type === "verified") {
        resolve({
          kind: "verified",
          completed: Number(msg.completed ?? options.fuzzRuns),
          fastCheckSeed: Number(msg.fastCheckSeed ?? options.seed),
          fastCheckPath: String(msg.fastCheckPath ?? String(options.fuzzRuns - 1)),
        });
      } else {
        resolve({
          kind: "error",
          completed: options.resumeCompleted,
          fastCheckSeed: options.seed,
          fastCheckPath: String(options.resumeCompleted),
          errorMessage: String(msg.message ?? "Unknown worker error"),
        });
      }
    });

    worker.on("error", (err: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        kind: "error",
        completed: options.resumeCompleted,
        fastCheckSeed: options.seed,
        fastCheckPath: String(options.resumeCompleted),
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    });
  });
}

/**
 * Evaluate a single module function call twice inside a clean deterministic subprocess
 * under `TZ=UTC` and `LC_ALL=C` to filter flaky timing/locale behavior.
 */
export async function evaluateDeterministically(
  moduleAbsPath: string,
  functionName: string,
  args: unknown[]
): Promise<{ deterministic: boolean; result: string }> {
  const script = `
    import fs from "node:fs";
    import { stripTypeScriptTypes } from "node:module";
    const raw = fs.readFileSync(${JSON.stringify(moduleAbsPath)}, "utf8");
    const js = stripTypeScriptTypes(raw, { mode: "strip" });
    const dataUrl = "data:text/javascript;base64," + Buffer.from(js, "utf8").toString("base64");
    const mod = await import(dataUrl);
    const fn = mod[${JSON.stringify(functionName)}];
    const args = ${JSON.stringify(args)};
    function ser(v) {
      if (v === undefined) return "undefined";
      if (typeof v === "number") return Number.isNaN(v) ? "NaN" : Object.is(v, -0) ? "0" : String(v);
      if (v && typeof v === "object") {
        if (Array.isArray(v)) return "[" + v.map(ser).join(",") + "]";
        return "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + ser(v[k])).join(",") + "}";
      }
      return JSON.stringify(v);
    }
    try {
      const r = fn(...args);
      console.log(JSON.stringify({ ok: true, out: ser(r) }));
    } catch (e) {
      const err = e instanceof Error ? e : new Error(String(e));
      console.log(JSON.stringify({ ok: false, out: "THROWS " + err.name + ": " + err.message }));
    }
  `;

  const runOnce = () =>
    new Promise<{ ok: boolean; out: string }>((resolve) => {
      const tmpEval = path.join(
        os.tmpdir(),
        `doppelganger-eval-${process.pid}-${crypto.randomBytes(6).toString("hex")}.mjs`
      );
      fs.writeFileSync(tmpEval, script, "utf8");
      execFile(
        process.execPath,
        [tmpEval],
        {
          cwd: PROJECT_ROOT,
          windowsHide: true,
          timeout: 10_000,
          env: { ...process.env, TZ: "UTC", LC_ALL: "C" },
        },
        (_err, stdout) => {
          try {
            fs.rmSync(tmpEval, { force: true });
          } catch {
            // ignore
          }
          try {
            const lastLine = stdout.trim().split(/\r?\n/).pop() || "";
            resolve(JSON.parse(lastLine) as { ok: boolean; out: string });
          } catch {
            resolve({ ok: false, out: "THROWS EvaluationError" });
          }
        }
      );
    });

  const [first, second] = await Promise.all([runOnce(), runOnce()]);
  return {
    deterministic: first.ok === second.ok && first.out === second.out,
    result: first.out,
  };
}

/**
 * Validate a Scribe-generated additive test against the unmodified Original source
 * inside an isolated temp directory (zero edits to the target repo).
 * Both `@pins-current-behavior` (`it(...)`) and `@doppelganger-suspected-bug` (`it.fails(...)`)
 * must compile and exit 0 under Vitest before Gatekeeper will stage or open a PR.
 */
export async function validateAdditiveTestInIsolation(options: {
  testCode: string;
  originalAbsPath: string;
  moduleBaseName: string;
  onSpawnPid?: (pid: number) => void;
  onExitPid?: (pid: number) => void;
}): Promise<TwinTestCheckResult> {
  const verifyDir = fs.mkdtempSync(path.join(os.tmpdir(), "doppelganger-scribe-verify-"));
  const targetUrl = pathToFileURL(options.originalAbsPath).href;
  const rewritten = options.testCode.replace(
    new RegExp(`(["'])\\.\\.\\/src\\/${options.moduleBaseName}(?:\\.[cm]?[jt]s)?\\1`, "g"),
    JSON.stringify(targetUrl)
  );
  const testFile = path.join(verifyDir, `${options.moduleBaseName}.doppelganger.test.ts`);
  fs.writeFileSync(testFile, rewritten, "utf8");

  try {
    return await runSealedTwinUnitTests(testFile, options.onSpawnPid, options.onExitPid);
  } finally {
    try {
      fs.rmSync(verifyDir, { recursive: true, force: true });
    } catch {
      // ignore temp cleanup errors
    }
  }
}

/**
 * Run Differential Killing Proof on a generated test against BOTH Original and AI Twin!
 * A discriminating test proves its value by:
 *   1. Passing on the intended implementation (Original OR Twin), AND
 *   2. Failing ("killing") on the competing implementation!
 * (For `it.fails` suspected-bug pins targeting Original, we evaluate the inner assertion directly
 *  as a standard `it(...)` test against both Original and Twin so `passesIntended` = Twin passes
 *  and `killsRival` = Original fails!)
 */
export async function runDifferentialKillingProof(options: {
  testCode: string;
  originalAbsPath: string;
  twinCode: string;
  moduleBaseName: string;
  intendedTarget: "original" | "twin";
  onSpawnPid?: (pid: number) => void;
  onExitPid?: (pid: number) => void;
}): Promise<{
  intendedTarget: "original" | "twin";
  rivalTarget: "original" | "twin";
  passesIntended: boolean;
  killsRival: boolean;
  verifiedAt: string;
  summary: string;
}> {
  const rivalTarget: "original" | "twin" = options.intendedTarget === "original" ? "twin" : "original";
  const verifyDir = fs.mkdtempSync(path.join(os.tmpdir(), "doppelganger-kill-proof-"));

  try {
    const twinPath = path.join(verifyDir, "twin-candidate.ts");
    fs.writeFileSync(twinPath, options.twinCode, "utf8");

    // Convert `it.fails(` to `it(` when measuring raw behavioural discrimination against Original vs Twin
    const normalizedAssertTest = options.testCode.replace(/\bit\.fails\s*\(/g, "it(");

    const runAgainst = async (targetPath: string): Promise<boolean> => {
      const targetUrl = pathToFileURL(targetPath).href;
      const rewritten = normalizedAssertTest.replace(
        new RegExp(`(["'])\\.\\.\\/src\\/${options.moduleBaseName}(?:\\.[cm]?[jt]s)?\\1`, "g"),
        JSON.stringify(targetUrl)
      );
      const testFile = path.join(verifyDir, `${options.moduleBaseName}.discriminate.test.ts`);
      fs.writeFileSync(testFile, rewritten, "utf8");
      const res = await runSealedTwinUnitTests(testFile, options.onSpawnPid, options.onExitPid);
      return res.passed;
    };

    const origPassed = await runAgainst(options.originalAbsPath);
    const twinPassed = await runAgainst(twinPath);

    const passesIntended = options.intendedTarget === "original" ? origPassed : twinPassed;
    const rivalPassed = rivalTarget === "original" ? origPassed : twinPassed;
    const killsRival = !rivalPassed;

    return {
      intendedTarget: options.intendedTarget,
      rivalTarget,
      passesIntended,
      killsRival,
      verifiedAt: new Date().toISOString(),
      summary:
        passesIntended && killsRival
          ? `Discriminating test verified: passes ${options.intendedTarget} and kills ${rivalTarget}.`
          : `Verification result: intended (${options.intendedTarget}) ${passesIntended ? "passed" : "failed"}, rival (${rivalTarget}) ${killsRival ? "killed" : "survived"}.`,
    };
  } finally {
    try {
      fs.rmSync(verifyDir, { recursive: true, force: true });
    } catch {
      // ignore temp cleanup errors
    }
  }
}

/**
 * Evaluate a user-supplied custom input live against BOTH Original and a preserved AI Twin
 * inside Twin Lab under fixed TZ=UTC and LC_ALL=C.
 */
export async function evaluateCustomInputPair(options: {
  originalAbsPath: string;
  twinCode: string;
  functionName: string;
  args: unknown[];
}): Promise<{
  originalResult: string;
  twinResult: string;
  disagreed: boolean;
  deterministic: boolean;
}> {
  const evalDir = fs.mkdtempSync(path.join(os.tmpdir(), "doppelganger-live-eval-"));
  try {
    const twinPath = path.join(evalDir, "twin-live.ts");
    fs.writeFileSync(twinPath, options.twinCode, "utf8");
    const [orig, twin] = await Promise.all([
      evaluateDeterministically(options.originalAbsPath, options.functionName, options.args),
      evaluateDeterministically(twinPath, options.functionName, options.args),
    ]);
    return {
      originalResult: orig.result,
      twinResult: twin.result,
      disagreed: orig.result !== twin.result,
      deterministic: orig.deterministic && twin.deterministic,
    };
  } finally {
    try {
      fs.rmSync(evalDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
}
