# SmartDrop Browser Digital Twin

The admin dashboard's `/digital-twin` page is a browser-only 3D simulation. It does not use Wokwi, a serial bridge, a local hardware daemon, or a physical ESP32 connection.

## What is included

- Interactive 3D locker cabinet with three independently selectable hinged doors.
- Assembled, cutaway, and exploded scene modes.
- 3D representations of the ESP32-C3 DevKitM-1, SSD1306 OLED, UART QR scanner, three lock actuators, reed contacts, MOSFET driver board, 12 V power supply, and buck converter.
- Configurable wire visibility and a GPIO mapping inspector.
- Browser-local deposit, pickup, and return workflows with door, parcel, lock-output, sensor-input, and event-console state.
- Browser fault injection for a virtual door sensor, including rejected transitions and explicit fault recovery.
- Optional webcam or manual-token QR authorization and confirmation using the existing admin simulator endpoints. These API calls are real; the physical action is still only visual in this mode.
- A pure `no_std` Rust locker state core shared by the embedded Rust package and the WebAssembly target.

## Start the dashboard

```powershell
cd frontend/admin-dashboard
npm install
npm run dev
```

Open `/digital-twin` after signing in as an administrator.

## Build and load the Rust/WASM state core

The dashboard works without the compiled WASM file through its behavior-equivalent TypeScript browser adapter. To run the same Rust transition functions in the browser, install Rust and the WebAssembly target, then build the module:

```powershell
# From repository root, Windows PowerShell
.\scripts\build-locker-wasm.ps1

# Or from a POSIX shell
./scripts/build-locker-wasm.sh
```

The script writes `frontend/admin-dashboard/public/wasm/locker_core.wasm`. Vite serves that file at `/wasm/locker_core.wasm`; the runtime automatically prefers it when available and falls back to TypeScript if it is missing or cannot be initialized. Run `npm install` after checkout to install Three.js/React Three Fiber and refresh the npm lockfile before using `npm ci` in CI.

The raw WASM ABI is intentionally small and allocation-free:

- `transition_door(current, event)`: states `0=closed`, `1=open`, `2=fault`; events `0=open`, `1=close`; `255` means rejected.
- `can_change_parcel(door, parcel, action)`: parcel `0=empty`, `1=occupied`; actions `0=place`, `1=remove`; result `1=allowed`, `0=rejected`.

## Source of truth and limitations

- Browser-local operations modify only browser simulation state. They do not write Django order or drawer data.
- Django QR workflows call the existing admin endpoints. Django remains authoritative for QR validity, assigned drawer, and order confirmation.
- The scene animates virtual doors and visualizes GPIO/sensor states. The fault-injection button changes the browser state machine only; it does not model real switch bounce, electrical current, MOSFET thermal behavior, solenoid force, motor dynamics, rigid-body package physics, or mechanical tolerances. It does not emulate the ESP32-C3 instruction set.
- `frontend/admin-dashboard/public/hardware/smartdrop-v1.json` is the visual pin map based on the current hardware blueprint. It is a prototype profile, not an approved wiring/BOM document. Exact board revision, component models, datasheets, mechanical dimensions, and power ratings must be confirmed before manufacturing or connecting real actuators.
- The current cabinet is a representative three-compartment hinged-door concept. Dimensions and mechanics are adjustable scene geometry, not a validated CAD enclosure.

## Validation

After installing npm dependencies:

```powershell
npm run typecheck
npm run build
```

With Rust installed:

```powershell
cd smartdrop-rs
cargo test -p locker-core --target x86_64-unknown-linux-gnu
cargo fmt --all -- --check
```
