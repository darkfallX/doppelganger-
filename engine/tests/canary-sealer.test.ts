import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { assessContamination, extractPublicContractStubs } from "../src/canary.js";
import { cleanupOrphanedArtifacts } from "../src/processTree.js";
import { scoutTargetModules } from "../src/scout.js";
import { sealModuleWorkspace } from "../src/sealer.js";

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
