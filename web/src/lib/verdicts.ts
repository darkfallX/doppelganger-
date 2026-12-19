import type { ModuleCheckpoint } from "../types.js";

export type CaseFilterGroup = "all" | "bug" | "ambiguous" | "missing" | "verified";

export interface VerdictMeta {
  label: string;
  shortLabel: string;
  pillClass: string;
  dotColor: string;
  inkColor: string;
  bgTint: string;
  filterGroup: Exclude<CaseFilterGroup, "all">;
}

export function getModuleVerdictMeta(mod?: ModuleCheckpoint): VerdictMeta {
  if (!mod) {
    return {
      label: "Pending",
      shortLabel: "Pending",
      pillClass: "dg-pill dg-pill-neutral",
      dotColor: "var(--mute)",
      inkColor: "var(--mute)",
      bgTint: "var(--panel)",
      filterGroup: "verified",
    };
  }

  if (mod.humanDecision?.choice === "original" || mod.humanDecision?.choice === "twin") {
    return {
      label: "Decision locked",
      shortLabel: "Locked",
      pillClass: "dg-pill dg-pill-verified",
      dotColor: "var(--green)",
      inkColor: "var(--green-ink)",
      bgTint: "var(--green-bg)",
      filterGroup: "verified",
    };
  }

  if (mod.humanDecision?.choice === "bug") {
    return {
      label: "Confirmed bug",
      shortLabel: "Bug",
      pillClass: "dg-pill dg-pill-bug",
      dotColor: "var(--red)",
      inkColor: "var(--red-ink)",
      bgTint: "var(--red-bg)",
      filterGroup: "bug",
    };
  }

  if (mod.verdictCategory === "suspected-existing-bug" || mod.outcome === "suspected-bug") {
    return {
      label: "Suspected bug",
      shortLabel: "Bug",
      pillClass: "dg-pill dg-pill-bug",
      dotColor: "var(--red)",
      inkColor: "var(--red-ink)",
      bgTint: "var(--red-bg)",
      filterGroup: "bug",
    };
  }

  if (mod.verdictCategory === "ambiguous-requirement") {
    return {
      label: "Ambiguous requirement",
      shortLabel: "Ambiguous",
      pillClass: "dg-pill dg-pill-gap",
      dotColor: "var(--amber)",
      inkColor: "var(--amber)",
      bgTint: "var(--amber-bg)",
      filterGroup: "ambiguous",
    };
  }

  if (mod.verdictCategory === "missing-test-protection" || mod.outcome === "spec-gap") {
    return {
      label: "Missing protection",
      shortLabel: "Gap",
      pillClass: "dg-pill dg-pill-gap",
      dotColor: "var(--amber)",
      inkColor: "var(--amber)",
      bgTint: "var(--amber-bg)",
      filterGroup: "missing",
    };
  }

  if (mod.outcome === "verified") {
    return {
      label: "Verified tight",
      shortLabel: "Verified",
      pillClass: "dg-pill dg-pill-verified",
      dotColor: "var(--green)",
      inkColor: "var(--green-ink)",
      bgTint: "var(--green-bg)",
      filterGroup: "verified",
    };
  }

  if (mod.outcome === "contaminated") {
    return {
      label: "Canary excluded",
      shortLabel: "Canary",
      pillClass: "dg-pill dg-pill-neutral",
      dotColor: "var(--mute)",
      inkColor: "var(--mute)",
      bgTint: "var(--panel)",
      filterGroup: "verified",
    };
  }

  if (mod.outcome === "brittle") {
    return {
      label: "Brittle test",
      shortLabel: "Brittle",
      pillClass: "dg-pill dg-pill-neutral",
      dotColor: "var(--mute)",
      inkColor: "var(--mute)",
      bgTint: "var(--panel)",
      filterGroup: "missing",
    };
  }

  return {
    label: "Running",
    shortLabel: "Active",
    pillClass: "dg-pill dg-pill-neutral",
    dotColor: "var(--mute)",
    inkColor: "var(--mute)",
    bgTint: "var(--panel)",
    filterGroup: "verified",
  };
}

export function shortFileName(moduleId: string): string {
  const parts = moduleId.split("/");
  return parts[parts.length - 1] || moduleId;
}

export function sanitizeUiCopy(input: string): string {
  return input
    .replace(/\s*->\s*/g, ": ")
    .replace(/\s*—\s*/g, ": ")
    .replace(/[→↔⇒]/g, ":");
}
