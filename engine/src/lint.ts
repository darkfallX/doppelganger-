import fs from "node:fs";
import path from "node:path";

const PROJECT_ROOT = path.resolve(import.meta.dirname, "../..");
const CHECK_DIRS = ["engine", "server", "web"];

const FORBIDDEN_PATTERNS: Array<{ name: string; regex: RegExp }> = [
  { name: "Legacy @omega/ package import (must use @future-agi/omega-*)", regex: /from\s+["']@omega\// },
  { name: "Hardcoded Google AI Studio key", regex: /AIza[0-9A-Za-z_-]{35}/ },
  { name: "Hardcoded Groq API key", regex: /gsk_[0-9A-Za-z]{40,}/ },
  { name: "Hardcoded OpenRouter API key", regex: /sk-or-v1-[0-9A-Za-z]{32,}/ },
  { name: "Hardcoded GitHub PAT", regex: /ghp_[0-9A-Za-z]{30,}/ },
  { name: "Hardcoded Sonar token", regex: /sqp_[0-9a-f]{32,}/ },
];

function walkTsFiles(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist") continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkTsFiles(fullPath, out);
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(fullPath);
    }
  }
  return out;
}

function main(): void {
  const issues: string[] = [];

  for (const sub of CHECK_DIRS) {
    for (const file of walkTsFiles(path.join(PROJECT_ROOT, sub))) {
      if (file.endsWith(`${path.sep}lint.ts`)) continue;
      const content = fs.readFileSync(file, "utf8");
      for (const rule of FORBIDDEN_PATTERNS) {
        if (rule.regex.test(content)) {
          issues.push(`${path.relative(PROJECT_ROOT, file)}: ${rule.name}`);
        }
      }
    }
  }

  if (issues.length > 0) {
    console.error("Doppelganger lint failed:");
    for (const issue of issues) {
      console.error(`  - ${issue}`);
    }
    process.exit(1);
  }

  console.log("Doppelganger lint passed (0 secret leaks, 0 @omega/* imports).");
}

main();
