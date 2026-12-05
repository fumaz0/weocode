#!/usr/bin/env bash
set -euo pipefail

DEFAULT_REPO="fumaz0/weocode"
DEFAULT_REF="main"

REPO="${WEOCODE_REPO:-$DEFAULT_REPO}"
REF="${WEOCODE_REF:-$DEFAULT_REF}"
PACKAGE="${WEOCODE_NPM_PACKAGE:-}"
DRY_RUN=0
WORKDIR=""

if [ "${WEOCODE_DRY_RUN:-0}" = "1" ]; then
  DRY_RUN=1
fi

usage() {
  cat <<'EOF'
Install weocode.

Usage:
  curl -fsSL https://raw.githubusercontent.com/fumaz0/weocode/main/install.sh | bash
  bash install.sh [--dry-run]

Environment:
  WEOCODE_REPO         GitHub repository, owner/repo (default: fumaz0/weocode)
  WEOCODE_REF          branch or tag to install (default: main)
  WEOCODE_NPM_PACKAGE  npm package or tarball to install instead
  WEOCODE_PREFIX       fallback install prefix (default: ~/.local)
EOF
}

info() { printf '  %s\n' "$*"; }
die() { printf 'weocode: %s\n' "$*" >&2; exit 1; }

cleanup() {
  if [ -n "$WORKDIR" ] && [ -d "$WORKDIR" ]; then
    rm -rf "$WORKDIR"
  fi
}
trap cleanup EXIT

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

printf '\nweocode installer\n'
info "node $(node --version)"

if [ -n "$PACKAGE" ]; then
  SOURCE="$PACKAGE"
  info "package $SOURCE"
  if [ "$DRY_RUN" -eq 1 ]; then
    info "would run: npm install -g $SOURCE"
    exit 0
  fi
  INSTALL_TARGET="$SOURCE"
else
  case "$REPO" in
    */*) ;;
    *) die "invalid WEOCODE_REPO. Use owner/repo." ;;
  esac
  need git "Install Git, or set WEOCODE_NPM_PACKAGE to a tarball."
  info "repository https://github.com/${REPO} (${REF})"

  if [ "$DRY_RUN" -eq 1 ]; then
    info "would clone https://github.com/${REPO}.git"
    info "would pack the repository with npm"
    info "would run: npm install -g <weocode tarball>"
    exit 0
  fi

  WORKDIR="$(mktemp -d "${TMPDIR:-/tmp}/weocode-install.XXXXXX")"
  git clone --quiet --depth 1 --branch "$REF" "https://github.com/${REPO}.git" "$WORKDIR/repo" \
    || die "could not clone https://github.com/${REPO}.git"
  TARBALL="$(
    cd "$WORKDIR/repo" &&
      npm pack --silent --pack-destination "$WORKDIR" | tail -n 1
  )"
  [ -n "$TARBALL" ] || die "npm pack did not produce a tarball."
  INSTALL_TARGET="$WORKDIR/$TARBALL"
  info "packed $TARBALL"
fi

printf '\n'
if ! npm install -g "$INSTALL_TARGET"; then
  PREFIX="${WEOCODE_PREFIX:-$HOME/.local}"
  info "global install failed; retrying under $PREFIX"
  npm install -g --prefix "$PREFIX" "$INSTALL_TARGET"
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
