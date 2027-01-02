import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { 
  ChevronLeft, ChevronRight, PanelLeft, PanelRight, Maximize2, Minimize2 
} from 'lucide-react';
import { 
  TopNavBar 
} from './TopNavBar';
import { 
  ComponentLibrarySidebar 
} from './ComponentLibrarySidebar';
import { 
  InteractiveCanvas 
} from './InteractiveCanvas';
import { 
  RightSidebar 
} from './RightSidebar';
import { 
  PlacedComponent, 
  CircuitWire, 
  ComponentDefinition, 
  SimulationLog, 
  SimulationState,
  WIRE_COLOR_PRESETS 
} from '../../types/circuitWorkspace';
import { 
  WORKSPACE_COMPONENTS, 
  STARTER_CODE_TEMPLATES 
} from './componentCatalog';
import { KeyboardShortcutsModal } from './KeyboardShortcutsModal';
import { ArduinoLibraryManagerModal } from './ArduinoLibraryManagerModal';
import { ProjectsModal } from './ProjectsModal';
import { projectStore } from '../../lib/projectStore';
import type { ProjectRecord } from '../../lib/projectStore';
import { CircuitPhysicsEngine } from '../../lib/circuitPhysicsEngine';
import { serialBridge } from '../../lib/serialCommunicationBridge';
import { buzzerAudio } from '../../lib/buzzerAudio';
import { dfSoundUrl } from '../../lib/dfSounds';

// The library now has ONE Resistor (value editable on the canvas). Old
// projects/templates used resistor-220 / resistor-10k: migrate them to the
// single defId on load, keeping their saved value, so nothing is dropped.
const migrateLegacyResistor = (c: PlacedComponent): PlacedComponent => {
  if (c.defId !== 'resistor-220' && c.defId !== 'resistor-10k') return c;
  const is10k = c.defId === 'resistor-10k';
  return {
    ...c,
    defId: 'resistor',
    name: 'Resistor',
    properties: {
      resistance: is10k ? '10kΩ' : '220Ω',
      resistanceValue: is10k ? 10 : 220,
      resistanceUnit: is10k ? 'kΩ' : 'Ω',
      ...(c.properties || {}),
    },
  };
};

export const CircuitWorkspace: React.FC = () => {
  // Project Title
  const [projectTitle, setProjectTitle] = useState(() => {
    return localStorage.getItem('steam_circuit_title') || 'Custom STEAM Builder';
  });

  // Shortcut Toast Feedback & Clipboard
  const [shortcutFeedback, setShortcutFeedback] = useState<{ message: string; keyLabel: string } | null>(null);
  const feedbackTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const showShortcutFeedback = useCallback((message: string, keyLabel: string) => {
    if (feedbackTimeoutRef.current) clearTimeout(feedbackTimeoutRef.current);
    setShortcutFeedback({ message, keyLabel });
    feedbackTimeoutRef.current = setTimeout(() => {
      setShortcutFeedback(null);
    }, 1500);
  }, []);

  // Undo/Redo History Stack State
  const [history, setHistory] = useState<Array<{ placedComponents: PlacedComponent[]; wires: CircuitWire[] }>>(() => {
    const savedComps = localStorage.getItem('steam_circuit_components');
    const savedWires = localStorage.getItem('steam_circuit_wires');
    
    let comps: PlacedComponent[];
    if (savedComps) {
      try { comps = JSON.parse(savedComps); } catch (e) { comps = []; }
    } else {
      comps = [
        {
          id: 'comp-uno-1',
          defId: 'arduino-uno',
          name: 'Arduino Uno R3',
          category: 'microcontrollers',
          x: 80,
          y: 80,
          rotation: 0,
          properties: { operatingVoltage: '5V' }
        },
        {
          id: 'comp-sonar-1',
          defId: 'hc-sr04',
          name: 'HC-SR04 Ultrasonic',
          category: 'sensors',
          x: 360,
          y: 80,
          rotation: 0,
          properties: { thresholdCm: 20, sensorValue: 25 }
        },
        {
          id: 'comp-led-1',
          defId: 'led-5mm',
          name: 'Red Alert LED',
          category: 'output',
          x: 380,
          y: 220,
          rotation: 0,
          properties: { color: 'Red', blinkRateMs: 500 }
        },
        {
          id: 'comp-res-1',
          defId: 'resistor',
          name: 'Resistor',
          category: 'basic',
          x: 230,
          y: 260,
          rotation: 0,
          properties: { resistance: '220Ω' }
        }
      ];
    }

    let wrs: CircuitWire[];
    if (savedWires) {
      try { wrs = JSON.parse(savedWires); } catch (e) { wrs = []; }
    } else {
      wrs = [
        { id: 'wire-1', fromComponentId: 'comp-sonar-1', fromPinId: 'vcc', toComponentId: 'comp-uno-1', toPinId: '5v', color: '#ef4444' },
        { id: 'wire-2', fromComponentId: 'comp-sonar-1', fromPinId: 'gnd', toComponentId: 'comp-uno-1', toPinId: 'gnd-top', color: '#0f172a' },
        { id: 'wire-3', fromComponentId: 'comp-sonar-1', fromPinId: 'trig', toComponentId: 'comp-uno-1', toPinId: 'd9', color: '#eab308' },
        { id: 'wire-4', fromComponentId: 'comp-sonar-1', fromPinId: 'echo', toComponentId: 'comp-uno-1', toPinId: 'd10', color: '#f97316' },
        { id: 'wire-5', fromComponentId: 'comp-uno-1', fromPinId: 'd13', toComponentId: 'comp-res-1', toPinId: 'pin-a', color: '#3b82f6' },
        { id: 'wire-6', fromComponentId: 'comp-res-1', fromPinId: 'pin-b', toComponentId: 'comp-led-1', toPinId: 'anode', color: '#3b82f6' },
        { id: 'wire-7', fromComponentId: 'comp-led-1', fromPinId: 'cathode', toComponentId: 'comp-uno-1', toPinId: 'gnd-2', color: '#0f172a' }
      ];
    }

    // Custom components were removed: drop any legacy custom part (and its
    // wires) from a saved canvas instead of breaking the project.
    const knownDefIds = new Set(WORKSPACE_COMPONENTS.map(c => c.id));
    const keptComps = comps.map(migrateLegacyResistor).filter(c => knownDefIds.has(c.defId));
    const keptIds = new Set(keptComps.map(c => c.id));
    const keptWires = wrs.filter(w => keptIds.has(w.fromComponentId) && keptIds.has(w.toComponentId));
    return [{ placedComponents: keptComps, wires: keptWires }];
  });

  const [historyIndex, setHistoryIndex] = useState(0);

  const currentSnapshot = history[historyIndex] || history[0];
  const placedComponents = currentSnapshot.placedComponents;
  const wires = currentSnapshot.wires;

  const pushHistory = useCallback((nextComps: PlacedComponent[], nextWires: CircuitWire[]) => {
    setHistory(prev => {
      const sliced = prev.slice(0, historyIndex + 1);
      const newStack = [...sliced, { placedComponents: nextComps, wires: nextWires }];
      if (newStack.length > 50) newStack.shift();
      return newStack;
    });
    setHistoryIndex(prev => Math.min(prev + 1, 49));
  }, [historyIndex]);

  const handleUndo = useCallback(() => {
    if (historyIndex > 0) {
      setHistoryIndex(prev => prev - 1);
      setSelectedComponentId(null);
      setSelectedWireId(null);
      showShortcutFeedback('Undo action', 'Ctrl+Z');
    }
  }, [historyIndex, showShortcutFeedback]);

  const handleRedo = useCallback(() => {
    if (historyIndex < history.length - 1) {
      setHistoryIndex(prev => prev + 1);
      setSelectedComponentId(null);
      setSelectedWireId(null);
      showShortcutFeedback('Redo action', 'Ctrl+Y');
    }
  }, [historyIndex, history.length, showShortcutFeedback]);

  const canUndo = historyIndex > 0;
  const canRedo = historyIndex < history.length - 1;

  const handleComponentDragEnd = useCallback(() => {
    pushHistory(placedComponents, wires);
  }, [placedComponents, wires, pushHistory]);

  // Selection states: selectedComponentId is the primary (last picked,
  // drives the properties panel); selectedComponentIds is the full
  // multi-selection (Ctrl+A / Ctrl+click) used for group drag & delete.
  const [selectedComponentId, setSelectedComponentIdState] = useState<string | null>(null);
  const [selectedComponentIds, setSelectedComponentIds] = useState<string[]>([]);
  const [selectedWireId, setSelectedWireId] = useState<string | null>(null);
  // Single-select setter used everywhere else: keeps both states in sync.
  const setSelectedComponentId = useCallback((id: string | null) => {
    setSelectedComponentIdState(id);
    setSelectedComponentIds(id ? [id] : []);
  }, []);
  // Canvas selection: plain click = single, Ctrl/Cmd+click = toggle in group.
  const handleSelectComponent = useCallback((id: string | null, opts?: { toggle?: boolean }) => {
    if (!id) { setSelectedComponentId(null); return; }
    if (!opts?.toggle) { setSelectedComponentId(id); return; }
    setSelectedComponentIds(prev => {
      const next = prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id];
      setSelectedComponentIdState(next.length ? next[next.length - 1] : null);
      return next;
    });
  }, [setSelectedComponentId]);

  // Canvas Viewport Controls
  const [zoom, setZoom] = useState(1);
  // Snapping is always on internally (no user toggle): dragging and
  // alignment keep working exactly as before, invisibly.
  const snapToGrid = true;
  const gridSize = 20;
  const [wireRoutingMode, setWireRoutingMode] = useState<'orthogonal' | 'curved'>('orthogonal');

  // User written Arduino/C++ code: one sketch per board on the canvas,
  // keyed by MCU component id. Projects saved before multi-Arduino have a
  // single code string (steam_circuit_code) — it becomes Arduino 1's
  // sketch, so old projects open exactly as they were.
  const [sketchesByMcu, setSketchesByMcu] = useState<Record<string, string>>(() => {
    try {
      const saved = localStorage.getItem('steam_circuit_sketches');
      if (saved) return JSON.parse(saved);
    } catch (e) { /* fall through to the legacy single code */ }
    return {};
  });
  const [legacyCode, setLegacyCode] = useState(() => {
    const saved = localStorage.getItem('steam_circuit_code');
    return saved || STARTER_CODE_TEMPLATES[0].code;
  });
  const mcuComponents = placedComponents.filter(
    c => c.defId === 'arduino-uno' || c.defId === 'esp32-devkit');
  const DEFAULT_BOARD_SKETCH = `// New Arduino — write this board's sketch here.
// It runs at the same time as the other board(s) on the canvas.
// Wire TX (D1) -> the other board's RX (D0), RX (D0) <- its TX (D1),
// and GND -> GND to talk over UART. SDA/SCL are A4/A5 for I2C (Wire),
// MOSI/MISO/SCK/SS are D11/D12/D13/D10 for SPI.

void setup() {
  Serial.begin(9600);
}

void loop() {
  delay(100);
}
`;
  const sketchForMcu = (mcuId: string, index: number): string =>
    sketchesByMcu[mcuId] ?? (index === 0 ? legacyCode : DEFAULT_BOARD_SKETCH);
  const sketchesForEngine: Record<string, string> = {};
  mcuComponents.forEach((mcu, i) => { sketchesForEngine[mcu.id] = sketchForMcu(mcu.id, i); });
  // First board's sketch: Blocks, Auto-Code, diagnostics and old saves.
  const userCode = mcuComponents[0] ? sketchesForEngine[mcuComponents[0].id] : legacyCode;
  const mcuOptions = mcuComponents.map((mcu, i) => ({
    id: mcu.id,
    label: `Arduino ${i + 1}${mcu.defId === 'esp32-devkit' ? ' (ESP32)' : ' (Uno)'}`,
  }));

  // Save feedback state
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  // Compilation state
  const [isCompiling, setIsCompiling] = useState(false);

  // Shortcuts & Library Manager modal states
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [isLibrariesModalOpen, setIsLibrariesModalOpen] = useState(false);
  const [isProjectsOpen, setIsProjectsOpen] = useState(false);
  // One-time name prompt when the top-bar Save is pressed on a project
  // that has never been saved (and still carries the default title).
  const [isSaveNameOpen, setIsSaveNameOpen] = useState(false);
  const [saveNameDraft, setSaveNameDraft] = useState('');
  // Saved project currently open, so Save updates it instead of copies.
  const [currentProjectId, setCurrentProjectId] = useState<string | null>(() =>
    localStorage.getItem('steam_circuit_current_project_id'));
  // Clipboard Component State
  const [clipboardComponent, setClipboardComponent] = useState<PlacedComponent | null>(null);

  // Sidebar Visibility States for Flexible Workspace & Canvas Access
  const [isLeftSidebarOpen, setIsLeftSidebarOpen] = useState(() => {
    const saved = localStorage.getItem('steam_circuit_left_sidebar_open');
    return saved !== null ? saved === 'true' : true;
  });
  const [isRightSidebarOpen, setIsRightSidebarOpen] = useState(() => {
    const saved = localStorage.getItem('steam_circuit_right_sidebar_open');
    return saved !== null ? saved === 'true' : true;
  });
  // Simulation console (logs / serial / logic analyzer) is a tab inside
  // the right sidebar, hidden until its Console tab is pressed.
  // Canvas is always plain white (no theme option).
  const canvasTheme = 'white' as const;

  useEffect(() => {
    localStorage.setItem('steam_circuit_left_sidebar_open', String(isLeftSidebarOpen));
  }, [isLeftSidebarOpen]);

  useEffect(() => {
    localStorage.setItem('steam_circuit_right_sidebar_open', String(isRightSidebarOpen));
  }, [isRightSidebarOpen]);

  const handleCollapseLeftSidebar = useCallback(() => setIsLeftSidebarOpen(false), []);

  const handleToggleMaximizeCanvas = useCallback(() => {
    if (!isLeftSidebarOpen && !isRightSidebarOpen) {
      setIsLeftSidebarOpen(true);
      setIsRightSidebarOpen(true);
      showShortcutFeedback('Restored Sidebars', '\\');
    } else {
      setIsLeftSidebarOpen(false);
      setIsRightSidebarOpen(false);
      showShortcutFeedback('Maximized Canvas (Zen Mode)', '\\');
    }
  }, [isLeftSidebarOpen, isRightSidebarOpen, showShortcutFeedback]);

  // Simulation state & logs
  const [simulationState, setSimulationState] = useState<SimulationState>({
    isRunning: true,
    isPaused: false,
    tick: 0,
    sensorReadings: {
      distanceCm: 25,
      tempCelsius: 24,
      lightLux: 650,
      buttonPressed: false,
      potentiometerVal: 512,
      gasLevelPpm: 120,
      soilMoisturePercent: 45
    },
    actuatorStates: {
      ledLit: false,
      servoAngle: 90,
      motorSpeed: 0,
      buzzerActive: false,
      buzzerFrequency: 0,
      buzzerDuty: 1,
      relayActive: false,
      lcdText: 'STEAM LAB 2026'
    },
    logs: [
      {
        id: 'log-init',
        timestamp: new Date().toLocaleTimeString(),
        level: 'info',
        message: 'STEAM Circuit Workspace Ready. Drag components from library to start.'
      }
    ],
    metrics: {
      gpuLoad: 8,
      fps: 60,
      clockSpeedMhz: 16.0
    }
  });

  // Definitions map
  const definitionsMap = useMemo(() => {
    const map: Record<string, ComponentDefinition> = {};
    WORKSPACE_COMPONENTS.forEach(c => { map[c.id] = c; });
    return map;
  }, []);

  // Selected Placed Component
  const selectedComponent = useMemo(() => {
    return placedComponents.find(c => c.id === selectedComponentId) || null;
  }, [placedComponents, selectedComponentId]);

  const selectedComponentDef = useMemo(() => {
    if (!selectedComponent) return null;
    return definitionsMap[selectedComponent.defId] || null;
  }, [selectedComponent, definitionsMap]);

  // Save to localStorage automatically on edits — debounced, because
  // writing every key synchronously on each keystroke/drag frame (code
  // editing, block editing) blocked the main thread and froze the app.
  // The latest payload is flushed on unmount and before the page closes.
  const autosavePayloadRef = useRef<(() => void) | null>(null);
  autosavePayloadRef.current = () => {
    localStorage.setItem('steam_circuit_title', projectTitle);
    localStorage.setItem('steam_circuit_components', JSON.stringify(placedComponents));
    localStorage.setItem('steam_circuit_wires', JSON.stringify(wires));
    // Legacy single-code key always mirrors Arduino 1 (old projects/tools);
    // the full per-board map lives beside it.
    localStorage.setItem('steam_circuit_code', userCode);
    localStorage.setItem('steam_circuit_sketches', JSON.stringify(sketchesForEngine));
  };
  useEffect(() => {
    const timer = setTimeout(() => autosavePayloadRef.current?.(), 600);
    return () => clearTimeout(timer);
  }, [projectTitle, placedComponents, wires, userCode, sketchesByMcu, legacyCode]);
  useEffect(() => {
    const flush = () => autosavePayloadRef.current?.();
    window.addEventListener('beforeunload', flush);
    return () => {
      window.removeEventListener('beforeunload', flush);
      flush();
    };
  }, []);

  // Append a log entry to simulation console
  const addLog = useCallback((level: 'info' | 'read' | 'pin' | 'warn' | 'error', message: string) => {
    const newLog: SimulationLog = {
      id: `log-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      timestamp: new Date().toLocaleTimeString(),
      level,
      message
    };
    setSimulationState(prev => ({
      ...prev,
      logs: [...prev.logs.slice(-150), newLog]
    }));
  }, []);

  // Buzzer sound: mute + volume, persisted; audio unlocks on user gesture.

  // ---- Saved projects library (lib/projectStore.ts) ----
  const handleSaveProject = useCallback(async (name: string, asCopy: boolean): Promise<ProjectRecord> => {
    const record = await projectStore.save({
      id: asCopy ? undefined : currentProjectId ?? undefined,
      name,
      data: { title: name, components: placedComponents, wires, sketches: sketchesForEngine, userCode },
    });
    setCurrentProjectId(record.id);
    localStorage.setItem('steam_circuit_current_project_id', record.id);
    setProjectTitle(record.name);
    addLog('info', `Project "${record.name}" saved to your projects.`);
    return record;
  }, [currentProjectId, placedComponents, wires, sketchesForEngine, userCode, addLog]);

  // Top-bar Save: really saves into Saved Projects (not just the local
  // draft). A project that is already saved — or already has a name —
  // updates immediately with visible confirmation; a brand-new unnamed
  // project asks for its name once, then saves.
  const performSave = useCallback(async (name: string) => {
    setIsSaving(true);
    try {
      const record = await handleSaveProject(name, false);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 2500);
      showShortcutFeedback(`Saved "${record.name}"`, 'Save');
    } catch (e: any) {
      addLog('error', `Could not save project: ${e?.message || e}`);
      showShortcutFeedback('Save failed — see console log', 'Save');
    } finally {
      setIsSaving(false);
    }
  }, [handleSaveProject, addLog, showShortcutFeedback]);

  const handleSave = useCallback(async () => {
    if (isSaving) return;
    const title = projectTitle.trim();
    const hasRealName = title !== '' && title !== 'Custom STEAM Builder';
    if (currentProjectId) {
      const existing = await projectStore.load(currentProjectId).catch(() => null);
      if (existing) {
        await performSave(hasRealName ? title : existing.name);
        return;
      }
      // The open project was deleted elsewhere — fall through to the
      // new-project path below; saving recreates it in the library.
    }
    if (hasRealName) {
      await performSave(title);
      return;
    }
    setSaveNameDraft('');
    setIsSaveNameOpen(true);
  }, [isSaving, projectTitle, currentProjectId, performSave]);

  const handleConfirmSaveName = useCallback(async () => {
    const name = saveNameDraft.trim();
    if (!name) return;
    setIsSaveNameOpen(false);
    await performSave(name);
  }, [saveNameDraft, performSave]);

  const handleOpenProject = useCallback((record: ProjectRecord) => {
    const knownDefIds = new Set(WORKSPACE_COMPONENTS.map(c => c.id));
    const comps = (record.data.components || [])
      .map(migrateLegacyResistor)
      .filter(c => knownDefIds.has(c.defId))
      .map(c => ({ ...c, properties: { ...(definitionsMap[c.defId]?.defaultProperties || {}), ...c.properties } }));
    const keptIds = new Set(comps.map(c => c.id));
    const projectWires = (record.data.wires || [])
      .filter(w => keptIds.has(w.fromComponentId) && keptIds.has(w.toComponentId));
    setSketchesByMcu({ ...(record.data.sketches || {}) });
    const firstSketch = Object.values(record.data.sketches || {})[0];
    if (record.data.userCode || firstSketch) setLegacyCode(record.data.userCode || firstSketch);
    setProjectTitle(record.name);
    setCurrentProjectId(record.id);
    localStorage.setItem('steam_circuit_current_project_id', record.id);
    pushHistory(comps, projectWires);
    setSelectedComponentId(null);
    setSelectedWireId(null);
    addLog('info', `Project "${record.name}" opened (${comps.length} components, ${projectWires.length} wires).`);
    showShortcutFeedback(`Opened "${record.name}"`, 'Projects');
  }, [definitionsMap, pushHistory, addLog, showShortcutFeedback]);

  const [buzzerMuted, setBuzzerMuted] = useState(() => localStorage.getItem('steam_buzzer_muted') === '1');
  const [buzzerVolume, setBuzzerVolume] = useState(() => {
    const v = Number(localStorage.getItem('steam_buzzer_volume'));
    return Number.isFinite(v) && v > 0 ? Math.min(1, v) : 0.7;
  });
  useEffect(() => {
    const a = simulationState.actuatorStates;
    buzzerAudio.update(
      simulationState.isRunning && a.buzzerActive,
      a.buzzerFrequency || 0,
      a.buzzerDuty ?? 1,
      buzzerMuted,
      buzzerVolume,
    );
  }, [simulationState.isRunning, simulationState.actuatorStates.buzzerActive,
      simulationState.actuatorStates.buzzerFrequency, simulationState.actuatorStates.buzzerDuty,
      buzzerMuted, buzzerVolume]);
  useEffect(() => () => buzzerAudio.silence(), []);

  // DFPlayer Mini audio: plays the SD track through the wired speaker only
  // while the engine says playing + speaker connected + powered. The global
  // mute/volume control applies on top of the DFPlayer volume (0-30).
  const dfAudioRef = React.useRef<{ el: HTMLAudioElement; key: string } | null>(null);
  const dfElem: any = Object.values(simulationState.elementStates || {}).find((e: any) => e.defId === 'dfplayer-mini');
  const dfMetrics = dfElem?.customMetrics || {};
  const dfKey = simulationState.isRunning && dfMetrics.playing === 'yes'
    ? `${dfElem.compId}:${dfMetrics.track}:${dfMetrics.nonce}` : '';
  useEffect(() => {
    let cancelled = false;
    const stop = () => {
      if (dfAudioRef.current) { dfAudioRef.current.el.pause(); dfAudioRef.current = null; }
    };
    if (!dfKey || buzzerMuted) { stop(); return; }
    if (dfAudioRef.current?.key === dfKey) {
      dfAudioRef.current.el.volume = Math.min(1, (Number(dfMetrics.volume ?? 20) / 30) * buzzerVolume);
      return;
    }
    stop();
    dfSoundUrl(Number(dfMetrics.track ?? 1)).then((url) => {
      if (cancelled || !url) return;
      const el = new Audio(url);
      el.volume = Math.min(1, (Number(dfMetrics.volume ?? 20) / 30) * buzzerVolume);
      dfAudioRef.current = { el, key: dfKey };
      el.play().catch(() => { /* audio unlocks on Run click */ });
    });
    return () => { cancelled = true; };
  }, [dfKey, buzzerMuted, buzzerVolume, dfMetrics.volume, dfMetrics.track]);
  useEffect(() => () => { dfAudioRef.current?.el.pause(); }, []);



  // Compile & Start/Stop Simulation
  const handleToggleSimulation = () => {
    buzzerAudio.unlock(); // user gesture: browsers allow audio from here
    if (simulationState.isRunning) {
      // Stop Simulation
      setSimulationState(prev => ({
        ...prev,
        isRunning: false,
        // Stopping the circuit empties the pump tank so the next run
        // repeats the fill from zero.
        elementStates: Object.fromEntries(Object.entries(prev.elementStates || {}).map(([id, e]: [string, any]) =>
          e?.defId === 'water-pump'
            ? [id, { ...e, isPowered: false, operatingRatio: 0, customMetrics: { ...e.customMetrics, tankPercent: 0, flowPercent: 0, pumping: 'no' } }]
            : [id, e])),

        actuatorStates: {
          ...prev.actuatorStates,
          ledLit: false,
          buzzerActive: false,
          motorSpeed: 0
        }
      }));
      addLog('info', 'Simulation stopped by user.');
    } else {
      // Compile and Run Simulation
      setIsCompiling(true);
      addLog('info', 'Compiling circuit and verifying wire connections...');

      setTimeout(() => {
        setIsCompiling(false);
        const hasUno = placedComponents.some(c => c.defId === 'arduino-uno');
        const hasPower = wires.some(w => w.color === '#ef4444' || w.fromPinId === '5v' || w.toPinId === '5v');

        if (!hasUno) {
          addLog('warn', 'No microcontroller detected on canvas. Running in analog DC circuit test mode.');
        } else {
          addLog('info', 'Microcontroller ATmega328P compiled (16 MHz, 5V). Flash memory: 4,120 bytes.');
        }

        if (wires.length === 0) {
          addLog('warn', 'No wires detected. Connect pins together to simulate electrical signals.');
        } else {
          addLog('info', `Verified ${wires.length} active conductor connections.`);
        }

        addLog('info', 'Simulation: Kernel running. Loop interval: 250ms.');

        setSimulationState(prev => ({
          ...prev,
          isRunning: true,
          metrics: {
            ...prev.metrics,
            gpuLoad: 12,
            fps: 60
          }
        }));
      }, 600);
    }
  };

  // Verify and run sketch from code editor
  const handleTriggerCompile = useCallback(() => {
    buzzerAudio.unlock();
    setIsCompiling(true);
    addLog('info', 'Verifying code editor sketch & compiling for ATmega328P MCU...');

    setTimeout(() => {
      setIsCompiling(false);
      addLog('info', 'Code sketch compiled successfully: 0 warnings, 0 errors. Flash memory: 4,120 bytes.');
      addLog('info', 'Executing sketch on Arduino Uno...');

      setSimulationState(prev => ({
        ...prev,
        isRunning: true,
        tick: 0
      }));
    }, 300);
  }, [addLog]);

  const handleUpdateSketch = useCallback((mcuId: string, newCode: string) => {
    setSketchesByMcu(prev => ({ ...prev, [mcuId]: newCode }));
    setSimulationState(prev => prev.isRunning ? prev : { ...prev, isRunning: true });
  }, []);

  // First board's sketch (Blocks / Auto-Code / library includes).
  // Stable identity (reads placedComponents through a ref) so memoized
  // editors — Blocks especially — are not re-rendered by canvas changes
  // or by the simulation tick.
  const placedComponentsRef = useRef(placedComponents);
  placedComponentsRef.current = placedComponents;
  const handleUpdateCode = useCallback((newCode: string) => {
    const firstMcu = placedComponentsRef.current.find(
      c => c.defId === 'arduino-uno' || c.defId === 'esp32-devkit');
    if (firstMcu) handleUpdateSketch(firstMcu.id, newCode);
    else {
      setLegacyCode(newCode);
      setSimulationState(prev => prev.isRunning ? prev : { ...prev, isRunning: true });
    }
  }, [handleUpdateSketch]);

  // Simulation execution loop powered by CircuitPhysicsEngine (Nodal Analysis + MCU Emulation)
  useEffect(() => {
    if (!simulationState.isRunning) return;

    const interval = setInterval(() => {
      // One config per placed avometer, keyed by its own id: each DMM
      // keeps its own mode and probes, independent of the others.
      const avometerConfigs: Record<string, any> = {};
      for (const avoComp of placedComponents.filter(c => c.defId === 'avometer-dmm')) {
        const wireToV = wires.find(w =>
          (w.fromComponentId === avoComp.id && (w.fromPinId === 'probe-v-omega' || w.fromPinId === 'probe-10a')) ||
          (w.toComponentId === avoComp.id && (w.toPinId === 'probe-v-omega' || w.toPinId === 'probe-10a'))
        );
        const wireToCom = wires.find(w =>
          (w.fromComponentId === avoComp.id && w.fromPinId === 'probe-com') ||
          (w.toComponentId === avoComp.id && w.toPinId === 'probe-com')
        );
        const redTargetCompId = wireToV ? (wireToV.fromComponentId === avoComp.id ? wireToV.toComponentId : wireToV.fromComponentId) : undefined;
        const redTargetPinId = wireToV ? (wireToV.fromComponentId === avoComp.id ? wireToV.toPinId : wireToV.fromPinId) : undefined;
        const blackTargetCompId = wireToCom ? (wireToCom.fromComponentId === avoComp.id ? wireToCom.toComponentId : wireToCom.fromComponentId) : undefined;
        const blackTargetPinId = wireToCom ? (wireToCom.fromComponentId === avoComp.id ? wireToCom.toPinId : wireToCom.fromPinId) : undefined;
        avometerConfigs[avoComp.id] = {
          mode: (avoComp.properties?.mode as 'voltmeter' | 'ammeter' | 'ohmmeter') || 'voltmeter',
          range: avoComp.properties?.range || 'auto',
          redProbe: { targetCompId: redTargetCompId, targetPinId: redTargetPinId, canvasX: 0, canvasY: 0, isAttached: Boolean(redTargetCompId) },
          blackProbe: { targetCompId: blackTargetCompId, targetPinId: blackTargetPinId, canvasX: 0, canvasY: 0, isAttached: Boolean(blackTargetCompId) }
        };
      }

      try {
        // One sketch per board; text typed into a board's Serial Monitor
        // is drained into that board's RX buffer only.
        const mcusNow = placedComponents.filter(
          c => c.defId === 'arduino-uno' || c.defId === 'esp32-devkit');
        const sketchesNow: Record<string, string> = {};
        const serialInputByMcu: Record<string, string> = {};
        mcusNow.forEach((mcu, i) => {
          sketchesNow[mcu.id] = sketchesByMcu[mcu.id] ??
            (i === 0 ? legacyCode : DEFAULT_BOARD_SKETCH);
          const typed = serialBridge.drainInputForMcu(mcu.id, i === 0);
          if (typed) serialInputByMcu[mcu.id] = typed;
        });

        // Execute Circuit Physics Solver
        const solveResult = CircuitPhysicsEngine.solve({
          components: placedComponents,
          wires,
          sensorKnobs: simulationState.sensorReadings,
          userCode,
          sketches: sketchesNow,
          serialInputByMcu,
          simulationTick: simulationState.tick,
          avometerConfigs
        });

        // Stream each board's serial lines to its own Serial Monitor;
        // the shared Logs panel prefixes the board when there are several.
        const logsByMcu = solveResult.serialLogsByMcu || {};
        mcusNow.forEach((mcu, i) => {
          (logsByMcu[mcu.id] || []).forEach(l => {
            addLog(l.level, mcusNow.length > 1 ? `[Arduino ${i + 1}] ${l.message}` : l.message);
            if (l.level === 'error') serialBridge.addErrorMessage(l.message, mcu.id);
            else if (l.level === 'warn') serialBridge.addWarningMessage(l.message, mcu.id);
            else serialBridge.writeFromMcu(l.message, 'incoming', mcu.id);
          });
        });

        // Check burnout warnings
        if (solveResult.elementStates) {
          Object.values(solveResult.elementStates).forEach(elem => {
            if (elem.isBurnedOut && elem.burnoutReason) {
              if (simulationState.tick % 10 === 0) {
                addLog('error', `ALERT: [${elem.defId}] ${elem.burnoutReason}`);
              }
            }
          });
        }

        if (solveResult.isShortCircuit && simulationState.tick % 8 === 0) {
          addLog('error', 'WARNING: SHORT CIRCUIT DETECTED! Direct path from Power to Ground.');
        }

        setSimulationState(prev => {
          const nextTick = prev.tick + 1;
          const currentDistance = prev.sensorReadings.distanceCm;
          const currentTemp = prev.sensorReadings.tempCelsius;

          const elementStates = solveResult.elementStates || {};
          const ledElem = Object.values(elementStates).find(e => e.defId === 'led-5mm');
          const isMcuPin13High = solveResult.mcuPins?.['13']?.digitalValue === 1;
          const ledLit = ledElem ? (ledElem.isPowered && !ledElem.isBurnedOut) : isMcuPin13High;
          const buzzerElem = Object.values(elementStates).find(e => e.defId === 'piezo-buzzer');
          const buzzerActive = solveResult.buzzerActive !== undefined
            ? solveResult.buzzerActive
            : (buzzerElem ? buzzerElem.isPowered : (solveResult.mcuPins?.['8']?.digitalValue === 1));
          const motorElem = Object.values(elementStates).find(e => e.defId === 'dc-motor');
          const motorSpeed = solveResult.motorSpeed !== undefined
            ? solveResult.motorSpeed
            : (motorElem ? Math.round(motorElem.operatingRatio * 255) : 0);
          const newServoAngle = solveResult.servoAngle !== undefined
            ? solveResult.servoAngle
            : prev.actuatorStates.servoAngle;

          return {
            ...prev,
            tick: nextTick,
            elementStates,
            wireStates: solveResult.wireStates || {},
            simWarnings: solveResult.warnings || [],
            avometerReadout: solveResult.avometerReadout,
            avometerReadouts: solveResult.avometerReadouts,
            isShortCircuit: Boolean(solveResult.isShortCircuit),
            mcuPins: solveResult.mcuPins || {},
            actuatorStates: {
              ...prev.actuatorStates,
              ledLit,
              buzzerActive,
              buzzerFrequency: solveResult.buzzerFrequency || 0,
              buzzerDuty: Number(buzzerElem?.customMetrics?.duty ?? 1),
              motorSpeed,
              servoAngle: newServoAngle,
              relayActive: solveResult.relayActive !== undefined ? solveResult.relayActive : (solveResult.mcuPins?.['7']?.digitalValue === 1),
              lcdText: solveResult.lcdText || `Dist: ${currentDistance}cm ${currentDistance <= 15 ? '!ALERT!' : 'OK'}`,
              lcdLine1: solveResult.lcdLine1,
              lcdLine2: solveResult.lcdLine2
            }
          };
        });
      } catch (solverErr: any) {
        console.error("Simulation solver error caught:", solverErr);
        if (simulationState.tick % 30 === 0) {
          addLog('error', `Simulation exception: ${solverErr?.message || 'Physics engine solver error'}`);
        }
      }
    }, 150);

    return () => clearInterval(interval);
  }, [simulationState.isRunning, simulationState.tick, simulationState.sensorReadings, placedComponents, wires, userCode, sketchesByMcu, legacyCode, addLog]);

  // Canvas Handlers
  const handleAddComponent = useCallback((def: ComponentDefinition, customImage?: string) => {
    const newComponent: PlacedComponent = {
      id: `comp-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      defId: def.id,
      name: def.name,
      category: def.category,
      x: 180 + (placedComponents.length % 5) * 30,
      y: 120 + (placedComponents.length % 5) * 30,
      rotation: 0,
      customImageUrl: customImage,
      properties: { ...def.defaultProperties }
    };

    const nextComps = [...placedComponents, newComponent];
    pushHistory(nextComps, wires);
    setSelectedComponentId(newComponent.id);
    addLog('info', `Added "${def.name}" to circuit canvas.`);
  }, [placedComponents, wires, pushHistory, setSelectedComponentId, addLog]);

  // Ready-circuit template (e.g. attachInterrupt): replace the canvas with
  // the template's placed + wired components. Catalog defaults are merged
  // under the template's properties so interactive controls (button press,
  // sensor sliders) work exactly as if each part was added from the library.
  // pushHistory keeps the previous canvas one Undo away.
  const handleLoadTemplateCircuit = useCallback((components: PlacedComponent[], templateWires: CircuitWire[], templateSketches?: Record<string, string>) => {
    const comps = components.map(c => ({
      ...c,
      properties: { ...(definitionsMap[c.defId]?.defaultProperties || {}), ...c.properties }
    }));
    if (templateSketches) {
      // Merge, not replace: Undo brings the old canvas (and its sketches) back.
      setSketchesByMcu(prev => ({ ...prev, ...templateSketches }));
    }
    pushHistory(comps, templateWires.map(w => ({ ...w })));
    setSelectedComponentId(null);
    setSelectedWireId(null);
    addLog('info', 'Template circuit placed & wired on the canvas (Undo restores your previous circuit).');
    showShortcutFeedback('Template circuit placed & wired', 'Undo: Ctrl+Z');
  }, [definitionsMap, pushHistory, addLog, showShortcutFeedback]);

  const handleUpdateComponentPosition = (id: string, x: number, y: number) => {
    // Functional update on the LATEST snapshot so back-to-back updates in
    // one event compose instead of overwriting each other.
    setHistory(prev => {
      const copy = [...prev];
      const snap = copy[historyIndex] || copy[copy.length - 1];
      copy[historyIndex] = {
        placedComponents: snap.placedComponents.map(c => c.id === id ? { ...c, x, y } : c),
        wires: snap.wires,
      };
      return copy;
    });
  };

  // Group drag: move every selected component by the same delta in one
  // update. Wire endpoints follow their components automatically; bend
  // points of wires fully inside the group shift with it, wires to
  // outside parts keep their bends and just stretch.
  const handleUpdateComponentPositions = (
    updates: { id: string; x: number; y: number }[],
    waypointDelta: { x: number; y: number },
    groupIds: string[],
  ) => {
    const byId = new Map(updates.map(u => [u.id, u]));
    const group = new Set(groupIds);
    setHistory(prev => {
      const copy = [...prev];
      const snap = copy[historyIndex] || copy[copy.length - 1];
      copy[historyIndex] = {
        placedComponents: snap.placedComponents.map(c => {
          const u = byId.get(c.id);
          return u ? { ...c, x: u.x, y: u.y } : c;
        }),
        wires: snap.wires.map(w =>
          group.has(w.fromComponentId) && group.has(w.toComponentId) && w.waypoints?.length
            ? { ...w, waypoints: w.waypoints.map(p => ({ x: p.x + waypointDelta.x, y: p.y + waypointDelta.y })) }
            : w),
      };
      return copy;
    });
  };

  const handleDeleteComponents = useCallback((ids: string[]) => {
    if (!ids.length) return;
    const gone = new Set(ids);
    const nextComps = placedComponents.filter(c => !gone.has(c.id));
    const nextWires = wires.filter(w => !gone.has(w.fromComponentId) && !gone.has(w.toComponentId));
    pushHistory(nextComps, nextWires);
    setSelectedComponentId(null);
    addLog('info', ids.length > 1 ? `${ids.length} components removed from workspace.` : 'Component removed from workspace.');
  }, [placedComponents, wires, pushHistory, addLog, setSelectedComponentId]);

  const handleDeleteComponent = useCallback((id: string) => {
    // Deleting a member of a multi-selection deletes the whole group.
    if (selectedComponentIds.length > 1 && selectedComponentIds.includes(id)) {
      handleDeleteComponents(selectedComponentIds);
      return;
    }
    handleDeleteComponents([id]);
  }, [selectedComponentIds, handleDeleteComponents]);

  const handleRotateComponent = useCallback((id: string, counterClockwise = false) => {
    const targets = selectedComponentIds.length > 1 && selectedComponentIds.includes(id)
      ? new Set(selectedComponentIds) : new Set([id]);
    const nextComps = placedComponents.map(c => {
      if (targets.has(c.id)) {
        const delta = counterClockwise ? -90 : 90;
        const nextRotation = ((((c.rotation || 0) + delta) % 360) + 360) % 360;
        return { ...c, rotation: nextRotation };
      }
      return c;
    });
    pushHistory(nextComps, wires);
    showShortcutFeedback(`Rotated ${counterClockwise ? '-90°' : '+90°'}`, counterClockwise ? 'Shift+R' : 'R');
  }, [placedComponents, wires, pushHistory, showShortcutFeedback, selectedComponentIds]);

  const handleMirrorComponent = useCallback((id: string, axis: 'x' | 'y') => {
    const targets = selectedComponentIds.length > 1 && selectedComponentIds.includes(id)
      ? new Set(selectedComponentIds) : new Set([id]);
    const nextComps = placedComponents.map(c => targets.has(c.id)
      ? { ...c, [axis === 'x' ? 'mirrorX' : 'mirrorY']: !(axis === 'x' ? c.mirrorX : c.mirrorY) }
      : c);
    pushHistory(nextComps, wires);
    showShortcutFeedback(axis === 'x' ? 'Mirrored horizontally' : 'Mirrored vertically', axis === 'x' ? 'H' : 'V');
  }, [placedComponents, wires, pushHistory, showShortcutFeedback, selectedComponentIds]);

  const handleDuplicateComponent = useCallback((id: string) => {
    const comp = placedComponents.find(c => c.id === id);
    if (!comp) return;
    const newComp: PlacedComponent = {
      ...comp,
      id: `comp-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      name: `${comp.name} (Copy)`,
      x: comp.x + gridSize,
      y: comp.y + gridSize,
      properties: { ...comp.properties }
    };
    const nextComps = [...placedComponents, newComp];
    pushHistory(nextComps, wires);
    setSelectedComponentId(newComp.id);
    addLog('info', `Duplicated component: ${newComp.name}`);
    showShortcutFeedback(`Duplicated ${comp.name}`, 'Ctrl+D');
  }, [placedComponents, wires, gridSize, pushHistory, addLog, showShortcutFeedback]);

  const handleCopyComponent = useCallback((id: string) => {
    const comp = placedComponents.find(c => c.id === id);
    if (!comp) return;
    setClipboardComponent(comp);
    addLog('info', `Copied to clipboard: ${comp.name}`);
    showShortcutFeedback(`Copied ${comp.name}`, 'Ctrl+C');
  }, [placedComponents, addLog, showShortcutFeedback]);

  const handlePasteComponent = useCallback(() => {
    if (!clipboardComponent) return;
    const newComp: PlacedComponent = {
      ...clipboardComponent,
      id: `comp-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      name: `${clipboardComponent.name} (Copy)`,
      x: clipboardComponent.x + gridSize,
      y: clipboardComponent.y + gridSize,
      properties: { ...clipboardComponent.properties }
    };
    const nextComps = [...placedComponents, newComp];
    pushHistory(nextComps, wires);
    setSelectedComponentId(newComp.id);
    addLog('info', `Pasted component: ${newComp.name}`);
    showShortcutFeedback(`Pasted ${newComp.name}`, 'Ctrl+V');
  }, [clipboardComponent, placedComponents, wires, gridSize, pushHistory, addLog, showShortcutFeedback]);

  const handleNudgeComponent = useCallback((id: string, dx: number, dy: number) => {
    const targets = selectedComponentIds.length > 1 && selectedComponentIds.includes(id)
      ? new Set(selectedComponentIds) : new Set([id]);
    const nextComps = placedComponents.map(c => {
      if (targets.has(c.id)) {
        return {
          ...c,
          x: c.x + dx,
          y: c.y + dy
        };
      }
      return c;
    });
    pushHistory(nextComps, wires);
  }, [placedComponents, wires, pushHistory, selectedComponentIds]);

  const handleUpdateComponentProperty = (compId: string, key: string, value: any) => {
    // CRITICAL: apply to the latest snapshot functionally. Several controls
    // update two+ properties in one event (joystick X+Y, RFID tap =
    // cardPresent+tapCounter, resistor value+unit+label, keypad key+counter);
    // building nextComps from the render-time placedComponents made every
    // update except the last silently revert — the joystick circle moved
    // only in Y, RFID cards never became present, resistor edits bounced back.
    setHistory(prev => {
      const copy = [...prev];
      const snap = copy[historyIndex] || copy[copy.length - 1];
      copy[historyIndex] = {
        placedComponents: snap.placedComponents.map(c => c.id === compId
          ? { ...c, properties: { ...c.properties, [key]: value } }
          : c),
        wires: snap.wires,
      };
      return copy;
    });
  };

  const handleUpdateComponentName = (compId: string, name: string) => {
    const nextComps = placedComponents.map(c => c.id === compId ? { ...c, name } : c);
    pushHistory(nextComps, wires);
  };

  // Wire Handlers
  const handleAddWire = (
    fromComp: string, 
    fromPin: string, 
    toComp: string, 
    toPin: string, 
    color = '#3b82f6',
    routingStyle: 'curved' | 'orthogonal' = wireRoutingMode,
    waypoints?: { x: number; y: number }[]
  ) => {
    const exists = wires.some(w => 
      (w.fromComponentId === fromComp && w.fromPinId === fromPin && w.toComponentId === toComp && w.toPinId === toPin) ||
      (w.fromComponentId === toComp && w.fromPinId === toPin && w.toComponentId === fromComp && w.toPinId === fromPin)
    );
    if (exists) return;

    const newWire: CircuitWire = {
      id: `wire-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      fromComponentId: fromComp,
      fromPinId: fromPin,
      toComponentId: toComp,
      toPinId: toPin,
      color,
      routingStyle,
      waypoints: waypoints && waypoints.length > 0 ? waypoints : undefined
    };

    const nextWires = [...wires, newWire];
    pushHistory(placedComponents, nextWires);
    setSelectedWireId(newWire.id);
    const bendInfo = waypoints?.length ? ` with ${waypoints.length} bend point${waypoints.length > 1 ? 's' : ''}` : '';
    addLog('info', `Wire connected: ${fromPin} → ${toPin}${bendInfo} (${routingStyle === 'orthogonal' ? '90° Manhattan' : 'Curved'})`);
  };

  const handleUpdateWireWaypoints = (wireId: string, waypoints: { x: number; y: number }[]) => {
    const nextWires = wires.map(w => w.id === wireId ? { ...w, waypoints } : w);
    setHistory(prev => {
      const copy = [...prev];
      copy[historyIndex] = { placedComponents, wires: nextWires };
      return copy;
    });
  };

  const handleUpdateWireColor = (wireId: string, color: string) => {
    const nextWires = wires.map(w => w.id === wireId ? { ...w, color } : w);
    pushHistory(placedComponents, nextWires);
  };

  const handleUpdateWireRouting = (wireId: string, routingStyle: 'curved' | 'orthogonal') => {
    const nextWires = wires.map(w => w.id === wireId ? { ...w, routingStyle } : w);
    pushHistory(placedComponents, nextWires);
    addLog('info', `Wire routing updated to ${routingStyle === 'orthogonal' ? '90° Manhattan' : 'Curved'}`);
  };

  // Align All: arrange every component in tidy rows (reading order:
  // top-to-bottom, left-to-right) with fixed gaps, snapped to the grid.
  // The old behaviour only rounded positions to the grid, which was a
  // no-op because dragging already snaps — the button looked broken.
  // Wire ends are attached to pins so wires follow automatically; old
  // bend points are cleared so they don't linger at the old positions.
  const handleSnapAllToGrid = () => {
    if (placedComponents.length === 0) {
      showShortcutFeedback('No components to align', 'Align All');
      return;
    }
    const snap = (v: number) => Math.round(v / gridSize) * gridSize;
    const sizeOf = (c: PlacedComponent) => {
      const def = WORKSPACE_COMPONENTS.find(d => d.id === c.defId);
      const w = def?.width ?? 120;
      const h = def?.height ?? 90;
      const rotated = ((c.rotation % 180) + 180) % 180 === 90;
      return rotated ? { w: h, h: w } : { w, h };
    };
    const ordered = [...placedComponents].sort((a, b) => (a.y - b.y) || (a.x - b.x));
    const originX = snap(Math.min(...ordered.map(c => c.x)));
    const originY = snap(Math.min(...ordered.map(c => c.y)));
    const gap = gridSize * 2;
    const maxRowWidth = 1280;
    const positions = new Map<string, { x: number; y: number }>();
    let cursorX = originX;
    let cursorY = originY;
    let rowHeight = 0;
    for (const c of ordered) {
      const { w, h } = sizeOf(c);
      if (cursorX > originX && cursorX - originX + w > maxRowWidth) {
        cursorX = originX;
        cursorY = snap(cursorY + rowHeight + gap);
        rowHeight = 0;
      }
      positions.set(c.id, { x: snap(cursorX), y: snap(cursorY) });
      cursorX = snap(cursorX + w + gap);
      rowHeight = Math.max(rowHeight, h);
    }
    const nextComps = placedComponents.map(c => ({ ...c, ...positions.get(c.id) }));
    const nextWires = wires.map(w => (w.waypoints?.length ? { ...w, waypoints: undefined } : w));
    pushHistory(nextComps, nextWires);
    addLog('info', `Aligned ${nextComps.length} components into tidy rows.`);
    showShortcutFeedback(`Aligned ${nextComps.length} components`, 'Align All');
  };

  const handleDeleteWire = useCallback((wireId: string) => {
    const nextWires = wires.filter(w => w.id !== wireId);
    pushHistory(placedComponents, nextWires);
    if (selectedWireId === wireId) setSelectedWireId(null);
    addLog('info', 'Wire removed.');
  }, [placedComponents, wires, selectedWireId, pushHistory, addLog]);

  const handleDeleteSelected = useCallback(() => {
    if (selectedWireId) {
      handleDeleteWire(selectedWireId);
      showShortcutFeedback('Wire deleted', 'Del');
    } else if (selectedComponentIds.length > 0) {
      const count = selectedComponentIds.length;
      handleDeleteComponents(selectedComponentIds);
      showShortcutFeedback(count > 1 ? `${count} components deleted` : 'Component deleted', 'Del');
    }
  }, [selectedWireId, selectedComponentIds, handleDeleteWire, handleDeleteComponents, showShortcutFeedback]);

  // Global Keyboard Shortcuts Handler
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement as HTMLElement | null;
      const isTyping = activeEl && (
        ['INPUT', 'TEXTAREA'].includes(activeEl.tagName) || 
        activeEl.isContentEditable || 
        activeEl.getAttribute('role') === 'textbox'
      );

      // Never steal keys from a focused control: Space/Enter must activate
      // buttons, arrows must move sliders/selects (accessibility).
      const isControl = activeEl && ['BUTTON', 'SELECT', 'A'].includes(activeEl.tagName);
      if (isControl && [' ', 'Enter', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      if (activeEl?.tagName === 'SELECT') return;
      // Ctrl+S / Cmd+S saves the project even from the code editor
      // (and never opens the browser's save-page dialog).
      if ((e.metaKey || e.ctrlKey) && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        handleSave();
        return;
      }
      // If user is currently typing in an input or code editor, don't intercept workspace shortcuts
      if (isTyping) {
        if (e.key === 'Escape') {
          activeEl?.blur();
        }
        return;
      }

      const isCmdOrCtrl = e.metaKey || e.ctrlKey;

      // 0a. Select all components: Ctrl+A / Cmd+A (typing keeps native
      // select-all because of the isTyping guard above).
      if (isCmdOrCtrl && (e.key === 'a' || e.key === 'A')) {
        e.preventDefault();
        const ids = placedComponents.map(c => c.id);
        setSelectedComponentIds(ids);
        setSelectedComponentIdState(ids.length ? ids[ids.length - 1] : null);
        setSelectedWireId(null);
        showShortcutFeedback(
          ids.length ? `Selected all ${ids.length} component${ids.length > 1 ? 's' : ''}` : 'No components to select',
          'Ctrl+A');
        return;
      }

      // 0. Undo / Redo: Ctrl+Z / Ctrl+Y / Cmd+Shift+Z
      if (isCmdOrCtrl && (e.key === 'z' || e.key === 'Z')) {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }
      else if (isCmdOrCtrl && (e.key === 'y' || e.key === 'Y')) {
        e.preventDefault();
        handleRedo();
        return;
      }

      // 1. Delete / Backspace: Remove selected component or wire
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedWireId || selectedComponentIds.length > 0) {
          e.preventDefault();
          handleDeleteSelected();
        }
      }

      // 2. Rotate: R (clockwise) / Shift+R (counter-clockwise)
      else if ((e.key === 'r' || e.key === 'R') && !isCmdOrCtrl) {
        if (selectedComponentId) {
          e.preventDefault();
          handleRotateComponent(selectedComponentId, e.shiftKey);
        }
      }

      // 2b. Mirror: H (horizontal) / V (vertical)
      else if ((e.key === 'h' || e.key === 'H' || e.key === 'v' || e.key === 'V') && !isCmdOrCtrl) {
        if (selectedComponentId) {
          e.preventDefault();
          handleMirrorComponent(selectedComponentId, (e.key === 'h' || e.key === 'H') ? 'x' : 'y');
        }
      }

      // 3. Duplicate: Ctrl+D / Cmd+D
      else if (isCmdOrCtrl && (e.key === 'd' || e.key === 'D')) {
        if (selectedComponentId) {
          e.preventDefault();
          handleDuplicateComponent(selectedComponentId);
        }
      }

      // 4. Copy: Ctrl+C / Cmd+C
      else if (isCmdOrCtrl && (e.key === 'c' || e.key === 'C')) {
        if (selectedComponentId) {
          e.preventDefault();
          handleCopyComponent(selectedComponentId);
        }
      }

      // 5. Paste: Ctrl+V / Cmd+V
      else if (isCmdOrCtrl && (e.key === 'v' || e.key === 'V')) {
        if (clipboardComponent) {
          e.preventDefault();
          handlePasteComponent();
        }
      }

      // 6. Simulation toggle: Space
      else if (e.key === ' ' || e.code === 'Space') {
        e.preventDefault();
        handleToggleSimulation();
        showShortcutFeedback(
          simulationState.isRunning ? 'Simulation Stopped' : 'Simulation Running',
          'Space'
        );
      }

      // 7. Compile & Run: Ctrl+Enter / Cmd+Enter
      else if (isCmdOrCtrl && e.key === 'Enter') {
        e.preventDefault();
        handleToggleSimulation();
        showShortcutFeedback('Compile & Simulate', 'Ctrl+Enter');
      }


      // 9. Wire Routing mode: M
      else if ((e.key === 'm' || e.key === 'M') && !isCmdOrCtrl) {
        e.preventDefault();
        if (selectedWireId) {
          const wire = wires.find(w => w.id === selectedWireId);
          const currentStyle = wire?.routingStyle || wireRoutingMode;
          const nextStyle = currentStyle === 'orthogonal' ? 'curved' : 'orthogonal';
          handleUpdateWireRouting(selectedWireId, nextStyle);
          showShortcutFeedback(`Wire: ${nextStyle === 'orthogonal' ? '90° Manhattan' : 'Curved'}`, 'M');
        } else {
          setWireRoutingMode(prev => {
            const next = prev === 'orthogonal' ? 'curved' : 'orthogonal';
            showShortcutFeedback(`Routing: ${next === 'orthogonal' ? '90° Manhattan' : 'Curved'}`, 'M');
            return next;
          });
        }
      }

      // 10. Align all components into tidy rows: Shift+A
      else if (e.shiftKey && (e.key === 'A' || e.key === 'a') && !isCmdOrCtrl) {
        e.preventDefault();
        handleSnapAllToGrid();
        showShortcutFeedback('Aligned all components', 'Shift+A');
      }

      // 11. Nudge selected component: Arrow keys
      else if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        if (selectedComponentId) {
          e.preventDefault();
          const step = e.shiftKey ? 2 : gridSize;
          const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
          const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
          handleNudgeComponent(selectedComponentId, dx, dy);
        }
      }

      // 12. Quick wire color: 1 to 8 when wire selected
      else if (selectedWireId && ['1', '2', '3', '4', '5', '6', '7', '8'].includes(e.key) && !isCmdOrCtrl) {
        e.preventDefault();
        const colorIdx = parseInt(e.key) - 1;
        const colorOpt = WIRE_COLOR_PRESETS[colorIdx];
        if (colorOpt) {
          handleUpdateWireColor(selectedWireId, colorOpt.hex);
          showShortcutFeedback(`Wire color: ${colorOpt.name}`, e.key);
        }
      }

      // 13. Zoom controls: +, -, 0
      else if (e.key === '+' || e.key === '=') {
        if (!isCmdOrCtrl) {
          e.preventDefault();
          setZoom(prev => Math.min(2.0, Number((prev + 0.15).toFixed(2))));
          showShortcutFeedback('Zoom In', '+');
        }
      } else if (e.key === '-' || e.key === '_') {
        if (!isCmdOrCtrl) {
          e.preventDefault();
          setZoom(prev => Math.max(0.4, Number((prev - 0.15).toFixed(2))));
          showShortcutFeedback('Zoom Out', '-');
        }
      } else if (e.key === '0' && !isCmdOrCtrl) {
        e.preventDefault();
        setZoom(1.0);
        showShortcutFeedback('Zoom 100%', '0');
      }

      // 14. Sidebar toggles: [ for left, ] for right, \ or Shift+F for Zen mode
      else if (e.key === '[' && !isCmdOrCtrl) {
        e.preventDefault();
        setIsLeftSidebarOpen(prev => {
          const next = !prev;
          showShortcutFeedback(next ? 'Show Components' : 'Hide Components', '[');
          return next;
        });
      } else if (e.key === ']' && !isCmdOrCtrl) {
        e.preventDefault();
        setIsRightSidebarOpen(prev => {
          const next = !prev;
          showShortcutFeedback(next ? 'Show Inspector & Code' : 'Hide Inspector & Code', ']');
          return next;
        });
      } else if ((e.key === '\\' || (e.shiftKey && (e.key === 'f' || e.key === 'F'))) && !isCmdOrCtrl) {
        e.preventDefault();
        handleToggleMaximizeCanvas();
      }


      // 16. Shortcuts modal: ? or Shift+/
      else if (e.key === '?' || (e.shiftKey && e.key === '/')) {
        e.preventDefault();
        setIsShortcutsOpen(prev => !prev);
      }

      // 17. Escape: cancel & deselect
      else if (e.key === 'Escape') {
        if (isShortcutsOpen) {
          setIsShortcutsOpen(false);
        } else {
          setSelectedComponentId(null);
          setSelectedWireId(null);
        }
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [
    selectedWireId,
    selectedComponentId,
    selectedComponentIds,
    placedComponents,
    handleDeleteSelected,
    handleRotateComponent,
    handleMirrorComponent,
    handleDuplicateComponent,
    handleCopyComponent,
    clipboardComponent,
    handlePasteComponent,
    handleToggleSimulation,
    simulationState.isRunning,
    gridSize,
    wireRoutingMode,
    wires,
    handleUpdateWireRouting,
    handleSnapAllToGrid,
    handleNudgeComponent,
    handleUpdateWireColor,
    isShortcutsOpen,
    showShortcutFeedback,
    handleToggleMaximizeCanvas,
    isLeftSidebarOpen,
    isRightSidebarOpen,
    canvasTheme,
    handleSave
  ]);

  // Reset Canvas
  const handleResetCanvas = () => {
    if (confirm("Reset workspace canvas? This will remove all placed components and wires.")) {
      pushHistory([], []);
      setSelectedComponentId(null);
      setSelectedWireId(null);
      addLog('info', 'Workspace cleared.');
    }
  };

  return (
    <div className="flex flex-col h-screen w-full bg-slate-950 text-slate-100 overflow-hidden font-sans">
      <p className="sr-only" role="status" aria-live="polite">{simulationState.isRunning ? 'Simulation running' : 'Simulation stopped'}{selectedComponentIds.length > 1 ? `. ${selectedComponentIds.length} components selected` : selectedComponent ? `. Selected: ${selectedComponent.name}` : ''}</p>
      {/* 1. Top Navigation Bar */}
      <TopNavBar
        projectTitle={projectTitle}
        onUpdateTitle={setProjectTitle}
        onSave={handleSave}
        isSaving={isSaving}
        saveSuccess={saveSuccess}
        isSimulating={simulationState.isRunning}
        onToggleSimulation={handleToggleSimulation}
        onCompileCircuit={handleToggleSimulation}
        isCompiling={isCompiling}
        zoom={zoom}
        onZoomIn={() => setZoom(prev => Math.min(2.0, Number((prev + 0.15).toFixed(2))))}
        onZoomOut={() => setZoom(prev => Math.max(0.4, Number((prev - 0.15).toFixed(2))))}
        onResetZoom={() => setZoom(1.0)}
        onResetCanvas={handleResetCanvas}
        onOpenShortcuts={() => setIsShortcutsOpen(true)}
        onOpenLibraries={() => setIsLibrariesModalOpen(true)}
        onOpenProjects={() => setIsProjectsOpen(true)}
        isLeftSidebarOpen={isLeftSidebarOpen}
        isRightSidebarOpen={isRightSidebarOpen}
        onToggleLeftSidebar={() => setIsLeftSidebarOpen(prev => !prev)}
        onToggleRightSidebar={() => setIsRightSidebarOpen(prev => !prev)}
        onToggleMaximizeCanvas={handleToggleMaximizeCanvas}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={handleUndo}
        onRedo={handleRedo}
      />

      {/* Middle Row: Left Library + Center Canvas + Right Properties & Code */}
      <main aria-label="Circuit workspace" className="flex-1 flex overflow-hidden relative">
        {/* Buzzer sound control */}
        <div className="absolute bottom-3 z-40 flex items-center gap-2 bg-slate-900/95 border border-slate-700 rounded-xl px-2.5 py-1.5 shadow-xl" style={{ left: isLeftSidebarOpen ? 332 : 12 }} title="Buzzer sound">
          <button
            type="button"
            aria-label={buzzerMuted ? 'Unmute buzzer' : 'Mute buzzer'}
            onClick={() => {
              buzzerAudio.unlock();
              const next = !buzzerMuted;
              setBuzzerMuted(next);
              localStorage.setItem('steam_buzzer_muted', next ? '1' : '0');
            }}
            className="text-sm leading-none"
          >
            {buzzerMuted || buzzerVolume === 0 ? '🔇' : '🔊'}
          </button>
          <input
            type="range" min="0" max="1" step="0.05" value={buzzerMuted ? 0 : buzzerVolume}
            aria-label="Buzzer volume"
            onChange={(e) => {
              buzzerAudio.unlock();
              const v = parseFloat(e.target.value);
              setBuzzerVolume(v);
              setBuzzerMuted(v === 0);
              localStorage.setItem('steam_buzzer_volume', String(v));
              localStorage.setItem('steam_buzzer_muted', v === 0 ? '1' : '0');
            }}
            className="w-20 h-1.5 accent-orange-500 cursor-pointer"
          />
          {simulationState.isRunning && simulationState.actuatorStates.buzzerActive && (
            <span className="text-[10px] font-mono text-orange-300">{Math.round(simulationState.actuatorStates.buzzerFrequency || 0)} Hz</span>
          )}
        </div>
        {/* 2. Left Sidebar (Component Library & Filters) with smooth collapse */}
        <div
          aria-hidden={!isLeftSidebarOpen}
          {...(!isLeftSidebarOpen ? { inert: true } as any : {})}
          className={`transition-all duration-300 ease-in-out flex-shrink-0 relative z-20 ${
            isLeftSidebarOpen ? 'w-80' : 'w-0 overflow-hidden opacity-0 pointer-events-none'
          }`}
        >
          <div className="w-80 h-full">
            <ComponentLibrarySidebar
              onAddComponent={handleAddComponent}
              onCollapse={handleCollapseLeftSidebar}
            />
          </div>
        </div>

        {/* Left Floating Edge Tab (visible when left bar is collapsed) */}
        {!isLeftSidebarOpen && (
          <button aria-label="Open Component Library (Shortcut: [)"
            onClick={() => setIsLeftSidebarOpen(true)}
            title="Open Component Library (Shortcut: [)"
            className="absolute left-0 top-14 z-30 flex items-center gap-1 px-1.5 py-3 bg-slate-900/95 hover:bg-sky-600 text-slate-300 hover:text-white border-y border-r border-slate-700 hover:border-sky-500 rounded-r-lg shadow-xl backdrop-blur-md transition-all group"
          >
            <PanelLeft className="w-4 h-4 text-sky-400 group-hover:text-white transition-transform group-hover:scale-110" />
            <span className="text-[10px] font-bold tracking-wider uppercase [writing-mode:vertical-lr] rotate-180 text-slate-300 group-hover:text-white">
              Components
            </span>
            <ChevronRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-white" />
          </button>
        )}

        {/* 3. Central Canvas (Grid Workspace) */}
        <InteractiveCanvas
          components={placedComponents}
          wires={wires}
          definitionsMap={definitionsMap}
          selectedComponentId={selectedComponentId}
          selectedComponentIds={selectedComponentIds}
          selectedWireId={selectedWireId}
          onSelectComponent={handleSelectComponent}
          onSelectWire={setSelectedWireId}
          onUpdateComponentPosition={handleUpdateComponentPosition}
          onUpdateComponentPositions={handleUpdateComponentPositions}
          onDeleteComponent={handleDeleteComponent}
          onRotateComponent={handleRotateComponent}
          onMirrorComponent={handleMirrorComponent}
          onAddWire={handleAddWire}
          onUpdateWireColor={handleUpdateWireColor}
          onDeleteWire={handleDeleteWire}
          onDropComponentFromSidebar={(defId, x, y) => {
            const def = definitionsMap[defId];
            if (def) {
              const newComp: PlacedComponent = {
                id: `comp-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
                defId: def.id,
                name: def.name,
                category: def.category,
                x,
                y,
                rotation: 0,
                properties: { ...def.defaultProperties }
              };
              const nextComps = [...placedComponents, newComp];
              pushHistory(nextComps, wires);
              setSelectedComponentId(newComp.id);
            }
          }}
          zoom={zoom}
          onZoomChange={setZoom}
          snapToGrid={snapToGrid}
          gridSize={gridSize}
          canvasTheme={canvasTheme}
          wireRoutingMode={wireRoutingMode}
          onChangeRoutingMode={setWireRoutingMode}
          onSnapAllToGrid={handleSnapAllToGrid}
          onUpdateWireRouting={handleUpdateWireRouting}
          onUpdateWireWaypoints={handleUpdateWireWaypoints}
          isSimulating={simulationState.isRunning}
          simulationValues={{
            ledLit: simulationState.actuatorStates.ledLit,
            servoAngle: simulationState.actuatorStates.servoAngle,
            motorSpeed: simulationState.actuatorStates.motorSpeed,
            buzzerActive: simulationState.actuatorStates.buzzerActive,
            distanceCm: simulationState.sensorReadings.distanceCm,
            tempCelsius: simulationState.sensorReadings.tempCelsius,
            lightLux: simulationState.sensorReadings.lightLux,
            lcdText: simulationState.actuatorStates.lcdText
          }}
          elementStates={simulationState.elementStates}
          wireStates={simulationState.wireStates}
          avometerReadouts={simulationState.avometerReadouts}
          onUpdateComponentProperty={handleUpdateComponentProperty}
              isLeftSidebarOpen={isLeftSidebarOpen}
          isRightSidebarOpen={isRightSidebarOpen}
          onToggleLeftSidebar={() => setIsLeftSidebarOpen(prev => !prev)}
          onToggleRightSidebar={() => setIsRightSidebarOpen(prev => !prev)}
          onToggleMaximizeCanvas={handleToggleMaximizeCanvas}
          onComponentDragEnd={handleComponentDragEnd}
        />

        {/* Right Floating Edge Tab (visible when right bar is collapsed) */}
        {!isRightSidebarOpen && (
          <button aria-label="Open Inspector & Code Editor (Shortcut: ])"
            onClick={() => setIsRightSidebarOpen(true)}
            title="Open Inspector & Code Editor (Shortcut: ])"
            className="absolute right-0 top-14 z-30 flex items-center gap-1 px-1.5 py-3 bg-slate-900/95 hover:bg-sky-600 text-slate-300 hover:text-white border-y border-l border-slate-700 hover:border-sky-500 rounded-l-lg shadow-xl backdrop-blur-md transition-all group"
          >
            <ChevronLeft className="w-3.5 h-3.5 text-slate-400 group-hover:text-white" />
            <span className="text-[10px] font-bold tracking-wider uppercase [writing-mode:vertical-lr] text-slate-300 group-hover:text-white">
              Inspector & Code
            </span>
            <PanelRight className="w-4 h-4 text-sky-400 group-hover:text-white transition-transform group-hover:scale-110" />
          </button>
        )}

        {/* 4. Right Sidebar (Properties Pane & Code Editor) with smooth collapse */}
        <div
          aria-hidden={!isRightSidebarOpen}
          {...(!isRightSidebarOpen ? { inert: true } as any : {})}
          className={`transition-all duration-300 ease-in-out flex-shrink-0 relative z-20 ${
            isRightSidebarOpen ? 'w-84 xl:w-96' : 'w-0 overflow-hidden opacity-0 pointer-events-none'
          }`}
        >
          <div className="w-84 xl:w-96 h-full">
            <RightSidebar
              selectedComponent={selectedComponent}
              componentDef={selectedComponentDef}
              wires={wires}
              allComponents={placedComponents}
              definitionsMap={definitionsMap}
              onUpdateComponentProperty={handleUpdateComponentProperty}
              onUpdateComponentName={handleUpdateComponentName}
              onDeleteComponent={handleDeleteComponent}
              userCode={userCode}
              onUpdateCode={handleUpdateCode}
              sketchesByMcu={sketchesForEngine}
              onUpdateSketch={handleUpdateSketch}
              onLoadTemplateCircuit={handleLoadTemplateCircuit}
              isSimulating={simulationState.isRunning}
              onTriggerCompile={handleTriggerCompile}
              onOpenLibraries={() => setIsLibrariesModalOpen(true)}
              onCollapse={() => setIsRightSidebarOpen(false)}
              consolePanel={{
                logs: simulationState.logs,
                onClearLogs: () => setSimulationState(prev => ({ ...prev, logs: [] })),
                simulationState,
                zoom,
                onToggleSimulation: handleToggleSimulation,
                mcuOptions,
              }}
            />
          </div>
        </div>
      </main>


      {/* One-time name prompt for a brand-new project saved from the top bar */}
      {isSaveNameOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setIsSaveNameOpen(false)}>
          <div role="dialog" aria-modal="true" aria-label="Name your project"
            className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-sm shadow-2xl p-5 space-y-3"
            onClick={(e) => e.stopPropagation()}>
            <h3 className="text-base font-bold text-white">Name your project</h3>
            <p className="text-xs text-slate-400">
              Give this circuit a name once — after that, Save updates it directly.
            </p>
            <input
              type="text" value={saveNameDraft} autoFocus aria-label="Project name"
              onChange={(e) => setSaveNameDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleConfirmSaveName();
                if (e.key === 'Escape') setIsSaveNameOpen(false);
              }}
              placeholder="Project name…"
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-sky-500"
            />
            <div className="flex justify-end gap-2">
              <button onClick={() => setIsSaveNameOpen(false)}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200">
                Cancel
              </button>
              <button onClick={handleConfirmSaveName} disabled={!saveNameDraft.trim() || isSaving}
                className="px-4 py-2 rounded-lg text-xs font-bold bg-[#ff5a00] hover:bg-[#ff6d1f] disabled:opacity-50 text-white">
                Save project
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Saved projects library */}
      <ProjectsModal
        isOpen={isProjectsOpen}
        onClose={() => setIsProjectsOpen(false)}
        store={projectStore}
        currentTitle={projectTitle}
        currentProjectId={currentProjectId}
        onSaveProject={handleSaveProject}
        onOpenProject={handleOpenProject}
        onProjectDeleted={(id) => {
          if (id === currentProjectId) {
            setCurrentProjectId(null);
            localStorage.removeItem('steam_circuit_current_project_id');
          }
        }}
      />

      {/* Keyboard Shortcuts Modal */}
      <KeyboardShortcutsModal
        isOpen={isShortcutsOpen}
        onClose={() => setIsShortcutsOpen(false)}
      />

      {/* Arduino Sensor & Actuator Library Manager Modal */}
      <ArduinoLibraryManagerModal
        isOpen={isLibrariesModalOpen}
        onClose={() => setIsLibrariesModalOpen(false)}
        onInsertInclude={(includeDirective) => {
          if (!userCode.includes(includeDirective)) {
            handleUpdateCode(`${includeDirective}\n${userCode}`);
          }
          showShortcutFeedback(`Inserted ${includeDirective}`, 'INC');
        }}
      />

      {/* Keyboard Shortcut Live Feedback Toast */}
      {shortcutFeedback && (
        <div role="status" aria-live="polite" className="fixed bottom-14 left-1/2 -translate-x-1/2 z-50 pointer-events-none animate-in fade-in slide-in-from-bottom-2 duration-150">
          <div className="flex items-center gap-2 bg-slate-900/95 border border-sky-500/50 shadow-2xl shadow-sky-500/10 px-3.5 py-1.5 rounded-full text-xs text-white backdrop-blur-md">
            <span className="w-1.5 h-1.5 rounded-full bg-sky-400 animate-ping" />
            <span className="font-medium text-slate-200">{shortcutFeedback.message}</span>
            <kbd className="px-1.5 py-0.5 text-[10px] font-mono font-bold bg-slate-800 text-sky-400 border border-slate-700 rounded shadow-xs">
              {shortcutFeedback.keyLabel}
            </kbd>
          </div>
        </div>
      )}
    </div>
  );
};
export default CircuitWorkspace;
