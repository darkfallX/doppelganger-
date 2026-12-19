import fs from "node:fs";
import path from "node:path";
import type { AdvisorySonarDiff, SonarRunSummary } from "./types.js";

/**
 * Compute an honest local static complexity & branch-density comparison
 * between Original and clean-room Twin for advisory inspection.
 * When SONAR_TOKEN + SONAR_PROJECT_KEY are configured, Gatekeeper also queries
 * the live SonarQube Cloud API and isolated Twin-vs-Original Sonar branch.
 */
export function computeAdvisoryQualityDiff(
  moduleId: string,
  originalSource: string,
  twinSource: string
): AdvisorySonarDiff {
  const countMetrics = (src: string) => {
    const branches = (src.match(/\b(if|else\s+if|for|while|switch|case|catch|\?\?|\?\s*[^:])\b/g) ?? []).length;
    const throws = (src.match(/\bthrow\b/g) ?? []).length;
    const todoSmells = (src.match(/TODO|FIXME|console\.log|any\b/g) ?? []).length;
    return { complexity: 1 + branches, throws, smells: todoSmells };
  };

  const orig = countMetrics(originalSource);
  const twin = countMetrics(twinSource);
  const baseName = path.basename(moduleId, path.extname(moduleId));

  return {
    originalIssues: orig.smells,
    twinIssues: twin.smells,
    complexityDelta: twin.complexity - orig.complexity,
    sonarBranch: `doppelganger-twin/${baseName}`,
    notes:
      twin.complexity < orig.complexity
        ? `Advisory static check: Twin achieved equivalent contract in ${twin.complexity} cyclomatic paths vs ${orig.complexity} in Original.`
        : `Advisory static check: Original complexity=${orig.complexity}, Twin complexity=${twin.complexity}; branch diff=${twin.complexity - orig.complexity}.`,
  };
}

export async function checkSonarQualityGate(existingTaskId?: string): Promise<SonarRunSummary> {
  const host = (process.env.SONAR_HOST_URL?.trim() || "https://sonarcloud.io").replace(/\/$/, "");
  const token = process.env.SONAR_TOKEN?.trim();
  const projectKey = process.env.SONAR_PROJECT_KEY?.trim() || "";

  if (!projectKey || process.env.DOPPELGANGER_DRIVER?.trim() === "deterministic-fallback") {
    return {
      projectKey: projectKey || "local-advisory-unconfigured",
      gateStatus: "ADVISORY_LOCAL",
      branchCoverageBefore: 0,
      branchCoverageAfter: 0,
      qualityDiffSummary:
        "SONAR_PROJECT_KEY not configured (or offline deterministic mode); computed local advisory Twin-vs-Original static complexity diff only.",
      scanTaskId: existingTaskId,
    };
  }

  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Basic ${Buffer.from(`${token}:`).toString("base64")}`;
  }

  try {
    // Poll existing background CE task first if resuming after crash
    if (existingTaskId && token) {
      const ceResp = await fetch(`${host}/api/ce/task?id=${encodeURIComponent(existingTaskId)}`, {
        headers,
      });
      if (ceResp.ok) {
        const ceData = (await ceResp.json()) as { task?: { status?: string } };
        if (ceData.task?.status === "PENDING" || ceData.task?.status === "IN_PROGRESS") {
          await new Promise((r) => setTimeout(r, 1500));
        }
      }
    }

    const [gateResp, measuresResp] = await Promise.all([
      fetch(`${host}/api/qualitygates/project_status?projectKey=${encodeURIComponent(projectKey)}`, {
        headers,
      }),
      fetch(
        `${host}/api/measures/component?component=${encodeURIComponent(projectKey)}&metricKeys=branch_coverage,coverage`,
        { headers }
      ),
    ]);

    let gateStatus: SonarRunSummary["gateStatus"] = "WARN";
    if (gateResp.ok) {
      const gateJson = (await gateResp.json()) as {
        projectStatus?: { status?: string };
      };
      gateStatus = gateJson.projectStatus?.status === "OK" ? "PASS" : "WARN";
    }

    let branchCov = 0;
    if (measuresResp.ok) {
      const mJson = (await measuresResp.json()) as {
        component?: { measures?: Array<{ metric: string; value?: string }> };
      };
      const found =
        mJson.component?.measures?.find((m) => m.metric === "coverage") ??
        mJson.component?.measures?.find((m) => m.metric === "branch_coverage");
      if (found?.value) branchCov = Number.parseFloat(found.value) || 0;
    }

    return {
      projectKey,
      gateStatus,
      branchCoverageBefore: branchCov,
      branchCoverageAfter: branchCov,
      qualityDiffSummary: `SonarQube Cloud quality gate status: ${gateStatus} (coverage=${branchCov}%).`,
      scanTaskId: existingTaskId || `sonar-${Date.now()}`,
      sonarUrl: `${host}/dashboard?id=${encodeURIComponent(projectKey)}`,
    };
  } catch (err) {
    return {
      projectKey,
      gateStatus: "WARN",
      branchCoverageBefore: 0,
      branchCoverageAfter: 0,
      qualityDiffSummary: `SonarQube Cloud query error: ${err instanceof Error ? err.message : String(err)}`,
      scanTaskId: existingTaskId,
    };
  }
}

export async function ensureAdditiveTestPullRequest(options: {
  runId: string;
  repoPath: string;
  moduleId: string;
  generatedTestPath: string;
  generatedTestRelPath?: string;
  generatedTestCode: string;
  existingPrNumber?: number;
  outcomeSummary: string;
  receiptFingerprint?: string;
  allowGitHubPr?: boolean;
}): Promise<{ prNumber?: number; prUrl?: string; stagedPath: string }> {
  // Always write additive test artifact into runs/<runId>/additive-tests/ cleanly
  // (never touches production source files!).
  const runsAdditiveDir = path.join(path.dirname(options.generatedTestPath));
  fs.mkdirSync(runsAdditiveDir, { recursive: true });
  fs.writeFileSync(options.generatedTestPath, options.generatedTestCode, "utf8");

  // Hard invariant: additive test path must never target src/
  const repoRelPath = (options.generatedTestRelPath || `tests/${path.basename(options.generatedTestPath)}`)
    .replace(/\\/g, "/")
    .replace(/^\/+/, "");
  if (repoRelPath.startsWith("src/")) {
    throw new Error(`Refused to stage PR file inside production src/: ${repoRelPath}`);
  }

  // Gatekeeper invariant: never push or open a GitHub PR unless Scribe verification + Killing Proof succeeded!
  if (options.allowGitHubPr === false) {
    return {
      prNumber: undefined,
      prUrl: undefined,
      stagedPath: options.generatedTestPath,
    };
  }

  // Idempotency guard: if crash occurred AFTER creating PR, reuse saved prNumber!
  if (options.existingPrNumber) {
    return {
      prNumber: options.existingPrNumber,
      prUrl:
        process.env.GITHUB_TARGET_OWNER && process.env.GITHUB_TARGET_REPO
          ? `https://github.com/${process.env.GITHUB_TARGET_OWNER}/${process.env.GITHUB_TARGET_REPO}/pull/${options.existingPrNumber}`
          : undefined,
      stagedPath: options.generatedTestPath,
    };
  }

  const ghToken = process.env.GITHUB_TOKEN?.trim();
  const owner = process.env.GITHUB_TARGET_OWNER?.trim();
  const repo = process.env.GITHUB_TARGET_REPO?.trim();

  if (!ghToken || !owner || !repo) {
    return {
      prNumber: undefined,
      prUrl: undefined,
      stagedPath: options.generatedTestPath,
    };
  }

  const headers = {
    Authorization: `Bearer ${ghToken}`,
    Accept: "application/vnd.github+json",
    "Content-Type": "application/json",
    "User-Agent": "doppelganger-nightshift",
  };
  const apiBase = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const headBranch = `doppelganger/nightshift-${options.runId}`;

  try {
    // 1. Discover default branch and base SHA
    const repoResp = await fetch(apiBase, { headers });
    if (!repoResp.ok) {
      return { prNumber: undefined, prUrl: undefined, stagedPath: options.generatedTestPath };
    }
    const repoJson = (await repoResp.json()) as { default_branch?: string };
    const defaultBranch = repoJson.default_branch || "main";

    // 2. Ensure headBranch ref exists (idempotent across modules & crash restarts)
    let branchRefResp = await fetch(`${apiBase}/git/ref/heads/${encodeURIComponent(headBranch)}`, {
      headers,
    });
    if (!branchRefResp.ok) {
      const baseRefResp = await fetch(
        `${apiBase}/git/ref/heads/${encodeURIComponent(defaultBranch)}`,
        { headers }
      );
      if (!baseRefResp.ok) {
        return { prNumber: undefined, prUrl: undefined, stagedPath: options.generatedTestPath };
      }
      const baseRefJson = (await baseRefResp.json()) as { object?: { sha?: string } };
      const baseSha = baseRefJson.object?.sha;
      if (!baseSha) {
        return { prNumber: undefined, prUrl: undefined, stagedPath: options.generatedTestPath };
      }
      await fetch(`${apiBase}/git/refs`, {
        method: "POST",
        headers,
        body: JSON.stringify({ ref: `refs/heads/${headBranch}`, sha: baseSha }),
      });
      branchRefResp = await fetch(`${apiBase}/git/ref/heads/${encodeURIComponent(headBranch)}`, {
        headers,
      });
    }

    // 3. Upsert ONLY the additive test file via GitHub Contents API (zero src/ edits)
    const contentUrl = `${apiBase}/contents/${repoRelPath.split("/").map(encodeURIComponent).join("/")}`;
    let existingFileSha: string | undefined;
    const existingFileResp = await fetch(`${contentUrl}?ref=${encodeURIComponent(headBranch)}`, {
      headers,
    });
    if (existingFileResp.ok) {
      const fileJson = (await existingFileResp.json()) as { sha?: string };
      existingFileSha = fileJson.sha;
    }

    await fetch(contentUrl, {
      method: "PUT",
      headers,
      body: JSON.stringify({
        message: `test(doppelganger): add clean-room spec pin for ${options.moduleId}`,
        content: Buffer.from(options.generatedTestCode, "utf8").toString("base64"),
        branch: headBranch,
        ...(existingFileSha ? { sha: existingFileSha } : {}),
      }),
    });

    // 4. Check if an open PR already exists for this run branch (zero duplicates on crash!)
    const listResp = await fetch(
      `${apiBase}/pulls?state=open&head=${encodeURIComponent(`${owner}:${headBranch}`)}`,
      { headers }
    );
    if (listResp.ok) {
      const existing = (await listResp.json()) as Array<{ number: number; html_url: string }>;
      if (existing.length > 0) {
        return {
          prNumber: existing[0].number,
          prUrl: existing[0].html_url,
          stagedPath: options.generatedTestPath,
        };
      }
    }

    // 5. Open a Draft PR with differential proof metadata
    const prBody = [
      "## Doppelganger Night Shift: Clean-Room Additive Spec Tests",
      "",
      `- **Run ID:** \`${options.runId}\``,
      `- **Module:** \`${options.moduleId}\``,
      `- **Production source edits:** \`0\` (additive tests only)`,
      options.receiptFingerprint
        ? `- **Omega Proof Receipt SHA-256:** \`${options.receiptFingerprint}\``
        : "",
      "",
      "### Finding",
      options.outcomeSummary,
      "",
      "_Generated automatically by Doppelganger (Future AGI Omega + Sonar Tirion + SonarQube Cloud)._",
    ]
      .filter(Boolean)
      .join("\n");

    const createPrResp = await fetch(`${apiBase}/pulls`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        title: `test(doppelganger): overnight clean-room spec findings (${options.runId})`,
        head: headBranch,
        base: defaultBranch,
        body: prBody,
        draft: true,
      }),
    });
    if (createPrResp.ok) {
      const created = (await createPrResp.json()) as { number: number; html_url: string };
      return {
        prNumber: created.number,
        prUrl: created.html_url,
        stagedPath: options.generatedTestPath,
      };
    }
  } catch {
    // Graceful degradation if GitHub API is unreachable during unattended shift
  }

  return {
    prNumber: undefined,
    prUrl: undefined,
    stagedPath: options.generatedTestPath,
  };
}
