# SmartDrop Embedded Rust + Shared Locker Core

This package contains the ESP32-C3 `no_std` firmware scaffold plus the shared, allocation-free locker state core used by the browser Digital Twin.

## Browser Digital Twin

The `/digital-twin` page in `frontend/admin-dashboard` is browser-only. It does not launch Wokwi and does not require a serial bridge. It loads `locker_core.wasm` when built; otherwise it uses the equivalent TypeScript adapter so the 3D scene remains usable without Rust installed.

Build the browser WASM module from the repository root:

```powershell
.\scripts\build-locker-wasm.ps1
```

Or:

```bash
./scripts/build-locker-wasm.sh
```

The output is copied to `frontend/admin-dashboard/public/wasm/locker_core.wasm`.

## Shared state core

- `crates/locker-core`: pure `no_std` door and parcel state-transition rules.
- `crates/locker-wasm`: tiny raw WebAssembly ABI exposing those rules to the browser.
- `src/lib.rs`: re-exports `locker-core` for embedded firmware code.

## ESP32-C3 firmware scaffold

The existing embedded target remains separate from the browser simulation. It targets ESP32-C3-MINI-1 / DevKitM-1 with `riscv32imc-unknown-none-elf`, `esp-hal`, and Embassy. The browser Digital Twin does not run this firmware binary or emulate the RISC-V CPU.

The prior Wokwi fixture files remain in the repository as legacy bench material, but they are not part of the Digital Twin workflow and are not needed to run `/digital-twin`.

## Hardware safety

The current pin mapping and component identities are provisional. Do not connect solenoid locks directly to ESP32 GPIO. Select a correctly rated protected driver, flyback suppression and fused power supply from the final actuator datasheets. The current 3D models are visual representatives, not fabrication-ready CAD assets.
