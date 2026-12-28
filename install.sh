#!/bin/sh
# Installs the `agent-os` binary from a GitHub Release (.github/workflows/release.yml).
#   AGENT_OS_VERSION       a release such as 0.1.0 (default: the latest)
#   AGENT_OS_INSTALL_DIR   where the binary goes (default: ~/.local/bin)
set -eu

releases="https://github.com/Shubhajit01/agent-os/releases"

fail() {
  echo "agent-os install: $1" >&2
  exit 1
}

system_name() {
  case "$(uname -s)" in
    Darwin) echo darwin ;;
    Linux) echo linux ;;
    *) fail "only macOS and Linux are supported." ;;
  esac
}

processor_name() {
  # A shell that runs under Rosetta says x86_64 on an Apple silicon Mac.
  if [ "$(sysctl -n sysctl.proc_translated 2>/dev/null || true)" = 1 ]; then
    echo arm64
    return
  fi
  case "$(uname -m)" in
    arm64 | aarch64) echo arm64 ;;
    x86_64 | amd64) echo x64 ;;
    *) fail "the processor $(uname -m) is not supported." ;;
  esac
}

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | cut -d ' ' -f 1
  else
    shasum -a 256 "$1" | cut -d ' ' -f 1
  fi
}

download() {
  curl -fsSL --proto '=https' "$1" -o "$2" || fail "could not download $1"
}

# All work is in a function, so a download of this script that stops half way runs nothing.
main() {
  if [ -n "${AGENT_OS_VERSION:-}" ]; then
    url="$releases/download/v${AGENT_OS_VERSION#v}"
  else
    url="$releases/latest/download"
  fi
  install_dir="${AGENT_OS_INSTALL_DIR:-$HOME/.local/bin}"
  system=$(system_name)
  processor=$(processor_name)
  archive="agent-os-$system-$processor.tar.gz"

  work_dir=$(mktemp -d)
  trap 'rm -rf "$work_dir"' EXIT

  echo "Downloading $archive"
  download "$url/$archive" "$work_dir/$archive"
  download "$url/SHA256SUMS" "$work_dir/SHA256SUMS"
  expected=$(grep " $archive\$" "$work_dir/SHA256SUMS" | cut -d ' ' -f 1)
  [ -n "$expected" ] || fail "SHA256SUMS does not list $archive."
  [ "$(sha256_of "$work_dir/$archive")" = "$expected" ] ||
    fail "the checksum of $archive is wrong."

  tar -xzf "$work_dir/$archive" -C "$work_dir"
  "$work_dir/agent-os" --version >/dev/null || fail "the downloaded binary does not start."
  mkdir -p "$install_dir"
  # Copy beside the old binary, then rename: a running agent-os keeps its own file.
  cp "$work_dir/agent-os" "$install_dir/.agent-os.new"
  chmod 755 "$install_dir/.agent-os.new"
  mv -f "$install_dir/.agent-os.new" "$install_dir/agent-os"

  echo "Installed $install_dir/agent-os"
  case ":$PATH:" in
    *":$install_dir:"*) echo "Run: agent-os" ;;
    *)
      echo "$install_dir is not on your PATH. Run this line, and add it to ~/.zshrc or ~/.bashrc:"
      echo "  export PATH=\"$install_dir:\$PATH\""
      echo "Then run: agent-os"
      ;;
  esac
}

main
