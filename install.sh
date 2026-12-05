#!/usr/bin/env bash
set -euo pipefail

# Change this when the repository is published.
DEFAULT_REPO="fumaz0/weocode"
DEFAULT_REF="main"

REPO="${WEOCODE_REPO:-$DEFAULT_REPO}"
REF="${WEOCODE_REF:-$DEFAULT_REF}"
PACKAGE="${WEOCODE_NPM_PACKAGE:-}"
DRY_RUN=0

usage() {
  cat <<'EOF'
Install weocode.

Usage:
  curl -fsSL https://raw.githubusercontent.com/OWNER/weocode/main/install.sh | bash
  bash install.sh [--dry-run]

Environment:
  WEOCODE_REPO         GitHub repository, owner/repo (default: the repo above)
  WEOCODE_REF          branch or tag to install (default: main)
  WEOCODE_NPM_PACKAGE  npm package or tarball to install instead
  WEOCODE_PREFIX       fallback install prefix (default: ~/.local)
EOF
}

info() { printf '  %s\n' "$*"; }
die() { printf 'weocode: %s\n' "$*" >&2; exit 1; }

need() {
  command -v "$1" >/dev/null 2>&1 || die "missing '$1'. $2"
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --dry-run) DRY_RUN=1 ;;
    -h|--help) usage; exit 0 ;;
    *) usage >&2; die "unknown option: $1" ;;
  esac
  shift
done

need node "Install Node.js 22 or newer: https://nodejs.org"
need npm "npm normally ships with Node.js."

major="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$major" -lt 22 ]; then
  die "Node.js 22 or newer is required (found $(node --version))."
fi

if [ -n "$PACKAGE" ]; then
  SOURCE="$PACKAGE"
else
  need git "Install Git, or set WEOCODE_NPM_PACKAGE to a tarball."
  SOURCE="github:${REPO}#${REF}"
  case "$REPO" in
    */*) ;;
    *) die "invalid WEOCODE_REPO. Use owner/repo." ;;
  esac
fi

printf '\nweocode installer\n'
info "node $(node --version)"
info "source $SOURCE"
printf '\n'

if [ "$DRY_RUN" -eq 1 ]; then
  info "would run: npm install -g $SOURCE"
  exit 0
fi

if ! npm install -g "$SOURCE"; then
  PREFIX="${WEOCODE_PREFIX:-$HOME/.local}"
  info "global install failed; retrying under $PREFIX"
  npm install -g --prefix "$PREFIX" "$SOURCE"
  export PATH="$PREFIX/bin:$PATH"
  info "add this to your shell profile:"
  info "  export PATH=\"$PREFIX/bin:\$PATH\""
fi

printf '\n'
if command -v weocode >/dev/null 2>&1; then
  info "installed $(weocode --version)"
else
  info "installed. If 'weocode' is not found, add npm's global bin directory to PATH."
fi
printf '\nStart it with:\n  weocode\n\n'
