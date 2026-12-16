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
  { id: 'phases', label: 'Song Phases', icon: <Flag size={13} /> },
  { id: 'lyrics', label: 'VDJ Lyrics', icon: <MessageSquareText size={13} /> },
  { id: 'stems', label: 'VirtualDJ Stems', icon: <Mic2 size={13} /> },
  { id: 'stretch', label: 'Timestretching', icon: <Gauge size={13} /> },
  { id: 'vfx', label: 'Video FX POIs', icon: <Wand2 size={13} /> },
  { id: 'layers', label: 'Layers, Cues & FX', icon: <Layers size={13} /> },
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
            <span>Remix Soup — User Manual</span>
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
                <h3>Getting Started with Remix Soup</h3>
                <p>
                  <strong>Remix Soup</strong> builds and edits non-destructive{' '}
                  <code>.vdjedit</code> files compatible with VirtualDJ—combining multi-layer
                  remix video editing, Ripple editing, dual-waveform alignment, per-track VirtualDJ{' '}
                  <code>.vdjstems</code>, Song Phases (<code>Type=&quot;remix&quot;</code> POIs),
                  VirtualDJ <code>extra.db</code> synced lyrics, timestretching, multi-slider Video
                  FX Action POIs, fast-seek proxy caching, and Track Cleaner edits.
                </p>

                <h4>1. Workspace Controls, Theme &amp; Library</h4>
                <ul>
                  <li>
                    <strong>VDJ Library (Open, Rename &amp; Delete):</strong> Click{' '}
                    <strong>VDJ Library</strong> in the top bar to open cached{' '}
                    <code>.vdjedit</code> files instantly. Click the <strong>Pencil</strong> icon on
                    any row to rename a file inline (syncs <code>&lt;dbi FilePath&gt;</code>{' '}
                    automatically), or click the <strong>Trash</strong> icon for a 2-step
                    confirmation to move it safely to the Windows Recycle Bin.
                  </li>
                  <li>
                    <strong>Resizable Panels &amp; Themes:</strong> Drag the grip handles between{' '}
                    <strong>Media Pool</strong>, <strong>Monitor</strong>,{' '}
                    <strong>Inspector</strong>, and <strong>Timeline</strong> to resize any pane
                    (double-click any handle to reset; sizes persist automatically). Toggle{' '}
                    <strong>Dark / Light Mode</strong> via the Sun/Moon button in the top-right bar.
                  </li>
                  <li>
                    <strong>New Project:</strong> Click <strong>Browse</strong> under{' '}
                    <code>BASE TRACK</code> in the Media Pool to pick your remix audio/video file.
                    BPM, beatgrid phase, tags, color-coded Hot Cues, VirtualDJ lyrics, and companion{' '}
                    <code>.vdjstems</code> load automatically.
                  </li>
                </ul>

                <h4>2. Saving, Save v2 &amp; Metadata Copy</h4>
                <ul>
                  <li>
                    <strong>Save (Ctrl+S) / Save As (Ctrl+Shift+S) / Save v2 (Ctrl+Alt+S):</strong>{' '}
                    Writes atomic UTF-8 <code>.vdjedit</code> XML with exact{' '}
                    <code>sourcesize</code>, <code>FileSize</code>, and fresh{' '}
                    <code>LastModified</code> timestamps. Use <strong>Save v2</strong> to save an
                    auto-incremented fresh filename so VirtualDJ imports updated Remix Points and
                    Action POIs cleanly.
                  </li>
                  <li>
                    <strong>Multi-Layer Flattening:</strong> Stacked visible video layers flatten
                    automatically into VirtualDJ&apos;s non-overlapping <code>&lt;video&gt;</code>{' '}
                    timeline on export while preserving un-flattened layers in an XML comment.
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
                <h3>Song Phases (VirtualDJ Remix Points)</h3>
                <p>
                  Use the Algoriddim djay-style <strong>PH Song Phases</strong> lane to map your
                  song structure and export color-coded <code>Type=&quot;remix&quot;</code> POIs
                  into VirtualDJ.
                </p>

                <ul>
                  <li>
                    <strong>Auto Phases:</strong> Click <strong>Auto Phases</strong> to analyze
                    beatgrid bars (and vocal stem energy when loaded) into color-coded{' '}
                    <strong>Intro</strong>, <strong>Verse</strong>, <strong>Build</strong>,{' '}
                    <strong>Chorus</strong>, <strong>Drop</strong>, <strong>Breakdown</strong>,{' '}
                    <strong>Bridge</strong>, and <strong>Outro</strong> sections matching
                    VirtualDJ&apos;s ARGB palette.
                  </li>
                  <li>
                    <strong>Track Cleaner Cut-Aware:</strong> Auto-detection skips removed{' '}
                    <code>&lt;cut&gt;</code> sections and places phase boundaries where audio
                    resumes, so 100% of phases survive export and round-trip cleanly around cuts.
                  </li>
                  <li>
                    <strong>Manual Editing:</strong> Add phases at the playhead via the{' '}
                    <code>+ Phase</code> dropdown, drag dividers along the beatgrid, slice with{' '}
                    <strong>Razor (C)</strong>, or rename/recolor in the Inspector.
                  </li>
                  <li>
                    <strong>Keep Hot Cues / Clear Hot Cues:</strong> By default (
                    <strong>Keep Hot Cues</strong>), saving clears only old{' '}
                    <code>Type=&quot;remix&quot;</code> POIs (like <code>Break 1</code>) before
                    writing your Song Phases while preserving all Hot Cues. Toggle to{' '}
                    <strong>Clear Hot Cues</strong> if you also want to clear Hot Cues on save.
                  </li>
                </ul>
              </div>
            )}

            {tab === 'lyrics' && (
              <div className="manual-section">
                <h3>VirtualDJ Synced Lyrics (extra.db &amp; .lrc)</h3>
                <p>
                  Remix Soup automatically loads your existing word-by-word synced lyrics from
                  VirtualDJ&apos;s local <code>extra.db</code> databases in strict read-only mode
                  (matched by <code>AudioSig</code>, with sidecar <code>.lrc</code> fallback).
                </p>

                <ul>
                  <li>
                    <strong>Live Karaoke Preview Overlay:</strong> Toggle <strong>Lyrics ON</strong>{' '}
                    in the Monitor header to display live word-by-word karaoke highlighting over
                    Program Output. Words covered by <code>&lt;mutevocal&gt;</code> edits appear
                    struck through in Edited preview.
                  </li>
                  <li>
                    <strong>Searchable Lyrics Tab:</strong> Switch to the <strong>Lyrics</strong>{' '}
                    tab next to Program Output &amp; Source Trimmer to search lyrics, follow
                    playback with auto-scroll, and click any word to seek right to it.
                  </li>
                  <li>
                    <strong>1-Click Vocal Censoring:</strong> <strong>Shift + Click</strong> or{' '}
                    <strong>Right-Click</strong> any word—or click <strong>Mute Explicit</strong> in
                    the Lyrics toolbar—to drop precision <code>&lt;mutevocal&gt;</code> Track
                    Cleaner edits over explicit words at the exact millisecond.
                  </li>
                  <li>
                    <strong>Timeline LY Lane:</strong> Timed lyric phrase pills sit right above the{' '}
                    <code>A1</code> waveform for effortless video lip-sync alignment. Click any pill
                    to seek, or right-click to mute vocals across that line.
                  </li>
                </ul>
              </div>
            )}

            {tab === 'stems' && (
              <div className="manual-section">
                <h3>Per-Track VirtualDJ Stems (.vdjstems)</h3>
                <p>
                  Remix Soup automatically loads your <strong>existing</strong> VirtualDJ{' '}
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
                  drifts slightly over a verse), Remix Soup uses VirtualDJ&apos;s native{' '}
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
                  Automate VirtualDJ Video Effects as paired <strong>ON → OFF Action POIs</strong>{' '}
                  exported directly into <code>&lt;dbi&gt;</code>.
                </p>

                <ul>
                  <li>
                    <strong>Unified VFX POI Dropdown:</strong> Pick any effect from{' '}
                    <strong>+ Add Video FX…</strong> in the timeline toolbar—including{' '}
                    <strong>Colorize</strong>, <strong>Negative</strong>, <strong>Strobe</strong>,{' '}
                    <strong>Blur</strong>, <strong>Boom Auto</strong>, <strong>Shake</strong>,{' '}
                    <strong>Blur Black Bars</strong>, <strong>Video Rotation</strong>,{' '}
                    <strong>Sepia</strong>, <strong>Solarize</strong>, <strong>Mirror</strong>, or{' '}
                    <strong>Custom FX</strong>—to drop an ON→OFF span at the playhead.
                  </li>
                  <li>
                    <strong>Live Program Preview:</strong> Active FX blocks render real-time visual
                    previews in Program Output (when <strong>Edited</strong> preview is active) plus{' '}
                    <code>VFX:</code> HUD pills.
                  </li>
                  <li>
                    <strong>VDJScript Format &amp; Multi-Sliders:</strong> In the Inspector, pick{' '}
                    <code>video_fx_select &apos;fx&apos; &amp; video_fx on/off</code> (Default),{' '}
                    <code>effect_active &apos;fx&apos; on/off</code>, or{' '}
                    <strong>Custom ON/OFF VDJScript</strong>, and adjust full multi-slider
                    parameters (e.g. Colorize&apos;s Color, Strength, Saturation, Speed &amp;
                    Brightness) or click <strong>+ Slider</strong> for custom VirtualDJ plugins.
                  </li>
                  <li>
                    <strong>Clean Round-Trip:</strong> Consecutive spans of the same effect omit
                    colliding <code>Off</code> POIs automatically, and reopening a saved{' '}
                    <code>.vdjedit</code> re-pairs ON/OFF Action POIs with zero duplicates.
                  </li>
                </ul>
              </div>
            )}

            {tab === 'layers' && (
              <div className="manual-section">
                <h3>Multi-Layer Video, Hot Cues &amp; Track Cleaner</h3>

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
                  <li>
                    <strong>Color-Coded VDJ Hot Cues:</strong> Every Hot Cue in the Inspector and on
                    the Timeline ruler displays its exact assigned VirtualDJ color. Delete any
                    individual cue via its Trash icon in the Inspector or by{' '}
                    <strong>Right-Clicking</strong> its flag on the ruler, or click{' '}
                    <strong>Clear (N)</strong> to delete all Hot Cues while keeping Remix Points,
                    Beatgrid, and Action POIs (<code>Ctrl + Z</code> undoable).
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
                  Remix Soup uses a two-tier caching architecture so rapid beat-synced cuts and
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
                <h3>Keyboard &amp; Mouse Shortcuts</h3>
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
                    <tr><td><kbd>C</kbd></td><td>Razor Split tool (click clip or phase to slice)</td></tr>
                    <tr><td><kbd>S</kbd></td><td>Split clip(s) at playhead</td></tr>
                    <tr><td><kbd>Shift</kbd> + Drag Clip</td><td>Quick Slip Sync while in Select or Ripple tool</td></tr>
                    <tr><td><kbd>Ctrl</kbd> + Drag Edge</td><td>Quick Rate Stretch while in Select tool</td></tr>
                    <tr><td><kbd>Alt</kbd> + Drag</td><td>Temporarily bypass magnetic beat/edge snap</td></tr>
                    <tr><td><kbd>Ctrl</kbd> + Mouse Wheel / <kbd>+</kbd> / <kbd>-</kbd></td><td>Playhead-anchored Timeline Zoom</td></tr>
                    <tr><td><kbd>Delete</kbd> / <kbd>Backspace</kbd></td><td>Delete selected item (Ripple Deletes when Ripple tool is active)</td></tr>
                    <tr><td><kbd>Shift</kbd> + <kbd>Delete</kbd> / <kbd>Backspace</kbd></td><td>Ripple Delete selected video clip from any tool</td></tr>
                    <tr><td>Right-Click Ruler Cue Flag</td><td>Delete that VirtualDJ Hot Cue</td></tr>
                    <tr><td><kbd>Shift</kbd> + Click / Right-Click Lyric Word</td><td>Drop precision <code>&lt;mutevocal&gt;</code> edit on that word</td></tr>
                    <tr><td>Double-Click Panel Splitter</td><td>Reset panel width or timeline height to default</td></tr>
                    <tr><td><kbd>Ctrl</kbd> + <kbd>Z</kbd> / <kbd>Y</kbd></td><td>Undo / Redo (up to 80 steps)</td></tr>
                    <tr><td><kbd>Ctrl</kbd> + <kbd>O</kbd> / <kbd>S</kbd> / <kbd>Shift+S</kbd></td><td>Open / Save / Save As <code>.vdjedit</code></td></tr>
                    <tr><td><kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>S</kbd></td><td>Save v2 (auto-incremented fresh file for VirtualDJ import)</td></tr>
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
                    <strong>Updated Song Phases or VFX POIs not showing in VirtualDJ?</strong>{' '}
                    VirtualDJ caches previously scanned <code>.vdjedit</code> files in memory. Use{' '}
                    <strong>Save v2 (Ctrl+Alt+S)</strong> for a fresh filename, or save while
                    VirtualDJ is closed and reopen VirtualDJ to ingest the updated{' '}
                    <code>&lt;dbi&gt;</code> block cleanly.
                  </li>
                  <li>
                    <strong>No lyrics showing for a track?</strong> Analyze the track&apos;s lyrics
                    once inside VirtualDJ (which writes to <code>extra.db</code>) or place a
                    sidecar <code>.lrc</code> file next to the song, then reopen it in Remix Soup.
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
