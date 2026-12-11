#![no_std]
#![no_main]
#![deny(
    clippy::mem_forget,
    reason = "mem::forget is generally not safe with esp-hal peripheral types."
)]
#![deny(clippy::large_stack_frames)]

use core::str;
use embassy_executor::Spawner;
#[cfg(feature = "wokwi-sim")]
use embassy_time::{Duration, Timer};
use embedded_graphics::{
    mono_font::{ascii::FONT_6X10, MonoTextStyle},
    pixelcolor::BinaryColor,
    prelude::*,
    text::Text,
};
#[cfg(feature = "wokwi-sim")]
use esp_hal::gpio::{Input, InputConfig, Pull};
use esp_hal::{
    clock::CpuClock,
    gpio::{Level, Output, OutputConfig},
    i2c::master::{Config as I2cConfig, I2c},
    timer::timg::TimerGroup,
    uart::{Config as UartConfig, Uart},
    Async, Blocking,
};
use panic_rtt_target as _;
use smartdrop_rs::protocol::{parse_scan_line, Operation};
use locker_core::{transition_door, DoorEvent, DoorState};
#[cfg(feature = "wokwi-sim")]
use smartdrop_rs::protocol::parse_sim_approval;
use ssd1306::{
    mode::BufferedGraphicsMode,
    prelude::{DisplayConfig, DisplayRotation, DisplaySize128x64, I2CInterface},
    I2CDisplayInterface, Ssd1306,
};

// One pulse is used only to animate the Wokwi LED that stands in for a lock.
// Do not carry this value to a real solenoid until its exact datasheet is selected.
#[cfg(feature = "wokwi-sim")]
const SIM_LOCK_PULSE_MS: u64 = 500;
#[cfg(feature = "wokwi-sim")]
const DOOR_POLL_MS: u64 = 50;
#[cfg(feature = "wokwi-sim")]
const DOOR_OPEN_TIMEOUT_MS: u64 = 60_000;
#[cfg(feature = "wokwi-sim")]
const DOOR_CLOSE_TIMEOUT_MS: u64 = 120_000;
const UART_LINE_CAPACITY: usize = 256;

// The ESP32-C3-MINI-1 is represented in Wokwi by an ESP32-C3-DevKitM-1 carrier.
// GPIO0/1/6: reed-switch inputs; GPIO3/4/5: lock-driver signals;
// GPIO7/10: OLED SDA/SCL; GPIO20/21: scanner UART0 / Wokwi Serial Monitor.
struct Drawer {
    lock_driver: Output<'static>,
    #[cfg(feature = "wokwi-sim")]
    door_sensor: Input<'static>,
}

impl Drawer {
    #[cfg(feature = "wokwi-sim")]
    fn is_closed(&mut self) -> bool {
        // esp-hal 1.2.x GPIO input accessors return bool directly.
        self.door_sensor.is_low()
    }

    #[cfg(feature = "wokwi-sim")]
    fn is_open(&mut self) -> bool {
        // esp-hal 1.2.x GPIO input accessors return bool directly.
        self.door_sensor.is_high()
    }

    fn safe_off(&mut self) {
        self.lock_driver.set_low();
    }
}

type Oled<'a> = Ssd1306<
    I2CInterface<I2c<'a, Blocking>>,
    DisplaySize128x64,
    BufferedGraphicsMode<DisplaySize128x64>,
>;

fn draw_status(display: &mut Oled<'_>, lines: &[&str]) {
    if display.clear(BinaryColor::Off).is_err() {
        return;
    }
    let style = MonoTextStyle::new(&FONT_6X10, BinaryColor::On);
    for (index, line) in lines.iter().take(4).enumerate() {
        let y = 10 + (index as i32 * 14);
        if Text::new(line, Point::new(0, y), style).draw(display).is_err() {
            return;
        }
    }
    if display.flush().is_err() {
        return;
    }
}

async fn uart_write_bytes(uart: &mut Uart<'static, Async>, mut bytes: &[u8]) -> bool {
    while !bytes.is_empty() {
        match uart.write_async(bytes).await {
            Ok(0) | Err(_) => return false,
            Ok(written) => bytes = &bytes[written..],
        }
    }
    true
}

async fn uart_write(uart: &mut Uart<'static, Async>, message: &str) {
    if !uart_write_bytes(uart, message.as_bytes()).await {
        return;
    }
    if !uart_write_bytes(uart, b"\r\n").await {
        return;
    }
    let _ = uart.flush_async().await;
}

#[cfg(feature = "wokwi-sim")]
fn drawer_mut(drawers: &mut [Drawer; 3], drawer_number: u8) -> Option<&mut Drawer> {
    drawers.get_mut(usize::from(drawer_number.checked_sub(1)?))
}

#[allow(clippy::too_many_arguments)]
#[cfg(feature = "wokwi-sim")]
async fn run_wokwi_approved_cycle(
    drawers: &mut [Drawer; 3],
    drawer_number: u8,
    operation: Operation,
    order_public_id: &str,
    uart: &mut Uart<'static, Async>,
    display: &mut Oled<'_>,
) {
    let Some(drawer) = drawer_mut(drawers, drawer_number) else {
        uart_write(uart, "DENIED: drawer number is outside the simulated 1..=3 range.").await;
        return;
    };

    // Use the same pure state transition contract that is compiled to WASM
    // for the browser Digital Twin. Hardware I/O remains in this firmware.
    if transition_door(DoorState::Closed, DoorEvent::OpenRequested) != Some(DoorState::Open) {
        uart_write(uart, "DENIED: locker-core rejected the open transition.").await;
        return;
    }

    // The door must be closed before a fresh open command is accepted.
    if !drawer.is_closed() {
        uart_write(uart, "DENIED: selected drawer is not closed; actuator remains OFF.").await;
        draw_status(display, &["DRAWER NOT CLOSED", "Actuator: OFF", "Close door first"]);
        return;
    }

    // A short LED pulse represents the MOSFET gate driving a real pulse-release
    // solenoid. The actuator is always returned LOW before waiting for the door.
    drawer.lock_driver.set_high();
    draw_status(display, &["SERVER APPROVED", "Unlock pulse", "Open drawer", "Then close it"]);
    uart_write(
        uart,
        "SIM: backend approved open_drawer; selected lock output ON (simulated pulse).",
    )
    .await;
    Timer::after(Duration::from_millis(SIM_LOCK_PULSE_MS)).await;
    drawer.safe_off();
    uart_write(uart, "SIM: lock output OFF; waiting for door-open sensor.").await;

    let mut elapsed = 0_u64;
    let mut saw_open = false;
    let mut closed_after_open = false;
    while elapsed < DOOR_OPEN_TIMEOUT_MS {
        if drawer.is_open() {
            saw_open = true;
            draw_status(display, &["DRAWER OPEN", "Remove / place item", "Close drawer to finish"]);
            uart_write(uart, "Sensor: door OPEN.").await;
            break;
        }
        Timer::after(Duration::from_millis(DOOR_POLL_MS)).await;
        elapsed += DOOR_POLL_MS;
    }

    if !saw_open {
        uart_write(uart, "TIMEOUT: door never opened; no confirmation is sent.").await;
        draw_status(display, &["OPEN TIMEOUT", "No confirmation", "Actuator: OFF"]);
        return;
    }

    elapsed = 0;
    while elapsed < DOOR_CLOSE_TIMEOUT_MS {
        if drawer.is_closed() {
            // Small settle period to reduce the chance of treating contact bounce
            // as a completed close. The switch is still read again afterward.
            Timer::after(Duration::from_millis(100)).await;
            if drawer.is_closed() {
                closed_after_open = true;
                break;
            }
        }
        Timer::after(Duration::from_millis(DOOR_POLL_MS)).await;
        elapsed += DOOR_POLL_MS;
    }

    if !closed_after_open {
        uart_write(uart, "TIMEOUT: door did not close; no confirmation is sent.").await;
        draw_status(display, &["CLOSE TIMEOUT", "No confirmation", "Check drawer"]);
        return;
    }

    let mut confirm_path = [0_u8; 112];
    let route_len = operation
        .confirmation_path(order_public_id, &mut confirm_path)
        .unwrap_or(0);
    let route = str::from_utf8(&confirm_path[..route_len]).unwrap_or("<invalid-route>");

    // This confirmation is intentionally labelled SIMULATED: there is no live
    // HTTP transport in this bench build. Production must send the POST only
    // after a debounced closed sensor and only after obtaining server approval.
    uart_write(uart, "Sensor: door CLOSED and stable.").await;
    uart_write(uart, "SIM ONLY: would POST the following confirmation endpoint:").await;
    uart_write(uart, route).await;
    uart_write(uart, "SIM ONLY: no request was sent to Django; no database state changed.").await;
    draw_status(display, &["SIMULATION COMPLETE", "Door closed", "Backend not contacted"]);
}

#[allow(
    clippy::large_stack_frames,
    reason = "Peripheral ownership and fixed buffers live for the duration of main."
)]
#[esp_rtos::main]
async fn main(spawner: Spawner) -> ! {
    rtt_target::rtt_init_defmt!();
    defmt::info!("SmartDrop ESP32-C3 firmware booting");

    // Keep the shared locker-core transition contract linked into the
    // embedded target as well as the browser WASM build.
    if transition_door(DoorState::Closed, DoorEvent::OpenRequested) != Some(DoorState::Open)
        || transition_door(DoorState::Open, DoorEvent::CloseRequested) != Some(DoorState::Closed)
    {
        panic!("shared locker-core transition contract is invalid");
    }

    let config = esp_hal::Config::default().with_cpu_clock(CpuClock::max());
    let peripherals = esp_hal::init(config);

    // Keep the generated template's reclaimed-RAM allocator setup. Embassy and
    // the future Wi-Fi/HTTP transport will need this headroom.
    esp_alloc::heap_allocator!(#[esp_hal::ram(reclaimed)] size: 66_320);
    esp_alloc::heap_allocator!(size: 64 * 1024);

    let timg0 = TimerGroup::new(peripherals.TIMG0);
    esp_rtos::start(timg0.timer0, peripherals.FROM_CPU_INTR0);
    let _ = spawner;

    // Make all lock outputs inactive before initializing any other peripherals.
    let mut drawers = [
        Drawer {
            lock_driver: Output::new(peripherals.GPIO3, Level::Low, OutputConfig::default()),
            #[cfg(feature = "wokwi-sim")]
            door_sensor: Input::new(
                peripherals.GPIO0,
                InputConfig::default().with_pull(Pull::Up),
            ),
        },
        Drawer {
            lock_driver: Output::new(peripherals.GPIO4, Level::Low, OutputConfig::default()),
            #[cfg(feature = "wokwi-sim")]
            door_sensor: Input::new(
                peripherals.GPIO1,
                InputConfig::default().with_pull(Pull::Up),
            ),
        },
        Drawer {
            lock_driver: Output::new(peripherals.GPIO5, Level::Low, OutputConfig::default()),
            #[cfg(feature = "wokwi-sim")]
            door_sensor: Input::new(
                peripherals.GPIO6,
                InputConfig::default().with_pull(Pull::Up),
            ),
        },
    ];
    for drawer in &mut drawers {
        drawer.safe_off();
    }

    let i2c = I2c::new(peripherals.I2C0, I2cConfig::default())
        .expect("I2C initialization failed")
        .with_sda(peripherals.GPIO7)
        .with_scl(peripherals.GPIO10);
    let interface = I2CDisplayInterface::new_custom_address(i2c, 0x3c);
    let mut display =
        Ssd1306::new(interface, DisplaySize128x64, DisplayRotation::Rotate0)
            .into_buffered_graphics_mode();
    if display.init().is_ok() {
        draw_status(
            &mut display,
            &["SMARTDROP", "ESP32-C3 / Rust", "3 drawer bench", "UART 115200"],
        );
    }

    // UART0 is routed to GPIO20/21 and the Wokwi Serial Monitor. For a real
    // scanner, add an adapter that combines its unchanged raw token with the
    // physical Deposit/Pickup/Return selection; the bench D/P/R prefix is not
    // part of the QR payload. Check the scanner's UART logic voltage first.
    let mut uart = Uart::new(peripherals.UART0, UartConfig::default())
        .expect("UART initialization failed")
        .with_rx(peripherals.GPIO20)
        .with_tx(peripherals.GPIO21)
        .into_async();

    uart_write(&mut uart, "SMARTDROP READY — ESP32-C3 / Embedded Rust").await;
    uart_write(&mut uart, "BENCH input: D:<token>, P:<token>, R:<token>").await;
    #[cfg(feature = "wokwi-sim")]
    uart_write(&mut uart, "WOKWI SIM ONLY: after a scan, inject AUTH:<1..3>:<order UUID>.").await;
    #[cfg(not(feature = "wokwi-sim"))]
    uart_write(
        &mut uart,
        "FAIL-CLOSED BUILD: no live backend transport; no drawer can be authorized.",
    )
    .await;

    let mut rx_chunk = [0_u8; 64];
    let mut line = [0_u8; UART_LINE_CAPACITY];
    let mut line_len = 0_usize;
    let mut line_overflow = false;
    #[cfg(feature = "wokwi-sim")]
    let mut pending_operation: Option<Operation> = None;

    loop {
        let read = match uart.read_async(&mut rx_chunk).await {
            Ok(count) => count,
            Err(_) => {
                uart_write(&mut uart, "UART read error; all lock outputs remain inactive.").await;
                for drawer in &mut drawers {
                    drawer.safe_off();
                }
                continue;
            }
        };

        for byte in rx_chunk.iter().take(read).copied() {
            if byte != b'\n' {
                if line_len < line.len() {
                    line[line_len] = byte;
                    line_len += 1;
                } else {
                    line_overflow = true;
                }
                continue;
            }

            if line_overflow {
                uart_write(&mut uart, "REJECTED: serial line too long.").await;
                line_len = 0;
                line_overflow = false;
                continue;
            }

            let command = str::from_utf8(&line[..line_len])
                .unwrap_or("")
                .trim_end_matches('\r');
            line_len = 0;
            if command.is_empty() {
                continue;
            }

            if let Some(scan) = parse_scan_line(command) {
                #[cfg(feature = "wokwi-sim")]
                {
                    pending_operation = Some(scan.operation);
                }
                uart_write(&mut uart, "QR input received; raw token is not logged.").await;
                match scan.operation {
                    Operation::Deposit => {
                        uart_write(
                            &mut uart,
                            "Backend route: POST /api/lockers/deposit-scan/",
                        )
                        .await;
                    }
                    Operation::Pickup => {
                        uart_write(
                            &mut uart,
                            "Backend route: POST /api/lockers/pickup-scan/",
                        )
                        .await;
                    }
                    Operation::Return => {
                        uart_write(
                            &mut uart,
                            "Backend route: POST /api/lockers/return-scan/",
                        )
                        .await;
                    }
                }
                #[cfg(feature = "wokwi-sim")]
                uart_write(
                    &mut uart,
                    "WOKWI ONLY: simulate a server-approved response with AUTH:<drawer>:<uuid>.",
                )
                .await;
                #[cfg(not(feature = "wokwi-sim"))]
                uart_write(
                    &mut uart,
                    "DENIED: Backend transport is not configured; fail-closed, no drawer opened.",
                )
                .await;
                draw_status(
                    &mut display,
                    &["QR RECEIVED", "Waiting for server", "No local QR decision"],
                );
                continue;
            }

            #[cfg(feature = "wokwi-sim")]
            {
                if let Some(approval) = parse_sim_approval(command) {
                    if let Some(operation) = pending_operation.take() {
                        run_wokwi_approved_cycle(
                            &mut drawers,
                            approval.drawer_number,
                            operation,
                            approval.order_public_id,
                            &mut uart,
                            &mut display,
                        )
                        .await;
                    } else {
                        uart_write(
                            &mut uart,
                            "REJECTED: simulated approval arrived without a pending QR scan.",
                        )
                        .await;
                    }
                    continue;
                }
            }

            #[cfg(not(feature = "wokwi-sim"))]
            if command.starts_with("AUTH:") {
                uart_write(
                    &mut uart,
                    "REJECTED: AUTH injection is disabled in physical firmware.",
                )
                .await;
                continue;
            }

            uart_write(&mut uart, "Unknown command. Use D:<token>, P:<token>, or R:<token>.").await;
        }
    }
}
