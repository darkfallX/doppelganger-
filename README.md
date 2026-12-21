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

Executed unattended from **`2026-12-20T23:00:17Z`** to **`2026-12-21T05:00:17Z`** (**exact elapsed: `06:00:00`**, **`72` continuous cycles**, **`6,653` UTC differential fuzz inputs**, **`0` crash recoveries**, **`0` human prompts**, **`0` production source files edited** — cryptographically verified via identical before/after `src/` SHA-256 `190f1ab7b44d38c0...`), natively powered by **Sonar Tirion `0.5.0.983`** (`tirion/gemini-3.1-flash-lite`, with automatic free-tier `gemini-flash-lite-latest` failover) + **Future AGI Omega** + live **SonarQube Cloud (`PASS`)** against the universal 6-domain TypeScript suite `fixtures/corekit-ts` (**48/48 existing unit tests passing on BOTH Original and Blind AI Twins**, `0` brittle, `0` contaminated, `4/4` discrepancies independently reproduced and confirmed `twin2Independent: true`):

| Domain | Module | Driver / Session | Tests | Canary | Evidence Verdict | Counterexample Exposed | Differential Killing Proof |
|---|---|---|---:|---:|---|---|---|
| Date handling | `src/dateWindow.ts` | Tirion `sess_bf7fc4907f0e31d8` | `8/8` both | `0.18` | **Suspected bug (2 independent Twins)** | `normalizeIsoDate(["2026-02-30"])`: Original `"2026-03-02"` vs Twins `THROWS RangeError` | **Passes twin · Kills original** |
| Sorting & text | `src/naturalSort.ts` | Tirion `sess_7c04ec46cd01b92d` | `8/8` both | `0.05` | **Ambiguous requirement** | `compareNatural(["Ti\\g}WgR=","item2"])`: Original `1` vs Twin `-1` | **Passes original · Kills twin** |
| Pagination | `src/paginate.ts` | Tirion `sess_81f98ba87d25784d` | `8/8` both | `0.41` | **Ambiguous requirement** | `computePageSlice([-1,1,10])`: Original clamps `totalItems: 0` vs Twin `-1` | **Passes original · Kills twin** |
| Calculations | `src/unitLedger.ts` | Tirion `sess_899aeb2934b9eb35` | `8/8` both | `0.12` | **Ambiguous requirement** | `allocateByWeights([2,[1,1,1]])`: Original `[0.67,0.67,0.66]` vs Twin `[0.66,0.67,0.67]` | **Passes original · Kills twin** |
| File processing | `src/csvParser.ts` | Gemini failover (`gemini-flash-lite-latest`) | `8/8` both | `0.21` | **Verified tight** | `0` divergences across 6 hours of rotating UTC seeds | Contract verified |
| Input validation | `src/schemaGuard.ts` | Tirion `sess_e67f6c2e2c816eb0` | `8/8` both | `0.22` | **Verified tight** | `0` divergences across 6 hours of rotating UTC seeds | Contract verified |

- **Future AGI Omega Evidence Proof Receipt:** `opr-87ebc86a53036b9c` (`sha256:87ebc86a53036b9c71b0018e9b25a9041849667ac0568aa0aaec1b8e07cf40e5`, `integrity=verified`, `7/7` receipts validated in `runs/verified-nightshift-6h/omega-proof-receipts.json`)
- **Published 6-Hour Artifacts:** `runs/verified-nightshift-6h/checkpoint.json` (portable `repoPath: "fixtures/corekit-ts"`, `Sonar: PASS`, before/after `src/` SHA-256), `events.jsonl` (115 events), `nightshift-transcript.log` (304 sanitized UTC lines), `omega-workflow.json`, `omega-proof-receipts.json`, `morning-report.html`.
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
