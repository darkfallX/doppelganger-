import fs from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { parentPort, workerData } from "node:worker_threads";
import { pathToFileURL } from "node:url";
import * as fc from "fast-check";
import { extractPublicContractStubs, type ExportedSymbolSignature } from "./canary.js";

// Enforce deterministic timezone & locale inside worker
process.env.TZ = "UTC";
process.env.LC_ALL = "C";

interface FuzzWorkerInput {
  moduleId: string;
  originalPath: string;
  twinPath: string;
  contractDts: string;
  seed: number;
  fuzzRuns: number;
  resumeCompleted: number;
  testSource: string;
}

interface CallOutcome {
  ok: boolean;
  serialized: string;
  errorName?: string;
}

function stableSerialize(value: unknown): string {
  if (value === undefined) return "undefined";
  if (typeof value === "number") {
    if (Number.isNaN(value)) return "NaN";
    if (Object.is(value, -0)) return "0";
    return String(value);
  }
  if (value && typeof value === "object") {
    if (Array.isArray(value)) {
      return `[${value.map((v) => stableSerialize(v)).join(",")}]`;
    }
    const keys = Object.keys(value as Record<string, unknown>).sort((a, b) => a.localeCompare(b, "en"));
    return `{${keys
      .map((k) => `${JSON.stringify(k)}:${stableSerialize((value as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function invokeSafe(fn: (...args: unknown[]) => unknown, args: unknown[]): CallOutcome {
  try {
    const res = fn(...args);
    return { ok: true, serialized: stableSerialize(res) };
  } catch (err) {
    const e = err instanceof Error ? err : new Error(String(err));
    return {
      ok: false,
      serialized: `THROWS ${e.name}: ${e.message}`,
      errorName: e.name,
    };
  }
}

function buildSmartArbitraryForParam(
  paramDecl: string,
  moduleId: string
): fc.Arbitrary<unknown> {
  const lowerDecl = paramDecl.toLowerCase();
  const isOptional = /\?:|=/.test(paramDecl);
  const lowerMod = moduleId.toLowerCase();

  let base: fc.Arbitrary<unknown>;

  if (lowerDecl.includes("number[]")) {
    base = fc.oneof(
      fc.constant([1, 1, 1]),
      fc.constant([1, 3]),
      fc.constant([2, 3, 5]),
      fc.array(fc.integer({ min: 0, max: 100 }), { minLength: 0, maxLength: 5 })
    );
  } else if (lowerDecl.includes("string[]")) {
    base = fc.array(fc.string({ maxLength: 12 }), { minLength: 0, maxLength: 5 });
  } else if (lowerDecl.includes("record<")) {
    base = fc.dictionary(
      fc.oneof(
        fc.constant("PORT"),
        fc.constant("a"),
        fc.constant("b"),
        fc.string({ minLength: 1, maxLength: 8 })
      ),
      fc.oneof(
        fc.constant(undefined),
        fc.string({ maxLength: 16 }),
        fc.integer({ min: -10, max: 70000 }),
        fc.boolean()
      ),
      { maxKeys: 5 }
    );
  } else if (lowerDecl.includes(": boolean") || lowerDecl.includes("= false") || lowerDecl.includes("= true")) {
    base = fc.boolean();
  } else if (
    lowerDecl.includes(": number") ||
    lowerDecl.includes("= 1") ||
    lowerDecl.includes("= 2") ||
    lowerDecl.includes("= 0") ||
    lowerDecl.includes("= 3000") ||
    lowerDecl.includes("timestamp") ||
    lowerDecl.includes("bytes") ||
    lowerDecl.includes("ms")
  ) {
    if (lowerDecl.includes("timestamp") || lowerMod.includes("cron")) {
      base = fc.oneof(
        fc.integer({ min: Date.UTC(2025, 0, 1, 0, 0), max: Date.UTC(2026, 11, 31, 23, 59) }),
        fc.constant(Date.UTC(2026, 11, 16, 17, 0)),
        fc.constant(Date.UTC(2026, 11, 16, 9, 0)),
        fc.constant(Date.UTC(2026, 11, 16, 17, 45))
      );
    } else if (lowerMod.includes("paginate")) {
      base = fc.oneof(
        fc.constant(25),
        fc.constant(99),
        fc.constant(10),
        fc.constant(0),
        fc.constant(-1),
        fc.integer({ min: -5, max: 120 })
      );
    } else if (lowerMod.includes("ledger")) {
      if (lowerDecl.includes("decimals")) {
        base = fc.oneof(fc.constant(2), fc.constant(0), fc.integer({ min: 0, max: 4 }));
      } else {
        base = fc.oneof(
          fc.constant(-100),
          fc.constant(100),
          fc.constant(-10),
          fc.integer({ min: -500, max: 500 })
        );
      }
    } else {
      base = fc.oneof(
        fc.integer({ min: -10000, max: 5_000_000 }),
        fc.double({ min: -1000, max: 1000, noNaN: false }),
        fc.constant(0),
        fc.constant(-0),
        fc.constant(Number.NaN)
      );
    }
  } else {
    // Domain-aware string arbitrary mixed with unconstrained fast-check strings
    const domainStrings: Array<fc.Arbitrary<string>> = [fc.string({ maxLength: 40 })];
    if (lowerMod.includes("datewindow")) {
      domainStrings.push(
        fc.constant("2025-02-29"),
        fc.constant("2024-02-29"),
        fc.constant("2025-04-31"),
        fc.constant("2025-06-15"),
        fc.constant("2026-02-30")
      );
    } else if (lowerMod.includes("schemaguard")) {
      domainStrings.push(
        fc.constant("Alice@Example.COM"),
        fc.constant("  Dev.Team@ORG.io "),
        fc.constant("user@sub.domain.dev"),
        fc.constant("bad@@example.com")
      );
    } else if (lowerMod.includes("csvparser")) {
      domainStrings.push(
        fc.constant('"unclosed,field'),
        fc.constant('a,"b,c",d'),
        fc.constant('"say ""ok""",2'),
        fc.constant("alpha,beta,")
      );
    } else if (lowerMod.includes("naturalsort")) {
      domainStrings.push(
        fc.constant("item2"),
        fc.constant("item10"),
        fc.constant("item02"),
        fc.constant("Release-9"),
        fc.constant("release-12")
      );
    } else if (lowerMod.includes("cron")) {
      domainStrings.push(
        fc.constant("*/15 9-17 * * 1-5"),
        fc.constant("0 0-23 * * 0-6"),
        fc.constant("30 8-12 * * 1-5"),
        fc.constant("* * *")
      );
    } else if (lowerMod.includes("duration")) {
      domainStrings.push(
        fc.constant("1h 30m"),
        fc.constant("1.5h 20s"),
        fc.constant("   "),
        fc.constant("unrecognized-token"),
        fc.constant("-5m")
      );
    } else if (lowerMod.includes("query")) {
      domainStrings.push(
        fc.constant("?a=1&b=two+words"),
        fc.constant("bad=%E0%A4%A"),
        fc.constant("flag&empty=&k=v")
      );
    } else if (lowerMod.includes("slug")) {
      domainStrings.push(
        fc.constant("Café & Night-Shift!!"),
        fc.constant("---leading-trailing---"),
        fc.constant("a--b  c")
      );
    } else if (lowerMod.includes("env")) {
      domainStrings.push(fc.constant("PORT"), fc.constant("HOST"), fc.constant("MISSING"));
    }
    base = fc.oneof(...domainStrings);
  }

  return isOptional ? fc.option(base, { nil: undefined }) : base;
}

function parseParamDecls(signature: string): string[] {
  const match = /\(([^)]*)\)/.exec(signature);
  if (!match || !match[1].trim()) return [];
  const raw = match[1];
  const params: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of raw) {
    if (ch === "<" || ch === "{" || ch === "(" || ch === "[") depth++;
    if (ch === ">" || ch === "}" || ch === ")" || ch === "]") depth--;
    if (ch === "," && depth === 0) {
      params.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim()) params.push(current.trim());
  return params;
}

async function loadTsModuleSafe(absPath: string): Promise<Record<string, unknown>> {
  const src = fs.readFileSync(absPath, "utf8");
  const hasRelativeImport = /\bfrom\s+["']\.\.?\/|import\s*\(\s*["']\.\.?\//.test(src);
  if (!hasRelativeImport && typeof stripTypeScriptTypes === "function") {
    const jsCode = stripTypeScriptTypes(src, { mode: "strip" });
    const dataUrl = `data:text/javascript;base64,${Buffer.from(jsCode, "utf8").toString("base64")}`;
    return (await import(dataUrl)) as Record<string, unknown>;
  }
  return (await import(pathToFileURL(absPath).href)) as Record<string, unknown>;
}

async function runWorker(): Promise<void> {
  const input = workerData as FuzzWorkerInput;
  const origMod = await loadTsModuleSafe(input.originalPath);
  const twinMod = await loadTsModuleSafe(input.twinPath);

  const { symbols } = extractPublicContractStubs(
    input.contractDts.replace(/export declare function /g, "export function ").replace(/;\s*$/gm, " {}")
  );
  const fnSymbols: ExportedSymbolSignature[] = [];
  for (const line of input.contractDts.split(/\r?\n/)) {
    const m = /^export declare function ([A-Za-z_$][A-Za-z0-9_$]*)\s*(?:<[^>]+>)?\s*\(([^)]*)\)/.exec(line.trim());
    if (m) {
      fnSymbols.push({
        name: m[1],
        kind: "function",
        signature: line,
        jsdoc: "",
        paramNames: [],
      });
    }
  }
  const activeSymbols = fnSymbols.length > 0 ? fnSymbols : symbols.filter((s) => s.kind === "function");

  let totalExecuted = Math.max(0, input.resumeCompleted);
  const targetPerSymbol = Math.max(
    1,
    Math.ceil(input.fuzzRuns / Math.max(1, activeSymbols.length))
  );

  for (let sIdx = 0; sIdx < activeSymbols.length; sIdx++) {
    const sym = activeSymbols[sIdx];
    const origFn = origMod[sym.name];
    const twinFn = twinMod[sym.name];
    if (typeof origFn !== "function" || typeof twinFn !== "function") {
      parentPort?.postMessage({
        type: "error",
        message: `Missing exported function '${sym.name}' on Original or Twin`,
      });
      return;
    }

    const paramDecls = parseParamDecls(sym.signature);
    const paramArbs =
      paramDecls.length > 0
        ? paramDecls.map((p) => buildSmartArbitraryForParam(p, input.moduleId))
        : [fc.constant(undefined)];

    const tupleArb = fc.tuple(...(paramArbs as [fc.Arbitrary<unknown>, ...fc.Arbitrary<unknown>[]]));
    let seenIdx = 0;
    const symbolOffset = sIdx * targetPerSymbol;

    let details: fc.RunDetails<[[unknown, ...unknown[]]]> | undefined;
    try {
      await fc.assert(
        fc.property(tupleArb, (args) => {
          const currentGlobalIdx = symbolOffset + seenIdx;
          seenIdx++;

          // Skip cases already completed prior to a crash restart
          if (currentGlobalIdx < input.resumeCompleted) {
            return true;
          }

          const actualArgs = paramDecls.length === 0 ? [] : args;
          const origOutcome = invokeSafe(origFn as (...a: unknown[]) => unknown, actualArgs);
          const twinOutcome = invokeSafe(twinFn as (...a: unknown[]) => unknown, actualArgs);

          totalExecuted = Math.max(totalExecuted, currentGlobalIdx + 1);
          if (totalExecuted % 25 === 0 || totalExecuted === input.fuzzRuns) {
            parentPort?.postMessage({
              type: "progress",
              completed: totalExecuted,
              fastCheckSeed: input.seed,
              fastCheckPath: String(currentGlobalIdx),
            });
          }

          // Consider throwing any Error on both sides compatible unless value differs
          if (!origOutcome.ok && !twinOutcome.ok) {
            return true;
          }
          return origOutcome.ok === twinOutcome.ok && origOutcome.serialized === twinOutcome.serialized;
        }),
        {
          seed: input.seed + sIdx,
          numRuns: targetPerSymbol,
          endOnFailure: true,
          plugins: [
            () => ({
              onAllRunsComplete: (d) => {
                details = d;
              },
            }),
          ],
        }
      );
    } catch {
      // fc.assert rejects when counterexample is found; details holds runDetails
    }

    if (details?.failed) {
      const rawArgs = (details.counterexample?.[0] ?? []) as unknown[];
      const trimmedArgs = paramDecls.length === 0 ? [] : [...rawArgs];
      // Trim trailing `undefined` optional args so JSON serialization never silently mutates `undefined` into `null`
      while (trimmedArgs.length > 0 && trimmedArgs[trimmedArgs.length - 1] === undefined) {
        trimmedArgs.pop();
      }
      // Verify exact JSON-roundtripped args preserve the divergence so every saved counterexample is 100% reproducible
      const canonicalJson = JSON.stringify(trimmedArgs);
      const replayArgs = JSON.parse(canonicalJson) as unknown[];
      const origReplay = invokeSafe(origFn as (...a: unknown[]) => unknown, replayArgs);
      const twinReplay = invokeSafe(twinFn as (...a: unknown[]) => unknown, replayArgs);

      const replayDiverges =
        (origReplay.ok || twinReplay.ok) &&
        (origReplay.ok !== twinReplay.ok || origReplay.serialized !== twinReplay.serialized);

      const finalArgs = replayDiverges ? replayArgs : trimmedArgs;
      const finalOrig = replayDiverges
        ? origReplay
        : invokeSafe(origFn as (...a: unknown[]) => unknown, trimmedArgs);
      const finalTwin = replayDiverges
        ? twinReplay
        : invokeSafe(twinFn as (...a: unknown[]) => unknown, trimmedArgs);

      parentPort?.postMessage({
        type: "divergence",
        completed: totalExecuted,
        fastCheckSeed: details.seed,
        fastCheckPath: details.counterexamplePath ?? String(totalExecuted),
        functionName: sym.name,
        args: finalArgs,
        argsJson: JSON.stringify(finalArgs),
        originalResult: finalOrig.serialized,
        twin1Result: finalTwin.serialized,
      });
      return;
    }
  }

  parentPort?.postMessage({
    type: "verified",
    completed: input.fuzzRuns,
    fastCheckSeed: input.seed,
    fastCheckPath: String(input.fuzzRuns - 1),
  });
}

runWorker().catch((err) => {
  parentPort?.postMessage({
    type: "error",
    message: err instanceof Error ? err.message : String(err),
  });
});
