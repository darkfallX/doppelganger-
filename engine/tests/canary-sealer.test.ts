import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  areImplementationsIdentical,
  assessContamination,
  extractPublicContractStubs,
} from "../src/canary.js";
import { cleanupOrphanedArtifacts } from "../src/processTree.js";
import { resolvePortableRepoPath, scoutTargetModules } from "../src/scout.js";
import { sealModuleWorkspace } from "../src/sealer.js";
import { ensureAdditiveTestPullRequest } from "../src/sonar.js";

const PROJECT_ROOT = path.resolve(import.meta.dirname, "../..");
const FIXTURE_REPO = path.resolve(PROJECT_ROOT, "fixtures/target-lib");

describe("Clean-Room Sealer, Canary & Scout", () => {
  it("extracts public .d.ts stubs without leaking function bodies", () => {
    const src = fs.readFileSync(path.join(FIXTURE_REPO, "src/cronWindow.ts"), "utf8");
    const { dtsText, symbols } = extractPublicContractStubs(src);

    expect(dtsText).toContain("export declare function matchesCronUtc");
    expect(dtsText).not.toContain("value < end");
    expect(dtsText).not.toContain("matchField");
    expect(symbols.some((s) => s.name === "matchesCronUtc")).toBe(true);
  });

  it("never leaks function bodies when a documented function precedes a documented interface", () => {
    const adversarialSource = `
/**
 * Computes a value using a private algorithm.
 */
export function computeSecret(n: number): number {
  const SECRET_INTERNAL_FORMULA = 421337;
  if (n < 0) {
    return SECRET_INTERNAL_FORMULA * -1;
  }
  return n + SECRET_INTERNAL_FORMULA;
}

/**
 * Public output container.
 */
export interface PublicRecord {
  id: string;
  score: number;
}
`;
    const { dtsText, symbols } = extractPublicContractStubs(adversarialSource);
    expect(dtsText).toContain("export declare function computeSecret(n: number): number;");
    expect(dtsText).toContain("export interface PublicRecord");
    expect(dtsText).not.toContain("SECRET_INTERNAL_FORMULA");
    expect(dtsText).not.toContain("421337");
    expect(symbols.map((s) => s.name)).toEqual(["computeSecret", "PublicRecord"]);
  });

  it("handles complex TS syntax in AST extractor, portable repo resolution, and PR proof gating", async () => {
    const complexTs = `
const TOP_LIST = [1, 2, 3];
const TOP_STR = "ignore-me";

/** Generic result type */
export type GenericResult<T> = { ok: boolean; /* inline */ label: "v1" | \`v2\`; data: T[] };

/** Async generic function with template literals and escaped strings */
export async function fetchRecords<T>(ids: string[]): Promise<GenericResult<T> /* ret */ > {
  const secret = \`SECRET_TEMPLATE_BODY \${ids.map((s) => s.replace(/\\"/g, "")).join(",")}\`;
  return { ok: secret.length > 0, label: "v1", data: [] };
}

export interface ExtendedRecord /* note */ {
  id: string;
}

export function ambientDecl(x: number): number;
export const INTERNAL_FLAG = true;
`;
    const { dtsText, symbols } = extractPublicContractStubs(complexTs);
    expect(dtsText).toContain("export type GenericResult<T>");
    expect(dtsText).toContain("export declare function fetchRecords<T>(ids: string[])");
    expect(dtsText).toContain("export interface ExtendedRecord");
    expect(dtsText).toContain("export declare function ambientDecl(x: number): number;");
    expect(dtsText).not.toContain("SECRET_TEMPLATE_BODY");
    expect(dtsText).not.toContain("TOP_LIST");
    expect(symbols.map((s) => s.name)).toContain("fetchRecords");

    // Portable cross-OS repo path resolution
    expect(
      resolvePortableRepoPath(
        PROJECT_ROOT,
        "C:\\Users\\author\\doppelganger\\fixtures\\corekit-ts",
        "corekit-ts"
      )
    ).toBe(path.resolve(PROJECT_ROOT, "fixtures/corekit-ts"));
    expect(
      resolvePortableRepoPath(
        PROJECT_ROOT,
        "/home/judge/other/fixtures/corekit-ts",
        "corekit-ts"
      )
    ).toBe(path.resolve(PROJECT_ROOT, "fixtures/corekit-ts"));
    expect(
      resolvePortableRepoPath(PROJECT_ROOT, "C:\\nonexistent\\path", "strata-utils")
    ).toBe(path.resolve(PROJECT_ROOT, "fixtures/target-lib"));

    // PR gating refuses remote GitHub PR when allowGitHubPr is false
    const tmpStage = fs.mkdtempSync(path.join(os.tmpdir(), "doppelganger-pr-gate-"));
    try {
      const staged = await ensureAdditiveTestPullRequest({
        runId: "gate-test",
        repoPath: FIXTURE_REPO,
        moduleId: "src/slugify.ts",
        generatedTestPath: path.join(tmpStage, "slugify.doppelganger.test.ts"),
        generatedTestRelPath: "tests/slugify.doppelganger.test.ts",
        generatedTestCode: "import { describe, it, expect } from 'vitest';\n",
        outcomeSummary: "unverified draft",
        allowGitHubPr: false,
      });
      expect(staged.prNumber).toBeUndefined();
      expect(fs.existsSync(staged.stagedPath)).toBe(true);
    } finally {
      fs.rmSync(tmpStage, { recursive: true, force: true });
    }
  });

  it("detects identical implementations and isolates run-scoped temp directory cleanup", () => {
    expect(
      areImplementationsIdentical(
        "/* c1 */ export function f(x: number) { return x + 1; }",
        "export function f(x: number) {\n  // c2\n  return x + 1;\n}"
      )
    ).toBe(true);
    expect(
      areImplementationsIdentical(
        "export function f(x: number) { return x + 1; }",
        "export function f(x: number) { return x + 2; }"
      )
    ).toBe(false);

    const sealA = sealModuleWorkspace({
      moduleId: "src/a.ts",
      originalSource: "export function a(x: number): number { return x; }",
      testSource: "",
      repoName: "demo",
      runId: "scope-run-A",
    });
    const sealB = sealModuleWorkspace({
      moduleId: "src/b.ts",
      originalSource: "export function b(x: number): number { return x; }",
      testSource: "",
      repoName: "demo",
      runId: "scope-run-B",
    });

    try {
      cleanupOrphanedArtifacts([], null, { runId: "scope-run-A" });
      expect(fs.existsSync(sealA.sealDir)).toBe(false);
      expect(fs.existsSync(sealB.sealDir)).toBe(true);
    } finally {
      cleanupOrphanedArtifacts([], sealB.sealDir, { runId: "scope-run-B" });
    }
  });

  it("seals isolated temp dir with zero .git, node_modules, or original source", () => {
    const origSrc = fs.readFileSync(path.join(FIXTURE_REPO, "src/slugify.ts"), "utf8");
    const testSrc = fs.readFileSync(path.join(FIXTURE_REPO, "tests/slugify.test.ts"), "utf8");

    const sealed = sealModuleWorkspace({
      moduleId: "src/slugify.ts",
      originalSource: origSrc,
      testSource: testSrc,
      repoName: "strata-utils",
      variant: "primary",
    });

    try {
      const files = fs.readdirSync(sealed.sealDir);
      expect(files).toContain("contract.d.ts");
      expect(files).toContain("contract.test.ts");
      expect(files).toContain("MANIFEST.json");
      expect(files).not.toContain(".git");
      expect(files).not.toContain("node_modules");
      expect(files).not.toContain("slugify.ts");

      const renamedTest = fs.readFileSync(sealed.renamedTestPath, "utf8");
      expect(renamedTest).toContain('./twin-impl.js"');
      expect(renamedTest).not.toContain("../src/slugify");
    } finally {
      cleanupOrphanedArtifacts([], sealed.sealDir);
    }
  });

  it("detects alpha-renamed contamination above 0.80 while passing independent implementations", () => {
    const original = `
      export function sumBounded(items: number[], cap: number): number {
        let total = 0;
        for (const item of items) {
          if (item > 0) {
            total += Math.min(item, cap);
          }
        }
        return total;
      }
    `;
    // Renamed identifiers only -> structural canary must reject (> 0.80)
    const alphaRenamedCopy = `
      export function sumBounded(arr: number[], limit: number): number {
        let acc = 0;
        for (const elem of arr) {
          if (elem > 0) {
            acc += Math.min(elem, limit);
          }
        }
        return acc;
      }
    `;
    // Genuinely distinct implementation -> passes canary (< 0.80)
    const independentTwin = `
      export function sumBounded(values: number[], ceiling: number): number {
        return values
          .filter((n) => n > 0)
          .reduce((sum, n) => (n > ceiling ? sum + ceiling : sum + n), 0);
      }
    `;

    const copyCheck = assessContamination(original, alphaRenamedCopy, 0.8);
    expect(copyCheck.contaminated).toBe(true);
    expect(copyCheck.score).toBeGreaterThan(0.8);

    const cleanCheck = assessContamination(original, independentTwin, 0.8);
    expect(cleanCheck.contaminated).toBe(false);
    expect(cleanCheck.score).toBeLessThan(0.8);
  });

  it("scouts all 7 pure-TS modules in fixtures/target-lib deterministically", () => {
    const res = scoutTargetModules({ repoPath: FIXTURE_REPO, mode: "full" });
    expect(res.repoName).toBe("strata-utils");
    expect(res.modules.map((m) => m.moduleId)).toEqual([
      "src/byteSize.ts",
      "src/clampRange.ts",
      "src/cronWindow.ts",
      "src/duration.ts",
      "src/envConfig.ts",
      "src/queryCodec.ts",
      "src/slugify.ts",
    ]);
  });

  it("narrows moduleQueue via git diff in nightly mode since last checkpoint commit", () => {
    const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), "doppelganger-nightly-git-"));
    try {
      fs.mkdirSync(path.join(tmpRepo, "src"), { recursive: true });
      fs.mkdirSync(path.join(tmpRepo, "tests"), { recursive: true });
      fs.writeFileSync(path.join(tmpRepo, "package.json"), '{"name":"nightly-sample"}');
      fs.writeFileSync(path.join(tmpRepo, "src/alpha.ts"), "export function alpha(x: number): number { return x + 1; }\n");
      fs.writeFileSync(path.join(tmpRepo, "src/beta.ts"), "export function beta(x: number): number { return x * 2; }\n");

      const git = (args: string[]) =>
        execFileSync("git", args, { cwd: tmpRepo, stdio: "ignore", windowsHide: true });
      git(["init"]);
      git(["config", "user.email", "test@example.com"]);
      git(["config", "user.name", "NightShift"]);
      git(["add", "."]);
      git(["commit", "-m", "baseline"]);

      const baseSha = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
        cwd: tmpRepo,
        encoding: "utf8",
      }).trim();

      // Modify only beta.ts in commit #2
      fs.writeFileSync(path.join(tmpRepo, "src/beta.ts"), "export function beta(x: number): number { return x * 3; }\n");
      git(["add", "."]);
      git(["commit", "-m", "update beta"]);

      const nightly = scoutTargetModules({
        repoPath: tmpRepo,
        mode: "nightly",
        sinceCommit: baseSha,
      });
      expect(nightly.modules.map((m) => m.moduleId)).toEqual(["src/beta.ts"]);
    } finally {
      fs.rmSync(tmpRepo, { recursive: true, force: true });
    }
  });
});
