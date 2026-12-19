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
  failedCount: number;
  totalCount: number;
  infraError: boolean;
}

/**
 * Minimal scrubbed environment for executing untrusted target/twin code.
 * Strips all host API keys, tokens, and Vitest runner vars so untrusted code
 * can never read GEMINI_API_KEY, SONAR_TOKEN, GITHUB_TOKEN, or user secrets.
 */
export function buildSandboxedEnv(): NodeJS.ProcessEnv {
  const safe: NodeJS.ProcessEnv = {
    TZ: "UTC",
    LC_ALL: "C",
    FORCE_COLOR: "0",
    NO_COLOR: "1",
  };
  const allowKeys = ["PATH", "Path", "SystemRoot", "ComSpec", "TEMP", "TMP", "TMPDIR"];
  for (const key of allowKeys) {
    if (process.env[key]) safe[key] = process.env[key];
  }
  return safe;
}

function parseVitestCounts(output: string): {
  passedCount: number;
  failedCount: number;
  totalCount: number;
  infraError: boolean;
} {
  const clean = output.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "");
  for (const line of clean.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("Tests ")) continue;
    const parenIdx = trimmed.lastIndexOf("(");
    if (parenIdx < 0 || !trimmed.endsWith(")")) continue;
    const totalCount = Number.parseInt(trimmed.slice(parenIdx + 1, -1), 10) || 0;
    const body = trimmed.slice(6, parenIdx);
    const passedMatch = /(\d+) passed/i.exec(body);
    const expectedFailMatch = /(\d+) expected fail/i.exec(body);
    const failedMatch = /(\d+) failed/i.exec(body);
    const passedCount =
      (passedMatch ? Number.parseInt(passedMatch[1], 10) || 0 : 0) +
      (expectedFailMatch ? Number.parseInt(expectedFailMatch[1], 10) || 0 : 0);
    const failedCount = failedMatch ? Number.parseInt(failedMatch[1], 10) || 0 : 0;
    if (totalCount > 0 && passedCount + failedCount > 0) {
      return { passedCount, failedCount, totalCount, infraError: false };
    }
  }
  return { passedCount: 0, failedCount: 0, totalCount: 0, infraError: true };
}

/**
 * Execute the Sealer's package-renamed test suite against the Twin inside `sealDir`
 * using Vitest rooted at PROJECT_ROOT with a scrubbed, secret-free environment.
 */
export async function runSealedTwinUnitTests(
  renamedTestPath: string,
  onSpawnPid?: (pid: number) => void,
  onExitPid?: (pid: number) => void
): Promise<TwinTestCheckResult> {
  const vitestEntry = path.resolve(PROJECT_ROOT, "node_modules/vitest/vitest.mjs");
  const sealRoot = path.dirname(renamedTestPath);
  const normalizedTarget = path.basename(renamedTestPath);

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
        env: buildSandboxedEnv(),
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
      resolve({
        passed: false,
        output: `${out}\nTimed out after 30s`,
        passedCount: 0,
        failedCount: 0,
        totalCount: 0,
        infraError: true,
      });
    }, 30_000);

    child.on("close", (code) => {
      clearTimeout(timer);
      if (child.pid) onExitPid?.(child.pid);
      const counts = parseVitestCounts(out);
      const infraError =
        counts.infraError ||
        (code !== 0 && counts.failedCount === 0) ||
        /Timed out after|SyntaxError|Cannot find module|ERR_MODULE_NOT_FOUND|Transform failed/i.test(out);
      resolve({
        passed: code === 0 && counts.totalCount > 0 && counts.failedCount === 0 && !infraError,
        output: out.slice(-2000),
        passedCount: counts.passedCount,
        failedCount: counts.failedCount,
        totalCount: counts.totalCount,
        infraError,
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
      env: buildSandboxedEnv(),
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

export function serializeJsValueLiteral(value: unknown): string {
  if (value === undefined) return "undefined";
  if (typeof value === "number") {
    if (Number.isNaN(value)) return "Number.NaN";
    if (value === Infinity) return "Number.POSITIVE_INFINITY";
    if (value === -Infinity) return "Number.NEGATIVE_INFINITY";
    if (Object.is(value, -0)) return "-0";
    return String(value);
  }
  if (typeof value === "boolean" || value === null) return String(value);
  if (typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => serializeJsValueLiteral(item)).join(", ")}]`;
  }
  if (typeof value === "object") {
    const entries = Object.keys(value as Record<string, unknown>)
      .sort((a, b) => a.localeCompare(b, "en"))
      .map(
        (k) => `${JSON.stringify(k)}: ${serializeJsValueLiteral((value as Record<string, unknown>)[k])}`
      );
    return `{ ${entries.join(", ")} }`;
  }
  return "undefined";
}

/**
 * Evaluate a single module function call twice inside a clean Node 22 `--permission`
 * sandboxed subprocess under fixed `TZ=UTC` and `LC_ALL=C` (read-only allowlist for the
 * single module + eval script, zero write/child-process/worker permissions, scrubbed env).
 */
export async function evaluateDeterministically(
  moduleAbsPath: string,
  functionName: string,
  args: unknown[]
): Promise<{ deterministic: boolean; result: string }> {
  const argsLiteral = serializeJsValueLiteral(args);
  const script = `
    import fs from "node:fs";
    import { stripTypeScriptTypes } from "node:module";
    const raw = fs.readFileSync(${JSON.stringify(moduleAbsPath)}, "utf8");
    const js = stripTypeScriptTypes(raw, { mode: "strip" });
    const dataUrl = "data:text/javascript;base64," + Buffer.from(js, "utf8").toString("base64");
    const mod = await import(dataUrl);
    const fn = mod[${JSON.stringify(functionName)}];
    const args = ${argsLiteral};
    function ser(v) {
      if (v === undefined) return "undefined";
      if (typeof v === "number") return Number.isNaN(v) ? "NaN" : Object.is(v, -0) ? "0" : String(v);
      if (v && typeof v === "object") {
        if (Array.isArray(v)) return "[" + v.map(ser).join(",") + "]";
        return "{" + Object.keys(v).sort((a, b) => a.localeCompare(b, "en")).map((k) => JSON.stringify(k) + ":" + ser(v[k])).join(",") + "}";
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
      const resolvedMod = path.resolve(moduleAbsPath);
      const resolvedEval = path.resolve(tmpEval);
      execFile(
        process.execPath,
        [
          "--permission",
          `--allow-fs-read=${resolvedMod}`,
          `--allow-fs-read=${resolvedEval}`,
          resolvedEval,
        ],
        {
          cwd: os.tmpdir(),
          windowsHide: true,
          timeout: 10_000,
          env: buildSandboxedEnv(),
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

    const runAgainst = async (targetPath: string, suffix: string): Promise<TwinTestCheckResult> => {
      const targetUrl = pathToFileURL(targetPath).href;
      const rewritten = normalizedAssertTest.replace(
        new RegExp(`(["'])\\.\\.\\/src\\/${options.moduleBaseName}(?:\\.[cm]?[jt]s)?\\1`, "g"),
        JSON.stringify(targetUrl)
      );
      const testFile = path.join(verifyDir, `${options.moduleBaseName}.${suffix}.discriminate.test.ts`);
      fs.writeFileSync(testFile, rewritten, "utf8");
      return await runSealedTwinUnitTests(testFile, options.onSpawnPid, options.onExitPid);
    };

    const [origRes, twinRes] = await Promise.all([
      runAgainst(options.originalAbsPath, "orig"),
      runAgainst(twinPath, "twin"),
    ]);

    const intendedRes = options.intendedTarget === "original" ? origRes : twinRes;
    const rivalRes = rivalTarget === "original" ? origRes : twinRes;

    // Strict Differential Killing Proof:
    // - Intended target must cleanly pass >= 1 test with zero infrastructure/import errors.
    // - Rival target must fail >= 1 test assertion cleanly (never counting timeouts/syntax/import crashes as a kill!).
    const passesIntended =
      intendedRes.passed && intendedRes.passedCount >= 1 && !intendedRes.infraError;
    const killsRival =
      !rivalRes.passed && rivalRes.failedCount >= 1 && !rivalRes.infraError;

    return {
      intendedTarget: options.intendedTarget,
      rivalTarget,
      passesIntended,
      killsRival,
      verifiedAt: new Date().toISOString(),
      summary:
        passesIntended && killsRival
          ? `Discriminating test verified: passes ${options.intendedTarget} (${intendedRes.passedCount}/${intendedRes.totalCount}) and kills ${rivalTarget} (${rivalRes.failedCount} assertion failure).`
          : intendedRes.infraError || rivalRes.infraError
            ? `Verification aborted due to execution/infrastructure error (intended infraError=${intendedRes.infraError}, rival infraError=${rivalRes.infraError}).`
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
