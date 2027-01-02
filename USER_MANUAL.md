# Blood Soup — Complete User Manual

**Blood Soup** is a non-linear desktop video and audio edit studio built specifically for creating and editing **VirtualDJ (`.vdjedit`)** files—combining multi-layer remix video editing, Ripple editing, timeline right-click context menus & clipboard shortcuts, dual-waveform audio alignment, per-track VirtualDJ `.vdjstems` playback, beat-synced timestretching, native VirtualDJ **Song Maps** (`<Scan SongMap>` + `Type="remix"` POIs), **Automix POIs** (`AM` lane), interactive **VirtualDJ Synced Lyrics** editing with safe `extra.db` sync & 1-click vocal censoring, multi-slider **Video FX Action POIs** with automatic custom plugin discovery, full **VDJ POI** inspection & type filtering, fast-seek proxy caching, and **Track Cleaner** edits in one studio interface.

---

## 1. Quick Start, Theme & Resizable Workspace

- **Launch (Blood Soup Desktop App):** Launch **Blood Soup** from your installed application (Windows NSIS installer `Blood-Soup-Setup-v1.0.<N>.exe` or portable `blood-soup.exe`).
- **Color Templates:** Switch between **Obsidian Marrow**, **Velvet Club**, and **Bleached Bone** from the palette dropdown in the studio masthead.
- **Desktop Updates:** Click **Updates** in the top-right header bar (or **Check for Updates…** in the system tray menu) to check and install signed releases from GitHub Releases (private repos use a read-only GitHub PAT stored locally).
- **Startup Splash Screen & Borderless Fullscreen:** A pinned studio splash screen displays live startup progress while the local media streaming server, FFmpeg proxy & stems engines, and VirtualDJ library cache warm up in the background, then launches into borderless fullscreen. Press **`F11`** (or click the fullscreen button in the top-right header bar) anytime to toggle Borderless Fullscreen.
- **Light & Dark Mode:** Click the **Sun / Moon** icon in the top-right header bar to switch between Dark and Light studio themes (saved automatically).
- **Resizable Panels:** Drag the vertical grip handles between **Media Pool ↔ Program Monitor** and **Program Monitor ↔ Inspector**, or drag the horizontal grip handle above the **Timeline** to expand vertical track height. **Double-click** any grip handle to reset that panel to its default size; your layout is saved automatically across restarts.
- **VDJ Library Browser (Open, Rename & Delete):** Click **VDJ Library** in the top bar to open any previously indexed `.vdjedit` file in milliseconds from the persistent disk cache (`%APPDATA%\vdj-video-nle\vdj-library-cache.json`).
  - Click **Rescan VDJ DB** anytime to discover newly created edits from VirtualDJ.
  - Click the **Pencil icon** on any row to rename a `.vdjedit` file inline (`Enter` to save, `Esc` to cancel)—automatically syncing its embedded `<dbi FilePath>` and `FileSize`.
  - Click the **Trash icon** on any row for a 2-step inline confirmation to move the `.vdjedit` safely to the **Windows Recycle Bin** (never touches `.mp3`/`.mp4` source files or VirtualDJ's `database.xml`).
  - Switch to the **Songs** tab inside **VDJ Library** to browse **all songs** indexed in VirtualDJ's database, filter for songs missing lyrics, and step straight through your queue with **Prev** and **Save Lyrics & Next**.
- **Unsaved-Changes Protection:** Blood Soup prompts to **Save**, **Discard**, or **Cancel** whenever you exit, create a **New** project, **Open** another `.vdjedit`, or switch songs with unsaved edits or lyric changes.
- **Built-in Help:** Press **`F1`** or click **Manual** in the top-right bar anytime to view this guide inside the app.

---

## 2. Workspace Layout

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ Header: File • VDJ Library • Save v2 • Undo/Redo • BPM • Snap • Cache • ☀/☾ │
├──────────────────────────────────────────────────────────────────────────────┤
│ Project Loading Bar (active while opening, decoding waveforms, or caching)   │
├─────────────────┬────────────────────────────────────────┬───────────────────┤
│                 │ Program Output | Source Trimmer | Lyrics│                  │
│   Media Pool    │ (Multi-Layer Video + Live VFX & Lyrics) │    Inspector     │
│  (Base Track &  ├────────────────────────────────────────┤ Sync / Stems / FX │
│   Video Clips)  │ Transport • Bar.Beat • A1 ↔ VID Mix    │ Automix / Lyrics /│
│                 │                                        │ POIs              │
├─────────────────┴───────────═[ Drag to Resize ]═─────────┴───────────────────┤
│ Tools: Select (V) • Ripple (B) • Slip (Y) • Stretch (R) • Razor (C) • Split  │
│        Reload VDJ • Auto-Detect • + Section • Sync to VDJ • VFX + ↻ • FX     │
│ ┌─────────────┬────────────────────────────────────────────────────────────┐ │
│ │ SM Maps     │ Color-Coded VirtualDJ Song Maps (all 13 section types)     │ │
│ │ AM Automix  │ Mix-In / Mix-Out Zones & 8 VirtualDJ Automix POI Pins      │ │
│ │ VFX POIs    │ Paired Video FX ON→OFF Blocks (Custom Plugins + Built-Ins) │ │
│ │ V2 / V1     │ Stacked Video Layers (embedded waves + F/A/I VDJ stems)    │ │
│ │ LY Lyrics   │ Editable VirtualDJ Synced Lyric Phrases (above A1 wave)    │ │
│ │ A1 Audio    │ Base Remix Waveform (Cyan) + Overlay Clip Wave (Magenta)   │ │
│ │ FX Cleaner  │ Cut • Mute Vocal • Reverse • Loop Track Cleaner Blocks     │ │
│ └─────────────┴────────────────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Core Workflow: Creating a Remix Video & Lining Up Waveforms

### Step 1 — Load Your Base Remix Track (`A1`)
1. Under **BASE TRACK** in the Media Pool, click **Browse** (or **Relink**) and select your remix `.mp3`, `.wav`, `.flac`, or `.mp4`.
2. Blood Soup automatically pulls your track's **BPM**, **beatgrid phase**, **tags**, **all VirtualDJ POIs** (Hot Cues, Remix Points, Automix, Loops, Action POIs, etc.), **VirtualDJ `extra.db` lyrics**, and any companion **`.vdjstems`** file, and decodes a 100 Hz (10 ms) cyan waveform onto **A1**.

### Step 2 — Import the Original Music Video
1. Click **Add Video** in the Media Pool to import `.mp4`, `.mov`, `.webm`, or `.mkv` clips.
2. Clicking a clip opens the **Source Trimmer**:
   - Click **Full Video** to drop the entire video onto the timeline, or scrub and click **Mark In** / **Mark Out**.
   - Choose the target layer (**V1**, **V2**, etc.), optionally check **Stretch** + beat count (`2`–`32` beats), and click **Insert at Playhead** (or drag the clip straight from the Media Pool onto any video layer).

### Step 3 — Line Up Both Audio Waveforms
Every video clip decodes its own 100 Hz audio waveform directly inside its block. Selecting a clip also overlays its waveform in **magenta** directly on top of **A1's cyan waveform** (toggleable via **Overlay Wave Sync**).

- **Playhead-Anchored Zoom:** Zoom deep into transients with **`Ctrl + Mouse Wheel`**, **`+`/`=`** and **`-`**, or the zoom controls (up to 320 px/sec). All zooming anchors cleanly on the playhead using viewport-windowed canvases so waveforms stay razor-sharp at maximum zoom.
- **Visual Slip Sync (`Y`):** Hold **`Shift + Drag`** on any video clip—or press **`Y`** (**Slip** tool)—to slide its magenta waveform directly over `A1` without shifting the clip's timeline bounds.
- **Audition Both Audio Tracks Together:** Keep **V1's speaker icon** unmuted (pink) and drag the **`A1 ↔ VID`** mix slider in the transport bar toward `50/50`, then press **`Space`**. Use **`S` (Solo)** on any layer or `A1` to isolate one track.
- **1-Click `Align Start`:** Click **Align Start** in the Inspector to snap `sourcepos` via 10 ms onset cross-correlation (within ±5 s), and fine-tune lip-sync with **`-100ms`**, **`-10ms`**, **`+10ms`**, or **`+100ms`**.

---

## 4. Ripple Video Editing (`B`)

Switch to the **Ripple Edit Tool (`B`)** in the timeline toolbar (orange-highlighted edges) to trim, move, duplicate, or delete video clips while keeping everything downstream on that layer locked together:

- **Ripple Trim Right:** Drag a clip's right edge to lengthen or shorten it (preserving its playback speed)—every downstream clip on the same layer shifts automatically by the exact delta.
- **Ripple Trim Left:** Drag a clip's left edge to trim its in-point while keeping its timeline start position anchored—all downstream clips on that layer slide in/out to stay seamless.
- **Ripple Move:** Drag a clip's body to slide that clip and every downstream clip on the same layer together as a locked block.
- **Ripple Delete:** Press **`Delete` / `Backspace`** while Ripple is active—or **`Shift + Delete` / `Shift + Backspace`** from *any* tool—to delete the selected video clip and close the gap automatically.
- **Ripple Duplicate:** Click **Duplicate Next** while in Ripple mode to insert the duplicate cleanly and push downstream clips right without overlapping.
- **Single-Step Undo:** Every ripple drag or delete commits as one clean **`Ctrl + Z`** undo step and only affects the active video layer (leaving other video layers untouched).

---

## 5. Song Maps (`SM` Lane — VirtualDJ `<Scan SongMap>` & `Type="remix"` POIs)

View, edit, and sync VirtualDJ Build 9860+ native **Song Maps** on the **`SM` Song Maps** lane:

- **Auto-Load from VirtualDJ:** Opening any track or `.vdjedit` automatically loads VirtualDJ's native `<Scan SongMap="pos:code,..." />` from `database.xml` (falling back to legacy `extra.db` `songmaps` JSON) covering all 13 VirtualDJ section types: **Intro**, **Verse**, **Pre-Chorus**, **Chorus**, **Post-Chorus**, **Buildup**, **Drop**, **Groove**, **Breakdown**, **Break**, **Bridge**, **Instrumental**, and **Outro**.
- **Reload VDJ & `Auto-Detect` Fallback:** Click **`Reload VDJ`** anytime to re-pull VirtualDJ's map, or click **`Auto-Detect`** to run Blood Soup's offline beatgrid waveform analyzer (plus vocal stem energy when loaded) for tracks VirtualDJ hasn't analyzed yet.
- **Track Cleaner `<cut>`-Aware:** Saving a `.vdjedit` writes **both** cut-remapped `<Scan SongMap="..." />` and backward-compatible `Type="remix"` POIs while **always** keeping existing Hot Cues (`Type="cue"`) intact.
- **Manual Editing:** Pick a section from **`+ Section…`** to drop a marker at the playhead, right-click the `SM` lane to add **Verse**, **Chorus**, or **Drop**, drag section dividers along the beatgrid, split with **Razor (`C`)**, or rename/retype/recolor any section in the Inspector.
- **Safe `Sync to VDJ`:** Click **`Sync to VDJ`** (in the timeline toolbar or Inspector) to write original source-audio timestamps back to VirtualDJ's `database.xml` with automatic timestamped backups. If VirtualDJ is open, Blood Soup saves a draft automatically and offers 1-click **Force Sync** or batch **Sync Drafts** from the header bar.

---

## 6. Automix POIs (`AM` Lane & Inspector)

Edit all 8 canonical VirtualDJ **`Type="automix"`** mix-in and mix-out points visually on the dedicated **`AM` Automix POIs** lane and in the Inspector:

- **Mix-In Points:** **Real Start** (`realStart`), **Cut Start** (`cutStart`), **Fade Start** (`fadeStart`), and **Tempo Start** (`tempoStart`).
- **Mix-Out Points:** **Tempo End** (`tempoEnd`), **Fade End** (`fadeEnd`), **Cut End** (`cutEnd`), and **Real End** (`realEnd`).
- **Shaded Zones & 2-Row Staggering:** Mix-In and Mix-Out spans are shaded automatically between your earliest and latest points on each side, and nearby pins stagger vertically across 2 rows so close markers stay easy to click.
- **Lane Interactions:**
  - Click **`+`** in the **`AM`** track header or **double-click** empty space in the lane to smart-insert the next unused point (favors In points in the first half of the track and Out points in the second half).
  - **Right-click** the empty **`AM`** lane to set or move any of the 8 exact point types at the clicked time (setting an already-placed point kind cleanly moves it rather than creating duplicates).
  - **Drag** any pin horizontally to reposition it (hold **`Alt`** to bypass snap), **double-click** a pin to seek straight to it, press **`Delete` / `Backspace`** to remove it, or **right-click** a pin for Cut, Copy, Paste, Jump Playhead to Point, Move to Playhead, and Delete (all **`Ctrl + Z`** undoable).
- **Inspector Controls:** Select any Automix pin to change its **Automix Point Type**, edit exact **Position (s)**, click **Move to Playhead**, nudge by **`-1 Bar` / `-1 Beat` / `+1 Beat` / `+1 Bar`**, preview its exact `<Poi Pos="..." Type="automix" Point="..." />` XML tag, **Jump to Point**, or **Delete POI**.
- **XML Round-Trip:** Automix POIs export cleanly into `<dbi>` and automatically remap around Track Cleaner `<cut>` / `<loop>` edits.

---

## 7. VirtualDJ Synced Lyrics (`LY` Lane, Inspector & Safe `extra.db` Sync)

Blood Soup loads your **existing VirtualDJ word-by-word synced lyrics** from VirtualDJ's local `extra.db` databases (matched via `<Scan AudioSig="..." />`, with `.lrc` sidecar fallback), lets you edit both lines and individual karaoke words interactively, and safely syncs edits back to VirtualDJ:

- **Live Karaoke Overlay:** On **Program Output**, toggle **`Lyrics ON`** in the monitor header to see live word-by-word karaoke highlighting over your video preview (words covered by `<mutevocal>` edits automatically appear struck through in Edited preview).
- **Searchable `Lyrics` Tab:** Open the **Lyrics** tab next to Program Output & Source Trimmer to search lyrics, follow playback with smooth auto-scroll, and **click any word** to jump the playhead straight to that millisecond.
- **1-Click Precision Vocal Censoring:** **Shift + Click** or **Right-Click** any word (or click the mute icon on any line, or click **`Mute Explicit`** in the Lyrics toolbar) to drop exact millisecond `<mutevocal>` Track Cleaner edits right over flagged explicit words.
- **Interactive Timeline `LY` Lane (Sentences + Expandable `Words` Sub-Lane):**
  - **Add Lines:** Double-click empty space in the **`LY`** lane, click **`+`** in the `LY` header, or right-click the lane → **Add Lyric Line Here**.
  - **Toggle `W` (Words Sub-Lane):** Click **`W`** in the `LY` header (ON by default when lyrics are loaded) to expand individual word pills directly above the `A1` / **Aca** vocal waveform.
  - **Slide & Resize Words Directly:** Drag any word chip left/right with free micro-timing to align it to vocal peaks (neighbor clamped). Hold **`Shift + Drag`** on a word to **ripple-slide that word and the rest of the sentence**. Drag a word's left/right edge handles to stretch or tighten held notes; double-click a word to edit its text inline.
  - **Move, Resize & Edit Sentences:** Drag any sentence pill to move all its words together, drag edges to scale proportionally (`Alt` for free timing), and **double-click** to edit text inline (`Enter` to save, `Esc` to cancel).
  - **Split, Explode, Merge & Clipboard:** Slice at exact word boundaries with **Razor (`C`)**, the hover **scissors (`✂`)** between words on the selected sentence, right-click word → **Split Sentence Before Word**, or **`S`**; **Merge with Next Line** (or merge multiple selected sentences), **Explode into Individual Words**, or **Reset Even Word Timing** from the right-click menu or Inspector. Copy, cut, paste, duplicate (`Ctrl+C`/`X`/`V`/`D`), delete (`Delete`/`Backspace`), and undo/redo (`Ctrl+Z`/`Ctrl+Y`).
  - **Live Tap-to-Sync (`T`):** Select a sentence and click **Tap Sync** (Inspector or right-click → **Tap-Sync Words (Live)**). Playback starts with a 0.5s pre-roll (works great with `A1` set to **Aca**); press **`T`** (or click **Tap**) on each spoken word to stamp exact timings live (`Esc` cancels and restores, finishing commits one Undo step).
  - **Marquee Multi-Selection:** Left-click and drag across empty timeline space to draw a selection box over any mix of video clips, FX, Track Cleaner edits, phases, Automix POIs, lyric sentences, or individual lyric words (**`Shift + Drag`** adds to the current selection; **`Ctrl + Click`** toggles individual items). Drag any selected item to move the group together, use the Inspector's **Multi-Selection** nudge controls, or press **`Delete`** to remove all selected items at once.
  - **`LY` Header Buttons:** **`W`** (Words sub-lane toggle), **`+`** (add line at playhead), **Sparkles** (Fetch / AI), **Database icon** (Sync to VirtualDJ `extra.db`; `Lyrics *` marks unsynced edits), and **Save icon** (explicit **Export `.lrc`**).
- **Inspector Lyric & Word-by-Word Editor:** Edit **Lyric Text** (`Enter` or blur), exact **Start (s)** / **End (s)**, **Move to Playhead**, **End at Playhead**, **Nudge This Line** (`-0.5s`, `-0.1s`, `+0.1s`, `+0.5s`), **Sentence Timing Tools** (**Tap Sync**, **Split at Playhead**, **Merge Next**, **Explode Words**, **Even Timing**), **Word-by-Word Karaoke Timing** (per-word text, start/end, seek, snap start to playhead, and split before word), **Shift ALL Lyrics (Global Remix Sync)** (`-0.5s`, `-0.1s`, `+0.1s`, `+0.5s`, plus `-0.25s`/`+0.25s` in the `LY` lane context menu), **Jump to Line**, **Duplicate**, **Mute Vocal**, **Sync to VDJ**, **Export `.lrc`**, and **Delete**.
- **Safe `extra.db` Sync & Anti-Karaoke Protection:**
  - Clicking **Sync to VDJ** (or saving a `.vdjedit` after editing lyrics) writes `#CUSTOM` word-by-word lyrics (`[start-end] word`) directly into VirtualDJ's SQLite `extra.db` (`lyrics` table, keyed by the track's 18-byte decoded `AudioSig`).
  - Before writing, Blood Soup verifies VirtualDJ is **not running** (`tasklist` check + no active `-wal`/`-journal` file), creates a timestamped safety backup in `%APPDATA%\vdj-video-nle\extra-db-backups\` (keeping the 10 most recent per drive), and commits inside a single atomic transaction.
  - **If VirtualDJ is open:** Blood Soup saves your unsynced edits privately in `%APPDATA%\vdj-video-nle\lyric-drafts\`—it **never** drops an automatic sidecar `.lrc` file in your media folder, preventing VirtualDJ from reclassifying `.vdjedit` video files as Karaoke (`0x20`) instead of Video (`0x40`).
  - **Automatic Cleanup on Sync:** When `extra.db` sync succeeds with VirtualDJ closed, Blood Soup removes any stale `[by:Blood Soup]` (and legacy `[by:Remix Soup]`) sidecar `.lrc` files and clears any stale Karaoke flag (`0x20`) in VirtualDJ's `database.xml` (atomic write with backup in `%APPDATA%\vdj-video-nle\database-xml-backups\`). Manual `.lrc` export remains available anytime via **Export `.lrc`**.
- **Online Fetch, Vocal-Stem AI & Batch Mode:**
  - **Fetch Online (LRCLIB):** Pull synced or plain lyrics matching the track's artist, title, and duration directly from LRCLIB.
  - **Vocal-Stem AI Transcription (Whisper):** Run local **Whisper** (with **NVIDIA CUDA** GPU or CPU engine downloads) or an OpenAI-compatible **Cloud Whisper** endpoint against the track's separated `.vdjstems` vocal stem (falling back to full audio) to generate word-timed lyrics.
  - **Batch Acquire:** From the **Songs** tab in **VDJ Library**, populate missing lyrics across multiple database tracks automatically using LRCLIB first and optional AI transcription fallback, saving drafts safely when VirtualDJ is open.

---

## 8. Per-Track VirtualDJ Stems (`.vdjstems` — Full / Acapella / Instrumental)

Blood Soup integrates read-only with your **existing VirtualDJ `.vdjstems` files** (never generates new stems or alters originals):

- **Auto-Detection:** Automatically locates `<filename>.mp3.vdjstems` / `<filename>.mp4.vdjstems` next to both your Base Track and every video clip, demuxing VirtualDJ's 5-track layout (`vocal`, `hihat`, `bass`, `instruments`, `kick`) into fast local **Acapella** + **Instrumental** playback tracks.
- **Manual Link:** Click **Link Stems** (Monitor header for `A1`) or **Link `.vdjstems`** (Inspector for a video clip) if a `.vdjstems` file lives in another folder.
- **Independent Per-Track Switching:** Every track header (`A1`, `V1`, `V2`, `V3`…) has its own **`Full` | `Aca` | `Inst`** selector—updates playback, timeline waveforms, the magenta overlay, and **Align Start** / **Auto-Stretch Fit** (for Acapella-to-Acapella vocal alignment!).
- **Real `<mutevocal>` Preview:** When `A1` has `.vdjstems` ready, crossing a `<mutevocal>` block in **Edited** preview plays your real VirtualDJ Instrumental stem seamlessly.

---

## 9. Timestretching & Tempo Matching

All stretched clips export using VirtualDJ's native `sourcelen="..." mode="stretch"` format while preserving natural vocal pitch during auditioning:

- **1-Click BPM Match:** Verify **Clip BPM** in the Inspector (auto-filled from VirtualDJ's database; use **`½×`** or **`2×`** for half/double-time fixes) and click **Match** (`rate = Track BPM / Clip BPM`).
- **2-Anchor `Auto-Stretch Fit`:** Click **Auto-Stretch Fit** in the Inspector to run a 2-pass multi-rate cross-correlation solver (±16% BPM tolerance) that locks both start and end waveforms against `A1`.
- **Visual Rate Stretch Tool (`R`):** Press **`R`** (or hold **`Ctrl + Drag`** either clip edge in Select mode) to drag an edge and stretch/compress footage and waveforms live. Hold **`Alt`** for unsnapped precision. *(Dragging edges in Select `V` mode trims while preserving the clip's stretch rate.)*
- **Speed Slider, Presets & Anchor Lock:** Use the speed slider (`0.25×`–`2.50×`), numeric input (`0.10×`–`8.00×`), quick pills, beat presets (`2b`–`32b`), and **Lock Timeline Len** vs. **Lock Source Len**.

---

## 10. Video FX Action POIs (`VFX` Lane)

Automate VirtualDJ Video Effects directly on the timeline as paired **ON → OFF Action POIs**:

- **Custom DirectX 11 Plugin Presets:** Includes built-in multi-slider presets and live Program Output preview approximations for **Boombastic**, **Chromatic**, **ColorPop**, **Frostbite**, **HeatWave**, **Pixelize**, **RetroVision**, and **Soup**.
- **Automatic `Plugins64\VideoEffect` Discovery:** On startup, Blood Soup scans VirtualDJ's `Plugins64\VideoEffect` (and `Plugins\VideoEffect`) folders read-only to discover installed `.dll` Video FX plugins and parse companion `.ini` `[autoparams]` slider definitions (`0..4095` → `0..100%`). Click the **`↻` Refresh** button next to `+ Add Video FX…` (or right-click the `VFX` lane → **Rescan VirtualDJ VFX Plugins**) anytime to reload newly installed plugins.
- **Grouped VFX Dropdowns:** Both the timeline **`+ Add Video FX…`** dropdown and the Inspector **Effect Preset** selector list **`Custom / Installed VDJ Plugins`** above **`Built-In VirtualDJ FX`** (**Colorize**, **Negative**, **Strobe**, **Blur**, **Boom Auto**, **Shake**, **Blur Black Bars**, **Video Rotation**, **Sepia**, **Solarize**, **Mirror**, or **Custom FX**). The toolbar dropdown resets after each pick so you can add the same effect back-to-back.
- **Full Multi-Slider Support:** Adjust VirtualDJ's exact per-effect sliders in the Inspector—including all discovered custom plugin sliders, **Colorize** (`Color 0°–360°`, `Strength`, `Saturation`, `Speed OFF–100%`, `Brightness -100%..+100%`), **Strobe** (`Length`, `Blackout`), **Boom Auto**, **Shake**, **Video Rotation**, and **`+ Slider`** for additional parameters.
- **Live Program Preview:** Active FX blocks render real-time visual previews on Program Output when **Edited** preview is enabled.
- **Native VDJScript Export & Back-to-Back Transitions:** Exports clean VirtualDJ `video_fx_select '<fx>' & video_fx on & video_fx_slider <N> XX%` / `off` Action POIs (or `effect_active` / Custom VDJScript), automatically omitting colliding `Off` POIs when consecutive clips of the same effect touch back-to-back, and round-tripping cleanly with zero duplicates.

---

## 11. Multi-Layer Video, Track Cleaner (`FX`) & Full VDJ POIs Inspector

### Multi-Layer Video Tracks (`V1`, `V2`, `V3`…)
- Higher layers override lower layers (`V3` > `V2` > `V1`). Click **`+ Layer`** to add tracks and drag clips vertically between lanes.
- Per-layer controls: **Eye** (show/hide; hidden layers are skipped on export), **Speaker** (monitor/mute audio), **`S`** (solo audio), and **`Full | Aca | Inst`** stems.
- Slice clips with **Razor (`C`)** or **Split (`S`)**, or click **Duplicate Next** in the Inspector.

### Track Cleaner Edits (`FX` Lane)
| Button | Color | `.vdjedit` Tag | Behavior |
| :--- | :--- | :--- | :--- |
| **Cut** | Amber | `<cut pos length />` | Removes section; skips over it in Edited preview & shortens `Out` duration. |
| **Mute Vox** | Red | `<mutevocal pos length />` | Mutes vocal stem in VirtualDJ (plays real VDJ Instrumental stem in preview when `.vdjstems` is present). |
| **Rev** | Purple | `<reverse pos length />` | Reverses short censor section in VirtualDJ. |
| **Loop** | Green | `<loop pos length loop="N" />` | Plays section exactly `N` times (`LOOP 1/N` → `N/N`) then exits cleanly. |

### Full VDJ POIs Inspector (`VDJ POIs (N)`) & Hot Cues
- **All POI Types on Load:** The **Inspector → VDJ POIs** list displays **every** VirtualDJ POI on the track—`Cue`, `Remix`, `Action`, `Loop`, `Automix`, `Grid`, `Load`, `Skip`, and any custom types—with VirtualDJ's assigned color badges (and high-contrast text in Dark/Light modes), beat sizes on loops, and detailed hover tooltips.
- **Type Filter Chips:** Filter chips above the list default to **`All`** and dynamically appear for each POI type present in the track (click any chip to isolate that type).
- **Click-to-Jump & Delete:** Click any row to jump the playhead straight to it, click its **Trash icon** to delete that individual POI (deleting an Automix POI also removes its pin from the **`AM`** lane), or **Right-Click** a Hot Cue flag directly on the Timeline ruler to delete it. Click **`Clear Cues (N)`** in the header to remove all `Type="cue"` Hot Cues while keeping Remix Points, Beatgrid, Automix, Loops & Action POIs. Every deletion is undoable with **`Ctrl + Z`**.

---

## 12. Timeline Right-Click Context Menus & Clipboard (`Ctrl+C`/`X`/`V`/`D`)

- **Standard Clipboard Shortcuts:** Press **`Ctrl + C`** (Copy), **`Ctrl + X`** (Cut; **`Shift + Ctrl + X`** Ripple Cuts a video clip), **`Ctrl + V`** (Paste at playhead), or **`Ctrl + D`** (Duplicate Next, Ripple-aware on video clips) across **Video clips**, **Video FX**, **Track Cleaner edits**, **Song Maps**, **Automix POIs**, and **Synced Lyrics**.
- **Viewport-Clamped Dark/Light Context Menus:** Right-click any item or empty timeline lane for tailored actions (menus automatically stay inside the window in both Dark and Light themes):
  - **Video Clips:** Cut, Copy, Paste at Playhead, Duplicate Next, Split Here, Auto-Align Start to Audio, Reset Speed to `1.00×` (when stretched), Ripple Delete, and Delete Clip.
  - **Video FX / Track Cleaner / Song Maps:** Cut, Copy, Paste at Playhead, Duplicate Next, Split Here (Track Cleaner), Jump Playhead to Start (Song Maps), and Delete.
  - **Synced Lyric Pills:** Edit Text Inline, Cut, Copy, Paste at Playhead, Duplicate Next, Split Line Here, Jump Playhead to Start, Mute Vocals on Line (`<mutevocal>`), and Delete Lyric Line.
  - **Automix Pins:** Cut, Copy, Paste at Playhead, Jump Playhead to Point, Move to Playhead, and Delete Automix POI.
  - **Empty Lanes:** Paste Here (onto the clicked time & video layer), Move Playhead Here, plus lane-specific quick inserts—`VFX` (Soup, Boombastic, Chromatic, Colorize + **Rescan VirtualDJ VFX Plugins**), `FX` (Cut, Mute Vocal, Loop), `LY` (Add Lyric Line, Shift All Lyrics `±0.25s`, Sync Lyrics to VirtualDJ, Save `.lrc`), `AM` (set/move any of the 8 Automix points), and `SM` (Add Verse, Chorus, or Drop, Reload VirtualDJ Song Map, or Sync Song Map to VirtualDJ).
- **Ruler Hot Cue Flags:** Right-clicking a Hot Cue flag directly on the Timeline ruler continues to delete that cue immediately (`Ctrl + Z` to undo).

---

## 13. Saving, `Save v2` & `.vdjedit` Compatibility

- **Save (`Ctrl+S`) / Save As (`Ctrl+Shift+S`) / Save v2 (`Ctrl+Alt+S`):** Writes atomic UTF-8 `.vdjedit` XML (temp-file + `fsync` + rename) with exact disk `sourcesize`, `FileSize`, and fresh `LastModified` timestamps. When lyrics have been edited, saving also syncs them safely to VirtualDJ `extra.db` (or saves a private AppData draft if VirtualDJ is currently open).
- **Why `Save v2` (`Ctrl+Alt+S`):** Auto-increments a fresh filename (`... v2.vdjedit`, `v3.vdjedit`, …) so VirtualDJ treats it as a new edit and imports your updated Song Maps, Automix POIs, and Video FX Action POIs cleanly.
- **Metadata, Video Flag & POI Remapping:** Copies the original song's `<Tags>`, `<Infos>`, `<Comment>`, `<Scan>` (BPM/Key/Phase/AudioSig/SongMap), and POIs into `<dbi>`, automatically clearing the Karaoke flag (`0x20` / 32) and enforcing the Video flag (`0x40` / 64) whenever video clips are present, and remapping POI timestamps (including Automix POIs and Song Maps) around `<cut>` / `<loop>` edits.
- **Multi-Layer Flattening & XML Preview:** Stacked visible video layers flatten cleanly into VirtualDJ's non-overlapping `<video>` timeline while preserving un-flattened layers in an XML comment (`<!-- vdj-nle-layers:... -->`). Click **XML** in the top bar anytime to inspect or copy the generated XML.

---

## 14. Video Playback Cache & Project Loading Bar

- **Two-Tier Smooth Playback:**
  1. **Background Fast-Seek Proxy Cache:** Uses FFmpeg to transcode project videos into short-GOP (`-g 10`, zero B-frame, `fastdecode`) edit proxies in `%APPDATA%\vdj-video-nle\video-cache\`. Saved `.vdjedit` files always keep original full-resolution paths.
  2. **Lookahead A/B Double-Buffered Decks + Micro-Drift Sync:** Every layer pre-cues the next clip's first frame on a standby deck for zero-seek cuts with smooth ±5% playback-rate sync.
- **Cache Manager & Ruler Cache Bar:** Click the **Cache** pill in the header to toggle **Auto-Cache** / **Use Cached Proxies**, choose quality (`540p`, `720p`, `1080p`), or **Clear Disk Cache**. The 3 px strip along the bottom edge of the ruler shows **Green** (ready), **Cyan** (caching), or **Amber** (raw source).
- **Project Loading Bar:** Tracks project opening, waveform decoding, and proxy caching right beneath the header and auto-hides once ready.

---

## 15. Keyboard & Mouse Shortcuts Reference

| Shortcut | Action |
| :--- | :--- |
| **`Space`** | Play / Pause |
| **`←` / `→`** | Step backward / forward 1 beat |
| **`Shift + ←` / `→`** | Step backward / forward 4 beats (1 bar) |
| **`Home`** | Jump playhead to `00:00.000` |
| **`V`** | Select / Move / Speed-Preserving Trim tool |
| **`B`** | **Ripple Edit** tool (trim, move, duplicate, or delete while shifting downstream clips) |
| **`Y`** | Slip Sync tool (slide `sourcepos` & waveform in place) |
| **`R`** | Rate Stretch tool (stretch clip edge & waveform live) |
| **`C`** | Razor Split tool (click clip, lyric line, or Song Map section to slice) |
| **`S`** | Split clip(s) at playhead |
| **`Ctrl + C`** | Copy selected timeline item |
| **`Ctrl + X`** | Cut selected item (**`Shift + Ctrl + X`** Ripple Cuts selected video clip) |
| **`Ctrl + V`** | Paste copied/cut item at playhead |
| **`Ctrl + D`** | Duplicate selected item next (Ripple-aware on video clips) |
| **`Shift + Drag` (clip)** | Quick Slip Sync while in Select or Ripple tool |
| **`Ctrl + Drag` (clip edge)** | Quick Rate Stretch while in Select tool |
| **`Alt + Drag`** | Temporarily bypass magnetic beat/edge snap |
| **`Ctrl + Mouse Wheel`** / **`+`** / **`-`** | Playhead-anchored Timeline Zoom |
| **`Delete` / `Backspace`** | Delete selected item (performs **Ripple Delete** when Ripple tool `B` is active) |
| **`Shift + Delete` / `Backspace`** | **Ripple Delete** selected video clip from any tool |
| **`Right-Click` (Timeline item / empty lane)** | Open context menu (clipboard, split, align, reset speed, quick-add actions) |
| **`Right-Click` (Ruler Cue Flag)** | Delete that VirtualDJ Hot Cue (`Ctrl+Z` to undo) |
| **`Double-Click` (Lyric pill / `LY` or `AM` lane / `AM` pin)** | Edit lyric text inline / add new line or Automix POI / seek to Automix pin |
| **`Shift + Click` / `Right-Click` (Lyric Word)** | Drop precision `<mutevocal>` Track Cleaner edit on that word |
| **`Double-Click` (Panel Splitter)** | Reset resized panel to its default width/height |
| **`Ctrl + Z`** / **`Ctrl + Y`** (or **`Ctrl + Shift + Z`**) | Undo / Redo (up to 80 steps) |
| **`Ctrl + N`** / **`Ctrl + O`** | New / Open `.vdjedit` |
| **`Ctrl + S`** / **`Ctrl + Shift + S`** | Save / Save As `.vdjedit` |
| **`Ctrl + Alt + S`** | **Save v2** (auto-incremented fresh `.vdjedit` for VirtualDJ import) |
| **`F11`** | Toggle Borderless Fullscreen |
| **`F1`** / **`Esc`** | Toggle User Manual / Close active modal |

---

## 16. Troubleshooting & Pro Tips

- **Not hearing video clip audio while syncing:** Make sure the layer's **Speaker icon** is pink (unmuted) AND the **`A1 ↔ VID`** mix slider is moved right of `0`. Mute the video layer or slide `A1 ↔ VID` back left when done syncing.
- **Song Maps, Automix POIs, or Action POIs not refreshing in VirtualDJ on an already-scanned file:** VirtualDJ caches `.vdjedit` metadata in memory once scanned. Use **`Save v2`** (`Ctrl+Alt+S`) for a fresh filename—or close VirtualDJ before saving and reopen it so VirtualDJ ingests the updated `<dbi>` block cleanly on startup.
- **Edited lyrics saved as a draft while VirtualDJ is running:** Blood Soup never drops an auto-sidecar `.lrc` file beside your `.vdjedit` (which would flag video edits as Karaoke instead of Video). When VirtualDJ is open, edits stay safely in `%APPDATA%\vdj-video-nle\lyric-drafts\`. Close VirtualDJ and click **Sync to VDJ** (in the `LY` header or Inspector) to write them straight into `extra.db` with an automatic backup.
- **No lyrics appearing for a track:** Analyze the track's lyrics once inside VirtualDJ (to populate `extra.db`), or double-click the **`LY`** lane to start authoring synced lines from scratch.
- **Newly installed custom VFX plugin not showing in the dropdown:** Click the **`↻` Refresh** button right beside **`+ Add Video FX…`** (or right-click the **`VFX`** lane → **Rescan VirtualDJ VFX Plugins**) to re-read `Plugins64\VideoEffect\*.dll` and companion `.ini` sliders.
- **`.vdjcache` base source files:** VirtualDJ cache files cannot be decoded directly for waveform preview. Click **Relink** on `BASE TRACK` to point to the original `.mp3`/`.mp4`.
- **Auto-Align / Auto-Stretch Fit didn't lock:** Wait for waveforms to finish decoding, try switching both tracks to **Acapella** (or **Instrumental**) if the remix changed the beat/vocals, or click **Match BPM** before running **Auto-Stretch Fit**.

---

## In-App Auto-Updates

- Click **Updates** in the masthead (next to **Manual**) anytime to check for newer stable **Blood Soup** releases on GitHub.
- Blood Soup checks silently ~3 seconds after startup and highlights the button as a crimson **`Update v1.0.X`** pill when a newer build is ready.
- Both **NSIS Installer** (`Uninstall.exe` detected) and **Portable** folder installs are upgraded automatically and relaunched after verifying the download against `SHA256SUMS`. Portable updates keep temporary `.bak` backups and roll back automatically if anything fails.
- Auto-overwrite is safely disabled inside `.git` source checkouts.
- If you have unsaved `.vdjedit` or lyrics edits when clicking **Install & Restart**, Blood Soup prompts you to Save or Discard first.
- Public releases need no token; if the repository is still private and `gh` CLI is not signed in locally, expand **Private Repo Token (optional)** inside the Updates modal.
