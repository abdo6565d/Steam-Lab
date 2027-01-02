# Steamivora desktop app (Electron)

One codebase, two targets:

- **Web** — GitHub Pages, base `/S_3La/`, with the 2D/3D switch.
  Unchanged: `npm run build`.
- **Desktop** — Electron app named **Steamivora**, same renderer built
  with relative paths and **no 2D/3D chooser** (fixed workspace):
  `npm run build:desktop` (`VITE_BASE=./ VITE_DESKTOP=1`).

## What the desktop app does

- Opens with the approved transparent logo-reveal splash
  (`electron/splash.html` + `splash.webm`, 3 seconds), then shows the app.
- App icon is the Spark Bot face (`build/icon.png`, generated).
- **Auto-update:** `electron-updater` checks GitHub Releases of
  `abdo6565d/S_3La` on launch (and every 4 hours). The prompt is our
  own in-app Steamivora card (slides in from the right, English:
  "A new update is available!", **Update now** / **Later**) — not a
  Windows dialog. **Later** (or ✕) only hides it: it returns on the next
  launch and on periodic checks until the user updates. **Update now**
  downloads with a progress bar in the card, then asks to restart in the
  same card; after confirmation the install is silent, in the same
  folder, and the app reopens by itself. Nothing downloads or installs
  without the user pressing the buttons.
- **Private device counter (host only):** installed builds send a silent
  ping on launch with only a random device id (kept in `userData`) and
  the app version, so the host can see total installs (first launch) and
  devices active in the last 7/30 days. Users see nothing in the app and
  no personal data is sent. One-time setup: run
  `supabase/steamivora-device-stats.sql` in the Mindivora Supabase
  project's SQL Editor; the numbers then appear in the Mindivora admin
  under إحصائيات الموقع (admin account only).
- External links open in the system browser. Single-instance lock.

## Binary assets in the repo

The publishing path carries UTF-8 text only, so the splash video and the
icon are stored as base64 text in `electron/assets/*.b64`.
`npm run prepare:assets` materializes `electron/splash.webm` and
`build/icon.png` from them. Every desktop script runs it first.

## Build / release

- Local run: `npm run electron`
- Windows installer locally (on Windows): `npm run dist:win`
  → `release/Steamivora-Setup-<version>.exe`
- **Release flow (normal path):** bump `version` in `package.json`,
  push to `main`, then push a matching tag `v<version>`. The
  `desktop-release` GitHub Actions workflow builds the installer on
  Windows and publishes it (plus `latest.yml` for auto-update) to
  GitHub Releases. Users download `Steamivora-Setup-<version>.exe`
  from the Releases page and run it; later versions arrive by
  auto-update. A manual `workflow_dispatch` run builds the installer
  as a downloadable Actions artifact without publishing a release.

Note: the installer is not code-signed, so Windows SmartScreen may show
"Windows protected your PC" on first run — choose **More info → Run
anyway**. Code signing needs a paid certificate and can be added later.

## One-time step: add the release workflow file

The GitHub integration used to publish this repo cannot write files
under `.github/workflows/` (GitHub returns 403), so the workflow below
must be added once by the repo owner: on github.com open the repo →
**Add file → Create new file**, name it
`.github/workflows/desktop-release.yml`, paste this content, commit.
After that, pushing a `v<version>` tag (Releases → Draft a new release
→ create tag `v1.0.0`) builds and publishes the installer automatically,
and **Actions → Build Steamivora Windows installer → Run workflow**
builds a downloadable installer artifact any time.

```yaml
name: Build Steamivora Windows installer

# Push a version tag (v1.0.0, v1.0.1, ...) to build the Windows installer
# and publish it to GitHub Releases. Installed copies of Steamivora check
# Releases on launch and auto-update from there.
# workflow_dispatch builds the installer as a downloadable artifact only.
on:
  push:
    tags: ['v*']
  workflow_dispatch:

permissions:
  contents: write

jobs:
  windows-installer:
    runs-on: windows-latest
    steps:
      - name: Checkout
        uses: actions/checkout@v4

      - name: Set up Node
        uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: 'npm'

      - name: Install dependencies
        run: npm ci

      - name: Prepare desktop assets (splash + icon)
        run: npm run prepare:assets

      - name: Build desktop bundle (relative paths, no 2D/3D switch)
        run: npm run build:desktop

      - name: Build installer and publish to GitHub Releases (tag builds)
        if: startsWith(github.ref, 'refs/tags/v')
        run: npx electron-builder --win --publish always
        env:
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}

      - name: Build installer only (manual runs)
        if: ${{ !startsWith(github.ref, 'refs/tags/v') }}
        run: npx electron-builder --win --publish never

      - name: Upload installer artifact
        uses: actions/upload-artifact@v4
        with:
          name: Steamivora-Windows-Installer
          path: release/*.exe
          if-no-files-found: error
```

## Trial releases (admin only)

Pre-releases on GitHub are the **trial channel**: they reach only a
machine with trial mode switched on locally (the admin's own PC).
Every other install stays on the stable channel
(`allowPrerelease = false`) and never sees them.

**Turn trial mode on (admin PC only):** create an empty file named
`trial-mode.txt` in the app's data folder —
`%APPDATA%\Steamivora\trial-mode.txt` on Windows — then restart
Steamivora. (Setting the environment variable `STEAMIVORA_TRIAL=1`
works too.) Delete the file to go back to the stable channel. A build
whose own version is a pre-release (e.g. `1.0.5-beta.1`) stays on the
trial channel automatically.

**Publish a trial build:**

1. Set `version` in `package.json` to the pre-release version, e.g.
   `1.0.5-beta.1`, and push to `main`.
2. Create a GitHub release with a matching new tag, e.g.
   `v1.0.5-beta.1`, targeting `main`, and make sure **"Set as a
   pre-release"** is checked. The workflow builds the installer and
   `latest.yml` into that pre-release.
3. On the admin PC (trial mode on), Steamivora offers the trial update
   in the update card. Install and test it like a normal update.

**Approve it for everyone:** if the trial is good, set `version` to
the stable version (`1.0.5`), push, and publish a normal (non
pre-release) release tagged `v1.0.5` targeting `main`. All installs
then get the update card. If the trial has a problem, fix it and ship
another trial (`1.0.5-beta.2`) — users never saw the broken one.

Dev-only card simulation (no release needed):
`STEAMIVORA_SIMULATE_UPDATE=1.0.5 npm run electron` shows the update
card with a fake download so its look and flow can be checked.

**Trial 1.0.5-beta.9** fixes block-based code freezing the app while
editing: memoized block rows/editor, structural-sharing block updates,
debounced compile/persist/push and workspace autosave, and the component
library no longer re-renders on every simulation tick.
