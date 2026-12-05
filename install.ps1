param(
  [switch]$DryRun,
  [string]$Repo = $env:WEOCODE_REPO,
  [string]$Ref = $env:WEOCODE_REF,
  [string]$Package = $env:WEOCODE_NPM_PACKAGE
)

$ErrorActionPreference = "Stop"

# Change this when the repository is published.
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
Need "npm" "npm normally ships with Node.js."

$nodeVersion = (& node --version).Trim()
$major = [int]((& node -p "process.versions.node.split('.')[0]").Trim())
if ($major -lt 22) {
  Fail "Node.js 22 or newer is required (found $nodeVersion)."
}

$source = $null
if ($Package) {
  $source = $Package
} else {
  Need "git" "Install Git, or set WEOCODE_NPM_PACKAGE to a tarball."
  if ($Repo -notmatch "^[^/]+/[^/]+$") {
    Fail "invalid WEOCODE_REPO. Use owner/repo."
  }
  $source = "github:$Repo#$Ref"
}

Info "node $nodeVersion"
Info "source $source"
Write-Host ""

if ($DryRun) {
  Info "would run: npm install -g $source"
  exit 0
}

& npm install -g $source
if ($LASTEXITCODE -ne 0) {
  Fail "npm install failed. Check the repository name and your Git credentials."
}

Write-Host ""
$installed = (& weocode --version 2>$null)
if ($LASTEXITCODE -eq 0 -and $installed) {
  Info "installed $($installed.Trim())"
} else {
  Info "installed. If 'weocode' is not found, open a new terminal or add npm's global bin directory to PATH."
}
Write-Host ""
Write-Host "Start it with:"
Write-Host "  weocode"
Write-Host ""
