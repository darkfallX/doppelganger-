# Doppelgänger

**Your tests passed. But what did they miss?**

Doppelgänger is an autonomous AI software test-integrity platform. It seals your source code behind an isolated OS temp clean room, rebuilds your software blind from its public interfaces and existing tests, compares the **Original** and **AI Twin** across deterministic edge inputs, classifies every discrepancy with evidence, lets you resolve ambiguous requirements into permanent discriminating tests (**Differential Killing Proof: passes intended | kills rival**), and hands you a tamper-evident **07:00 Morning Intelligence Report** without ever editing a single line of production code.

> **Central Question:** *"Could another developer build completely different software that still passes every one of your tests?"*

> **Transparency Disclosure (Night Shift Rule 3)**
> - **Primary coding & runtime code-generation agent:** Sonar **Tirion** (`tirion 0.5.0` headless invocation via `-C <dir> --access workspace --in-process --no-subagents --no-memory-auto-save --ephemeral --format jsonl --result-file <file> --output-schema <file> --prompt @<file>` with exit-code `75` retry and `--session-id --resume-existing` for Scribe), paired with **SonarQube Cloud** Quality Gate verification and **Future AGI Omega** (`@future-agi/omega-core`, `@future-agi/omega-sdk`, `@future-agi/omega-memory`) 7-agent orchestration + SHA-256 Evidence Proof Receipts.
> - **Secondary helper disclosure:** Antigravity / Gemini assisted in scaffolding the repository, React/Vite UI, and TypeScript test harness.
> - **Zero-cost cloud LLM diversity & failover:** Supports `$0` free-tier APIs (Google Gemini `gemini-3.1-flash-lite` / `gemini-flash-lite-latest`, Groq `llama-3.3-70b-versatile`, OpenRouter `:free`, local OpenAI-compatible servers) with automatic failover for Lazy 2nd Twin model diversity, structured AI Evidence Adjudication, and offline CI verification.

---

## Verified 6-Hour Consecutive Unattended Night Shift (`runs/verified-nightshift-6h/`)

Executed completely unattended from **`2026-12-18T22:46:57Z`** to **`2026-12-19T04:46:57Z`** (**exact elapsed: `06:00:00`**, **`72` continuous cycles**, **`6,780` UTC differential fuzz inputs**, **`0` crash recoveries**, **`0` human prompts**, **`0` production source files edited**), natively powered by **Sonar Tirion `0.5.0.983`** (`tirion/gemini-3.1-flash-lite`) + **Future AGI Omega** against the universal 6-domain TypeScript suite `fixtures/corekit-ts` (**48/48 existing unit tests passing on BOTH Original and Blind AI Twins**, `0` brittle, `0` contaminated):

| Domain | Module | Tirion Session ID | Tests | Canary | Evidence Verdict | Counterexample Exposed | Differential Killing Proof |
|---|---|---|---:|---:|---|---|---|
| Date handling | `src/dateWindow.ts` | `sess_327364fa3369ff05` | `8/8` both | `0.17` | **Suspected bug (2/2 Twins, 99%)** | `normalizeIsoDate(["2026-02-30"])`: Original `"2026-03-02"` vs Twins `THROWS RangeError` | **Passes twin · Kills original** |
| Sorting & text | `src/naturalSort.ts` | `sess_f90330a9687ebc28` | `8/8` both | `0.07` | **Ambiguous requirement** | `compareNatural(["release-12","Release-9"])`: case-insensitive vs ASCII tie-break | **Passes original · Kills twin** |
| Pagination | `src/paginate.ts` | `sess_5ca3015807b559d2` | `8/8` both | `0.35` | **Ambiguous requirement** | `computePageSlice([-1,1,10])`: Original clamps `totalItems: 0` vs Twin `-1` | **Passes original · Kills twin** |
| Calculations | `src/unitLedger.ts` | `sess_785313623bf642a9` | `8/8` both | `0.12` | **Ambiguous requirement** | `allocateByWeights([2,[1,1,1],null])`: `null` decimals boundary | **Passes original · Kills twin** |
| File processing | `src/csvParser.ts` | `sess_2edc59ded2550004` | `8/8` both | `0.26` | **Verified tight** | `0` divergences across 6 hours of rotating UTC seeds | Contract verified |
| Input validation | `src/schemaGuard.ts` | `sess_c69bce19975fc956` | `8/8` both | `0.24` | **Verified tight** | `0` divergences across 6 hours of rotating UTC seeds | Contract verified |

- **Future AGI Omega Evidence Proof Receipt:** `opr-8c57cd6d82a0fe27` (`sha256:8c57cd6d82a0fe2729209a89d3e88c4f808724bd0057ef53e04a288974e03418`, `integrity=verified`, persisted in `runs/verified-nightshift-6h/omega-proof-receipts.json`)
- **Full Immutable 6-Hour Artifacts:** `runs/verified-nightshift-6h/checkpoint.json`, `events.jsonl` (115 events), `nightshift-transcript.log` (unedited UTC console transcript), `omega-workflow.json`, `morning-report.html`.
- **Automated Verification Suite:** `11 / 11` Vitest tests passing (including live `taskkill /T /F` pull-the-plug kill-and-resume proof, universal 6-domain `corekit-ts` 48/48 audit, Differential Killing Proof, live custom-input evaluation, Human-in-the-Loop test locking, Tirion JSON envelope parsing, multi-cycle unattended shifts, and Omega SHA-256 receipt validation).

---

## Four-Space Product Experience

1. **Twin Lab (Default):** Side-by-side Behavioural Comparison (`Original 8/8 passed` vs `AI Twin 8/8 passed`, Clean-Room Blind Seal + Canary gauge, interactive `Shared test input` runner to test custom inputs live like `["2025-02-29"]` vs `["2024-02-29"]`, Clean-Room Veil code toggle, and 1-click GitHub repo / 6-domain demo launcher).
2. **Live Shift:** Interactive 7-agent Omega SVG pipeline schematic (`Scout -> Sealer -> Twin -> Fuzzer -> Judge -> Scribe -> Gate`), Pull-the-Plug crash recovery ledger, and streaming filterable activity log.
3. **Case Files (+ Embedded Test Workshop):** Filterable 3-category Evidence-Based AI Verdicts (**Suspected existing bug**, **Ambiguous requirement**, **Missing test protection**), **Human-in-the-Loop Decision** bar (`Original is intended`, `AI Twin is intended`, `Confirm bug (it.fails)`), and live **Differential Killing Proof** verification (`Passes intended | Kills rival`).
4. **Morning Report:** Calm `07:00` Overnight Test-Integrity Dossier (`07:00` Light default + `03:00` OLED Dark toggle), pending human decisions, Omega SHA-256 Proof Receipt verification, SonarQube Cloud quality gate summary, and 1-click **Export standalone HTML** (zero external scripts).

---

## Architecture: 7-Agent Future AGI Omega + Sonar Tirion Pipeline

1. **Scout** — Scans target repository (`--mode=full`, or public GitHub clone via `POST /api/investigate`) or `git diff` since last checkpoint (`--mode=nightly`) to build a deterministic `moduleQueue`.
2. **Sealer** — Creates an isolated OS temp sandbox (`os.tmpdir()/doppelganger-seal-*`) containing **only** extracted `.d.ts` public signatures, JSDoc specs, and package/identifier-renamed tests (zero `.git`, `dist/`, `node_modules/`, or original function bodies).
3. **Twin-Builder** — Calls headless Sonar `tirion` (with `--no-memory-auto-save --ephemeral`, failing over cleanly to free cloud LLMs if unconfigured) inside the sealed sandbox to synthesize a blind **Twin**, then runs an **AST/token Contamination Canary** (`> 0.80` similarity -> honestly flagged `CONTAMINATED (excluded)`).
4. **Fuzzer (Referee)** — Measures exact existing unit test counts (`passed/total`) on BOTH Original and Blind Twin, then runs domain-aware `fast-check` typed arbitraries inside isolated Node `worker_threads` with per-module timeouts, atomically checkpointing `{ fastCheckSeed, fastCheckPath }`.
5. **Adjudicator** — Double-runs Original in isolated subprocesses under fixed `TZ=UTC` and `LC_ALL=C` to kill flaky noise. On confirmed divergence, spawns an independent **Lazy 2nd Twin** (comparing thrown exceptions by error class) and runs structured JSON **Evidence Verdict** adjudication (never assuming Original or Twin is automatically right).
6. **Scribe** — Generates additive regression tests (`tests/*.doppelganger.test.ts`), validates them in isolation against unmodified Original, runs **Differential Killing Proof** against BOTH Original and AI Twin (`passesIntended && killsRival`), and discards the Twin workspace.
7. **Gatekeeper** — Emits **SHA-256 tamper-evident Future AGI Omega Evidence Proof Receipts** (`omega-evidence-proof/v0`, Recipe 59), checks **SonarQube Cloud** Quality Gate, stages/opens an idempotent Draft PR containing **strictly additive test files** (`0` `src/` edits enforced programmatically), and writes `morning-report.html`.

---

## Crash-Safe Checkpointing & 6-Hour Unattended Survival

- Atomic checkpoints persist via temp-file staging + `fs.renameSync` to `runs/<runId>/checkpoint.json`, paired with append-only `runs/<runId>/events.jsonl`, `omega-workflow.json` (`FileWorkflowRunStore`), `omega-memory.json` (`InMemoryMemoryStore` snapshot), and `omega-proof-receipts.json`.
- On crash restart (`npm run shift:resume` or `--run-id=<id>`), Doppelgänger kills stray child process trees (`taskkill /PID <pid> /T /F` on Windows; process-group `SIGKILL` on POSIX), purges orphaned `doppelganger-seal-*` temp folders, skips completed modules, and resumes at the exact saved `(moduleId, phase, fastCheckSeed, fastCheckPath)` with zero repeated work and zero duplicate PRs.
- **6-hour consecutive unattended shift mode:** `npm run shift:6h` executes the baseline clean-room audit followed by deepening differential fuzzing cycles (rotating deterministic seeds) and `git diff` nightly checks until 6 hours elapse with zero interactive prompts.

---

## Quick Start

```bash
# 1. Install lean dependencies
npm install

# 2. Configure Tirion (`tirion auth`) and optional free cloud LLM / SonarQube Cloud / GitHub PR keys
cp .env.example .env

# 3. Verify typecheck, secret/import lint, and all 11 automated tests (incl. live pull-the-plug crash proof)
npm run typecheck
npm run lint
npm run test

# 4. Run a full baseline audit on the universal 6-domain suite (or a 6-hour unattended night shift)
npm run shift:full
npm run shift:6h
# Resume cleanly after a hard kill / SIGKILL:
npm run shift:resume

# 5. Build static judge bundle and launch the live console (with live custom-input eval & Human-in-the-Loop APIs)
npm run build:static
npm run server
# Open http://127.0.0.1:4173
```

---

## License

MIT — see [LICENSE](./LICENSE).
