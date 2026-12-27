#!/bin/sh
set -eu
GITEA_VERSION="1.26.4"
OS=$(uname -s)
ARCH=$(uname -m)
case "$OS/$ARCH" in
  Darwin/arm64)
    ASSET="gitea-${GITEA_VERSION}-darwin-10.12-arm64"
    SHA="b86287c1bcf624f64a15bc3cbe2d0f34e2e14b96ba4bce086feca2c97f37256d"
    ;;
  Darwin/x86_64)
    ASSET="gitea-${GITEA_VERSION}-darwin-10.12-amd64"
    SHA="8d63b25b92a2b75da26433244a4a2ab6ed59114d6bb49efc2e2c620b9d037768"
    ;;
  Linux/aarch64|Linux/arm64)
    ASSET="gitea-${GITEA_VERSION}-linux-arm64"
    SHA="3ab3fac656cb6ebcc0024e46be0825112ae6a156f1f2c8ad7b09e45ded5d3f02"
    ;;
  Linux/x86_64)
    ASSET="gitea-${GITEA_VERSION}-linux-amd64"
    SHA="0faa36d151918f8f7d6e0f3ae67597d1c338583d695add146ac393109d0fc44a"
    ;;
  *)
    echo "Unsupported platform: $OS/$ARCH" >&2
    exit 1
    ;;
esac

BIN="${TMPDIR:-/tmp}/${ASSET}"
verify_sha() {
  if command -v sha256sum >/dev/null 2>&1; then
    [ "$(sha256sum "$1" | awk '{print $1}')" = "$SHA" ]
  else
    [ "$(shasum -a 256 "$1" | awk '{print $1}')" = "$SHA" ]
  fi
}

if [ ! -x "$BIN" ] || ! verify_sha "$BIN"; then
  TMP_BIN="${BIN}.tmp.$$"
  curl -fsSL "https://github.com/go-gitea/gitea/releases/download/v${GITEA_VERSION}/${ASSET}" -o "$TMP_BIN" \
    || curl -fsSL "https://dl.gitea.com/gitea/${GITEA_VERSION}/${ASSET}" -o "$TMP_BIN"
  verify_sha "$TMP_BIN"
  chmod 0755 "$TMP_BIN"
  mv "$TMP_BIN" "$BIN"
fi

if [ "$(id -u)" = 0 ]; then
  echo "Skipping real Gitea binary test when running as root (id -u = 0)."
  exec bun test packages/daemon/src/forge/live/GiteaBinaryForgeLive.test.ts
fi

AGENT_OS_GITEA_BIN="$BIN" exec bun test packages/daemon/src/forge/live/GiteaBinaryForgeLive.test.ts
