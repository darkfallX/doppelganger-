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
 * Returns true when two TypeScript implementations normalize to identical token sequences
 * (ignoring comments and whitespace), preventing duplicate/cached outputs from counting
 * as independent multi-twin consensus.
 */
export function areImplementationsIdentical(codeA: string, codeB: string): boolean {
  const normA = tokenizeNormalizedTs(codeA, false).join("\u0001");
  const normB = tokenizeNormalizedTs(codeB, false).join("\u0001");
  return normA.length > 0 && normA === normB;
}

function skipStringOrTemplate(src: string, start: number): number {
  const quote = src[start];
  let i = start + 1;
  while (i < src.length) {
    const ch = src[i];
    if (ch === "\\") {
      i += 2;
      continue;
    }
    if (quote === "`" && ch === "$" && src[i + 1] === "{") {
      i = skipBalancedBlock(src, i + 1, "{", "}");
      continue;
    }
    if (ch === quote) {
      return i + 1;
    }
    i++;
  }
  return src.length;
}

function skipComment(src: string, start: number): number {
  if (src[start] === "/" && src[start + 1] === "/") {
    let i = start + 2;
    while (i < src.length && src[i] !== "\n") i++;
    return i;
  }
  if (src[start] === "/" && src[start + 1] === "*") {
    const end = src.indexOf("*/", start + 2);
    return end === -1 ? src.length : end + 2;
  }
  return start;
}

function isRegexStartContext(src: string, slashIdx: number): boolean {
  let j = slashIdx - 1;
  while (j >= 0 && /[ \t\r\n]/.test(src[j])) j--;
  if (j < 0) return true;
  return "(=,:![&|?;{}+-~*".includes(src[j]);
}

function skipRegexLiteral(src: string, start: number): number {
  let i = start + 1;
  let inClass = false;
  while (i < src.length && src[i] !== "\n" && src[i] !== "\r") {
    const ch = src[i];
    if (ch === "\\") {
      i += 2;
      continue;
    }
    if (ch === "[") inClass = true;
    else if (ch === "]") inClass = false;
    else if (ch === "/" && !inClass) {
      i++;
      while (i < src.length && /[a-z]/i.test(src[i])) i++;
      return i;
    }
    i++;
  }
  return start + 1;
}

function skipBalancedBlock(src: string, start: number, openCh: string, closeCh: string): number {
  if (src[start] !== openCh) return start;
  let depth = 0;
  let i = start;
  while (i < src.length) {
    const ch = src[i];
    if (ch === "/" && (src[i + 1] === "/" || src[i + 1] === "*")) {
      i = skipComment(src, i);
      continue;
    }
    if (ch === "/" && isRegexStartContext(src, i)) {
      i = skipRegexLiteral(src, i);
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      i = skipStringOrTemplate(src, i);
      continue;
    }
    if (ch === openCh) {
      depth++;
    } else if (ch === closeCh) {
      depth--;
      if (depth === 0) return i + 1;
    }
    i++;
  }
  return src.length;
}

function skipWhitespaceAndComments(
  src: string,
  start: number,
  onJsDoc?: (comment: string) => void
): number {
  let i = start;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === "/" && src[i + 1] === "/") {
      i = skipComment(src, i);
      continue;
    }
    if (ch === "/" && src[i + 1] === "*") {
      const end = skipComment(src, i);
      if (src[i + 2] === "*" && src[i + 3] !== "/") {
        onJsDoc?.(src.slice(i, end).trim());
      }
      i = end;
      continue;
    }
    break;
  }
  return i;
}

function readIdentifier(src: string, start: number): { value: string; end: number } | null {
  if (start >= src.length || !/[A-Za-z_$]/.test(src[start])) return null;
  let i = start + 1;
  while (i < src.length && /[A-Za-z0-9_$]/.test(src[i])) i++;
  return { value: src.slice(start, i), end: i };
}

function extractParamNamesFromList(paramsText: string): string[] {
  const names: string[] = [];
  let depth = 0;
  let current = "";
  for (let i = 0; i < paramsText.length; i++) {
    const ch = paramsText[i];
    if (ch === "(" || ch === "{" || ch === "[" || ch === "<") depth++;
    else if (ch === ")" || ch === "}" || ch === "]" || ch === ">") depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) {
      const cleaned = current.trim().replace(/^\.\.\./, "").split(/[?:=]/)[0]?.trim() ?? "";
      if (cleaned) names.push(cleaned);
      current = "";
    } else {
      current += ch;
    }
  }
  const tail = current.trim().replace(/^\.\.\./, "").split(/[?:=]/)[0]?.trim() ?? "";
  if (tail) names.push(tail);
  return names;
}

/**
 * Leak-proof token-level TypeScript contract extractor.
 * Scans top-level declarations while structurally skipping every function `{ ... }` body,
 * attaching ONLY the immediately adjacent JSDoc comment so implementation code can never
 * leak into `contract.d.ts` (even when a documented function precedes a documented interface).
 */
export function extractPublicContractStubs(source: string): {
  dtsText: string;
  symbols: ExportedSymbolSignature[];
} {
  const symbols: ExportedSymbolSignature[] = [];
  const lines: string[] = [];
  let pendingJsDoc = "";
  let i = 0;

  while (i < source.length) {
    i = skipWhitespaceAndComments(source, i, (doc) => {
      pendingJsDoc = doc;
    });
    if (i >= source.length) break;

    const ch = source[i];
    if (ch === "'" || ch === '"' || ch === "`") {
      pendingJsDoc = "";
      i = skipStringOrTemplate(source, i);
      continue;
    }
    if (ch === "{") {
      pendingJsDoc = "";
      i = skipBalancedBlock(source, i, "{", "}");
      continue;
    }
    if (ch === "(") {
      pendingJsDoc = "";
      i = skipBalancedBlock(source, i, "(", ")");
      continue;
    }
    if (ch === "[") {
      pendingJsDoc = "";
      i = skipBalancedBlock(source, i, "[", "]");
      continue;
    }

    const tok = readIdentifier(source, i);
    if (!tok) {
      pendingJsDoc = "";
      i++;
      continue;
    }

    if (tok.value !== "export") {
      pendingJsDoc = "";
      i = tok.end;
      continue;
    }

    const attachedDoc = pendingJsDoc;
    pendingJsDoc = "";

    let cursor = skipWhitespaceAndComments(source, tok.end);
    let nextTok = readIdentifier(source, cursor);
    if (!nextTok) {
      i = cursor;
      continue;
    }

    if (nextTok.value === "async") {
      cursor = skipWhitespaceAndComments(source, nextTok.end);
      nextTok = readIdentifier(source, cursor);
      if (!nextTok) {
        i = cursor;
        continue;
      }
    }

    if (nextTok.value === "function") {
      cursor = skipWhitespaceAndComments(source, nextTok.end);
      const nameTok = readIdentifier(source, cursor);
      if (!nameTok) {
        i = cursor;
        continue;
      }
      cursor = skipWhitespaceAndComments(source, nameTok.end);
      let generics = "";
      if (source[cursor] === "<") {
        const genEnd = skipBalancedBlock(source, cursor, "<", ">");
        generics = source.slice(cursor, genEnd);
        cursor = skipWhitespaceAndComments(source, genEnd);
      }
      if (source[cursor] !== "(") {
        i = cursor;
        continue;
      }
      const paramsEnd = skipBalancedBlock(source, cursor, "(", ")");
      const paramsRaw = source.slice(cursor + 1, paramsEnd - 1).replace(/\s+/g, " ").trim();
      cursor = skipWhitespaceAndComments(source, paramsEnd);

      let returnType = "unknown";
      if (source[cursor] === ":") {
        const retStart = cursor + 1;
        let scan = retStart;
        let depth = 0;
        while (scan < source.length) {
          const c = source[scan];
          if (c === "/" && (source[scan + 1] === "/" || source[scan + 1] === "*")) {
            scan = skipComment(source, scan);
            continue;
          }
          if (c === "'" || c === '"' || c === "`") {
            scan = skipStringOrTemplate(source, scan);
            continue;
          }
          if (c === "(" || c === "<" || c === "[") depth++;
          else if (c === ")" || c === ">" || c === "]") depth = Math.max(0, depth - 1);
          else if (c === "{" && depth === 0) {
            // Distinguish return-type object literal from function body by checking if preceded by `:`/`=>` or ends before `{`
            // Find the function body `{` at depth 0
            break;
          } else if (c === ";" && depth === 0) {
            break;
          }
          scan++;
        }
        returnType = source.slice(retStart, scan).replace(/\s+/g, " ").trim() || "unknown";
        cursor = scan;
      }

      // Skip straight past the entire function implementation body so zero body tokens ever enter dtsText!
      cursor = skipWhitespaceAndComments(source, cursor);
      if (source[cursor] === "{") {
        i = skipBalancedBlock(source, cursor, "{", "}");
      } else if (source[cursor] === ";") {
        i = cursor + 1;
      } else {
        i = cursor;
      }

      const decl = `export declare function ${nameTok.value}${generics}(${paramsRaw}): ${returnType};`;
      symbols.push({
        name: nameTok.value,
        kind: "function",
        signature: decl,
        jsdoc: attachedDoc,
        paramNames: extractParamNamesFromList(paramsRaw),
      });
      if (attachedDoc) lines.push(attachedDoc);
      lines.push(decl);
      lines.push("");
      continue;
    }

    if (nextTok.value === "interface") {
      const declStart = tok.end - "export".length;
      cursor = skipWhitespaceAndComments(source, nextTok.end);
      const nameTok = readIdentifier(source, cursor);
      if (!nameTok) {
        i = cursor;
        continue;
      }
      // Scan forward to the opening `{` of the interface body
      let scan = nameTok.end;
      while (scan < source.length && source[scan] !== "{") {
        if (source[scan] === "/" && (source[scan + 1] === "/" || source[scan + 1] === "*")) {
          scan = skipComment(source, scan);
          continue;
        }
        scan++;
      }
      const bodyEnd = skipBalancedBlock(source, scan, "{", "}");
      const decl = source.slice(declStart, bodyEnd).trim();
      symbols.push({
        name: nameTok.value,
        kind: "type",
        signature: decl,
        jsdoc: attachedDoc,
        paramNames: [],
      });
      if (attachedDoc) lines.push(attachedDoc);
      lines.push(decl);
      lines.push("");
      i = bodyEnd;
      continue;
    }

    if (nextTok.value === "type") {
      const declStart = tok.end - "export".length;
      cursor = skipWhitespaceAndComments(source, nextTok.end);
      const nameTok = readIdentifier(source, cursor);
      if (!nameTok) {
        i = cursor;
        continue;
      }
      let scan = nameTok.end;
      let depth = 0;
      while (scan < source.length) {
        const c = source[scan];
        if (c === "/" && (source[scan + 1] === "/" || source[scan + 1] === "*")) {
          scan = skipComment(source, scan);
          continue;
        }
        if (c === "'" || c === '"' || c === "`") {
          scan = skipStringOrTemplate(source, scan);
          continue;
        }
        if (c === "{" || c === "(" || c === "[" || c === "<") depth++;
        else if (c === "}" || c === ")" || c === "]" || c === ">") depth = Math.max(0, depth - 1);
        else if (c === ";" && depth === 0) {
          scan++;
          break;
        }
        scan++;
      }
      const decl = source.slice(declStart, scan).trim();
      symbols.push({
        name: nameTok.value,
        kind: "type",
        signature: decl,
        jsdoc: attachedDoc,
        paramNames: [],
      });
      if (attachedDoc) lines.push(attachedDoc);
      lines.push(decl);
      lines.push("");
      i = scan;
      continue;
    }

    i = nextTok.end;
  }

  return {
    dtsText: lines.join("\n").trim() + "\n",
    symbols,
  };
}
