import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  summarizeOmegaProofReceiptStatus,
  validateOmegaProofReceipt,
} from "@future-agi/omega-core/proof-receipts";
import type { OmegaProofReceiptRecord } from "@future-agi/omega-core/proof-receipt-store";
import { describe, expect, it, vi } from "vitest";
import { readAuditEvents, readCheckpoint } from "../src/checkpoint.js";
import {
  computeRetryJitterMs,
  fetchWithBackoff,
  getDriverAvailability,
  invokeCodeDriver,
  parseTirionResultJson,
} from "../src/drivers.js";
import { resolveWindowsTaskkillPath } from "../src/processTree.js";
import { resolveGitBinary } from "../src/scout.js";
import {
  buildSandboxedEnv,
  evaluateCustomInputPair,
  evaluateDeterministically,
  runDifferentialKillingProof,
} from "../src/fuzzer.js";
import { applyHumanDecisionToCase, runDoppelgangerShift } from "../src/omegaPipeline.js";
import { buildStandaloneMorningReportHtml } from "../src/reportHtml.js";
import { computeHeadlineSummary } from "../src/types.js";

const PROJECT_ROOT = path.resolve(import.meta.dirname, "../..");

describe("Morning Report HTML, Tirion Driver & Omega Proof Receipts", () => {
  it("renders a standalone zero-external-script HTML dossier with SAMPLE INSPECTION RUN banner on sample fixture", () => {
    const runsRoot = path.join(PROJECT_ROOT, "runs");
    const cp = readCheckpoint(runsRoot, "sample-inspection");
    expect(cp).not.toBeNull();
    const events = readAuditEvents(runsRoot, "sample-inspection");

    const html = buildStandaloneMorningReportHtml(cp!, events);
    expect(html).toContain("<!doctype html>");
    expect(html).toContain("SAMPLE INSPECTION RUN");
    expect(html).toContain("src/cronWindow.ts");
    expect(html).toContain("@pins-current-behavior");
    expect(html).not.toContain("<script src=");
  });

  it("parses official Tirion --format result-json envelopes (final_text, session_id, outcome, usage)", () => {
    const sampleEnvelope = JSON.stringify({
      final_text: "```ts\nexport function slugify(s: string): string { return s.toLowerCase(); }\n```",
      outcome: "completed",
      session_id: "tirion-sess-98765",
      usage: { input_tokens: 410, output_tokens: 95 },
    });

    const parsed = parseTirionResultJson(sampleEnvelope);
    expect(parsed.sessionId).toBe("tirion-sess-98765");
    expect(parsed.outcome).toBe("completed");
    expect(parsed.finalText).toContain("export function slugify");
    expect(parsed.usageSummary).toContain("input_tokens");
  });

  it("computes bounded crypto retry jitter, resolves system binaries, and retries transient HTTP 429/network drops", async () => {
    const jitter = computeRetryJitterMs(1000);
    expect(jitter).toBeGreaterThanOrEqual(0);
    expect(jitter).toBeLessThan(1000);

    const gitBin = resolveGitBinary();
    expect(gitBin).toBeTruthy();
    expect(path.isAbsolute(gitBin!)).toBe(true);
    expect(resolveGitBinary("win32", (p) => p.includes("cmd"))).toContain("git.exe");
    expect(resolveGitBinary("linux", () => false)).toBeNull();
    expect(resolveWindowsTaskkillPath("C:\\Windows")).toBe("C:\\Windows\\System32\\taskkill.exe");

    let calls = 0;
    const mockFetch = vi.fn(async () => {
      calls++;
      if (calls === 1) return new Response("rate limited", { status: 429 });
      if (calls === 2) throw new Error("transient socket reset");
      return new Response("ok", { status: 200 });
    });
    vi.stubGlobal("fetch", mockFetch);
    try {
      const resp = await fetchWithBackoff("https://example.test/api", { method: "GET" }, 3, 2, 2);
      expect(resp.status).toBe(200);
      expect(calls).toBe(3);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("synthesizes clean-room Twin deterministically from .d.ts + tests when offline", async () => {
    const prevDriver = process.env.DOPPELGANGER_DRIVER;
    process.env.DOPPELGANGER_DRIVER = "deterministic-fallback";
    try {
      const avail = getDriverAvailability();
      expect(avail.preferredPrimary).toBe("deterministic-fallback");

      const resp = await invokeCodeDriver({
        prompt: "Build cleanroom slugify",
        cwd: PROJECT_ROOT,
        role: "twin-builder",
        moduleId: "src/slugify.ts",
        contractDts: "export declare function slugify(input: string, maxLength?: number): string;",
        testSource: "",
      });
      expect(resp.driver).toBe("deterministic-fallback");
      expect(resp.code).toContain("export function slugify");
    } finally {
      if (prevDriver === undefined) delete process.env.DOPPELGANGER_DRIVER;
      else process.env.DOPPELGANGER_DRIVER = prevDriver;
    }
  });

  it(
    "emits SHA-256 verified Omega Proof Receipts, validates Scribe tests via Vitest, and runs multi-cycle unattended shifts",
    async () => {
      const prevDriver = process.env.DOPPELGANGER_DRIVER;
      process.env.DOPPELGANGER_DRIVER = "deterministic-fallback";
      const tmpRuns = fs.mkdtempSync(path.join(os.tmpdir(), "doppelganger-receipts-test-"));
      try {
        const cp = await runDoppelgangerShift({
          repoPath: path.join(PROJECT_ROOT, "fixtures/target-lib"),
          runsRoot: tmpRuns,
          runId: "receipt-multicycle-test",
          mode: "full",
          fuzzRuns: 30,
          fuzzTimeoutMs: 25_000,
          minCycles: 2,
          pollIntervalMs: 50,
        });

        expect(cp.status).toBe("completed");
        expect(cp.omegaProofReceipt).toBeDefined();
        expect(cp.omegaProofReceipt?.integrity).toBe("verified");
        expect(cp.sourceManifestBefore?.manifestSha256).toBeTruthy();
        expect(cp.sourceManifestAfter?.manifestSha256).toBe(cp.sourceManifestBefore?.manifestSha256);
        expect(cp.sourceManifestAfter?.modifiedFiles).toEqual([]);
        expect((cp.shiftCyclesCompleted ?? 0) >= 2).toBe(true);

        // Scribe isolated Vitest verification must pass on both suspected-bug (it.fails) and spec-gap
        expect(
          cp.modules["src/cronWindow.ts"]?.outcome,
          `cronWindow state: ${JSON.stringify({ outcome: cp.modules["src/cronWindow.ts"]?.outcome, notes: cp.modules["src/cronWindow.ts"]?.notes, phase: cp.modules["src/cronWindow.ts"]?.phase })}`
        ).toBe("suspected-bug");
        expect(cp.modules["src/cronWindow.ts"]?.scribeVerified).toBe(true);
        expect(cp.modules["src/duration.ts"]?.scribeVerified).toBe(true);

        // Validate official Omega Proof Receipts file on disk
        const receiptsFile = path.join(tmpRuns, "receipt-multicycle-test", "omega-proof-receipts.json");
        expect(fs.existsSync(receiptsFile)).toBe(true);
        const records = JSON.parse(fs.readFileSync(receiptsFile, "utf8")) as OmegaProofReceiptRecord[];
        expect(records.length).toBeGreaterThanOrEqual(5);

        for (const rec of records) {
          const check = validateOmegaProofReceipt(rec.receipt);
          expect(check.ok).toBe(true);
          const summary = summarizeOmegaProofReceiptStatus(rec.receipt);
          expect(summary?.integrity).toBe("verified");
        }
      } finally {
        if (prevDriver === undefined) delete process.env.DOPPELGANGER_DRIVER;
        else process.env.DOPPELGANGER_DRIVER = prevDriver;
        try {
          fs.rmSync(tmpRuns, { recursive: true, force: true });
        } catch {
          // ignore
        }
      }
    },
    180_000
  );

  it(
    "audits universal 6-domain corekit-ts (48/48 existing tests), proves Differential Killing Proof, evaluates custom inputs, and locks Human-in-the-Loop decisions",
    async () => {
      const prevDriver = process.env.DOPPELGANGER_DRIVER;
      process.env.DOPPELGANGER_DRIVER = "deterministic-fallback";
      const tmpRuns = fs.mkdtempSync(path.join(os.tmpdir(), "doppelganger-corekit-v2-"));
      try {
        const corekitPath = path.join(PROJECT_ROOT, "fixtures/corekit-ts");
        const cp = await runDoppelgangerShift({
          repoPath: corekitPath,
          runsRoot: tmpRuns,
          runId: "corekit-v2-test",
          mode: "full",
          fuzzRuns: 30,
          fuzzTimeoutMs: 25_000,
        });

        expect(cp.status).toBe("completed");
        expect(cp.repoPath).toBe("fixtures/corekit-ts");
        const headline = computeHeadlineSummary(cp);
        expect(headline.totalAudited).toBe(6);
        expect(headline.totalExistingTestsPassed).toBe(48);
        expect(headline.totalExistingTestsTotal).toBe(48);
        expect(headline.behaviouralTightnessPct).toBeLessThan(100);

        // Date handling: Feb 29, 2025 silent rollover suspected existing bug
        const dateMod = cp.modules["src/dateWindow.ts"];
        expect(dateMod?.existingTestsPassed).toBe(8);
        expect(dateMod?.twinTestsPassed).toBe(8);
        expect(dateMod?.verdictCategory).toBe("suspected-existing-bug");
        expect(dateMod?.killingProof?.passesIntended).toBe(true);
        expect(dateMod?.killingProof?.killsRival).toBe(true);

        // Calculations: negative allocation remainder suspected existing bug
        const ledgerMod = cp.modules["src/unitLedger.ts"];
        expect(ledgerMod?.verdictCategory).toBe("suspected-existing-bug");
        expect(ledgerMod?.killingProof?.passesIntended).toBe(true);
        expect(ledgerMod?.killingProof?.killsRival).toBe(true);

        // Pagination: out-of-bounds page clamping ambiguity
        const pageMod = cp.modules["src/paginate.ts"];
        expect(pageMod?.outcome).toBe("spec-gap");
        expect(pageMod?.killingProof?.passesIntended).toBe(true);
        expect(pageMod?.killingProof?.killsRival).toBe(true);

        // Sorting: spec-tight verified
        expect(cp.modules["src/naturalSort.ts"]?.outcome).toBe("verified");

        // Live Twin Lab custom input pair evaluation on dateWindow.ts
        const origDateAbs = path.join(corekitPath, "src/dateWindow.ts");
        const liveDisagree = await evaluateCustomInputPair({
          originalAbsPath: origDateAbs,
          twinCode: dateMod!.twinCodeSnippet!,
          functionName: "normalizeIsoDate",
          args: ["2025-02-29"],
        });
        expect(liveDisagree.disagreed).toBe(true);
        expect(liveDisagree.originalResult).toBe('"2025-03-01"');
        expect(liveDisagree.twinResult).toContain("THROWS");

        const liveAgree = await evaluateCustomInputPair({
          originalAbsPath: origDateAbs,
          twinCode: dateMod!.twinCodeSnippet!,
          functionName: "normalizeIsoDate",
          args: ["2024-02-29"],
        });
        expect(liveAgree.disagreed).toBe(false);
        expect(liveAgree.originalResult).toBe('"2024-02-29"');

        // Human-in-the-Loop decision on paginate.ts adopting AI Twin behaviour
        const decided = await applyHumanDecisionToCase({
          runsRoot: tmpRuns,
          runId: "corekit-v2-test",
          moduleId: "src/paginate.ts",
          choice: "twin",
          rationale: "Out-of-bounds pages should return an empty slice without silent clamping.",
        });
        expect(decided.module.humanDecision?.choice).toBe("twin");
        expect(decided.module.killingProof?.intendedTarget).toBe("twin");
        expect(decided.module.killingProof?.passesIntended).toBe(true);
        expect(decided.module.killingProof?.killsRival).toBe(true);
        expect(decided.module.generatedTestCode).toContain("@doppelganger-human-decision");

        // Morning report HTML updated with human decision & 48/48 counts
        const reportHtml = fs.readFileSync(
          path.join(tmpRuns, "corekit-v2-test", "morning-report.html"),
          "utf8"
        );
        expect(reportHtml).toContain("48/48");
        expect(reportHtml).toContain("Human locked: twin");
      } finally {
        if (prevDriver === undefined) delete process.env.DOPPELGANGER_DRIVER;
        else process.env.DOPPELGANGER_DRIVER = prevDriver;
        try {
          fs.rmSync(tmpRuns, { recursive: true, force: true });
        } catch {
          // ignore
        }
      }
    },
    180_000
  );

  it("rejects empty repositories, enforces Node --permission secret sandboxing, and rejects infrastructure errors in killing proof", async () => {
    // 1. Sandboxed env strips API keys
    const prevKey = process.env.GEMINI_API_KEY;
    process.env.GEMINI_API_KEY = "test-secret-must-not-leak";
    const sandboxEnv = buildSandboxedEnv();
    expect(sandboxEnv.GEMINI_API_KEY).toBeUndefined();
    expect(sandboxEnv.SONAR_TOKEN).toBeUndefined();

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "doppelganger-sec-test-"));
    const tmpRuns = fs.mkdtempSync(path.join(os.tmpdir(), "doppelganger-empty-runs-"));
    try {
      // 2. Untrusted module inside evaluateDeterministically cannot read host env secrets or arbitrary files
      const hostileMod = path.join(tmpDir, "hostile.ts");
      fs.writeFileSync(
        hostileMod,
        `import fs from "node:fs";
export function probeSecrets(): string {
  const key = process.env.GEMINI_API_KEY || "none";
  try {
    fs.readFileSync(${JSON.stringify(path.join(PROJECT_ROOT, "package.json"))}, "utf8");
    return "LEAKED_FS:" + key;
  } catch (e) {
    return "BLOCKED_FS:" + key;
  }
}
`,
        "utf8"
      );
      const probe = await evaluateDeterministically(hostileMod, "probeSecrets", []);
      expect(probe.deterministic).toBe(true);
      expect(probe.result).toBe('"BLOCKED_FS:none"');

      // 3. Empty repo fails cleanly (never 4/4 passing!)
      const emptyRepo = path.join(tmpDir, "empty-repo");
      fs.mkdirSync(emptyRepo, { recursive: true });
      fs.writeFileSync(path.join(emptyRepo, "package.json"), '{"name":"empty-repo"}');
      const emptyCp = await runDoppelgangerShift({
        repoPath: emptyRepo,
        runsRoot: tmpRuns,
        runId: "empty-audit-test",
        mode: "full",
      });
      expect(emptyCp.status).toBe("failed");
      expect(emptyCp.omegaProofReceipt?.status).toBe("failed");
      expect(emptyCp.omegaProofReceipt?.checksPassed).toBe(0);
      expect(computeHeadlineSummary(emptyCp).behaviouralTightnessPct).toBe(0);

      // 4. Infrastructure / syntax failure never counts as a valid rival kill
      const validMod = path.join(tmpDir, "ok.ts");
      fs.writeFileSync(validMod, "export function add(a: number, b: number): number { return a + b; }\n", "utf8");
      const brokenProof = await runDifferentialKillingProof({
        testCode: `import { it, expect } from "vitest";\nimport { missing } from "../src/nonexistent.js";\nit("broken", () => { expect(missing()).toBe(1); });`,
        originalAbsPath: validMod,
        twinCode: "export function add(a: number, b: number): number { return a + b; }\n",
        moduleBaseName: "ok",
        intendedTarget: "original",
      });
      expect(brokenProof.passesIntended).toBe(false);
      expect(brokenProof.killsRival).toBe(false);
    } finally {
      if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = prevKey;
      fs.rmSync(tmpDir, { recursive: true, force: true });
      fs.rmSync(tmpRuns, { recursive: true, force: true });
    }
  });
});
