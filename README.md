<p align="center">
  <img src="docs/images/banner.png" alt="Blood Soup — VirtualDJ Video & Lyrics Studio" width="100%" />
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Version-1.0-C81D25?style=for-the-badge" alt="Version 1.0" />
  <img src="https://img.shields.io/badge/Engine-Blood_v0.0.30-7F1118?style=for-the-badge" alt="Blood v0.0.30" />
  <img src="https://img.shields.io/badge/React_19-TypeScript-D4A373?style=for-the-badge&logo=react&logoColor=0B090A" alt="React 19 TypeScript" />
  <img src="https://img.shields.io/badge/Platform-Windows_x64-C81D25?style=for-the-badge" alt="Windows x64" />
  <img src="https://img.shields.io/badge/Format-.vdjedit-7F1118?style=for-the-badge" alt=".vdjedit Format" />
</p>

<p align="center">
  <a href="https://github.com/djsoup/remix-soup/actions/workflows/release.yml">
    <img src="https://github.com/djsoup/remix-soup/actions/workflows/release.yml/badge.svg" alt="Build & Release" />
  </a>
</p>

<p align="center">
  <b>Bone-Clean Edits. Blood-Fast Engine.</b><br/>
  Non-linear VirtualDJ (<code>.vdjedit</code>) video, audio &amp; lyrics studio • Blood &amp; Bone themes • Dual-waveform sync • VDJ stems &amp; AI lyrics
</p>

<p align="center">
  <a href="#studio-workspace">Workspace</a> •
  <a href="#feature-spotlight">Highlights</a> •
  <a href="#timeline-lanes">Timeline</a> •
  <a href="#automix-pois">Automix</a> •
  <a href="#video-fx-presets">Video FX</a> •
  <a href="#track-cleaner-tags">Track Cleaner</a> •
  <a href="#keyboard--mouse-shortcuts">Shortcuts</a> •
  <a href="#desktop-downloads">Downloads</a> •
  <a href="#signed-auto-updates">Auto-Updates</a> •
  <a href="#local-development--builds">Dev Guide</a> •
  <a href="USER_MANUAL.md">User Manual</a>
</p>

---

## Studio Workspace

<p align="center">
  <a href="USER_MANUAL.md">
    <img src="docs/images/ui-preview.png" alt="Blood Soup Studio Workspace Preview" width="100%" />
  </a>
</p>

> Blood Soup combines a resizable **Media Pool**, **Program Output / Source Trimmer / Lyrics** monitor, collapsible **Inspector &amp; VDJ POIs** cards, and a theme-aware multi-lane **Timeline** powered by **Blood v0.0.30** + **React 19**. Switch between **Obsidian Marrow**, **Velvet Club**, and **Bleached Bone** templates from the header dropdown. See the complete [USER_MANUAL.md](USER_MANUAL.md) (or press **`F1`** inside the app) for step-by-step workflows.

---

## Feature Spotlight

<p align="center">
  <img src="docs/images/showcase.png" alt="Blood Soup 2x2 Feature Showcase — Dual Sync, Automix and Song Maps, Lyrics Sync, and Custom VFX" width="100%" />
</p>

- **Dual-Waveform Sync &amp; `.vdjstems`:** Overlay a video clip's 100 Hz magenta waveform directly over `A1`'s cyan waveform, run 1-click **`Align Start`** or 2-anchor **`Auto-Stretch Fit`**, and switch **`Full | Aca | Inst`** stems independently per track.
- **Song Maps &amp; 8 Automix POIs:** Auto-load and edit VirtualDJ Build 9860+ native **`SM`** Song Maps (`<Scan SongMap>` + `Type="remix"` POIs across all 13 VDJ section types) with safe **Sync to VDJ** backups, offline waveform **Auto-Detect** fallback, and all 8 canonical VirtualDJ **`AM`** mix-in / mix-out points (`Type="automix"`), automatically remapped around Track Cleaner edits.
- **Word-by-Word Lyrics, Song Browser &amp; AI Transcription:** Browse all songs in VirtualDJ's database (filter missing lyrics, step with **Prev / Save Lyrics &amp; Next**), edit phrases on the **`LY`** lane and individual karaoke word timings in the Inspector, fetch online synced lyrics via **LRCLIB**, run **built-in vocal-stem Whisper AI** (local NVIDIA CUDA / CPU or Cloud Whisper) in single-track or **Batch** mode, drop precision `<mutevocal>` censors with **`Shift+Click`**, and sync safely to VirtualDJ's `extra.db` (`#CUSTOM`) with automatic backups and **unsaved-changes protection** on exit, New, Open, and song switching.
- **Custom DX11 Video FX &amp; Auto-Discovery:** Author paired **ON → OFF** Action POIs across 8 built-in custom plugin presets, 12 VirtualDJ built-in FX entries, and any `.dll` + `.ini` plugins discovered in `Plugins64\VideoEffect\`.
- **3 Blood &amp; Bone Studio Themes:** Switch live between **Obsidian Marrow** (dark obsidian, crimson &amp; bone), **Velvet Club** (midnight burgundy &amp; rose), and **Bleached Bone** (warm daylight paper &amp; deep crimson) — including theme-aware timeline canvases and faceted diamond playhead.

---

## Timeline Lanes

Tracks stack from top to bottom and match VirtualDJ's `.vdjedit` XML and POI structure:

| Badge | Lane | VDJ Representation | What It Controls |
| :---: | :--- | :--- | :--- |
| ![SM](https://img.shields.io/badge/SM-Song_Maps-4A86E6?style=flat-square) | **Song Maps** | `<Scan SongMap>` + `Type="remix"` | All 13 VirtualDJ section types (Intro, Verse, Pre/Post-Chorus, Chorus, Buildup, Drop, Groove, Breakdown, Break, Bridge, Instrumental, Outro) with **Reload VDJ**, **Auto-Detect** fallback &amp; safe **Sync to VDJ** |
| ![AM](https://img.shields.io/badge/AM-Automix_POIs-22C55E?style=flat-square) | **Automix POIs** | `Type="automix"` POIs | All 8 Mix-In / Mix-Out points with shaded zones, 2-row pin staggering, smart insert, and Beat/Bar nudging |
| ![VFX](https://img.shields.io/badge/VFX-Action_POIs-C084FC?style=flat-square) | **Video FX POIs** | `Type="action"` POIs | Paired `video_fx_select` / `on` / `video_fx_slider` / `off` blocks with live Program Output previews |
| ![V2](https://img.shields.io/badge/V1..Vn-Video_Layers-EC4899?style=flat-square) | **Video Layers** | `<video>` elements | Unlimited stacked video layers (`V3` > `V2` > `V1`), embedded 100 Hz waves, per-layer Eye/Mute/Solo &amp; `Full \| Aca \| Inst` stems |
| ![LY](https://img.shields.io/badge/LY-Synced_Lyrics-38BDF8?style=flat-square) | **Lyrics** | `extra.db` `#CUSTOM` | Editable phrase pills (`[start-end] word`), inline editing, global remix shift, and 1-click vocal censoring |
| ![A1](https://img.shields.io/badge/A1-Base_Audio-06B6D4?style=flat-square) | **Base Audio** | Source Remix Track | 100 Hz cyan waveform + selected clip's magenta overlay, beatgrid phase, and real Instrumental stem preview on `<mutevocal>` |
| ![FX](https://img.shields.io/badge/FX-Track_Cleaner-F97316?style=flat-square) | **Track Cleaner** | `<cut>` / `<mutevocal>` / `<reverse>` / `<loop>` | Non-destructive audio/video cleanup blocks with automatic POI remapping on export |

---

## Automix POIs

All 8 canonical VirtualDJ `Type="automix"` points defined in [`src/shared/automix.ts`](src/shared/automix.ts):

| Side | Point Key | Short Label | Color | Purpose |
| :--- | :--- | :---: | :---: | :--- |
| **Mix-In** | `realStart` | ![Real In](https://img.shields.io/badge/Real_In-38BDF8?style=flat-square) | `#38bdf8` | First audible beat / true start of the track |
| **Mix-In** | `cutStart` | ![Cut In](https://img.shields.io/badge/Cut_In-F97316?style=flat-square) | `#f97316` | Instant smart-cut mix-in point |
| **Mix-In** | `fadeStart` | ![Fade In](https://img.shields.io/badge/Fade_In-22C55E?style=flat-square) | `#22c55e` | Crossfade / fade-in mix-in point |
| **Mix-In** | `tempoStart` | ![Tempo In](https://img.shields.io/badge/Tempo_In-A855F7?style=flat-square) | `#a855f7` | Beat-matched tempo mix-in point |
| **Mix-Out** | `tempoEnd` | ![Tempo Out](https://img.shields.io/badge/Tempo_Out-C084FC?style=flat-square) | `#c084fc` | Beat-matched tempo mix-out point |
| **Mix-Out** | `fadeEnd` | ![Fade Out](https://img.shields.io/badge/Fade_Out-10B981?style=flat-square) | `#10b981` | Crossfade / fade-out mix-out point |
| **Mix-Out** | `cutEnd` | ![Cut Out](https://img.shields.io/badge/Cut_Out-FB923C?style=flat-square) | `#fb923c` | Instant smart-cut mix-out point |
| **Mix-Out** | `realEnd` | ![Real Out](https://img.shields.io/badge/Real_Out-0EA5E9?style=flat-square) | `#0ea5e9` | True end of the track before silence |

---

## Video FX Presets

Defined in [`src/shared/videoFx.ts`](src/shared/videoFx.ts) and automatically enriched at runtime from VirtualDJ's `Plugins64\VideoEffect\*.dll` and companion `.ini` `[autoparams]` slider definitions (click **`↻`** next to `+ Add Video FX…` to rescan):

### Custom DirectX 11 Plugin Presets

| Preset | Badge | Sliders | Default Primary Slider |
| :--- | :---: | :---: | :--- |
| **Boombastic** | ![Boombastic](https://img.shields.io/badge/Boombastic-FF5722?style=flat-square) | `8` | Wet/Dry (`39%`) |
| **Chromatic** | ![Chromatic](https://img.shields.io/badge/Chromatic-E879F9?style=flat-square) | `8` | Wet/Dry (`100%`) |
| **ColorPop** | ![ColorPop](https://img.shields.io/badge/ColorPop-F43F5E?style=flat-square) | `10` | Wet/Dry (`100%`) |
| **Frostbite** | ![Frostbite](https://img.shields.io/badge/Frostbite-38BDF8?style=flat-square) | `8` | Wet/Dry (`100%`) |
| **HeatWave** | ![HeatWave](https://img.shields.io/badge/HeatWave-F97316?style=flat-square) | `8` | Wet/Dry (`100%`) |
| **Pixelize** | ![Pixelize](https://img.shields.io/badge/Pixelize-22C55E?style=flat-square) | `8` | Wet/Dry (`45%`) |
| **RetroVision** | ![RetroVision](https://img.shields.io/badge/RetroVision-EAB308?style=flat-square) | `8` | Wet/Dry (`100%`) |
| **Soup** | ![Soup](https://img.shields.io/badge/Soup-FB923C?style=flat-square) | `8` | Wet/Dry (`100%`) |

### Built-In VirtualDJ FX

| Effect | Sliders | Effect | Sliders | Effect | Sliders |
| :--- | :---: | :--- | :---: | :--- | :---: |
| **Colorize** | `5` | **Boom Auto** | `2` | **Sepia** | `1` |
| **Negative** | Toggle | **Shake** | `2` | **Solarize** | `1` |
| **Strobe** | `2` | **Blur Black Bars** | `1` | **Mirror** | Toggle |
| **Blur** | `1` | **Video Rotation** | `4` | **Custom FX** | Raw VDJScript |

---

## Track Cleaner Tags

| Button | Tag | Behavior |
| :---: | :--- | :--- |
| ![Cut](https://img.shields.io/badge/Cut-F59E0B?style=flat-square) | `<cut pos length />` | Removes a section, skips over it in Edited preview, and shortens `Out` duration |
| ![Mute Vox](https://img.shields.io/badge/Mute_Vox-EF4444?style=flat-square) | `<mutevocal pos length />` | Mutes vocals in VirtualDJ (plays real `.vdjstems` Instrumental in preview when available) |
| ![Rev](https://img.shields.io/badge/Rev-A855F7?style=flat-square) | `<reverse pos length />` | Reverses short censor regions inside VirtualDJ |
| ![Loop](https://img.shields.io/badge/Loop-10B981?style=flat-square) | `<loop pos length loop="N" />` | Repeats the marked span exactly `N` times before continuing cleanly |

---

## Keyboard & Mouse Shortcuts

| Shortcut | Action |
| :--- | :--- |
| **`Space`** | Play / Pause |
| **`←` / `→`** (`Shift + ← / →`) | Step 1 beat (or 1 bar / 4 beats with `Shift`) |
| **`V`** / **`B`** / **`Y`** / **`R`** / **`C`** | **Select** / **Ripple Edit** / **Slip Sync** / **Rate Stretch** / **Razor Split** |
| **`S`** | Split clip(s) at playhead |
| **`Ctrl + C` / `X` / `V` / `D`** | Copy / Cut (**`Shift + Ctrl + X`** Ripple Cut) / Paste / Duplicate Next |
| **`Delete` / `Backspace`** | Delete selected item (**`Shift + Delete`** Ripple Deletes video clip from any tool) |
| **`Shift + Drag`** / **`Ctrl + Drag`** / **`Alt + Drag`** | Quick Slip Sync / Quick Rate Stretch (edge) / Bypass beat snap |
| **`Ctrl + Wheel`** or **`+` / `-`** | Playhead-anchored Timeline zoom (up to `320 px/sec`) |
| **`Ctrl + Z`** / **`Ctrl + Y`** (`Ctrl + Shift + Z`) | Undo / Redo (up to 80 steps) |
| **`Ctrl + S`** / **`Ctrl + Shift + S`** / **`Ctrl + Alt + S`** | Save / Save As / **`Save v2`** (auto-incremented `.vdjedit`) |
| **`F11`** / **`F1`** / **`Esc`** | Toggle Borderless Fullscreen / Open User Manual / Close active modal |

> [!TIP]
> **Anti-Karaoke & Safe VirtualDJ Editing:** Use **`Save v2`** (`Ctrl+Alt+S`) when updating Song Maps, Automix POIs, or VFX on a track VirtualDJ already scanned—VirtualDJ treats the new filename as a fresh edit and imports updated POIs cleanly. When saving edited lyrics or Song Maps while **VirtualDJ is open**, Blood Soup stores private drafts in AppData instead of colliding with VirtualDJ's live database (and never drops automatic `.lrc` sidecars that would flip Video `0x40` to Karaoke `0x20`). Close VirtualDJ and click **Sync to VDJ** (or **Sync Drafts**) to write atomically with timestamped backups.

---

## Desktop Downloads

Every push to `main` builds and publishes **Blood Soup** for **Windows (x64)** automatically (on the self-hosted Windows runner) to [GitHub Releases](https://github.com/djsoup/remix-soup/releases):

| Platform | Package | Notes |
| :--- | :--- | :--- |
| **Windows Installer (x64)** | `Blood-Soup-Setup-v1.0.<N>.exe` | Per-user NSIS installer (`%LOCALAPPDATA%\Programs\Blood Soup`) with branded Blood Soup wizard art, Start Menu &amp; optional Desktop shortcuts |
| **Windows Portable (x64)** | `Blood-Soup-Portable-v1.0.<N>-win-x64.zip` | Portable archive containing `blood-soup.exe`, built React `dist/`, `icon.ico`, and `README.txt` |
| **Verification** | `SHA256SUMS-v1.0.<N>.txt` | SHA-256 checksums for both Windows release assets |

> [!NOTE]
> **Runtime Requirement:** Blood Soup runs the React 19 studio inside a dedicated **Microsoft Edge** `--app` window backed by the local loopback HTTP/SSE server (`blood-soup.exe`). Legacy Rust/Tauri source remains in `src-tauri/` for reference and local builds (`npm run tauri:build`).

---

## In-App Auto-Updater

Blood Soup includes a built-in auto-updater supporting both **NSIS Installer** and **Portable** installs (auto-detected via `Uninstall.exe`, with self-overwrite blocked inside `.git` source checkouts):

- **Zero-auth public releases** by default, with automatic `gh auth token` fallback and a collapsible **Private Repo Token** field in the **Updates** modal while a repository is private.
- **Startup check & masthead badge:** Checks stable releases quietly ~3 seconds after launch and turns the **Updates** button into a crimson **`Update v1.0.X`** pill when a newer release is available.
- **SHA-256 verification:** Downloads `SHA256SUMS-v1.0.<N>.txt` alongside the update package and verifies the digest before applying.
- **Unsaved-work protection & safe swap:** Prompts to Save/Discard unsaved edits before closing the Edge window, runs silent NSIS `/S /D=<dir>` upgrades or atomic portable swaps with `.bak` rollback, and relaunches `blood-soup.exe` automatically (logs saved to `%LOCALAPPDATA%\Blood Soup\updater.log`).

One minisign keypair continues to sign legacy Tauri updater artifacts (`src-tauri/tauri.conf.json`, `plugins.updater.pubkey`).

- **Rotating or regenerating keys** (`signing/` is gitignored):
  ```bash
  npx @tauri-apps/cli signer generate -w signing/tauri-updater.key
  ```
  *(On **Windows PowerShell 5.1**, if execution policy blocks `npx.ps1`, run `npx.cmd @tauri-apps/cli signer generate -w signing\tauri-updater.key` or `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.)*
  Paste `signing/tauri-updater.key.pub` into `plugins.updater.pubkey` in [`src-tauri/tauri.conf.json`](src-tauri/tauri.conf.json), and set `TAURI_SIGNING_PRIVATE_KEY` (plus `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` if passphrase-protected) in GitHub Actions secrets.

---

## Local Development & Builds

Requirements: **Node.js 22+**, **Rust stable** (`rustc` / `cargo`), and OS WebView prerequisites (WebView2 on Windows, Xcode Command Line Tools on macOS, `libwebkit2gtk-4.1-dev` + `libayatana-appindicator3-dev` on Linux). Optional **FFmpeg / FFprobe** enables fast-seek proxy caching and `.vdjstems` demuxing.

```bash
npm ci                                            # Deterministic install from package-lock.json
npm run typecheck                                 # TypeScript check
npm test                                          # Vitest unit tests
npm run build                                     # Production Vite renderer build
npm run dev                                       # Launch Tauri v2 desktop app in dev mode
npm run tauri:build                               # Build legacy Tauri installer(s) for current OS
cargo test --manifest-path src-tauri/Cargo.toml   # Rust backend unit tests
```

---

## Blood Soup Engine (Default Release Backend)

Blood Soup ships with a full-parity **Blood v0.0.30** backend (`blood/core/` + `blood/server/`) serving the React 19 NLE UI over loopback HTTP + SSE (`src/renderer/bloodBridge.ts`).

Requirements: **Blood v0.0.30** (`%LOCALAPPDATA%\Programs\Blood\bin`), **LLVM/Clang** (`C:\Program Files\LLVM\bin`), **NSIS 3.x** (for installer builds), and **Node.js 22+**.

```powershell
# Build frontend dist/ + compile and launch blood-soup.exe
.\scripts\launch-blood.ps1

# Force full rebuild of dist/ and blood-soup.exe, or run headless
.\scripts\launch-blood.ps1 -Rebuild
.\scripts\launch-blood.ps1 -NoLaunch -Port 0

# Build both the Windows NSIS Installer (.exe) and Portable (.zip) into release-dist\
.\scripts\build-blood-release.ps1 -Version 1.0.15 -SkipStamp

# Direct Blood toolchain checks, lint, tests, and build
blood check --all-errors
blood lint
blood test
blood build remix_server.main -o blood-soup.exe
```

---

## Data Directory Compatibility

Blood Soup preserves the legacy `vdj-video-nle` data directory so existing caches, library indexes, lyric drafts, and safety backups stay intact across upgrades:

- **Windows:** `%APPDATA%\vdj-video-nle\` (Blood Soup runtime &amp; Edge profile in `%LOCALAPPDATA%\Blood Soup\`)
- **macOS:** `~/Library/Application Support/vdj-video-nle/`
- **Linux:** `$XDG_CONFIG_HOME/vdj-video-nle/` (or `~/.config/vdj-video-nle/`)

---

## Repository Structure

| Path | Description |
| :--- | :--- |
| [`src/renderer/`](src/renderer/) | React 19 UI (`App.tsx`, `styles.css`, `bloodBridge.ts`, `tauriBridge.ts`, hooks, and studio components) |
| [`src/renderer/components/`](src/renderer/components/) | `HeaderBar`, `MediaBin`, `ProgramMonitor`, `Timeline`, `InspectorPanel`, `CacheModal`, `ExitConfirmModal`, `LyricsAcquireModal`, `ManualModal`, `UpdatesModal`, `XmlModal`, `ProjectLoadingBar` |
| [`src/shared/`](src/shared/) | Pure TS domain modules &amp; Vitest specs (`vdjedit.ts`, `timelineMath.ts`, `automix.ts`, `songMaps.ts`, `videoFx.ts`, `lyrics.ts`, `history.ts`, `types.ts`) |
| [`src-tauri/src/`](src-tauri/src/) | Legacy Rust Tauri v2 backend (`lib.rs`, `media_server.rs`, `paths.rs`, `ai_lyrics.rs`, `lyrics_online.rs`, `vdj_database.rs`, `vdj_lyrics.rs`, `vdj_stems.rs`, `vdj_video_fx.rs`, `video_cache.rs`) |
| [`blood/`](blood/), [`installer/blood-soup.nsi`](installer/blood-soup.nsi), [`scripts/`](scripts/) | Blood v0.0.30 backend (`blood/core/`, `blood/server/`), NSIS installer script, `launch-blood.ps1`, and `build-blood-release.ps1` |
| [`public/`](public/) | Studio icons, splash screen HTML, and splash background artwork |
| [`.github/workflows/release.yml`](.github/workflows/release.yml) &amp; [`.github/scripts/`](.github/scripts/) | Self-hosted Windows CI and incremental Blood Soup GitHub Releases workflow |
| [`USER_MANUAL.md`](USER_MANUAL.md) | Complete end-to-end user manual (mirrored inside the in-app **Manual** modal) |
