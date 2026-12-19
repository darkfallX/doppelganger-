import fs from "node:fs";
import path from "node:path";

const PROJECT_ROOT = path.resolve(import.meta.dirname, "../..");
const CHECK_DIRS = ["engine", "server", "web", "scripts", ".github", "runs/verified-nightshift-6h"];
const CHECK_ROOT_FILES = ["README.md", "sonar-project.properties", "vercel.json", ".env.example"];
const CHECK_EXT = /\.(ts|tsx|mjs|js|json|jsonl|yml|yaml|ps1|md|html|properties)$/i;

const FORBIDDEN_PATTERNS: Array<{ name: string; regex: RegExp; tsOnly?: boolean }> = [
  { name: "Legacy @omega/ package import (must use @future-agi/omega-*)", regex: /from\s+["']@omega\//, tsOnly: true },
  { name: "Hardcoded Google AI Studio key", regex: /AIza[0-9A-Za-z_-]{35}/ },
  { name: "Hardcoded Groq API key", regex: /gsk_[0-9A-Za-z]{40,}/ },
  { name: "Hardcoded OpenRouter API key", regex: /sk-or-v1-[0-9A-Za-z]{32,}/ },
  { name: "Hardcoded OpenAI/Anthropic key", regex: /sk-(?:proj|ant)-[0-9A-Za-z_-]{20,}/ },
  { name: "Hardcoded GitHub PAT", regex: /(?:ghp_[0-9A-Za-z]{30,}|github_pat_[0-9A-Za-z_]{30,})/ },
  { name: "Hardcoded Sonar token", regex: /(?:sqp|squ|sqa)_[0-9a-f]{32,}/i },
];

function walkFiles(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name === "coverage") continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(fullPath, out);
    } else if (CHECK_EXT.test(entry.name)) {
      out.push(fullPath);
    }
  }
  return out;
}

function main(): void {
  const issues: string[] = [];
  const files: string[] = [];

  for (const sub of CHECK_DIRS) {
    walkFiles(path.join(PROJECT_ROOT, sub), files);
  }
  for (const rootFile of CHECK_ROOT_FILES) {
    const abs = path.join(PROJECT_ROOT, rootFile);
    if (fs.existsSync(abs)) files.push(abs);
  }

  for (const file of files) {
    if (file.endsWith(`${path.sep}lint.ts`)) continue;
    const content = fs.readFileSync(file, "utf8");
    const isTs = /\.(ts|tsx|mjs|js)$/.test(file);
    for (const rule of FORBIDDEN_PATTERNS) {
      if (rule.tsOnly && !isTs) continue;
      if (rule.regex.test(content)) {
        issues.push(`${path.relative(PROJECT_ROOT, file)}: ${rule.name}`);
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

  console.log(`Doppelganger lint passed (${files.length} files scanned: 0 secret leaks, 0 @omega/* imports).`);
}

main();
