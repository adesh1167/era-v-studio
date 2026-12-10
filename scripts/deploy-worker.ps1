[CmdletBinding()]
param(
  [string]$ProjectId = "retrogameselfie",
  [string]$Region = "us-central1",
  [string]$ServiceName = "retro-worker",
  [string]$RepoName = "retro-studio",
  [string]$EnvFile = "apps\worker\.env",
  [string]$ProdDashboardUrl = "https://era-v-web--retrogameselfie.us-central1.hosted.app/gallery",
  [switch]$LiveMode,
  [switch]$SkipBuild,
  [switch]$DeployOnly,
  [switch]$DryRun
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

if ($DeployOnly) {
  $SkipBuild = $true
}

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoRoot = (Resolve-Path (Join-Path $ScriptDir "..")).Path
$EnvPath = if ([System.IO.Path]::IsPathRooted($EnvFile)) {
  $EnvFile
} else {
  Join-Path $RepoRoot $EnvFile
}

if (-not (Test-Path -LiteralPath $EnvPath)) {
  throw "Env file not found: $EnvPath"
}

function Write-Utf8NoBom {
  param(
    [Parameter(Mandatory = $true)][string]$Path,
    [Parameter(Mandatory = $true)][string]$Content
  )
  $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText($Path, $Content, $utf8NoBom)
}

function Parse-DotEnv {
  param([Parameter(Mandatory = $true)][string]$Path)

  $map = [ordered]@{}
  $lines = [System.IO.File]::ReadAllLines($Path)
  foreach ($rawLine in $lines) {
    $line = $rawLine.Trim()
    if (-not $line -or $line.StartsWith("#")) {
      continue
    }

    $eqIndex = $line.IndexOf("=")
    if ($eqIndex -lt 1) {
      continue
    }

    $key = $line.Substring(0, $eqIndex).Trim()
    $val = $line.Substring($eqIndex + 1).Trim()

    if ($val.Length -ge 2) {
      $first = $val[0]
      $last = $val[$val.Length - 1]
      if (($first -eq '"' -and $last -eq '"') -or ($first -eq "'" -and $last -eq "'")) {
        $val = $val.Substring(1, $val.Length - 2)
      }
    }

    $map[$key] = $val
  }
  return $map
}

function Format-YamlSingleQuoted {
  param([string]$Value)
  if ($null -eq $Value) {
    return "''"
  }
  return "'" + $Value.Replace("'", "''") + "'"
}

function Is-PlaceholderOrBlank {
  param([string]$Value)
  if ([string]::IsNullOrWhiteSpace($Value)) {
    return $true
  }
  if ($Value.StartsWith("replace-with-", [System.StringComparison]::OrdinalIgnoreCase)) {
    return $true
  }
  return $false
}

function Invoke-Gcloud {
  param([Parameter(Mandatory = $true)][string[]]$Args)
  $prevEap = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  try {
    & gcloud @Args
    if ($LASTEXITCODE -ne 0) {
      throw "gcloud command failed (exit $LASTEXITCODE): gcloud $($Args -join ' ')"
    }
  } finally {
    $ErrorActionPreference = $prevEap
  }
}

function Test-GcloudSuccess {
  param([Parameter(Mandatory = $true)][string[]]$Args)
  $prevEap = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  try {
    & gcloud @Args 2>&1 | Out-Null
    return ($LASTEXITCODE -eq 0)
  } finally {
    $ErrorActionPreference = $prevEap
  }
}

function Invoke-GcloudCapture {
  param([Parameter(Mandatory = $true)][string[]]$Args)
  $prevEap = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  try {
    $output = & gcloud @Args 2>$null
    if ($LASTEXITCODE -ne 0) {
      throw "gcloud command failed (exit $LASTEXITCODE): gcloud $($Args -join ' ')"
    }
    return (($output | Out-String).Trim())
  } finally {
    $ErrorActionPreference = $prevEap
  }
}

$envMap = Parse-DotEnv -Path $EnvPath

# Enforce production/Cloud Run overrides
$envMap["NODE_ENV"] = "production"
$null = $envMap.Remove("PORT") # Cloud Run reserves PORT

if ($LiveMode) {
  $envMap["AI_MOCK_MODE"] = "false"
} elseif (-not $envMap.Contains("AI_MOCK_MODE") -or [string]::IsNullOrWhiteSpace($envMap["AI_MOCK_MODE"])) {
  $envMap["AI_MOCK_MODE"] = "true"
}

$isMock = $envMap["AI_MOCK_MODE"].Trim().ToLowerInvariant() -eq "true"
if (-not $isMock) {
  foreach ($reqKey in @("GEMINI_API_KEY", "FAL_KEY")) {
    $val = if ($envMap.Contains($reqKey)) { $envMap[$reqKey] } else { "" }
    if (Is-PlaceholderOrBlank $val) {
      throw "$reqKey is required in $EnvPath when AI_MOCK_MODE is false (live mode)."
    }
  }
}

if (
  -not $envMap.Contains("APP_DASHBOARD_URL") -or
  [string]::IsNullOrWhiteSpace($envMap["APP_DASHBOARD_URL"]) -or
  $envMap["APP_DASHBOARD_URL"].StartsWith("http://localhost", [System.StringComparison]::OrdinalIgnoreCase) -or
  $envMap["APP_DASHBOARD_URL"].StartsWith("http://127.0.0.1", [System.StringComparison]::OrdinalIgnoreCase)
) {
  $envMap["APP_DASHBOARD_URL"] = $ProdDashboardUrl
}

$secretKeys = @(
  "WORKER_SHARED_SECRET",
  "FIREBASE_PRIVATE_KEY",
  "R2_ACCOUNT_ID",
  "R2_ACCESS_KEY_ID",
  "R2_SECRET_ACCESS_KEY",
  "GEMINI_API_KEY",
  "FAL_KEY",
  "SMTP_PASS",
  "HOSTINGER_MAILER_SECRET"
)

$nonSecretAllowList = @(
  "NODE_ENV",
  "AI_MOCK_MODE",
  "GEMINI_ANNOTATOR_MODEL",
  "GEMINI_DIRECTOR_MODEL",
  "FAL_IMAGE_MODEL",
  "FAL_VIDEO_MODEL",
  "FAL_VIDEO_RESOLUTION",
  "FIREBASE_PROJECT_ID",
  "FIREBASE_CLIENT_EMAIL",
  "R2_BUCKET_NAME",
  "R2_PUBLIC_URL",
  "EMAIL_TRANSPORT",
  "EMAIL_FROM_NAME",
  "EMAIL_FROM_ADDRESS",
  "APP_DASHBOARD_URL",
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_USER",
  "RETRO_AUDIO_URL",
  "ENABLE_PREVIEW_WATERMARK",
  "STALE_JOB_TIMEOUT_MS",
  "WORKER_ASYNC_RESPONSE",
  "COUPLES_MODE_EXTRA_CREDITS"
)

$secretsToSync = [ordered]@{}
$skippedSecrets = New-Object System.Collections.Generic.List[string]
foreach ($sKey in $secretKeys) {
  $sVal = if ($envMap.Contains($sKey)) { $envMap[$sKey] } else { "" }
  if (Is-PlaceholderOrBlank $sVal) {
    $skippedSecrets.Add($sKey)
    continue
  }
  $secretsToSync[$sKey] = $sVal
}

foreach ($requiredSecret in @("WORKER_SHARED_SECRET", "FIREBASE_PRIVATE_KEY", "R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY")) {
  if (-not $secretsToSync.Contains($requiredSecret)) {
    throw "Required secret $requiredSecret is missing or empty in $EnvPath."
  }
}

$plainEnv = [ordered]@{}
foreach ($eKey in $nonSecretAllowList) {
  if (-not $envMap.Contains($eKey)) {
    continue
  }
  $eVal = $envMap[$eKey]
  if ([string]::IsNullOrWhiteSpace($eVal)) {
    continue
  }
  $plainEnv[$eKey] = $eVal
}

$imageUri = "$Region-docker.pkg.dev/$ProjectId/$RepoName/worker:latest"
$secretBindings = @($secretsToSync.Keys | ForEach-Object { "$_=${_}:latest" })
$secretsArg = $secretBindings -join ","

Write-Host ""
Write-Host "=== Era V Studio Worker Deploy Bundle ===" -ForegroundColor Cyan
Write-Host "Project       : $ProjectId"
Write-Host "Region        : $Region"
Write-Host "Service       : $ServiceName"
Write-Host "Image         : $imageUri"
Write-Host "Env Source    : $EnvPath"
Write-Host "AI_MOCK_MODE  : $($plainEnv['AI_MOCK_MODE'])"
Write-Host "Build Step    : $(if ($DeployOnly) { 'Skipped (-DeployOnly)' } elseif ($SkipBuild) { 'Skipped (-SkipBuild)' } else { 'Cloud Build (scripts/cloudbuild.worker.yaml)' })"
Write-Host ""
Write-Host "Non-Secret Env Vars ($($plainEnv.Count)):" -ForegroundColor Yellow
foreach ($k in $plainEnv.Keys) {
  Write-Host "  - $k = $($plainEnv[$k])"
}
Write-Host ""
Write-Host "Secrets -> Secret Manager ($($secretsToSync.Count)):" -ForegroundColor Yellow
foreach ($k in $secretsToSync.Keys) {
  Write-Host "  - $k (value redacted)"
}
if ($skippedSecrets.Count -gt 0) {
  Write-Host "Skipped Optional/Blank Secrets: $($skippedSecrets -join ', ')" -ForegroundColor DarkGray
}
Write-Host ""

if ($DryRun) {
  Write-Host "[DryRun] No GCP resources were modified." -ForegroundColor Green
  exit 0
}

if (-not (Get-Command gcloud -ErrorAction SilentlyContinue)) {
  throw "Google Cloud CLI (gcloud) was not found in PATH. Install it from https://cloud.google.com/sdk/docs/install and run 'gcloud auth login'."
}

$tempYamlPath = Join-Path $env:TEMP ("retro-worker-env-" + [System.Guid]::NewGuid().ToString("N") + ".yaml")
$tempSecretFiles = New-Object System.Collections.Generic.List[string]

try {
  if (-not $DeployOnly) {
    Write-Host "[1/6] Setting active GCP project to $ProjectId..." -ForegroundColor Cyan
    Invoke-Gcloud -Args @("config", "set", "project", $ProjectId, "--quiet")

    Write-Host "[2/6] Enabling required Google Cloud APIs..." -ForegroundColor Cyan
    Invoke-Gcloud -Args @(
      "services", "enable",
      "run.googleapis.com",
      "cloudbuild.googleapis.com",
      "artifactregistry.googleapis.com",
      "secretmanager.googleapis.com",
      "--project", $ProjectId,
      "--quiet"
    )

    Write-Host "[3/6] Ensuring Artifact Registry repo '$RepoName' exists in $Region..." -ForegroundColor Cyan
    if (-not (Test-GcloudSuccess -Args @("artifacts", "repositories", "describe", $RepoName, "--location", $Region, "--project", $ProjectId))) {
      Invoke-Gcloud -Args @(
        "artifacts", "repositories", "create", $RepoName,
        "--repository-format=docker",
        "--location=$Region",
        "--description=Era V Studio Worker",
        "--project=$ProjectId",
        "--quiet"
      )
    }

    Write-Host "[4/6] Syncing $($secretsToSync.Count) secrets to Secret Manager..." -ForegroundColor Cyan
    $projectNumber = Invoke-GcloudCapture -Args @("projects", "describe", $ProjectId, "--format=value(projectNumber)")
    $computeSa = "$projectNumber-compute@developer.gserviceaccount.com"

    foreach ($sKey in $secretsToSync.Keys) {
      if (-not (Test-GcloudSuccess -Args @("secrets", "describe", $sKey, "--project", $ProjectId))) {
        Invoke-Gcloud -Args @(
          "secrets", "create", $sKey,
          "--replication-policy=automatic",
          "--project=$ProjectId",
          "--quiet"
        )
      }

      $secretFile = Join-Path $env:TEMP ("retro-sec-" + [System.Guid]::NewGuid().ToString("N") + ".txt")
      $tempSecretFiles.Add($secretFile)
      Write-Utf8NoBom -Path $secretFile -Content $secretsToSync[$sKey]

      Invoke-Gcloud -Args @(
        "secrets", "versions", "add", $sKey,
        "--data-file=$secretFile",
        "--project=$ProjectId",
        "--quiet"
      )

      if (-not [string]::IsNullOrWhiteSpace($projectNumber)) {
        $null = Test-GcloudSuccess -Args @(
          "secrets", "add-iam-policy-binding", $sKey,
          "--member=serviceAccount:$computeSa",
          "--role=roles/secretmanager.secretAccessor",
          "--project=$ProjectId",
          "--quiet"
        )
      }
    }
  } else {
    Write-Host "[1-4/6] Skipping API/Registry/Secret sync (-DeployOnly)..." -ForegroundColor DarkGray
  }

  $yamlLines = New-Object System.Collections.Generic.List[string]
  foreach ($k in $plainEnv.Keys) {
    $yamlLines.Add("${k}: $(Format-YamlSingleQuoted $plainEnv[$k])")
  }
  Write-Utf8NoBom -Path $tempYamlPath -Content ($yamlLines -join "`n")

  if (-not $SkipBuild) {
    Write-Host "[5/6] Building container via Cloud Build..." -ForegroundColor Cyan
    Push-Location $RepoRoot
    try {
      Invoke-Gcloud -Args @(
        "builds", "submit",
        "--config", "scripts/cloudbuild.worker.yaml",
        "--substitutions=_IMAGE=$imageUri",
        "--project", $ProjectId,
        "--quiet",
        "."
      )
    } finally {
      Pop-Location
    }
  } else {
    Write-Host "[5/6] Skipping Cloud Build (-SkipBuild)..." -ForegroundColor DarkGray
  }

  Write-Host "[6/6] Deploying '$imageUri' to Cloud Run service '$ServiceName'..." -ForegroundColor Cyan
  Invoke-Gcloud -Args @(
    "run", "deploy", $ServiceName,
    "--image", $imageUri,
    "--region", $Region,
    "--platform", "managed",
    "--allow-unauthenticated",
    "--port", "8080",
    "--memory", "2Gi",
    "--cpu", "2",
    "--min-instances", "0",
    "--max-instances", "3",
    "--timeout", "600",
    "--no-cpu-throttling",
    "--env-vars-file", $tempYamlPath,
    "--set-secrets", $secretsArg,
    "--project", $ProjectId,
    "--quiet"
  )

  $serviceUrl = Invoke-GcloudCapture -Args @("run", "services", "describe", $ServiceName, "--region", $Region, "--project", $ProjectId, "--format=value(status.url)")
  Write-Host ""
  Write-Host "Worker deployed successfully: $serviceUrl" -ForegroundColor Green

  try {
    $health = Invoke-RestMethod -Uri "$serviceUrl/health" -TimeoutSec 15
    Write-Host "Health Check ($serviceUrl/health): $($health | ConvertTo-Json -Compress)" -ForegroundColor Green
  } catch {
    Write-Warning "Deployed, but /health check did not respond immediately: $($_.Exception.Message)"
  }

  Write-Host ""
  Write-Host "Next: Ensure apphosting.yaml sets WORKER_URL: `"$serviceUrl`"" -ForegroundColor Cyan
} finally {
  if (Test-Path -LiteralPath $tempYamlPath) {
    Remove-Item -LiteralPath $tempYamlPath -Force -ErrorAction SilentlyContinue
  }
  foreach ($f in $tempSecretFiles) {
    if (Test-Path -LiteralPath $f) {
      Remove-Item -LiteralPath $f -Force -ErrorAction SilentlyContinue
    }
  }
}
