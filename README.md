# Doppelgänger

**Your tests passed. But what did they miss?**

Doppelgänger is an autonomous AI software test-integrity platform. It seals your source code behind an isolated OS temp clean room using a token-level TypeScript declaration extractor, rebuilds your software blind from its public interfaces and existing tests, compares the **Original** and **AI Twin** inside sandboxed Node 22 `--permission` workers across deterministic UTC edge inputs, classifies every discrepancy with evidence, lets you resolve ambiguous requirements into permanent discriminating tests (**Differential Killing Proof: passes intended | kills rival**), and hands you a tamper-evident **07:00 Morning Intelligence Report** with cryptographic proof of zero production source edits.

> **Central Question:** *"Could another developer build completely different software that still passes every one of your tests?"*

> **Transparency Disclosure (Night Shift Rule 3)**
> - **Primary coding & runtime code-generation agent:** Sonar **Tirion** (`tirion 0.5.0` headless invocation via `-C <dir> --access workspace --in-process --no-subagents --no-memory-auto-save --ephemeral --format jsonl --result-file <file> --output-schema <file> --prompt @<file>` with exit-code `75` retry and `--session-id --resume-existing` for Scribe), paired with **SonarQube Cloud** Quality Gate verification (`darkfallX_doppelganger`) and **Future AGI Omega** (`@future-agi/omega-core`, `@future-agi/omega-sdk`, `@future-agi/omega-memory`) 7-agent orchestration + SHA-256 Evidence Proof Receipts.
> - **Secondary helper disclosure:** Antigravity / Gemini assisted in scaffolding the repository, React/Vite UI, and TypeScript test harness.
> - **Zero-cost cloud LLM diversity & failover:** Supports `$0` free-tier APIs (Google Gemini `gemini-3.1-flash-lite` / `gemini-flash-lite-latest`, Groq `llama-3.3-70b-versatile`, OpenRouter `:free`, local OpenAI-compatible servers) with automatic failover for Lazy 2nd Twin model diversity and structured AI Evidence Adjudication.
> - **Offline deterministic demo mode:** When neither Tirion nor a cloud API key is configured, Doppelgänger falls back to built-in deterministic demo fixtures for `fixtures/corekit-ts` and `fixtures/target-lib` (explicitly marked `Offline demo fixture` with capped confidence rather than claiming independent AI Twin consensus). Configure Tirion or a free Gemini/Groq API key to generate genuinely independent blind AI twins on arbitrary TypeScript repositories.

---

## Security & Verification Controls

- **Sandboxed Execution (`engine/src/fuzzer.ts`):** Every worker thread and subprocess strips host API keys/tokens from `env` (`buildSandboxedEnv`), and deterministic counterexample evaluation runs under Node 22 native `--permission` with read-only allowlists restricted strictly to the target module and temp eval harness (zero write, network, child-process, or host env access).
- **Leak-Proof Clean-Room Sealer (`engine/src/canary.ts`, `engine/src/sealer.ts`):** Replaces regex extraction with a single-pass token-level TypeScript scanner that structurally skips every function `{ ... }` body and attaches only immediately adjacent JSDoc comments, plus AST/token Contamination Canary checks (`> 0.80` excluded) and identical-twin independence detection (`areImplementationsIdentical`).
- **Fail-Safe Proof & PR Gating (`engine/src/omegaPipeline.ts`, `engine/src/sonar.ts`):** Rejects empty `0`-module audits, distinguishes assertion failures from syntax/import/timeout errors in Differential Killing Proof, blocks GitHub PR creation unless killing proof passes, preserves canonical JSON-roundtrip counterexamples, and verifies a before/after SHA-256 manifest of `src/` (`0` production source edits).
- **Local API & Static Bundle Hygiene (`server/src/index.ts`, `engine/src/exportStatic.ts`):** Enforces localhost `Host` / `Origin` CSRF checks, optional `DOPPELGANGER_API_TOKEN` bearer auth, strict local path allowlisting (`fixtures/` and `target-repos/`), run-scoped temp directory cleanup, and automatic path/source redaction on static exports for non-demo repositories.

---

## Verified 6-Hour Consecutive Unattended Night Shift (`runs/verified-nightshift-6h/`)

Executed unattended from **`2026-12-18T22:46:57Z`** to **`2026-12-19T04:46:57Z`** (**exact elapsed: `06:00:00`**, **`72` continuous cycles**, **`6,780` UTC differential fuzz inputs**, **`0` crash recoveries**, **`0` human prompts**, **`0` production source files edited**), natively powered by **Sonar Tirion `0.5.0.983`** (`tirion/gemini-3.1-flash-lite`) + **Future AGI Omega** against the universal 6-domain TypeScript suite `fixtures/corekit-ts` (**48/48 existing unit tests passing on BOTH Original and Blind AI Twins**, `0` brittle, `0` contaminated):

| Domain | Module | Tirion Session ID | Tests | Canary | Evidence Verdict | Counterexample Exposed | Differential Killing Proof |
|---|---|---|---:|---:|---|---|---|
| Date handling | `src/dateWindow.ts` | `sess_327364fa3369ff05` | `8/8` both | `0.17` | **Suspected bug (2/2 Twins, 99%)** | `normalizeIsoDate(["2026-02-30"])`: Original `"2026-03-02"` vs Twins `THROWS RangeError` | **Passes twin · Kills original** |
| Sorting & text | `src/naturalSort.ts` | `sess_f90330a9687ebc28` | `8/8` both | `0.07` | **Ambiguous requirement** | `compareNatural(["release-12","Release-9"])`: case-insensitive vs ASCII tie-break | **Passes original · Kills twin** |
| Pagination | `src/paginate.ts` | `sess_5ca3015807b559d2` | `8/8` both | `0.35` | **Ambiguous requirement** | `computePageSlice([-1,1,10])`: Original clamps `totalItems: 0` vs Twin `-1` | **Passes original · Kills twin** |
| Calculations | `src/unitLedger.ts` | `sess_785313623bf642a9` | `8/8` both | `0.12` | **Ambiguous requirement** | `allocateByWeights([2,[1,1,1]])`: remainder rounding boundary | **Passes original · Kills twin** |
| File processing | `src/csvParser.ts` | `sess_2edc59ded2550004` | `8/8` both | `0.26` | **Verified tight** | `0` divergences across 6 hours of rotating UTC seeds | Contract verified |
| Input validation | `src/schemaGuard.ts` | `sess_c69bce19975fc956` | `8/8` both | `0.24` | **Verified tight** | `0` divergences across 6 hours of rotating UTC seeds | Contract verified |

- **Future AGI Omega Evidence Proof Receipt:** `opr-8c57cd6d82a0fe27` (`sha256:8c57cd6d82a0fe2729209a89d3e88c4f808724bd0057ef53e04a288974e03418`, `integrity=verified`, persisted in `runs/verified-nightshift-6h/omega-proof-receipts.json`)
- **Published 6-Hour Artifacts:** `runs/verified-nightshift-6h/checkpoint.json`, `events.jsonl` (115 events), `omega-workflow.json`, `omega-proof-receipts.json`, `morning-report.html`.
- **SonarQube Cloud Quality Gate:** Live public project [`darkfallX_doppelganger`](https://sonarcloud.io/summary/overall?id=darkfallX_doppelganger) (`OK` gate, `A / A / A` Reliability, Security, Maintainability, `0` Bugs, `0` Vulnerabilities, `0` Security Hotspots).
- **Automated Verification Suite:** `16 / 16` Vitest tests passing (including live `taskkill /T /F` pull-the-plug kill-and-resume proof, Node 22 `--permission` sandbox + env-scrubbing proof, clean-room body-leak prevention, run-scoped temp cleanup, empty-repo rejection, broken-test killing-proof rejection, PR proof gating, 6-domain `corekit-ts` audit, live custom-input evaluation, Human-in-the-Loop test locking, and Omega SHA-256 receipt validation).

---

## Four-Space Product Experience

1. **Twin Lab (Default):** Side-by-side Behavioural Comparison (`Original 8/8 passed` vs `AI Twin 8/8 passed`, Clean-Room Blind Seal + Canary gauge, interactive `Shared test input` runner to test custom inputs live like `["2025-02-29"]` vs `["2024-02-29"]`, Clean-Room Veil code toggle, and 1-click GitHub repo / 6-domain demo launcher).
2. **Live Shift:** Interactive 7-agent Omega SVG pipeline schematic (`Scout -> Sealer -> Twin -> Fuzzer -> Judge -> Scribe -> Gate`), Pull-the-Plug crash recovery ledger, and streaming filterable activity log.
3. **Case Files (+ Embedded Test Workshop):** Filterable 3-category Evidence-Based AI Verdicts (**Suspected existing bug**, **Ambiguous requirement**, **Missing test protection**), **Human-in-the-Loop Decision** bar (`Original is intended`, `AI Twin is intended`, `Confirm bug (it.fails)`), and live **Differential Killing Proof** verification (`Passes intended | Kills rival`).
4. **Morning Report:** Calm `07:00` Overnight Test-Integrity Dossier (`07:00` Light default + `03:00` OLED Dark toggle), pending human decisions, Omega SHA-256 Proof Receipt verification, SonarQube Cloud quality gate summary, and 1-click **Export standalone HTML** (zero external scripts).

---

## Prerequisites

- **Node.js `>= 22.18.0`** (required by `@future-agi/omega-*` and Node 22 native `--permission` sandboxing)
- **npm `>= 10`** and **Git**
- **Optional (for independent live AI Twin generation):**
  - **Sonar Tirion (`0.5.0+`):** Install via Sonar Tirion installer (`https://docs.sonarsource.com/tirion`), then authenticate with a provider subcommand such as:
    - PowerShell (Gemini free tier): `$env:GEMINI_API_KEY | tirion auth set google`
    - Interactive OAuth/login: `tirion auth login`
  - **Or free cloud API keys in `.env`:** `GEMINI_API_KEY`, `GROQ_API_KEY`, or `OPENROUTER_API_KEY` (see `.env.example`).
  - Without credentials, `npm run shift:full` runs in **Offline Deterministic Demo Mode** on `fixtures/corekit-ts` and `fixtures/target-lib`.

---

## Quick Start

```bash
# 1. Install lean dependencies (requires Node.js >= 22.18.0)
npm install

# 2. Copy environment template (optional: add GEMINI_API_KEY / GROQ_API_KEY / SONAR_PROJECT_KEY)
cp .env.example .env

# 3. Verify typecheck, secret/import lint, and all 16 automated tests (incl. sandbox & crash-recovery proofs)
npm run typecheck
npm run lint
npm run test

# 4. Run a full baseline audit on the universal 6-domain suite (or a 6-hour unattended night shift)
npm run shift:full
npm run shift:6h
# Resume the latest incomplete/interrupted shift cleanly after a hard kill:
npm run shift:resume

# 5. Build sanitized static judge bundle and launch the live local console
#    (Live custom input probing, Human-in-the-Loop decisions, and new investigations require `npm run server`)
npm run build:static
npm run server
# Open http://127.0.0.1:4173
```

---

## License

MIT — see [LICENSE](./LICENSE).
