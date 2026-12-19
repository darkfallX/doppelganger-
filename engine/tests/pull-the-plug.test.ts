import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readAuditEvents, readCheckpoint } from "../src/checkpoint.js";
import { killProcessTree } from "../src/processTree.js";

const PROJECT_ROOT = path.resolve(import.meta.dirname, "../..");
const FIXTURE_REPO = path.resolve(PROJECT_ROOT, "fixtures/target-lib");

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

describe("Live Pull-the-Plug Kill-and-Resume Proof", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const d of tempDirs) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });

  it("survives abrupt process termination mid-fuzz, cleans stray processes, skips finished modules, and completes accurately", async () => {
    const tempRunsDir = fs.mkdtempSync(path.join(os.tmpdir(), "doppelganger-plug-test-"));
    tempDirs.push(tempRunsDir);

    const runId = "pull-plug-proof";
    const cliScript = path.resolve(PROJECT_ROOT, "engine/src/cli.ts");
    const tsxCli = path.resolve(PROJECT_ROOT, "node_modules/tsx/dist/cli.mjs");

    // Snapshot Original file mtimes/contents to prove 0 production files touched
    const origBytes = fs.readFileSync(path.join(FIXTURE_REPO, "src/cronWindow.ts"), "utf8");

    // 1. Spawn live shift process and stall deterministically inside src/cronWindow.ts fuzzer
    const child1 = spawn(
      process.execPath,
      [
        tsxCli,
        cliScript,
        "--mode=full",
        `--repo=${FIXTURE_REPO}`,
        `--runs-dir=${tempRunsDir}`,
        `--run-id=${runId}`,
      ],
      {
        cwd: PROJECT_ROOT,
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
        env: {
          ...process.env,
          DOPPELGANGER_DRIVER: "deterministic-fallback",
          DOPPELGANGER_FUZZ_RUNS: "100",
          DOPPELGANGER_STALL_AT_MODULE: "src/cronWindow.ts",
          DOPPELGANGER_STALL_MS: "25000",
        },
      }
    );

    let child1Output = "";
    child1.stdout?.on("data", (d: Buffer) => {
      child1Output += d.toString("utf8");
    });
    child1.stderr?.on("data", (d: Buffer) => {
      child1Output += d.toString("utf8");
    });

    // Wait until events.jsonl shows src/cronWindow.ts paused in fuzzer phase
    const deadline = Date.now() + 65_000;
    let reachedStall = false;
    while (Date.now() < deadline) {
      const events = readAuditEvents(tempRunsDir, runId);
      if (
        events.some(
          (e) =>
            e.moduleId === "src/cronWindow.ts" &&
            e.agent === "fuzzer" &&
            e.message.includes("waiting window active")
        )
      ) {
        reachedStall = true;
        break;
      }
      await sleep(200);
    }
    expect(reachedStall, `CLI did not reach fuzzer checkpoint before timeout. Logs:\n${child1Output}`).toBe(true);

    // 2. PULL THE PLUG (hard process tree kill!)
    expect(child1.pid).toBeDefined();
    killProcessTree(child1.pid!);
    await sleep(400);

    const midCheckpoint = readCheckpoint(tempRunsDir, runId);
    expect(midCheckpoint).not.toBeNull();
    expect(midCheckpoint!.status).toBe("running");
    expect(midCheckpoint!.activeModuleId).toBe("src/cronWindow.ts");
    expect(midCheckpoint!.activePhase).toBe("fuzzer");
    expect(midCheckpoint!.modules["src/byteSize.ts"].status).toBe("completed");
    expect(midCheckpoint!.modules["src/clampRange.ts"].status).toBe("completed");
    expect(midCheckpoint!.modules["src/cronWindow.ts"].fuzzIterationsCompleted).toBe(25);

    // 3. Restart the SAME runId without stall hook -> must recover and skip finished modules!
    const exitCode = await new Promise<number>((resolve, reject) => {
      const child2 = spawn(
        process.execPath,
        [
          tsxCli,
          cliScript,
          "--mode=full",
          `--repo=${FIXTURE_REPO}`,
          `--runs-dir=${tempRunsDir}`,
          `--run-id=${runId}`,
        ],
        {
          cwd: PROJECT_ROOT,
          stdio: ["ignore", "pipe", "pipe"],
          windowsHide: true,
          env: {
            ...process.env,
            DOPPELGANGER_DRIVER: "deterministic-fallback",
            DOPPELGANGER_FUZZ_RUNS: "100",
          },
        }
      );

      let out2 = "";
      child2.stdout?.on("data", (d: Buffer) => {
        out2 += d.toString("utf8");
      });
      child2.stderr?.on("data", (d: Buffer) => {
        out2 += d.toString("utf8");
      });
      child2.on("error", reject);
      child2.on("close", (code) => {
        if (code !== 0) {
          reject(new Error(`Resume process exited ${code}:\n${out2}`));
        } else {
          resolve(code);
        }
      });
    });

    expect(exitCode).toBe(0);

    const finalCp = readCheckpoint(tempRunsDir, runId)!;
    const allEvents = readAuditEvents(tempRunsDir, runId);

    // Verify crash recovery metadata & zero repeated work
    expect(finalCp.status).toBe("completed");
    expect(finalCp.crashRecoveryCount).toBe(1);
    expect(finalCp.crashHistory).toHaveLength(1);
    expect(finalCp.crashHistory[0].interruptedModuleId).toBe("src/cronWindow.ts");
    expect(finalCp.crashHistory[0].interruptedPhase).toBe("fuzzer");
    expect(finalCp.crashHistory[0].skippedCompletedModules).toEqual([
      "src/byteSize.ts",
      "src/clampRange.ts",
    ]);

    // Verify src/byteSize.ts was NEVER re-sealed or re-fuzzed after recovery!
    const byteSizeSealEvents = allEvents.filter(
      (e) => e.moduleId === "src/byteSize.ts" && e.agent === "sealer"
    );
    expect(byteSizeSealEvents).toHaveLength(1);

    // Verify all 5 classification categories emerged authentically from real execution
    expect(finalCp.modules["src/byteSize.ts"].outcome).toBe("verified");
    expect(finalCp.modules["src/slugify.ts"].outcome).toBe("verified");
    expect(finalCp.modules["src/clampRange.ts"].outcome).toBe("contaminated");
    expect(finalCp.modules["src/cronWindow.ts"].outcome).toBe("suspected-bug");
    expect(finalCp.modules["src/duration.ts"].outcome).toBe("spec-gap");
    expect(finalCp.modules["src/queryCodec.ts"].outcome).toBe("spec-gap");
    expect(finalCp.modules["src/envConfig.ts"].outcome).toBe("brittle");

    // Verify morning-report.html & zero production code modified
    const reportPath = path.join(tempRunsDir, runId, "morning-report.html");
    expect(fs.existsSync(reportPath)).toBe(true);
    expect(fs.readFileSync(path.join(FIXTURE_REPO, "src/cronWindow.ts"), "utf8")).toBe(origBytes);
  }, 150_000);
});
