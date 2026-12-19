param(
  [string]$RunId = "verified-nightshift-6h",
  [string]$Repo = "fixtures/corekit-ts",
  [double]$DurationHours = 6,
  [double]$PollMinutes = 5,
  [int]$MaxAutoRestarts = 12
)

$ErrorActionPreference = "Continue"
$ProjectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $ProjectRoot

$RunDir = Join-Path $ProjectRoot (Join-Path "runs" $RunId)
New-Item -ItemType Directory -Force -Path $RunDir | Out-Null
$TranscriptPath = Join-Path $RunDir "nightshift-transcript.log"
$CheckpointPath = Join-Path $RunDir "checkpoint.json"

if (-not $env:SONAR_PROJECT_KEY) {
  $env:SONAR_PROJECT_KEY = "darkfallX_doppelganger"
}

function Sanitize-LogLine([string]$Text) {
  if ([string]::IsNullOrEmpty($Text)) { return "" }
  return $Text.Replace($ProjectRoot, "<workspace>")
}

# 1. Hold Win32 ES_CONTINUOUS | ES_SYSTEM_REQUIRED wake lock while allowing the screen to turn off.
#    Released automatically in the finally block when the 6-hour shift finishes.
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class NightShiftPowerGuard {
  [DllImport("kernel32.dll", SetLastError = true)]
  public static extern uint SetThreadExecutionState(uint esFlags);
  public const uint ES_CONTINUOUS = 0x80000000;
  public const uint ES_SYSTEM_REQUIRED = 0x00000001;
}
"@ -ErrorAction SilentlyContinue

function Write-GuardLog([string]$Message) {
  $ts = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
  $line = "[$ts] [nightshift-guard] $Message"
  Write-Output $line
  Add-Content -Path $TranscriptPath -Value $line -Encoding UTF8
}

function Is-ShiftCompleted {
  if (-not (Test-Path $CheckpointPath)) { return $false }
  try {
    $cp = Get-Content $CheckpointPath -Raw | ConvertFrom-Json
    return ($cp.status -eq "completed")
  } catch {
    return $false
  }
}

try {
  $null = [NightShiftPowerGuard]::SetThreadExecutionState(
    [NightShiftPowerGuard]::ES_CONTINUOUS -bor [NightShiftPowerGuard]::ES_SYSTEM_REQUIRED
  )
  Write-GuardLog "Windows keep-awake guard active (ES_SYSTEM_REQUIRED; display may sleep safely)."
  Write-GuardLog "Starting unattended ${DurationHours}h Night Shift: runId=$RunId repo=$Repo poll=${PollMinutes}m (zero interactive prompts)."

  $attempt = 0
  while ($attempt -le $MaxAutoRestarts) {
    $attempt++
    $isResume = Test-Path $CheckpointPath
    $cliArgs = @(
      "node_modules\tsx\dist\cli.mjs",
      "engine/src/cli.ts",
      "--mode=full",
      "--repo=$Repo",
      "--run-id=$RunId",
      "--duration-hours=$DurationHours",
      "--poll-minutes=$PollMinutes"
    )
    if ($isResume) {
      $cliArgs += "--resume"
      Write-GuardLog "Launch #$attempt (auto-resume from atomic checkpoint.json)..."
    } else {
      Write-GuardLog "Launch #$attempt (fresh baseline + ${DurationHours}h continuous shift)..."
    }

    # Pipe empty stdin so no child process can ever hang waiting for human input
    @() | & node @cliArgs 2>&1 | ForEach-Object {
      $ts = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
      $outLine = "[$ts] $(Sanitize-LogLine ([string]$_))"
      Write-Output $outLine
      Add-Content -Path $TranscriptPath -Value $outLine -Encoding UTF8
    }
    $exitCode = $LASTEXITCODE

    if (Is-ShiftCompleted) {
      Write-GuardLog "Shift completed cleanly (exit=$exitCode, checkpoint.status=completed)."
      break
    }

    if ($attempt -gt $MaxAutoRestarts) {
      Write-GuardLog "Reached max auto-restarts ($MaxAutoRestarts); exiting with code $exitCode."
      exit $exitCode
    }

    Write-GuardLog "Process exited early (code=$exitCode) before ${DurationHours}h completion; waiting 15s and auto-resuming cleanly..."
    Start-Sleep -Seconds 15
  }

  # Refresh static judge snapshot automatically once the 6-hour run completes
  Write-GuardLog "Refreshing static judge bundle (npm run build:static)..."
  @() | & npm run build:static 2>&1 | ForEach-Object {
    $ts = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
    $outLine = "[$ts] $(Sanitize-LogLine ([string]$_))"
    Write-Output $outLine
    Add-Content -Path $TranscriptPath -Value $outLine -Encoding UTF8
  }
  Write-GuardLog "All 6-hour artifacts ready under runs\$RunId (checkpoint.json, events.jsonl, omega-proof-receipts.json, morning-report.html, nightshift-transcript.log)."
} finally {
  $null = [NightShiftPowerGuard]::SetThreadExecutionState([NightShiftPowerGuard]::ES_CONTINUOUS)
  Write-GuardLog "Released Windows keep-awake guard."
}
