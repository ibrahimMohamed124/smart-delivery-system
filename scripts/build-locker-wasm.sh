#!/usr/bin/env sh
set -eu

ROOT="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
cd "$ROOT/smartdrop-rs"

rustup target add wasm32-unknown-unknown
cargo build --release -p locker-wasm --target wasm32-unknown-unknown --config 'build.rustflags=[]' --config 'unstable.build-std=[]'

mkdir -p "$ROOT/frontend/admin-dashboard/public/wasm"
cp "$ROOT/smartdrop-rs/target/wasm32-unknown-unknown/release/locker_wasm.wasm" \
  "$ROOT/frontend/admin-dashboard/public/wasm/locker_core.wasm"

echo "Built browser Rust core: frontend/admin-dashboard/public/wasm/locker_core.wasm"
