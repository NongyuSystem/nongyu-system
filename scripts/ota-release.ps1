#Requires -Version 5.1
<#
.SYNOPSIS
  Build and release one OTA bundle to the self-hosted OTA service (hot-updater 1.1.5).

.DESCRIPTION
  IMPORTANT (CLI shape of 1.1.5): there is NO separate `hot-updater build` /
  `hot-updater release` subcommand. `hot-updater deploy` does all three steps at
  once: bundle -> upload artifacts to the admin route -> create the release.
  See docs/nongyu-rn-app/tech/热更新验收链路.md §2 (dev-shell chain) and §8 (TODO list).

  Traffic shape:
    CLI --(admin API, Bearer)--  https://<host>/api/admin/ota/raw
      |- MySQL: bundle / release / catalog rows
      `- disk: bundle files, served by nginx under /ota/

  Config file read by the CLI: apps/nongyu-rn-app/hot-updater.config.ts
  It reads OTA_ADMIN_BASE_URL / OTA_ADMIN_TOKEN from the process environment,
  so this script exports them before calling the CLI.

.PARAMETER Channel
  Target channel. When omitted, OTA_CHANNEL from scripts/ops/ota-deploy.env is
  used, else "production". Must match the channel embedded by
  @hot-updater/expo in app.json, otherwise devices never see the release.

.PARAMETER Platform
  android (default) or ios.

.PARAMETER Message
  Release note stored with the bundle. Omitted -> "manual release <channel> <utc timestamp>".

.PARAMETER SkipBuild
  Skips the PRE-release type-check only. It can NOT skip bundling, because
  deploy always bundles. TODO(需实测): decide whether a build-only mode is needed.

.PARAMETER AllowUnsigned
  Allow releasing without bundle signing. Only for a shell that has NO embedded
  public key. Current shell embeds com.hotupdater.PUBLIC_KEY, so an unsigned
  release is REJECTED by installed apps - keep this switch off in that case.

.EXAMPLE
  powershell -File scripts/ota-release.ps1 -Channel production -Platform android -Message "fix: 课表跨周显示"

.NOTES
  Env file: scripts/ops/ota-deploy.env (gitignored). Template: scripts/ota-deploy.env.example
#>
param(
  [string]$Channel = "",
  [ValidateSet("android", "ios")]
  [string]$Platform = "android",
  [string]$Message = "",
  [switch]$SkipBuild,
  [switch]$AllowUnsigned
)

$ErrorActionPreference = "Stop"

$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$EnvFile = Join-Path $RepoRoot "scripts/ops/ota-deploy.env"
$AppDir = Join-Path $RepoRoot "apps/nongyu-rn-app"
$ConfigFile = Join-Path $AppDir "hot-updater.config.ts"
$AuditLog = Join-Path $RepoRoot "scripts/ops/ota-release-audit.log"

if (-not (Test-Path $EnvFile)) {
  Write-Error ("Missing " + $EnvFile + ". Copy scripts/ota-deploy.env.example to that path and fill it in.")
}

function Import-OtaDeployEnv([string]$Path) {
  Get-Content -Path $Path -Encoding UTF8 | ForEach-Object {
    $line = $_.Trim()
    if ($line.Length -gt 0 -and [int][char]$line[0] -eq 0xFEFF) {
      $line = $line.Substring(1).Trim()
    }
    $isComment = $false
    if ($line.StartsWith([string]"#")) { $isComment = $true }
    if (($line -ne "") -and (-not $isComment)) {
      $idx = $line.IndexOf("=")
      if ($idx -ge 1) {
        $key = $line.Substring(0, $idx).Trim()
        $val = $line.Substring($idx + 1).Trim()
        Set-Item -Path ("Env:" + $key) -Value $val
      }
    }
  }
}

Import-OtaDeployEnv $EnvFile

foreach ($req in @("OTA_PUBLIC_BASE_URL", "OTA_ADMIN_BASE_URL", "OTA_ADMIN_TOKEN")) {
  $reqVal = [Environment]::GetEnvironmentVariable($req)
  if ([string]::IsNullOrWhiteSpace($reqVal)) {
    Write-Error ("ota-deploy.env missing " + $req)
  }
}

# ---- effective channel: explicit -Channel wins, then OTA_CHANNEL, then production
$EffectiveChannel = "production"
if (-not [string]::IsNullOrWhiteSpace($env:OTA_CHANNEL)) { $EffectiveChannel = $env:OTA_CHANNEL.Trim() }
if (-not [string]::IsNullOrWhiteSpace($Channel)) { $EffectiveChannel = $Channel.Trim() }
if ($EffectiveChannel -cne $EffectiveChannel.ToLowerInvariant()) {
  Write-Host ("WARN: channel is case sensitive; using '" + $EffectiveChannel + "' verbatim.")
}

if ([string]::IsNullOrWhiteSpace($Message)) {
  $Message = "manual release " + $EffectiveChannel + " " + (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
}

$AdminBaseUrl = $env:OTA_ADMIN_BASE_URL.TrimEnd("/")
$PublicBaseUrl = $env:OTA_PUBLIC_BASE_URL.TrimEnd("/")

Write-Host ("Channel         : " + $EffectiveChannel)
Write-Host ("Platform        : " + $Platform)
Write-Host ("Message         : " + $Message)
Write-Host ("Public base URL : " + $PublicBaseUrl)
Write-Host ("Admin base URL  : " + $AdminBaseUrl)

# ---- preflight 1: project files
if (-not (Test-Path $AppDir)) { Write-Error ("RN app dir missing: " + $AppDir) }
if (-not (Test-Path $ConfigFile)) { Write-Error ("hot-updater.config.ts missing: " + $ConfigFile) }

# ---- preflight 2: Node version (hot-updater engines: ^22.23.4 || ^24.22.1 || >=26.12.1)
$NodeExe = (Get-Command node -ErrorAction SilentlyContinue)
if (-not $NodeExe) { Write-Error "node not found on PATH" }
$NodeRaw = & $NodeExe.Source -v
if ($NodeRaw -match "^v(\d+)\.(\d+)\.(\d+)") {
  $maj = [int]$Matches[1]; $min = [int]$Matches[2]; $pat = [int]$Matches[3]
  $nodeOk = $false
  if ($maj -eq 22 -and ($min -gt 23 -or ($min -eq 23 -and $pat -ge 4))) { $nodeOk = $true }
  elseif ($maj -eq 24 -and ($min -gt 22 -or ($min -eq 22 -and $pat -ge 1))) { $nodeOk = $true }
  elseif ($maj -eq 26 -and ($min -gt 12 -or ($min -eq 12 -and $pat -ge 1))) { $nodeOk = $true }
  elseif ($maj -gt 26) { $nodeOk = $true }
  if (-not $nodeOk) {
    Write-Host ("WARN: node " + $NodeRaw + " is below hot-updater engines (^22.23.4 || ^24.22.1 || >=26.12.1); the CLI may refuse to run.")
  }
}
else {
  Write-Host ("WARN: could not parse node version: " + $NodeRaw)
}

# ---- preflight 3: signing key + config. A shell that embeds a public key REJECTS unsigned bundles.
$KeyPath = Join-Path $RepoRoot ".keys/hot-updater-private-key.pem"
if (-not [string]::IsNullOrWhiteSpace($env:OTA_SIGNING_KEY_PATH)) {
  $rawKey = $env:OTA_SIGNING_KEY_PATH
  if ([System.IO.Path]::IsPathRooted($rawKey)) { $KeyPath = $rawKey } else { $KeyPath = Join-Path $RepoRoot $rawKey }
}
$PubKeyPath = Join-Path $AppDir "keys/public-key.pem"

$hasSigningConfig = Select-String -Path $ConfigFile -Pattern "signing\s*:" -Quiet
if (-not $hasSigningConfig) {
  $msg = @(
    'hot-updater.config.ts does not enable "signing".',
    "apps/nongyu-rn-app/android/.../AndroidManifest.xml already embeds com.hotupdater.PUBLIC_KEY,",
    "so an UNSIGNED release will be rejected by every installed app.",
    "Add to defineConfig({ ... }):",
    '  signing: { enabled: true, privateKeyPath: "../../.keys/hot-updater-private-key.pem" },',
    "or pass -AllowUnsigned if the target shell really has no embedded public key."
  ) -join [Environment]::NewLine
  if ($AllowUnsigned) { Write-Host ("WARN: " + $msg) } else { Write-Error $msg }
}

if ($AllowUnsigned) {
  if (Test-Path $KeyPath) { Write-Host ("WARN: -AllowUnsigned set but a private key exists at " + $KeyPath) }
}
else {
  if (-not (Test-Path $KeyPath)) {
    Write-Error ("Signing private key missing: " + $KeyPath + " (see docs/nongyu-rn-app/tech/热更新验收链路.md section 5.1)")
  }
  if (-not (Test-Path $PubKeyPath)) {
    Write-Error ("Embedded trust anchor missing: " + $PubKeyPath + " (must be committed; native shell already contains it)")
  }
  Write-Host ("Signing key     : " + $KeyPath)
}

$NpxCmd = $null
foreach ($candidate in @("npx.cmd", "npx")) {
  $found = Get-Command $candidate -ErrorAction SilentlyContinue
  if ($found) { $NpxCmd = $found.Source; break }
}
if (-not $NpxCmd) { Write-Error "npx not found on PATH (install Node.js / npm)" }

Push-Location $AppDir
try {
  # ---- step 1: pre-release type-check (the only thing -SkipBuild can skip)
  if (-not $SkipBuild) {
    Write-Host "Step 1/3: type-check (npx tsc --noEmit)..."
    & $NpxCmd tsc --noEmit
    if ($LASTEXITCODE -ne 0) { Write-Error "type-check failed; rerun with -SkipBuild only if you know the failure is unrelated" }
  }
  else {
    Write-Host "Step 1/3: SKIPPED type-check (-SkipBuild). Bundling still happens in step 2."
  }

  # ---- step 2+3: bundle + upload + release (single CLI command in 1.1.5)
  # TODO(需实测): the task description assumed `npx hot-updater build` then
  # `npx hot-updater release --channel <c>`. 1.1.5 ships only `deploy`
  # ("Build and deploy a bundle"); `build:android` exists behind EXPERIMENTAL=1.
  # Keep deploy until a real build/release split is verified.
  Write-Host "Step 2/3 + 3/3: hot-updater deploy (bundle -> upload -> release)..."
  $env:OTA_ADMIN_BASE_URL = $AdminBaseUrl
  # TODO(需实测): 1.1.5's CLI does not read HOT_UPDATER_BASE_URL itself; the
  # standalone adapter takes baseUrl from hot-updater.config.ts. Exported anyway
  # so a future CLI/env-driven config can use it.
  $env:HOT_UPDATER_BASE_URL = $AdminBaseUrl

  $deployArgs = @(
    "hot-updater", "deploy",
    "-p", $Platform,
    "-c", $EffectiveChannel,
    "-m", $Message
  )
  # TODO(需实测): add `-t <appVersion>` when the native version cannot be read
  # from build.gradle / Info.plist (e.g. no prebuild, or several flavors).
  Write-Host ("  " + $NpxCmd + " " + ($deployArgs -join " "))
  & $NpxCmd @deployArgs
  if ($LASTEXITCODE -ne 0) { Write-Error "hot-updater deploy failed" }

  # ---- postflight: list what the channel now serves
  Write-Host "Postflight: hot-updater bundle list -c <channel> --limit 5"
  & $NpxCmd hot-updater bundle list -c $EffectiveChannel --limit 5
  if ($LASTEXITCODE -ne 0) { Write-Host "WARN: bundle list failed; verify manually (see doc section 4)" }
}
finally {
  Pop-Location
}

# ---- audit trail (scripts/ops is gitignored)
$auditLine = "{0}`tchannel={1}`tplatform={2}`tadmin={3}`tmessage={4}" -f `
  (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ"), `
  $EffectiveChannel, $Platform, $AdminBaseUrl, $Message
Add-Content -Path $AuditLog -Value $auditLine -Encoding UTF8

Write-Host ""
Write-Host "Done. Verify on device (see docs/nongyu-rn-app/tech/热更新验收链路.md):"
Write-Host ("  curl.exe -fsS " + $PublicBaseUrl + "/api/app/ota/release-catalogs/app-version/" + $Platform + "/cHJvZHVjdGlvbg/4.0.4")
Write-Host ("  npx hot-updater bundle list -c " + $EffectiveChannel + " --limit 5")
Write-Host "Rollback (ops): npx hot-updater bundle disable <id>"