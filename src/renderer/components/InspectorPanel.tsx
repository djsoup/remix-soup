import React, { useEffect, useState } from 'react';
import {
  Copy,
  Film,
  Flag,
  Gauge,
  Layers,
  Link2,
  Mic2,
  Music2,
  Repeat,
  RotateCcw,
  Scissors,
  Sliders,
  Sparkles,
  Trash2,
  VolumeX,
  Wand2,
} from 'lucide-react';
import type {
  AudioEditClip,
  AudioEditKind,
  SelectionTarget,
  SongPhaseKind,
  SongPhaseMarker,
  StemBundleEntry,
  StemMode,
  VdjCuePoint,
  VdjFxScriptSyntax,
  VdjTrackMeta,
  VideoEditClip,
  VideoFxActionClip,
  VideoFxPresetId,
  VideoLayerState,
} from '../../shared/types';
import { formatTimecode, getClipPlaybackRate } from '../../shared/timelineMath';
import {
  buildVdjFxActionStrings,
  formatVdjSliderDisplay,
  getDefaultSlidersForPreset,
  getEffectiveFxSliders,
  getVideoFxPreset,
  VIDEO_FX_PRESETS,
} from '../../shared/videoFx';
import {
  getContrastTextColor,
  getSongPhasePreset,
  hexToVdjArgb,
  resolveVdjCueColor,
  SONG_PHASE_PRESETS,
} from '../../shared/songPhases';
import { formatVdjNumber } from '../../shared/vdjedit';

interface InspectorPanelProps {
  selection: SelectionTarget;
  videoClips: VideoEditClip[];
  videoFxClips: VideoFxActionClip[];
  songPhases: SongPhaseMarker[];
  videoLayers: VideoLayerState[];
  audioEdits: AudioEditClip[];
  meta: VdjTrackMeta;
  trackBpm: number;
  selectedClipSourceBpm?: number;
  selectedClipStemBundle?: StemBundleEntry;
  selectedLayerStemMode: StemMode;
  beatDuration: number;
  phase: number;
  canAutoAlign: boolean;
  onChangeLayerStemMode: (layerIdx: number, mode: StemMode) => void;
  onLinkClipStems: (sourcePath: string) => void;
  onAutoAlignVideoClip: (id: string) => void;
  onAutoStretchFitVideoClip: (id: string) => void;
  onApplyVideoSpeed: (
    id: string,
    rate: number,
    anchor: 'timeline' | 'source'
  ) => void;
  onNudgeVideoSourcePos: (id: string, deltaSec: number) => void;
  onUpdateVideoClip: (id: string, patch: Partial<VideoEditClip>) => void;
  onDeleteVideoClip: (id: string) => void;
  onDuplicateVideoNext: (id: string) => void;
  onUpdateVideoFx: (id: string, patch: Partial<VideoFxActionClip>) => void;
  onDeleteVideoFx: (id: string) => void;
  onDuplicateVideoFxNext: (id: string) => void;
  onUpdateSongPhase: (id: string, patch: Partial<SongPhaseMarker>) => void;
  onDeleteSongPhase: (id: string) => void;
  onUpdateAudioEdit: (id: string, patch: Partial<AudioEditClip>) => void;
  onDeleteAudioEdit: (id: string) => void;
  onChangePhase: (phase: number) => void;
  onJumpToTime: (time: number) => void;
  onDeleteCue: (cue: VdjCuePoint) => void;
  onClearAllHotCues: () => void;
}

const AUDIO_KINDS: { kind: AudioEditKind; label: string; icon: React.ReactNode }[] = [
  { kind: 'cut', label: 'Remove / Cut', icon: <Scissors size={12} /> },
  { kind: 'mutevocal', label: 'Mute Vocal', icon: <VolumeX size={12} /> },
  { kind: 'reverse', label: 'Reverse Censor', icon: <RotateCcw size={12} /> },
  { kind: 'loop', label: 'Stretch / Loop', icon: <Repeat size={12} /> },
];

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  selection,
  videoClips,
  videoFxClips,
  songPhases,
  videoLayers,
  audioEdits,
  meta,
  trackBpm,
  selectedClipSourceBpm,
  selectedClipStemBundle,
  selectedLayerStemMode,
  beatDuration,
  phase,
  canAutoAlign,
  onChangeLayerStemMode,
  onLinkClipStems,
  onAutoAlignVideoClip,
  onAutoStretchFitVideoClip,
  onApplyVideoSpeed,
  onNudgeVideoSourcePos,
  onUpdateVideoClip,
  onDeleteVideoClip,
  onDuplicateVideoNext,
  onUpdateVideoFx,
  onDeleteVideoFx,
  onDuplicateVideoFxNext,
  onUpdateSongPhase,
  onDeleteSongPhase,
  onUpdateAudioEdit,
  onDeleteAudioEdit,
  onChangePhase,
  onJumpToTime,
  onDeleteCue,
  onClearAllHotCues,
}) => {
  const selectedVideo =
    selection?.kind === 'video'
      ? videoClips.find((c) => c.id === selection.id) ?? null
      : null;

  const [speedAnchor, setSpeedAnchor] = useState<'timeline' | 'source'>('timeline');
  const [clipBpmInput, setClipBpmInput] = useState<string>('');

  useEffect(() => {
    if (selectedClipSourceBpm && selectedClipSourceBpm > 0) {
      setClipBpmInput(selectedClipSourceBpm.toFixed(2));
    } else if (selectedVideo && trackBpm > 0) {
      const implied = trackBpm / getClipPlaybackRate(selectedVideo);
      setClipBpmInput(implied.toFixed(2));
    }
  }, [selectedVideo?.id, selectedClipSourceBpm, trackBpm]);

  const currentSpeed = selectedVideo ? getClipPlaybackRate(selectedVideo) : 1;

  const selectedAudio =
    selection?.kind === 'audio'
      ? audioEdits.find((e) => e.id === selection.id) ?? null
      : null;

  const selectedVfx =
    selection?.kind === 'vfx'
      ? videoFxClips.find((f) => f.id === selection.id) ?? null
      : null;

  const selectedPhase =
    selection?.kind === 'phase'
      ? songPhases.find((p) => p.id === selection.id) ?? null
      : null;

  const hotCues = meta.cues.filter(
    (c) => c.type === 'cue' || c.type === 'remix' || c.type === 'action'
  );
  const pureHotCueCount = meta.cues.filter(
    (c) => (c.type || 'cue').toLowerCase() === 'cue'
  ).length;

  return (
    <aside className="panel inspector-panel">
      <div className="panel-header">
        <span className="panel-title">
          <Sliders size={13} /> Inspector
        </span>
      </div>

      <div className="inspector-body">
        {selectedVideo && (
          <div className="insp-section">
            <div className="insp-heading">
              <Film size={14} className="text-purple" />
              <span>Video Clip (V{(selectedVideo.layer ?? 0) + 1})</span>
              <span className="badge-speed">
                {getClipPlaybackRate(selectedVideo).toFixed(2)}×
              </span>
            </div>

            <div className="insp-file" title={selectedVideo.source}>
              {selectedVideo.source.split(/[\\/]/).pop()}
            </div>

            {/* Audio Waveform Alignment Toolkit */}
            <div className="sync-card">
              <div className="sync-card-title">
                <Sparkles size={12} className="text-magenta" />
                <span>Audio Waveform Sync</span>
              </div>
              <div className="sync-btn-pair">
                <button
                  className="btn btn-xs btn-magenta"
                  disabled={!canAutoAlign}
                  onClick={() => onAutoAlignVideoClip(selectedVideo.id)}
                  title="Snap sourcepos start to match Base Audio A1 (keeps current speed)"
                >
                  <Sparkles size={11} />
                  <span>Align Start</span>
                </button>
                <button
                  className="btn btn-xs btn-stretch-active"
                  disabled={!canAutoAlign}
                  onClick={() => onAutoStretchFitVideoClip(selectedVideo.id)}
                  title="2-Anchor Auto-Stretch: Locks START and END waveforms to A1 and automatically computes the exact timestretch speed!"
                >
                  <Gauge size={11} />
                  <span>Auto-Stretch Fit</span>
                </button>
              </div>

              <div className="insp-label">Fine Slip Source In (Nudge Sync)</div>
              <div className="nudge-row">
                <button
                  className="btn btn-xs btn-ghost"
                  onClick={() => onNudgeVideoSourcePos(selectedVideo.id, -0.1)}
                  title="Slip source earlier by 100ms"
                >
                  -100ms
                </button>
                <button
                  className="btn btn-xs btn-ghost"
                  onClick={() => onNudgeVideoSourcePos(selectedVideo.id, -0.01)}
                  title="Slip source earlier by 10ms"
                >
                  -10ms
                </button>
                <button
                  className="btn btn-xs btn-ghost"
                  onClick={() => onNudgeVideoSourcePos(selectedVideo.id, 0.01)}
                  title="Slip source later by 10ms"
                >
                  +10ms
                </button>
                <button
                  className="btn btn-xs btn-ghost"
                  onClick={() => onNudgeVideoSourcePos(selectedVideo.id, 0.1)}
                  title="Slip source later by 100ms"
                >
                  +100ms
                </button>
              </div>
              <div className="sync-tip">
                <strong>Shift+Drag</strong> clip to slip sync • <strong>R</strong> (or <strong>Ctrl+Edge</strong>) to rate-stretch live!
              </div>

              {/* VirtualDJ Stems for Selected Clip's Track */}
              <div className="clip-stems-box">
                <div className="clip-stems-head">
                  <span className="insp-label">
                    V{(selectedVideo.layer ?? 0) + 1} Track Stems
                  </span>
                  {selectedClipStemBundle?.status === 'ready' ? (
                    <span className="pill-stems-ok">
                      {selectedClipStemBundle.availableTracks.length} stems ready
                    </span>
                  ) : (
                    <button
                      className="btn btn-xs btn-ghost"
                      onClick={() => onLinkClipStems(selectedVideo.source)}
                      title="Link a VirtualDJ .vdjstems file for this video clip"
                    >
                      <Link2 size={11} /> Link .vdjstems
                    </button>
                  )}
                </div>
                {selectedClipStemBundle?.status === 'ready' && (
                  <div className="segmented segmented-3">
                    <button
                      className={selectedLayerStemMode === 'full' ? 'active' : ''}
                      onClick={() =>
                        onChangeLayerStemMode(selectedVideo.layer ?? 0, 'full')
                      }
                    >
                      Full
                    </button>
                    <button
                      className={selectedLayerStemMode === 'acapella' ? 'active' : ''}
                      onClick={() =>
                        onChangeLayerStemMode(selectedVideo.layer ?? 0, 'acapella')
                      }
                    >
                      <Mic2 size={10} /> Acapella
                    </button>
                    <button
                      className={selectedLayerStemMode === 'instrumental' ? 'active' : ''}
                      onClick={() =>
                        onChangeLayerStemMode(selectedVideo.layer ?? 0, 'instrumental')
                      }
                    >
                      <Music2 size={10} /> Inst
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Timestretch & BPM Match Toolkit */}
            <div className="stretch-card">
              <div className="stretch-card-title">
                <Gauge size={12} className="text-indigo" />
                <span>Timestretch &amp; Tempo Match</span>
                <span className="stretch-pct">
                  {Math.round(currentSpeed * 100)}%
                </span>
              </div>

              <div className="speed-slider-row">
                <input
                  type="range"
                  className="speed-slider"
                  min={0.25}
                  max={2.5}
                  step={0.005}
                  value={Math.min(2.5, Math.max(0.25, currentSpeed))}
                  onChange={(e) =>
                    onApplyVideoSpeed(
                      selectedVideo.id,
                      parseFloat(e.target.value),
                      speedAnchor
                    )
                  }
                />
                <input
                  type="number"
                  className="speed-num-input"
                  min={0.1}
                  max={8}
                  step={0.01}
                  value={Number(currentSpeed.toFixed(3))}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (Number.isFinite(v) && v >= 0.1 && v <= 8) {
                      onApplyVideoSpeed(selectedVideo.id, v, speedAnchor);
                    }
                  }}
                />
              </div>

              <div className="beat-preset-row">
                {[0.5, 0.75, 1.0, 1.25, 1.5, 2.0].map((r) => (
                  <button
                    key={r}
                    className={`btn btn-xs ${Math.abs(currentSpeed - r) < 0.005 ? 'btn-stretch-active' : 'btn-ghost'}`}
                    onClick={() => onApplyVideoSpeed(selectedVideo.id, r, speedAnchor)}
                  >
                    {r}×
                  </button>
                ))}
              </div>

              <div className="segmented">
                <button
                  className={speedAnchor === 'timeline' ? 'active' : ''}
                  onClick={() => setSpeedAnchor('timeline')}
                  title="Keep timeline clip duration fixed; adjust source length"
                >
                  Lock Timeline Len
                </button>
                <button
                  className={speedAnchor === 'source' ? 'active' : ''}
                  onClick={() => setSpeedAnchor('source')}
                  title="Keep source footage fixed; stretch/compress timeline length"
                >
                  Lock Source Len
                </button>
              </div>

              {/* BPM Match: Match Video Clip Original BPM -> Track BPM */}
              <div className="bpm-match-box">
                <div className="insp-label">
                  Match Clip BPM → Track ({trackBpm.toFixed(2)} BPM)
                </div>
                <div className="bpm-match-row">
                  <input
                    type="number"
                    className="bpm-clip-input"
                    step={0.1}
                    min={30}
                    max={300}
                    value={clipBpmInput}
                    onChange={(e) => setClipBpmInput(e.target.value)}
                    placeholder="Clip BPM"
                    title="Original BPM of the video clip (auto-loaded from VirtualDJ database if analyzed)"
                  />
                  <button
                    className="btn btn-xs btn-ghost"
                    onClick={() => {
                      const v = parseFloat(clipBpmInput);
                      if (Number.isFinite(v) && v > 0) setClipBpmInput((v / 2).toFixed(2));
                    }}
                    title="Halve clip BPM (fix double-time detection)"
                  >
                    ½×
                  </button>
                  <button
                    className="btn btn-xs btn-ghost"
                    onClick={() => {
                      const v = parseFloat(clipBpmInput);
                      if (Number.isFinite(v) && v > 0) setClipBpmInput((v * 2).toFixed(2));
                    }}
                    title="Double clip BPM (fix half-time detection)"
                  >
                    2×
                  </button>
                  <button
                    className="btn btn-xs btn-primary"
                    onClick={() => {
                      const v = parseFloat(clipBpmInput);
                      if (Number.isFinite(v) && v > 0 && trackBpm > 0) {
                        // Video must play at (trackBpm / clipBpm) to match track tempo!
                        onApplyVideoSpeed(selectedVideo.id, trackBpm / v, speedAnchor);
                      }
                    }}
                    title="Stretch video speed = Track BPM / Clip BPM so beats stay locked!"
                  >
                    Match
                  </button>
                </div>
              </div>
            </div>

            {/* Layer Picker */}
            <label className="insp-field">
              <span className="inline-flex-label">
                <Layers size={11} /> Video Layer
              </span>
              <select
                className="snap-select"
                value={selectedVideo.layer ?? 0}
                onChange={(e) =>
                  onUpdateVideoClip(selectedVideo.id, { layer: Number(e.target.value) })
                }
              >
                {videoLayers.map((l) => (
                  <option key={l.index} value={l.index}>
                    V{l.index + 1} — {l.name}
                  </option>
                ))}
              </select>
            </label>

            <div className="insp-grid">
              <label className="insp-field">
                <span>Timeline Pos (s)</span>
                <input
                  type="number"
                  step={0.01}
                  min={0}
                  value={Number(selectedVideo.pos.toFixed(4))}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (Number.isFinite(v) && v >= 0) {
                      onUpdateVideoClip(selectedVideo.id, { pos: v });
                    }
                  }}
                />
              </label>

              <label className="insp-field">
                <span>Length (s)</span>
                <input
                  type="number"
                  step={0.01}
                  min={0.05}
                  value={Number(selectedVideo.length.toFixed(4))}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (Number.isFinite(v) && v >= 0.05) {
                      onUpdateVideoClip(selectedVideo.id, { length: v });
                    }
                  }}
                />
              </label>

              <label className="insp-field">
                <span>Source In (s)</span>
                <input
                  type="number"
                  step={0.005}
                  min={0}
                  value={Number(selectedVideo.sourcepos.toFixed(4))}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (Number.isFinite(v) && v >= 0) {
                      onUpdateVideoClip(selectedVideo.id, { sourcepos: v });
                    }
                  }}
                />
              </label>

              <label className="insp-field">
                <span>Source Len (s)</span>
                <input
                  type="number"
                  step={0.01}
                  min={0.05}
                  disabled={selectedVideo.mode !== 'stretch'}
                  value={Number((selectedVideo.sourcelen ?? selectedVideo.length).toFixed(4))}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (Number.isFinite(v) && v >= 0.05) {
                      onUpdateVideoClip(selectedVideo.id, {
                        sourcelen: v,
                        mode: 'stretch',
                      });
                    }
                  }}
                />
              </label>
            </div>

            <div className="insp-row">
              <span className="insp-label">Playback Mode</span>
              <div className="segmented">
                <button
                  className={selectedVideo.mode === 'normal' ? 'active' : ''}
                  onClick={() =>
                    onUpdateVideoClip(selectedVideo.id, {
                      mode: 'normal',
                      sourcelen: undefined,
                    })
                  }
                >
                  Normal 1×
                </button>
                <button
                  className={selectedVideo.mode === 'stretch' ? 'active' : ''}
                  onClick={() =>
                    onUpdateVideoClip(selectedVideo.id, {
                      mode: 'stretch',
                      sourcelen: selectedVideo.sourcelen ?? selectedVideo.length,
                    })
                  }
                >
                  Stretch (Beat Sync)
                </button>
              </div>
            </div>

            {beatDuration > 0 && (
              <div className="insp-block">
                <span className="insp-label">
                  Snap Clip Length to Beats ({(selectedVideo.length / beatDuration).toFixed(2)} beats)
                </span>
                <div className="beat-preset-row">
                  {[2, 4, 8, 16, 32].map((beats) => (
                    <button
                      key={beats}
                      className="btn btn-xs btn-ghost"
                      onClick={() => {
                        const targetLen = beats * beatDuration;
                        onUpdateVideoClip(selectedVideo.id, {
                          length: targetLen,
                          mode: 'stretch',
                          sourcelen: selectedVideo.sourcelen ?? selectedVideo.length,
                        });
                      }}
                    >
                      {beats}b
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="insp-actions">
              <button
                className="btn btn-xs btn-ghost"
                onClick={() => onDuplicateVideoNext(selectedVideo.id)}
                title="Duplicate clip immediately after this clip"
              >
                <Copy size={12} /> Duplicate Next
              </button>
              <button
                className="btn btn-xs btn-danger-soft"
                onClick={() => onDeleteVideoClip(selectedVideo.id)}
              >
                <Trash2 size={12} /> Delete
              </button>
            </div>
          </div>
        )}

        {selectedAudio && (
          <div className="insp-section">
            <div className="insp-heading">
              <Scissors size={14} className="text-amber" />
              <span>Track Cleaner Edit</span>
            </div>

            <div className="kind-grid">
              {AUDIO_KINDS.map((item) => (
                <button
                  key={item.kind}
                  className={`kind-chip kind-${item.kind} ${selectedAudio.kind === item.kind ? 'active' : ''}`}
                  onClick={() =>
                    onUpdateAudioEdit(selectedAudio.id, {
                      kind: item.kind,
                      loop: item.kind === 'loop' ? selectedAudio.loop ?? 2 : undefined,
                    })
                  }
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ))}
            </div>

            <div className="insp-grid">
              <label className="insp-field">
                <span>Start Pos (s)</span>
                <input
                  type="number"
                  step={0.01}
                  min={0}
                  value={Number(selectedAudio.pos.toFixed(4))}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (Number.isFinite(v) && v >= 0) {
                      onUpdateAudioEdit(selectedAudio.id, { pos: v });
                    }
                  }}
                />
              </label>

              <label className="insp-field">
                <span>Length (s)</span>
                <input
                  type="number"
                  step={0.01}
                  min={0.05}
                  value={Number(selectedAudio.length.toFixed(4))}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (Number.isFinite(v) && v >= 0.05) {
                      onUpdateAudioEdit(selectedAudio.id, { length: v });
                    }
                  }}
                />
              </label>
            </div>

            {selectedAudio.kind === 'loop' && (
              <label className="insp-field">
                <span>Loop Repeat Count (XML loop=&quot;N&quot;)</span>
                <input
                  type="number"
                  min={1}
                  max={32}
                  step={1}
                  value={selectedAudio.loop ?? 2}
                  onChange={(e) => {
                    const v = parseInt(e.target.value, 10);
                    if (Number.isFinite(v) && v >= 1) {
                      onUpdateAudioEdit(selectedAudio.id, { loop: v });
                    }
                  }}
                />
              </label>
            )}

            {beatDuration > 0 && (
              <div className="insp-block">
                <span className="insp-label">
                  Snap Length ({(selectedAudio.length / beatDuration).toFixed(2)} beats)
                </span>
                <div className="beat-preset-row">
                  {[1, 2, 4, 8, 16, 32].map((beats) => (
                    <button
                      key={beats}
                      className="btn btn-xs btn-ghost"
                      onClick={() =>
                        onUpdateAudioEdit(selectedAudio.id, {
                          length: beats * beatDuration,
                        })
                      }
                    >
                      {beats}b
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="insp-actions">
              <button
                className="btn btn-xs btn-danger-soft"
                onClick={() => onDeleteAudioEdit(selectedAudio.id)}
              >
                <Trash2 size={12} /> Delete Edit
              </button>
            </div>
          </div>
        )}

        {selectedVfx && (() => {
          const { onAction, offAction } = buildVdjFxActionStrings(selectedVfx);
          const presetDef = getVideoFxPreset(selectedVfx.preset);
          return (
            <div className="insp-section">
              <div className="insp-heading">
                <Wand2 size={14} className="text-magenta" />
                <span>Video FX Action POI</span>
              </div>

              <label className="insp-field">
                <span>Effect Preset</span>
                <select
                  className="snap-select"
                  value={selectedVfx.preset}
                  onChange={(e) => {
                    const id = e.target.value as VideoFxPresetId;
                    const def = getVideoFxPreset(id);
                    const defaultSliders = getDefaultSlidersForPreset(id);
                    onUpdateVideoFx(selectedVfx.id, {
                      preset: id,
                      vdjName: def.vdjName,
                      label: def.label,
                      sliderValue: def.defaultSlider,
                      sliders: defaultSliders,
                    });
                  }}
                >
                  {VIDEO_FX_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="insp-field">
                <span>VirtualDJ Effect Name</span>
                <input
                  type="text"
                  value={selectedVfx.vdjName}
                  onChange={(e) =>
                    onUpdateVideoFx(selectedVfx.id, {
                      vdjName: e.target.value,
                      label:
                        selectedVfx.preset === 'custom'
                          ? e.target.value || 'Custom FX'
                          : selectedVfx.label,
                    })
                  }
                  placeholder="colorize, negative, strobe..."
                />
              </label>

              {(() => {
                const presetSliders = presetDef.sliders ?? [];
                const presetIdxSet = new Set(presetSliders.map((s) => s.index));
                const currentMap = getEffectiveFxSliders(selectedVfx);

                // Include both preset-defined sliders and any custom extra sliders on the clip
                const extraIndices = Object.keys(currentMap)
                  .map(Number)
                  .filter((idx) => Number.isInteger(idx) && idx >= 1 && !presetIdxSet.has(idx))
                  .sort((a, b) => a - b);

                const allSliderDefs = [
                  ...presetSliders,
                  ...extraIndices.map((idx) => ({
                    index: idx,
                    label: `Slider ${idx}`,
                    defaultValue: 50,
                    format: 'percent' as const,
                  })),
                ].sort((a, b) => a.index - b.index);

                const fullSliderMap: Record<number, number> = {};
                for (const s of allSliderDefs) {
                  fullSliderMap[s.index] = currentMap[s.index] ?? s.defaultValue;
                }

                const handleChangeSlider = (sliderIdx: number, val: number) => {
                  const nextMap = { ...fullSliderMap, [sliderIdx]: val };
                  onUpdateVideoFx(selectedVfx.id, {
                    sliders: nextMap,
                    sliderValue: nextMap[1],
                  });
                };

                const handleAddSlider = () => {
                  let nextIdx = 1;
                  while (fullSliderMap[nextIdx] !== undefined) nextIdx++;
                  const nextMap = { ...fullSliderMap, [nextIdx]: 50 };
                  onUpdateVideoFx(selectedVfx.id, {
                    sliders: nextMap,
                    sliderValue: nextMap[1],
                  });
                };

                const handleRemoveSlider = (sliderIdx: number) => {
                  const nextMap = { ...fullSliderMap };
                  delete nextMap[sliderIdx];
                  const hasRemaining = Object.keys(nextMap).length > 0;
                  onUpdateVideoFx(selectedVfx.id, {
                    sliders: hasRemaining ? nextMap : undefined,
                    sliderValue: nextMap[1],
                  });
                };

                const handleResetSliders = () => {
                  const resetMap: Record<number, number> = {};
                  for (const s of presetSliders) {
                    resetMap[s.index] = s.defaultValue;
                  }
                  const hasDefaults = Object.keys(resetMap).length > 0;
                  onUpdateVideoFx(selectedVfx.id, {
                    sliders: hasDefaults ? resetMap : undefined,
                    sliderValue: resetMap[1],
                  });
                };

                return (
                  <div className="vfx-sliders-card">
                    <div className="vfx-sliders-head">
                      <span className="insp-label">
                        {presetDef.label} Sliders ({allSliderDefs.length})
                      </span>
                      <div className="vfx-sliders-actions">
                        <button
                          className="btn btn-xs btn-ghost"
                          onClick={handleAddSlider}
                          title="Add another numbered VirtualDJ video_fx_slider parameter"
                        >
                          + Slider
                        </button>
                        {allSliderDefs.length > 0 && (
                          <button
                            className="btn btn-xs btn-ghost"
                            onClick={handleResetSliders}
                            title="Reset sliders to VirtualDJ defaults"
                          >
                            Reset
                          </button>
                        )}
                      </div>
                    </div>
                    {allSliderDefs.length === 0 ? (
                      <div className="vfx-no-sliders">
                        Pure ON/OFF effect in VirtualDJ (click <strong>+ Slider</strong> to add custom parameters).
                      </div>
                    ) : (
                      allSliderDefs.map((s) => {
                        const val = fullSliderMap[s.index];
                        const displayVal = formatVdjSliderDisplay(s, val);
                        const hueDeg = Math.round((val / 100) * 360);
                        const isExtra = !presetIdxSet.has(s.index);
                        return (
                          <div key={s.index} className="vfx-slider-row">
                            <div className="vfx-slider-top">
                              <span className="vfx-slider-name">
                                <span className="vfx-slider-idx">{s.index}</span>
                                {s.label}
                                {s.format === 'degrees' && (
                                  <span
                                    className="vfx-color-swatch"
                                    style={{ background: `hsl(${hueDeg}deg, 92%, 56%)` }}
                                    title={`Hue ${hueDeg}°`}
                                  />
                                )}
                              </span>
                              <span className="vfx-slider-right">
                                <span className="vfx-slider-val">{displayVal}</span>
                                {isExtra && (
                                  <button
                                    className="vfx-slider-remove"
                                    onClick={() => handleRemoveSlider(s.index)}
                                    title={`Remove Slider ${s.index}`}
                                  >
                                    ×
                                  </button>
                                )}
                              </span>
                            </div>
                            <input
                              type="range"
                              className={`speed-slider ${s.format === 'degrees' ? 'vfx-hue-slider' : ''}`}
                              min={0}
                              max={100}
                              step={1}
                              value={Math.round(val)}
                              onDoubleClick={() => handleChangeSlider(s.index, s.defaultValue)}
                              onChange={(e) =>
                                handleChangeSlider(s.index, Number(e.target.value))
                              }
                              title={`${s.label}: ${displayVal} (${Math.round(val)}%) — Double-click to reset`}
                            />
                          </div>
                        );
                      })
                    )}
                  </div>
                );
              })()}

              <div className="insp-grid">
                <label className="insp-field">
                  <span>ON POI Pos (s)</span>
                  <input
                    type="number"
                    step={0.01}
                    min={0}
                    value={Number(selectedVfx.pos.toFixed(4))}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value);
                      if (Number.isFinite(v) && v >= 0) {
                        onUpdateVideoFx(selectedVfx.id, { pos: v });
                      }
                    }}
                  />
                </label>

                <label className="insp-field">
                  <span>Duration (s)</span>
                  <input
                    type="number"
                    step={0.01}
                    min={0.05}
                    value={Number(selectedVfx.length.toFixed(4))}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value);
                      if (Number.isFinite(v) && v >= 0.05) {
                        onUpdateVideoFx(selectedVfx.id, { length: v });
                      }
                    }}
                  />
                </label>
              </div>

              {beatDuration > 0 && (
                <div className="insp-block">
                  <span className="insp-label">
                    Snap Duration ({(selectedVfx.length / beatDuration).toFixed(2)} beats)
                  </span>
                  <div className="beat-preset-row">
                    {[1, 2, 4, 8, 16, 32].map((beats) => (
                      <button
                        key={beats}
                        className="btn btn-xs btn-ghost"
                        onClick={() =>
                          onUpdateVideoFx(selectedVfx.id, {
                            length: beats * beatDuration,
                          })
                        }
                      >
                        {beats}b
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <label className="insp-field">
                <span>VDJScript Action Format</span>
                <select
                  className="snap-select"
                  value={selectedVfx.syntax}
                  onChange={(e) =>
                    onUpdateVideoFx(selectedVfx.id, {
                      syntax: e.target.value as VdjFxScriptSyntax,
                    })
                  }
                >
                  <option value="video_fx_select">video_fx_select &apos;fx&apos; &amp; video_fx on / off (Recommended)</option>
                  <option value="effect_active">effect_active &apos;fx&apos; on / off (Audio / Slot FX)</option>
                  <option value="custom">Custom ON / OFF VDJScript</option>
                </select>
              </label>

              {selectedVfx.syntax === 'custom' ? (
                <>
                  <label className="insp-field">
                    <span>Custom ON Action</span>
                    <input
                      type="text"
                      value={selectedVfx.customOnAction ?? onAction}
                      onChange={(e) =>
                        onUpdateVideoFx(selectedVfx.id, { customOnAction: e.target.value })
                      }
                    />
                  </label>
                  <label className="insp-field">
                    <span>Custom OFF Action</span>
                    <input
                      type="text"
                      value={selectedVfx.customOffAction ?? offAction}
                      onChange={(e) =>
                        onUpdateVideoFx(selectedVfx.id, { customOffAction: e.target.value })
                      }
                    />
                  </label>
                </>
              ) : (
                <div className="vfx-script-preview">
                  <div>
                    <span className="vfx-tag-on">ON</span> <code>{onAction}</code>
                  </div>
                  <div>
                    <span className="vfx-tag-off">OFF</span> <code>{offAction}</code>
                  </div>
                </div>
              )}

              <div className="insp-actions">
                <button
                  className="btn btn-xs btn-ghost"
                  onClick={() => onDuplicateVideoFxNext(selectedVfx.id)}
                >
                  <Copy size={12} /> Duplicate Next
                </button>
                <button
                  className="btn btn-xs btn-danger-soft"
                  onClick={() => onDeleteVideoFx(selectedVfx.id)}
                >
                  <Trash2 size={12} /> Delete
                </button>
              </div>
            </div>
          );
        })()}

        {selectedPhase && (
          <div className="insp-section">
            <div className="insp-heading">
              <Flag size={14} style={{ color: selectedPhase.color }} />
              <span>Song Phase (VDJ Remix POI)</span>
            </div>

            <label className="insp-field">
              <span>Phase Type</span>
              <select
                className="snap-select"
                value={selectedPhase.kind}
                onChange={(e) => {
                  const kind = e.target.value as SongPhaseKind;
                  const def = getSongPhasePreset(kind);
                  onUpdateSongPhase(selectedPhase.id, {
                    kind,
                    name: def.label,
                    color: def.color,
                    vdjColor: def.vdjColor,
                  });
                }}
              >
                {SONG_PHASE_PRESETS.map((p) => (
                  <option key={p.kind} value={p.kind}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="insp-field">
              <span>VirtualDJ Remix POI Name</span>
              <input
                type="text"
                value={selectedPhase.name}
                onChange={(e) =>
                  onUpdateSongPhase(selectedPhase.id, { name: e.target.value })
                }
                placeholder="Intro, Verse, Chorus, Breakdown, Outro..."
              />
            </label>

            <label className="insp-field">
              <span>Start Position (s)</span>
              <input
                type="number"
                step={0.01}
                min={0}
                value={Number(selectedPhase.pos.toFixed(4))}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  if (Number.isFinite(v) && v >= 0) {
                    onUpdateSongPhase(selectedPhase.id, { pos: v });
                  }
                }}
              />
            </label>

            {beatDuration > 0 && (
              <div className="insp-block">
                <span className="insp-label">Nudge Phase on Beatgrid</span>
                <div className="nudge-row">
                  <button
                    className="btn btn-xs btn-ghost"
                    onClick={() =>
                      onUpdateSongPhase(selectedPhase.id, {
                        pos: Math.max(0, selectedPhase.pos - beatDuration * 16),
                      })
                    }
                  >
                    -4 Bars
                  </button>
                  <button
                    className="btn btn-xs btn-ghost"
                    onClick={() =>
                      onUpdateSongPhase(selectedPhase.id, {
                        pos: Math.max(0, selectedPhase.pos - beatDuration * 4),
                      })
                    }
                  >
                    -1 Bar
                  </button>
                  <button
                    className="btn btn-xs btn-ghost"
                    onClick={() =>
                      onUpdateSongPhase(selectedPhase.id, {
                        pos: selectedPhase.pos + beatDuration * 4,
                      })
                    }
                  >
                    +1 Bar
                  </button>
                  <button
                    className="btn btn-xs btn-ghost"
                    onClick={() =>
                      onUpdateSongPhase(selectedPhase.id, {
                        pos: selectedPhase.pos + beatDuration * 16,
                      })
                    }
                  >
                    +4 Bars
                  </button>
                </div>
              </div>
            )}

            <div className="insp-block">
              <span className="insp-label">VirtualDJ Phase Color</span>
              <div className="phase-color-row">
                {SONG_PHASE_PRESETS.filter((p) => p.kind !== 'outro' && p.kind !== 'custom').map(
                  (p) => (
                    <button
                      key={p.kind}
                      className={`phase-swatch-btn ${selectedPhase.color === p.color ? 'active' : ''}`}
                      style={{ background: p.color }}
                      title={`${p.label} color`}
                      onClick={() =>
                        onUpdateSongPhase(selectedPhase.id, {
                          color: p.color,
                          vdjColor: p.vdjColor,
                        })
                      }
                    />
                  )
                )}
                <input
                  type="color"
                  className="phase-color-picker"
                  value={selectedPhase.color}
                  onChange={(e) =>
                    onUpdateSongPhase(selectedPhase.id, {
                      color: e.target.value,
                      vdjColor: hexToVdjArgb(e.target.value),
                    })
                  }
                  title="Pick custom VirtualDJ Remix POI color"
                />
              </div>
            </div>

            <div className="vfx-script-preview">
              <div>
                <span className="vfx-tag-on">POI</span>{' '}
                <code>{`<Poi Name="${selectedPhase.name}" Pos="${formatVdjNumber(selectedPhase.pos)}" Color="${selectedPhase.vdjColor}" Type="remix" />`}</code>
              </div>
            </div>

            <div className="insp-actions">
              <button
                className="btn btn-xs btn-ghost"
                onClick={() => onJumpToTime(selectedPhase.pos)}
              >
                Jump to Start
              </button>
              <button
                className="btn btn-xs btn-danger-soft"
                onClick={() => onDeleteSongPhase(selectedPhase.id)}
              >
                <Trash2 size={12} /> Delete Phase
              </button>
            </div>
          </div>
        )}

        {!selectedVideo && !selectedAudio && !selectedVfx && !selectedPhase && (
          <div className="insp-section">
            <div className="insp-heading">
              <span>Track Metadata &amp; Beatgrid</span>
            </div>
            {(meta.author || meta.title) && (
              <div className="meta-summary">
                <div className="meta-title">{meta.title || 'Untitled Track'}</div>
                <div className="meta-sub">
                  {[meta.author, meta.genre, meta.key].filter(Boolean).join(' • ')}
                </div>
              </div>
            )}
            <label className="insp-field">
              <span>Beatgrid Anchor / Phase (s)</span>
              <input
                type="number"
                step={0.005}
                value={Number(phase.toFixed(4))}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  if (Number.isFinite(v)) onChangePhase(v);
                }}
              />
            </label>
            <p className="insp-hint">
              Click any video clip to overlay its audio waveform onto A1, auto-align beats/vocals, or slip sync to the millisecond.
            </p>
          </div>
        )}

        {hotCues.length > 0 && (
          <div className="insp-section insp-cues">
            <div className="insp-heading insp-cues-header">
              <div className="insp-cues-title">
                <Flag size={13} className="text-cyan" />
                <span>VDJ Hot Cues ({hotCues.length})</span>
              </div>
              {pureHotCueCount > 0 && (
                <button
                  className="btn btn-xs btn-ghost cue-clear-all-btn"
                  onClick={onClearAllHotCues}
                  title="Delete all VirtualDJ Hot Cues (keeps Remix Points, Beatgrid & Action POIs)"
                >
                  <Trash2 size={11} />
                  <span>Clear ({pureHotCueCount})</span>
                </button>
              )}
            </div>
            <div className="cue-list">
              {hotCues.map((cue, idx) => {
                const cueColor = resolveVdjCueColor(cue);
                const badgeText = getContrastTextColor(cueColor);
                const badgeLabel =
                  cue.type === 'cue'
                    ? (cue.num ?? '•')
                    : cue.type === 'remix'
                      ? 'R'
                      : '⚡';
                return (
                  <div
                    key={`${cue.type}-${cue.pos}-${idx}`}
                    className="cue-row"
                    style={{ borderLeft: `3px solid ${cueColor}` }}
                  >
                    <button
                      className="cue-jump-btn"
                      onClick={() => onJumpToTime(cue.pos)}
                      title={`Jump to ${cue.name || cue.type} at ${formatTimecode(cue.pos)}`}
                    >
                      <span
                        className="cue-num"
                        style={{
                          background: cueColor,
                          color: badgeText,
                        }}
                      >
                        {badgeLabel}
                      </span>
                      <span className="cue-name">{cue.name || cue.type}</span>
                      <span className="cue-time">{formatTimecode(cue.pos)}</span>
                    </button>
                    <button
                      className="btn btn-icon cue-del-btn"
                      onClick={() => onDeleteCue(cue)}
                      title={`Delete ${cue.type === 'cue' ? 'Hot Cue' : cue.type} "${cue.name || cue.num || ''}"`}
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
