import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import type { AuditEvent, ShiftCheckpoint } from "./types.js";

export function getRunDir(runsRoot: string, runId: string): string {
  return path.join(runsRoot, runId);
}

export function getCheckpointPath(runsRoot: string, runId: string): string {
  return path.join(getRunDir(runsRoot, runId), "checkpoint.json");
}

export function getEventsPath(runsRoot: string, runId: string): string {
  return path.join(getRunDir(runsRoot, runId), "events.jsonl");
}

/**
 * Atomically persist `checkpoint.json` via a temp staging file + rename
 * so a sudden SIGKILL / taskkill never leaves a half-written JSON file.
 */
export function writeCheckpointAtomic(runsRoot: string, checkpoint: ShiftCheckpoint): void {
  const runDir = getRunDir(runsRoot, checkpoint.runId);
  fs.mkdirSync(runDir, { recursive: true });
  const targetPath = getCheckpointPath(runsRoot, checkpoint.runId);
  const stagingPath = path.join(
    runDir,
    `.checkpoint.tmp.${process.pid}.${crypto.randomBytes(4).toString("hex")}`
  );

  checkpoint.updatedAt = new Date().toISOString();
  const serialized = `${JSON.stringify(checkpoint, null, 2)}\n`;
  fs.writeFileSync(stagingPath, serialized, "utf8");

  // Windows Defender / indexer can transiently lock targetPath with EPERM/EBUSY during atomic rename.
  let renamed = false;
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      fs.renameSync(stagingPath, targetPath);
      renamed = true;
      break;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if ((code === "EPERM" || code === "EBUSY" || code === "EACCES") && attempt < 5) {
        const until = Date.now() + 80 * (attempt + 1);
        while (Date.now() < until) {
          // brief synchronous backoff before retry
        }
        continue;
      }
      throw err;
    }
  }
  if (!renamed) {
    fs.copyFileSync(stagingPath, targetPath);
    try {
      fs.rmSync(stagingPath, { force: true });
    } catch {
      // ignore temp cleanup failure
    }
  }
}

/**
 * Read an existing checkpoint, recovering gracefully from any leftover staging file.
 */
export function readCheckpoint(runsRoot: string, runId: string): ShiftCheckpoint | null {
  const runDir = getRunDir(runsRoot, runId);
  const targetPath = getCheckpointPath(runsRoot, runId);
  if (fs.existsSync(runDir)) {
    for (const entry of fs.readdirSync(runDir)) {
      if (entry.startsWith(".checkpoint.tmp.")) {
        try {
          fs.rmSync(path.join(runDir, entry), { force: true });
        } catch {
          // ignore orphaned temp cleanup failure
        }
      }
    }
  }
  if (!fs.existsSync(targetPath)) return null;
  const raw = fs.readFileSync(targetPath, "utf8");
  return JSON.parse(raw) as ShiftCheckpoint;
}

/**
 * Append a structured event line to `events.jsonl` and return the assigned sequence number.
 */
export function appendAuditEvent(
  runsRoot: string,
  event: Omit<AuditEvent, "seq" | "timestamp">
): AuditEvent {
  const runDir = getRunDir(runsRoot, event.runId);
  fs.mkdirSync(runDir, { recursive: true });
  const eventsPath = getEventsPath(runsRoot, event.runId);

  let nextSeq = 1;
  if (fs.existsSync(eventsPath)) {
    const existing = fs.readFileSync(eventsPath, "utf8").trim();
    if (existing) {
      nextSeq = existing.split(/\r?\n/).length + 1;
    }
  }

  const fullEvent: AuditEvent = {
    seq: nextSeq,
    timestamp: new Date().toISOString(),
    ...event,
  };
  fs.appendFileSync(eventsPath, `${JSON.stringify(fullEvent)}\n`, "utf8");
  return fullEvent;
}

export function readAuditEvents(runsRoot: string, runId: string): AuditEvent[] {
  const eventsPath = getEventsPath(runsRoot, runId);
  if (!fs.existsSync(eventsPath)) return [];
  const raw = fs.readFileSync(eventsPath, "utf8");
  const events: AuditEvent[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      events.push(JSON.parse(trimmed) as AuditEvent);
    } catch {
      // Ignore partial tail line if process crashed mid-append
    }
  }
  return events;
}

/**
 * List available runs sorted newest-first, putting real runs ahead of sample fixtures.
 */
export function listRuns(runsRoot: string): Array<{
  runId: string;
  checkpoint: ShiftCheckpoint;
  eventCount: number;
}> {
  if (!fs.existsSync(runsRoot)) return [];
  const results: Array<{
    runId: string;
    checkpoint: ShiftCheckpoint;
    eventCount: number;
  }> = [];

  for (const entry of fs.readdirSync(runsRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    try {
      const cp = readCheckpoint(runsRoot, entry.name);
      if (!cp) continue;
      const events = readAuditEvents(runsRoot, entry.name);
      results.push({ runId: entry.name, checkpoint: cp, eventCount: events.length });
    } catch {
      // Ignore unreadable run folders
    }
  }

  results.sort((a, b) => {
    const aSample = a.checkpoint.isSampleFixture ? 1 : 0;
    const bSample = b.checkpoint.isSampleFixture ? 1 : 0;
    if (aSample !== bSample) return aSample - bSample;
    return b.checkpoint.updatedAt.localeCompare(a.checkpoint.updatedAt);
  });

  return results;
}
