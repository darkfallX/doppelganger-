export type AgentPhase =
  | "scout"
  | "sealer"
  | "twin-builder"
  | "fuzzer"
  | "adjudicator"
  | "scribe"
  | "gatekeeper";

export type ModuleOutcome =
  | "verified"
  | "spec-gap"
  | "suspected-bug"
  | "contaminated"
  | "brittle"
  | "error";

export type DiscrepancyVerdict =
  | "missing-test-protection"
  | "ambiguous-requirement"
  | "suspected-existing-bug";

export type DriverKind =
  | "tirion"
  | "gemini"
  | "groq"
  | "openrouter"
  | "local"
  | "deterministic-fallback";

export interface DivergingInputEvidence {
  functionName?: string;
  argsJson: string;
  originalResult: string;
  twin1Result: string;
  twin2Result?: string;
  twin2Model?: string;
  twin2AgreedWithOriginal?: boolean;
  twin2Independent?: boolean;
  isOfflineDeterministic?: boolean;
  flakyRetestPassed: boolean;
  tzUsed: string;
  localeUsed: string;
}

export interface EvidenceVerdictReport {
  category: DiscrepancyVerdict;
  confidence: number;
  headline: string;
  reasoning: string;
  specEvidence: string;
  recommendedAction: string;
}

export interface HumanDecisionRecord {
  choice: "original" | "twin" | "bug";
  rationale: string;
  decidedAt: string;
}

export interface DifferentialKillingProof {
  intendedTarget: "original" | "twin";
  rivalTarget: "original" | "twin";
  passesIntended: boolean;
  killsRival: boolean;
  verifiedAt: string;
  summary: string;
}

export interface AdvisorySonarDiff {
  originalIssues: number;
  twinIssues: number;
  complexityDelta: number;
  sonarBranch: string;
  notes: string;
}

export interface ModuleCheckpoint {
  moduleId: string;
  displayName: string;
  domainLabel?: string;
  testFilePath?: string;
  existingTestsPassed?: number;
  existingTestsTotal?: number;
  twinTestsPassed?: number;
  twinTestsTotal?: number;
  phase: AgentPhase | "done";
  status: "pending" | "running" | "completed";
  outcome?: ModuleOutcome;
  verdictCategory?: DiscrepancyVerdict;
  evidenceVerdict?: EvidenceVerdictReport;
  humanDecision?: HumanDecisionRecord;
  killingProof?: DifferentialKillingProof;
  fastCheckSeed: number;
  fastCheckPath: string;
  fuzzIterationsCompleted: number;
  fuzzIterationsTarget: number;
  fuzzOutcomeKind?: "verified" | "divergence" | "error";
  prNumber?: number;
  prUrl?: string;
  sonarScanTaskId?: string;
  contaminationScore?: number;
  retryCount: number;
  originalCodeSnippet?: string;
  twinCodeSnippet?: string;
  sealedStubSnippet?: string;
  divergingInput?: DivergingInputEvidence;
  generatedTestPath?: string;
  generatedTestCode?: string;
  scribeVerified?: boolean;
  driverUsed?: DriverKind;
  modelUsed?: string;
  tirionSessionId?: string;
  omegaReceiptId?: string;
  omegaReceiptFingerprint?: string;
  advisorySonarDiff?: AdvisorySonarDiff;
  notes?: string;
  startedAt?: string;
  completedAt?: string;
  durationMs?: number;
}

export interface CrashRecoveryEvent {
  id: string;
  detectedAt: string;
  interruptedModuleId: string | null;
  interruptedPhase: AgentPhase | null;
  fastCheckSeed: number | null;
  fastCheckPath: string;
  cleanedStagingDirs: string[];
  terminatedPids: number[];
  skippedCompletedModules: string[];
  resumedAtPhase: AgentPhase | null;
}

export interface SonarRunSummary {
  projectKey: string;
  gateStatus: "PASS" | "WARN" | "ADVISORY_LOCAL" | "UNCONFIGURED";
  branchCoverageBefore: number;
  branchCoverageAfter: number;
  qualityDiffSummary: string;
  scanTaskId?: string;
  sonarUrl?: string;
}

export interface ShiftCheckpoint {
  schemaVersion: 1;
  runId: string;
  mode: "full" | "nightly";
  repoPath: string;
  repoName: string;
  repoUrl?: string;
  baseCommit: string;
  headCommit: string;
  startedAt: string;
  updatedAt: string;
  finishedAt?: string;
  status: "running" | "completed" | "interrupted" | "failed";
  driver: {
    primary: DriverKind;
    secondary: DriverKind;
    tirionDetected: boolean;
    fallbackReason?: string;
  };
  crashRecoveryCount: number;
  crashHistory: CrashRecoveryEvent[];
  activeModuleId: string | null;
  activePhase: AgentPhase | null;
  activeStagingDir: string | null;
  childPids: number[];
  moduleQueue: string[];
  modules: Record<string, ModuleCheckpoint>;
  sonarSummary: SonarRunSummary;
  omegaProofReceipt?: {
    id: string;
    fingerprint: string;
    status: string;
    integrity: string;
    checksPassed: number;
    checksTotal: number;
  };
  shiftDurationTargetMs?: number;
  shiftCyclesCompleted?: number;
  totalFuzzCasesExecuted?: number;
  sourceManifestBefore?: {
    fileCount: number;
    manifestSha256: string;
  };
  sourceManifestAfter?: {
    fileCount: number;
    manifestSha256: string;
    modifiedFiles: string[];
  };
  isSampleFixture?: boolean;
}

export interface AuditEvent {
  seq: number;
  timestamp: string;
  runId: string;
  agent: AgentPhase | "system";
  level: "info" | "warn" | "error" | "recovery";
  moduleId?: string;
  phase?: AgentPhase;
  message: string;
  metadata?: Record<string, unknown>;
}

export interface HeadlineSummary {
  totalAudited: number;
  verifiedCount: number;
  specGapCount: number;
  suspectedBugCount: number;
  contaminatedCount: number;
  brittleCount: number;
  errorCount: number;
  missingProtectionCount: number;
  ambiguousCount: number;
  totalExistingTestsPassed: number;
  totalExistingTestsTotal: number;
  discriminatingTestsVerified: number;
  humanDecisionsPending: number;
  behaviouralTightnessPct: number;
  headlineText: string;
}

export function inferDomainLabel(moduleId: string): string {
  const lower = moduleId.toLowerCase();
  if (lower.includes("date") || lower.includes("cron") || lower.includes("duration") || lower.includes("time")) {
    return "Date handling";
  }
  if (lower.includes("guard") || lower.includes("email") || lower.includes("valid") || lower.includes("env")) {
    return "Input validation";
  }
  if (lower.includes("csv") || lower.includes("file") || lower.includes("codec") || lower.includes("parse")) {
    return "File processing";
  }
  if (lower.includes("sort") || lower.includes("order") || lower.includes("slug")) {
    return "Sorting & text";
  }
  if (lower.includes("page") || lower.includes("paginate") || lower.includes("slice")) {
    return "Pagination";
  }
  if (lower.includes("ledger") || lower.includes("calc") || lower.includes("byte") || lower.includes("clamp")) {
    return "Calculations";
  }
  return "Core logic";
}

export function computeHeadlineSummary(checkpoint: ShiftCheckpoint): HeadlineSummary {
  const mods = Object.values(checkpoint.modules).filter((m) => m.status === "completed");
  let verifiedCount = 0;
  let specGapCount = 0;
  let suspectedBugCount = 0;
  let contaminatedCount = 0;
  let brittleCount = 0;
  let errorCount = 0;
  let missingProtectionCount = 0;
  let ambiguousCount = 0;
  let totalExistingTestsPassed = 0;
  let totalExistingTestsTotal = 0;
  let discriminatingTestsVerified = 0;
  let humanDecisionsPending = 0;

  for (const mod of mods) {
    totalExistingTestsPassed += mod.existingTestsPassed ?? 0;
    totalExistingTestsTotal += mod.existingTestsTotal ?? 0;

    if (mod.killingProof?.passesIntended && mod.killingProof?.killsRival) {
      discriminatingTestsVerified++;
    }

    if (mod.verdictCategory === "missing-test-protection") missingProtectionCount++;
    if (mod.verdictCategory === "ambiguous-requirement") {
      ambiguousCount++;
      if (!mod.humanDecision) humanDecisionsPending++;
    } else if (
      (mod.verdictCategory === "suspected-existing-bug" || mod.outcome === "suspected-bug") &&
      !mod.humanDecision
    ) {
      humanDecisionsPending++;
    }

    switch (mod.outcome) {
      case "verified":
        verifiedCount++;
        break;
      case "spec-gap":
        specGapCount++;
        if (!mod.verdictCategory) {
          ambiguousCount++;
          if (!mod.humanDecision) humanDecisionsPending++;
        }
        break;
      case "suspected-bug":
        suspectedBugCount++;
        break;
      case "contaminated":
        contaminatedCount++;
        break;
      case "brittle":
        brittleCount++;
        break;
      default:
        errorCount++;
        break;
    }
  }

  const totalAudited = mods.length;
  const resolvedTightCount = mods.filter(
    (m) =>
      m.outcome === "verified" ||
      (Boolean(m.humanDecision) &&
        Boolean(m.killingProof?.passesIntended && m.killingProof?.killsRival))
  ).length;
  const behaviouralTightnessPct =
    totalAudited > 0
      ? Math.max(0, Math.min(100, Math.round((resolvedTightCount / totalAudited) * 100)))
      : 0;

  const scopeWord = checkpoint.mode === "nightly" ? "changed modules re-audited" : "modules baseline-audited";
  const headlineText = `Tonight: ${totalAudited} ${scopeWord} — ${verifiedCount} contracts verified, ${specGapCount} spec gaps pinned, ${suspectedBugCount} suspected bugs (2 Twins agreed!), ${contaminatedCount} contaminated (excluded), ${brittleCount} brittle/mock-coupled tests.`;

  return {
    totalAudited,
    verifiedCount,
    specGapCount,
    suspectedBugCount,
    contaminatedCount,
    brittleCount,
    errorCount,
    missingProtectionCount,
    ambiguousCount,
    totalExistingTestsPassed,
    totalExistingTestsTotal,
    discriminatingTestsVerified,
    humanDecisionsPending,
    behaviouralTightnessPct,
    headlineText,
  };
}
