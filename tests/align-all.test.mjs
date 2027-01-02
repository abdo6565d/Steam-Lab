// Align All must visibly arrange components in tidy rows. The old
// implementation only rounded positions to the 20px grid, which was a
// no-op because dragging already snaps — the button looked broken.
import assert from 'node:assert';
import fs from 'node:fs';

const workspace = fs.readFileSync(
  new URL('../src/components/circuit-workspace/CircuitWorkspace.tsx', import.meta.url), 'utf8');
const canvas = fs.readFileSync(
  new URL('../src/components/circuit-workspace/InteractiveCanvas.tsx', import.meta.url), 'utf8');
const shortcuts = fs.readFileSync(
  new URL('../src/components/circuit-workspace/KeyboardShortcutsModal.tsx', import.meta.url), 'utf8');
const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

// Real layout: reading-order sort, row wrapping, definition sizes,
// rotation-aware footprint, grid-snapped positions.
assert.match(workspace, /sort\(\(a, b\) => \(a\.y - b\.y\) \|\| \(a\.x - b\.x\)\)/);
assert.match(workspace, /maxRowWidth/);
assert.match(workspace, /WORKSPACE_COMPONENTS\.find\(d => d\.id === c\.defId\)/);
assert.match(workspace, /% 180\) \+ 180\) % 180 === 90/);

// Old wire bend points are cleared so wires redraw pin-to-pin.
assert.match(workspace, /waypoints: undefined/);

// Visible confirmation, not just a log line.
assert.match(workspace, /showShortcutFeedback\(`Aligned \$\{nextComps\.length\} components`, 'Align All'\)/);

// The old snap-only body is gone.
assert.doesNotMatch(workspace, /Aligned all components to \$\{gridSize\}px grid/);

// Button + shortcut descriptions describe the real behaviour.
assert.match(canvas, /Align all components into tidy rows/);
assert.match(shortcuts, /Align all components into tidy rows \(wires follow\)/);

// Release 1.0.4 carries the fix.
assert.strictEqual(pkg.version, '1.0.5-beta.9');

console.log('align-all: ok');
