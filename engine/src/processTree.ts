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

/**
 * Clean up all recorded stray child PIDs and any orphaned Doppelganger staging/seal directories.
 */
export function cleanupOrphanedArtifacts(
  recordedPids: number[],
  activeStagingDir: string | null,
  maxAgeMs = 0
): { terminatedPids: number[]; cleanedStagingDirs: string[] } {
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

  const tmpRoot = os.tmpdir();
  try {
    for (const entry of fs.readdirSync(tmpRoot, { withFileTypes: true })) {
      if (
        entry.isDirectory() &&
        (entry.name.startsWith("doppelganger-seal-") || entry.name.startsWith("doppelganger-stage-"))
      ) {
        const fullPath = path.join(tmpRoot, entry.name);
        if (maxAgeMs > 0) {
          const stat = fs.statSync(fullPath);
          if (Date.now() - stat.mtimeMs < maxAgeMs) continue;
        }
        candidates.add(fullPath);
      }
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
