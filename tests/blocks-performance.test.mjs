// Performance guards: editing block-based code must not freeze the app.
// Regression (2027-01-02): in the desktop pre-release, editing blocks hung
// the whole application. Causes: every keystroke deep-cloned the block
// tree (re-rendering every row), compiled + wrote localStorage + pushed
// code synchronously (workspace re-render + simulation reboot), the
// workspace autosave wrote 5 localStorage keys per keystroke, and the
// simulation tick re-rendered the blocks editor and component library.
import assert from 'node:assert';
import fs from 'node:fs';
const blocks = fs.readFileSync(new URL('../src/components/circuit-workspace/BlockCodeEditor.tsx', import.meta.url), 'utf8');
const workspace = fs.readFileSync(new URL('../src/components/circuit-workspace/CircuitWorkspace.tsx', import.meta.url), 'utf8');
const library = fs.readFileSync(new URL('../src/components/circuit-workspace/ComponentLibrarySidebar.tsx', import.meta.url), 'utf8');

// Structural-sharing updates, no deep clone per edit.
assert.match(blocks, /function mapBlockById/);
assert.doesNotMatch(blocks, /cloneBlocks\(blocks\)/);
// One memoized row per block; the editor itself is memoized so the
// simulation tick does not re-render hundreds of selects/inputs.
assert.match(blocks, /const BlockRow = React\.memo/);
assert.match(blocks, /export const BlockCodeEditor = React\.memo/);
// Compile/persist/push is debounced, flushed on unmount.
assert.match(blocks, /flushTimerRef\.current = setTimeout\(flushPending, 350\)/);
assert.match(blocks, /useEffect\(\(\) => flushPending, \[flushPending\]\)/);
// Generated-code preview compiles lazily (only while open).
assert.match(blocks, /showGenerated \? compileBlocksToCpp\(blocks\) : ''/);
// Workspace autosave is debounced and flushed before close.
assert.match(workspace, /setTimeout\(\(\) => autosavePayloadRef\.current\?\.\(\), 600\)/);
assert.match(workspace, /addEventListener\('beforeunload', flush\)/);
// Stable onUpdateCode identity for memoized editors.
assert.match(workspace, /placedComponentsRef\.current\.find/);
// Component library does not re-render with the simulation tick.
assert.match(library, /export const ComponentLibrarySidebar = React\.memo/);
console.log('blocks-performance tests passed');
