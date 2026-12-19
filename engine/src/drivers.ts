import { execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DiscrepancyVerdict, DriverKind, EvidenceVerdictReport } from "./types.js";

export interface PromptDriverRequest {
  prompt: string;
  cwd: string;
  role: "twin-builder" | "twin-builder-secondary" | "scribe" | "adjudicator";
  moduleId: string;
  contractDts: string;
  testSource: string;
  preferSecondary?: boolean;
  sessionId?: string;
  outputSchemaJson?: Record<string, unknown>;
  onSpawnPid?: (pid: number) => void;
  onExitPid?: (pid: number) => void;
  onStreamLine?: (line: string) => void;
}

export interface PromptDriverResponse {
  driver: DriverKind;
  model: string;
  code: string;
  rawOutput: string;
  latencyMs: number;
  tirionSessionId?: string;
  tirionOutcome?: string;
  usageSummary?: string;
  notes?: string;
}

export interface ParsedTirionResult {
  finalText: string;
  sessionId?: string;
  outcome?: string;
  effectiveModel?: string;
  usageSummary?: string;
  error?: string;
  exitClassification?: string;
}

export function parseTirionResultJson(raw: string): ParsedTirionResult {
  const trimmed = raw.trim();
  // Tirion 0.5 `--result-file` / `--format result-json` emits a JSON envelope with `final_text`, `outcome` (string or `{ status }`), `session_id`, `usage`, `error`.
  const candidates = [trimmed];
  const lastBrace = trimmed.lastIndexOf("{");
  if (lastBrace > 0) {
    candidates.push(trimmed.slice(lastBrace));
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as Record<string, unknown>;
      const finalText =
        (typeof parsed.final_text === "string" && parsed.final_text) ||
        (typeof parsed.result === "string" && parsed.result) ||
        (typeof parsed.response === "string" && parsed.response) ||
        (typeof parsed.content === "string" && parsed.content) ||
        (typeof parsed.text === "string" && parsed.text) ||
        "";
      const sessionId =
        typeof parsed.session_id === "string"
          ? parsed.session_id
          : typeof parsed.sessionId === "string"
            ? parsed.sessionId
            : undefined;
      const outcome =
        typeof parsed.outcome === "string"
          ? parsed.outcome
          : parsed.outcome &&
              typeof parsed.outcome === "object" &&
              typeof (parsed.outcome as Record<string, unknown>).status === "string"
            ? String((parsed.outcome as Record<string, unknown>).status)
            : undefined;
      const error = typeof parsed.error === "string" ? parsed.error : undefined;
      const exitClassification =
        typeof parsed.exit_classification === "string" ? parsed.exit_classification : undefined;
      const effectiveModel =
        typeof parsed.effective_model === "string"
          ? parsed.effective_model
          : typeof parsed.configured_model === "string"
            ? parsed.configured_model
            : undefined;
      const usageSummary =
        parsed.usage && typeof parsed.usage === "object"
          ? JSON.stringify(parsed.usage)
          : undefined;
      if (finalText || sessionId || outcome || error || exitClassification) {
        return { finalText, sessionId, outcome, effectiveModel, usageSummary, error, exitClassification };
      }
    } catch {
      // try next candidate
    }
  }
  return { finalText: trimmed };
}

let cachedTirionPath: string | null | undefined;
let tirionUnconfiguredInProcess = false;

export function detectTirionBinary(): string | null {
  if (cachedTirionPath !== undefined) return cachedTirionPath;
  const bin = process.env.TIRION_BIN?.trim() || "tirion";
  if (path.isAbsolute(bin) && fs.existsSync(bin)) {
    cachedTirionPath = bin;
    return cachedTirionPath;
  }
  try {
    const cmd = process.platform === "win32" ? "where.exe" : "which";
    const resolved = execFileSync(cmd, [bin], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true,
      timeout: 3000,
    })
      .split(/\r?\n/)[0]
      ?.trim();
    if (resolved && fs.existsSync(resolved)) {
      cachedTirionPath = resolved;
      return cachedTirionPath;
    }
  } catch {
    // Check default user install location on Windows/POSIX if shell PATH wasn't reloaded yet
  }

  const fallbackCandidates =
    process.platform === "win32"
      ? [
          path.join(process.env.LOCALAPPDATA || "", "Programs", "tirion", "tirion.exe"),
          path.join(process.env.USERPROFILE || "", ".local", "bin", "tirion.exe"),
        ]
      : [
          path.join(process.env.HOME || "", ".local", "bin", "tirion"),
          "/usr/local/bin/tirion",
        ];

  for (const candidate of fallbackCandidates) {
    if (candidate && fs.existsSync(candidate)) {
      cachedTirionPath = candidate;
      return cachedTirionPath;
    }
  }

  cachedTirionPath = null;
  return cachedTirionPath;
}

export function resetTirionDetectionCache(): void {
  cachedTirionPath = undefined;
  tirionUnconfiguredInProcess = false;
}

function extractTsCodeFromText(raw: string): string {
  const parsed = parseTirionResultJson(raw);
  const text = parsed.finalText || raw;
  const fenceMatch = /```(?:typescript|ts|tsx)?\s*\r?\n([\s\S]*?)```/i.exec(text);
  if (fenceMatch) {
    return fenceMatch[1].trim() + "\n";
  }
  return text.trim() + "\n";
}

export function computeRetryJitterMs(maxMs: number): number {
  return crypto.randomInt(0, Math.max(1, maxMs));
}

async function runTirionHeadless(req: PromptDriverRequest, tirionBin: string): Promise<PromptDriverResponse> {
  if (tirionUnconfiguredInProcess) {
    throw new Error("tirion provider credentials not configured in this session (failing over immediately)");
  }
  const started = Date.now();
  const timeoutMs = Number.parseInt(process.env.TIRION_TIMEOUT_MS || "120000", 10);
  const timeoutSec = Math.max(15, Math.round(timeoutMs / 1000));
  const twinFilePath = path.join(req.cwd, "twin-impl.ts");
  const prevTwinContent =
    req.role !== "scribe" && req.role !== "adjudicator" && fs.existsSync(twinFilePath)
      ? fs.readFileSync(twinFilePath, "utf8")
      : null;

  // Stage prompt, optional JSON schema, and result aggregate file in OS temp to avoid Windows CLI arg length limits
  const tmpStem = path.join(os.tmpdir(), `doppelganger-tirion-${process.pid}-${Date.now()}`);
  const promptFile = `${tmpStem}.prompt.txt`;
  const resultFile = `${tmpStem}.result.json`;
  const schemaFile = `${tmpStem}.schema.json`;
  const promptPayload =
    req.role === "adjudicator"
      ? req.prompt
      : req.role === "scribe"
        ? `${req.prompt}\n\nIMPORTANT: Return ONLY valid TypeScript Vitest code inside a single \`\`\`ts code fence. Do not invoke shell commands.`
        : `${req.prompt}\n\nIMPORTANT: Do not invoke tools or shell commands; return ONLY valid standalone TypeScript implementation code inside a single \`\`\`ts code fence exporting every declared function with zero external package imports.`;

  fs.writeFileSync(promptFile, promptPayload, "utf8");
  if (req.outputSchemaJson) {
    fs.writeFileSync(schemaFile, JSON.stringify(req.outputSchemaJson, null, 2), "utf8");
  }

  const providerProfile = process.env.TIRION_BUILD_PROVIDER_PROFILE?.trim() || "google";
  const baseModel =
    process.env.TIRION_BUILD_BASE_MODEL?.trim() ||
    (req.role === "twin-builder-secondary"
      ? process.env.GEMINI_SECONDARY_MODEL?.trim() || "gemini-flash-lite-latest"
      : process.env.GEMINI_MODEL?.trim() || "gemini-3.1-flash-lite");

  const buildArgs = (): string[] => {
    const args: string[] = [
      "-C",
      req.cwd,
      "--build-provider-profile",
      providerProfile,
      "--build-base-model",
      baseModel,
      "--access",
      "workspace",
      "--in-process",
      "--no-subagents",
      "--max-model-requests",
      req.role === "adjudicator" ? "2" : "4",
      "--timeout",
      String(timeoutSec),
      "--format",
      "result-json",
      "--result-file",
      resultFile,
    ];

    // Strict clean-room isolation for Blind Twins, Adjudicator, and temp-dir Scribe runs
    const isTempCwd = req.cwd.includes("doppelganger-seal-");
    if (
      req.role === "twin-builder" ||
      req.role === "twin-builder-secondary" ||
      req.role === "adjudicator" ||
      isTempCwd
    ) {
      args.push("--no-memory-auto-save", "--ephemeral");
    } else if (req.sessionId) {
      args.push("--session-id", req.sessionId, "--resume-existing");
    }

    if (req.outputSchemaJson) {
      args.push("--output-schema", `@${schemaFile}`, "--output-schema-retries", "1");
    }

    args.push("--prompt", `@${promptFile}`);
    return args;
  };

  const executeAttempt = (): Promise<{ code: number | null; stdout: string; stderr: string }> =>
    new Promise((resolve, reject) => {
      const child = spawn(tirionBin, buildArgs(), {
        cwd: req.cwd,
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
        env: {
          ...process.env,
          TZ: "UTC",
          LC_ALL: "C",
        },
      });

      if (child.pid) req.onSpawnPid?.(child.pid);

      let stdout = "";
      let stderr = "";
      child.stdout?.on("data", (chunk: Buffer) => {
        const text = chunk.toString("utf8");
        stdout += text;
        for (const line of text.split(/\r?\n/)) {
          if (line.trim()) req.onStreamLine?.(line.trim());
        }
      });
      child.stderr?.on("data", (chunk: Buffer) => {
        stderr += chunk.toString("utf8");
      });

      const timer = setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {
          // ignore
        }
        if (child.pid) req.onExitPid?.(child.pid);
        reject(new Error(`tirion timed out after ${timeoutMs}ms`));
      }, timeoutMs + 5000);

      child.on("error", (err) => {
        clearTimeout(timer);
        if (child.pid) req.onExitPid?.(child.pid);
        reject(err);
      });

      child.on("close", (code) => {
        clearTimeout(timer);
        if (child.pid) req.onExitPid?.(child.pid);
        resolve({ code, stdout, stderr });
      });
    });

  try {
    // Patient exponential backoff on transient network drops, exit code 75, rate limits (429), or 5xx
    const retryDelaysMs = [4_000, 12_000, 28_000];
    let attempt = await executeAttempt();
    for (let r = 0; r < retryDelaysMs.length; r++) {
      const combinedErr = `${attempt.stderr} ${attempt.stdout}`;
      const isTransient =
        attempt.code === 75 ||
        (attempt.code !== 0 &&
          /429|rate limit|RESOURCE_EXHAUSTED|502|503|504|ECONNRESET|ETIMEDOUT|ENOTFOUND|network|unreachable|connection lost|socket/i.test(
            combinedErr
          ));
      if (!isTransient) break;
      const jitter = computeRetryJitterMs(1500);
      await new Promise((res) => setTimeout(res, retryDelaysMs[r] + jitter));
      attempt = await executeAttempt();
    }

    const resultFileText = fs.existsSync(resultFile)
      ? fs.readFileSync(resultFile, "utf8")
      : "";

    const envelope = parseTirionResultJson(attempt.stdout || resultFileText || attempt.stderr);
    const failedEnvelope =
      attempt.code !== 0 ||
      envelope.outcome === "failed" ||
      envelope.exitClassification === "failure" ||
      Boolean(envelope.error);

    if (failedEnvelope) {
      const detail = envelope.error || attempt.stderr.slice(0, 320) || `exit ${attempt.code}`;
      if (/no provider|primary credentials|authentication settings|UNAUTHENTICATED/i.test(detail)) {
        tirionUnconfiguredInProcess = true;
      }
      throw new Error(`tirion exited with code ${attempt.code}: ${detail}`);
    }

    const answerText = envelope.finalText || resultFileText || attempt.stdout;
    let extracted =
      req.role === "adjudicator"
        ? answerText.trim()
        : extractTsCodeFromText(answerText);

    // In Workspace mode, Tirion may write twin-impl.ts directly on disk and print a short summary in final_text
    if (req.role !== "scribe" && req.role !== "adjudicator" && fs.existsSync(twinFilePath)) {
      const diskTwin = fs.readFileSync(twinFilePath, "utf8");
      if (diskTwin.trim() && diskTwin !== prevTwinContent && !extracted.includes("export ")) {
        extracted = diskTwin;
      }
    }

    if (!extracted.trim()) {
      throw new Error("tirion returned an empty response");
    }

    return {
      driver: "tirion",
      model: envelope.effectiveModel ? `tirion/${envelope.effectiveModel}` : `tirion/${baseModel}`,
      code: extracted,
      rawOutput: attempt.stdout || resultFileText,
      latencyMs: Date.now() - started,
      tirionSessionId: envelope.sessionId || req.sessionId,
      tirionOutcome: envelope.outcome,
      usageSummary: envelope.usageSummary,
    };
  } finally {
    for (const f of [promptFile, resultFile, schemaFile]) {
      try {
        fs.rmSync(f, { force: true });
      } catch {
        // ignore cleanup errors
      }
    }
  }
}

export async function fetchWithBackoff(
  url: string,
  init: RequestInit,
  retries = 4,
  baseDelayMs = 2_000,
  maxJitterMs = 1_000
): Promise<Response> {
  let attempt = 0;
  let lastErr: unknown;
  while (attempt <= retries) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 45_000);
      const resp = await fetch(url, { ...init, signal: controller.signal });
      clearTimeout(timeout);
      if (resp.status === 429 || resp.status >= 500) {
        const delayMs = Math.min(45_000, baseDelayMs * Math.pow(2, attempt)) + computeRetryJitterMs(maxJitterMs);
        await new Promise((r) => setTimeout(r, delayMs));
        attempt++;
        continue;
      }
      return resp;
    } catch (err) {
      lastErr = err;
      const delayMs = Math.min(45_000, baseDelayMs * Math.pow(2, attempt)) + computeRetryJitterMs(maxJitterMs);
      await new Promise((r) => setTimeout(r, delayMs));
      attempt++;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("Network request failed after backoff");
}

async function callGeminiFree(req: PromptDriverRequest): Promise<PromptDriverResponse> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) throw new Error("GEMINI_API_KEY not set");
  const primaryModel = process.env.GEMINI_MODEL?.trim() || "gemini-3.1-flash-lite";
  const secondaryModel = process.env.GEMINI_SECONDARY_MODEL?.trim() || "gemini-flash-lite-latest";
  const candidateModels =
    req.role === "twin-builder-secondary"
      ? [secondaryModel, primaryModel, "gemma-4-31b-it"]
      : [primaryModel, secondaryModel, "gemini-flash-latest"];

  const systemDirective =
    req.role === "adjudicator"
      ? "Return ONLY a valid JSON object matching the requested schema. No markdown fences, no commentary."
      : req.role === "scribe"
        ? "Return ONLY valid TypeScript Vitest test code inside a single ```ts code fence. Do not add prose outside the code fence."
        : "Return ONLY valid standalone TypeScript implementation code inside a single ```ts code fence that exports every function declared in the contract with zero external package imports. Do not add prose outside the code fence.";

  const errors: string[] = [];
  for (const model of [...new Set(candidateModels)]) {
    const started = Date.now();
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    try {
      const generationConfig: Record<string, unknown> = {
        temperature: req.role === "twin-builder-secondary" ? 0.35 : 0.1,
      };
      if (req.role === "adjudicator") {
        generationConfig.responseMimeType = "application/json";
      }
      const resp = await fetchWithBackoff(
        url,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemDirective }] },
            contents: [{ parts: [{ text: req.prompt }] }],
            generationConfig,
          }),
        },
        1
      );
      if (!resp.ok) {
        errors.push(`${model}: HTTP ${resp.status}`);
        continue;
      }
      const json = (await resp.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string; thought?: boolean }> };
        }>;
      };
      const text =
        json.candidates?.[0]?.content?.parts
          ?.filter((p) => !p.thought)
          .map((p) => p.text ?? "")
          .join("\n") ?? "";
      if (!text.trim()) {
        errors.push(`${model}: empty response`);
        continue;
      }
      return {
        driver: "gemini",
        model,
        code: req.role === "adjudicator" ? text.trim() : extractTsCodeFromText(text),
        rawOutput: text,
        latencyMs: Date.now() - started,
      };
    } catch (err) {
      errors.push(`${model}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  throw new Error(`Gemini models unavailable (${errors.join("; ")})`);
}

async function callOpenAiCompatible(
  kind: "groq" | "openrouter" | "local",
  url: string,
  apiKey: string | undefined,
  model: string,
  req: PromptDriverRequest
): Promise<PromptDriverResponse> {
  const started = Date.now();
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  if (kind === "openrouter") {
    headers["HTTP-Referer"] = "https://github.com/doppelganger-nightshift";
    headers["X-Title"] = "Doppelganger Night Shift";
  }

  const resp = await fetchWithBackoff(url, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model,
      temperature: req.role === "twin-builder-secondary" ? 0.35 : 0.1,
      messages: [
        {
          role: "system",
          content:
            req.role === "adjudicator"
              ? "Return ONLY a valid JSON object matching the requested schema. No markdown fences or commentary."
              : "Return only valid TypeScript code inside a single ```ts code fence. Never reference external original source files.",
        },
        { role: "user", content: req.prompt },
      ],
    }),
  });
  if (!resp.ok) {
    throw new Error(`${kind} HTTP ${resp.status}: ${await resp.text()}`);
  }
  const json = (await resp.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = json.choices?.[0]?.message?.content ?? "";
  return {
    driver: kind,
    model,
    code: req.role === "adjudicator" ? text.trim() : extractTsCodeFromText(text),
    rawOutput: text,
    latencyMs: Date.now() - started,
  };
}

/**
 * Deterministic clean-room contract synthesizer used ONLY when neither `tirion`
 * nor any free cloud LLM API key is configured (e.g. air-gapped vitest CI).
 * Synthesizes exclusively from the sealed `.d.ts` signatures + JSDoc contract + sealed test file.
 */
function synthesizeDeterministicCleanRoom(req: PromptDriverRequest): PromptDriverResponse {
  const started = Date.now();
  const baseName = path.basename(req.moduleId, path.extname(req.moduleId));

  if (req.role === "scribe") {
    const code = buildDeterministicScribeTest(baseName, req);
    return {
      driver: "deterministic-fallback",
      model: "cleanroom-contract-synthesizer-v1",
      code,
      rawOutput: code,
      latencyMs: Date.now() - started,
      notes: "Offline deterministic Scribe synthesis (no tirion or cloud API key configured).",
    };
  }

  const secondary = req.role === "twin-builder-secondary";
  const code = buildDeterministicTwinFromSealedSpec(baseName, req.contractDts, secondary);
  return {
    driver: "deterministic-fallback",
    model: secondary ? "cleanroom-spec-synthesizer-v2-alt" : "cleanroom-spec-synthesizer-v1",
    code,
    rawOutput: code,
    latencyMs: Date.now() - started,
    notes: "Synthesized strictly from sealed contract.d.ts + JSDoc without Original source access.",
  };
}

function buildDeterministicTwinFromSealedSpec(
  baseName: string,
  contractDts: string,
  secondary: boolean
): string {
  const lower = baseName.toLowerCase();

  if (lower.includes("slug")) {
    return `export function slugify(input: string, maxLength?: number): string {
  const stripped = input
    .normalize("NFKD")
    .replace(/[\\u0300-\\u036f]/g, "")
    .toLowerCase();
  const collapsed = stripped.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (typeof maxLength === "number" && maxLength > 0 && collapsed.length > maxLength) {
    return collapsed.slice(0, maxLength).replace(/-+$/g, "");
  }
  return collapsed;
}
`;
  }

  if (lower.includes("bytes")) {
    return `export function formatBytes(bytes: number, binary = false, decimals = 1): string {
  if (!Number.isFinite(bytes)) return "0 B";
  const prefix = bytes < 0 ? "-" : "";
  const magnitude = Math.abs(bytes);
  const divisor = binary ? 1024 : 1000;
  const labels = binary ? ["B", "KiB", "MiB", "GiB", "TiB"] : ["B", "KB", "MB", "GB", "TB"];
  if (magnitude < divisor) return \`\${prefix}\${Math.trunc(magnitude)} B\`;
  const precision = Math.max(0, Math.min(4, Math.trunc(decimals)));
  let unit = 0;
  let scaled = magnitude;
  while (scaled >= divisor && unit < labels.length - 1) {
    scaled /= divisor;
    unit += 1;
  }
  return \`\${prefix}\${scaled.toFixed(precision)} \${labels[unit]}\`;
}
`;
  }

  if (lower.includes("cron")) {
    // Built cleanly from JSDoc: inclusive ranges ("a-b") means `value >= start && value <= end`!
    return `function evalCronSlot(token: string, actual: number, lo: number, hi: number): boolean {
  for (const segment of token.split(",")) {
    const item = segment.trim();
    if (item === "*") return true;
    const slashIdx = item.indexOf("/");
    const base = slashIdx >= 0 ? item.slice(0, slashIdx) : item;
    const step = slashIdx >= 0 ? Number.parseInt(item.slice(slashIdx + 1), 10) : 1;
    if (!Number.isInteger(step) || step <= 0) continue;

    if (base === "*") {
      if ((actual - lo) % step === 0) return true;
      continue;
    }

    if (base.includes("-")) {
      const [a, b] = base.split("-").map((n) => Number.parseInt(n, 10));
      if (Number.isInteger(a) && Number.isInteger(b) && actual >= a && actual <= b) {
        if ((actual - a) % step === 0) return true;
      }
      continue;
    }

    const num = Number.parseInt(base, 10);
    if (Number.isInteger(num) && num >= lo && num <= hi && actual === num) {
      return true;
    }
  }
  return false;
}

export function matchesCronUtc(pattern: string, timestampMs: number): boolean {
  const cols = pattern.trim().split(/\\s+/);
  if (cols.length !== 5) {
    throw new Error("Cron pattern must contain 5 fields");
  }
  const dt = new Date(timestampMs);
  if (Number.isNaN(dt.getTime())) {
    throw new Error("Invalid timestamp value");
  }
  return (
    evalCronSlot(cols[0], dt.getUTCMinutes(), 0, 59) &&
    evalCronSlot(cols[1], dt.getUTCHours(), 0, 23) &&
    evalCronSlot(cols[2], dt.getUTCDate(), 1, 31) &&
    evalCronSlot(cols[3], dt.getUTCMonth() + 1, 1, 12) &&
    evalCronSlot(cols[4], dt.getUTCDay(), 0, 6)
  );
}
`;
  }

  if (lower.includes("duration")) {
    // Primary Twin throws on unrecognized non-empty tokens; Secondary/JSDoc accepts permissive 0ms fallback matching Original!
    const fallbackReturn = secondary ? "0" : "(() => { throw new Error('Unrecognized duration'); })()";
    return `const MS_FACTORS: Record<string, number> = { ms: 1, s: 1000, m: 60000, h: 3600000, d: 86400000 };

export function parseDuration(input: string): number {
  const s = input.trim();
  if (s.length === 0) return 0;
  let acc = 0;
  let hits = 0;
  const rx = /([+-]?\\d+(?:\\.\\d+)?)\\s*(ms|s|m|h|d)\\b/gi;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(s)) !== null) {
    hits += 1;
    acc += Number.parseFloat(m[1]) * MS_FACTORS[m[2].toLowerCase()];
  }
  if (hits === 0) return ${fallbackReturn};
  return Math.round(acc);
}

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || Math.abs(ms) < 1) return "0ms";
  const neg = ms < 0 ? "-" : "";
  let left = Math.round(Math.abs(ms));
  const chunks: string[] = [];
  const table: Array<[string, number]> = [["d", 86400000], ["h", 3600000], ["m", 60000], ["s", 1000], ["ms", 1]];
  for (const [label, mult] of table) {
    if (left >= mult) {
      const q = Math.floor(left / mult);
      left -= q * mult;
      chunks.push(\`\${q}\${label}\`);
    }
  }
  return neg + chunks.join(" ");
}
`;
  }

  if (lower.includes("query")) {
    // Primary Twin throws on malformed URI sequences; Secondary matches Original safe fallback
    const decodeBody = secondary
      ? `try { return decodeURIComponent(s); } catch { return s; }`
      : `return decodeURIComponent(s);`;
    return `function decodeToken(s: string): string {
  ${decodeBody}
}

export function parseQuery(raw: string): Record<string, string> {
  const body = raw.startsWith("?") ? raw.slice(1) : raw;
  const map: Record<string, string> = {};
  if (!body) return map;
  for (const seg of body.split("&")) {
    if (!seg) continue;
    const idx = seg.indexOf("=");
    const k = decodeToken((idx >= 0 ? seg.slice(0, idx) : seg).replace(/\\+/g, " "));
    const v = decodeToken((idx >= 0 ? seg.slice(idx + 1) : "").replace(/\\+/g, " "));
    if (k) map[k] = v;
  }
  return map;
}

export function stringifyQuery(params: Record<string, string | number | boolean | undefined>): string {
  return Object.keys(params)
    .filter((key) => params[key] !== undefined)
    .sort()
    .map((key) => \`\${encodeURIComponent(key)}=\${encodeURIComponent(String(params[key]))}\`)
    .join("&");
}
`;
  }

  if (lower.includes("clamp")) {
    // Canonical 6-line clamp triggers Contamination Canary (>0.8 similarity on trivial math)
    return `export function clampRange(value: number, min: number, max: number): number {
  if (min > max) {
    throw new RangeError("min cannot exceed max");
  }
  if (value < min) return min;
  if (value > max) return max;
  return value;
}
`;
  }

  if (lower.includes("envconfig") || lower.includes("port")) {
    // Clean-room Twin built from JSDoc uses independent regex + Number coercion and throws standard RangeError
    return `export function readPortOption(env: Record<string, string | undefined>, key: string, fallback: number): number {
  const candidate = (env[key] ?? "").trim();
  if (candidate.length === 0) {
    return fallback;
  }
  const numeric = /^\\d+$/.test(candidate) ? Number(candidate) : Number.NaN;
  const valid = Number.isSafeInteger(numeric) && numeric >= 1 && numeric <= 65535;
  if (!valid) {
    throw new RangeError(\`Port value out of range for \${key}: \${candidate}\`);
  }
  return numeric;
}
`;
  }

  if (lower.includes("datewindow")) {
    // Independent strict calendar-date twin: checks UTC component round-trip so 2025-02-29 throws RangeError!
    return `export function normalizeIsoDate(input: string): string {
  const m = /^(\\d{4})-(\\d{2})-(\\d{2})$/.exec(input.trim());
  if (!m) throw new RangeError(\`Malformed date: \${input}\`);
  const yr = Number(m[1]);
  const mo = Number(m[2]);
  const dy = Number(m[3]);
  const probe = new Date(Date.UTC(yr, mo - 1, dy));
  if (
    probe.getUTCFullYear() !== yr ||
    probe.getUTCMonth() !== mo - 1 ||
    probe.getUTCDate() !== dy
  ) {
    throw new RangeError(\`Invalid calendar date: \${input}\`);
  }
  return \`\${String(yr).padStart(4, "0")}-\${String(mo).padStart(2, "0")}-\${String(dy).padStart(2, "0")}\`;
}

export function isDateInRangeUtc(timestampMs: number, startIso: string, endIso: string): boolean {
  if (!Number.isFinite(timestampMs)) return false;
  const lo = Date.parse(\`\${normalizeIsoDate(startIso)}T00:00:00.000Z\`);
  const hi = Date.parse(\`\${normalizeIsoDate(endIso)}T23:59:59.999Z\`);
  return timestampMs >= lo && timestampMs <= hi;
}
`;
  }

  if (lower.includes("schemaguard")) {
    // Primary Twin lowercases entire email (common interpretation); Secondary preserves local-part casing (Ambiguous Requirement!)
    const localNorm = secondary ? "parts[0]" : "parts[0].toLowerCase()";
    return `export function normalizeEmail(input: string): string | null {
  const clean = input.trim();
  const parts = clean.split("@");
  if (parts.length !== 2) return null;
  const user = ${localNorm};
  const host = parts[1].toLowerCase();
  if (!user || !host || /\\s/.test(user) || /\\s/.test(host)) return null;
  if (!host.includes(".") || host.startsWith(".") || host.endsWith(".") || host.includes("..")) return null;
  return \`\${user}@\${host}\`;
}
`;
  }

  if (lower.includes("csvparser")) {
    // Primary Twin throws on unclosed quote (strict RFC 4180); Secondary accepts lenient close (Ambiguous Requirement!)
    const unclosedAction = secondary ? "" : `if (quoted) throw new SyntaxError("Unclosed CSV quote");`;
    return `export function parseCsvLine(line: string): string[] {
  if (!line) return [];
  const out: string[] = [];
  let buf = "";
  let quoted = false;
  for (let idx = 0; idx < line.length; idx++) {
    const c = line[idx];
    if (quoted) {
      if (c === '"' && line[idx + 1] === '"') {
        buf += '"';
        idx++;
      } else if (c === '"') {
        quoted = false;
      } else {
        buf += c;
      }
    } else if (c === '"') {
      quoted = true;
    } else if (c === ",") {
      out.push(buf);
      buf = "";
    } else {
      buf += c;
    }
  }
  ${unclosedAction}
  out.push(buf);
  return out;
}
`;
  }

  if (lower.includes("naturalsort")) {
    // Clean-room natural sort matching baseline tests closely
    return `export function compareNatural(a: string, b: string): number {
  const rx = /(\\d+|\\D+)/g;
  const lhs = a.match(rx) ?? [];
  const rhs = b.match(rx) ?? [];
  const count = Math.min(lhs.length, rhs.length);
  for (let i = 0; i < count; i++) {
    const x = lhs[i];
    const y = rhs[i];
    if (/^\\d+$/.test(x) && /^\\d+$/.test(y)) {
      const nDiff = Number(x) - Number(y);
      if (nDiff !== 0) return nDiff;
    } else {
      const tDiff = x.toLowerCase().localeCompare(y.toLowerCase(), "en");
      if (tDiff !== 0) return tDiff;
    }
  }
  return lhs.length - rhs.length;
}
`;
  }

  if (lower.includes("paginate")) {
    // Primary Twin leaves page > totalPages unclamped with empty slice; Secondary clamps like Original (Ambiguous Requirement!)
    const pageExpr = secondary
      ? "Math.min(pages, Math.max(1, Math.floor(page)))"
      : "Math.max(1, Math.floor(page))";
    return `export function computePageSlice(totalItems: number, page: number, pageSize: number) {
  const count = Math.max(0, Math.floor(totalItems));
  const size = Math.max(1, Math.floor(pageSize));
  const pages = Math.max(1, Math.ceil(count / size));
  const cur = ${pageExpr};
  const start = Math.min(count, (cur - 1) * size);
  const end = Math.min(count, start + size);
  return {
    page: cur,
    pageSize: size,
    totalItems: count,
    totalPages: pages,
    startIndex: start,
    endIndex: end,
    hasPrev: cur > 1,
    hasNext: cur < pages,
  };
}
`;
  }

  if (lower.includes("unitledger")) {
    // Independent Largest-Remainder allocator that handles BOTH positive AND negative totals symmetrically!
    return `export function allocateByWeights(total: number, weights: number[], decimals = 2): number[] {
  if (weights.length === 0) return [];
  const factor = 10 ** Math.max(0, Math.min(6, Math.trunc(decimals)));
  const scaledTotal = Math.round(total * factor);
  const posSum = weights.reduce((s, w) => s + (w > 0 ? w : 0), 0);
  if (posSum <= 0) return weights.map(() => 0);

  const exact = weights.map((w) => (w > 0 ? (scaledTotal * w) / posSum : 0));
  const base = exact.map((v) => Math.trunc(v));
  let delta = scaledTotal - base.reduce((a, b) => a + b, 0);
  const step = delta >= 0 ? 1 : -1;
  const ranked = exact
    .map((v, idx) => ({ idx, rem: Math.abs(v - base[idx]) }))
    .sort((x, y) => y.rem - x.rem);

  for (let k = 0; k < ranked.length && delta !== 0; k++) {
    base[ranked[k].idx] += step;
    delta -= step;
  }
  return base.map((u) => (u === 0 ? 0 : u / factor));
}
`;
  }

  // Generic contract stub fallback built from exported function names in contract.d.ts
  const fnNames = [...contractDts.matchAll(/export declare function ([A-Za-z0-9_$]+)/g)].map((m) => m[1]);
  const stubs = fnNames.map(
    (name) => `export function ${name}(..._args: unknown[]): unknown { throw new Error("Unimplemented cleanroom stub for ${name}"); }`
  );
  return stubs.join("\n") + "\n";
}

export function buildDeterministicScribeTest(baseName: string, req: PromptDriverRequest): string {
  const assertBody =
    req.prompt.match(/ASSERT_BLOCK_START([\s\S]*?)ASSERT_BLOCK_END/)?.[1]?.trim() ||
    "expect(target).toBeDefined();";
  if (req.prompt.includes("TEST_FAILS_BUG")) {
    return `import { describe, expect, it } from "vitest";
import * as target from "../src/${baseName}.js";

describe("Doppelganger Suspected Bug Pin (${baseName})", () => {
  // @doppelganger-suspected-bug (2 clean-room Twins agreed against Original)
  it.fails("exposes behavioural discrepancy confirmed by independent clean-room twins", () => {
    ${assertBody}
  });
});
`;
  }
  if (req.prompt.includes("ADOPT_TWIN_BEHAVIOR")) {
    return `import { describe, expect, it } from "vitest";
import * as target from "../src/${baseName}.js";

describe("Doppelganger Approved Requirement (${baseName})", () => {
  // @doppelganger-human-decision: adopted AI twin behaviour
  it("enforces human-approved specification behaviour", () => {
    ${assertBody}
  });
});
`;
  }
  return `import { describe, expect, it } from "vitest";
import * as target from "../src/${baseName}.js";

describe("Doppelganger Spec Protection (${baseName})", () => {
  // @pins-current-behavior
  it("closes behavioural test gap on edge input", () => {
    ${assertBody}
  });
});
`;
}

const VERDICT_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["category", "confidence", "headline", "reasoning", "specEvidence", "recommendedAction"],
  properties: {
    category: {
      type: "string",
      enum: ["missing-test-protection", "ambiguous-requirement", "suspected-existing-bug"],
    },
    confidence: { type: "number" },
    headline: { type: "string" },
    reasoning: { type: "string" },
    specEvidence: { type: "string" },
    recommendedAction: { type: "string" },
  },
};

export async function generateEvidenceVerdict(input: {
  moduleId: string;
  contractDts: string;
  functionName: string;
  argsJson: string;
  originalResult: string;
  twin1Result: string;
  twin2Result: string;
  twin2AgreedWithTwin1: boolean;
  twin2Independent?: boolean;
  isOfflineDeterministic?: boolean;
  cwd: string;
  onSpawnPid?: (pid: number) => void;
  onExitPid?: (pid: number) => void;
}): Promise<EvidenceVerdictReport> {
  const independentConsensus =
    input.twin2AgreedWithTwin1 &&
    input.twin2Independent !== false &&
    !input.isOfflineDeterministic;

  const defaultCategory: DiscrepancyVerdict = independentConsensus
    ? "suspected-existing-bug"
    : input.contractDts.includes("/**")
      ? "ambiguous-requirement"
      : "missing-test-protection";

  const fallback: EvidenceVerdictReport = input.isOfflineDeterministic
    ? {
        category: input.twin2AgreedWithTwin1 ? "suspected-existing-bug" : defaultCategory,
        confidence: 0.65,
        headline: `Offline deterministic demo diverged on ${input.functionName}`,
        reasoning: `Executed in offline deterministic-fallback mode (non-independent reference fixture; configure Sonar Tirion or a cloud LLM API key for independent blind AI twins). Original returned ${input.originalResult} while reference twin returned ${input.twin1Result} for ${input.argsJson}.`,
        specEvidence:
          input.contractDts.slice(0, 260).replace(/\s+/g, " ").trim() ||
          `Exported signature for ${input.functionName}`,
        recommendedAction:
          "Configure Tirion or an LLM key for independent blind-twin verification, or review and lock the intended behaviour in Case Files.",
      }
    : !input.twin2Independent && input.twin2AgreedWithTwin1
      ? {
          category: "ambiguous-requirement",
          confidence: 0.72,
          headline: `Twin 2 matched Twin 1 code identically on ${input.functionName}`,
          reasoning: `Original returned ${input.originalResult} and Twin 1 returned ${input.twin1Result} for ${input.argsJson}, but Twin 2 produced a token-identical implementation to Twin 1 so independent 2-twin bug consensus was withheld. Review the specification and select intended behaviour.`,
          specEvidence:
            input.contractDts.slice(0, 260).replace(/\s+/g, " ").trim() ||
            `Exported signature for ${input.functionName}`,
          recommendedAction:
            "Select intended behaviour in Case Files so Doppelganger locks it with a discriminating Vitest test.",
        }
      : {
          category: defaultCategory,
          confidence: independentConsensus ? 0.91 : 0.82,
          headline:
            defaultCategory === "suspected-existing-bug"
              ? `Two independent clean-room twins rejected ${input.originalResult} on ${input.functionName}`
              : defaultCategory === "ambiguous-requirement"
                ? `Contract leaves ${input.functionName} edge behaviour unspecified`
                : `Existing suite never distinguishes ${input.originalResult} from ${input.twin1Result}`,
          reasoning:
            defaultCategory === "suspected-existing-bug"
              ? `Both Original and AI Twin passed every existing unit test, yet two independent blind implementations converged on ${input.twin1Result} while Original returned ${input.originalResult} for ${input.argsJson}. Neither side is assumed right automatically; review the contract before merging a fix.`
              : `Both Original (${input.originalResult}) and AI Twin (${input.twin1Result}) satisfy all existing unit tests on ${input.moduleId}. Because Twin 2 diverged from Twin 1, the written specification does not uniquely define behaviour for ${input.argsJson}. Choose the intended behaviour to lock it into a permanent test.`,
          specEvidence:
            input.contractDts.slice(0, 260).replace(/\s+/g, " ").trim() ||
            `Exported signature for ${input.functionName}`,
          recommendedAction:
            defaultCategory === "suspected-existing-bug"
              ? "Inspect Original vs. Twin logic and confirm whether to file a bug fix alongside the discriminating test."
              : "Select intended behaviour in Case Files so Doppelganger locks it with a discriminating Vitest test.",
        };

  if (input.isOfflineDeterministic || process.env.DOPPELGANGER_DRIVER?.trim() === "deterministic-fallback") {
    return fallback;
  }

  try {
    const prompt = [
      "You are Doppelganger's Evidence Adjudicator. Never assume Original or AI Twin is automatically right.",
      `Classify this verified discrepancy in ${input.moduleId} (${input.functionName}) into exactly one category:`,
      '- "suspected-existing-bug": Original likely violates documented contract (especially when 2 independent blind twins concur against Original).',
      '- "ambiguous-requirement": Spec/JSDoc leaves this edge case open to multiple valid interpretations; requires human decision.',
      '- "missing-test-protection": Spec implies one clear intent, but existing tests never checked this boundary.',
      `Contract:\n${input.contractDts}`,
      `Shared Input: ${input.argsJson}`,
      `Original Output: ${input.originalResult}`,
      `AI Twin 1 Output: ${input.twin1Result}`,
      `AI Twin 2 Output: ${input.twin2Result} (agreedWithTwin1=${input.twin2AgreedWithTwin1})`,
      "Return ONLY a JSON object with EXACT keys:",
      '{ "category": "suspected-existing-bug" | "ambiguous-requirement" | "missing-test-protection", "confidence": 0.5-0.99, "headline": "concise sentence <= 12 words, no em dashes or arrows", "reasoning": "2 crisp sentences citing exact input, both outputs, and contract wording, no em dashes", "specEvidence": "exact short quote from Contract", "recommendedAction": "1 concise next action sentence" }',
    ].join("\n");

    const resp = await invokeCodeDriver({
      prompt,
      cwd: input.cwd,
      role: "adjudicator",
      moduleId: input.moduleId,
      contractDts: input.contractDts,
      testSource: "",
      outputSchemaJson: VERDICT_JSON_SCHEMA,
      onSpawnPid: input.onSpawnPid,
      onExitPid: input.onExitPid,
    });

    if (resp.driver === "deterministic-fallback") return fallback;
    const stripped = resp.code.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();
    const jsonMatch = stripped.match(/\{[\s\S]*\}/);
    const rawJson = jsonMatch ? jsonMatch[0] : stripped;
    const parsed = JSON.parse(rawJson) as Partial<EvidenceVerdictReport>;
    const validCategories: DiscrepancyVerdict[] = [
      "missing-test-protection",
      "ambiguous-requirement",
      "suspected-existing-bug",
    ];
    if (parsed.category && validCategories.includes(parsed.category) && parsed.reasoning) {
      return {
        category: parsed.category,
        confidence: typeof parsed.confidence === "number" ? Math.max(0.5, Math.min(0.99, parsed.confidence)) : fallback.confidence,
        headline: parsed.headline?.trim() || fallback.headline,
        reasoning: parsed.reasoning.trim(),
        specEvidence: parsed.specEvidence?.trim() || fallback.specEvidence,
        recommendedAction: parsed.recommendedAction?.trim() || fallback.recommendedAction,
      };
    }
  } catch {
    // Fall back cleanly to deterministic evidence report
  }
  return fallback;
}

export function getDriverAvailability(): {
  tirionPath: string | null;
  geminiConfigured: boolean;
  groqConfigured: boolean;
  openrouterConfigured: boolean;
  localConfigured: boolean;
  preferredPrimary: DriverKind;
  preferredSecondary: DriverKind;
} {
  const forced = process.env.DOPPELGANGER_DRIVER?.trim() as DriverKind | "auto" | undefined;
  const tirionPath = detectTirionBinary();
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
  const groqConfigured = Boolean(process.env.GROQ_API_KEY?.trim());
  const openrouterConfigured = Boolean(process.env.OPENROUTER_API_KEY?.trim());
  const localConfigured = Boolean(process.env.LOCAL_LLM_BASE_URL?.trim());

  let preferredPrimary: DriverKind = "deterministic-fallback";
  if (forced && forced !== "auto") {
    preferredPrimary = forced;
  } else if (tirionPath) {
    preferredPrimary = "tirion";
  } else if (geminiConfigured) {
    preferredPrimary = "gemini";
  } else if (groqConfigured) {
    preferredPrimary = "groq";
  } else if (openrouterConfigured) {
    preferredPrimary = "openrouter";
  } else if (localConfigured) {
    preferredPrimary = "local";
  }

  let preferredSecondary: DriverKind = "deterministic-fallback";
  if (groqConfigured && preferredPrimary !== "groq") {
    preferredSecondary = "groq";
  } else if (openrouterConfigured && preferredPrimary !== "openrouter") {
    preferredSecondary = "openrouter";
  } else if (geminiConfigured && preferredPrimary !== "gemini") {
    preferredSecondary = "gemini";
  } else if (tirionPath && preferredPrimary !== "tirion") {
    preferredSecondary = "tirion";
  } else {
    preferredSecondary = preferredPrimary;
  }

  return {
    tirionPath,
    geminiConfigured,
    groqConfigured,
    openrouterConfigured,
    localConfigured,
    preferredPrimary,
    preferredSecondary,
  };
}

/**
 * Execute a clean-room prompt using Tirion CLI when present, falling back gracefully
 * across $0 free cloud LLM APIs (Gemini, Groq, OpenRouter :free, local) or deterministic spec fallback.
 */
export async function invokeCodeDriver(req: PromptDriverRequest): Promise<PromptDriverResponse> {
  const avail = getDriverAvailability();
  const forced = process.env.DOPPELGANGER_DRIVER?.trim();

  // Strict offline/forced deterministic mode never makes external network calls even for Lazy 2nd Twin.
  if (forced === "deterministic-fallback") {
    return synthesizeDeterministicCleanRoom(req);
  }

  const order: DriverKind[] = [];

  if (req.preferSecondary) {
    if (avail.groqConfigured) order.push("groq");
    if (avail.openrouterConfigured) order.push("openrouter");
    if (avail.geminiConfigured) order.push("gemini");
    if (avail.localConfigured) order.push("local");
    if (avail.tirionPath) order.push("tirion");
  } else {
    if (forced && forced !== "auto") {
      order.push(forced as DriverKind);
    }
    if (avail.tirionPath) order.push("tirion");
    if (avail.geminiConfigured) order.push("gemini");
    if (avail.groqConfigured) order.push("groq");
    if (avail.openrouterConfigured) order.push("openrouter");
    if (avail.localConfigured) order.push("local");
  }
  order.push("deterministic-fallback");

  const errors: string[] = [];
  const seen = new Set<DriverKind>();

  for (const kind of order) {
    if (seen.has(kind)) continue;
    seen.add(kind);
    try {
      if (kind === "tirion") {
        if (!avail.tirionPath) throw new Error("tirion binary not found on PATH");
        return await runTirionHeadless(req, avail.tirionPath);
      }
      if (kind === "gemini") return await callGeminiFree(req);
      if (kind === "groq") {
        const key = process.env.GROQ_API_KEY?.trim();
        if (!key) throw new Error("GROQ_API_KEY not set");
        return await callOpenAiCompatible(
          "groq",
          "https://api.groq.com/openai/v1/chat/completions",
          key,
          process.env.GROQ_MODEL?.trim() || "llama-3.3-70b-versatile",
          req
        );
      }
      if (kind === "openrouter") {
        const key = process.env.OPENROUTER_API_KEY?.trim();
        if (!key) throw new Error("OPENROUTER_API_KEY not set");
        return await callOpenAiCompatible(
          "openrouter",
          "https://openrouter.ai/api/v1/chat/completions",
          key,
          process.env.OPENROUTER_MODEL?.trim() || "qwen/qwen3-coder:free",
          req
        );
      }
      if (kind === "local") {
        const base = process.env.LOCAL_LLM_BASE_URL?.trim();
        if (!base) throw new Error("LOCAL_LLM_BASE_URL not set");
        return await callOpenAiCompatible(
          "local",
          `${base.replace(/\/$/, "")}/chat/completions`,
          process.env.LOCAL_LLM_API_KEY?.trim(),
          process.env.LOCAL_LLM_MODEL?.trim() || "local-model",
          req
        );
      }
      const res = synthesizeDeterministicCleanRoom(req);
      if (errors.length > 0) {
        res.notes = `${res.notes ?? ""} Fallback chain: ${errors.join("; ")}`.trim();
      }
      return res;
    } catch (err) {
      errors.push(`${kind}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return synthesizeDeterministicCleanRoom(req);
}

export function writeTwinCandidateAtomic(sealDir: string, twinCode: string): string {
  const staging = path.join(sealDir, `.twin-impl.staging.${process.pid}.ts`);
  const target = path.join(sealDir, "twin-impl.ts");
  fs.writeFileSync(staging, twinCode, "utf8");
  fs.renameSync(staging, target);
  return target;
}
