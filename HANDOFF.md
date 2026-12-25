# Remix Soup — Session Handoff

## Goal & Current State

**Remix Soup** (`vdj-video-nle`) is an Electron + React + TypeScript + Vite non-linear desktop video & audio edit studio built specifically for creating and editing **VirtualDJ (`.vdjedit`)** files on Windows.

All core and recently requested features are **complete, tested (`31/31` Vitest unit tests passing, `npm run typecheck` clean, `npm run build` clean)**, and verified in the live desktop app:

- **Multi-layer NLE Timeline & Dual-Waveform Sync**: Unlimited video layers (`V1`, `V2`, …) with embedded clip waveforms, dual-waveform overlay on `A1`, auto-align (`findBestWaveformAlignment`), rate-stretch (`R`) / two-anchor auto-stretch fit, slip sync (`Y` / `Shift+Drag`), razor (`C` / `S`), **Ripple Edit tool (`B` / `Shift+Del`)**, and Track Cleaner audio edits (`<cut>`, `<mutevocal>`, `<reverse>`, `<loop>`).
- **Timeline Right-Click Context Menu & Clipboard Shortcuts**: Full `Ctrl+C` / `Ctrl+X` / `Ctrl+V` / `Ctrl+D` clipboard support and viewport-clamped Dark/Light right-click context menus across Video clips, Video FX, Track Cleaner edits, Song Phases, Automix POIs, Synced Lyrics, and empty lanes (preserving existing ruler Hot Cue right-click delete).
- **VirtualDJ Synced Lyrics Editor (`LY` Lane + Inspector + Safe `extra.db` Sync)**:
  - Drag lyric pills to move (shifting all internal karaoke word timestamps), drag left/right handles to resize proportionally, double-click to edit inline, razor-split, copy/cut/paste/duplicate, word-by-word timing editor + global "Shift All Lyrics" in Inspector, and 1-click vocal muting (`<mutevocal>`).
  - Syncs edited word-by-word lyrics (`#CUSTOM\n[start-end] word`) directly into VirtualDJ's SQLite `extra.db` (`lyrics` table, keyed by 18-byte decoded `AudioSig` BLOB `lid`) with automatic timestamped backups and a VirtualDJ-running/lock guard.
  - Unsynced drafts (when VirtualDJ is open) are stored in Remix Soup's private AppData folder (`%APPDATA%\vdj-video-nle\lyric-drafts\`) rather than dropping a sidecar `.lrc` in the media folder, preventing VirtualDJ from reclassifying `.vdjedit` video files as Karaoke.
- **Dedicated `AM` Automix POIs Lane**: Full visual & interactive lane for all 8 canonical VirtualDJ Automix points (`realStart`, `cutStart`, `fadeStart`, `tempoStart`, `tempoEnd`, `fadeEnd`, `cutEnd`, `realEnd`) with shaded Mix-In / Mix-Out zones, 2-row pill staggering, drag/add/right-click menu, Inspector editor, and `<dbi>` XML round-trip (remapped around Track Cleaner `<cut>`/`<loop>` edits).
- **Full POI Side List in Inspector**: Displays **all** VirtualDJ POIs on load (`cue`, `remix`, `action`, `loop`, `automix`, `beatgrid`, `load`, `skip`, etc.) with color-coded badges, type filter chips (defaulting to `All`), click-to-jump, and `Ctrl+Z`-undoable individual/bulk deletion.
- **Custom VirtualDJ VFX Plugins & Auto-Discovery**:
  - Built-in multi-slider presets + live Program Monitor CSS approximations for all 8 user-authored DirectX 11 plugins (**Boombastic**, **Chromatic**, **ColorPop**, **Frostbite**, **HeatWave**, **Pixelize**, **RetroVision**, **Soup**).
  - Runtime scanner (`electron/vdjVideoFx.ts`) reads `Plugins64\VideoEffect\*.dll` and companion `.ini` `[autoparams]` files (`0..4095` → `0..100%`) on startup and on-demand via the Refresh button, grouping **Custom / Installed VDJ Plugins** above **Built-In VirtualDJ FX**.
- **Video Proxy Cache, VirtualDJ Stems (`.vdjstems` read-only demux), Song Phases (`Type="remix"` POIs), Resizable Splitters, Library Delete/Rename, Dark/Light Mode, Borderless Fullscreen Startup, & Custom Soup Bowl Branding**.

The very last feature completed before handoff was wiring the user's custom VirtualDJ VFX plugins and runtime `Plugins64\VideoEffect` auto-discovery into Remix Soup.

---

## Key Architectural & Technical Decisions

1. **Preserve `package.json` `"name": "vdj-video-nle"`**: Do **not** rename the package name even though the product brand is **Remix Soup** (`"productName": "Remix Soup"`), so existing user disk caches and backups under `%APPDATA%\vdj-video-nle\` stay intact.
2. **VirtualDJ `<dbi Flag="...">` Bitmask Rules**:
   - `0x40` (`64`) = Video flag; `0x20` (`32`) = Karaoke checkbox flag; `0x00` = Audio.
   - `buildDbiXmlForSave` and `injectVideoFxPoisIntoDbi` explicitly enforce `(prevFlag & ~32) | 64` whenever a `.vdjedit` has video clips so video edits never inherit a Karaoke flag from a source track.
3. **Lyrics Storage & Why Auto-Sidecar `.lrc` Was Rejected**:
   - Modern VirtualDJ reads synced lyrics from SQLite `extra.db` (`lyrics (lid BLOB PRIMARY KEY, xml TEXT)`), using `#CUSTOM\n[start-end] word` lines.
   - **Rejected approach**: Automatically saving a same-name `.lrc` file beside `.vdjedit` / `.mp3` files caused VirtualDJ to flag both the edit and base MP3 as **Karaoke (`0x20`)** instead of **Video (`0x40`)**.
   - **Settled approach**: Sync directly to `extra.db` only when VirtualDJ is verified closed (`tasklist` check + `-wal`/`-journal` check + timestamped backup in `%APPDATA%\vdj-video-nle\extra-db-backups\`). When VirtualDJ is open, save drafts privately in `%APPDATA%\vdj-video-nle\lyric-drafts\`. Manual `.lrc` export remains available via an explicit **Export `.lrc`** Save Dialog.
   - On successful `extra.db` sync (with VirtualDJ closed), Remix Soup removes any stale `[by:Remix Soup]` `.lrc` sidecar and runs `clearKaraokeFlagInVdjDatabases` (atomic write with timestamped backup in `%APPDATA%\vdj-video-nle\database-xml-backups\`, writing **only** if a matching track actually has bit `0x20` set).
4. **VirtualDJ `.vdjstems` Read-Only Policy**: Never generate new `.vdjstems`; only discover/demux existing `.vdjstems` files for per-track `Full` / `Acapella` / `Instrumental` playback and waveform rendering.
5. **Electron Runtime & Built-in SQLite**: Uses Node's built-in `node:sqlite` (`DatabaseSync`, available in Electron's bundled Node 22+) — zero native `better-sqlite3` rebuild issues.
6. **Undo/Redo Unified in `VdjEditDocument`**: Video clips, Video FX, Track Cleaner audio edits, Song Phases, Automix POIs, and Lyrics all live in `doc` so `Ctrl+Z` / `Ctrl+Y` undoes every timeline/inspector change uniformly. Drag gestures batch into a single undo snapshot via `dragSnapshotRef`.
7. **Borderless Fullscreen Layout Guard**: `.app-shell` uses `grid-template-columns: minmax(0, 1fr)` and `.header-center` uses `flex: 1 1 0; min-width: 0` with `mainWindow.show()` before `mainWindow.setFullScreen(true)` to prevent right-edge clipping on HiDPI displays.

---

## Modified & Relevant Files

### Electron Main / Preload (`electron/`)
- `electron/main.ts` — Electron window lifecycle (splash + borderless fullscreen), atomic file writes, IPC handlers for `.vdjedit`, library delete/rename (with companion `.lrc` rename), `vdj:saveLrcFile`, `vdj:syncLyricsToExtraDb`, and `vdj:listInstalledVideoFx`.
- `electron/preload.ts` — Context-bridge `window.vdjApi` exposing file, library, lyrics sync, VFX plugin discovery, proxy cache, stems, and window controls.
- `electron/vdjDatabase.ts` — Fast disk-cached VirtualDJ `database.xml` scanner, POI parser (`size` + `bpm` included), library cache updates, and `clearKaraokeFlagInVdjDatabases` (atomic + backup).
- `electron/vdjLyrics.ts` — Read-only `extra.db` lookup, private AppData pending lyric draft store, VirtualDJ process/WAL lock check, automatic `extra.db` backup, and transactional `#CUSTOM` word-by-word sync.
- `electron/vdjVideoFx.ts` *(new)* — Auto-discovers installed VirtualDJ `Plugins64\VideoEffect\*.dll` plugins and parses companion `.ini` `[autoparams]` slider/switch definitions (`0..4095` → `0..100%`).

### Shared Domain Logic & Tests (`src/shared/`)
- `src/shared/types.ts` — Core TypeScript interfaces (`VdjEditDocument`, `VdjCuePoint`, `AutomixPoiMarker`, `SelectionTarget`, `TimelineClipboardItem`, `InstalledVdjVideoFxPlugin`, widened `VideoFxPresetId`).
- `src/shared/vdjedit.ts` — `.vdjedit` XML parser & serializer, `<dbi>` builder (`Flag` Karaoke-clear / Video-set), Track Cleaner `<cut>`/`<loop>` POI remap & unmap, Automix POI round-trip, and single/bulk cue removal.
- `src/shared/lyrics.ts` — VirtualDJ `[start-end] word` & `.lrc` parser, active karaoke finder, move/resize/text/word/split/shift-all editing helpers, `.lrc` serializer, and `#CUSTOM` `serializeLyricsToVdjWords`.
- `src/shared/automix.ts` *(new)* — Canonical definitions for all 8 VirtualDJ Automix POI types, smart next-point suggestion, cue extraction, and upsert helpers.
- `src/shared/videoFx.ts` — Built-in + 8 custom VFX plugin presets (`Boombastic`, `Chromatic`, `ColorPop`, `Frostbite`, `HeatWave`, `Pixelize`, `RetroVision`, `Soup`), runtime `registerInstalledVideoFxPlugins` merger, VDJScript Action POI builder/parser, and live CSS preview approximations.
- `src/shared/songPhases.ts` — Song Phase detection, VirtualDJ ARGB color conversion, and `resolveVdjCueColor` for all POI types.
- `src/shared/vdjedit.test.ts` — 20 Vitest tests covering `.vdjedit` round-trip, Video FX multi-slider & custom plugin registration, Song Phases, Automix POIs, Karaoke flag clearing, cue deletion, and lyrics editing/LRC/VDJ-word round-trips.
- `src/shared/timelineMath.test.ts` — 11 Vitest tests covering ripple edits, time-stretching, snapping, and waveform alignment math.

### Renderer UI (`src/renderer/`)
- `src/renderer/App.tsx` — Root state, undo/redo history, clipboard (`Ctrl+C`/`X`/`V`/`D`), explicit race-safe lyrics loader (`loadLyricsForProject`), `extra.db` sync on save, Automix POI handlers, and installed VFX plugin loading/refresh.
- `src/renderer/components/Timeline.tsx` — Multi-track timeline (`PH`, `AM`, `VFX`, `V1..Vn`, `LY`, `A1`, `FX`), interactive lyric inline editing & handles, staggered Automix pins & zones, viewport-clamped right-click context menus, and grouped VFX dropdown + plugin rescan button.
- `src/renderer/components/InspectorPanel.tsx` — Context-sensitive inspector for Video clips, Track Cleaner edits, Video FX (grouped custom/built-in presets + multi-slider editor), Song Phases, Automix POIs, Lyric line & word-by-word editor (`Sync to VDJ` / `Export .lrc`), and the full **VDJ POIs** side list with type filter chips.
- `src/renderer/styles.css` — Dark & Light theme styles including `.tl-context-menu`, editable `LY` lane & word editor, `AM` Automix lane & pins, and POI type filter chips.
- `src/renderer/vite-env.d.ts` — TypeScript definitions for `window.vdjApi`.

---

## Environment, Commands & Setup

- **OS / Shell**: Windows 11, PowerShell 5.1 (on Linux/cloud remote agents, run standard POSIX `npm` commands; Windows-only Electron runtime checks like `tasklist` are guarded by `process.platform !== 'win32'`).
- **Node.js**: Node v22+ (local machine has Node LTS at `C:\Program Files\nodejs\`; Electron 35 bundles Node 22 with built-in `node:sqlite`).
- **Environment Variables**:
  - None required for build/test.
  - When launching Electron locally from an IDE terminal on Windows, unset `ELECTRON_RUN_AS_NODE` first (`Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue`), otherwise Electron runs as plain Node instead of opening the desktop window.
- **Commands**:
  ```bash
  npm install
  npm run typecheck    # tsc --noEmit && tsc -p tsconfig.electron.json --noEmit
  npm test             # vitest run (31/31 tests currently passing)
  npm run build        # compiles electron (dist-electron/) + renderer (dist/)
  npm start            # builds and launches Electron desktop app
  ```
- **Local Machine Paths Referenced (Read/Sync on User's Windows Machine)**:
  - VirtualDJ databases: `D:\VirtualDJ\database.xml`, `D:\VirtualDJ\extra.db`, `C:\Users\kings\OneDrive\Documents\VirtualDJ\`
  - Custom VFX plugins: `C:\Users\kings\OneDrive\Documents\VirtualDJ\Plugins64\VideoEffect\`
  - Remix Soup AppData backups & drafts: `%APPDATA%\vdj-video-nle\`

---

## Unresolved Issues & Blockers

- **No failing tests or build errors** (`typecheck`: 0 errors, `vitest`: 31/31 passing, `vite build`: clean).
- **Documentation Drift (Low Priority)**: `USER_MANUAL.md` and `src/renderer/components/ManualModal.tsx` have not yet been updated to document the latest 5 features added in this session:
  1. Timeline right-click context menus & `Ctrl+C`/`X`/`V`/`D` clipboard shortcuts
  2. Interactive Timeline Lyrics Editor (`LY` lane inline edit, Inspector word-by-word editor, and safe `extra.db` `#CUSTOM` sync)
  3. Inspector full **VDJ POIs** side list with type filters
  4. Dedicated **`AM` Automix POIs** timeline lane & Inspector editor
  5. Custom VirtualDJ VFX plugin presets & automatic `Plugins64\VideoEffect` discovery + Refresh button
- **Optional Future Enhancement**: Custom plugin **Switch/Button** overrides (`video_fx_button <n> on/off`) are already parsed by `electron/vdjVideoFx.ts` (`buttons` array) and exposed on `InstalledVdjVideoFxPlugin`, but aren't yet rendered as toggle switches in `InspectorPanel.tsx` / `buildVdjFxActionStrings` (sliders `1..N` are fully wired and working).
- **Vite Bundle Size Notice**: Renderer JS chunk is `~540 kB` (minified), triggering Vite's default 500 kB chunk-size warning (harmless for a local Electron app, optional to split later).

---

## Immediate Next Steps

1. **Update User Manual & In-App Help**: Update `USER_MANUAL.md` and `src/renderer/components/ManualModal.tsx` to cover the timeline right-click menu & clipboard shortcuts, interactive `LY` lyrics editing + safe `extra.db` sync, full Inspector POI list, `AM` Automix POIs lane, and custom VirtualDJ VFX auto-discovery.
2. **(Optional) Wire Custom VFX Plugin Switches (`video_fx_button`)**: If the user wants Action POIs to also toggle switches like `Shockwave`, `Auto Beat`, `Oil Slick`, or `CRT Tube` on their custom DX11 plugins, add optional `buttons?: Record<number, boolean>` to `VideoFxActionClip`, render toggle chips in `InspectorPanel.tsx` using `InstalledVdjVideoFxPlugin.buttons`, and emit `& video_fx_button <idx> on|off` in `buildVdjFxActionStrings` + `parseVdjFxActionString` with unit tests.
3. **Verify Any New User Requests**: Run `npm run typecheck && npm test && npm run build` after each change before launching or packaging.
