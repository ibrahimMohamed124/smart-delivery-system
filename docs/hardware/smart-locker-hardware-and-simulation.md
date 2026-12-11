# SmartDrop — Smart Locker Hardware & Simulation Blueprint

> Status: **Browser Digital Twin added.** The admin dashboard at `/digital-twin` now renders a browser-only visual model and uses the shared Rust locker state core through WebAssembly when built. The Wokwi files described later in this legacy blueprint remain separate bench material and are not used by the browser Digital Twin. This is not a verified live-hardware integration or a production-ready safety certification.

## 1. What the source project requires

SmartDrop's current backend contract treats the locker device as an execution endpoint. The backend authenticates the device, validates the QR token, decides which drawer may open, and returns an `open_drawer` command plus a drawer number. The ESP32 must not decide that a QR is valid by itself and must not unlock while offline or after an API/TLS/authentication error.

The Flutter QR payloads are opaque raw tokens. They do not contain a drawer number or an operation prefix. A physical locker therefore needs an operation-selection step (Deposit / Pickup / Return) before it submits the unchanged token to the matching scan endpoint. In this Wokwi bench, the Serial Monitor command prefix selects the operation; that prefix is stripped and is never part of the token sent to the backend.

The source project does not specify a final number of drawers, lock model, coil current, mechanical latch, enclosure, PCB, or final BOM. The **three-drawer** fixture below is a proposed simulation/test size, not a requirement stated by the project documents.

## 2. Selected target and development stack

| Item | Selected configuration |
|---|---|
| Module | ESP32-C3-MINI-1 / MINI-1U, 4 MB flash (the option selected in `esp-generate`) |
| Wokwi board | `board-esp32-c3-devkitm-1` (a DevKitM-1 carrier containing the ESP32-C3-MINI-1 module) |
| Firmware | Embedded Rust, `no_std`, `no_main` |
| HAL/runtime | `esp-hal 1.2.2` + `esp-rtos` + Embassy |
| Target | `riscv32imc-unknown-none-elf` |
| Stack protection | `-Z stack-protector=all` retained in `.cargo/config.toml` |
| Simulator | Wokwi; source circuit is `smartdrop-rs/diagram.json` |
| Display | SSD1306 128×64 I²C, address `0x3C` |

The board target is deliberately consistent with the ESP32-C3-MINI-1 module chosen in the generator. Wokwi's `ESP32-C3-DevKitM-1` is the supported virtual carrier board for that module family. The firmware and `wokwi.toml` are configured for the Rust release ELF output; Wokwi does not compile the Rust project for you, so build the ELF before starting the simulator. The `esp-rtos` `embassy` feature provides the RTOS-aware Embassy executor. Do not turn on a standalone `platform-riscv32` executor backend: that backend uses bare-metal WFI and is not intended to run inside an RTOS thread.

## 3. Virtual circuit inventory (already present in `smartdrop-rs/diagram.json`)

| Quantity | Wokwi part | Purpose |
|---:|---|---|
| 1 | ESP32-C3-DevKitM-1 | Main controller |
| 1 | `board-ssd1306` | 128×64 status display |
| 3 | `wokwi-slide-switch` | Simulated drawer-closed sensors |
| 3 | `wokwi-led` | Simulated MOSFET gate / lock activation indicators |
| 3 | `wokwi-resistor` (220 Ω) | LED current limiting |
| 1 | Serial Monitor | Simulated scanner input and bench-only server response |

**Important:** the red LEDs are not electric locks and do not model a solenoid's current, inductance, mechanical travel, force, heat, or release timing. They only show that the firmware raised the corresponding low-voltage driver output. The slide switches simulate the digital state of the door contacts.

## 4. Current ESP32-C3 pin map

| Function | ESP32-C3 pin | Direction | Active condition |
|---|---:|---|---|
| Drawer 1 lock-driver signal | GPIO3 | Output | HIGH = request unlock pulse (virtual LED on) |
| Drawer 2 lock-driver signal | GPIO4 | Output | HIGH = request unlock pulse (virtual LED on) |
| Drawer 3 lock-driver signal | GPIO5 | Output | HIGH = request unlock pulse (virtual LED on) |
| Drawer 1 door contact | GPIO0 | Input, pull-up | LOW = door closed; HIGH = open/fault |
| Drawer 2 door contact | GPIO1 | Input, pull-up | LOW = door closed; HIGH = open/fault |
| Drawer 3 door contact | GPIO6 | Input, pull-up | LOW = door closed; HIGH = open/fault |
| OLED SDA | GPIO7 | I²C | — |
| OLED SCL | GPIO10 | I²C | — |
| QR scanner TX → ESP RX | GPIO20 (UART0 RX) | Input | Scanner sends token + line ending |
| ESP TX → QR scanner RX (optional) | GPIO21 (UART0 TX) | Output | Only if scanner requires host commands |

GPIO2, GPIO8 and GPIO9 are avoided because they are ESP32-C3 strapping pins. GPIO12–GPIO17 are not selected because they are normally associated with flash/PSRAM use on this family; GPIO18/19 are reserved for the USB Serial/JTAG function. This pin map is for the chosen DevKitM-1 module carrier and must be reviewed against the exact board/module schematic before PCB routing.

## 5. How the door-sensor simulation is wired

Each Wokwi slide switch is an SPDT component with pin 2 as common; the documented default handle position is left (`value: ""`) and `bounce: "0"` disables simulated contact bounce. It is used as a two-state contact:

- Pin 2 (middle/common) → its ESP32 input GPIO.
- Pin 1 (left terminal) → GND.
- Pin 3 (right terminal) is intentionally left unconnected.
- The firmware enables the ESP32 internal pull-up.
- Switch left = contact to GND = LOW = **closed**.
- Switch right = open circuit = pull-up HIGH = **open**.

The real reed/limit switch must be installed so that the electrical input is LOW only when the door is physically closed. A broken wire then reads HIGH and is treated as open/fault, which is the safe direction. For the production device, implement a measured debounce interval (not just a single sample) and consider a second latch/position sensor if the mechanical design needs proof that the latch actually engaged.

## 6. Real hardware BOM proposal (do not buy until exact datasheets are checked)

| Qty. for 3-drawer prototype | Component | Selection notes |
|---:|---|---|
| 1 | ESP32-C3-DevKitM-1 or a carrier designed for ESP32-C3-MINI-1/1U, 4 MB | Keep the same ESP32-C3 target used by the Rust project. |
| 3 | Normally-locked, pulse-release cabinet solenoid/electric locks | Confirm coil voltage, steady/pulse current, allowed pulse duration, duty cycle, and mechanical latch dimensions from the exact datasheet. Do not assume the Wokwi 500 ms LED pulse is a real lock specification. |
| 3 | Logic-level N-channel MOSFET driver stages (or protected driver modules) | MOSFET must be fully specified at the ESP32's 3.3 V gate drive; check RDS(on), VDS, current, thermal dissipation and safe-operating-area. |
| 3 | Flyback diode / suitable transient suppressor, one per inductive lock coil | Rate it for the actual coil current and voltage; mount with polarity appropriate to the low-side driver. |
| 3 | Gate resistor + gate pulldown resistor | Typical starting values are 100–220 Ω series and about 100 kΩ pulldown, but confirm with the selected MOSFET/driver design. |
| 3 | Normally-open magnetic reed contact or mechanical limit switch | Wire/choose the contact so door closed pulls the input LOW; open or broken wire reads HIGH. |
| 1 | SSD1306 128×64 I²C OLED | Choose a specific breakout that is explicitly safe at 3.3 V I²C logic. If the module pulls SDA/SCL up to 5 V, add a bidirectional I²C level shifter or choose a 3.3 V-only module. |
| 1 | UART 2D QR scanner module | Must output the raw QR payload over UART; verify 3.3 V logic compatibility. If its TX output is 5 V, add a proper level shifter. Power according to its datasheet. |
| 1 | Regulated supply for lock coils (likely 12 V only if the selected lock is rated 12 V) | Size using lock datasheets, wiring drop and a safety margin. Add input fuse and protection. |
| 1 | DC/DC buck converter for logic supply | Convert the lock supply to the exact input required by the DevKit; never apply 12 V directly to the board's 3V3 pin. |
| as needed | Terminal blocks, appropriately sized wire, enclosure, fuse, strain relief | Size wiring and fuse for the actual load and installation conditions. |
| 1 (recommended) | Physical operation selector / UI controls | The QR token itself has no Deposit/Pickup/Return type. Provide a clear mode-selection UI (for example, three buttons or an HMI) before scanning. The Wokwi Serial prefix replaces this selector only in the bench test. |

### Safe low-side MOSFET connection (per lock)

1. Lock positive lead → fused lock-supply positive.
2. Lock negative lead → MOSFET drain.
3. MOSFET source → lock-supply ground.
4. MOSFET gate ← ESP32 lock GPIO through its gate resistor; add gate pulldown to ground.
5. Flyback diode across the coil: cathode to lock-supply positive, anode to the MOSFET-drain/coil-negative node (confirm the exact driver topology and suppressor requirements against the selected lock datasheet).
6. ESP32 ground and lock-supply ground must share a reference for a non-isolated MOSFET driver.
7. Never power the lock coil from an ESP32 GPIO or the board's 3.3 V rail. Never connect the lock's inductive node directly to an ESP32 pin.

A protected high-side/low-side driver module is an alternative if it includes the required inductive-load suppression and is rated for the selected lock. A relay module is not automatically a better choice; check its coil/input levels, contact rating, suppression, switching life and fail state.

## 7. Wokwi test protocol

The parser supports these bench-only Serial Monitor commands:

```text
D:<raw-qr-token>   # Deposit scan flow
P:<raw-qr-token>   # Pickup scan flow
R:<raw-qr-token>   # Return scan flow
AUTH:<drawer-1-to-3>:<order-public-uuid>  # Simulated backend approval; Wokwi feature only
```

Example test run (use the Serial Monitor, newline/CRLF enabled):

```text
D:DEMO-TOKEN-001
AUTH:2:00000000-0000-4000-8000-000000000002
```

1. Start with all three door switches in the **left** position (closed/LOW).
2. Send a `D:`, `P:` or `R:` scan line. The firmware logs the route that would receive the raw token, but does not log the token itself.
3. In Wokwi only, send a valid `AUTH:<drawer>:<uuid>` response. This is a deliberately injected fake server response; it is not cryptographic authentication and it does not call Django.
4. The LED corresponding to that drawer should turn on briefly and then turn off.
5. Move only the selected drawer switch to the **right** position (open/HIGH). The firmware should show that the selected door opened.
6. Move it back to the **left** position (closed/LOW). After the second stable reading, the firmware displays simulation complete and prints which confirmation path it would call.
7. Repeat with a fresh UUID for each new simulated physical operation.

Invalid/missing approval, an approval with drawer outside 1–3, invalid UUID, a scan without an approval, or a selected drawer that is already open must not energize a lock output. If a door does not open or does not close before the timeout, no confirmation is emitted.

### Recommended test matrix

| Test | Input/action | Expected result |
|---|---|---|
| Deposit happy path | `D:<token>` then valid `AUTH` | Only approved drawer's LED pulses; deposit confirmation route is printed after open → close. |
| Pickup happy path | `P:<token>` then valid `AUTH` | Pickup scan route and collection confirmation route are selected. |
| Return happy path | `R:<token>` then valid `AUTH` | Return scan route and return confirmation route are selected. |
| No server approval | Scan only; do not send `AUTH` | No output goes HIGH. |
| Approval without pending scan | Send `AUTH` first | Rejected; no output goes HIGH. |
| Invalid drawer / UUID | Send `AUTH:4:<uuid>` or malformed UUID | Rejected; no output goes HIGH. |
| Door starts open | Move selected switch right before `AUTH` | Rejected before the unlock pulse. |
| Door never opens | Approve, leave switch left | 60-second open timeout; no confirmation route. |
| Door never closes | Approve, move switch right, leave it right | 120-second close timeout; no confirmation route. |
| Oversized serial line | Send more than 256 bytes before newline | Line rejected; parser resets for the next command. |
| Production image check | Build without `wokwi-sim`, then send `AUTH:...` | AUTH injection is explicitly rejected; no drawer opens. |

The three happy paths and fault cases are firmware-level bench checks. They do not verify a real Django response, JWT, TLS certificate, or persistent idempotency behavior.

### Commands

From the repository root:

```bash
cd smartdrop-rs
rustup toolchain install nightly --component rust-src --target riscv32imc-unknown-none-elf
cargo build --release --features wokwi-sim --target riscv32imc-unknown-none-elf
```

Then launch the Wokwi project from the VS Code Wokwi extension, or from the CLI after installing/authenticating the Wokwi CLI:

```bash
wokwi-cli .
```

`wokwi.toml` points to the release ELF. The firmware file must exist before Wokwi starts. To lint the circuit file:

```bash
wokwi-cli lint
```

Host-side protocol tests and formatting checks:

```bash
cargo test --lib --target x86_64-unknown-linux-gnu
cargo fmt --all -- --check
```

Target build without `wokwi-sim` is fail-closed: it does not accept `AUTH:` injection and does not energize any drawer because a verified backend transport has not yet been configured.

## 8. Backend integration contract (next hardware milestone)

The project source currently defines these device operations:

| Operation | Request | Notes |
|---|---|---|
| Device login | `POST /api/token/` | Device credentials; receive JWT access/refresh pair. Keep credentials out of firmware source and logs. |
| Access refresh | `POST /api/token/refresh/` | Access token lifetime in current contract is 15 minutes; handle refresh securely. |
| Device provisioning | `POST /api/lockers/admin/stations/{locker_station_id}/device/` | Admin-only one-time provisioning; provisioned username/password must be stored securely, not committed. |
| Deposit scan | `POST /api/lockers/deposit-scan/` | Send raw QR token; backend decides the permitted drawer. |
| Pickup scan | `POST /api/lockers/pickup-scan/` | Send raw QR token; backend decides the permitted drawer. |
| Return scan | `POST /api/lockers/return-scan/` | Send raw QR token; backend decides the permitted drawer. |
| Deposit confirmation | `POST /api/orders/{public_id}/deposit/` | Only after the selected door has opened and then been confirmed closed. |
| Pickup confirmation | `POST /api/lockers/orders/{public_id}/confirm-collection/` | Only after the selected door has opened and then been confirmed closed. |
| Return confirmation | `POST /api/lockers/orders/{public_id}/confirm-return/` | Only after the selected door has opened and then been confirmed closed. |
| Heartbeat | `POST /api/lockers/device/heartbeat/` | Authenticated device heartbeat. |

Physical mutations require an `Idempotency-Key` UUID. Create one key per new physical operation and reuse that same key only when retrying that exact operation after an uncertain timeout; do not generate a fresh key for a retry and do not reuse a key for a different request. The device must validate the server command and drawer number before driving hardware.

**Live HTTP/HTTPS is intentionally not wired into this bench firmware yet.** The uploaded project contains deployment instructions but no actual public API hostname, provisioned device credentials, or trusted CA bundle for the hardware client. The current `reqwless` no-std documentation explicitly warns that `embedded-tls` certificate verification is not supported in no-std environments; therefore this project must not use `TlsVerify::None` or pretend an unverified HTTPS connection is production-safe. Configure a supported certificate-verifying TLS transport before enabling backend-driven unlock on real hardware. Until then, the default firmware remains fail-closed and the Wokwi fake approval is compiled only with `wokwi-sim`.

## 9. Known limitations / completion boundary

- Wokwi circuit: authored in `diagram.json`; needs `wokwi-cli lint` and an interactive run on the user's Wokwi installation.
- Rust code: prepared for ESP32-C3 / `no_std`; compile, clippy and Wokwi runtime have not been executed in this container because the Rust toolchain and Wokwi CLI are unavailable here.
- No live Django requests are sent by the current bench firmware.
- No real lock, QR scanner, reed switch, power supply, PCB, or enclosure has been electrically/mechanically tested.
- No hard-coded real lock pulse duration is approved. The 500 ms pulse is only a virtual LED animation.
- The physical mode selector, secure persistent credential storage, verified HTTPS transport, JWT refresh, idempotency-key generation/retry persistence, and heartbeat task remain integration work before a real locker can be enabled. The current firmware uses the ESP32-C3 UART0 pins for the bench Serial Monitor; for a final production board, document whether the QR scanner or a debug console owns that UART and move one function to another validated interface if both are required at once.
- The final BOM must be frozen only after selecting exact component part numbers and checking their manufacturer datasheets.

## 10. Safety checklist before a physical prototype

- [ ] Verify each lock's nominal voltage, maximum/pulse current, pulse duration and duty cycle from its datasheet.
- [ ] Bench-test each driver with a current-limited supply and a dummy load before connecting the solenoid.
- [ ] Confirm ESP32 GPIO never sees 5 V or a coil transient.
- [ ] Confirm flyback/surge protection and fuse ratings against the actual load.
- [ ] Confirm boot/reset state leaves every MOSFET gate LOW (external gate pulldown required; firmware initialization alone is not enough during reset).
- [ ] Confirm door-sensor open circuit is treated as open/fault.
- [ ] Confirm only a fresh, authenticated backend approval can enable a real actuator.
- [ ] Confirm no unlock occurs offline, with invalid TLS, after token expiry, or after an ambiguous API error.
- [ ] Test emergency power loss, stuck door, sensor wire break, repeated QR, duplicate request and backend timeout.
- [ ] Review enclosure, mains isolation (if mains supply is used), wiring gauge, thermal behavior and mechanical fail-secure behavior.

## 11. Official documentation checked

The design choices above were cross-checked against these vendor/project references (consult the version matching the final lock, module, and crate versions before production):

- [Espressif Rust Book](https://docs.espressif.com/projects/rust/book/) — Rust toolchain and ESP32-C3 development.
- [esp-hal 1.3 GPIO Output API](https://docs.espressif.com/projects/rust/esp-hal/main/esp32c3/esp_hal/gpio/struct.Output.html) — output initialization at an explicit `Level::Low` and GPIO output methods. The firmware manifest currently pins `esp-hal 1.2.2`, so compile against the pinned version before treating this as a build verification.
- [esp-rtos 0.4.0 setup and Embassy integration](https://docs.espressif.com/projects/rust/esp-rtos/0.4.0/esp32c3/esp_rtos/index.html) — start the RTOS with a timer group and CPU software interrupt; its Embassy integration supplies the RTOS-aware executor. Do not enable a standalone bare-metal RISC-V executor platform for the RTOS thread.
- [Wokwi project configuration](https://docs.wokwi.com/vscode/project-config) — `diagram.json`, `wokwi.toml`, Rust ELF paths and supported ESP32 ELF format.
- [Wokwi ESP32-C3-DevKitM-1](https://docs.wokwi.com/parts/board-esp32-c3-devkitm-1) — simulated ESP32-C3 board.
- [Wokwi slide switch](https://docs.wokwi.com/parts/wokwi-slide-switch) — SPDT pin behavior, initial left/right state and bounce setting.
- [Wokwi SSD1306 board](https://docs.wokwi.com/parts/board-ssd1306) — 128×64 display and default I²C address `0x3C`.
- [reqwless TLS documentation](https://docs.rs/crate/reqwless/latest/source/README.md) — no-std certificate-verification caveat that blocks using an unverified HTTPS client for physical unlock commands.

This reference list is not a substitute for checking the exact hardware component datasheets or rerunning the tests after dependency updates.

## 12. Reproducible dependency resolution

`smartdrop-rs/Cargo.lock` is included and now records the local `locker-core` and `locker-wasm` workspace crates alongside the existing firmware dependency graph. The browser WASM crate adds no third-party Rust dependencies. Because Cargo is unavailable in this editing environment, the lockfile has been updated structurally but a Cargo resolution/build could not be run here; verify it with the pinned nightly toolchain before relying on `--locked` CI builds.
