import { execFileSync } from "node:child_process";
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

export function resolveGitBinary(): string | null {
  const candidates =
    process.platform === "win32"
      ? [
          path.join(process.env.ProgramFiles || "C:\\Program Files", "Git", "cmd", "git.exe"),
          path.join(process.env.ProgramFiles || "C:\\Program Files", "Git", "bin", "git.exe"),
          path.join(process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)", "Git", "cmd", "git.exe"),
        ]
      : ["/usr/bin/git", "/usr/local/bin/git", "/opt/homebrew/bin/git"];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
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
