# Remix Soup — Complete User Manual

**Remix Soup** is a non-linear desktop video and audio edit studio built specifically for creating and editing **VirtualDJ (`.vdjedit`)** files—combining multi-layer remix video editing, Ripple editing, dual-waveform audio alignment, per-track VirtualDJ `.vdjstems` playback, beat-synced timestretching, Algoriddim-style **Song Phases** (`Type="remix"` POIs), **VirtualDJ Synced Lyrics** (`extra.db` karaoke & 1-click vocal censoring), multi-slider **Video FX Action POIs**, color-coded **VDJ Hot Cue** management, fast-seek proxy caching, and **Track Cleaner** edits in one studio interface.

---

## 1. Quick Start, Theme & Resizable Workspace

- **Desktop Shortcut:** Double-click the **Remix Soup** icon on your Desktop (or [start-remix-soup.bat](file:///c:/Antigravity/VirtualDJRemixVideo/start-remix-soup.bat) in `c:\Antigravity\VirtualDJRemixVideo`).
- **Startup Splash Screen:** A pinned studio splash screen displays live startup progress while the media streaming engine, FFmpeg proxy & stems engines, and VirtualDJ library cache warm up in the background.
- **Light & Dark Mode:** Click the **Sun / Moon** icon in the top-right header bar to switch between Dark and Light studio themes (saved automatically).
- **Resizable Panels:** Drag the vertical grip handles between **Media Pool ↔ Program Monitor** and **Program Monitor ↔ Inspector**, or drag the horizontal grip handle above the **Timeline** to expand vertical track height. **Double-click** any grip handle to reset that panel to its default size; your layout is saved automatically across restarts.
- **VDJ Library Browser (Open, Rename & Delete):** Click **VDJ Library** in the top bar to open any previously indexed `.vdjedit` file in milliseconds from the persistent disk cache (`%APPDATA%\vdj-video-nle\vdj-library-cache.json`).
  - Click **Rescan VDJ DB** anytime to discover newly created edits from VirtualDJ.
  - Click the **Pencil icon** on any row to rename a `.vdjedit` file inline (`Enter` to save, `Esc` to cancel)—automatically syncing its embedded `<dbi FilePath>` and `FileSize`.
  - Click the **Trash icon** on any row for a 2-step inline confirmation to move the `.vdjedit` safely to the **Windows Recycle Bin** (never touches `.mp3`/`.mp4` source files or VirtualDJ's `database.xml`).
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
│   Video Clips)  │ Transport • Bar.Beat • A1 ↔ VID Mix    │ Phases / Hot Cues │
├─────────────────┴───────────═[ Drag to Resize ]═─────────┴───────────────────┤
│ Tools: Select (V) • Ripple (B) • Slip (Y) • Stretch (R) • Razor (C) • Split  │
│        Auto Phases • + Phase • Keep/Clear Hot Cues • VFX POI Dropdown • FX   │
│ ┌─────────────┬────────────────────────────────────────────────────────────┐ │
│ │ PH Phases   │ Color-Coded Song Structure Bar (Intro/Verse/Chorus/Outro)  │ │
│ │ VFX POIs    │ Paired Video FX ON→OFF Blocks (Colorize, Negative, Strobe) │ │
│ │ V2 / V1     │ Stacked Video Layers (embedded waves + F/A/I VDJ stems)    │ │
│ │ LY Lyrics   │ VirtualDJ extra.db Synced Lyric Phrases (above A1 wave)    │ │
│ │ A1 Audio    │ Base Remix Waveform (Cyan) + Overlay Clip Wave (Magenta)   │ │
│ │ FX Cleaner  │ Cut • Mute Vocal • Reverse • Loop Track Cleaner Blocks     │ │
│ └─────────────┴────────────────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Core Workflow: Creating a Remix Video & Lining Up Waveforms

### Step 1 — Load Your Base Remix Track (`A1`)
1. Under **BASE TRACK** in the Media Pool, click **Browse** (or **Relink**) and select your remix `.mp3`, `.wav`, `.flac`, or `.mp4`.
2. Remix Soup automatically pulls your track's **BPM**, **beatgrid phase**, **tags**, **color-coded Hot Cues**, **VirtualDJ `extra.db` lyrics**, and any companion **`.vdjstems`** file, and decodes a 100 Hz (10 ms) cyan waveform onto **A1**.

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

## 5. Song Phases (VirtualDJ `Type="remix"` POIs)

Map your track's musical structure on the **`PH` Song Phases** bar (Algoriddim djay-style) and export directly to VirtualDJ's **Remix Points** (`Type="remix"`):

- **1-Click `Auto Phases`:** Analyzes your track's beatgrid bars (plus vocal stem energy when loaded) to place color-coded **Intro**, **Verse**, **Build**, **Chorus**, **Drop**, **Breakdown**, **Bridge**, and **Outro** markers using VirtualDJ's exact ARGB palette.
- **Track Cleaner `<cut>`-Aware:** Auto-detection skips removed `<cut>` regions and places boundaries right where audio resumes after cuts, so 100% of phases land on audible music and round-trip accurately through VirtualDJ's post-cut timestamps.
- **Manual Editing:** Pick a section from **`+ Phase`** to drop a marker at the playhead, drag phase dividers along the beatgrid, split with **Razor (`C`)**, or rename/retype/recolor any phase in the Inspector.
- **Keep Hot Cues vs. Clear Hot Cues:** By default (**`Keep Hot Cues`**), saving clears **only** old `Type="remix"` points (`Break 1`, `End Break 1`, etc.) before writing your Song Phases while keeping all your Hot Cues intact. Click the toggle to **`Clear Hot Cues`** if you also want to wipe existing Hot Cues on save.

---

## 6. VirtualDJ Synced Lyrics (`extra.db` & `.lrc`)

Remix Soup reads your **existing VirtualDJ word-by-word synced lyrics** directly from VirtualDJ's local `extra.db` databases in strict read-only mode (matched automatically via `<Scan AudioSig="..." />`, with `.lrc` sidecar fallback—never locking or modifying VirtualDJ):

- **Live Karaoke Overlay:** On **Program Output**, toggle **`Lyrics ON`** in the monitor header to see live word-by-word karaoke highlighting over your video preview (words covered by `<mutevocal>` edits automatically appear struck through in Edited preview).
- **Searchable `Lyrics` Tab:** Open the **Lyrics** tab next to Program Output & Source Trimmer to search lyrics, follow playback with smooth auto-scroll, and **click any word** to jump the playhead straight to that millisecond.
- **1-Click Precision Vocal Censoring:** **Shift + Click** or **Right-Click** any word (or click the mute icon on any line, or click **`Mute Explicit`** in the Lyrics toolbar) to drop exact millisecond `<mutevocal>` Track Cleaner edits right over flagged explicit words.
- **Timeline `LY` Lyrics Lane:** Displays timed lyric phrase pills directly above the `A1` waveform so you can read lyrics while aligning video lip-sync or placing cuts. Click any pill to seek, or **right-click** a pill to mute vocals across that phrase.

---

## 7. Per-Track VirtualDJ Stems (`.vdjstems` — Full / Acapella / Instrumental)

Remix Soup integrates read-only with your **existing VirtualDJ `.vdjstems` files** (never generates new stems or alters originals):

- **Auto-Detection:** Automatically locates `<filename>.mp3.vdjstems` / `<filename>.mp4.vdjstems` next to both your Base Track and every video clip, demuxing VirtualDJ's 5-track layout (`vocal`, `hihat`, `bass`, `instruments`, `kick`) into fast local **Acapella** + **Instrumental** playback tracks.
- **Manual Link:** Click **Link Stems** (Monitor header for `A1`) or **Link `.vdjstems`** (Inspector for a video clip) if a `.vdjstems` file lives in another folder.
- **Independent Per-Track Switching:** Every track header (`A1`, `V1`, `V2`, `V3`…) has its own **`Full` | `Aca` | `Inst`** selector—updates playback, timeline waveforms, the magenta overlay, and **Align Start** / **Auto-Stretch Fit** (for Acapella-to-Acapella vocal alignment!).
- **Real `<mutevocal>` Preview:** When `A1` has `.vdjstems` ready, crossing a `<mutevocal>` block in **Edited** preview plays your real VirtualDJ Instrumental stem seamlessly.

---

## 8. Timestretching & Tempo Matching

All stretched clips export using VirtualDJ's native `sourcelen="..." mode="stretch"` format while preserving natural vocal pitch during auditioning:

- **1-Click BPM Match:** Verify **Clip BPM** in the Inspector (auto-filled from VirtualDJ's database; use **`½×`** or **`2×`** for half/double-time fixes) and click **Match** (`rate = Track BPM / Clip BPM`).
- **2-Anchor `Auto-Stretch Fit`:** Click **Auto-Stretch Fit** in the Inspector to run a 2-pass multi-rate cross-correlation solver (±16% BPM tolerance) that locks both start and end waveforms against `A1`.
- **Visual Rate Stretch Tool (`R`):** Press **`R`** (or hold **`Ctrl + Drag`** either clip edge in Select mode) to drag an edge and stretch/compress footage and waveforms live. Hold **`Alt`** for unsnapped precision. *(Dragging edges in Select `V` mode trims while preserving the clip's stretch rate.)*
- **Speed Slider, Presets & Anchor Lock:** Use the speed slider (`0.25×`–`2.50×`), numeric input (`0.10×`–`8.00×`), quick pills, beat presets (`2b`–`32b`), and **Lock Timeline Len** vs. **Lock Source Len**.

---

## 9. Video FX Action POIs (`VFX` Lane)

Automate VirtualDJ Video Effects directly on the timeline as paired **ON → OFF Action POIs**:

- **Unified VFX POI Dropdown:** Pick any effect from the **`+ Add Video FX…`** dropdown in the timeline toolbar—**Colorize**, **Negative**, **Strobe**, **Blur**, **Boom Auto**, **Shake**, **Blur Black Bars**, **Video Rotation**, **Sepia**, **Solarize**, **Mirror**, or **Custom FX**—to insert a beat-snapped ON→OFF span at the playhead (the dropdown resets after each pick so you can add the same effect back-to-back).
- **Full Multi-Slider Support:** Adjust VirtualDJ's exact per-effect sliders in the Inspector—for example **Colorize** (`Color 0°–360°`, `Strength`, `Saturation`, `Speed OFF–100%`, `Brightness -100%..+100%`), **Strobe** (`Length`, `Blackout`), **Boom Auto**, **Shake**, **Video Rotation**, and **`+ Slider`** for third-party plugins like `LGM-XPANDER` or `Resize`.
- **Live Program Preview:** Active FX blocks render real-time visual previews on Program Output when **Edited** preview is enabled.
- **Native VDJScript Export & Back-to-Back Transitions:** Exports clean VirtualDJ `video_fx_select '<fx>' & video_fx on & video_fx_slider <N> XX%` / `off` Action POIs (or `effect_active` / Custom VDJScript), automatically omitting colliding `Off` POIs when consecutive clips of the same effect touch back-to-back, and round-tripping cleanly with zero duplicates.

---

## 10. Multi-Layer Video, Track Cleaner (`FX`) & Color-Coded VDJ Hot Cues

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

### Color-Coded VDJ Hot Cues (View, Jump & Delete)
- **Assigned VirtualDJ Colors:** Every cue in the **Inspector → VDJ Hot Cues** list and every cue flag on the **Timeline ruler** displays its exact assigned VirtualDJ `Color` (with automatic high-contrast text in Dark and Light modes).
- **Delete Individual or All Hot Cues:** Click any cue row's **Trash icon** in the Inspector—or **Right-Click** a Hot Cue flag directly on the Timeline ruler—to delete that single cue, or click **`Clear (N)`** in the section header to remove all `Type="cue"` Hot Cues while keeping Remix Points, Beatgrid, Automix, and Action POIs. Every deletion is undoable with **`Ctrl + Z`**.

---

## 11. Saving, `Save v2` & `.vdjedit` Compatibility

- **Save (`Ctrl+S`) / Save As (`Ctrl+Shift+S`) / Save v2 (`Ctrl+Alt+S`):** Writes atomic UTF-8 `.vdjedit` XML (temp-file + `fsync` + rename) with exact disk `sourcesize`, `FileSize`, and fresh `LastModified` timestamps.
- **Why `Save v2` (`Ctrl+Alt+S`):** Auto-increments a fresh filename (`... v2.vdjedit`, `v3.vdjedit`, …) so VirtualDJ treats it as a new edit and imports your updated Song Phase Remix Points and Video FX Action POIs cleanly.
- **Metadata & POI Copy:** Copies the original song's `<Tags>`, `<Infos>`, `<Comment>`, `<Scan>` (BPM/Key/Phase/AudioSig), and POIs into `<dbi>`, automatically setting the Video flag (`64`) and remapping POI timestamps around `<cut>` / `<loop>` edits.
- **Multi-Layer Flattening & XML Preview:** Stacked visible video layers flatten cleanly into VirtualDJ's non-overlapping `<video>` timeline while preserving un-flattened layers in an XML comment (`<!-- vdj-nle-layers:... -->`). Click **XML** in the top bar anytime to inspect or copy the generated XML.

---

## 12. Video Playback Cache & Project Loading Bar

- **Two-Tier Smooth Playback:**
  1. **Background Fast-Seek Proxy Cache:** Uses FFmpeg to transcode project videos into short-GOP (`-g 10`, zero B-frame, `fastdecode`) edit proxies in `%APPDATA%\vdj-video-nle\video-cache\`. Saved `.vdjedit` files always keep original full-resolution paths.
  2. **Lookahead A/B Double-Buffered Decks + Micro-Drift Sync:** Every layer pre-cues the next clip's first frame on a standby deck for zero-seek cuts with smooth ±5% playback-rate sync.
- **Cache Manager & Ruler Cache Bar:** Click the **Cache** pill in the header to toggle **Auto-Cache** / **Use Cached Proxies**, choose quality (`540p`, `720p`, `1080p`), or **Clear Disk Cache**. The 3 px strip along the bottom edge of the ruler shows **Green** (ready), **Cyan** (caching), or **Amber** (raw source).
- **Project Loading Bar:** Tracks project opening, waveform decoding, and proxy caching right beneath the header and auto-hides once ready.

---

## 13. Keyboard & Mouse Shortcuts Reference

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
| **`C`** | Razor Split tool (click clip or phase to slice) |
| **`S`** | Split clip(s) at playhead |
| **`Shift + Drag` (clip)** | Quick Slip Sync while in Select or Ripple tool |
| **`Ctrl + Drag` (clip edge)** | Quick Rate Stretch while in Select tool |
| **`Alt + Drag`** | Temporarily bypass magnetic beat/edge snap |
| **`Ctrl + Mouse Wheel`** / **`+`** / **`-`** | Playhead-anchored Timeline Zoom |
| **`Delete` / `Backspace`** | Delete selected item (performs **Ripple Delete** when Ripple tool `B` is active) |
| **`Shift + Delete` / `Backspace`** | **Ripple Delete** selected video clip from any tool |
| **`Right-Click` (Ruler Cue Flag)** | Delete that VirtualDJ Hot Cue (`Ctrl+Z` to undo) |
| **`Shift + Click` / `Right-Click` (Lyric Word)** | Drop precision `<mutevocal>` Track Cleaner edit on that word |
| **`Double-Click` (Panel Splitter)** | Reset resized panel to its default width/height |
| **`Ctrl + Z`** / **`Ctrl + Y`** | Undo / Redo (up to 80 steps) |
| **`Ctrl + N`** / **`Ctrl + O`** | New / Open `.vdjedit` |
| **`Ctrl + S`** / **`Ctrl + Shift + S`** | Save / Save As `.vdjedit` |
| **`Ctrl + Alt + S`** | **Save v2** (auto-incremented fresh `.vdjedit` for VirtualDJ import) |
| **`F1`** / **`Esc`** | Toggle User Manual / Close active modal |

---

## 14. Troubleshooting & Pro Tips

- **Not hearing video clip audio while syncing:** Make sure the layer's **Speaker icon** is pink (unmuted) AND the **`A1 ↔ VID`** mix slider is moved right of `0`. Mute the video layer or slide `A1 ↔ VID` back left when done syncing.
- **Song Phases or Action POIs not refreshing in VirtualDJ on an already-scanned file:** VirtualDJ caches `.vdjedit` metadata in memory once scanned. Use **`Save v2`** (`Ctrl+Alt+S`) for a fresh filename—or close VirtualDJ before saving and reopen it so VirtualDJ ingests the updated `<dbi>` block cleanly on startup.
- **No lyrics appearing for a track:** Remix Soup reads VirtualDJ's local `extra.db` automatically. If a track hasn't had its lyrics scanned in VirtualDJ yet, run VirtualDJ's lyrics analysis once (or place a matching `.lrc` file next to the song) and reopen in Remix Soup.
- **`.vdjcache` base source files:** VirtualDJ cache files cannot be decoded directly for waveform preview. Click **Relink** on `BASE TRACK` to point to the original `.mp3`/`.mp4`.
- **Auto-Align / Auto-Stretch Fit didn't lock:** Wait for waveforms to finish decoding, try switching both tracks to **Acapella** (or **Instrumental**) if the remix changed the beat/vocals, or click **Match BPM** before running **Auto-Stretch Fit**.
