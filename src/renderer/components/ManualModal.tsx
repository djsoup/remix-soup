import React, { useState } from 'react';
import {
  ArrowLeftRight,
  BookOpen,
  Flag,
  Gauge,
  Keyboard,
  Layers,
  MessageSquareText,
  Mic2,
  Scissors,
  Sliders,
  Sparkles,
  Wand2,
  Wrench,
  X,
  Zap,
} from 'lucide-react';

interface ManualModalProps {
  onClose: () => void;
}

type ManualTab =
  | 'quickstart'
  | 'sync'
  | 'ripple'
  | 'phases'
  | 'automix'
  | 'lyrics'
  | 'stems'
  | 'stretch'
  | 'vfx'
  | 'layers'
  | 'cache'
  | 'shortcuts'
  | 'tips';

const TABS: { id: ManualTab; label: string; icon: React.ReactNode }[] = [
  { id: 'quickstart', label: 'Quick Start', icon: <BookOpen size={13} /> },
  { id: 'sync', label: 'Remix & Wave Sync', icon: <Sparkles size={13} /> },
  { id: 'ripple', label: 'Ripple Edit (B)', icon: <ArrowLeftRight size={13} /> },
  { id: 'phases', label: 'Song Maps', icon: <Flag size={13} /> },
  { id: 'automix', label: 'Automix POIs', icon: <Sliders size={13} /> },
  { id: 'lyrics', label: 'VDJ Lyrics', icon: <MessageSquareText size={13} /> },
  { id: 'stems', label: 'VirtualDJ Stems', icon: <Mic2 size={13} /> },
  { id: 'stretch', label: 'Timestretching', icon: <Gauge size={13} /> },
  { id: 'vfx', label: 'Video FX POIs', icon: <Wand2 size={13} /> },
  { id: 'layers', label: 'Layers, POIs & FX', icon: <Layers size={13} /> },
  { id: 'cache', label: 'Video Cache', icon: <Zap size={13} /> },
  { id: 'shortcuts', label: 'Shortcuts', icon: <Keyboard size={13} /> },
  { id: 'tips', label: 'Troubleshooting', icon: <Wrench size={13} /> },
];

export const ManualModal: React.FC<ManualModalProps> = ({ onClose }) => {
  const [tab, setTab] = useState<ManualTab>('quickstart');

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-manual" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title">
            <BookOpen size={16} className="text-cyan" />
            <span>Blood Soup — User Manual</span>
            <span className="pill-mini">F1</span>
          </div>
          <button className="btn btn-icon" onClick={onClose} title="Close Manual (Esc)">
            <X size={15} />
          </button>
        </div>

        <div className="manual-layout">
          <nav className="manual-sidebar">
            {TABS.map((t) => (
              <button
                key={t.id}
                className={`manual-nav-btn ${tab === t.id ? 'active' : ''}`}
                onClick={() => setTab(t.id)}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            ))}
          </nav>

          <div className="manual-content">
            {tab === 'quickstart' && (
              <div className="manual-section">
                <h3>Getting Started with Blood Soup</h3>
                <p>
                  <strong>Blood Soup</strong> builds and edits non-destructive{' '}
                  <code>.vdjedit</code> files compatible with VirtualDJ—combining multi-layer
                  remix video editing, Ripple editing, timeline right-click menus &amp; clipboard
                  shortcuts, dual-waveform alignment, per-track VirtualDJ <code>.vdjstems</code>,
                  Song Maps (<code>&lt;Scan SongMap&gt;</code> &amp; <code>Type=&quot;remix&quot;</code> POIs), Automix POIs (
                  <code>AM</code> lane), interactive <code>extra.db</code> synced lyrics editing,
                  timestretching, multi-slider Video FX Action POIs with custom plugin
                  auto-discovery, full VDJ POI filtering, fast-seek proxy caching, and Track
                  Cleaner edits.
                </p>

                <h4>1. Workspace Controls, Theme &amp; Library</h4>
                <ul>
                  <li>
                    <strong>VDJ Library (Open, Rename &amp; Delete):</strong> Click{' '}
                    <strong>VDJ Library</strong> in the top bar to open cached{' '}
                    <code>.vdjedit</code> files instantly. Click the <strong>Pencil</strong> icon on
                    any row to rename a file inline (syncs <code>&lt;dbi FilePath&gt;</code>{' '}
                    automatically), or click the <strong>Trash</strong> icon for a 2-step
                    confirmation to move it safely to the Windows Recycle Bin. Switch to the{' '}
                    <strong>Songs</strong> tab to browse all songs in VirtualDJ&apos;s database,
                    filter tracks missing lyrics, and step through them with <strong>Prev</strong>{' '}
                    and <strong>Save Lyrics &amp; Next</strong>.
                  </li>
                  <li>
                    <strong>Unsaved-Changes Protection:</strong> Blood Soup prompts to{' '}
                    <strong>Save</strong>, <strong>Discard</strong>, or <strong>Cancel</strong>{' '}
                    before exiting, starting a New project, opening another file, or switching songs
                    with unsaved edits or lyric changes.
                  </li>
                  <li>
                    <strong>Borderless Fullscreen, Updates, Panels &amp; Themes:</strong> Press{' '}
                    <kbd>F11</kbd> (or use the header button) to toggle Borderless Fullscreen, and
                    click <strong>Updates</strong> (or the system tray menu) to check and install
                    signed desktop releases. Drag the grip handles between{' '}
                    <strong>Media Pool</strong>, <strong>Monitor</strong>,{' '}
                    <strong>Inspector</strong>, and <strong>Timeline</strong> to resize any pane
                    (double-click any handle to reset; sizes persist automatically). Toggle{' '}
                    <strong>Dark / Light Mode</strong> via the Sun/Moon button in the top-right bar.
                  </li>
                  <li>
                    <strong>New Project:</strong> Click <strong>Browse</strong> under{' '}
                    <code>BASE TRACK</code> in the Media Pool to pick your remix audio/video file.
                    BPM, beatgrid phase, tags, all VirtualDJ POIs, synced lyrics, and companion{' '}
                    <code>.vdjstems</code> load automatically.
                  </li>
                </ul>

                <h4>2. Saving, Save v2 &amp; Metadata Copy</h4>
                <ul>
                  <li>
                    <strong>Save (Ctrl+S) / Save As (Ctrl+Shift+S) / Save v2 (Ctrl+Alt+S):</strong>{' '}
                    Writes atomic UTF-8 <code>.vdjedit</code> XML with exact{' '}
                    <code>sourcesize</code>, <code>FileSize</code>, and fresh{' '}
                    <code>LastModified</code> timestamps. If lyrics were edited, saving also syncs
                    them safely to VirtualDJ <code>extra.db</code> (or saves a private AppData draft
                    while VirtualDJ is running). Use <strong>Save v2</strong> to save an
                    auto-incremented fresh filename so VirtualDJ imports updated Remix Points,
                    Automix POIs, and Action POIs cleanly.
                  </li>
                  <li>
                    <strong>Video Flag &amp; Multi-Layer Flattening:</strong> Stacked visible video
                    layers flatten automatically into VirtualDJ&apos;s non-overlapping{' '}
                    <code>&lt;video&gt;</code> timeline on export while preserving un-flattened
                    layers in an XML comment, clearing any Karaoke flag (<code>0x20</code>) and
                    enforcing the Video flag (<code>0x40</code>) whenever video clips are present.
                  </li>
                </ul>
              </div>
            )}

            {tab === 'sync' && (
              <div className="manual-section">
                <h3>Lining Up Remix Audio &amp; Original Music Video</h3>
                <p>
                  Every video clip decodes its own 100 Hz (10 ms) audio waveform directly inside
                  the clip block. Selecting a clip overlays its waveform in{' '}
                  <strong className="text-magenta">magenta</strong> directly on top of{' '}
                  <strong className="text-cyan">A1&apos;s cyan</strong> base remix waveform.
                </p>

                <h4>Step-by-Step Sync Workflow</h4>
                <ol>
                  <li>
                    Drop your original music video onto <strong>V1</strong> (click{' '}
                    <strong>Full Video</strong> in the Source Trimmer to insert the full video).
                  </li>
                  <li>
                    Keep <strong>Overlay Wave Sync</strong> enabled in the timeline toolbar, then
                    zoom deep into a kick drum or vocal phrase using{' '}
                    <strong>Ctrl + Mouse Wheel</strong> or <strong>+ / -</strong> (playhead-anchored
                    up to 320 px/sec with crisp viewport-windowed waveforms).
                  </li>
                  <li>
                    <strong>Hear Both Tracks Together:</strong> Keep V1&apos;s speaker icon unmuted
                    (pink) and slide the <strong>A1 ↔ VID</strong> balance slider in the transport
                    bar to <code>50/50</code>, then press <strong>Space</strong>. Use{' '}
                    <strong>S</strong> (Solo) on any layer or A1 to isolate one track.
                  </li>
                  <li>
                    <strong>Slide to Lock:</strong> Hold <strong>Shift + Drag</strong> on the video
                    clip (or press <strong>Y</strong> for the <strong>Slip</strong> tool) to glide
                    its magenta waveform directly over A1 without changing clip bounds.
                  </li>
                  <li>
                    <strong>1-Click Align Start:</strong> Click <strong>Align Start</strong> in the
                    Inspector to auto-snap <code>sourcepos</code> via 10 ms cross-correlation
                    (within ±5 s), then fine-tune with <code>-100ms</code> / <code>-10ms</code> /{' '}
                    <code>+10ms</code> / <code>+100ms</code>.
                  </li>
                </ol>
              </div>
            )}

            {tab === 'ripple' && (
              <div className="manual-section">
                <h3>Ripple Video Edit Tool (B)</h3>
                <p>
                  Press <strong>B</strong> or click <strong>Ripple</strong> in the timeline toolbar
                  to edit video clips while automatically shifting every downstream clip on the same
                  video layer—zero gaps and zero overlaps.
                </p>

                <ul>
                  <li>
                    <strong>Ripple Trim Right:</strong> Drag a clip&apos;s orange right edge to
                    extend or shorten it (preserving playback speed); all downstream clips on that
                    layer shift automatically by the exact delta.
                  </li>
                  <li>
                    <strong>Ripple Trim Left:</strong> Drag a clip&apos;s orange left edge to trim
                    its in-point while keeping its timeline start position anchored; all downstream
                    clips on that layer pull in or push out cleanly.
                  </li>
                  <li>
                    <strong>Ripple Move:</strong> Drag a clip&apos;s body to slide that clip and
                    every downstream clip on the same layer together as one locked block.
                  </li>
                  <li>
                    <strong>Ripple Delete:</strong> Press <strong>Delete / Backspace</strong> while
                    Ripple is active—or <strong>Shift + Delete / Backspace</strong> from any tool—to
                    remove a clip and automatically close the gap.
                  </li>
                  <li>
                    <strong>Ripple Duplicate:</strong> Clicking <strong>Duplicate Next</strong> in
                    Ripple mode inserts the copy right after the clip and pushes downstream clips
                    right without overwriting them.
                  </li>
                </ul>
                <p className="manual-note">
                  Every ripple drag or delete only affects the active video layer and commits as a
                  single <strong>Ctrl + Z</strong> undo step.
                </p>
              </div>
            )}

            {tab === 'phases' && (
              <div className="manual-section">
                <h3>Song Maps (VirtualDJ Native &lt;Scan SongMap&gt; &amp; Remix Points)</h3>
                <p>
                  Use the <strong>SM Song Maps</strong> lane to view, edit, and sync VirtualDJ
                  Build 9860+ native Song Maps (<code>&lt;Scan SongMap=&quot;...&quot; /&gt;</code>)
                  alongside backward-compatible <code>Type=&quot;remix&quot;</code> POIs.
                </p>

                <ul>
                  <li>
                    <strong>Auto-Load from VirtualDJ:</strong> Opening a track or{' '}
                    <code>.vdjedit</code> automatically reads VirtualDJ&apos;s native{' '}
                    <code>&lt;Scan SongMap&gt;</code> from <code>database.xml</code> (or falls back
                    to legacy <code>extra.db</code> <code>songmaps</code> JSON) supporting all 13
                    VirtualDJ section types: <strong>Intro</strong>, <strong>Verse</strong>,{' '}
                    <strong>Pre-Chorus</strong>, <strong>Chorus</strong>,{' '}
                    <strong>Post-Chorus</strong>, <strong>Buildup</strong>, <strong>Drop</strong>,{' '}
                    <strong>Groove</strong>, <strong>Breakdown</strong>, <strong>Break</strong>,{' '}
                    <strong>Bridge</strong>, <strong>Instrumental</strong>, and{' '}
                    <strong>Outro</strong>.
                  </li>
                  <li>
                    <strong>Reload VDJ &amp; Auto-Detect Fallback:</strong> Click{' '}
                    <strong>Reload VDJ</strong> anytime to re-pull VirtualDJ&apos;s map, or click{' '}
                    <strong>Auto-Detect</strong> to run Blood Soup&apos;s offline beatgrid waveform
                    analyzer on tracks VirtualDJ hasn&apos;t analyzed yet.
                  </li>
                  <li>
                    <strong>Track Cleaner Cut-Aware:</strong> Saving a <code>.vdjedit</code> writes
                    both cut-remapped <code>&lt;Scan SongMap&gt;</code> and{' '}
                    <code>Type=&quot;remix&quot;</code> POIs while <strong>always</strong>{' '}
                    preserving existing Hot Cues (<code>Type=&quot;cue&quot;</code>).
                  </li>
                  <li>
                    <strong>Sync to VDJ:</strong> Click <strong>Sync to VDJ</strong> to write
                    original source-audio timestamps back to VirtualDJ&apos;s{' '}
                    <code>database.xml</code> with automatic timestamped backups. If VirtualDJ is
                    running, Blood Soup saves a draft automatically and lets you{' '}
                    <strong>Force Sync</strong> or flush drafts later from the header bar.
                  </li>
                </ul>
              </div>
            )}

            {tab === 'automix' && (
              <div className="manual-section">
                <h3>Automix POIs (AM Lane &amp; Inspector)</h3>
                <p>
                  Place and fine-tune all 8 canonical VirtualDJ{' '}
                  <code>Type=&quot;automix&quot;</code> mix-in and mix-out points on the dedicated{' '}
                  <strong>AM Automix POIs</strong> lane.
                </p>

                <ul>
                  <li>
                    <strong>Mix-In Points:</strong> <strong>Real Start</strong> (
                    <code>realStart</code>), <strong>Cut Start</strong> (<code>cutStart</code>),{' '}
                    <strong>Fade Start</strong> (<code>fadeStart</code>), and{' '}
                    <strong>Tempo Start</strong> (<code>tempoStart</code>).
                  </li>
                  <li>
                    <strong>Mix-Out Points:</strong> <strong>Tempo End</strong> (
                    <code>tempoEnd</code>), <strong>Fade End</strong> (<code>fadeEnd</code>),{' '}
                    <strong>Cut End</strong> (<code>cutEnd</code>), and <strong>Real End</strong> (
                    <code>realEnd</code>).
                  </li>
                  <li>
                    <strong>Shaded Zones &amp; 2-Row Staggering:</strong> Mix-In and Mix-Out
                    spans shade automatically between your earliest and latest points on each side,
                    and nearby pins stagger vertically across 2 rows so close markers stay easy to
                    click.
                  </li>
                  <li>
                    <strong>Lane Controls:</strong> Click <strong>+</strong> in the{' '}
                    <strong>AM</strong> header or <strong>double-click</strong> empty space in the
                    lane to smart-insert the next unused point (favors In points in the first half,
                    Out points in the second half). <strong>Right-click</strong> the lane to set or
                    move any exact point type—setting an existing kind cleanly moves it with no
                    duplicates.
                  </li>
                  <li>
                    <strong>Pin Interactions:</strong> Drag pins horizontally (hold{' '}
                    <kbd>Alt</kbd> to bypass snap), <strong>double-click</strong> a pin to seek,
                    press <kbd>Delete</kbd>/<kbd>Backspace</kbd> to remove, or{' '}
                    <strong>right-click</strong> for Cut, Copy, Paste, Jump Playhead to Point,
                    Move to Playhead, and Delete (all <kbd>Ctrl</kbd>+<kbd>Z</kbd> undoable).
                  </li>
                  <li>
                    <strong>Inspector &amp; XML Round-Trip:</strong> Change the{' '}
                    <strong>Automix Point Type</strong>, edit exact <strong>Position (s)</strong>,
                    click <strong>Move to Playhead</strong>, nudge by{' '}
                    <code>-1 Bar / -1 Beat / +1 Beat / +1 Bar</code>, and preview the{' '}
                    <code>&lt;Poi Type=&quot;automix&quot; Point=&quot;...&quot; /&gt;</code> tag.
                    All Automix POIs export into <code>&lt;dbi&gt;</code> and automatically remap
                    around Track Cleaner <code>&lt;cut&gt;</code> / <code>&lt;loop&gt;</code> edits.
                  </li>
                </ul>
              </div>
            )}

            {tab === 'lyrics' && (
              <div className="manual-section">
                <h3>VirtualDJ Synced Lyrics (LY Lane &amp; Safe extra.db Sync)</h3>
                <p>
                  Blood Soup loads your existing word-by-word synced lyrics from VirtualDJ&apos;s
                  local <code>extra.db</code> databases (matched by <code>AudioSig</code>, with
                  sidecar <code>.lrc</code> fallback), lets you edit lines and individual word
                  timings interactively, and safely syncs changes back to VirtualDJ.
                </p>

                <ul>
                  <li>
                    <strong>Live Karaoke Preview &amp; Searchable Tab:</strong> Toggle{' '}
                    <strong>Lyrics ON</strong> in the Monitor header for live word-by-word karaoke
                    highlighting (words under <code>&lt;mutevocal&gt;</code> appear struck through),
                    or open the <strong>Lyrics</strong> tab to search, click any word to seek, and{' '}
                    <strong>Shift + Click</strong> / <strong>Right-Click</strong> words (or click{' '}
                    <strong>Mute Explicit</strong>) to drop precision <code>&lt;mutevocal&gt;</code>{' '}
                    edits.
                  </li>
                  <li>
                    <strong>Interactive Timeline LY Lane:</strong> Double-click empty lane space,
                    click <strong>+</strong> in the <code>LY</code> header, or right-click →{' '}
                    <strong>Add Lyric Line Here</strong>. Drag pills to move (shifting all internal
                    word timestamps), drag left/right handles to resize proportionally (<kbd>Alt</kbd>{' '}
                    for free timing), and <strong>double-click</strong> a pill (or right-click →{' '}
                    <strong>Edit Text Inline</strong>) to edit text directly (<kbd>Enter</kbd> to
                    save, <kbd>Esc</kbd> to cancel). Supports <strong>Razor (C)</strong>,{' '}
                    <kbd>S</kbd>, <kbd>Ctrl+C/X/V/D</kbd>, <kbd>Delete</kbd>, and{' '}
                    <kbd>Ctrl+Z/Y</kbd>.
                  </li>
                  <li>
                    <strong>Inspector Word-by-Word Editor:</strong> Edit line text, exact{' '}
                    <strong>Start / End (s)</strong>, <strong>Move to Playhead</strong>,{' '}
                    <strong>End at Playhead</strong>, <strong>Nudge This Line</strong> (
                    <code>±0.1s / ±0.5s</code>), individual <strong>Word-by-Word Karaoke Timing</strong>{' '}
                    (text, start, end), and <strong>Shift ALL Lyrics</strong> (
                    <code>±0.1s / ±0.5s</code>, plus <code>±0.25s</code> in the lane right-click
                    menu). Also includes <strong>Jump to Line</strong>, <strong>Duplicate</strong>,{' '}
                    <strong>Mute Vocal</strong>, <strong>Sync to VDJ</strong>,{' '}
                    <strong>Export .lrc</strong>, and <strong>Delete</strong>.
                  </li>
                  <li>
                    <strong>Safe extra.db Sync (No Auto Sidecar .lrc):</strong> Clicking{' '}
                    <strong>Sync to VDJ</strong> (the Database icon in the <code>LY</code> header or
                    Inspector—or saving after editing lyrics) writes <code>#CUSTOM</code>{' '}
                    word-by-word lyrics into VirtualDJ&apos;s SQLite <code>extra.db</code> only when
                    VirtualDJ is verified closed (process + <code>-wal</code>/<code>-journal</code>{' '}
                    check), creating a timestamped backup in{' '}
                    <code>%APPDATA%\vdj-video-nle\extra-db-backups\</code>.
                  </li>
                  <li>
                    <strong>Anti-Karaoke Protection:</strong> If VirtualDJ is open, unsynced edits
                    save privately to <code>%APPDATA%\vdj-video-nle\lyric-drafts\</code> instead of
                    dropping a sidecar <code>.lrc</code> in your media folder (which would cause
                    VirtualDJ to flag video edits as Karaoke <code>0x20</code>). On successful sync,
                    stale <code>[by:Blood Soup]</code> (and legacy <code>[by:Remix Soup]</code>) sidecars are removed and any stale Karaoke
                    flag is cleared in <code>database.xml</code> (with backup). Use{' '}
                    <strong>Export .lrc</strong> anytime for manual karaoke export.
                  </li>
                  <li>
                    <strong>Online Fetch (LRCLIB), Whisper AI &amp; Batch Mode:</strong> Pull synced
                    or plain lyrics from <strong>LRCLIB</strong>, transcribe vocals with built-in{' '}
                    <strong>Whisper AI</strong> (local <strong>NVIDIA CUDA</strong> / CPU engine or{' '}
                    <strong>Cloud Whisper</strong>, preferring the separated <code>.vdjstems</code>{' '}
                    vocal stem), or run <strong>Batch Acquire</strong> from the{' '}
                    <strong>VDJ Library → Songs</strong> tab to fill missing lyrics across your
                    database automatically.
                  </li>
                </ul>
              </div>
            )}

            {tab === 'stems' && (
              <div className="manual-section">
                <h3>Per-Track VirtualDJ Stems (.vdjstems)</h3>
                <p>
                  Blood Soup automatically loads your <strong>existing</strong> VirtualDJ{' '}
                  <code>.vdjstems</code> files (<code>Track.mp3.vdjstems</code> /{' '}
                  <code>Video.mp4.vdjstems</code>) read-only without generating new stems, demuxing
                  the existing <code>vocal</code> and instrumental tracks for zero-latency playback.
                </p>

                <h4>Independent Track Stem Switching</h4>
                <ul>
                  <li>
                    <strong>Every Track Has Its Own Stems:</strong> Use the{' '}
                    <code>Full | Aca | Inst</code> pills right inside each track header (
                    <code>A1</code>, <code>V1</code>, <code>V2</code>, <code>V3</code>…), in the
                    monitor header (for <code>A1</code>), or in the Inspector (for the selected
                    clip&apos;s layer).
                  </li>
                  <li>
                    <strong>Manual Linking:</strong> If a <code>.vdjstems</code> file is in another
                    folder, click <strong>Link Stems</strong> (for <code>A1</code>) or{' '}
                    <strong>Link .vdjstems</strong> (for a video clip in the Inspector).
                  </li>
                  <li>
                    <strong>Acapella-to-Acapella Sync:</strong> Switching a track to{' '}
                    <strong>Aca</strong> or <strong>Inst</strong> switches its playback, its
                    timeline waveform, the magenta sync overlay, AND <strong>Align Start</strong> /{' '}
                    <strong>Auto-Stretch Fit</strong>—so you can lock vocal lip-sync even when a
                    remix completely replaces the drums!
                  </li>
                  <li>
                    <strong>Real Track Cleaner Vocal Mute:</strong> When <code>A1</code> has stems
                    ready, crossing a <code>&lt;mutevocal&gt;</code> block in Edited preview plays
                    your real VirtualDJ Instrumental stem instead of ducking volume.
                  </li>
                </ul>
              </div>
            )}

            {tab === 'stretch' && (
              <div className="manual-section">
                <h3>Timestretching &amp; BPM Matching</h3>
                <p>
                  When your remix audio has a different BPM than the original music video (or
                  drifts slightly over a verse), Blood Soup uses VirtualDJ&apos;s native{' '}
                  <code>sourcelen=&quot;...&quot; mode=&quot;stretch&quot;</code> format. Stretched
                  video audio automatically preserves vocal pitch while auditioning.
                </p>

                <h4>4 Ways to Timestretch</h4>
                <ul>
                  <li>
                    <strong>1-Click BPM Match:</strong> Select the clip, confirm its{' '}
                    <strong>Clip BPM</strong> in the Inspector (auto-filled from VirtualDJ&apos;s
                    database; use <code>½×</code> or <code>2×</code> for half/double-time fixes),
                    and click <strong>Match</strong>. Sets speed to <code>Track BPM / Clip BPM</code>.
                  </li>
                  <li>
                    <strong>2-Anchor Auto-Stretch Fit:</strong> Click{' '}
                    <strong>Auto-Stretch Fit</strong> in the Inspector. A multi-rate solver
                    (tolerant of ±16% BPM difference) locks both the start and end waveforms against
                    A1 and solves exact <code>sourcepos</code> + <code>sourcelen</code>{' '}
                    automatically.
                  </li>
                  <li>
                    <strong>Visual Rate Stretch Tool (R):</strong> Press <strong>R</strong> (or hold{' '}
                    <strong>Ctrl + Drag</strong> either edge of a clip in Select mode) to drag a
                    clip&apos;s edge and warp its magenta waveform live on the timeline. Hold{' '}
                    <strong>Alt</strong> for free unsnapped precision.
                  </li>
                  <li>
                    <strong>Speed Slider &amp; Beat Presets:</strong> Drag the speed slider
                    (<code>0.25×</code>–<code>2.5×</code>), pick presets (<code>0.5×</code>–
                    <code>2×</code>), or snap length to <code>2b / 4b / 8b / 16b / 32b</code>.
                    Choose <strong>Lock Timeline Len</strong> vs. <strong>Lock Source Len</strong>.
                  </li>
                </ul>

                <p className="manual-note">
                  <strong>Note:</strong> Dragging a clip&apos;s edges in <strong>Select (V)</strong>{' '}
                  mode cleanly <em>trims</em> the clip while preserving its stretch speed—it will
                  never accidentally re-warp your tempo.
                </p>
              </div>
            )}

            {tab === 'vfx' && (
              <div className="manual-section">
                <h3>Video FX Action POIs (VFX Lane)</h3>
                <p>
                  Automate VirtualDJ Video Effects directly on the timeline as paired{' '}
                  <strong>ON → OFF Action POIs</strong> exported into <code>&lt;dbi&gt;</code>.
                </p>

                <ul>
                  <li>
                    <strong>Custom DirectX 11 Plugin Presets:</strong> Includes built-in
                    multi-slider presets and live Program Output preview approximations for{' '}
                    <strong>Boombastic</strong>, <strong>Chromatic</strong>,{' '}
                    <strong>ColorPop</strong>, <strong>Frostbite</strong>,{' '}
                    <strong>HeatWave</strong>, <strong>Pixelize</strong>,{' '}
                    <strong>RetroVision</strong>, and <strong>Soup</strong>.
                  </li>
                  <li>
                    <strong>Automatic Plugins64\VideoEffect Discovery:</strong> On startup, Remix
                    Soup scans VirtualDJ&apos;s <code>Plugins64\VideoEffect</code> (and{' '}
                    <code>Plugins\VideoEffect</code>) folders read-only to discover installed{' '}
                    <code>.dll</code> plugins and parse companion <code>.ini</code>{' '}
                    <code>[autoparams]</code> slider definitions (<code>0..4095</code> →{' '}
                    <code>0..100%</code>). Click the <strong>↻ Refresh</strong> button beside{' '}
                    <strong>+ Add Video FX…</strong> (or right-click the <code>VFX</code> lane →{' '}
                    <strong>Rescan VirtualDJ VFX Plugins</strong>) to reload anytime.
                  </li>
                  <li>
                    <strong>Grouped VFX Dropdowns:</strong> Both the timeline{' '}
                    <strong>+ Add Video FX…</strong> dropdown and Inspector{' '}
                    <strong>Effect Preset</strong> menu group{' '}
                    <strong>Custom / Installed VDJ Plugins</strong> above{' '}
                    <strong>Built-In VirtualDJ FX</strong> (<strong>Colorize</strong>,{' '}
                    <strong>Negative</strong>, <strong>Strobe</strong>, <strong>Blur</strong>,{' '}
                    <strong>Boom Auto</strong>, <strong>Shake</strong>,{' '}
                    <strong>Blur Black Bars</strong>, <strong>Video Rotation</strong>,{' '}
                    <strong>Sepia</strong>, <strong>Solarize</strong>, <strong>Mirror</strong>, or{' '}
                    <strong>Custom FX</strong>).
                  </li>
                  <li>
                    <strong>Live Preview, Multi-Sliders &amp; Round-Trip:</strong> Active FX blocks
                    render live previews in Program Output (<strong>Edited</strong> mode) with{' '}
                    <code>VFX:</code> HUD pills. Adjust all preset/discovered sliders (or click{' '}
                    <strong>+ Slider</strong>), export clean{' '}
                    <code>video_fx_select &apos;fx&apos; &amp; video_fx on/off</code> or{' '}
                    <code>effect_active</code> VDJScript, and rely on automatic omission of colliding{' '}
                    <code>Off</code> POIs on back-to-back spans of the same effect.
                  </li>
                </ul>
              </div>
            )}

            {tab === 'layers' && (
              <div className="manual-section">
                <h3>Multi-Layer Video, VDJ POIs &amp; Track Cleaner</h3>

                <h4>Multi-Layer Video Tracks (V1, V2, V3+)</h4>
                <ul>
                  <li>
                    <strong>Priority &amp; Movement:</strong> Higher tracks cover lower tracks (
                    <code>V3</code> over <code>V2</code> over <code>V1</code>). Click{' '}
                    <strong>+ Layer</strong> to add tracks and drag clips vertically between lanes.
                  </li>
                  <li>
                    <strong>Track Header Toggles:</strong> <strong>Eye</strong> hides/shows video
                    (hidden layers are skipped on export), <strong>Speaker</strong> toggles audio
                    monitoring, <strong>S</strong> solos audio, and <code>Full | Aca | Inst</code>{' '}
                    switches VirtualDJ stems.
                  </li>
                </ul>

                <h4>Full VDJ POIs Inspector (VDJ POIs)</h4>
                <ul>
                  <li>
                    <strong>All POI Types on Load:</strong> Lists every VirtualDJ POI on the track (
                    <code>Cue</code>, <code>Remix</code>, <code>Action</code>, <code>Loop</code>,{' '}
                    <code>Automix</code>, <code>Grid</code>, <code>Load</code>, <code>Skip</code>,
                    etc.) with assigned VirtualDJ color badges, loop beat sizes, and rich hover
                    tooltips.
                  </li>
                  <li>
                    <strong>Type Filter Chips:</strong> Filter chips above the list default to{' '}
                    <strong>All</strong> and let you isolate any POI type present on the track.
                  </li>
                  <li>
                    <strong>Jump &amp; Delete:</strong> Click any row to seek, click its Trash icon
                    to delete it (deleting an Automix POI also removes its pin on the{' '}
                    <code>AM</code> lane), or <strong>Right-Click</strong> a Hot Cue flag on the
                    Timeline ruler. Click <strong>Clear Cues (N)</strong> to delete only{' '}
                    <code>Type=&quot;cue&quot;</code> Hot Cues while keeping Remix Points, Beatgrid,
                    Automix, Loops, and Action POIs (all <kbd>Ctrl+Z</kbd> undoable).
                  </li>
                </ul>

                <h4>
                  <Scissors size={13} className="text-amber" /> Track Cleaner Edits (FX Lane)
                </h4>
                <table className="manual-table">
                  <thead>
                    <tr>
                      <th>Tool</th>
                      <th>XML Tag</th>
                      <th>Behavior</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td><strong>Cut</strong> (Amber)</td>
                      <td><code>&lt;cut&gt;</code></td>
                      <td>Removes section; skips over it in Edited preview &amp; shortens Out duration.</td>
                    </tr>
                    <tr>
                      <td><strong>Mute Vox</strong> (Red)</td>
                      <td><code>&lt;mutevocal&gt;</code></td>
                      <td>Mutes vocal stem in VirtualDJ (plays real VDJ Instrumental stem when available).</td>
                    </tr>
                    <tr>
                      <td><strong>Rev</strong> (Purple)</td>
                      <td><code>&lt;reverse&gt;</code></td>
                      <td>Plays short censor section backwards.</td>
                    </tr>
                    <tr>
                      <td><strong>Loop</strong> (Green)</td>
                      <td><code>&lt;loop loop=&quot;N&quot;&gt;</code></td>
                      <td>Plays section exactly N times (showing 1/N → N/N) then exits cleanly.</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}

            {tab === 'cache' && (
              <div className="manual-section">
                <h3>Video Playback Cache &amp; Loading Bar</h3>
                <p>
                  Blood Soup uses a two-tier caching architecture so rapid beat-synced cuts and
                  deep scrubbing stay buttery smooth.
                </p>

                <ul>
                  <li>
                    <strong>Background Fast-Seek Proxies:</strong> Transcodes project videos with
                    your local FFmpeg into short-GOP (<code>-g 10</code>, zero B-frames,{' '}
                    <code>fastdecode</code>) edit proxies. Your saved <code>.vdjedit</code> files
                    always reference the original full-resolution video paths.
                  </li>
                  <li>
                    <strong>Lookahead A/B Double-Buffered Decks:</strong> Every video layer pre-cues
                    the upcoming clip&apos;s first frame on a hidden standby deck for zero-seek
                    cuts, paired with gentle playback-rate micro-drift sync instead of mid-clip
                    stutters.
                  </li>
                  <li>
                    <strong>Cache Manager &amp; Render Bar:</strong> Click the{' '}
                    <strong>Cache</strong> pill in the top bar to pick quality (<code>540p</code> /{' '}
                    <code>720p</code> / <code>1080p</code>), toggle Auto-Cache / Proxy Playback, or
                    clear disk cache. The 3 px strip along the timeline ruler shows{' '}
                    <strong>Green</strong> (cached), <strong>Cyan</strong> (caching), or{' '}
                    <strong>Amber</strong> (raw source).
                  </li>
                  <li>
                    <strong>Project Loading Bar:</strong> Tracks opening, waveform decoding, and
                    proxy caching right below the top bar and auto-hides once 100% ready.
                  </li>
                </ul>
              </div>
            )}

            {tab === 'shortcuts' && (
              <div className="manual-section">
                <h3>Keyboard, Clipboard &amp; Mouse Shortcuts</h3>
                <p className="manual-note">
                  <strong>Timeline Right-Click Context Menus:</strong> Right-click any video clip,
                  Video FX block, Track Cleaner edit, Song Map section, Automix pin, Lyric pill, or empty
                  timeline lane for viewport-clamped Dark/Light actions (Cut, Copy, Paste Here,
                  Duplicate Next, Split Here, Auto-Align, Reset Speed, Mute Vocals, and lane-specific
                  quick inserts including VFX plugin rescan, Lyric shift/sync/save, and all 8
                  Automix points). Right-clicking a ruler Hot Cue flag still deletes that cue
                  directly.
                </p>
                <table className="manual-table">
                  <thead>
                    <tr>
                      <th>Shortcut</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr><td><kbd>Space</kbd></td><td>Play / Pause</td></tr>
                    <tr><td><kbd>←</kbd> / <kbd>→</kbd></td><td>Step backward / forward 1 beat</td></tr>
                    <tr><td><kbd>Shift</kbd> + <kbd>←</kbd> / <kbd>→</kbd></td><td>Step backward / forward 4 beats (1 bar)</td></tr>
                    <tr><td><kbd>Home</kbd></td><td>Jump playhead to 00:00.000</td></tr>
                    <tr><td><kbd>V</kbd></td><td>Select / Move / Speed-Preserving Trim tool</td></tr>
                    <tr><td><kbd>B</kbd></td><td>Ripple Edit tool (trim, move, duplicate, or delete shifting downstream clips)</td></tr>
                    <tr><td><kbd>Y</kbd></td><td>Slip Sync tool (slide clip waveform in place)</td></tr>
                    <tr><td><kbd>R</kbd></td><td>Rate Stretch tool (stretch clip edge &amp; waveform)</td></tr>
                    <tr><td><kbd>C</kbd></td><td>Razor Split tool (click clip, lyric line, or phase to slice)</td></tr>
                    <tr><td><kbd>S</kbd></td><td>Split clip(s) at playhead</td></tr>
                    <tr><td><kbd>Ctrl</kbd> + <kbd>C</kbd></td><td>Copy selected timeline item</td></tr>
                    <tr><td><kbd>Ctrl</kbd> + <kbd>X</kbd></td><td>Cut selected item (<kbd>Shift</kbd>+<kbd>Ctrl</kbd>+<kbd>X</kbd> Ripple Cuts video clip)</td></tr>
                    <tr><td><kbd>Ctrl</kbd> + <kbd>V</kbd></td><td>Paste copied/cut item at playhead</td></tr>
                    <tr><td><kbd>Ctrl</kbd> + <kbd>D</kbd></td><td>Duplicate selected item next (Ripple-aware on video clips)</td></tr>
                    <tr><td><kbd>Shift</kbd> + Drag Clip</td><td>Quick Slip Sync while in Select or Ripple tool</td></tr>
                    <tr><td><kbd>Ctrl</kbd> + Drag Edge</td><td>Quick Rate Stretch while in Select tool</td></tr>
                    <tr><td><kbd>Alt</kbd> + Drag</td><td>Temporarily bypass magnetic beat/edge snap</td></tr>
                    <tr><td><kbd>Ctrl</kbd> + Mouse Wheel / <kbd>+</kbd> / <kbd>-</kbd></td><td>Playhead-anchored Timeline Zoom</td></tr>
                    <tr><td><kbd>Delete</kbd> / <kbd>Backspace</kbd></td><td>Delete selected item (Ripple Deletes when Ripple tool is active)</td></tr>
                    <tr><td><kbd>Shift</kbd> + <kbd>Delete</kbd> / <kbd>Backspace</kbd></td><td>Ripple Delete selected video clip from any tool</td></tr>
                    <tr><td>Right-Click Item / Empty Lane</td><td>Open timeline context menu (clip actions &amp; quick inserts)</td></tr>
                    <tr><td>Right-Click Ruler Cue Flag</td><td>Delete that VirtualDJ Hot Cue</td></tr>
                    <tr><td>Double-Click Lyric Pill / Lane / AM Pin</td><td>Edit lyric inline / add lyric or Automix POI / seek to Automix pin</td></tr>
                    <tr><td><kbd>Shift</kbd> + Click / Right-Click Lyric Word</td><td>Drop precision <code>&lt;mutevocal&gt;</code> edit on that word</td></tr>
                    <tr><td>Double-Click Panel Splitter</td><td>Reset panel width or timeline height to default</td></tr>
                    <tr><td><kbd>Ctrl</kbd> + <kbd>Z</kbd> / <kbd>Y</kbd> (or <kbd>Ctrl+Shift+Z</kbd>)</td><td>Undo / Redo (up to 80 steps)</td></tr>
                    <tr><td><kbd>Ctrl</kbd> + <kbd>N</kbd> / <kbd>O</kbd></td><td>New / Open <code>.vdjedit</code></td></tr>
                    <tr><td><kbd>Ctrl</kbd> + <kbd>S</kbd> / <kbd>Shift+S</kbd></td><td>Save / Save As <code>.vdjedit</code></td></tr>
                    <tr><td><kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>S</kbd></td><td>Save v2 (auto-incremented fresh file for VirtualDJ import)</td></tr>
                    <tr><td><kbd>F11</kbd></td><td>Toggle Borderless Fullscreen</td></tr>
                    <tr><td><kbd>F1</kbd> / <kbd>Esc</kbd></td><td>Toggle User Manual / Close active modal</td></tr>
                  </tbody>
                </table>
              </div>
            )}

            {tab === 'tips' && (
              <div className="manual-section">
                <h3>Troubleshooting &amp; Pro Tips</h3>
                <ul>
                  <li>
                    <strong>Not hearing video clip audio?</strong> Verify the layer&apos;s{' '}
                    <strong>Speaker icon</strong> is pink (unmuted) AND the{' '}
                    <strong>A1 ↔ VID</strong> slider in the transport bar is moved right of{' '}
                    <code>0</code>. Mute the layer or drag the slider back to <code>A1</code> when
                    done syncing.
                  </li>
                  <li>
                    <strong>Updated Song Maps, Automix POIs, or VFX POIs not showing in VirtualDJ?</strong>{' '}
                    VirtualDJ caches previously scanned <code>.vdjedit</code> files in memory. Use{' '}
                    <strong>Save v2 (Ctrl+Alt+S)</strong> for a fresh filename, or save while
                    VirtualDJ is closed and reopen VirtualDJ to ingest the updated{' '}
                    <code>&lt;dbi&gt;</code> block cleanly.
                  </li>
                  <li>
                    <strong>Lyric edits saved as a draft while VirtualDJ is open?</strong> Blood Soup
                    never drops an auto-sidecar <code>.lrc</code> next to your <code>.vdjedit</code>{' '}
                    (which would trigger Karaoke mode instead of Video). Drafts stay safely in{' '}
                    <code>%APPDATA%\vdj-video-nle\lyric-drafts\</code>—simply close VirtualDJ and
                    click <strong>Sync to VDJ</strong> to write them into <code>extra.db</code> with
                    an automatic backup.
                  </li>
                  <li>
                    <strong>No lyrics showing for a track?</strong> Analyze the track&apos;s lyrics
                    once inside VirtualDJ (to populate <code>extra.db</code>), or double-click the{' '}
                    <code>LY</code> lane to start adding synced lines manually.
                  </li>
                  <li>
                    <strong>Newly installed custom VFX plugin not appearing?</strong> Click the{' '}
                    <strong>↻ Refresh</strong> button next to <strong>+ Add Video FX…</strong> (or
                    right-click the <code>VFX</code> lane →{' '}
                    <strong>Rescan VirtualDJ VFX Plugins</strong>) to re-read{' '}
                    <code>Plugins64\VideoEffect\*.dll</code> and companion <code>.ini</code> files.
                  </li>
                  <li>
                    <strong><code>.vdjcache</code> base source files:</strong> VirtualDJ cache files
                    cannot be decoded directly for waveform preview. Click <strong>Relink</strong>{' '}
                    under <code>BASE TRACK</code> to point to the original <code>.mp3</code> or{' '}
                    <code>.mp4</code>.
                  </li>
                  <li>
                    <strong>Auto-Align / Auto-Stretch Fit didn&apos;t lock:</strong> Wait for
                    waveforms to finish decoding, try switching tracks to <strong>Aca</strong> (or{' '}
                    <strong>Inst</strong>) if the remix changed the beat/vocals, or click{' '}
                    <strong>Match BPM</strong> before running <strong>Auto-Stretch Fit</strong>.
                  </li>
                </ul>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
