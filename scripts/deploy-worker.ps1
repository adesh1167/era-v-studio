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

if ($DeployOnly) { $SkipBuild = $true }

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoRoot = (Resolve-Path (Join-Path $ScriptDir "..")).Path
$EnvPath = if ([System.IO.Path]::IsPathRooted($EnvFile)) { $EnvFile } else { Join-Path $RepoRoot $EnvFile }

if (-not (Test-Path -LiteralPath $EnvPath)) { throw "Env file not found: $EnvPath" }

function Write-Utf8NoBom {
  param([string]$Path, [string]$Content)
  $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText($Path, $Content, $utf8NoBom)
}

function Parse-DotEnv {
  param([string]$Path)
  $map = [ordered]@{}
  foreach ($rawLine in [System.IO.File]::ReadAllLines($Path)) {
    $line = $rawLine.Trim()
    if (-not $line -or $line.StartsWith("#")) { continue }
    $eqIndex = $line.IndexOf("=")
    if ($eqIndex -lt 1) { continue }
    $key = $line.Substring(0, $eqIndex).Trim()
    $val = $line.Substring($eqIndex + 1).Trim()
    if ($val.Length -ge 2) {
      $first = $val[0]
      $last = $val[$val.Length - 1]
      if ($first -eq '"' -and $last -eq '"') {
        $val = $val.Substring(1, $val.Length - 2)
        # Expand escaped newlines/returns in double-quoted values (e.g. FIREBASE_PRIVATE_KEY)
        $val = $val.Replace('\r\n', "`n").Replace('\n', "`n")
      } elseif ($first -eq "'" -and $last -eq "'") {
        $val = $val.Substring(1, $val.Length - 2)
      }
    }
    $map[$key] = $val
  }
  return $map
}

function Format-YamlSingleQuoted {
  param([string]$Value)
  return "'" + ($Value -replace "'", "''") + "'"
}

function Is-PlaceholderOrBlank {
  param([string]$Value)
  return [string]::IsNullOrWhiteSpace($Value) -or
         $Value.StartsWith("replace-with-", [System.StringComparison]::OrdinalIgnoreCase)
}

# Compatible with both Windows PowerShell 5.1 and PowerShell 7+
$gcloudCmdObj = Get-Command gcloud.cmd -ErrorAction SilentlyContinue
if (-not $gcloudCmdObj) { $gcloudCmdObj = Get-Command gcloud -ErrorAction SilentlyContinue }
$gcloudExe = if ($gcloudCmdObj) { $gcloudCmdObj.Source } else { "gcloud" }

function Format-CmdArg {
  param([string]$Arg)
  # Wrap arguments containing spaces, commas, equals, or colons so cmd.exe doesn't split them
  if ($Arg -match '[\s,=";&|<>^]') {
    return '"' + ($Arg -replace '"', '\"') + '"'
  }
  return $Arg
}

function Invoke-GcloudRaw {
  param([string[]]$GcloudArgs)
  if ($gcloudExe -match '\.cmd$|\.bat$') {
    $escaped = ($GcloudArgs | ForEach-Object { Format-CmdArg $_ }) -join ' '
    $cmdLine = "`"$gcloudExe`" $escaped"
    & cmd.exe /d /s /c $cmdLine
  } else {
    & $gcloudExe @GcloudArgs
  }
}

function Invoke-Gcloud {
  param([string[]]$GcloudArgs)
  $prev = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  try {
    Invoke-GcloudRaw -GcloudArgs $GcloudArgs
    if ($LASTEXITCODE -ne 0) {
      throw "gcloud command failed (exit $LASTEXITCODE): gcloud $($GcloudArgs -join ' ')"
    }
  } finally {
    $ErrorActionPreference = $prev
  }
}

function Test-GcloudSuccess {
  param([string[]]$GcloudArgs)
  $prev = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  try {
    Invoke-GcloudRaw -GcloudArgs $GcloudArgs 2>&1 | Out-Null
    return ($LASTEXITCODE -eq 0)
  } finally {
    $ErrorActionPreference = $prev
  }
}

function Invoke-GcloudCapture {
  param([string[]]$GcloudArgs)
  $prev = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  try {
    $output = Invoke-GcloudRaw -GcloudArgs $GcloudArgs 2>$null
    if ($LASTEXITCODE -ne 0) {
      throw "gcloud command failed (exit $LASTEXITCODE): gcloud $($GcloudArgs -join ' ')"
    }
    return (($output | Out-String).Trim())
  } finally {
    $ErrorActionPreference = $prev
  }
}

# -- Parse .env ----------------------------------------------------------------

$envMap = Parse-DotEnv -Path $EnvPath
$envMap["NODE_ENV"] = "production"
$null = $envMap.Remove("PORT")

if ($LiveMode) {
  $envMap["AI_MOCK_MODE"] = "false"
} elseif (-not $envMap.Contains("AI_MOCK_MODE") -or [string]::IsNullOrWhiteSpace($envMap["AI_MOCK_MODE"])) {
  $envMap["AI_MOCK_MODE"] = "true"
}

$isMock = $envMap["AI_MOCK_MODE"].Trim().ToLowerInvariant() -eq "true"
if (-not $isMock) {
  foreach ($reqKey in @("GEMINI_API_KEY", "FAL_KEY")) {
    $val = if ($envMap.Contains($reqKey)) { $envMap[$reqKey] } else { "" }
    if (Is-PlaceholderOrBlank $val) { throw "$reqKey is required in $EnvPath when AI_MOCK_MODE is false." }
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

# -- Classify every key in .env as secret or plain ----------------------------

$nonSecretAllowList = @(
  "NODE_ENV", "AI_MOCK_MODE",
  "GEMINI_ANNOTATOR_MODEL", "GEMINI_DIRECTOR_MODEL",
  "FAL_IMAGE_MODEL", "FAL_IMAGE_ADDITION_MODEL", "FAL_IMAGE_ADDITION_RESOLUTION",
  "FAL_VIDEO_MODEL", "FAL_VIDEO_RESOLUTION",
  "FIREBASE_PROJECT_ID", "FIREBASE_CLIENT_EMAIL",
  "R2_BUCKET_NAME", "R2_PUBLIC_URL", "R2_MANIFEST_CACHE_TTL_MS",
  "EMAIL_TRANSPORT", "EMAIL_FROM_NAME", "EMAIL_FROM_ADDRESS",
  "APP_DASHBOARD_URL",
  "SMTP_HOST", "SMTP_PORT", "SMTP_USER",
  "RETRO_AUDIO_URL", "ENABLE_PREVIEW_WATERMARK",
  "ENABLE_TWO_PASS_COUPLE_ADDITION", "ENABLE_ADD_QA_RETRY", "ENABLE_DEBUG_TRACES",
  "STALE_JOB_TIMEOUT_MS", "WORKER_ASYNC_RESPONSE",
  "COUPLES_MODE_EXTRA_CREDITS",
  "HOSTINGER_MAILER_URL"
)

$requiredSecrets = @("WORKER_SHARED_SECRET", "FIREBASE_PRIVATE_KEY", "R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY")

$plainEnv = [ordered]@{}
foreach ($k in $nonSecretAllowList) {
  if (-not $envMap.Contains($k)) { continue }
  $v = $envMap[$k]
  if ([string]::IsNullOrWhiteSpace($v)) { continue }
  $plainEnv[$k] = $v
}

$secretsToSync = [ordered]@{}
$skippedSecrets = New-Object System.Collections.Generic.List[string]
foreach ($k in $envMap.Keys) {
  if ($nonSecretAllowList -contains $k) { continue }
  $v = $envMap[$k]
  if (Is-PlaceholderOrBlank $v) {
    $skippedSecrets.Add($k)
    continue
  }
  $secretsToSync[$k] = $v
}

foreach ($req in $requiredSecrets) {
  if (-not $secretsToSync.Contains($req)) {
    throw "Required secret '$req' is missing or blank in $EnvPath."
  }
}

$imageUri = "$Region-docker.pkg.dev/$ProjectId/$RepoName/worker:latest"

Write-Host ""
Write-Host "=== Era V Studio Worker Deploy ===" -ForegroundColor Cyan
Write-Host "Project      : $ProjectId"
Write-Host "Region       : $Region"
Write-Host "Service      : $ServiceName"
Write-Host "Image        : $imageUri"
Write-Host "Env Source   : $EnvPath"
Write-Host "AI_MOCK_MODE : $($envMap['AI_MOCK_MODE'])"
Write-Host ""
Write-Host "Plain Env Vars ($($plainEnv.Count)):" -ForegroundColor Yellow
foreach ($k in $plainEnv.Keys) { Write-Host "  $k = $($plainEnv[$k])" }
Write-Host ""
Write-Host "Secrets -> Secret Manager ($($secretsToSync.Count)):" -ForegroundColor Yellow
foreach ($k in $secretsToSync.Keys) { Write-Host "  $k (redacted)" }
if ($skippedSecrets.Count -gt 0) {
  Write-Host "Skipped (blank/placeholder): $($skippedSecrets -join ', ')" -ForegroundColor DarkGray
}
Write-Host ""

if ($DryRun) {
  Write-Host "[DryRun] No GCP resources modified." -ForegroundColor Green
  exit 0
}

if (-not $gcloudCmdObj) {
  throw "gcloud not found in PATH. Install from https://cloud.google.com/sdk/docs/install"
}

$tempYamlPath = Join-Path $env:TEMP ("retro-worker-env-" + [System.Guid]::NewGuid().ToString("N") + ".yaml")
$tempSecretFiles = New-Object System.Collections.Generic.List[string]

try {
  # -- Steps 1-4: infra + secrets (skipped with -DeployOnly) -----------------
  if (-not $DeployOnly) {
    Write-Host "[1/6] Setting active GCP project to $ProjectId..." -ForegroundColor Cyan
    Invoke-Gcloud -GcloudArgs @("config", "set", "project", $ProjectId, "--quiet")

    Write-Host "[2/6] Enabling required Google Cloud APIs..." -ForegroundColor Cyan
    Invoke-Gcloud -GcloudArgs @(
      "services", "enable",
      "run.googleapis.com", "cloudbuild.googleapis.com",
      "artifactregistry.googleapis.com", "secretmanager.googleapis.com",
      "--project", $ProjectId, "--quiet"
    )

    Write-Host "[3/6] Ensuring Artifact Registry repo '$RepoName' exists in $Region..." -ForegroundColor Cyan
    if (-not (Test-GcloudSuccess -GcloudArgs @("artifacts", "repositories", "describe", $RepoName, "--location", $Region, "--project", $ProjectId))) {
      Invoke-Gcloud -GcloudArgs @(
        "artifacts", "repositories", "create", $RepoName,
        "--repository-format=docker", "--location=$Region",
        "--description=Era V Studio Worker", "--project=$ProjectId", "--quiet"
      )
    }

    Write-Host "[4/6] Syncing $($secretsToSync.Count) secrets to Secret Manager..." -ForegroundColor Cyan
    $projectNumber = Invoke-GcloudCapture -GcloudArgs @("projects", "describe", $ProjectId, "--format=value(projectNumber)")
    $computeSa = "$projectNumber-compute@developer.gserviceaccount.com"

    foreach ($sKey in $secretsToSync.Keys) {
      if (-not (Test-GcloudSuccess -GcloudArgs @("secrets", "describe", $sKey, "--project", $ProjectId))) {
        Invoke-Gcloud -GcloudArgs @(
          "secrets", "create", $sKey,
          "--replication-policy=automatic", "--project=$ProjectId", "--quiet"
        )
      }

      $secretFile = Join-Path $env:TEMP ("retro-sec-" + [System.Guid]::NewGuid().ToString("N") + ".txt")
      $tempSecretFiles.Add($secretFile)
      Write-Utf8NoBom -Path $secretFile -Content $secretsToSync[$sKey]
      Invoke-Gcloud -GcloudArgs @("secrets", "versions", "add", $sKey, "--data-file=$secretFile", "--project=$ProjectId", "--quiet")

      $null = Test-GcloudSuccess -GcloudArgs @(
        "secrets", "add-iam-policy-binding", $sKey,
        "--member=serviceAccount:$computeSa",
        "--role=roles/secretmanager.secretAccessor",
        "--project=$ProjectId", "--quiet"
      )
    }
  } else {
    Write-Host "[1-4/6] Skipped (-DeployOnly)..." -ForegroundColor DarkGray

    Write-Host "        Verifying Secret Manager IAM for existing secrets..." -ForegroundColor DarkGray
    $projectNumber = Invoke-GcloudCapture -GcloudArgs @("projects", "describe", $ProjectId, "--format=value(projectNumber)")
    $computeSa = "$projectNumber-compute@developer.gserviceaccount.com"
    foreach ($sKey in $secretsToSync.Keys) {
      if (Test-GcloudSuccess -GcloudArgs @("secrets", "describe", $sKey, "--project", $ProjectId)) {
        $null = Test-GcloudSuccess -GcloudArgs @(
          "secrets", "add-iam-policy-binding", $sKey,
          "--member=serviceAccount:$computeSa",
          "--role=roles/secretmanager.secretAccessor",
          "--project=$ProjectId", "--quiet"
        )
      }
    }
  }

  # -- Step 5: Cloud Build ----------------------------------------------------
  if (-not $SkipBuild) {
    Write-Host "[5/6] Building container via Cloud Build..." -ForegroundColor Cyan
    Push-Location $RepoRoot
    try {
      Invoke-Gcloud -GcloudArgs @(
        "builds", "submit",
        "--config", "scripts/cloudbuild.worker.yaml",
        "--substitutions=_IMAGE=$imageUri",
        "--project", $ProjectId, "--quiet", "."
      )
    } finally { Pop-Location }
  } else {
    Write-Host "[5/6] Skipped Cloud Build (-SkipBuild / -DeployOnly)..." -ForegroundColor DarkGray
  }

  # -- Step 6: Cloud Run deploy -----------------------------------------------
  $secretBindings = New-Object System.Collections.Generic.List[string]
  foreach ($sKey in $secretsToSync.Keys) {
    if (Test-GcloudSuccess -GcloudArgs @("secrets", "describe", $sKey, "--project", $ProjectId)) {
      $secretBindings.Add("$sKey=${sKey}:latest")
    } else {
      Write-Warning "Secret '$sKey' not found in Secret Manager - skipping from --set-secrets"
    }
  }

  $yamlLines = New-Object System.Collections.Generic.List[string]
  foreach ($k in $plainEnv.Keys) { $yamlLines.Add("${k}: $(Format-YamlSingleQuoted $plainEnv[$k])") }
  Write-Utf8NoBom -Path $tempYamlPath -Content ($yamlLines -join "`n")

  $deployImageUri = $imageUri
  try {
    $resolvedDigest = Invoke-GcloudCapture -GcloudArgs @(
      "artifacts", "docker", "images", "describe", $imageUri,
      "--project", $ProjectId,
      "--format=value(image_summary.digest)"
    )
    if (-not [string]::IsNullOrWhiteSpace($resolvedDigest)) {
      $deployImageUri = "$Region-docker.pkg.dev/$ProjectId/$RepoName/worker@$resolvedDigest"
      Write-Host "        Resolved image digest: $resolvedDigest" -ForegroundColor DarkGray
    }
  } catch {
    Write-Warning "Could not resolve digest for $imageUri; deploying by tag."
  }

  Write-Host "[6/6] Deploying '$ServiceName' to Cloud Run..." -ForegroundColor Cyan
  $deployArgs = @(
    "run", "deploy", $ServiceName,
    "--image", $deployImageUri,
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
    "--project", $ProjectId,
    "--quiet"
  )
  if ($secretBindings.Count -gt 0) {
    $deployArgs += @("--set-secrets", ($secretBindings -join ","))
  }
  Invoke-Gcloud -GcloudArgs $deployArgs

  Write-Host "        Routing 100% of live traffic to latest revision..." -ForegroundColor DarkGray
  Invoke-Gcloud -GcloudArgs @(
    "run", "services", "update-traffic", $ServiceName,
    "--to-latest",
    "--region", $Region,
    "--project", $ProjectId,
    "--quiet"
  )

  $serviceUrl = Invoke-GcloudCapture -GcloudArgs @("run", "services", "describe", $ServiceName, "--region", $Region, "--project", $ProjectId, "--format=value(status.url)")
  $activeRevision = Invoke-GcloudCapture -GcloudArgs @("run", "services", "describe", $ServiceName, "--region", $Region, "--project", $ProjectId, "--format=value(status.latestReadyRevisionName)")
  Write-Host ""
  Write-Host "Deployed : $serviceUrl" -ForegroundColor Green
  Write-Host "Revision : $activeRevision" -ForegroundColor Green

  try {
    $health = Invoke-RestMethod -Uri "$serviceUrl/health" -TimeoutSec 15
    Write-Host "Health: $($health | ConvertTo-Json -Compress)" -ForegroundColor Green
  } catch {
    Write-Warning "Deployed, but /health did not respond immediately: $($_.Exception.Message)"
  }

  Write-Host ""
  Write-Host ("Next: set WORKER_URL=" + $serviceUrl + " in apphosting.yaml") -ForegroundColor Cyan

} finally {
  if (Test-Path -LiteralPath $tempYamlPath) { Remove-Item -LiteralPath $tempYamlPath -Force -ErrorAction SilentlyContinue }
  foreach ($f in $tempSecretFiles) {
    if (Test-Path -LiteralPath $f) { Remove-Item -LiteralPath $f -Force -ErrorAction SilentlyContinue }
  }
}