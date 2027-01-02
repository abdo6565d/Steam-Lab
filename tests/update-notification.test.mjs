// Update card + trial channel: in-app English card instead of the Windows
// dialog, Later reappears, ask-first download/install, silent in-place
// install, pre-releases only for the admin trial machine.
import assert from 'node:assert';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const main = read('../electron/main.cjs');
const preload = read('../electron/preload.cjs');
const card = read('../src/components/UpdateNotification.tsx');
const app = read('../src/App.tsx');
const docs = read('../docs/desktop-electron.md');
const pkg = JSON.parse(read('../package.json'));

// No Windows dialog prompt anymore.
assert.doesNotMatch(main, /showMessageBox/);
assert.doesNotMatch(main, /dialog\.show/);

// Ask-first behaviour and silent in-place install are unchanged.
assert.match(main, /autoUpdater\.autoDownload = false;/);
assert.match(main, /autoUpdater\.autoInstallOnAppQuit = false;/);
assert.match(main, /autoUpdater\.quitAndInstall\(true, true\);/);

// Trial channel: pre-releases only with local trial mode.
assert.match(main, /autoUpdater\.allowPrerelease = isTrialMode\(\);/);
assert.match(main, /trial-mode\.txt/);
assert.match(main, /STEAMIVORA_TRIAL/);
assert.doesNotMatch(main, /allowPrerelease = true/);

// Later hides now, returns on periodic check / next launch.
assert.match(main, /dismissedVersion/);
assert.match(main, /interval-4h/);
assert.match(main, /download-progress/);

// Card: English, slide-in, logo, buttons, progress, background line.
for (const text of ['A new update is available!', 'Update now', 'Later',
  'Installs silently in the background', 'STEAMIVORA_LOGO_DATA_URI',
  'translateX(calc(100% + 3rem))', 'Downloading update']) {
  assert.ok(card.includes(text), `card missing: ${text}`);
}
assert.doesNotMatch(card, /[\u0600-\u06FF]/); // no Arabic in the card

// Bridge + desktop-only mounting (never on the web build).
assert.match(preload, /onUpdateEvent/);
assert.match(preload, /updateAction/);
assert.match(app, /IS_DESKTOP && <UpdateNotification \/>/);

// Trial workflow documented; version untouched by this change.
assert.match(docs, /Trial releases \(admin only\)/);
assert.match(docs, /trial-mode\.txt/);
assert.strictEqual(pkg.version, '1.0.5-beta.9');

console.log('update-notification: ok');
