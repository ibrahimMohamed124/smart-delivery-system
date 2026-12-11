import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Box,
  Cable,
  Camera,
  CheckCircle2,
  ChevronRight,
  CircuitBoard,
  Cpu,
  DoorClosed,
  DoorOpen,
  Eye,
  EyeOff,
  Layers3,
  LockKeyhole,
  PackageCheck,
  PackagePlus,
  RadioTower,
  RotateCcw,
  ScanLine,
  Server,
  ShieldCheck,
  Sparkles,
  Wifi,
  X,
} from "lucide-react";

import { useAuth } from "../auth/AuthProvider";
import {
  simulateCollectionClose,
  simulateCustomerPickupQrScan,
  simulateCourierQrScan,
  simulateDrawerClose,
  type SimulatedDepositCommand,
  type SimulatedDepositResult,
} from "../api/lockers";
import { useLocale } from "../i18n/LocaleProvider";
import { LockerScene, type ComponentId, type SceneMode } from "../features/locker-digital-twin/scene/LockerScene";
import {
  canChangeParcel,
  createInitialDrawers,
  createRuntimeEvent,
  initializeLockerRuntime,
  loadHardwareProfile,
  transitionDoor,
  type DrawerRuntimeState,
  type LockerOperation,
  type RuntimeEvent,
  type RuntimeMode,
} from "../features/locker-digital-twin/simulation/lockerRuntime";
import "../styles/digital-twin.css";

const COMPONENTS: { id: ComponentId; name: string; category: string; description: string; pins: string; purpose: string }[] = [
  { id: "cabinet", name: "Cabinet & Door Assemblies", category: "Mechanical", description: "Three-compartment steel locker concept", pins: "3 hinged doors · 3 independent compartments", purpose: "The cabinet is a representative prototype enclosure. Final dimensions, sheet thickness, hinge geometry and lock mounts must come from the mechanical design." },
  { id: "esp32", name: "ESP32-C3 DevKitM-1", category: "Controller", description: "Main embedded controller", pins: "GPIO 3 / 4 / 5 · GPIO 0 / 1 / 6", purpose: "Runs the locker state machine, reads door sensors and drives the lock-driver outputs." },
  { id: "oled", name: "SSD1306 OLED", category: "Display", description: "128 × 64 I²C display", pins: "SDA GPIO 7 · SCL GPIO 10", purpose: "Shows the locker welcome screen, scan prompts and operation status." },
  { id: "qr-scanner", name: "QR Scanner Module", category: "Input", description: "UART barcode / QR reader", pins: "RX GPIO 20 · TX GPIO 21", purpose: "Reads the one-time courier or customer token. The browser demo accepts a pasted token for the backend workflow." },
  { id: "mosfet-driver", name: "MOSFET Driver Board", category: "Power driver", description: "Three low-side driver channels", pins: "IN1 GPIO 3 · IN2 GPIO 4 · IN3 GPIO 5", purpose: "Switches the higher-current solenoid circuit. The MCU pin never drives a solenoid directly." },
  { id: "solenoid-1", name: "Solenoid Lock · Drawer 1", category: "Actuator", description: "12 V latch actuator", pins: "Driver input GPIO 3", purpose: "Releases the first compartment latch for a short, controlled pulse." },
  { id: "solenoid-2", name: "Solenoid Lock · Drawer 2", category: "Actuator", description: "12 V latch actuator", pins: "Driver input GPIO 4", purpose: "Releases the second compartment latch for a short, controlled pulse." },
  { id: "solenoid-3", name: "Solenoid Lock · Drawer 3", category: "Actuator", description: "12 V latch actuator", pins: "Driver input GPIO 5", purpose: "Releases the third compartment latch for a short, controlled pulse." },
  { id: "reed-1", name: "Door Reed Sensor · 1", category: "Sensor", description: "Magnetic contact sensor", pins: "GPIO 0 · Pull-up", purpose: "Detects whether Drawer 1 is physically closed. LOW is the closed signal in the current hardware notes." },
  { id: "reed-2", name: "Door Reed Sensor · 2", category: "Sensor", description: "Magnetic contact sensor", pins: "GPIO 1 · Pull-up", purpose: "Detects whether Drawer 2 is physically closed. LOW is the closed signal in the current hardware notes." },
  { id: "reed-3", name: "Door Reed Sensor · 3", category: "Sensor", description: "Magnetic contact sensor", pins: "GPIO 6 · Pull-up", purpose: "Detects whether Drawer 3 is physically closed. LOW is the closed signal in the current hardware notes." },
  { id: "power-supply", name: "12 V DC Power Supply", category: "Power", description: "Actuator power rail", pins: "12 V DC · Common ground", purpose: "Supplies the higher-current lock circuit. Exact supply sizing must follow the selected lock datasheet." },
  { id: "buck-converter", name: "DC-DC Buck Converter", category: "Power", description: "12 V to regulated low-voltage rail", pins: "VIN 12 V · VOUT per board design", purpose: "Provides a regulated logic supply. Final output voltage and current rating must match the ESP32 board and peripherals." },
  { id: "flyback-diodes", name: "Flyback Suppression Diodes × 3", category: "Protection", description: "Inductive-load transient suppression", pins: "One diode across each lock coil", purpose: "Limits the inductive voltage transient when a solenoid coil is switched off. Final part rating and topology must match the selected actuator and driver." },
  { id: "gate-resistors", name: "Gate Resistors / Pulldowns", category: "Protection", description: "MOSFET input conditioning", pins: "Series gate resistor + gate-to-ground pulldown per channel", purpose: "Controls gate edges and keeps each MOSFET off during reset or an undefined GPIO state. Values must be reviewed against the chosen driver design." },
];

function detailFor(id: ComponentId) {
  return COMPONENTS.find((component) => component.id === id) ?? COMPONENTS[0];
}

function drawerLabel(drawer: DrawerRuntimeState) {
  if (drawer.door === "fault") return "FAULT";
  return drawer.door === "open" ? "OPEN" : "CLOSED";
}

export function DigitalTwinPage() {
  const { t } = useLocale();
  const { tokens } = useAuth();
  const [drawers, setDrawers] = useState<DrawerRuntimeState[]>(() => createInitialDrawers());
  const [selectedDrawer, setSelectedDrawer] = useState(1);
  const [selectedComponent, setSelectedComponent] = useState<ComponentId>("esp32");
  const [sceneMode, setSceneMode] = useState<SceneMode>("assembled");
  const [showWiring, setShowWiring] = useState(true);
  const [operation, setOperation] = useState<LockerOperation>("deposit");
  const [activeOperation, setActiveOperation] = useState<LockerOperation | null>(null);
  const [runtimeMode, setRuntimeMode] = useState<RuntimeMode>("typescript-fallback");
  const [events, setEvents] = useState<RuntimeEvent[]>([
    createRuntimeEvent("system", "Browser digital-twin runtime initialized."),
    createRuntimeEvent("system", "Virtual GPIO map loaded: 3 lock outputs and 3 door inputs."),
  ]);
  const [error, setError] = useState<string | null>(null);
  const [backendMode, setBackendMode] = useState<"deposit" | "pickup">("deposit");
  const [backendToken, setBackendToken] = useState("");
  const [backendBusy, setBackendBusy] = useState(false);
  const [backendCommand, setBackendCommand] = useState<SimulatedDepositCommand | null>(null);
  const [backendResult, setBackendResult] = useState<SimulatedDepositResult | null>(null);
  const [backendError, setBackendError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);

  const selectedDrawerState = drawers.find((drawer) => drawer.number === selectedDrawer) ?? drawers[0];
  const selectedDetails = detailFor(selectedComponent);
  const componentStatus = useMemo(() => {
    if (selectedComponent.startsWith("solenoid")) {
      const number = Number(selectedComponent.split("-").at(-1));
      const drawer = drawers.find((item) => item.number === number);
      return drawer?.lockActive ? "PULSE ACTIVE" : "STANDBY";
    }
    if (selectedComponent.startsWith("reed")) {
      const number = Number(selectedComponent.split("-").at(-1));
      const drawer = drawers.find((item) => item.number === number);
      return drawer?.door === "fault" ? "SENSOR FAULT" : drawer?.door === "open" ? "CONTACT OPEN" : "CONTACT CLOSED";
    }
    if (selectedComponent === "esp32") return "VIRTUAL MCU ONLINE";
    return "SIMULATED / READY";
  }, [drawers, selectedComponent]);

  useEffect(() => {
    let active = true;
    void Promise.all([initializeLockerRuntime(), loadHardwareProfile()]).then(([mode, profile]) => {
      if (!active) return;
      setRuntimeMode(mode);
      if (profile) {
        setDrawers(createInitialDrawers(profile));
        setEvents((current) => [createRuntimeEvent("system", `Hardware profile loaded: ${profile.controller.model}.`), ...current].slice(0, 24));
      } else {
        setEvents((current) => [createRuntimeEvent("warning", "Hardware profile could not be loaded; built-in three-drawer pin map is active."), ...current].slice(0, 24));
      }
      setEvents((current) => [
        createRuntimeEvent("system", mode === "rust-wasm"
          ? "Rust locker-core WASM loaded successfully."
          : "Rust WASM not found; using the matching TypeScript browser adapter."),
        ...current,
      ].slice(0, 24));
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!scanning) return;
    let active = true;
    let stopScanner: (() => void) | undefined;
    let stream: MediaStream | null = null;
    const stopCamera = () => {
      stopScanner?.();
      stopScanner = undefined;
      stream?.getTracks().forEach((track) => track.stop());
      stream = null;
    };
    const initializeScanner = async () => {
      try {
        if (!videoRef.current) throw new Error("Camera preview could not be started.");
        const { BrowserQRCodeReader } = await import("@zxing/browser");
        const reader = new BrowserQRCodeReader();
        const controls = await reader.decodeFromVideoDevice(undefined, videoRef.current, (result) => {
          const value = result?.getText().trim();
          if (!active || !value) return;
          active = false;
          setBackendToken(value);
          setScanning(false);
          stopCamera();
          void authorizeBackendToken(value);
        });
        stopScanner = () => controls.stop();
        stream = videoRef.current?.srcObject instanceof MediaStream ? videoRef.current.srcObject : null;
        if (!active) stopCamera();
      } catch (caught) {
        if (active) {
          const message = caught instanceof Error ? caught.message : "Could not access the camera.";
          setBackendError(message.includes("Permission") || message.includes("NotAllowed")
            ? "Camera access was blocked. Allow camera access for this site, then try again."
            : message);
          setScanning(false);
        }
        stopCamera();
      }
    };
    void initializeScanner();
    return () => {
      active = false;
      stopCamera();
    };
  }, [scanning]);

  const addEvent = useCallback((kind: RuntimeEvent["kind"], message: string, drawer?: number) => {
    setEvents((current) => [createRuntimeEvent(kind, message, drawer), ...current].slice(0, 24));
  }, []);

  const updateDrawer = useCallback((drawerNumber: number, updater: (drawer: DrawerRuntimeState) => DrawerRuntimeState) => {
    setDrawers((current) => current.map((drawer) => drawer.number === drawerNumber ? updater(drawer) : drawer));
  }, []);

  const openDrawer = useCallback((drawerNumber: number, nextOperation: LockerOperation, source: "browser" | "backend" = "browser") => {
    const drawer = drawers.find((item) => item.number === drawerNumber);
    if (!drawer) return;
    const nextDoor = transitionDoor(drawer.door, "open");
    if (!nextDoor) {
      setError(`Drawer ${drawerNumber} cannot open from ${drawer.door}.`);
      addEvent("warning", `Open command rejected: Drawer ${drawerNumber} is not closed.`, drawerNumber);
      return;
    }
    setError(null);
    setSelectedDrawer(drawerNumber);
    setActiveOperation(nextOperation);
    updateDrawer(drawerNumber, (current) => ({
      ...current,
      door: nextDoor,
      lockActive: true,
      sensorRaw: 1,
    }));
    addEvent("backend", source === "backend" ? `Backend approved ${nextOperation} for Drawer ${drawerNumber}.` : `Local ${nextOperation} simulation started for Drawer ${drawerNumber}.`, drawerNumber);
    addEvent("gpio", `GPIO${drawer.lockGpio} HIGH · lock driver pulse active.`, drawerNumber);
    addEvent("sensor", `GPIO${drawer.sensorGpio} HIGH · door contact reports OPEN.`, drawerNumber);
    window.setTimeout(() => {
      updateDrawer(drawerNumber, (current) => ({ ...current, lockActive: false }));
      addEvent("gpio", `GPIO${drawer.lockGpio} LOW · lock driver pulse ended.`, drawerNumber);
    }, 520);
  }, [addEvent, drawers, updateDrawer]);

  function handleParcelDropped(drawerNumber: number, position: [number, number, number]): boolean {
    const drawer = drawers.find((item) => item.number === drawerNumber);
    if (!drawer || !activeOperation || drawer.door !== "open") return false;
    const expectedY = drawerNumber === 1 ? 1.55 : drawerNumber === 2 ? 0 : -1.55;
    const droppedInside = position[0] >= -1.75 && position[0] <= 0.62
      && Math.abs(position[1] - expectedY) <= 0.5
      && position[2] >= -0.55 && position[2] <= 0.72;

    if ((activeOperation === "deposit" || activeOperation === "return") && drawer.parcel === "empty" && droppedInside) {
      if (!canChangeParcel("open", "empty", "place")) return false;
      updateDrawer(drawerNumber, (current) => ({ ...current, parcel: "occupied", parcelLabel: `LOCAL-PARCEL-00${drawerNumber}` }));
      addEvent("parcel", `Parcel dropped into Drawer ${drawerNumber}.`, drawerNumber);
      return true;
    }
    if (activeOperation === "pickup" && drawer.parcel === "occupied" && !droppedInside) {
      if (!canChangeParcel("open", "occupied", "remove")) return false;
      updateDrawer(drawerNumber, (current) => ({ ...current, parcel: "empty", parcelLabel: null }));
      addEvent("parcel", `Parcel dragged out of Drawer ${drawerNumber}.`, drawerNumber);
      return true;
    }
    addEvent("warning", `Parcel drop did not complete the ${activeOperation} action for Drawer ${drawerNumber}.`, drawerNumber);
    return false;
  }

  function beginLocalOperation() {
    setError(null);
    const drawer = drawers.find((item) => item.number === selectedDrawer);
    if (!drawer) return;
    if (drawer.door !== "closed") {
      setError("Close the selected drawer before starting another operation.");
      return;
    }
    if ((operation === "deposit" || operation === "return") && drawer.parcel === "occupied") {
      setError("Choose an empty drawer for a deposit or return.");
      return;
    }
    if (operation === "pickup" && drawer.parcel !== "occupied") {
      setError("Choose a drawer that contains a parcel for pickup.");
      return;
    }
    openDrawer(selectedDrawer, operation);
  }

  function changeParcel(action: "place" | "remove") {
    const drawer = drawers.find((item) => item.number === selectedDrawer);
    if (!drawer || !activeOperation) return;
    const allowed = canChangeParcel(drawer.door, drawer.parcel, action);
    if (!allowed) {
      setError(action === "place"
        ? "The door must be open and the compartment empty before placing a parcel."
        : "The door must be open and the compartment occupied before removing a parcel.");
      addEvent("warning", `Parcel ${action} rejected by locker-core state rules.`, selectedDrawer);
      return;
    }
    updateDrawer(selectedDrawer, (current) => ({
      ...current,
      parcel: action === "place" ? "occupied" : "empty",
      parcelLabel: action === "place" ? `LOCAL-PARCEL-00${selectedDrawer}` : null,
    }));
    addEvent("parcel", action === "place" ? `Parcel placed in Drawer ${selectedDrawer}.` : `Parcel removed from Drawer ${selectedDrawer}.`, selectedDrawer);
    setError(null);
  }

  async function confirmPendingBackend() {
    if (!backendCommand || !tokens?.access) return;
    setBackendBusy(true);
    setBackendError(null);
    try {
      const result = backendMode === "deposit"
        ? await simulateDrawerClose(tokens.access, backendCommand.order_public_id)
        : await simulateCollectionClose(tokens.access, backendCommand.order_public_id);
      setBackendResult(result);
      setBackendCommand(null);
      addEvent("backend", `Backend confirmed ${backendMode} · order ${result.order_public_id.slice(0, 8)} · ${result.status}.`, result.drawer_number);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Backend confirmation failed.";
      setBackendError(message);
      addEvent("warning", `Drawer closed in the browser, but backend confirmation failed: ${message}`, backendCommand.drawer_number);
    } finally {
      setBackendBusy(false);
    }
  }

  async function closeActiveDrawer() {
    const drawer = drawers.find((item) => item.number === selectedDrawer);
    if (!drawer || !activeOperation) return;
    const expectedParcel = activeOperation === "pickup" ? "empty" : "occupied";
    if (drawer.parcel !== expectedParcel) {
      setError(activeOperation === "pickup"
        ? "Remove the parcel before closing the drawer."
        : "Place the parcel before closing the drawer.");
      return;
    }
    const nextDoor = transitionDoor(drawer.door, "close");
    if (!nextDoor) {
      setError("The drawer cannot close from its current state.");
      return;
    }

    updateDrawer(selectedDrawer, (current) => ({ ...current, door: nextDoor, lockActive: false, sensorRaw: 0 }));
    addEvent("sensor", `GPIO${drawer.sensorGpio} LOW · door contact reports CLOSED.`, selectedDrawer);
    addEvent("door", `Drawer ${selectedDrawer} closed and sensor state stabilized.`, selectedDrawer);
    setActiveOperation(null);
    setError(null);

    if (backendCommand) {
      addEvent("system", "Door closure received; sending the authorized confirmation to Django.", selectedDrawer);
      await confirmPendingBackend();
    } else {
      addEvent("system", `Local ${activeOperation} workflow completed. No backend order was changed.`, selectedDrawer);
    }
  }

  async function authorizeBackendToken(value: string) {
    if (activeOperation || backendCommand) {
      setBackendError("Finish the accepted drawer operation before starting another backend workflow.");
      return;
    }
    if (!tokens?.access || !value.trim()) {
      setBackendError("Sign in and provide a one-time QR token first.");
      return;
    }
    setBackendBusy(true);
    setBackendError(null);
    setBackendResult(null);
    try {
      const command = backendMode === "deposit"
        ? await simulateCourierQrScan(tokens.access, value.trim())
        : await simulateCustomerPickupQrScan(tokens.access, value.trim());
      const backendOperation: LockerOperation = backendMode;
      const assigned = drawers.find((drawer) => drawer.number === command.drawer_number);
      if (!assigned) throw new Error(`The backend assigned unknown drawer ${command.drawer_number}.`);
      if (assigned.door !== "closed") throw new Error(`Drawer ${command.drawer_number} is not closed in the browser model.`);
      updateDrawer(command.drawer_number, (current) => ({
        ...current,
        parcel: backendMode === "pickup" ? "occupied" : "empty",
        parcelLabel: backendMode === "pickup" ? `ORDER-${command.order_public_id.slice(0, 8)}` : null,
      }));
      setBackendCommand(command);
      setBackendToken("");
      addEvent("backend", `QR authorized by Django. Order ${command.order_public_id.slice(0, 8)} assigned to Drawer ${command.drawer_number}.`, command.drawer_number);
      openDrawer(command.drawer_number, backendOperation, "backend");
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "QR authorization failed.";
      setBackendError(message);
      addEvent("warning", `Backend QR authorization failed: ${message}`);
    } finally {
      setBackendBusy(false);
    }
  }

  async function scanBackendToken(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await authorizeBackendToken(backendToken);
  }

  function injectSensorFault() {
    if (activeOperation || backendCommand || backendBusy) return;
    updateDrawer(selectedDrawer, (current) => ({
      ...current,
      door: "fault",
      lockActive: false,
      sensorRaw: 1,
    }));
    addEvent("warning", `Door sensor fault injected for Drawer ${selectedDrawer}; open commands are now rejected.`, selectedDrawer);
  }

  function clearSensorFault() {
    if (activeOperation || backendCommand || backendBusy) return;
    updateDrawer(selectedDrawer, (current) => ({
      ...current,
      door: "closed",
      lockActive: false,
      sensorRaw: 0,
    }));
    addEvent("sensor", `Door sensor fault cleared for Drawer ${selectedDrawer}; virtual input returned to CLOSED.`, selectedDrawer);
  }

  function resetBrowserSimulation() {
    if (backendCommand || backendBusy) return;
    setDrawers(createInitialDrawers());
    setSelectedDrawer(1);
    setActiveOperation(null);
    setBackendCommand(null);
    setBackendResult(null);
    setError(null);
    setBackendError(null);
    addEvent("system", "Browser simulation reset to the three-drawer demo state.");
  }

  const occupiedCount = drawers.filter((drawer) => drawer.parcel === "occupied").length;
  const openCount = drawers.filter((drawer) => drawer.door === "open").length;
  const activeComponent = selectedComponent.startsWith("solenoid")
    ? drawers.find((drawer) => drawer.number === Number(selectedComponent.split("-").at(-1)))?.lockActive
    : selectedComponent.startsWith("reed")
      ? drawers.find((drawer) => drawer.number === Number(selectedComponent.split("-").at(-1)))?.door === "open"
      : false;

  return (
    <div className="digital-twin-page">
      <div className="dashboard-intro digital-twin-intro">
        <div>
          <p className="eyebrow">{t("Embedded systems / Browser simulation")}</p>
          <h1 className="page-title">{t("SmartDrop Digital Twin")}</h1>
          <p className="page-description">{t("Explore the locker, inspect every electronic assembly, and run the shared locker state rules entirely in your browser.")}</p>
        </div>
        <div className="dt-intro-status">
          <span className="dt-live-dot" />
          <span>{t("BROWSER SIMULATION")}</span>
          <span className="dt-status-divider" />
          <span>{runtimeMode === "rust-wasm" ? "RUST / WASM" : "LOCAL RUNTIME"}</span>
        </div>
      </div>

      <div className="dt-notice">
        <ShieldCheck size={17} />
        <div>
          <strong>{t("Browser-only hardware twin")}</strong>
          <span>{t("Doors, GPIO signals, sensors and actuators are virtual in this mode. Django QR authorization and order confirmations remain real backend calls when you use the backend workflow below.")}</span>
        </div>
      </div>

      <div className="dt-stat-grid">
        <div className="dt-stat-card"><span className="dt-stat-icon blue"><Layers3 size={17} /></span><div><strong>03</strong><small>{t("Virtual drawers")}</small></div></div>
        <div className="dt-stat-card"><span className="dt-stat-icon amber"><DoorOpen size={17} /></span><div><strong>{openCount}</strong><small>{t("Doors open")}</small></div></div>
        <div className="dt-stat-card"><span className="dt-stat-icon green"><PackageCheck size={17} /></span><div><strong>{occupiedCount}/3</strong><small>{t("Parcels inside")}</small></div></div>
        <div className="dt-stat-card"><span className="dt-stat-icon violet"><Cpu size={17} /></span><div><strong>{runtimeMode === "rust-wasm" ? "WASM" : "TS"}</strong><small>{t("Locker core")}</small></div></div>
      </div>

      <section className="dt-workspace">
        <div className="dt-viewer-column">
          <div className="dt-viewer-toolbar">
            <div className="dt-mode-switch" role="group" aria-label={t("3D assembly view")}>
              {([
                ["assembled", "Assembled"],
                ["cutaway", "Cutaway"],
                ["exploded", "Exploded"],
              ] as const).map(([value, label]) => (
                <button key={value} type="button" className={sceneMode === value ? "active" : ""} onClick={() => setSceneMode(value)}>
                  {label === "Assembled" ? <Box size={14} /> : label === "Cutaway" ? <Eye size={14} /> : <Layers3 size={14} />}
                  {t(label)}
                </button>
              ))}
            </div>
            <div className="dt-viewer-actions">
              <button type="button" className={showWiring ? "active" : ""} onClick={() => setShowWiring((value) => !value)} title={t("Toggle wiring")}>{showWiring ? <Cable size={15} /> : <EyeOff size={15} />}<span>{t("Wiring")}</span></button>
              <button type="button" onClick={resetBrowserSimulation} title={t("Reset browser simulation")} disabled={Boolean(backendCommand) || backendBusy}><RotateCcw size={15} /><span>{t("Reset")}</span></button>
            </div>
          </div>

          <div className="dt-scene-shell">
            <div className="dt-scene-hint"><span className="dt-hint-dot" />{t("Drag to orbit · Scroll to zoom · Select a component")}</div>
            <LockerScene
              drawers={drawers}
              selectedDrawer={selectedDrawer}
              selectedComponent={selectedComponent}
              mode={sceneMode}
              showWiring={showWiring}
              activeOperation={activeOperation}
              onSelectDrawer={(number) => setSelectedDrawer(number)}
              onSelectComponent={setSelectedComponent}
              onParcelDropped={handleParcelDropped}
            />
            <div className="dt-scene-legend">
              <span><i className="wire-red" />{t("Lock outputs")}</span>
              <span><i className="wire-green" />{t("Sensor inputs")}</span>
              <span><i className="wire-blue" />{t("Logic / signal")}</span>
            </div>
          </div>

          <div className="dt-drawer-selector">
            <div className="dt-subheading"><div><strong>{t("Compartment status")}</strong><small>{t("Select a drawer to inspect and operate it")}</small></div><span>{drawers.length} {t("drawers")}</span></div>
            <div className="dt-drawer-cards">
              {drawers.map((drawer) => (
                <button key={drawer.number} type="button" className={`dt-drawer-card ${selectedDrawer === drawer.number ? "selected" : ""}`} onClick={() => setSelectedDrawer(drawer.number)} disabled={Boolean(activeOperation)}>
                  <span className="dt-drawer-card-top"><strong>DR-{String(drawer.number).padStart(2, "0")}</strong><span className={`dt-door-state ${drawer.door}`}>{drawerLabel(drawer)}</span></span>
                  <span className="dt-drawer-mini"><span className={drawer.parcel === "occupied" ? "filled" : "empty"}>{drawer.parcel === "occupied" ? <Box size={17} /> : <PackagePlus size={17} />}</span><span>{drawer.parcel === "occupied" ? t("Parcel stored") : t("Compartment empty")}</span></span>
                  <span className="dt-drawer-card-foot"><small>LOCK GPIO {drawer.lockGpio}</small><small>SENSOR GPIO {drawer.sensorGpio}</small></span>
                </button>
              ))}
            </div>
          </div>

          <div className="dt-operation-panel">
            <div className="dt-subheading"><div><strong>{t("Browser operation controls")}</strong><small>{t("Run a complete deposit, pickup or return cycle")}</small></div><span className="dt-local-tag">LOCAL ONLY</span></div>
            <div className="dt-operation-controls">
              <label className="dt-select-wrap"><span>{t("Operation")}</span><select value={operation} onChange={(event) => setOperation(event.target.value as LockerOperation)} disabled={Boolean(activeOperation)}><option value="deposit">{t("Deposit parcel")}</option><option value="pickup">{t("Customer pickup")}</option><option value="return">{t("Return parcel")}</option></select></label>
              {!activeOperation ? (
                <button className="dt-primary-action" type="button" onClick={beginLocalOperation} disabled={selectedDrawerState.door !== "closed" || Boolean(backendCommand)}>
                  <LockKeyhole size={16} />{t("Authorize & open drawer")}
                </button>
              ) : (
                <div className="dt-active-operation">
                  <span><Activity size={15} />{t("Active")}: {t(activeOperation === "deposit" ? "Deposit" : activeOperation === "pickup" ? "Pickup" : "Return")} · DR-{String(selectedDrawer).padStart(2, "0")}</span>
                  {activeOperation === "pickup" ? (
                    <button type="button" className="dt-secondary-action" onClick={() => changeParcel("remove")} disabled={selectedDrawerState.parcel !== "occupied"}><ArrowUpFromLine size={15} />{t("Remove parcel")}</button>
                  ) : (
                    <button type="button" className="dt-secondary-action" onClick={() => changeParcel("place")} disabled={selectedDrawerState.parcel !== "empty"}><ArrowDownToLine size={15} />{t("Place parcel")}</button>
                  )}
                  <button type="button" className="dt-primary-action" onClick={() => void closeActiveDrawer()} disabled={selectedDrawerState.door !== "open" || backendBusy}><DoorClosed size={15} />{backendBusy ? t("Confirming...") : t("Close & finish")}</button>
                  {!backendCommand && (
                    <button type="button" className="dt-quiet-action" onClick={() => { setActiveOperation(null); setError(null); updateDrawer(selectedDrawer, (current) => ({ ...current, door: "closed", lockActive: false, sensorRaw: 0 })); addEvent("warning", "Active local browser operation cancelled; drawer was reset to closed.", selectedDrawer); }}>{t("Cancel")}</button>
                  )}
                </div>
              )}
            </div>
            {error && <div className="dt-inline-error"><AlertTriangle size={15} />{error}</div>}
          </div>
        </div>

        <aside className="dt-inspector-column">
          <section className="dt-inspector-card">
            <div className="dt-inspector-heading"><div><span className="dt-panel-eyebrow">{t("COMPONENT INSPECTOR")}</span><h2>{selectedDetails.name}</h2></div><span className="dt-component-icon"><CircuitBoard size={19} /></span></div>
            <div className="dt-component-category">{t(selectedDetails.category)}</div>
            <p className="dt-component-description">{t(selectedDetails.description)}</p>
            <div className="dt-component-status"><span className={activeComponent ? "active" : ""} />{componentStatus}</div>
            <div className="dt-inspector-field"><span>{t("Pin mapping")}</span><strong>{selectedDetails.pins}</strong></div>
            <div className="dt-inspector-field"><span>{t("Purpose")}</span><p>{t(selectedDetails.purpose)}</p></div>
            <div className="dt-component-list-title">{t("Hardware assemblies")}</div>
            <div className="dt-component-list">
              {COMPONENTS.map((component) => (
                <button key={component.id} type="button" className={selectedComponent === component.id ? "selected" : ""} onClick={() => setSelectedComponent(component.id)}>
                  <span className="dt-component-list-dot" />
                  <span>{t(component.name)}</span>
                  <ChevronRight size={14} />
                </button>
              ))}
            </div>
          </section>

          <section className="dt-inspector-card dt-io-card">
            <div className="dt-subheading"><div><strong>{t("Virtual I/O monitor")}</strong><small>{t("Live browser state")}</small></div><RadioTower size={17} /></div>
            <div className="dt-io-row"><span><span className="dt-io-dot output" />GPIO {selectedDrawerState.lockGpio} · LOCK</span><strong className={selectedDrawerState.lockActive ? "high" : "low"}>{selectedDrawerState.lockActive ? "HIGH" : "LOW"}</strong></div>
            <div className="dt-io-row"><span><span className="dt-io-dot input" />GPIO {selectedDrawerState.sensorGpio} · DOOR</span><strong className={selectedDrawerState.door === "fault" ? "fault" : selectedDrawerState.sensorRaw ? "high" : "low"}>{selectedDrawerState.door === "fault" ? "FAULT / UNKNOWN" : selectedDrawerState.sensorRaw ? "HIGH / OPEN" : "LOW / CLOSED"}</strong></div>
            <div className="dt-io-row"><span><span className="dt-io-dot screen" />OLED</span><strong>{selectedDrawerState.door === "fault" ? "CHECK SENSOR" : "READY"}</strong></div>
            <button type="button" className="dt-fault-action" onClick={selectedDrawerState.door === "fault" ? clearSensorFault : injectSensorFault} disabled={Boolean(activeOperation) || Boolean(backendCommand) || backendBusy}>
              <AlertTriangle size={14} />{t(selectedDrawerState.door === "fault" ? "Clear sensor fault" : "Inject sensor fault")}
            </button>
            <div className="dt-io-foot"><Wifi size={13} />{t("Virtual signals only · no physical device connected")}</div>
          </section>

          <section className="dt-inspector-card dt-backend-card">
            <div className="dt-subheading"><div><strong>{t("Django QR workflow")}</strong><small>{t("Real backend authorization")}</small></div><Server size={17} /></div>
            {!backendCommand ? (
              <form className="dt-backend-form" onSubmit={scanBackendToken}>
                <div className="dt-backend-mode">
                  <button type="button" className={backendMode === "deposit" ? "active" : ""} onClick={() => setBackendMode("deposit")} disabled={scanning || backendBusy}>{t("Courier deposit")}</button>
                  <button type="button" className={backendMode === "pickup" ? "active" : ""} onClick={() => setBackendMode("pickup")} disabled={scanning || backendBusy}>{t("Customer pickup")}</button>
                </div>
                <label htmlFor="digital-twin-qr-token">{t("One-time QR token")}</label>
                {!scanning ? (
                  <button className="icon-text-button locker-sim-camera-button" type="button" onClick={() => { setBackendError(null); setScanning(true); }} disabled={backendBusy}>
                    <Camera size={15} /> {t("Scan with laptop camera")}
                  </button>
                ) : (
                  <div className="locker-sim-camera-frame">
                    <video ref={videoRef} muted playsInline />
                    <button className="icon-button" type="button" aria-label={t("Stop camera scan")} onClick={() => setScanning(false)}><X size={16} /></button>
                    <span>{t(backendMode === "deposit" ? "Point the camera at the courier QR" : "Point the camera at the customer QR")}</span>
                  </div>
                )}
                <textarea id="digital-twin-qr-token" value={backendToken} onChange={(event) => setBackendToken(event.target.value)} rows={2} placeholder={t("Paste QR token from the app")} />
                <button className="dt-primary-action" type="submit" disabled={backendBusy || !backendToken.trim()}><ScanLine size={15} />{backendBusy ? t("Checking QR...") : t("Validate with Django")}</button>
                <p className="dt-backend-note">{t("Django decides the assigned drawer. The browser scene only visualizes the approved workflow.")}</p>
              </form>
            ) : (
              <div className="dt-backend-pending"><span className="pending-dot" /><div><strong>{t("Backend command accepted")}</strong><small>{backendCommand.locker_code} · DR-{String(backendCommand.drawer_number).padStart(2, "0")}</small><small>{backendCommand.order_public_id}</small></div></div>
            )}
            {backendError && <div className="dt-inline-error"><AlertTriangle size={14} />{backendError}</div>}
            {backendResult && <div className="dt-backend-success"><CheckCircle2 size={15} /><span>{t("Backend confirmed")}: {backendResult.status.replaceAll("_", " ")}</span></div>}
            {backendCommand && !activeOperation && selectedDrawerState.door === "closed" && backendError && (
              <button type="button" className="dt-primary-action dt-full-button" onClick={() => void confirmPendingBackend()} disabled={backendBusy}>
                <Server size={14} />{backendBusy ? t("Confirming...") : t("Retry backend confirmation")}
              </button>
            )}
          </section>

          <section className="dt-inspector-card dt-events-card">
            <div className="dt-subheading"><div><strong>{t("Event console")}</strong><small>{t("Latest simulation events")}</small></div><Activity size={17} /></div>
            <div className="dt-event-list">
              {events.slice(0, 9).map((event) => (
                <div className={`dt-event-row ${event.kind}`} key={event.id}>
                  <span className="dt-event-indicator" />
                  <div><p>{event.message}</p><small>{new Date(event.at).toLocaleTimeString()} {event.drawer ? `· DR-${String(event.drawer).padStart(2, "0")}` : ""}</small></div>
                </div>
              ))}
            </div>
          </section>
        </aside>
      </section>

      <section className="dt-footer-note">
        <Sparkles size={16} />
        <p><strong>{t("Digital twin scope")}</strong> — {t("This browser simulation models locker behavior and visual hardware signals. It does not emulate the ESP32 instruction set, electrical current, real sensor readings or mechanical tolerances. The shared Rust core validates state transitions; backend QR workflows remain server-authorized.")}</p>
      </section>
    </div>
  );
}
