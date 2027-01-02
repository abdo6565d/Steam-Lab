import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Trash2, Copy, ChevronUp, ChevronDown, ArrowLeftRight, AlertTriangle, Play } from 'lucide-react';
import { cn } from '../../lib/utils';
import type { CodeBlock, BlockExpr } from '../../types/blockCoding';
import { compileBlocksToCpp } from '../../lib/blockCompiler';

// ============================================================================
// BlockCodeEditor — Tinkercad-style block programming for the circuit
// workspace. Blocks compile to standard Arduino C++ and are sent through the
// same onUpdateCode as the text editor: one runtime, no separate engine.
//
// Work-preservation rules:
// - Block state persists in localStorage across mode switches / reloads.
// - Merely opening Blocks mode never touches the text code. The text is only
//   replaced when the user actually edits a block, or presses the explicit
//   "Replace text with blocks" button shown when the two have diverged
//   (e.g. the text was hand-edited, or a template was loaded).
// ============================================================================

const BLOCKS_STORAGE_KEY = 'steam-lab.blocks.v1';
const GENERATED_CODE_STORAGE_KEY = 'steam-lab.blocks.generatedCode.v1';

const DIGITAL_PINS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13'];
const PWM_PINS = ['3', '5', '6', '9', '10', '11'];
const ANALOG_PINS = ['A0', 'A1', 'A2', 'A3', 'A4', 'A5'];

let idSeq = 0;
const newId = () => `blk-${Date.now().toString(36)}-${++idSeq}`;
const mk = (
  type: CodeBlock['type'],
  category: CodeBlock['category'],
  params: Record<string, any> = {},
  children?: CodeBlock[],
  elseChildren?: CodeBlock[],
): CodeBlock => ({ id: newId(), type, category, params, children, elseChildren });

const num = (value: number): BlockExpr => ({ kind: 'number', value });
const varExpr = (varName: string): BlockExpr => ({ kind: 'variable', varName });

function defaultBlocks(): CodeBlock[] {
  return [
    mk('event_setup', 'events', {}, [
      mk('io_pin_mode', 'pins', { pin: '2', mode: 'INPUT_PULLUP' }),
      mk('io_pin_mode', 'pins', { pin: '13', mode: 'OUTPUT' }),
    ]),
    mk('event_loop', 'events', {}, [
      mk('control_if_else', 'control',
        { left: { kind: 'digitalRead', pin: '2' }, operator: '==', right: num(0) },
        [mk('actuator_led', 'actuators', { pin: '13', state: 'HIGH' })],
        [mk('actuator_led', 'actuators', { pin: '13', state: 'LOW' })]),
      mk('control_wait', 'control', { ms: 50 }),
    ]),
  ];
}

function loadStoredBlocks(): CodeBlock[] {
  try {
    const raw = localStorage.getItem(BLOCKS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.some(b => b.type === 'event_loop')) return parsed;
    }
  } catch { /* corrupted storage -> fall through to defaults */ }
  return defaultBlocks();
}

function loadStoredGeneratedCode(): string {
  try {
    return localStorage.getItem(GENERATED_CODE_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

// ---------------------------------------------------------------------------
// Categories & palette (Tinkercad-style, Mindivora navy/orange shell)
// ---------------------------------------------------------------------------
type PaletteCategory = 'input' | 'output' | 'control' | 'math' | 'variables';

const CATEGORY_META: Record<PaletteCategory, { label: string; chip: string; block: string }> = {
  input:     { label: 'Input',     chip: 'bg-sky-500',     block: 'bg-sky-500/15 border-sky-500/50 text-sky-100' },
  output:    { label: 'Output',    chip: 'bg-orange-500',  block: 'bg-orange-500/15 border-orange-500/50 text-orange-100' },
  control:   { label: 'Control',   chip: 'bg-amber-500',   block: 'bg-amber-500/15 border-amber-500/50 text-amber-100' },
  math:      { label: 'Math',      chip: 'bg-emerald-500', block: 'bg-emerald-500/15 border-emerald-500/50 text-emerald-100' },
  variables: { label: 'Variables', chip: 'bg-rose-500',    block: 'bg-rose-500/15 border-rose-500/50 text-rose-100' },
};

function categoryOfBlock(block: CodeBlock): PaletteCategory {
  if (block.type.startsWith('control_')) return 'control';
  if (block.type.startsWith('op_')) return 'math';
  if (block.type.startsWith('var_') || block.type === 'serial_print') return 'variables';
  if (block.type.startsWith('sensor_') || block.type === 'io_digital_read' ||
      block.type === 'io_analog_read' || block.type === 'io_pin_mode') return 'input';
  return 'output';
}

const BLOCK_LABELS: Record<string, string> = {
  io_pin_mode: 'Set pin mode',
  io_digital_read: 'Read digital pin',
  sensor_button: 'Read push button',
  sensor_pir: 'Read PIR motion',
  io_analog_read: 'Read analog pin',
  sensor_ldr: 'Read LDR light',
  sensor_potentiometer: 'Read potentiometer',
  sensor_ultrasonic: 'Read HC-SR04 distance',
  sensor_dht11: 'Read DHT11 (temp + humidity)',
  sensor_temp_ds18b20: 'Read DS18B20 temperature',
  io_digital_write: 'Digital write',
  actuator_led: 'LED',
  io_analog_write: 'Analog write (PWM)',
  actuator_servo_angle: 'Servo angle',
  actuator_dc_motor: 'DC motor speed',
  actuator_motor_driver: 'Motor driver (L298N)',
  actuator_buzzer_tone: 'Buzzer tone',
  actuator_buzzer_stop: 'Buzzer stop',
  actuator_relay: 'Relay',
  actuator_lcd_i2c: 'LCD I2C',
  serial_print: 'Serial print',
  control_if: 'If',
  control_if_else: 'If / else',
  control_repeat: 'Repeat',
  control_while: 'While',
  control_forever: 'Forever',
  control_wait: 'Wait',
  op_math: 'Math',
  op_map: 'Map value',
  op_constrain: 'Constrain value',
  op_compare: 'Compare',
  var_declare: 'Declare variable',
  var_set: 'Set variable',
  sensor_joystick: 'Read joystick X/Y/button',
  sensor_water_level: 'Read water level',
  sensor_color_tcs3200: 'Read TCS3200 colour R/G/B',
  sensor_switch: 'Read ON/OFF switch',
  sensor_rfid: 'Read RFID card (RC522)',
  sensor_keypad: 'Read keypad key',
  sensor_flex: 'Read flex bend',
  sensor_flame: 'Read flame intensity',
  sensor_gas_mq2: 'Read MQ gas (ppm raw)',
  sensor_sound: 'Read sound level (clap)',
  sensor_ir: 'Read IR obstacle',
  actuator_rgb_led: 'RGB LED colour',
  actuator_dfplayer: 'DFPlayer play sound',
  actuator_pump: 'Water pump',
  sensor_max30102: 'Read BPM + SpO2 (MAX30102)',
};

interface PaletteItem { label: string; make: () => CodeBlock }

const PALETTE: Record<PaletteCategory, PaletteItem[]> = {
  input: [
    { label: 'Set pin mode', make: () => mk('io_pin_mode', 'pins', { pin: '13', mode: 'OUTPUT' }) },
    { label: 'Read digital pin → variable', make: () => mk('io_digital_read', 'pins', { pin: '2', varName: 'pinState' }) },
    { label: 'Push button (D2) → buttonState', make: () => mk('sensor_button', 'sensors', { pin: '2', varName: 'buttonState', pullup: true }) },
    { label: 'PIR motion → motion', make: () => mk('sensor_pir', 'sensors', { pin: '3', varName: 'motion' }) },
    { label: 'Read analog pin → variable', make: () => mk('io_analog_read', 'pins', { pin: 'A0', varName: 'analogValue' }) },
    { label: 'LDR light (A0) → lightLevel', make: () => mk('sensor_ldr', 'sensors', { pin: 'A0', varName: 'lightLevel' }) },
    { label: 'Potentiometer (A1) → potValue', make: () => mk('sensor_potentiometer', 'sensors', { pin: 'A1', varName: 'potValue' }) },
    { label: 'HC-SR04 distance → distance', make: () => mk('sensor_ultrasonic', 'sensors', { trigPin: '9', echoPin: '10', varName: 'distance' }) },
    { label: 'DHT11 → tempC + humidity', make: () => mk('sensor_dht11', 'sensors', { pin: '4' }) },
    { label: 'DS18B20 → probeTemp', make: () => mk('sensor_temp_ds18b20', 'sensors', { pin: '2', varName: 'probeTemp' }) },
    { label: 'Joystick → joyX, joyY, joyBtn', make: () => mk('sensor_joystick', 'sensors', { xPin: 'A0', yPin: 'A1', swPin: '2' }) },
    { label: 'Water level (A0) → waterLevel', make: () => mk('sensor_water_level', 'sensors', { pin: 'A0', varName: 'waterLevel' }) },
    { label: 'TCS3200 colour → red/green/bluePulse', make: () => mk('sensor_color_tcs3200', 'sensors', { s0Pin: '4', s1Pin: '5', s2Pin: '6', s3Pin: '7', outPin: '8' }) },
    { label: 'ON/OFF switch (D2) → switchOn', make: () => mk('sensor_switch', 'sensors', { pin: '2', varName: 'switchOn' }) },
    { label: 'RFID card → rfidOk + UID print', make: () => mk('sensor_rfid', 'sensors', {}) },
    { label: 'Keypad 4x4 → key', make: () => mk('sensor_keypad', 'sensors', {}) },
    { label: 'Flex bend (A0) → flexValue', make: () => mk('sensor_flex', 'sensors', { pin: 'A0', varName: 'flexValue' }) },
    { label: 'Flame (A0) → flameValue', make: () => mk('sensor_flame', 'sensors', { pin: 'A0', varName: 'flameValue' }) },
    { label: 'MQ gas AO (A0) → gasRaw', make: () => mk('sensor_gas_mq2', 'sensors', { pin: 'A0', varName: 'gasRaw' }) },
    { label: 'Sound/clap (A0) → soundLevel', make: () => mk('sensor_sound', 'sensors', { pin: 'A0', varName: 'soundLevel' }) },
    { label: 'IR obstacle (D3) → obstacle', make: () => mk('sensor_ir', 'sensors', { pin: '3', varName: 'obstacle' }) },
    { label: 'MAX30102 → bpm + spo2', make: () => mk('sensor_max30102', 'sensors', {}) },
  ],
  output: [
    { label: 'Digital write pin', make: () => mk('io_digital_write', 'pins', { pin: '13', state: 'HIGH' }) },
    { label: 'LED on / off', make: () => mk('actuator_led', 'actuators', { pin: '13', state: 'HIGH' }) },
    { label: 'Analog write (PWM 0–255)', make: () => mk('io_analog_write', 'pins', { pin: '6', expr: num(128) }) },
    { label: 'Servo angle (0–180°)', make: () => mk('actuator_servo_angle', 'actuators', { pin: '9', expr: num(90) }) },
    { label: 'DC motor speed (0–255)', make: () => mk('actuator_dc_motor', 'actuators', { pin: '5', expr: num(200) }) },
    { label: 'L298N both motors direction + speed', make: () => mk('actuator_motor_driver', 'actuators', { direction: 'FORWARD', expr: num(200) }) },
    { label: 'RGB LED colour (R/G/B PWM)', make: () => mk('actuator_rgb_led', 'actuators', { rPin: '9', gPin: '10', bPin: '11', r: 255, g: 90, b: 0 }) },
    { label: 'DFPlayer play track 1', make: () => mk('actuator_dfplayer', 'actuators', { command: 'play', track: 1 }) },
    { label: 'Water pump on/off', make: () => mk('actuator_pump', 'actuators', { pin: '5', state: 'HIGH' }) },
    { label: 'Buzzer tone (Hz)', make: () => mk('actuator_buzzer_tone', 'actuators', { pin: '8', expr: num(1000), duration: 0 }) },
    { label: 'Buzzer stop', make: () => mk('actuator_buzzer_stop', 'actuators', { pin: '8' }) },
    { label: 'Relay on / off', make: () => mk('actuator_relay', 'actuators', { pin: '7', state: 'HIGH' }) },
    { label: 'LCD print text', make: () => mk('actuator_lcd_i2c', 'actuators', { text: 'Hello!', row: 0, col: 0 }) },
    { label: 'LCD print value', make: () => mk('actuator_lcd_i2c', 'actuators', { expr: varExpr('distance'), row: 1, col: 0 }) },
    { label: 'LCD clear', make: () => mk('actuator_lcd_i2c', 'actuators', { action: 'clear' }) },
    { label: 'Serial print text', make: () => mk('serial_print', 'variables', { text: 'Hello', newline: true }) },
    { label: 'Serial print value', make: () => mk('serial_print', 'variables', { expr: varExpr('distance'), newline: true }) },
  ],
  control: [
    { label: 'If … then', make: () => mk('control_if', 'control',
        { left: varExpr('distance'), operator: '<', right: num(20) }, []) },
    { label: 'If … then / else', make: () => mk('control_if_else', 'control',
        { left: varExpr('distance'), operator: '<', right: num(20) }, [], []) },
    { label: 'Repeat N times', make: () => mk('control_repeat', 'control', { count: 5 }, []) },
    { label: 'While condition', make: () => mk('control_while', 'control',
        { left: varExpr('distance'), operator: '>', right: num(20) }, []) },
    { label: 'Forever', make: () => mk('control_forever', 'control', {}, []) },
    { label: 'Wait (ms)', make: () => mk('control_wait', 'control', { ms: 500 }) },
  ],
  math: [
    { label: 'Set variable = a + b', make: () => mk('var_set', 'variables',
        { varName: 'result', expr: { kind: 'math', op: '+', left: varExpr('lightLevel'), right: num(10) } }) },
    { label: 'Map value (0–1023 → 0–255)', make: () => mk('op_map', 'operators',
        { varName: 'mapped', expr: varExpr('lightLevel'), fromMin: 0, fromMax: 1023, toMin: 0, toMax: 255 }) },
    { label: 'Constrain value', make: () => mk('op_constrain', 'operators',
        { varName: 'limited', expr: varExpr('distance'), min: 0, max: 100 }) },
    { label: 'Compare → true/false variable', make: () => mk('var_set', 'variables',
        { varName: 'isNear', expr: { kind: 'compare', op: '<', left: varExpr('distance'), right: num(20) } }) },
  ],
  variables: [
    { label: 'Declare variable', make: () => mk('var_declare', 'variables', { varName: 'myVar', varType: 'int', value: 0 }) },
    { label: 'Set variable to …', make: () => mk('var_set', 'variables', { varName: 'myVar', expr: num(0) }) },
    { label: 'Change variable by …', make: () => mk('var_set', 'variables',
        { varName: 'counter', expr: { kind: 'math', op: '+', left: varExpr('counter'), right: num(1) } }) },
  ],
};

// ---------------------------------------------------------------------------
// Tree helpers. A Target identifies the list new blocks are appended to:
// the setup list, the loop list, or a container block's then/else branch.
// ---------------------------------------------------------------------------
type Target =
  | { root: 'setup' | 'loop' }
  | { blockId: string; branch: 'children' | 'elseChildren' };

const targetKey = (t: Target) => ('root' in t ? t.root : `${t.blockId}:${t.branch}`);

function collectVariables(blocks: CodeBlock[]): string[] {
  const names = new Set<string>(['distance', 'tempC', 'humidity', 'lightLevel', 'potValue', 'buttonState', 'motion', 'probeTemp']);
  const walk = (list: CodeBlock[]) => list.forEach(b => {
    if (typeof b.params?.varName === 'string' && b.params.varName.trim()) names.add(b.params.varName.trim());
    if (b.children) walk(b.children);
    if (b.elseChildren) walk(b.elseChildren);
  });
  walk(blocks);
  return Array.from(names).sort();
}

// Structural-sharing updates: only the edited block and its ancestors get
// new identities, so React.memo rows for every other block skip rendering.
// (Deep-cloning the whole tree per keystroke made every row re-render and
// froze the desktop app while editing blocks.)
function mapBlockById(
  blocks: CodeBlock[],
  id: string,
  fn: (block: CodeBlock) => CodeBlock,
): CodeBlock[] {
  let changed = false;
  const next = blocks.map(b => {
    if (b.id === id) { changed = true; return fn(b); }
    let copy = b;
    if (b.children) {
      const children = mapBlockById(b.children, id, fn);
      if (children !== b.children) copy = { ...copy, children };
    }
    if (b.elseChildren) {
      const elseChildren = mapBlockById(b.elseChildren, id, fn);
      if (elseChildren !== b.elseChildren) copy = { ...copy, elseChildren };
    }
    if (copy !== b) changed = true;
    return copy;
  });
  return changed ? next : blocks;
}

function updateListAtTarget(
  blocks: CodeBlock[],
  target: Target,
  fn: (list: CodeBlock[]) => CodeBlock[],
): CodeBlock[] {
  if ('root' in target) {
    const rootType = target.root === 'setup' ? 'event_setup' : 'event_loop';
    const root = blocks.find(b => b.type === rootType);
    if (!root) return blocks;
    return mapBlockById(blocks, root.id, b => ({ ...b, children: fn(b.children || []) }));
  }
  return mapBlockById(blocks, target.blockId, b => ({
    ...b,
    [target.branch]: fn(b[target.branch] || []),
  }));
}

// ---------------------------------------------------------------------------
// Small field controls
// ---------------------------------------------------------------------------
const fieldCls = 'bg-slate-950/80 border border-slate-700 rounded px-1 py-0.5 text-[11px] text-white focus:outline-none focus:border-orange-400';

const PinSelect: React.FC<{ value: string; pins: string[]; prefix?: string; onChange: (v: string) => void }> = ({ value, pins, prefix = 'D', onChange }) => (
  <select className={fieldCls} value={value} onChange={e => onChange(e.target.value)}>
    {pins.map(p => <option key={p} value={p}>{p.startsWith('A') ? p : `${prefix}${p}`}</option>)}
  </select>
);

const NumInput: React.FC<{ value: number; width?: string; onChange: (v: number) => void }> = ({ value, width = 'w-14', onChange }) => (
  <input
    type="number"
    className={cn(fieldCls, width)}
    value={Number.isFinite(value) ? value : 0}
    onChange={e => onChange(Number(e.target.value))}
  />
);

const TextInput: React.FC<{ value: string; width?: string; onChange: (v: string) => void }> = ({ value, width = 'w-24', onChange }) => (
  <input
    type="text"
    className={cn(fieldCls, width)}
    value={value}
    onChange={e => onChange(e.target.value)}
  />
);

const Select: React.FC<{ value: string; options: [string, string][]; onChange: (v: string) => void }> = ({ value, options, onChange }) => (
  <select className={fieldCls} value={value} onChange={e => onChange(e.target.value)}>
    {options.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
  </select>
);

// ---------------------------------------------------------------------------
// Expression editor: the value plugged into a block slot
// ---------------------------------------------------------------------------
const EXPR_KINDS: [BlockExpr['kind'], string][] = [
  ['number', 'number'],
  ['variable', 'variable'],
  ['digitalRead', 'digital read (button/PIR)'],
  ['analogRead', 'analog read (LDR/pot)'],
  ['ultrasonic', 'HC-SR04 distance'],
  ['dhtTemp', 'DHT11 temperature'],
  ['dhtHumidity', 'DHT11 humidity'],
  ['ds18Temp', 'DS18B20 temperature'],
  ['math', 'math (a op b)'],
  ['compare', 'compare (a ? b)'],
  ['map', 'map range'],
  ['constrain', 'constrain'],
];

function defaultExpr(kind: BlockExpr['kind'], prev?: BlockExpr): BlockExpr {
  switch (kind) {
    case 'number': return num(Number(prev?.value ?? 0) || 0);
    case 'variable': return varExpr(prev?.varName || 'distance');
    case 'digitalRead': return { kind, pin: prev?.pin || '2' };
    case 'analogRead': return { kind, pin: prev?.pin?.startsWith('A') ? prev.pin : 'A0' };
    case 'ultrasonic': return { kind, trigPin: prev?.trigPin || '9', echoPin: prev?.echoPin || '10' };
    case 'math': return { kind, op: '+', left: prev?.left || varExpr('lightLevel'), right: prev?.right || num(10) };
    case 'compare': return { kind, op: '<', left: prev?.left || varExpr('distance'), right: prev?.right || num(20) };
    case 'map': return { kind, left: prev?.left || varExpr('potValue'), fromMin: 0, fromMax: 1023, toMin: 0, toMax: 180 };
    case 'constrain': return { kind, left: prev?.left || varExpr('distance'), min: 0, max: 100 };
    default: return { kind };
  }
}

const ExprEditor = React.memo(function ExprEditor({ expr, variables, simple, onChange }: {
  expr: BlockExpr;
  variables: string[];
  simple?: boolean;
  onChange: (expr: BlockExpr) => void;
}) {
  const kinds = simple ? EXPR_KINDS.filter(([k]) => !['math', 'compare', 'map', 'constrain'].includes(k)) : EXPR_KINDS;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <Select
        value={expr.kind}
        options={kinds as [string, string][]}
        onChange={kind => onChange(defaultExpr(kind as BlockExpr['kind'], expr))}
      />
      {expr.kind === 'number' && (
        <NumInput value={Number(expr.value ?? 0)} onChange={v => onChange({ ...expr, value: v })} />
      )}
      {expr.kind === 'variable' && (
        <>
          <select className={fieldCls} value={expr.varName || ''} onChange={e => onChange({ ...expr, varName: e.target.value })}>
            {variables.map(v => <option key={v} value={v}>{v}</option>)}
          </select>
          <TextInput width="w-20" value={expr.varName || ''} onChange={v => onChange({ ...expr, varName: v })} />
        </>
      )}
      {expr.kind === 'digitalRead' && (
        <PinSelect value={expr.pin || '2'} pins={DIGITAL_PINS} onChange={pin => onChange({ ...expr, pin })} />
      )}
      {expr.kind === 'analogRead' && (
        <PinSelect value={expr.pin || 'A0'} pins={ANALOG_PINS} onChange={pin => onChange({ ...expr, pin })} />
      )}
      {expr.kind === 'ultrasonic' && (
        <>
          <span className="text-[10px] opacity-70">Trig</span>
          <PinSelect value={expr.trigPin || '9'} pins={DIGITAL_PINS} onChange={trigPin => onChange({ ...expr, trigPin })} />
          <span className="text-[10px] opacity-70">Echo</span>
          <PinSelect value={expr.echoPin || '10'} pins={DIGITAL_PINS} onChange={echoPin => onChange({ ...expr, echoPin })} />
        </>
      )}
      {(expr.kind === 'math' || expr.kind === 'compare') && (
        <>
          <ExprEditor simple expr={expr.left || num(0)} variables={variables} onChange={left => onChange({ ...expr, left })} />
          <Select
            value={expr.op || (expr.kind === 'math' ? '+' : '<')}
            options={(expr.kind === 'math' ? ['+', '-', '*', '/', '%'] : ['<', '>', '<=', '>=', '==', '!=']).map(o => [o, o] as [string, string])}
            onChange={op => onChange({ ...expr, op })}
          />
          <ExprEditor simple expr={expr.right || num(0)} variables={variables} onChange={right => onChange({ ...expr, right })} />
        </>
      )}
      {expr.kind === 'map' && (
        <>
          <ExprEditor simple expr={expr.left || num(0)} variables={variables} onChange={left => onChange({ ...expr, left })} />
          <span className="text-[10px] opacity-70">from</span>
          <NumInput width="w-12" value={expr.fromMin ?? 0} onChange={fromMin => onChange({ ...expr, fromMin })} />
          <span className="text-[10px] opacity-70">–</span>
          <NumInput width="w-14" value={expr.fromMax ?? 1023} onChange={fromMax => onChange({ ...expr, fromMax })} />
          <span className="text-[10px] opacity-70">to</span>
          <NumInput width="w-12" value={expr.toMin ?? 0} onChange={toMin => onChange({ ...expr, toMin })} />
          <span className="text-[10px] opacity-70">–</span>
          <NumInput width="w-12" value={expr.toMax ?? 255} onChange={toMax => onChange({ ...expr, toMax })} />
        </>
      )}
      {expr.kind === 'constrain' && (
        <>
          <ExprEditor simple expr={expr.left || num(0)} variables={variables} onChange={left => onChange({ ...expr, left })} />
          <span className="text-[10px] opacity-70">between</span>
          <NumInput width="w-12" value={expr.min ?? 0} onChange={min => onChange({ ...expr, min })} />
          <span className="text-[10px] opacity-70">and</span>
          <NumInput width="w-12" value={expr.max ?? 255} onChange={max => onChange({ ...expr, max })} />
        </>
      )}
    </span>
  );
});

// ---------------------------------------------------------------------------
// Main editor
// ---------------------------------------------------------------------------
interface BlockCodeEditorProps {
  userCode: string;
  onUpdateCode: (newCode: string) => void;
}

const BlockCodeEditorInner: React.FC<BlockCodeEditorProps> = ({ userCode, onUpdateCode }) => {
  const [blocks, setBlocks] = useState<CodeBlock[]>(loadStoredBlocks);
  const [lastGeneratedCode, setLastGeneratedCode] = useState<string>(loadStoredGeneratedCode);
  const [activeCategory, setActiveCategory] = useState<PaletteCategory>('input');
  const [target, setTarget] = useState<Target>({ root: 'loop' });
  const [showGenerated, setShowGenerated] = useState(false);

  // Stable variable list: identity only changes when the set of names does,
  // so memoized block rows are not invalidated by unrelated edits.
  const variablesKey = useMemo(() => collectVariables(blocks).join('\u0000'), [blocks]);
  const variables = useMemo(() => variablesKey.split('\u0000'), [variablesKey]);
  // Generated-code preview compiles lazily, only while it is open.
  const generatedCode = useMemo(
    () => (showGenerated ? compileBlocksToCpp(blocks) : ''),
    [showGenerated, blocks],
  );
  // Text code that did not come from these blocks (hand edit / template).
  const diverged = userCode.trim() !== '' && userCode !== lastGeneratedCode;

  const blocksRef = useRef(blocks);
  const targetRef = useRef(target);
  targetRef.current = target;
  const onUpdateCodeRef = useRef(onUpdateCode);
  onUpdateCodeRef.current = onUpdateCode;
  const pendingRef = useRef<CodeBlock[] | null>(null);
  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Compile + persist + push to the runtime. Debounced while editing:
  // doing this synchronously per keystroke (plus the workspace-wide
  // re-render and simulation reboot it triggers) froze the desktop app.
  const flushPending = useCallback(() => {
    if (flushTimerRef.current) { clearTimeout(flushTimerRef.current); flushTimerRef.current = null; }
    const next = pendingRef.current;
    if (!next) return;
    pendingRef.current = null;
    const code = compileBlocksToCpp(next);
    setLastGeneratedCode(code);
    try {
      localStorage.setItem(BLOCKS_STORAGE_KEY, JSON.stringify(next));
      localStorage.setItem(GENERATED_CODE_STORAGE_KEY, code);
    } catch { /* storage unavailable: editing still works for the session */ }
    onUpdateCodeRef.current(code);
  }, []);

  const applyNext = useCallback((next: CodeBlock[], immediate = false) => {
    blocksRef.current = next;
    setBlocks(next);
    pendingRef.current = next;
    if (immediate) { flushPending(); return; }
    if (flushTimerRef.current) clearTimeout(flushTimerRef.current);
    flushTimerRef.current = setTimeout(flushPending, 350);
  }, [flushPending]);

  // Never lose the last edit when switching to Text mode / unmounting.
  useEffect(() => flushPending, [flushPending]);

  const addBlock = useCallback((item: PaletteItem) => {
    const current = blocksRef.current;
    const t = targetRef.current;
    const withTarget = updateListAtTarget(current, t, list => [...list, item.make()]);
    applyNext(withTarget !== current
      ? withTarget
      : updateListAtTarget(current, { root: 'loop' }, list => [...list, item.make()]));
  }, [applyNext]);

  const updateParams = useCallback((blockId: string, patch: Record<string, any>) => {
    applyNext(mapBlockById(blocksRef.current, blockId, b => ({
      ...b,
      params: { ...b.params, ...patch },
    })));
  }, [applyNext]);

  const listAction = useCallback((
    listTarget: Target,
    index: number,
    action: 'up' | 'down' | 'delete' | 'duplicate' | 'swapRoot',
  ) => {
    const current = blocksRef.current;
    if (action === 'swapRoot' && 'root' in listTarget) {
      let moved: CodeBlock | undefined;
      const without = updateListAtTarget(current, listTarget, list => {
        moved = list[index];
        return list.filter((_, i) => i !== index);
      });
      if (!moved) return;
      const block = moved;
      applyNext(updateListAtTarget(
        without,
        { root: listTarget.root === 'setup' ? 'loop' : 'setup' },
        list => [...list, block],
      ));
      return;
    }
    applyNext(updateListAtTarget(current, listTarget, list => {
      if (index < 0 || index >= list.length) return list;
      const next = [...list];
      if (action === 'delete') next.splice(index, 1);
      else if (action === 'up' && index > 0) [next[index - 1], next[index]] = [next[index], next[index - 1]];
      else if (action === 'down' && index < next.length - 1) [next[index + 1], next[index]] = [next[index], next[index + 1]];
      else if (action === 'duplicate') {
        const copy = JSON.parse(JSON.stringify(next[index])) as CodeBlock;
        const reId = (b: CodeBlock) => { b.id = newId(); b.children?.forEach(reId); b.elseChildren?.forEach(reId); };
        reId(copy);
        next.splice(index + 1, 0, copy);
      }
      return next;
    }));
  }, [applyNext]);

  const setupChildren = blocks.find(b => b.type === 'event_setup')?.children || [];
  const loopChildren = blocks.find(b => b.type === 'event_loop')?.children || [];
  const activeTargetKey = targetKey(target);
  const rowCtx: BlockRowContext = { variables, activeTargetKey, updateParams, listAction, setTarget };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-950 p-3 space-y-3">
      {diverged && (
        <div className="rounded-xl border border-amber-500/50 bg-amber-500/10 p-2.5 text-[11px] text-amber-200 space-y-2">
          <div className="flex gap-1.5">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" />
            <span>
              Your text code is different from these blocks, so it has <b>not</b> been changed.
              Editing any block — or pressing the button below — will replace the text code with the blocks' code.
            </span>
          </div>
          <button
            onClick={() => applyNext(blocksRef.current, true)}
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg font-bold bg-orange-500 hover:bg-orange-400 text-white"
          >
            <Play className="w-3 h-3" /> Replace text code with blocks
          </button>
        </div>
      )}

      <div className="flex flex-wrap gap-1">
        {(Object.keys(CATEGORY_META) as PaletteCategory[]).map(cat => (
          <button
            key={cat}
            onClick={() => setActiveCategory(cat)}
            className={cn(
              'px-2.5 py-1 rounded-full text-[11px] font-bold text-white transition-all',
              CATEGORY_META[cat].chip,
              activeCategory === cat ? 'ring-2 ring-white/70 scale-105' : 'opacity-55 hover:opacity-90',
            )}
          >
            {CATEGORY_META[cat].label}
          </button>
        ))}
      </div>

      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-2 space-y-1">
        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
          Add to: <span className="text-orange-400">
            {'root' in target ? (target.root === 'setup' ? 'Setup (runs once)' : 'Loop (runs forever)') : 'selected branch'}
          </span>
        </div>
        <div className="flex flex-wrap gap-1">
          {PALETTE[activeCategory].map(item => (
            <button
              key={item.label}
              onClick={() => addBlock(item)}
              className={cn(
                'flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-semibold hover:brightness-125 transition-all',
                CATEGORY_META[activeCategory].block,
              )}
            >
              <Plus className="w-3 h-3" /> {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-3">
        <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-2">
          <TargetHeader
            label="Setup — runs once"
            active={activeTargetKey === 'setup'}
            onSelect={() => setTarget({ root: 'setup' })}
          />
          <div className="mt-1.5">{renderBlockList(setupChildren, { root: 'setup' }, rowCtx)}</div>
        </section>
        <section className="rounded-xl border border-orange-500/30 bg-slate-900/50 p-2">
          <TargetHeader
            label="Loop — runs forever"
            active={activeTargetKey === 'loop'}
            onSelect={() => setTarget({ root: 'loop' })}
          />
          <div className="mt-1.5">{renderBlockList(loopChildren, { root: 'loop' }, rowCtx)}</div>
        </section>
      </div>

      <details
        className="rounded-xl border border-slate-800 bg-slate-900/50"
        onToggle={e => setShowGenerated((e.target as HTMLDetailsElement).open)}
      >
        <summary className="px-3 py-2 text-[11px] font-bold text-slate-300 cursor-pointer">
          Generated Arduino code
        </summary>
        <pre className="px-3 pb-3 font-mono text-[10px] leading-4 text-slate-400 overflow-x-auto whitespace-pre">{generatedCode}</pre>
      </details>
    </div>
  );
};

// Memoized: the simulation tick re-renders the workspace ~7x/second;
// with stable props this editor (hundreds of selects/inputs) is skipped.
export const BlockCodeEditor = React.memo(BlockCodeEditorInner);

// --- parameter editors per block type -----------------------------------
function renderBlockParams(
  block: CodeBlock,
  variables: string[],
  updateParams: (blockId: string, patch: Record<string, any>) => void,
): React.ReactNode {
    const p = block.params || {};
    const set = (patch: Record<string, any>) => updateParams(block.id, patch);
    const exprOr = (fallback: number): BlockExpr => p.expr || num(fallback);

    switch (block.type) {
      case 'io_pin_mode':
        return (<>
          <PinSelect value={p.pin || '13'} pins={[...DIGITAL_PINS, ...ANALOG_PINS]} onChange={pin => set({ pin })} />
          <Select value={p.mode || 'OUTPUT'} onChange={mode => set({ mode })}
            options={[['OUTPUT', 'OUTPUT'], ['INPUT', 'INPUT'], ['INPUT_PULLUP', 'INPUT_PULLUP (button)']]} />
        </>);
      case 'io_digital_read':
      case 'sensor_button':
      case 'sensor_pir':
        return (<>
          <PinSelect value={p.pin || '2'} pins={DIGITAL_PINS} onChange={pin => set({ pin })} />
          <span className="text-[10px] opacity-70">→</span>
          <TextInput width="w-24" value={p.varName || ''} onChange={varName => set({ varName })} />
          {block.type === 'sensor_button' && (
            <label className="flex items-center gap-1 text-[10px]">
              <input type="checkbox" checked={!!p.pullup} onChange={e => set({ pullup: e.target.checked })} />
              pull-up
            </label>
          )}
        </>);
      case 'io_analog_read':
      case 'sensor_ldr':
      case 'sensor_potentiometer':
        return (<>
          <PinSelect value={p.pin || 'A0'} pins={ANALOG_PINS} onChange={pin => set({ pin })} />
          <span className="text-[10px] opacity-70">→</span>
          <TextInput width="w-24" value={p.varName || ''} onChange={varName => set({ varName })} />
        </>);
      case 'sensor_ultrasonic':
        return (<>
          <span className="text-[10px] opacity-70">Trig</span>
          <PinSelect value={p.trigPin || '9'} pins={DIGITAL_PINS} onChange={trigPin => set({ trigPin })} />
          <span className="text-[10px] opacity-70">Echo</span>
          <PinSelect value={p.echoPin || '10'} pins={DIGITAL_PINS} onChange={echoPin => set({ echoPin })} />
          <span className="text-[10px] opacity-70">cm →</span>
          <TextInput width="w-20" value={p.varName || 'distance'} onChange={varName => set({ varName })} />
        </>);
      case 'sensor_dht11':
        return (<>
          <span className="text-[10px] opacity-70">DATA pin</span>
          <PinSelect value={p.pin || '4'} pins={DIGITAL_PINS} onChange={pin => set({ pin })} />
        </>);
      case 'sensor_temp_ds18b20':
        return (<>
          <span className="text-[10px] opacity-70">DATA pin</span>
          <PinSelect value={p.pin || '2'} pins={DIGITAL_PINS} onChange={pin => set({ pin })} />
          <span className="text-[10px] opacity-70">°C →</span>
          <TextInput width="w-20" value={p.varName || 'probeTemp'} onChange={varName => set({ varName })} />
        </>);
      case 'io_digital_write':
      case 'actuator_led':
      case 'actuator_relay':
        return (<>
          <PinSelect value={p.pin || '13'} pins={DIGITAL_PINS} onChange={pin => set({ pin })} />
          <Select value={p.state || 'HIGH'} onChange={state => set({ state })}
            options={[['HIGH', 'HIGH (on)'], ['LOW', 'LOW (off)']]} />
        </>);
      case 'io_analog_write':
        return (<>
          <PinSelect value={p.pin || '6'} pins={PWM_PINS} onChange={pin => set({ pin })} />
          <ExprEditor expr={exprOr(p.value ?? 128)} variables={variables} onChange={expr => set({ expr })} />
        </>);
      case 'actuator_servo_angle':
        return (<>
          <PinSelect value={p.pin || '9'} pins={DIGITAL_PINS} onChange={pin => set({ pin })} />
          <ExprEditor expr={exprOr(p.angle ?? 90)} variables={variables} onChange={expr => set({ expr })} />
          <span className="text-[10px] opacity-70">degrees</span>
        </>);
      case 'actuator_dc_motor':
        return (<>
          <PinSelect value={p.pin || '5'} pins={PWM_PINS} onChange={pin => set({ pin })} />
          <ExprEditor expr={exprOr(p.speed ?? 200)} variables={variables} onChange={expr => set({ expr })} />
        </>);
      case 'actuator_motor_driver':
        return (<>
          <Select value={p.direction || 'FORWARD'} onChange={direction => set({ direction })}
            options={[['FORWARD', 'Forward'], ['BACKWARD', 'Backward'], ['STOP', 'Stop']]} />
          <ExprEditor expr={exprOr(p.speed ?? 200)} variables={variables} onChange={expr => set({ expr })} />
        </>);
      case 'actuator_buzzer_tone':
        return (<>
          <PinSelect value={p.pin || '8'} pins={DIGITAL_PINS} onChange={pin => set({ pin })} />
          <ExprEditor expr={exprOr(p.frequency ?? 1000)} variables={variables} onChange={expr => set({ expr })} />
          <span className="text-[10px] opacity-70">Hz for</span>
          <NumInput width="w-16" value={p.duration ?? 0} onChange={duration => set({ duration })} />
          <span className="text-[10px] opacity-70">ms (0 = keep sounding)</span>
        </>);
      case 'actuator_buzzer_stop':
        return <PinSelect value={p.pin || '8'} pins={DIGITAL_PINS} onChange={pin => set({ pin })} />;
      case 'actuator_lcd_i2c':
        if (p.action === 'clear') return <span className="text-[10px] opacity-70">clear display</span>;
        return (<>
          <span className="text-[10px] opacity-70">row</span>
          <Select value={String(p.row ?? 0)} onChange={row => set({ row: Number(row) })} options={[['0', '1'], ['1', '2']]} />
          <span className="text-[10px] opacity-70">col</span>
          <NumInput width="w-12" value={p.col ?? 0} onChange={col => set({ col })} />
          {p.expr
            ? <ExprEditor expr={p.expr} variables={variables} onChange={expr => set({ expr })} />
            : <TextInput width="w-28" value={p.text ?? ''} onChange={text => set({ text })} />}
        </>);
      case 'serial_print':
        return (<>
          {p.expr
            ? <ExprEditor expr={p.expr} variables={variables} onChange={expr => set({ expr })} />
            : <TextInput width="w-28" value={p.text ?? ''} onChange={text => set({ text })} />}
          <label className="flex items-center gap-1 text-[10px]">
            <input type="checkbox" checked={p.newline !== false} onChange={e => set({ newline: e.target.checked })} />
            new line
          </label>
        </>);
      case 'control_if':
      case 'control_if_else':
      case 'control_while':
        return (<>
          <ExprEditor simple expr={p.left || varExpr('distance')} variables={variables} onChange={left => set({ left })} />
          <Select value={p.operator || '<'} onChange={operator => set({ operator })}
            options={['<', '>', '<=', '>=', '==', '!='].map(o => [o, o] as [string, string])} />
          <ExprEditor simple expr={p.right || num(20)} variables={variables} onChange={right => set({ right })} />
        </>);
      case 'control_repeat':
        return (<>
          <NumInput value={p.count ?? 5} onChange={count => set({ count })} />
          <span className="text-[10px] opacity-70">times</span>
        </>);
      case 'control_wait':
        return (<>
          <NumInput width="w-20" value={p.ms ?? 500} onChange={ms => set({ ms })} />
          <span className="text-[10px] opacity-70">ms</span>
        </>);
      case 'control_forever':
        return <span className="text-[10px] opacity-70">runs forever (while true)</span>;
      case 'op_map':
        return (<>
          <TextInput width="w-20" value={p.varName || 'mapped'} onChange={varName => set({ varName })} />
          <span className="text-[10px] opacity-70">= map</span>
          <ExprEditor simple expr={p.expr || varExpr('lightLevel')} variables={variables} onChange={expr => set({ expr })} />
          <NumInput width="w-12" value={p.fromMin ?? 0} onChange={fromMin => set({ fromMin })} />
          <span className="text-[10px] opacity-70">–</span>
          <NumInput width="w-14" value={p.fromMax ?? 1023} onChange={fromMax => set({ fromMax })} />
          <span className="text-[10px] opacity-70">→</span>
          <NumInput width="w-12" value={p.toMin ?? 0} onChange={toMin => set({ toMin })} />
          <span className="text-[10px] opacity-70">–</span>
          <NumInput width="w-12" value={p.toMax ?? 255} onChange={toMax => set({ toMax })} />
        </>);
      case 'op_constrain':
        return (<>
          <TextInput width="w-20" value={p.varName || 'limited'} onChange={varName => set({ varName })} />
          <span className="text-[10px] opacity-70">= constrain</span>
          <ExprEditor simple expr={p.expr || varExpr('distance')} variables={variables} onChange={expr => set({ expr })} />
          <span className="text-[10px] opacity-70">between</span>
          <NumInput width="w-12" value={p.min ?? 0} onChange={min => set({ min })} />
          <span className="text-[10px] opacity-70">and</span>
          <NumInput width="w-12" value={p.max ?? 255} onChange={max => set({ max })} />
        </>);
      case 'var_declare':
        return (<>
          <Select value={p.varType || 'int'} onChange={varType => set({ varType })}
            options={[['int', 'int'], ['float', 'float'], ['long', 'long'], ['bool', 'bool']]} />
          <TextInput width="w-24" value={p.varName || ''} onChange={varName => set({ varName })} />
          <span className="text-[10px] opacity-70">=</span>
          <NumInput value={p.value ?? 0} onChange={value => set({ value })} />
        </>);
      case 'var_set':
        return (<>
          <TextInput width="w-24" value={p.varName || ''} onChange={varName => set({ varName })} />
          <span className="text-[10px] opacity-70">=</span>
          <ExprEditor expr={exprOr(p.value ?? 0)} variables={variables} onChange={expr => set({ expr })} />
        </>);
      default:
        return null;
    }
}

interface BlockRowContext {
  variables: string[];
  activeTargetKey: string;
  updateParams: (blockId: string, patch: Record<string, any>) => void;
  listAction: (listTarget: Target, index: number, action: 'up' | 'down' | 'delete' | 'duplicate' | 'swapRoot') => void;
  setTarget: (target: Target) => void;
}

const isContainer = (b: CodeBlock) =>
  ['control_if', 'control_if_else', 'control_repeat', 'control_while', 'control_forever'].includes(b.type);

function renderBlockList(list: CodeBlock[], listTarget: Target, ctx: BlockRowContext): React.ReactNode {
  return (
    <div className="space-y-1.5">
      {list.length === 0 && (
        <div className="text-[11px] text-slate-500 italic px-2 py-1">Empty — pick a block from the palette above.</div>
      )}
      {list.map((block, index) => (
        <BlockRow key={block.id} block={block} index={index} listTarget={listTarget} ctx={ctx} />
      ))}
    </div>
  );
}

// One memoized row per block: editing a block re-renders only that row
// (and its container ancestors), not the whole program.
const BlockRow = React.memo(function BlockRow({ block, index, listTarget, ctx }: {
  block: CodeBlock;
  index: number;
  listTarget: Target;
  ctx: BlockRowContext;
}) {
  const { variables, activeTargetKey, updateParams, listAction, setTarget } = ctx;
  return (
    <div className={cn('rounded-lg border px-2 py-1.5', CATEGORY_META[categoryOfBlock(block)].block)}>
      <div className="flex items-start gap-1">
        <div className="flex-1 min-w-0">
          <div className="text-[11px] font-bold leading-tight">{BLOCK_LABELS[block.type] || block.type}</div>
          <div className="flex flex-wrap items-center gap-1 mt-1">{renderBlockParams(block, variables, updateParams)}</div>
        </div>
        <div className="flex shrink-0 gap-0.5 text-slate-300">
          <button aria-label="Move up" title="Move up" className="p-0.5 rounded hover:bg-white/10" onClick={() => listAction(listTarget, index, 'up')}><ChevronUp className="w-3.5 h-3.5" /></button>
          <button aria-label="Move down" title="Move down" className="p-0.5 rounded hover:bg-white/10" onClick={() => listAction(listTarget, index, 'down')}><ChevronDown className="w-3.5 h-3.5" /></button>
          {'root' in listTarget && (
            <button aria-label={listTarget.root === 'setup' ? 'Move to loop' : 'Move to setup'} title={listTarget.root === 'setup' ? 'Move to loop' : 'Move to setup'} className="p-0.5 rounded hover:bg-white/10" onClick={() => listAction(listTarget, index, 'swapRoot')}><ArrowLeftRight className="w-3.5 h-3.5" /></button>
          )}
          <button aria-label="Duplicate" title="Duplicate" className="p-0.5 rounded hover:bg-white/10" onClick={() => listAction(listTarget, index, 'duplicate')}><Copy className="w-3.5 h-3.5" /></button>
          <button aria-label="Delete" title="Delete" className="p-0.5 rounded hover:bg-white/10 hover:text-rose-300" onClick={() => listAction(listTarget, index, 'delete')}><Trash2 className="w-3.5 h-3.5" /></button>
        </div>
      </div>

      {isContainer(block) && (
        <div className="mt-1.5 ml-3 pl-2 border-l-2 border-white/20 space-y-1.5">
          <TargetHeader
            label={block.type === 'control_if_else' ? 'then' : 'do'}
            active={activeTargetKey === targetKey({ blockId: block.id, branch: 'children' })}
            onSelect={() => setTarget({ blockId: block.id, branch: 'children' })}
          />
          {renderBlockList(block.children || [], { blockId: block.id, branch: 'children' }, ctx)}
          {block.type === 'control_if_else' && (
            <>
              <TargetHeader
                label="else"
                active={activeTargetKey === targetKey({ blockId: block.id, branch: 'elseChildren' })}
                onSelect={() => setTarget({ blockId: block.id, branch: 'elseChildren' })}
              />
              {renderBlockList(block.elseChildren || [], { blockId: block.id, branch: 'elseChildren' }, ctx)}
            </>
          )}
        </div>
      )}
    </div>
  );
}, (prev, next) =>
  prev.block === next.block &&
  prev.index === next.index &&
  targetKey(prev.listTarget) === targetKey(next.listTarget) &&
  prev.ctx.variables === next.ctx.variables &&
  prev.ctx.activeTargetKey === next.ctx.activeTargetKey &&
  prev.ctx.updateParams === next.ctx.updateParams &&
  prev.ctx.listAction === next.ctx.listAction);

const TargetHeader = React.memo(function TargetHeader({ label, active, onSelect }: { label: string; active: boolean; onSelect: () => void }) { return (
  <button aria-label="New palette blocks will be added here"
    onClick={onSelect}
    title="New palette blocks will be added here"
    className={cn(
      'flex items-center gap-1 text-[11px] font-bold rounded px-1.5 py-0.5 transition-all',
      active ? 'bg-orange-500 text-white' : 'text-slate-400 hover:text-white hover:bg-slate-800',
    )}
  >
    <Plus className="w-3 h-3" /> {label}
  </button>
); });
