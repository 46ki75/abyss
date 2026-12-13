#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

# The Vite service builds independently of the Rust service. Keep its tools and
# Cargo output isolated even when both builds run in the same checkout.
tools=$(mktemp -d)
trap 'rm -rf "$tools"' EXIT
export CARGO_HOME="$tools/cargo" RUSTUP_HOME="$tools/rustup" CARGO_TARGET_DIR="$tools/target"
export PATH="$tools:$CARGO_HOME/bin:$PATH"

curl -fsSL https://github.com/jdx/mise/releases/download/v2026.12.5/mise-v2026.12.5-linux-x64 -o "$tools/mise"
curl -fsSL https://static.rust-lang.org/rustup/archive/1.29.3/x86_64-unknown-linux-gnu/rustup-init -o "$tools/rustup-init"
sha256sum -c - <<EOF
144e9d71401f86e975375a1b466e8ee419f2e0c3f7a5d5d217e436545e1cc624  $tools/mise
b1c8cb14e30889e7e2999e6b69e62d9e9b9ffc0f4df8180564d306d9680e6c55  $tools/rustup-init
EOF
chmod +x "$tools/mise" "$tools/rustup-init"
"$tools/rustup-init" -y --no-modify-path --default-toolchain none
rustup toolchain install --no-self-update
cargo fetch --locked
MISE_TRUSTED_CONFIG_PATHS="$PWD" mise run //packages/abyss-web:build
