param(
  [switch]$DryRun,
  [string]$Repo = $env:WEOCODE_REPO,
  [string]$Ref = $env:WEOCODE_REF,
  [string]$Package = $env:WEOCODE_NPM_PACKAGE
)

$ErrorActionPreference = "Stop"

if ($env:WEOCODE_DRY_RUN -eq "1") {
  $DryRun = $true
}

$DefaultRepo = "fumaz0/weocode"
$DefaultRef = "main"

if (-not $Repo) { $Repo = $DefaultRepo }
if (-not $Ref) { $Ref = $DefaultRef }

function Info([string]$Message) { Write-Host "  $Message" }
function Fail([string]$Message) {
  Write-Host "weocode: $Message" -ForegroundColor Red
  exit 1
}

function Need([string]$Command, [string]$Hint) {
  if (-not (Get-Command $Command -ErrorAction SilentlyContinue)) {
    Fail "missing '$Command'. $Hint"
  }
}

Write-Host ""
Write-Host "weocode installer"

Need "node" "Install Node.js 22 or newer: https://nodejs.org"
$npmCommand = Get-Command "npm.cmd" -ErrorAction SilentlyContinue
if (-not $npmCommand) {
  $npmCommand = Get-Command "npm" -ErrorAction SilentlyContinue
}
if (-not $npmCommand) {
  Fail "missing 'npm'. npm normally ships with Node.js."
}
$npm = $npmCommand.Source

$nodeVersion = (& node --version).Trim()
$major = [int]((& node -p "process.versions.node.split('.')[0]").Trim())
if ($major -lt 22) {
  Fail "Node.js 22 or newer is required (found $nodeVersion)."
}

Info "node $nodeVersion"

$temp = $null
try {
  $installTarget = $null

  if ($Package) {
    $installTarget = $Package
    Info "package $installTarget"
    if ($DryRun) {
      Info "would run: npm install -g $installTarget"
      exit 0
    }
  } else {
    if ($Repo -notmatch "^[^/]+/[^/]+$") {
      Fail "invalid WEOCODE_REPO. Use owner/repo."
    }
    Need "git" "Install Git, or set WEOCODE_NPM_PACKAGE to a tarball."
    Info "repository https://github.com/$Repo ($Ref)"

    if ($DryRun) {
      Info "would clone https://github.com/$Repo.git"
      Info "would pack the repository with npm"
      Info "would run: npm install -g <weocode tarball>"
      exit 0
    }

    $temp = Join-Path ([IO.Path]::GetTempPath()) ("weocode-install-" + [guid]::NewGuid().ToString("N"))
    $repoDir = Join-Path $temp "repo"
    New-Item -ItemType Directory -Path $temp | Out-Null

    & git clone --quiet --depth 1 --branch $Ref "https://github.com/$Repo.git" $repoDir
    if ($LASTEXITCODE -ne 0) {
      Fail "could not clone https://github.com/$Repo.git"
    }

    Push-Location $repoDir
    try {
      $tarball = (& $npm pack --silent --pack-destination $temp | Select-Object -Last 1)
    } finally {
      Pop-Location
    }
    if (-not $tarball) {
      Fail "npm pack did not produce a tarball."
    }
    $tarball = $tarball.Trim()
    $installTarget = Join-Path $temp $tarball
    Info "packed $tarball"
  }

  Write-Host ""
  & $npm install -g $installTarget
  if ($LASTEXITCODE -ne 0) {
    Fail "npm install failed."
  }

  Write-Host ""
  $weocodeCommand = Get-Command "weocode.cmd" -ErrorAction SilentlyContinue
  if (-not $weocodeCommand) {
    $weocodeCommand = Get-Command "weocode" -ErrorAction SilentlyContinue
  }
  $installed = $null
  if ($weocodeCommand) {
    $installed = (& $weocodeCommand.Source --version 2>$null)
  }
  if ($LASTEXITCODE -eq 0 -and $installed) {
    Info "installed $($installed.Trim())"
  } else {
    Info "installed. If 'weocode' is not found, open a new terminal or add npm's global bin directory to PATH."
  }
  Write-Host ""
  Write-Host "Start it with:"
  Write-Host "  weocode"
  Write-Host ""
} finally {
  if ($temp -and (Test-Path $temp)) {
    Remove-Item -Recurse -Force $temp -ErrorAction SilentlyContinue
  }
}
