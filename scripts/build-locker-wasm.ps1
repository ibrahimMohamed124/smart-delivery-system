$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$RustDir = Join-Path $Root "smartdrop-rs"
$DashboardWasmDir = Join-Path $Root "frontend/admin-dashboard/public/wasm"

Push-Location $RustDir
try {
    rustup target add wasm32-unknown-unknown
    cargo build --release -p locker-wasm --target wasm32-unknown-unknown --config 'build.rustflags=[]' --config 'unstable.build-std=[]'
} finally {
    Pop-Location
}

New-Item -ItemType Directory -Force -Path $DashboardWasmDir | Out-Null
Copy-Item (Join-Path $RustDir "target/wasm32-unknown-unknown/release/locker_wasm.wasm") (Join-Path $DashboardWasmDir "locker_core.wasm") -Force
Write-Host "Built browser Rust core: frontend/admin-dashboard/public/wasm/locker_core.wasm"
