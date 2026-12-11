import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls as OrbitControlsImpl } from "three/examples/jsm/controls/OrbitControls.js";
import * as THREE from "three";
import type { DrawerRuntimeState, LockerOperation } from "../simulation/lockerRuntime";

type SceneMode = "assembled" | "cutaway" | "exploded";
type ComponentId =
  | "cabinet"
  | "esp32"
  | "oled"
  | "qr-scanner"
  | "mosfet-driver"
  | "solenoid-1"
  | "solenoid-2"
  | "solenoid-3"
  | "reed-1"
  | "reed-2"
  | "reed-3"
  | "power-supply"
  | "buck-converter"
  | "flyback-diodes"
  | "gate-resistors";

interface LockerSceneProps {
  drawers: DrawerRuntimeState[];
  selectedDrawer: number;
  selectedComponent: ComponentId;
  mode: SceneMode;
  showWiring: boolean;
  activeOperation: LockerOperation | null;
  onSelectDrawer: (drawer: number) => void;
  onSelectComponent: (component: ComponentId) => void;
  onParcelDropped?: (drawer: number, position: [number, number, number]) => boolean;
}

const SLOT_Y: Record<number, number> = { 1: 1.55, 2: 0, 3: -1.55 };
const CABINET_DARK = "#172538";
const PANEL = "#26394f";
const METAL = "#9aa9b9";
const BLUE = "#3b82f6";
const ACTIVE = "#f5a524";

function Selectable({
  id,
  selected,
  onSelect,
  children,
  selectionSize = [1, 1, 1],
}: {
  id: ComponentId;
  selected: boolean;
  onSelect: (id: ComponentId) => void;
  children: ReactNode;
  selectionSize?: [number, number, number];
}) {
  return (
    <group
      onClick={(event) => {
        event.stopPropagation();
        onSelect(id);
      }}
    >
      {children}
      {selected && (
        <mesh position={[0, 0, 0]} scale={[1.025, 1.025, 1.025]}>
          <boxGeometry args={selectionSize} />
          <meshBasicMaterial color="#60a5fa" wireframe transparent opacity={0.38} />
        </mesh>
      )}
    </group>
  );
}

function ESP32Board({
  position,
  rotation = [0, 0, 0],
  selected,
  onSelect,
}: {
  position: [number, number, number];
  rotation?: [number, number, number];
  selected: boolean;
  onSelect: (id: ComponentId) => void;
}) {
  return (
    <group position={position} rotation={rotation}>
      <Selectable id="esp32" selected={selected} onSelect={onSelect}>
        <mesh castShadow receiveShadow>
          <boxGeometry args={[1.55, 0.09, 0.82]} />
          <meshStandardMaterial color="#176b50" roughness={0.68} metalness={0.12} />
        </mesh>
        {[-0.64, 0.64].map((x) =>
          [-0.3, 0.3].map((z) => (
            <mesh key={`${x}-${z}`} position={[x, 0.055, z]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.035, 0.035, 0.012, 12]} />
              <meshStandardMaterial color="#d7e1e8" metalness={0.85} roughness={0.25} />
            </mesh>
          )),
        )}
        <mesh position={[0.12, 0.095, 0]} castShadow>
          <boxGeometry args={[0.5, 0.1, 0.44]} />
          <meshStandardMaterial color="#b8c3cc" metalness={0.82} roughness={0.3} />
        </mesh>
        <mesh position={[-0.34, 0.11, 0]}>
          <boxGeometry args={[0.28, 0.12, 0.24]} />
          <meshStandardMaterial color="#101820" roughness={0.4} />
        </mesh>
        <mesh position={[-0.68, 0.12, 0]}>
          <boxGeometry args={[0.28, 0.2, 0.36]} />
          <meshStandardMaterial color="#cbd5df" metalness={0.8} roughness={0.28} />
        </mesh>
        {Array.from({ length: 12 }).map((_, index) => (
          <mesh key={`pin-a-${index}`} position={[-0.54 + index * 0.098, 0.015, -0.37]}>
            <boxGeometry args={[0.035, 0.18, 0.035]} />
            <meshStandardMaterial color="#d6b56f" metalness={0.85} roughness={0.25} />
          </mesh>
        ))}
        {Array.from({ length: 12 }).map((_, index) => (
          <mesh key={`pin-b-${index}`} position={[-0.54 + index * 0.098, 0.015, 0.37]}>
            <boxGeometry args={[0.035, 0.18, 0.035]} />
            <meshStandardMaterial color="#d6b56f" metalness={0.85} roughness={0.25} />
          </mesh>
        ))}
      </Selectable>
    </group>
  );
}

function OLEDModule({ selected, onSelect }: { selected: boolean; onSelect: (id: ComponentId) => void }) {
  return (
    <Selectable id="oled" selected={selected} onSelect={onSelect}>
      <mesh castShadow>
        <boxGeometry args={[0.92, 0.62, 0.12]} />
        <meshStandardMaterial color="#17212b" metalness={0.35} roughness={0.4} />
      </mesh>
      <mesh position={[0, 0, 0.068]}>
        <planeGeometry args={[0.75, 0.44]} />
        <meshStandardMaterial color="#103b53" emissive="#0876a3" emissiveIntensity={0.7} />
      </mesh>
      <mesh position={[-0.31, 0.14, 0.073]}>
        <planeGeometry args={[0.11, 0.035]} />
        <meshBasicMaterial color="#91e4ff" />
      </mesh>
      <mesh position={[-0.16, 0.14, 0.073]}>
        <planeGeometry args={[0.22, 0.035]} />
        <meshBasicMaterial color="#91e4ff" />
      </mesh>
      {Array.from({ length: 5 }).map((_, index) => (
        <mesh key={index} position={[-0.25 + index * 0.12, -0.08, 0.073]}>
          <planeGeometry args={[0.065, 0.045]} />
          <meshBasicMaterial color="#6bc8ed" />
        </mesh>
      ))}
    </Selectable>
  );
}

function QRScannerModel({ selected, onSelect }: { selected: boolean; onSelect: (id: ComponentId) => void }) {
  return (
    <Selectable id="qr-scanner" selected={selected} onSelect={onSelect}>
      <mesh castShadow>
        <boxGeometry args={[0.9, 0.55, 0.45]} />
        <meshStandardMaterial color="#202b38" roughness={0.55} />
      </mesh>
      <mesh position={[0, 0, 0.235]}>
        <circleGeometry args={[0.16, 28]} />
        <meshStandardMaterial color="#07111d" metalness={0.65} roughness={0.2} />
      </mesh>
      <mesh position={[0, 0, 0.25]}>
        <circleGeometry args={[0.09, 28]} />
        <meshStandardMaterial color="#0ea5e9" emissive="#0284c7" emissiveIntensity={0.65} />
      </mesh>
      <mesh position={[0.29, -0.17, 0.235]}>
        <boxGeometry args={[0.12, 0.035, 0.02]} />
        <meshBasicMaterial color="#22c55e" />
      </mesh>
    </Selectable>
  );
}

function DriverBoard({
  selected,
  onSelect,
  activeDrawer,
}: {
  selected: boolean;
  onSelect: (id: ComponentId) => void;
  activeDrawer: number | null;
}) {
  return (
    <Selectable id="mosfet-driver" selected={selected} onSelect={onSelect}>
      <mesh castShadow>
        <boxGeometry args={[1.25, 0.08, 0.78]} />
        <meshStandardMaterial color="#1c7959" roughness={0.72} />
      </mesh>
      {Array.from({ length: 3 }).map((_, index) => (
        <group key={index} position={[-0.38 + index * 0.38, 0.09, 0]}>
          <mesh>
            <boxGeometry args={[0.2, 0.18, 0.28]} />
            <meshStandardMaterial color="#111923" />
          </mesh>
          <mesh position={[0, 0.1, 0]}>
            <boxGeometry args={[0.27, 0.045, 0.34]} />
            <meshStandardMaterial color={activeDrawer === index + 1 ? ACTIVE : "#8493a4"} metalness={0.6} />
          </mesh>
        </group>
      ))}
      <Selectable id="gate-resistors" selected={selected === "gate-resistors"} onSelect={onSelect}>
        {Array.from({ length: 6 }).map((_, index) => (
          <mesh key={`r-${index}`} position={[-0.48 + index * 0.19, 0.07, 0.27]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.045, 0.045, 0.15, 12]} />
            <meshStandardMaterial color={index % 2 ? "#d5c4a0" : "#c9d1d8"} />
          </mesh>
        ))}
      </Selectable>
      <Selectable id="flyback-diodes" selected={selected === "flyback-diodes"} onSelect={onSelect}>
        {Array.from({ length: 3 }).map((_, index) => (
          <group key={`d-${index}`} position={[-0.38 + index * 0.37, 0.075, -0.22]} rotation={[0, 0, Math.PI / 2]}>
            <mesh>
              <cylinderGeometry args={[0.045, 0.045, 0.22, 12]} />
              <meshStandardMaterial color="#1c2630" />
            </mesh>
            <mesh position={[0, 0.09, 0]}>
              <cylinderGeometry args={[0.047, 0.047, 0.018, 12]} />
              <meshStandardMaterial color="#e5e7eb" metalness={0.45} />
            </mesh>
          </group>
        ))}
      </Selectable>
      {Array.from({ length: 3 }).map((_, index) => (
        <mesh key={`terminal-${index}`} position={[-0.38 + index * 0.38, 0.09, -0.33]}>
          <boxGeometry args={[0.2, 0.12, 0.12]} />
          <meshStandardMaterial color="#d9a441" metalness={0.7} />
        </mesh>
      ))}
    </Selectable>
  );
}

function SolenoidModel({
  selected,
  onSelect,
  active,
}: {
  selected: boolean;
  onSelect: (id: ComponentId) => void;
  active: boolean;
}) {
  return (
    <group>
      <Selectable
        id="solenoid-1"
        selected={selected}
        onSelect={onSelect}
      >
        <mesh castShadow rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.13, 0.13, 0.62, 24]} />
          <meshStandardMaterial color="#a9b7c5" metalness={0.82} roughness={0.25} />
        </mesh>
        <mesh position={[0.34, 0, 0]} castShadow>
          <boxGeometry args={[0.28, 0.18, 0.3]} />
          <meshStandardMaterial color="#303b48" />
        </mesh>
        <mesh position={[active ? 0.48 : 0.38, 0, 0]}>
          <boxGeometry args={[0.34, 0.055, 0.07]} />
          <meshStandardMaterial color={active ? ACTIVE : METAL} metalness={0.7} />
        </mesh>
      </Selectable>
    </group>
  );
}

function ReedSensorModel({ selected, onSelect }: { selected: boolean; onSelect: (id: ComponentId) => void }) {
  return (
    <Selectable id="reed-1" selected={selected} onSelect={onSelect}>
      <mesh castShadow>
        <boxGeometry args={[0.42, 0.13, 0.18]} />
        <meshStandardMaterial color="#202a36" />
      </mesh>
      <mesh position={[0, 0.09, 0]}>
        <boxGeometry args={[0.24, 0.055, 0.14]} />
        <meshStandardMaterial color="#cbd5e1" metalness={0.72} />
      </mesh>
      <mesh position={[0.32, 0, 0]}>
        <boxGeometry args={[0.2, 0.14, 0.18]} />
        <meshStandardMaterial color="#cb9840" />
      </mesh>
    </Selectable>
  );
}

function PowerSupplyModel({ selected, onSelect }: { selected: boolean; onSelect: (id: ComponentId) => void }) {
  return (
    <Selectable id="power-supply" selected={selected} onSelect={onSelect}>
      <mesh castShadow>
        <boxGeometry args={[1.18, 0.7, 0.9]} />
        <meshStandardMaterial color="#9da9b4" metalness={0.72} roughness={0.42} />
      </mesh>
      {Array.from({ length: 7 }).map((_, index) => (
        <mesh key={index} position={[-0.42 + index * 0.14, 0.36, 0]}>
          <boxGeometry args={[0.045, 0.03, 0.56]} />
          <meshStandardMaterial color="#5a6672" metalness={0.5} />
        </mesh>
      ))}
      <mesh position={[0, 0, 0.456]}>
        <boxGeometry args={[0.5, 0.18, 0.018]} />
        <meshBasicMaterial color="#263341" />
      </mesh>
      <mesh position={[0, 0, 0.47]}>
        <boxGeometry args={[0.28, 0.035, 0.02]} />
        <meshBasicMaterial color="#d7e5ef" />
      </mesh>
    </Selectable>
  );
}

function BuckConverter({ selected, onSelect }: { selected: boolean; onSelect: (id: ComponentId) => void }) {
  return (
    <Selectable id="buck-converter" selected={selected} onSelect={onSelect}>
      <mesh castShadow>
        <boxGeometry args={[0.86, 0.07, 0.54]} />
        <meshStandardMaterial color="#1e7959" />
      </mesh>
      <mesh position={[-0.18, 0.1, 0]}>
        <cylinderGeometry args={[0.13, 0.13, 0.18, 20]} />
        <meshStandardMaterial color="#c89b40" metalness={0.66} />
      </mesh>
      <mesh position={[0.15, 0.09, 0]}>
        <boxGeometry args={[0.23, 0.16, 0.2]} />
        <meshStandardMaterial color="#18232d" />
      </mesh>
      <mesh position={[0.32, 0.06, 0.17]}>
        <boxGeometry args={[0.14, 0.1, 0.07]} />
        <meshStandardMaterial color="#d6a94f" metalness={0.5} />
      </mesh>
    </Selectable>
  );
}

function Wire({ points, color, visible }: { points: [number, number, number][]; color: string; visible: boolean }) {
  const curve = useMemo(
    () => new THREE.CatmullRomCurve3(points.map((point) => new THREE.Vector3(...point))),
    [points],
  );
  if (!visible) return null;
  return (
    <mesh>
      <tubeGeometry args={[curve, 32, 0.018, 7, false]} />
      <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.16} roughness={0.45} />
    </mesh>
  );
}

function Parcel({
  drawer,
  position,
  onMove,
  onDrop,
}: {
  drawer: number;
  position: [number, number, number];
  onMove: (drawer: number, position: [number, number, number]) => void;
  onDrop: (drawer: number, position: [number, number, number]) => boolean;
}) {
  const dragging = useRef(false);
  const currentPosition = useRef<[number, number, number]>(position);
  return (
    <group
      position={position}
      onPointerDown={(event) => {
        event.stopPropagation();
        dragging.current = true;
        currentPosition.current = position;
        const captureTarget = event.target as unknown as { setPointerCapture?: (pointerId: number) => void };
        captureTarget.setPointerCapture?.(event.pointerId);
        document.body.style.cursor = "grabbing";
      }}
      onPointerUp={(event) => {
        event.stopPropagation();
        if (dragging.current) {
          const accepted = onDrop(drawer, currentPosition.current);
          if (accepted && currentPosition.current[0] <= 0.62) {
            const snapped: [number, number, number] = [-0.55, SLOT_Y[drawer] - 0.34, 0.18];
            currentPosition.current = snapped;
            onMove(drawer, snapped);
          }
        }
        dragging.current = false;
        document.body.style.cursor = "auto";
      }}
      onPointerMove={(event) => {
        if (!dragging.current) return;
        event.stopPropagation();
        const nextPosition: [number, number, number] = [
          THREE.MathUtils.clamp(event.point.x, -2.1, 3.35),
          THREE.MathUtils.clamp(event.point.y, SLOT_Y[drawer] - 0.52, SLOT_Y[drawer] + 0.52),
          THREE.MathUtils.clamp(event.point.z, -0.8, 1.6),
        ];
        currentPosition.current = nextPosition;
        onMove(drawer, nextPosition);
      }}
    >
      <mesh castShadow receiveShadow>
        <boxGeometry args={[0.65, 0.48, 0.58]} />
        <meshStandardMaterial color="#c58b4c" roughness={0.88} />
      </mesh>
      <mesh position={[0, 0.245, 0]}>
        <boxGeometry args={[0.12, 0.012, 0.6]} />
        <meshStandardMaterial color="#e8c18d" />
      </mesh>
      <mesh position={[0, 0, 0.296]}>
        <boxGeometry args={[0.27, 0.2, 0.012]} />
        <meshStandardMaterial color="#f5f2e9" />
      </mesh>
      <mesh position={[0, 0, 0.306]}>
        <boxGeometry args={[0.18, 0.024, 0.014]} />
        <meshBasicMaterial color="#46566a" />
      </mesh>
    </group>
  );
}

function DrawerDoor({
  drawer,
  y,
  selected,
  onSelect,
}: {
  drawer: DrawerRuntimeState;
  y: number;
  selected: boolean;
  onSelect: (drawer: number) => void;
}) {
  const hinge = useRef<THREE.Group>(null);
  useFrame((_, delta) => {
    if (!hinge.current) return;
    const target = drawer.door === "open" ? -1.22 : 0;
    hinge.current.rotation.y = THREE.MathUtils.damp(hinge.current.rotation.y, target, 5, delta);
  });

  return (
    <group position={[-1.82, y, 0.78]}>
      <group ref={hinge}>
        <mesh
          position={[1.12, 0, 0]}
          castShadow
          receiveShadow
          onClick={(event) => {
            event.stopPropagation();
            onSelect(drawer.number);
          }}
        >
          <boxGeometry args={[2.22, 1.38, 0.13]} />
          <meshStandardMaterial
            color={selected ? "#3d658b" : "#344c64"}
            metalness={0.44}
            roughness={0.35}
            emissive={drawer.door === "open" ? "#164e78" : "#000000"}
            emissiveIntensity={0.4}
          />
        </mesh>
        <mesh position={[1.96, 0, 0.085]} castShadow>
          <boxGeometry args={[0.07, 0.28, 0.07]} />
          <meshStandardMaterial color="#c7d2df" metalness={0.85} roughness={0.25} />
        </mesh>
        <mesh position={[0.32, -0.48, 0.083]}>
          <boxGeometry args={[0.15, 0.08, 0.012]} />
          <meshBasicMaterial color={drawer.parcel === "occupied" ? "#f2b44d" : "#4ade80"} />
        </mesh>
      </group>
    </group>
  );
}

function Cabinet({ mode }: { mode: SceneMode }) {
  const transparent = mode === "cutaway";
  return (
    <group>
      <mesh position={[0, 0, -0.76]} castShadow receiveShadow>
        <boxGeometry args={[4.8, 5.45, 0.18]} />
        <meshStandardMaterial color="#203246" metalness={0.48} roughness={0.55} />
      </mesh>
      {[-2.32, 2.32].map((x) => (
        <mesh key={x} position={[x, 0, -0.02]} castShadow receiveShadow>
          <boxGeometry args={[0.16, 5.45, 1.55]} />
          <meshStandardMaterial color={CABINET_DARK} metalness={0.4} roughness={0.48} transparent={transparent && x > 0} opacity={transparent && x > 0 ? 0.16 : 1} />
        </mesh>
      ))}
      {[-2.64, 2.64].map((y) => (
        <mesh key={y} position={[0, y, -0.02]} castShadow>
          <boxGeometry args={[4.8, 0.16, 1.55]} />
          <meshStandardMaterial color={CABINET_DARK} metalness={0.4} roughness={0.48} />
        </mesh>
      ))}
      {[-0.78, 0.78].map((y) => (
        <mesh key={y} position={[-0.55, y, -0.04]}>
          <boxGeometry args={[3.45, 0.1, 1.38]} />
          <meshStandardMaterial color="#3c5269" metalness={0.32} roughness={0.56} />
        </mesh>
      ))}
      <mesh position={[1.4, 0, -0.06]}>
        <boxGeometry args={[1.42, 5.1, 1.2]} />
        <meshStandardMaterial color="#30465d" metalness={0.34} roughness={0.62} transparent={transparent} opacity={transparent ? 0.28 : 0.92} />
      </mesh>
      {[-1.62, 1.62].map((x) => (
        <group key={x} position={[x, -2.78, -0.12]}>
          <mesh castShadow>
            <cylinderGeometry args={[0.14, 0.14, 0.24, 24]} />
            <meshStandardMaterial color="#111a25" metalness={0.6} roughness={0.4} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, 2.48, 0.04]}>
        <boxGeometry args={[4.25, 0.055, 0.05]} />
        <meshBasicMaterial color="#38bdf8" />
      </mesh>
    </group>
  );
}

function HardwareAssembly({
  mode,
  showWiring,
  selectedComponent,
  onSelectComponent,
  drawers,
  selectedDrawer,
}: {
  mode: SceneMode;
  showWiring: boolean;
  selectedComponent: ComponentId;
  onSelectComponent: (component: ComponentId) => void;
  drawers: DrawerRuntimeState[];
  selectedDrawer: number;
}) {
  const exploded = mode === "exploded";
  const activeDrawer = drawers.find((drawer) => drawer.lockActive)?.number ?? null;
  const componentZ = exploded ? -1.55 : -0.15;
  const sideOffset = exploded ? 0.85 : 0;
  const [d1, d2, d3] = drawers;
  return (
    <group>
      <group position={[1.37 + sideOffset * 0.2, 1.43 + (exploded ? 0.28 : 0), componentZ]} rotation={[0, -0.04, 0]}>
        <ESP32Board selected={selectedComponent === "esp32"} onSelect={onSelectComponent} position={[0, 0, 0]} />
      </group>
      <group position={[1.43 + sideOffset, 0.52, componentZ - 0.05]} rotation={[0, 0, 0]}>
        <DriverBoard selected={selectedComponent === "mosfet-driver"} onSelect={onSelectComponent} activeDrawer={activeDrawer} />
      </group>
      <group position={[1.38 + sideOffset * 1.45, -0.62, componentZ - 0.08]}>
        <PowerSupplyModel selected={selectedComponent === "power-supply"} onSelect={onSelectComponent} />
      </group>
      <group position={[1.24 + sideOffset * 1.4, -1.43, componentZ - 0.02]}>
        <BuckConverter selected={selectedComponent === "buck-converter"} onSelect={onSelectComponent} />
      </group>
      {showWiring && (
        <group>
          {[d1, d2, d3].map((drawer) => {
            const drawerY = SLOT_Y[drawer.number];
            return (
              <group key={`harness-${drawer.number}`}>
                <Wire points={[[1.45, 0.52, componentZ - 0.05], [0.8, drawerY + 0.25, -0.1], [0.0, drawerY + 0.5, -0.12], [-0.05, drawerY + 0.52, -0.4]]} color={drawer.lockActive ? ACTIVE : drawer.number === 1 ? "#ef4444" : drawer.number === 2 ? "#eab308" : "#3b82f6"} visible />
                <Wire points={[[1.37, 1.43, componentZ], [0.75, drawerY + 0.58, -0.18], [-0.65, drawerY + 0.48, -0.26], [-1.7, drawerY + 0.45, -0.34]]} color={drawer.door === "fault" ? "#ef4444" : drawer.door === "open" ? "#86efac" : "#22c55e"} visible />
              </group>
            );
          })}
          <Wire points={[[1.4, -0.62, componentZ], [1.15, -0.1, -0.2], [1.4, 0.4, componentZ - 0.05]]} color="#dc7b36" visible />
          <Wire points={[[1.4, -1.43, componentZ], [1.7, -1.1, -0.2], [1.4, 1.4, componentZ]]} color="#64748b" visible />
        </group>
      )}

      {[d1, d2, d3].map((drawer) => {
        const y = SLOT_Y[drawer.number];
        return (
          <group key={drawer.number}>
            <group position={[-0.65, y, -0.1]}>
              <Selectable
                id={`solenoid-${drawer.number}` as ComponentId}
                selected={selectedComponent === `solenoid-${drawer.number}`}
                onSelect={onSelectComponent}
              >
                <mesh position={[0.65, 0.53, -0.45]} rotation={[0, 0, Math.PI / 2]}>
                  <cylinderGeometry args={[0.11, 0.11, 0.48, 18]} />
                  <meshStandardMaterial color={drawer.lockActive ? ACTIVE : "#aab6c2"} metalness={0.8} roughness={0.28} />
                </mesh>
                <mesh position={[0.93, 0.53, -0.45]}>
                  <boxGeometry args={[0.24, 0.13, 0.18]} />
                  <meshStandardMaterial color="#26323f" />
                </mesh>
              </Selectable>
            </group>
            <group position={[-1.75, y + 0.45, -0.34]}>
              <Selectable
                id={`reed-${drawer.number}` as ComponentId}
                selected={selectedComponent === `reed-${drawer.number}`}
                onSelect={onSelectComponent}
              >
                <mesh>
                  <boxGeometry args={[0.24, 0.12, 0.16]} />
                  <meshStandardMaterial color={drawer.door === "fault" ? "#ef4444" : drawer.door === "open" ? "#f59e0b" : "#d1d5db"} metalness={0.32} />
                </mesh>
                <mesh position={[0.25, 0, 0]}>
                  <boxGeometry args={[0.16, 0.1, 0.16]} />
                  <meshStandardMaterial color="#c28d3d" metalness={0.55} />
                </mesh>
              </Selectable>
            </group>
          </group>
        );
      })}
      <group position={[1.45, 1.45, 0.78]}>
        <OLEDModule selected={selectedComponent === "oled"} onSelect={onSelectComponent} />
      </group>
      <group position={[1.45, 0.2, 0.78]}>
        <QRScannerModel selected={selectedComponent === "qr-scanner"} onSelect={onSelectComponent} />
      </group>
      {exploded && (
        <mesh position={[1.4, -2.2, -1.6]} rotation={[Math.PI / 2, 0, 0]}>
          <boxGeometry args={[2.8, 2.6, 0.06]} />
          <meshStandardMaterial color="#52667d" wireframe transparent opacity={0.45} />
        </mesh>
      )}
      <mesh position={[1.44, -2.1, 0.78]}>
        <boxGeometry args={[1.1, 0.06, 0.08]} />
        <meshBasicMaterial color={activeDrawer ? ACTIVE : "#52667d"} />
      </mesh>
      <mesh position={[-0.4, -2.38, 0.8]}>
        <boxGeometry args={[1.8, 0.055, 0.045]} />
        <meshBasicMaterial color={selectedDrawer ? BLUE : "#52667d"} />
      </mesh>
    </group>
  );
}


function SceneOrbitControls() {
  const { camera, gl } = useThree();
  const controls = useMemo(() => new OrbitControlsImpl(camera, gl.domElement), [camera, gl]);
  useEffect(() => {
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 5.5;
    controls.maxDistance = 15;
    controls.target.set(0, 0, 0);
    controls.update();
    return () => controls.dispose();
  }, [controls]);
  useFrame(() => controls.update());
  return null;
}

function LockerModel({
  drawers,
  selectedDrawer,
  selectedComponent,
  mode,
  showWiring,
  activeOperation,
  onSelectDrawer,
  onSelectComponent,
  onParcelDropped,
}: LockerSceneProps) {
  const [parcelPositions, setParcelPositions] = useState<Record<number, [number, number, number]>>({
    1: [-0.55, SLOT_Y[1] - 0.34, 0.18],
    2: [-0.55, SLOT_Y[2] - 0.34, 0.18],
    3: [-0.55, SLOT_Y[3] - 0.34, 0.18],
  });

  const moveParcel = (drawer: number, position: [number, number, number]) => {
    setParcelPositions((previous) => ({ ...previous, [drawer]: position }));
  };

  return (
    <>
      <color attach="background" args={["#0c1725"]} />
      <fog attach="fog" args={["#0c1725", 12, 25]} />
      <ambientLight intensity={1.15} />
      <directionalLight position={[5, 8, 7]} intensity={2.1} castShadow shadow-mapSize-width={2048} shadow-mapSize-height={2048} />
      <pointLight position={[-5, 2, 4]} intensity={0.65} color="#60a5fa" />
      <pointLight position={[4, 1, -3]} intensity={0.55} color="#22d3ee" />
      <group position={[0, 0, 0]}>
        <Selectable id="cabinet" selected={selectedComponent === "cabinet"} onSelect={onSelectComponent} selectionSize={[4.8, 5.45, 1.55]}>
          <Cabinet mode={mode} />
        </Selectable>
        {drawers.map((drawer) => {
          const y = SLOT_Y[drawer.number];
          return (
            <group key={drawer.number}>
              <mesh position={[-0.62, y, -0.04]} receiveShadow>
                <boxGeometry args={[2.3, 1.22, 1.05]} />
                <meshStandardMaterial color="#64748b" metalness={0.25} roughness={0.65} transparent opacity={0.42} />
              </mesh>
              <mesh position={[-0.62, y - 0.6, -0.02]}>
                <boxGeometry args={[2.2, 0.06, 1.0]} />
                <meshStandardMaterial color="#a8b5c4" metalness={0.45} roughness={0.52} />
              </mesh>
              <DrawerDoor drawer={drawer} y={y} selected={selectedDrawer === drawer.number} onSelect={onSelectDrawer} />
              {drawer.parcel === "occupied" && (
                <Parcel drawer={drawer.number} position={parcelPositions[drawer.number]} onMove={moveParcel} onDrop={(number, position) => onParcelDropped?.(number, position) ?? false} />
              )}
              {drawer.number === selectedDrawer && drawer.parcel === "empty" && activeOperation && activeOperation !== "pickup" && (
                <group>
                  <mesh position={[2.86, y - 0.34, -0.05]}>
                    <boxGeometry args={[0.92, 0.08, 0.9]} />
                    <meshStandardMaterial color="#506278" metalness={0.22} roughness={0.7} />
                  </mesh>
                  <Parcel drawer={drawer.number} position={[2.86, y - 0.06, 0.18]} onMove={moveParcel} onDrop={(number, position) => onParcelDropped?.(number, position) ?? false} />
                </group>
              )}
              {mode !== "assembled" && (
                <mesh position={[-1.8, y, 0.9]}>
                  <sphereGeometry args={[0.06, 16, 16]} />
                  <meshBasicMaterial color={drawer.door === "open" ? ACTIVE : "#22c55e"} />
                </mesh>
              )}
            </group>
          );
        })}
        <HardwareAssembly
          mode={mode}
          showWiring={showWiring}
          selectedComponent={selectedComponent}
          onSelectComponent={onSelectComponent}
          drawers={drawers}
          selectedDrawer={selectedDrawer}
        />
      </group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -2.78, 0]} receiveShadow>
        <planeGeometry args={[200, 200]} />
        <meshStandardMaterial color="#0f1d2c" roughness={0.92} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -2.77, 0]}>
        <circleGeometry args={[3.6, 64]} />
        <meshBasicMaterial color="#070f19" transparent opacity={0.5} />
      </mesh>
      <SceneOrbitControls />
    </>
  );
}

export function LockerScene(props: LockerSceneProps) {
  return (
    <Canvas
      shadows
      dpr={[1, 1.6]}
      camera={{ position: [7.4, 4.1, 8.8], fov: 43, near: 0.1, far: 100 }}
      gl={{ antialias: true, alpha: false, powerPreference: "high-performance" }}
    >
      <LockerModel {...props} />
    </Canvas>
  );
}

export type { ComponentId, SceneMode };
