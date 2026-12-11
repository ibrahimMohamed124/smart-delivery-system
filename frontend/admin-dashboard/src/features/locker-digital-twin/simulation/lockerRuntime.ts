/**
 * Browser-only SmartDrop locker runtime.
 * The decision rules mirror smartdrop-rs/crates/locker-core. When the raw
 * Rust/WASM module is present under /wasm/locker_core.wasm it is used for the
 * state-transition decisions; otherwise this equivalent TypeScript adapter
 * keeps the simulator fully usable without a Rust toolchain.
 */

export type DoorState = "closed" | "open" | "fault";
export type ParcelState = "empty" | "occupied";
export type LockerOperation = "deposit" | "pickup" | "return";
export type RuntimeMode = "rust-wasm" | "typescript-fallback";
export type DoorAction = "open" | "close";
export type ParcelAction = "place" | "remove";

export interface HardwareDrawerProfile {
  number: 1 | 2 | 3;
  lockGpio: 3 | 4 | 5;
  sensorGpio: 0 | 1 | 6;
  closedLevel: 0 | 1;
  lockActiveLevel: 0 | 1;
}

export interface HardwareProfile {
  schemaVersion: number;
  product: string;
  profile: string;
  notice: string;
  controller: { id: string; model: string; module: string; processor: string; pins: Record<string, number> };
  drawers: HardwareDrawerProfile[];
}

export interface DrawerRuntimeState {
  number: 1 | 2 | 3;
  lockGpio: 3 | 4 | 5;
  sensorGpio: 0 | 1 | 6;
  door: DoorState;
  parcel: ParcelState;
  lockActive: boolean;
  sensorRaw: 0 | 1;
  parcelLabel: string | null;
}

export interface RuntimeEvent {
  id: string;
  at: string;
  kind: "system" | "gpio" | "sensor" | "door" | "parcel" | "backend" | "warning";
  message: string;
  drawer?: number;
}

interface LockerWasmExports extends WebAssembly.Exports {
  transition_door: (current: number, event: number) => number;
  can_change_parcel: (door: number, parcel: number, action: number) => number;
}

let wasmExports: LockerWasmExports | null = null;

export async function initializeLockerRuntime(): Promise<RuntimeMode> {
  try {
    const response = await fetch("/wasm/locker_core.wasm", { cache: "no-store" });
    if (!response.ok) return "typescript-fallback";

    let instance: WebAssembly.Instance;
    try {
      ({ instance } = await WebAssembly.instantiateStreaming(response, {}));
    } catch {
      const fallbackResponse = await fetch("/wasm/locker_core.wasm", { cache: "no-store" });
      ({ instance } = await WebAssembly.instantiate(await fallbackResponse.arrayBuffer(), {}));
    }

    const exports = instance.exports as LockerWasmExports;
    if (typeof exports.transition_door !== "function" || typeof exports.can_change_parcel !== "function") {
      return "typescript-fallback";
    }
    wasmExports = exports;
    return "rust-wasm";
  } catch {
    return "typescript-fallback";
  }
}

const doorToCode: Record<DoorState, number> = { closed: 0, open: 1, fault: 2 };
const codeToDoor: Record<number, DoorState> = { 0: "closed", 1: "open", 2: "fault" };
const parcelToCode: Record<ParcelState, number> = { empty: 0, occupied: 1 };

export function transitionDoor(current: DoorState, action: DoorAction): DoorState | null {
  const currentCode = doorToCode[current];
  const eventCode = action === "open" ? 0 : 1;
  if (wasmExports) {
    const result = wasmExports.transition_door(currentCode, eventCode);
    return result === 255 ? null : codeToDoor[result] ?? null;
  }
  if (current === "fault") return null;
  if (action === "open" && current === "closed") return "open";
  if (action === "close" && current === "open") return "closed";
  return null;
}

export function canChangeParcel(door: DoorState, parcel: ParcelState, action: ParcelAction): boolean {
  if (wasmExports) {
    return wasmExports.can_change_parcel(doorToCode[door], parcelToCode[parcel], action === "place" ? 0 : 1) === 1;
  }
  return door === "open" && (action === "place" ? parcel === "empty" : parcel === "occupied");
}

export async function loadHardwareProfile(): Promise<HardwareProfile | null> {
  try {
    const response = await fetch("/hardware/smartdrop-v1.json", { cache: "no-store" });
    if (!response.ok) return null;
    const profile = await response.json() as HardwareProfile;
    if (!Array.isArray(profile.drawers) || profile.drawers.length !== 3) return null;
    return profile;
  } catch {
    return null;
  }
}

export function createInitialDrawers(profile?: HardwareProfile | null): DrawerRuntimeState[] {
  const mapping = profile?.drawers ?? [
    { number: 1 as const, lockGpio: 3 as const, sensorGpio: 0 as const, closedLevel: 0 as const, lockActiveLevel: 1 as const },
    { number: 2 as const, lockGpio: 4 as const, sensorGpio: 1 as const, closedLevel: 0 as const, lockActiveLevel: 1 as const },
    { number: 3 as const, lockGpio: 5 as const, sensorGpio: 6 as const, closedLevel: 0 as const, lockActiveLevel: 1 as const },
  ];
  return [
    {
      number: mapping[0].number,
      lockGpio: mapping[0].lockGpio,
      sensorGpio: mapping[0].sensorGpio,
      door: "closed",
      parcel: "occupied",
      lockActive: false,
      sensorRaw: 0,
      parcelLabel: "SD-BOX-001",
    },
    {
      number: mapping[1].number,
      lockGpio: mapping[1].lockGpio,
      sensorGpio: mapping[1].sensorGpio,
      door: "closed",
      parcel: "empty",
      lockActive: false,
      sensorRaw: 0,
      parcelLabel: null,
    },
    {
      number: mapping[2].number,
      lockGpio: mapping[2].lockGpio,
      sensorGpio: mapping[2].sensorGpio,
      door: "closed",
      parcel: "empty",
      lockActive: false,
      sensorRaw: 0,
      parcelLabel: null,
    },
  ];
}

export function createRuntimeEvent(
  kind: RuntimeEvent["kind"],
  message: string,
  drawer?: number,
): RuntimeEvent {
  return {
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    at: new Date().toISOString(),
    kind,
    message,
    drawer,
  };
}
