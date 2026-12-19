import {
  computeHeadlineSummary,
  type AuditEvent,
  type ModuleCheckpoint,
  type ShiftCheckpoint,
} from "./types.js";

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function verdictLabel(mod: ModuleCheckpoint): string {
  if (mod.verdictCategory === "suspected-existing-bug" || mod.outcome === "suspected-bug") {
    return "Suspected existing bug";
  }
  if (mod.verdictCategory === "ambiguous-requirement") {
    return "Ambiguous requirement";
  }
  if (mod.verdictCategory === "missing-test-protection" || mod.outcome === "spec-gap") {
    return "Missing test protection";
  }
  if (mod.outcome === "verified") return "Verified tight";
  if (mod.outcome === "contaminated") return "Canary excluded";
  if (mod.outcome === "brittle") return "Brittle test";
  return "Pending";
}

function verdictPillClass(mod: ModuleCheckpoint): string {
  if (mod.verdictCategory === "suspected-existing-bug" || mod.outcome === "suspected-bug") {
    return "pill-bug";
  }
  if (
    mod.verdictCategory === "ambiguous-requirement" ||
    mod.verdictCategory === "missing-test-protection" ||
    mod.outcome === "spec-gap"
  ) {
    return "pill-warn";
  }
  if (mod.outcome === "verified") return "pill-ok";
  return "pill-neutral";
}

/**
 * Self-contained, zero-external-script 07:00 Morning Intelligence Report HTML
 * matching the locked Nunito Daylight Comparison Sheet palette and structure.
 */
export function buildStandaloneMorningReportHtml(
  checkpoint: ShiftCheckpoint,
  events: AuditEvent[]
): string {
  const summary = computeHeadlineSummary(checkpoint);
  const modules = checkpoint.moduleQueue
    .map((id) => checkpoint.modules[id])
    .filter((m): m is ModuleCheckpoint => Boolean(m));

  const sampleBanner = checkpoint.isSampleFixture
    ? `<div class="notice notice-sample"><strong>SAMPLE INSPECTION RUN</strong> Pre-loaded reference telemetry for UI evaluation. Run <code>npm run shift</code> to investigate locally.</div>`
    : `<div class="notice notice-live"><strong>VERIFIED MORNING INTELLIGENCE REPORT</strong> Generated from <code>runs/${escapeHtml(checkpoint.runId)}/checkpoint.json</code> and <code>events.jsonl</code>.</div>`;

  const moduleRows = modules
    .map((mod) => {
      const testPassMeta =
        mod.existingTestsTotal && mod.existingTestsTotal > 0
          ? `Original ${mod.existingTestsPassed ?? 0}/${mod.existingTestsTotal} passed · AI Twin ${mod.twinTestsPassed ?? 0}/${mod.twinTestsTotal ?? mod.existingTestsTotal} passed`
          : `cases ${mod.fuzzIterationsCompleted}/${mod.fuzzIterationsTarget}`;

      const divergenceHtml = mod.divergingInput
        ? `<div class="split-diff">
             <div class="diff-cell">
               <div class="meta-label">Original output</div>
               <div class="diff-val">${escapeHtml(mod.divergingInput.originalResult)}</div>
             </div>
             <div class="diff-cell diff-twin">
               <div class="meta-label">AI Twin output${mod.divergingInput.twin2Result !== undefined ? ` (Twin 2: ${escapeHtml(mod.divergingInput.twin2Result)})` : ""}</div>
               <div class="diff-val">${escapeHtml(mod.divergingInput.twin1Result)}</div>
             </div>
           </div>
           <div class="input-bar"><code>${escapeHtml(mod.divergingInput.functionName || "call")}(${escapeHtml(mod.divergingInput.argsJson)})</code><span>TZ=${escapeHtml(mod.divergingInput.tzUsed)} · LC_ALL=${escapeHtml(mod.divergingInput.localeUsed)} · Deterministic</span></div>`
        : "";

      const evidenceHtml = mod.evidenceVerdict
        ? `<div class="evidence-box">
             <div class="meta-label">AI Evidence & Reasoning (${Math.round(mod.evidenceVerdict.confidence * 100)}% confidence)</div>
             <p class="notes" style="margin:4px 0 6px"><strong>${escapeHtml(mod.evidenceVerdict.headline)}</strong></p>
             <p class="notes" style="margin:0">${escapeHtml(mod.evidenceVerdict.reasoning)}</p>
           </div>`
        : mod.notes
          ? `<p class="notes">${escapeHtml(mod.notes)}</p>`
          : "";

      const killingHtml = mod.killingProof
        ? `<div class="proof-strip">
             <span>Differential Killing Proof:</span>
             <strong>${mod.killingProof.passesIntended ? "Passes intended" : "Intended failed"}</strong>
             <span>|</span>
             <strong>${mod.killingProof.killsRival ? "Kills rival" : "Rival survived"}</strong>
             ${mod.humanDecision ? `<span>| Human locked: ${escapeHtml(mod.humanDecision.choice)}</span>` : ""}
           </div>`
        : "";

      const generatedTestHtml = mod.generatedTestCode
        ? `<div class="additive-block">
             <div class="meta-label">Verified additive test (${escapeHtml(mod.generatedTestPath || "additive test")})</div>
             <pre><code>${escapeHtml(mod.generatedTestCode)}</code></pre>
           </div>`
        : "";

      return `<article class="proof-card">
        <header class="proof-head">
          <div>
            <h3>${escapeHtml(mod.moduleId)}${mod.domainLabel ? ` <span class="domain-tag">${escapeHtml(mod.domainLabel)}</span>` : ""}</h3>
            <p class="mono-meta">${escapeHtml(testPassMeta)} · seed ${mod.fastCheckSeed} · canary ${mod.contaminationScore !== undefined ? mod.contaminationScore.toFixed(2) : "n/a"}${mod.omegaReceiptFingerprint ? ` · sha256:${escapeHtml(mod.omegaReceiptFingerprint.slice(0, 10))}` : ""}</p>
          </div>
          <span class="pill ${verdictPillClass(mod)}">${escapeHtml(verdictLabel(mod))}</span>
        </header>
        ${divergenceHtml}
        ${evidenceHtml}
        ${killingHtml}
        ${generatedTestHtml}
      </article>`;
    })
    .join("\n");

  const crashHtml =
    checkpoint.crashHistory.length > 0
      ? checkpoint.crashHistory
          .map(
            (c) => `<li><strong>${escapeHtml(c.detectedAt)}</strong> Interrupted at <code>${escapeHtml(c.interruptedModuleId || "none")}</code> (<code>${escapeHtml(c.interruptedPhase || "none")}</code>, seed ${c.fastCheckSeed ?? "n/a"}, path ${escapeHtml(c.fastCheckPath || "0")}); killed PIDs [${c.terminatedPids.join(", ") || "none"}]; skipped ${c.skippedCompletedModules.length} finished modules.</li>`
          )
          .join("\n")
      : `<li>Zero interruptions recorded during this shift. Atomic checkpointing armed at every phase transition.</li>`;

  const eventRows = events
    .slice(-40)
    .map(
      (e) =>
        `<tr><td class="mono">${e.seq}</td><td class="mono">${escapeHtml(e.timestamp)}</td><td class="mono">${escapeHtml(e.agent)}</td><td class="mono">${escapeHtml(e.moduleId || "run")}</td><td>${escapeHtml(e.message)}</td></tr>`
    )
    .join("\n");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Doppelganger Morning Intelligence Report (${escapeHtml(checkpoint.runId)})</title>
  <style>
    :root {
      --bg: #ffffff;
      --paper: #fffdf8;
      --rule: #ece6da;
      --panel: #f7f9f9;
      --line: #cfd9de;
      --line-soft: #eff3f4;
      --ink: #0f1419;
      --ink-2: #2f3b44;
      --mute: #536471;
      --green-ink: #00704f;
      --green-bg: rgba(0, 163, 122, 0.1);
      --red-ink: #c0154a;
      --red-bg: rgba(224, 36, 94, 0.09);
      --amber: #b26b00;
      --amber-bg: rgba(255, 173, 31, 0.14);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: var(--bg);
      color: var(--ink);
      font-family: "Nunito", ui-rounded, system-ui, -apple-system, sans-serif;
      font-size: 15px;
      line-height: 1.55;
      padding: 32px 20px 64px;
      font-variant-numeric: tabular-nums;
    }
    .container { max-width: 1120px; margin: 0 auto; }
    .notice {
      padding: 12px 16px;
      border: 0.8px solid var(--line);
      border-radius: 10px;
      font-size: 13px;
      margin-bottom: 24px;
      background: var(--panel);
      color: var(--ink-2);
    }
    .notice-sample { border-left: 3px solid var(--amber); }
    .notice-live { border-left: 3px solid var(--green-ink); }
    .masthead {
      padding-bottom: 24px;
      margin-bottom: 24px;
      border-bottom: 0.8px solid var(--line);
    }
    .kicker {
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 12px;
      color: var(--mute);
      margin-bottom: 8px;
    }
    h1 {
      font-size: clamp(28px, 3.6vw, 42px);
      line-height: 1.12;
      font-weight: 800;
      letter-spacing: -0.025em;
      margin: 0 0 10px;
    }
    .summary-line {
      font-size: 15px;
      color: var(--ink-2);
      margin: 0 0 14px;
      max-width: 74ch;
    }
    .meta-strip {
      display: flex;
      flex-wrap: wrap;
      gap: 8px 20px;
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 12px;
      color: var(--mute);
    }
    .score {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      border: 0.8px solid var(--line);
      border-radius: 12px;
      overflow: hidden;
      margin-bottom: 36px;
    }
    .score > div {
      padding: 16px 18px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .score > div + div { border-left: 0.8px solid var(--line); }
    .score span { font-size: 12.5px; color: var(--mute); font-weight: 600; }
    .score b { font-size: 26px; font-weight: 800; line-height: 1.2; }
    h2 {
      font-size: 22px;
      font-weight: 800;
      letter-spacing: -0.015em;
      margin: 36px 0 14px;
    }
    .proof-card {
      background: var(--paper);
      border: 0.8px solid var(--line);
      border-radius: 12px;
      padding: 18px 20px;
      margin-bottom: 16px;
    }
    .proof-head {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
      flex-wrap: wrap;
    }
    .proof-head h3 {
      margin: 0;
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 15px;
    }
    .domain-tag {
      font-family: "Nunito", system-ui, sans-serif;
      font-size: 12px;
      font-weight: 700;
      color: var(--mute);
      margin-left: 8px;
    }
    .mono-meta, .mono {
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 12px;
      color: var(--mute);
      margin: 4px 0 0;
    }
    .notes { font-size: 14px; color: var(--ink-2); margin: 12px 0; }
    .evidence-box {
      margin-top: 12px;
      padding: 12px 14px;
      border-radius: 10px;
      background: var(--bg);
      border: 0.8px solid var(--rule);
    }
    .proof-strip {
      margin-top: 10px;
      padding: 8px 12px;
      border-radius: 8px;
      background: var(--green-bg);
      color: var(--green-ink);
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 12px;
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 24px;
      padding: 0 10px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 700;
    }
    .pill::before {
      content: "";
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: currentColor;
    }
    .pill-ok { background: var(--green-bg); color: var(--green-ink); }
    .pill-warn { background: var(--amber-bg); color: var(--amber); }
    .pill-bug { background: var(--red-bg); color: var(--red-ink); }
    .pill-neutral { background: var(--panel); color: var(--mute); }
    .split-diff {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      border: 0.8px solid var(--rule);
      border-radius: 10px;
      overflow: hidden;
      margin-top: 12px;
      background: var(--bg);
    }
    .diff-cell { padding: 12px 14px; }
    .diff-twin { background: var(--panel); border-left: 0.8px solid var(--rule); }
    .diff-val {
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 18px;
      font-weight: 700;
      margin-top: 4px;
    }
    .input-bar {
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 12px;
      color: var(--mute);
      margin-top: 8px;
    }
    .meta-label {
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 12px;
      color: var(--mute);
      margin-bottom: 4px;
    }
    pre {
      margin: 0;
      background: var(--panel);
      border: 0.8px solid var(--line-soft);
      color: var(--ink-2);
      padding: 12px 14px;
      border-radius: 10px;
      overflow-x: auto;
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 12px;
      line-height: 1.55;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .additive-block { margin-top: 12px; }
    ul { padding-left: 20px; color: var(--ink-2); font-size: 14px; }
    table {
      width: 100%;
      border-collapse: collapse;
      border: 0.8px solid var(--line);
      border-radius: 12px;
      overflow: hidden;
    }
    th, td {
      text-align: left;
      padding: 10px 12px;
      border-bottom: 0.8px solid var(--line-soft);
      font-size: 12.5px;
    }
    th {
      background: var(--panel);
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      color: var(--mute);
      font-weight: 600;
    }
    @media (max-width: 640px) {
      .score { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .score > div:nth-child(3) { border-left: 0; }
      .score > div:nth-child(n+3) { border-top: 0.8px solid var(--line); }
      .diff-twin { border-left: 0; border-top: 0.8px solid var(--rule); }
    }
  </style>
</head>
<body>
  <main class="container">
    ${sampleBanner}
    <section class="masthead">
      <div class="kicker">07:00 Morning intelligence report · zero production source files edited</div>
      <h1>Your tests passed. Here is what they missed.</h1>
      <p class="summary-line">${escapeHtml(summary.headlineText)}</p>
      <div class="meta-strip">
        <span>Run ${escapeHtml(checkpoint.runId)}</span>
        <span>Repo ${escapeHtml(checkpoint.repoName)} (${escapeHtml(checkpoint.baseCommit)}..${escapeHtml(checkpoint.headCommit)})</span>
        <span>Driver ${escapeHtml(checkpoint.driver.primary)} / ${escapeHtml(checkpoint.driver.secondary)}</span>
        <span>SonarQube ${escapeHtml(checkpoint.sonarSummary.gateStatus)}</span>
        <span>Crash recoveries ${checkpoint.crashRecoveryCount}</span>
        ${checkpoint.omegaProofReceipt ? `<span>Omega receipt ${escapeHtml(checkpoint.omegaProofReceipt.fingerprint.slice(0, 12))} (${escapeHtml(checkpoint.omegaProofReceipt.integrity)})</span>` : ""}
      </div>
    </section>

    <section class="score">
      <div><span>Existing tests passed</span><b>${summary.totalExistingTestsTotal > 0 ? `${summary.totalExistingTestsPassed}/${summary.totalExistingTestsTotal}` : summary.totalAudited}</b></div>
      <div><span>Suspected bugs</span><b style="color:var(--red-ink)">${summary.suspectedBugCount}</b></div>
      <div><span>Ambiguous / gaps</span><b style="color:var(--amber)">${summary.specGapCount}</b></div>
      <div><span>Discriminating tests</span><b style="color:var(--green-ink)">${summary.discriminatingTestsVerified}</b></div>
    </section>

    <h2>Case files & behavioural findings</h2>
    ${moduleRows}

    <h2>Pull-the-plug crash recovery ledger</h2>
    <ul>${crashHtml}</ul>

    <h2>Structured investigation log (tail ${Math.min(events.length, 40)})</h2>
    <table>
      <thead><tr><th>Seq</th><th>Timestamp</th><th>Agent</th><th>Module</th><th>Event</th></tr></thead>
      <tbody>${eventRows}</tbody>
    </table>
  </main>
</body>
</html>
`;
}
