import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { extractPublicContractStubs, type ExportedSymbolSignature } from "./canary.js";
import { makeRunTempTag } from "./processTree.js";

export interface SealedWorkspace {
  sealDir: string;
  contractDtsPath: string;
  renamedTestPath: string;
  twinTargetPath: string;
  manifestPath: string;
  contractDts: string;
  renamedTestSource: string;
  symbols: ExportedSymbolSignature[];
  packageAlias: string;
  variant: "primary" | "secondary";
}

function renameParamsInDts(dts: string, suffix: string): string {
  // For Lazy 2nd Twin Sealer variant, perturb parameter identifiers in signature stubs
  // without altering public function names or types.
  return dts.replace(/\(([^)]*)\)/g, (_full, inner: string) => {
    if (!inner.trim()) return "()";
    const renamed = inner
      .split(",")
      .map((param) => {
        const match = /^(\s*)([A-Za-z_$][A-Za-z0-9_$]*)(\??\s*(?::|=).*)$/.exec(param);
        if (!match) return param;
        return `${match[1]}${match[2]}_${suffix}${match[3]}`;
      })
      .join(",");
    return `(${renamed})`;
  });
}

/**
 * Rewrite test imports so the sealed test file imports ONLY from `./twin-impl.js`
 * and scrubs original repository/package names into a neutral clean-room alias.
 */
function sanitizeTestForCleanRoom(
  rawTestSource: string,
  moduleBaseName: string,
  repoName: string,
  packageAlias: string
): string {
  let out = rawTestSource;

  // Replace relative imports targeting src/<module> with ./twin-impl.js
  out = out.replace(
    new RegExp(`from\\s+["']\\.\\.\\/src\\/${moduleBaseName}(?:\\.js|\\.ts)?["']`, "g"),
    'from "./twin-impl.js"'
  );
  out = out.replace(
    /from\s+["']\.\.\/src\/[^"']+["']/g,
    'from "./twin-impl.js"'
  );

  // Rename explicit package references in test descriptions/assertions (not internal tokens if module uses private diagnostics)
  if (repoName && repoName !== packageAlias) {
    out = out.replace(
      new RegExp(`\\b${escapeRegExp(repoName)}\\b(?!::internal::)`, "g"),
      packageAlias
    );
  }

  return out;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Agent 2 — Sealer:
 * Creates an isolated OS temp directory (`os.tmpdir()/doppelganger-seal-*`) containing
 * ONLY `.d.ts` exported contracts, JSDoc specifications, and package-renamed unit tests.
 * Zero `.git`, `dist/`, `node_modules/`, or Original implementation bodies ever enter.
 */
export function sealModuleWorkspace(options: {
  moduleId: string;
  originalSource: string;
  testSource: string;
  repoName: string;
  runId?: string;
  variant?: "primary" | "secondary";
}): SealedWorkspace {
  const variant = options.variant ?? "primary";
  const prefix = options.runId
    ? `doppelganger-seal-${makeRunTempTag(options.runId)}-`
    : "doppelganger-seal-";
  const sealDir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const packageAlias = variant === "primary" ? "cleanroom-specimen" : "cleanroom-alt";
  const moduleBaseName = path.basename(options.moduleId, path.extname(options.moduleId));

  const { dtsText, symbols } = extractPublicContractStubs(options.originalSource);
  const finalDts =
    variant === "secondary" ? renameParamsInDts(dtsText, "v2") : dtsText;

  const contractDtsPath = path.join(sealDir, "contract.d.ts");
  const renamedTestPath = path.join(sealDir, "contract.test.ts");
  const twinTargetPath = path.join(sealDir, "twin-impl.ts");
  const manifestPath = path.join(sealDir, "MANIFEST.json");

  const renamedTestSource = sanitizeTestForCleanRoom(
    options.testSource,
    moduleBaseName,
    options.repoName,
    packageAlias
  );

  fs.writeFileSync(contractDtsPath, finalDts, "utf8");
  fs.writeFileSync(renamedTestPath, renamedTestSource, "utf8");

  const manifest = {
    createdAt: new Date().toISOString(),
    moduleId: options.moduleId,
    variant,
    packageAlias,
    isolatedTempDir: sealDir,
    excludedArtifacts: [".git", "dist", "node_modules", "src/*.ts (original bodies)"],
    contractSha256: crypto.createHash("sha256").update(finalDts).digest("hex"),
    testSha256: crypto.createHash("sha256").update(renamedTestSource).digest("hex"),
  };
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

  return {
    sealDir,
    contractDtsPath,
    renamedTestPath,
    twinTargetPath,
    manifestPath,
    contractDts: finalDts,
    renamedTestSource,
    symbols,
    packageAlias,
    variant,
  };
}
