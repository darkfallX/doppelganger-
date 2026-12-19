import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export function resolveWindowsTaskkillPath(systemRoot?: string): string {
  const root = systemRoot || process.env.SystemRoot || "C:\\Windows";
  return path.win32.join(root, "System32", "taskkill.exe");
}

/**
 * Terminate a stray child process tree cleanly across Windows (`taskkill /T /F`)
 * and POSIX (`process.kill(-pid, "SIGKILL")` / fallback `pid`).
 */
export function killProcessTree(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) {
    return false;
  }

  try {
    // Check if process still exists before killing
    process.kill(pid, 0);
  } catch {
    return false;
  }

  if (process.platform === "win32") {
    try {
      execFileSync(resolveWindowsTaskkillPath(), ["/PID", String(pid), "/T", "/F"], {
        stdio: "ignore",
        windowsHide: true,
        timeout: 5000,
      });
      return true;
    } catch {
      try {
        process.kill(pid, "SIGKILL");
        return true;
      } catch {
        return false;
      }
    }
  }

  try {
    process.kill(-pid, "SIGKILL");
    return true;
  } catch {
    try {
      process.kill(pid, "SIGKILL");
      return true;
    } catch {
      return false;
    }
  }
}

export function makeRunTempTag(runId?: string): string {
  const cleaned = (runId || "default").replace(/[^A-Za-z0-9_-]+/g, "_").slice(0, 32);
  return cleaned || "default";
}

/**
 * Clean up all recorded stray child PIDs and any orphaned Doppelganger staging/seal directories
 * scoped strictly to the owning runId (or aged beyond `staleAgeMs`) so concurrent runs
 * never delete each other's active workspaces.
 */
export function cleanupOrphanedArtifacts(
  recordedPids: number[],
  activeStagingDir: string | null,
  options?: number | { runId?: string; maxAgeMs?: number }
): { terminatedPids: number[]; cleanedStagingDirs: string[] } {
  const runId = typeof options === "object" ? options.runId : undefined;
  // Default minimum age of 1 hour when sweeping unscoped directories so active parallel runs are never harmed.
  const maxAgeMs =
    typeof options === "number"
      ? options
      : options?.maxAgeMs ?? (runId ? 0 : 3_600_000);

  const terminatedPids: number[] = [];
  for (const pid of recordedPids) {
    if (killProcessTree(pid)) {
      terminatedPids.push(pid);
    }
  }

  const cleanedStagingDirs: string[] = [];
  const candidates = new Set<string>();
  if (activeStagingDir) {
    candidates.add(activeStagingDir);
  }

  const runPrefixSeal = runId ? `doppelganger-seal-${makeRunTempTag(runId)}-` : null;
  const runPrefixStage = runId ? `doppelganger-stage-${makeRunTempTag(runId)}-` : null;

  const tmpRoot = os.tmpdir();
  try {
    for (const entry of fs.readdirSync(tmpRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const matchesScoped =
        runPrefixSeal !== null &&
        (entry.name.startsWith(runPrefixSeal) || entry.name.startsWith(runPrefixStage!));
      const matchesLegacy =
        runPrefixSeal === null &&
        (entry.name.startsWith("doppelganger-seal-") || entry.name.startsWith("doppelganger-stage-"));

      if (!matchesScoped && !matchesLegacy) continue;

      const fullPath = path.join(tmpRoot, entry.name);
      if (maxAgeMs > 0) {
        const stat = fs.statSync(fullPath);
        if (Date.now() - stat.mtimeMs < maxAgeMs) continue;
      }
      candidates.add(fullPath);
    }
  } catch {
    // Ignore tmpdir listing failures
  }

  for (const dir of candidates) {
    try {
      if (fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
        cleanedStagingDirs.push(dir);
      }
    } catch {
      // Best-effort cleanup
    }
  }

  return { terminatedPids, cleanedStagingDirs };
}
