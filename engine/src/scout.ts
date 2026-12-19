import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export interface DiscoveredModule {
  moduleId: string;
  displayName: string;
  sourceAbsPath: string;
  testAbsPath: string | null;
  testFileRelPath: string | null;
  lineCount: number;
  exportCount: number;
}

function walkFiles(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (
      entry.name === "node_modules" ||
      entry.name === ".git" ||
      entry.name === "dist" ||
      entry.name === "build"
    ) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, out);
    } else {
      out.push(full);
    }
  }
  return out;
}

const GIT_CANDIDATES_WIN = ["C:\\Program Files\\Git\\cmd\\git.exe", "C:\\Program Files\\Git\\bin\\git.exe"];
const GIT_CANDIDATES_POSIX = ["/usr/bin/git", "/usr/local/bin/git", "/opt/homebrew/bin/git"];

export function resolveGitBinary(
  platform: NodeJS.Platform = process.platform,
  existsFn: (p: string) => boolean = fs.existsSync
): string | null {
  const list = platform === "win32" ? GIT_CANDIDATES_WIN : GIT_CANDIDATES_POSIX;
  return list.find((candidate) => existsFn(candidate)) ?? null;
}

/**
 * Resolve a checkpoint's stored `repoPath` portably across Windows, macOS, and Linux
 * even when the checkpoint was produced on a different machine's filesystem.
 */
export function resolvePortableRepoPath(
  projectRoot: string,
  storedRepoPath: string,
  repoName?: string
): string {
  const normalizedStored = storedRepoPath.replace(/\\/g, "/");
  // 1. Relative path stored directly (preferred portable format)
  if (!path.isAbsolute(storedRepoPath) && !/^[A-Za-z]:\//.test(normalizedStored)) {
    const relCandidate = path.resolve(projectRoot, normalizedStored);
    if (fs.existsSync(relCandidate)) return relCandidate;
  }
  // 2. Exact path exists on current host
  if (fs.existsSync(storedRepoPath)) return path.resolve(storedRepoPath);
  // 3. Extract trailing fixtures/<name> or target-repos/<name> suffix from another host's absolute path
  const subMatch = /(?:^|\/)((?:fixtures|target-repos)\/[A-Za-z0-9._-]+)\/?$/.exec(normalizedStored);
  if (subMatch) {
    const candidate = path.resolve(projectRoot, subMatch[1]);
    if (fs.existsSync(candidate)) return candidate;
  }
  // 4. Fallback by repoName inside fixtures/ or target-repos/
  if (repoName) {
    for (const base of ["fixtures", "target-repos"]) {
      const candidate = path.resolve(projectRoot, base, repoName);
      if (fs.existsSync(candidate)) return candidate;
    }
    if (repoName === "strata-utils") {
      const targetLib = path.resolve(projectRoot, "fixtures", "target-lib");
      if (fs.existsSync(targetLib)) return targetLib;
    }
  }
  return path.resolve(projectRoot, normalizedStored);
}

/**
 * Compute a deterministic SHA-256 hash manifest over all TypeScript/JavaScript source files
 * under `src/` (excluding tests) so Gatekeeper can cryptographically verify 0 production edits.
 */
export function computeSourceTreeManifest(repoPath: string): {
  fileCount: number;
  manifestSha256: string;
  fileHashes: Record<string, string>;
} {
  const absRepo = path.resolve(repoPath);
  const srcRoot = fs.existsSync(path.join(absRepo, "src")) ? path.join(absRepo, "src") : absRepo;
  const files = walkFiles(srcRoot)
    .filter((f) => /\.(ts|tsx|mts|cts|js|mjs|cjs)$/.test(f) && !/\.(test|spec|d)\./.test(f))
    .sort((a, b) => a.localeCompare(b, "en"));

  const fileHashes: Record<string, string> = {};
  const manifest = crypto.createHash("sha256");
  for (const absFile of files) {
    const rel = path.relative(absRepo, absFile).replace(/\\/g, "/");
    const content = fs.readFileSync(absFile);
    const digest = crypto.createHash("sha256").update(content).digest("hex");
    fileHashes[rel] = digest;
    manifest.update(`${rel}:${digest}\n`);
  }
  return {
    fileCount: files.length,
    manifestSha256: manifest.digest("hex"),
    fileHashes,
  };
}

function tryGitOutput(repoPath: string, args: string[]): string | null {
  if (!fs.existsSync(path.join(repoPath, ".git"))) return null;
  const gitBin = resolveGitBinary();
  if (!gitBin) return null;
  try {
    return execFileSync(gitBin, args, {
      cwd: repoPath,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true,
      timeout: 5000,
    }).trim();
  } catch {
    return null;
  }
}

export function getGitCommitPair(repoPath: string, fallbackBase?: string): {
  baseCommit: string;
  headCommit: string;
  isGitRepo: boolean;
} {
  const head = tryGitOutput(repoPath, ["rev-parse", "--short", "HEAD"]);
  if (!head) {
    return {
      baseCommit: fallbackBase || "local-snapshot",
      headCommit: "local-snapshot",
      isGitRepo: false,
    };
  }
  const prev =
    fallbackBase ||
    tryGitOutput(repoPath, ["rev-parse", "--short", "HEAD~1"]) ||
    head;
  return { baseCommit: prev, headCommit: head, isGitRepo: true };
}

/**
 * Agent 1 — Scout:
 * Discovers pure TypeScript modules in the target repository and pairs each with its test file.
 * In `nightly` mode when git history and a prior base commit exist, narrows queue to modules
 * modified since the previous shift checkpoint.
 */
export function scoutTargetModules(options: {
  repoPath: string;
  mode: "full" | "nightly";
  sinceCommit?: string;
}): {
  repoName: string;
  baseCommit: string;
  headCommit: string;
  modules: DiscoveredModule[];
} {
  const absRepo = path.resolve(options.repoPath);
  const pkgPath = path.join(absRepo, "package.json");
  let repoName = path.basename(absRepo);
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as { name?: string };
      if (pkg.name) repoName = pkg.name;
    } catch {
      // ignore invalid package.json
    }
  }

  const gitInfo = getGitCommitPair(absRepo, options.sinceCommit);

  let changedSet: Set<string> | null = null;
  if (options.mode === "nightly" && gitInfo.isGitRepo && options.sinceCommit) {
    const diffOut = tryGitOutput(absRepo, [
      "diff",
      "--name-only",
      `${options.sinceCommit}..HEAD`,
    ]);
    if (diffOut !== null) {
      changedSet = new Set(
        diffOut
          .split(/\r?\n/)
          .map((s) => s.trim().replace(/\\/g, "/"))
          .filter(Boolean)
      );
    }
  }

  const allFiles = walkFiles(absRepo);
  const testFiles = allFiles.filter((f) => /\.(test|spec)\.ts$/.test(f));

  const srcFiles = allFiles
    .filter((f) => {
      const rel = path.relative(absRepo, f).replace(/\\/g, "/");
      if (!rel.endsWith(".ts")) return false;
      if (rel.endsWith(".d.ts") || /\.(test|spec)\.ts$/.test(rel)) return false;
      if (rel === "src/index.ts" || rel.endsWith("/index.ts")) return false;
      if (!rel.startsWith("src/")) return false;
      if (changedSet && !changedSet.has(rel)) {
        // Also keep module if its paired test file changed
        const base = path.basename(rel, ".ts");
        const testChanged = [...changedSet].some((c) => c.includes(`/${base}.test.ts`) || c.includes(`/${base}.spec.ts`));
        if (!testChanged) return false;
      }
      return true;
    })
    .sort((a, b) => a.localeCompare(b));

  const modules: DiscoveredModule[] = srcFiles.map((absPath) => {
    const rel = path.relative(absRepo, absPath).replace(/\\/g, "/");
    const base = path.basename(rel, ".ts");
    const pairedTest =
      testFiles.find((tf) => path.basename(tf).startsWith(`${base}.test.`)) ??
      testFiles.find((tf) => path.basename(tf).startsWith(`${base}.spec.`)) ??
      null;

    const src = fs.readFileSync(absPath, "utf8");
    const exportCount = (src.match(/\bexport\s+(?:async\s+)?function\b/g) ?? []).length;

    return {
      moduleId: rel,
      displayName: base,
      sourceAbsPath: absPath,
      testAbsPath: pairedTest,
      testFileRelPath: pairedTest ? path.relative(absRepo, pairedTest).replace(/\\/g, "/") : null,
      lineCount: src.split(/\r?\n/).length,
      exportCount,
    };
  });

  return {
    repoName,
    baseCommit: gitInfo.baseCommit,
    headCommit: gitInfo.headCommit,
    modules,
  };
}
