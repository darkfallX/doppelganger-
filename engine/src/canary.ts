/**
 * Clean-Room Contamination Canary & TypeScript Signature Extractor.
 * Computes both literal lexical 4-gram overlap and alpha-renamed structural AST-token
 * similarity between Original and Twin implementations so identifier renaming cannot
 * disguise verbatim memorization.
 */

const TS_KEYWORDS = new Set([
  "export", "import", "from", "function", "const", "let", "var", "return",
  "if", "else", "for", "while", "do", "switch", "case", "default", "break",
  "continue", "throw", "try", "catch", "finally", "new", "typeof", "instanceof",
  "in", "of", "as", "type", "interface", "enum", "class", "extends", "implements",
  "true", "false", "null", "undefined", "void", "number", "string", "boolean",
  "unknown", "any", "never", "async", "await", "Math", "Number", "String", "Array",
  "Object", "Record", "Date", "Error", "RangeError", "RegExp",
]);

function stripCommentsAndWhitespace(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\/\/[^\r\n]*/g, " ")
    .trim();
}

export function tokenizeNormalizedTs(source: string, alphaRename: boolean): string[] {
  const clean = stripCommentsAndWhitespace(source);
  const tokenRegex = /"[^"\\]*(?:\\.[^"\\]*)*"|'[^'\\]*(?:\\.[^'\\]*)*'|`[^`\\]*(?:\\.[^`\\]*)*`|[A-Za-z_$][A-Za-z0-9_$]*|\d+(?:\.\d+)?|===|!==|==|!=|<=|>=|=>|\+\+|--|&&|\|\||[{}()[\].,:;+\-*/%<>=!&|^~?]/g;
  const rawTokens = clean.match(tokenRegex) ?? [];

  if (!alphaRename) {
    return rawTokens;
  }

  const slotMap = new Map<string, string>();
  let slotIndex = 0;

  return rawTokens.map((tok) => {
    if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(tok) && !TS_KEYWORDS.has(tok)) {
      let mapped = slotMap.get(tok);
      if (!mapped) {
        mapped = `ID_${slotIndex++}`;
        slotMap.set(tok, mapped);
      }
      return mapped;
    }
    if (/^["'`]/.test(tok)) return "STR";
    if (/^\d/.test(tok)) return "NUM";
    return tok;
  });
}

function buildShingles(tokens: string[], k: number): Set<string> {
  const set = new Set<string>();
  if (tokens.length < k) {
    if (tokens.length > 0) set.add(tokens.join("\u0001"));
    return set;
  }
  for (let i = 0; i <= tokens.length - k; i++) {
    set.add(tokens.slice(i, i + k).join("\u0001"));
  }
  return set;
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 0;
  let intersection = 0;
  for (const item of a) {
    if (b.has(item)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export interface CanaryAssessment {
  score: number;
  lexicalJaccard: number;
  structuralJaccard: number;
  contaminated: boolean;
  threshold: number;
}

/**
 * Assess similarity between Original source and clean-room Twin source.
 * Returns a weighted score in [0, 1]; scores > threshold indicate clean-room contamination.
 */
export function assessContamination(
  originalSource: string,
  twinSource: string,
  threshold = 0.8
): CanaryAssessment {
  const origLex = tokenizeNormalizedTs(originalSource, false);
  const twinLex = tokenizeNormalizedTs(twinSource, false);
  const origStruct = tokenizeNormalizedTs(originalSource, true);
  const twinStruct = tokenizeNormalizedTs(twinSource, true);

  const lexicalJaccard = jaccardSimilarity(buildShingles(origLex, 4), buildShingles(twinLex, 4));
  const structuralJaccard = jaccardSimilarity(
    buildShingles(origStruct, 5),
    buildShingles(twinStruct, 5)
  );

  // Catch both verbatim copies and alpha-renamed structural copies
  const score = Number(
    Math.max(structuralJaccard, 0.4 * lexicalJaccard + 0.6 * structuralJaccard).toFixed(4)
  );
  return {
    score,
    lexicalJaccard: Number(lexicalJaccard.toFixed(4)),
    structuralJaccard: Number(structuralJaccard.toFixed(4)),
    contaminated: score > threshold,
    threshold,
  };
}

export interface ExportedSymbolSignature {
  name: string;
  kind: "function" | "const" | "type";
  signature: string;
  jsdoc: string;
  paramNames: string[];
}

/**
 * Extract JSDoc comments + exported `.d.ts`-equivalent declarations from an Original TS module
 * without exposing any implementation body to the Twin-Builder.
 */
export function extractPublicContractStubs(source: string): {
  dtsText: string;
  symbols: ExportedSymbolSignature[];
} {
  const symbols: ExportedSymbolSignature[] = [];
  const lines: string[] = [];

  // Match optional JSDoc immediately preceding `export function ...` without crossing intermediate comments
  const fnRegex = /(\/\*\*(?:(?!\*\/)[\s\S])*\*\/\s*)?export\s+(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*(<[^>]+>)?\s*\(([^)]*)\)\s*(?::\s*([^\{]+))?\s*\{/g;
  let match: RegExpExecArray | null;
  while ((match = fnRegex.exec(source)) !== null) {
    const jsdoc = (match[1] ?? "").trim();
    const name = match[2];
    const generics = match[3] ?? "";
    const params = match[4].replace(/\s+/g, " ").trim();
    const returnType = (match[5] ?? "unknown").trim();

    const paramNames = params
      .split(",")
      .map((p) => p.trim().split(/[?:=]/)[0]?.trim() ?? "")
      .filter(Boolean);

    const decl = `export declare function ${name}${generics}(${params}): ${returnType};`;
    symbols.push({ name, kind: "function", signature: decl, jsdoc, paramNames });
    if (jsdoc) lines.push(jsdoc);
    lines.push(decl);
    lines.push("");
  }

  // Also preserve exported type/interface contracts
  const typeRegex = /(\/\*\*[\s\S]*?\*\/\s*)?(export\s+(?:type|interface)\s+[A-Za-z_$][A-Za-z0-9_$]*(?:<[^>]+>)?(?:\s*=\s*[^;]+;|\s*\{[\s\S]*?\}))/g;
  while ((match = typeRegex.exec(source)) !== null) {
    const jsdoc = (match[1] ?? "").trim();
    const decl = match[2].trim();
    const nameMatch = /export\s+(?:type|interface)\s+([A-Za-z_$][A-Za-z0-9_$]*)/.exec(decl);
    const name = nameMatch?.[1] ?? "ExportedType";
    symbols.push({ name, kind: "type", signature: decl, jsdoc, paramNames: [] });
    if (jsdoc) lines.push(jsdoc);
    lines.push(decl);
    lines.push("");
  }

  return {
    dtsText: lines.join("\n").trim() + "\n",
    symbols,
  };
}
