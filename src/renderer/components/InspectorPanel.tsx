import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Crosshair,
  Database,
  Film,
  Flag,
  Gauge,
  Layers,
  Link2,
  MessageSquareText,
  Mic2,
  Music2,
  Repeat,
  RotateCcw,
  Save,
  Scissors,
  SkipBack,
  Sliders,
  Sparkles,
  Trash2,
  VolumeX,
  Wand2,
} from 'lucide-react';
import { NumericInput } from './NumericInput';
import type {
  AudioEditClip,
  AudioEditKind,
  AutomixPoiMarker,
  AutomixPointKind,
  LyricWord,
  SelectionItem,
  SelectionTarget,
  SongMapKind,
  SongMapMarker,
  StemBundleEntry,
  StemMode,
  TrackLyricsData,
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
  getAllVideoFxPresets,
  getDefaultSlidersForPreset,
  getEffectiveFxSliders,
  getVideoFxPreset,
  type VideoFxPresetDef,
} from '../../shared/videoFx';
import {
  getContrastTextColor,
  getSongMapPreset,
  hexToVdjArgb,
  resolveVdjCueColor,
  SONG_MAP_PRESETS,
  songMapKindToVdjCode,
} from '../../shared/songMaps';
import { AUTOMIX_POINT_DEFS, getAutomixPointDef } from '../../shared/automix';
import { formatVdjNumber } from '../../shared/vdjedit';

interface InspectorPanelProps {
  selection: SelectionTarget;
  multiSelection: SelectionItem[];
  onNudgeMultiSelection: (deltaSec: number) => void;
  onDeleteMultiSelection: () => void;
  onMergeSelectedLyrics: () => void;
  videoClips: VideoEditClip[];
  videoFxClips: VideoFxActionClip[];
  videoFxPresets?: VideoFxPresetDef[];
  songMaps: SongMapMarker[];
  songMapSyncing?: boolean;
  sourceDuration?: number;
  automixPois: AutomixPoiMarker[];
  lyrics: TrackLyricsData | null;
  lyricsEdited?: boolean;
  currentTime: number;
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
  onUpdateSongMap: (id: string, patch: Partial<SongMapMarker>) => void;
  onDeleteSongMap: (id: string) => void;
  onSyncSongMapToVdj?: (options?: { draftOnly?: boolean; force?: boolean }) => void;
  onUpdateAutomixPoi: (id: string, patch: Partial<AutomixPoiMarker>) => void;
  onDeleteAutomixPoi: (id: string) => void;
  onUpdateLyricLine: (
    id: string,
    patch: { text?: string; start?: number; end?: number; moveStart?: number }
  ) => void;
  onUpdateLyricWord: (
    lineId: string,
    wordId: string,
    patch: Partial<Pick<LyricWord, 'text' | 'start' | 'end'>>
  ) => void;
  onDeleteLyricWord: (lineId: string, wordId: string) => void;
  onSplitLyricAt: (lineId: string, splitPos: number) => void;
  onSplitLyricAtWord: (lineId: string, wordIndex: number) => void;
  onExplodeLyricLine: (lineId: string) => void;
  onMergeLyricWithNext: (lineId: string) => void;
  onRedistributeLyricWords: (lineId: string) => void;
  tapSyncLineId: string | null;
  onStartTapSync: (lineId: string) => void;
  onFinishTapSync: (commit: boolean) => void;
  onDeleteLyricLine: (id: string) => void;
  onDuplicateLyricNext: (id: string) => void;
  onMuteLyricSpan: (start: number, end: number, label: string) => void;
  onShiftAllLyrics: (deltaSec: number) => void;
  onSaveLrcFile: () => void;
  onSyncLyricsToVdj: () => void;
  onOpenLyricsAcquire: (tab: 'online' | 'ai') => void;
  onAlignFirstLyricToPlayhead: () => void;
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
  multiSelection,
  onNudgeMultiSelection,
  onDeleteMultiSelection,
  onMergeSelectedLyrics,
  videoClips,
  videoFxClips,
  videoFxPresets,
  songMaps,
  songMapSyncing = false,
  automixPois,
  lyrics,
  lyricsEdited = false,
  currentTime,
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
  onUpdateSongMap,
  onDeleteSongMap,
  onSyncSongMapToVdj,
  onUpdateAutomixPoi,
  onDeleteAutomixPoi,
  onUpdateLyricLine,
  onUpdateLyricWord,
  onDeleteLyricWord,
  onSplitLyricAt,
  onSplitLyricAtWord,
  onExplodeLyricLine,
  onMergeLyricWithNext,
  onRedistributeLyricWords,
  tapSyncLineId,
  onStartTapSync,
  onFinishTapSync,
  onDeleteLyricLine,
  onDuplicateLyricNext,
  onMuteLyricSpan,
  onShiftAllLyrics,
  onSaveLrcFile,
  onSyncLyricsToVdj,
  onOpenLyricsAcquire,
  onAlignFirstLyricToPlayhead,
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

  const selectedSongMap =
    selection?.kind === 'songmap'
      ? songMaps.find((p) => p.id === selection.id) ?? null
      : null;

  const selectedAutomix =
    selection?.kind === 'automix'
      ? automixPois.find((a) => a.id === selection.id) ?? null
      : null;

  const selectedLyric =
    selection?.kind === 'lyric' && lyrics
      ? lyrics.lines.find((l) => l.id === selection.id) ?? null
      : null;

  const [lyricTextDraft, setLyricTextDraft] = useState<string>('');
  useEffect(() => {
    setLyricTextDraft(selectedLyric?.text ?? '');
  }, [selectedLyric?.id, selectedLyric?.text]);

  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const toggleSection = (key: string) =>
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));

  const [poiFilter, setPoiFilter] = useState<string>('all');
  useEffect(() => {
    setPoiFilter('all');
  }, [meta.filePath]);

  // Show ALL VirtualDJ POIs (cue, remix, action, loop, automix, beatgrid, load, etc.) sorted chronologically
  const allPois = [...meta.cues].sort((a, b) => a.pos - b.pos);
  const pureHotCueCount = allPois.filter(
    (c) => (c.type || 'cue').toLowerCase() === 'cue'
  ).length;

  const poiTypeCounts = allPois.reduce<Record<string, number>>((acc, c) => {
    const t = (c.type || 'cue').toLowerCase();
    acc[t] = (acc[t] ?? 0) + 1;
    return acc;
  }, {});
  const availablePoiTypes = Object.keys(poiTypeCounts);
  const effectivePoiFilter =
    poiFilter === 'all' || poiTypeCounts[poiFilter] ? poiFilter : 'all';
  const visiblePois =
    effectivePoiFilter === 'all'
      ? allPois
      : allPois.filter((c) => (c.type || 'cue').toLowerCase() === effectivePoiFilter);

  const formatPoiTypeLabel = (type: string): string => {
    const t = type.toLowerCase();
    if (t === 'cue') return 'Cue';
    if (t === 'remix') return 'Remix';
    if (t === 'action') return 'Action';
    if (t === 'loop') return 'Loop';
    if (t === 'automix') return 'Automix';
    if (t === 'beatgrid') return 'Grid';
    if (t === 'load') return 'Load';
    if (t === 'skip') return 'Skip';
    return t.charAt(0).toUpperCase() + t.slice(1);
  };

  const formatPoiDisplayName = (cue: VdjCuePoint): string => {
    const t = (cue.type || 'cue').toLowerCase();
    if (cue.name && cue.name.trim()) {
      return t === 'loop' && cue.size ? `${cue.name} (${cue.size}b)` : cue.name;
    }
    if (cue.point && cue.point.trim()) {
      const pretty = cue.point
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .replace(/^./, (ch) => ch.toUpperCase());
      return pretty;
    }
    if (t === 'cue') return cue.num !== undefined ? `Hot Cue #${cue.num}` : 'Hot Cue';
    if (t === 'remix') return 'Remix Point';
    if (t === 'action') return cue.action ? cue.action.slice(0, 28) : 'Action POI';
    if (t === 'loop') return cue.size ? `Saved Loop (${cue.size}b)` : 'Saved Loop';
    if (t === 'beatgrid') {
      const bpmVal = cue.bpm && cue.bpm > 0 ? ` (${(60 / cue.bpm).toFixed(1)} BPM)` : '';
      return `Beatgrid Anchor${bpmVal}`;
    }
    if (t === 'load') return 'Load Point';
    if (t === 'automix') return 'Automix Point';
    return formatPoiTypeLabel(t);
  };

  const getPoiBadgeText = (cue: VdjCuePoint): string | number => {
    const t = (cue.type || 'cue').toLowerCase();
    if (t === 'cue') return cue.num !== undefined && cue.num >= 0 ? cue.num : '•';
    if (t === 'remix') return 'R';
    if (t === 'action') return '⚡';
    if (t === 'loop') return '∞';
    if (t === 'automix') return 'AM';
    if (t === 'beatgrid') return 'BG';
    if (t === 'load') return 'LD';
    if (t === 'skip') return 'SK';
    return t.slice(0, 2).toUpperCase();
  };

  return (
    <aside className="panel inspector-panel">
      <div className="panel-header">
        <span className="panel-title">
          <Sliders size={13} /> Inspector
        </span>
      </div>

      <div className="inspector-body">
        {multiSelection.length > 1 && (() => {
          const counts = {
            video: 0,
            vfx: 0,
            audio: 0,
            songmap: 0,
            automix: 0,
            lyricLine: 0,
            lyricWord: 0,
          };
          for (const item of multiSelection) {
            if (item.kind === 'lyric') {
              if (item.wordId) counts.lyricWord++;
              else counts.lyricLine++;
            } else {
              counts[item.kind]++;
            }
          }
          const summaryParts: string[] = [];
          if (counts.video) summaryParts.push(`${counts.video} video`);
          if (counts.vfx) summaryParts.push(`${counts.vfx} VFX`);
          if (counts.audio) summaryParts.push(`${counts.audio} audio`);
          if (counts.songmap) summaryParts.push(`${counts.songmap} section${counts.songmap === 1 ? '' : 's'}`);
          if (counts.automix) summaryParts.push(`${counts.automix} automix`);
          if (counts.lyricLine) summaryParts.push(`${counts.lyricLine} lyric line${counts.lyricLine === 1 ? '' : 's'}`);
          if (counts.lyricWord) summaryParts.push(`${counts.lyricWord} word${counts.lyricWord === 1 ? '' : 's'}`);
          const canMergeSelectedLyrics = counts.lyricLine >= 2;
          return (
            <div className="insp-section insp-multi-section">
              <div className="insp-heading">
                <Layers size={14} className="text-brass" />
                <span>Multi-Selection ({multiSelection.length})</span>
              </div>
              <div className="insp-body">
                <div className="insp-label">{summaryParts.join(' • ')}</div>
                <div className="insp-block">
                  <span className="insp-label">Nudge All Selected</span>
                  <div className="insp-actions">
                    {[-0.5, -0.1, 0.1, 0.5].map((delta) => (
                      <button
                        key={`ms_${delta}`}
                        className="btn btn-xs btn-ghost"
                        onClick={() => onNudgeMultiSelection(delta)}
                      >
                        {delta > 0 ? `+${delta}s` : `${delta}s`}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="insp-actions">
                  {canMergeSelectedLyrics && (
                    <button
                      className="btn btn-xs btn-accent-soft"
                      onClick={onMergeSelectedLyrics}
                      title="Merge selected lyric sentences into one while keeping word timings"
                    >
                      <Layers size={12} /> Merge Selected Lyrics
                    </button>
                  )}
                  <button
                    className="btn btn-xs btn-danger-soft"
                    onClick={onDeleteMultiSelection}
                  >
                    <Trash2 size={12} /> Delete All ({multiSelection.length})
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

        {selectedVideo && (
          <div className="insp-section">
            <button type="button" className="insp-heading insp-heading-btn" onClick={() => toggleSection('video')}>
              {collapsed['video'] ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
              <Film size={14} className="text-purple" />
              <span>Video Clip (V{(selectedVideo.layer ?? 0) + 1})</span>
              <span className="badge-speed">
                {getClipPlaybackRate(selectedVideo).toFixed(2)}×
              </span>
            </button>
            {!collapsed['video'] && (
              <div className="insp-body">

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
                <NumericInput
                  className="speed-num-input"
                  min={0.1}
                  max={8}
                  step={0.01}
                  decimals={3}
                  value={currentSpeed}
                  onCommit={(v) => onApplyVideoSpeed(selectedVideo.id, v, speedAnchor)}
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
                <NumericInput
                  step={0.01}
                  min={0}
                  decimals={4}
                  value={selectedVideo.pos}
                  onCommit={(v) => onUpdateVideoClip(selectedVideo.id, { pos: v })}
                />
              </label>

              <label className="insp-field">
                <span>Length (s)</span>
                <NumericInput
                  step={0.01}
                  min={0.05}
                  decimals={4}
                  value={selectedVideo.length}
                  onCommit={(v) => onUpdateVideoClip(selectedVideo.id, { length: v })}
                />
              </label>

              <label className="insp-field">
                <span>Source In (s)</span>
                <NumericInput
                  step={0.005}
                  min={0}
                  decimals={4}
                  value={selectedVideo.sourcepos}
                  onCommit={(v) => onUpdateVideoClip(selectedVideo.id, { sourcepos: v })}
                />
              </label>

              <label className="insp-field">
                <span>Source Len (s)</span>
                <NumericInput
                  step={0.01}
                  min={0.05}
                  decimals={4}
                  disabled={selectedVideo.mode !== 'stretch'}
                  value={selectedVideo.sourcelen ?? selectedVideo.length}
                  onCommit={(v) =>
                    onUpdateVideoClip(selectedVideo.id, {
                      sourcelen: v,
                      mode: 'stretch',
                    })
                  }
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
          </div>
        )}

        {selectedAudio && (
          <div className="insp-section">
            <button type="button" className="insp-heading insp-heading-btn" onClick={() => toggleSection('audio')}>
              {collapsed['audio'] ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
              <Scissors size={14} className="text-amber" />
              <span>Track Cleaner Edit</span>
            </button>
            {!collapsed['audio'] && (
              <div className="insp-body">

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
                <NumericInput
                  step={0.01}
                  min={0}
                  decimals={4}
                  value={selectedAudio.pos}
                  onCommit={(v) => onUpdateAudioEdit(selectedAudio.id, { pos: v })}
                />
              </label>

              <label className="insp-field">
                <span>Length (s)</span>
                <NumericInput
                  step={0.01}
                  min={0.05}
                  decimals={4}
                  value={selectedAudio.length}
                  onCommit={(v) => onUpdateAudioEdit(selectedAudio.id, { length: v })}
                />
              </label>
            </div>

            {selectedAudio.kind === 'loop' && (
              <label className="insp-field">
                <span>Loop Repeat Count (XML loop=&quot;N&quot;)</span>
                <NumericInput
                  min={1}
                  max={32}
                  step={1}
                  integer
                  value={selectedAudio.loop ?? 2}
                  onCommit={(v) => onUpdateAudioEdit(selectedAudio.id, { loop: v })}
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
          </div>
        )}

        {selectedVfx && (() => {
          const { onAction, offAction } = buildVdjFxActionStrings(selectedVfx);
          const presetDef = getVideoFxPreset(selectedVfx.preset);
          return (
            <div className="insp-section">
              <button type="button" className="insp-heading insp-heading-btn" onClick={() => toggleSection('vfx')}>
                {collapsed['vfx'] ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                <Wand2 size={14} className="text-magenta" />
                <span>Video FX Action POI</span>
              </button>
              {!collapsed['vfx'] && (
                <div className="insp-body">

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
                  {(() => {
                    const allPresets = videoFxPresets ?? getAllVideoFxPresets();
                    const customPlugins = allPresets.filter((p) => p.category === 'custom-plugin');
                    const builtIns = allPresets.filter((p) => p.category !== 'custom-plugin');
                    return (
                      <>
                        {customPlugins.length > 0 && (
                          <optgroup label="Custom / Installed VDJ Plugins">
                            {customPlugins.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.label}
                              </option>
                            ))}
                          </optgroup>
                        )}
                        <optgroup label="Built-In VirtualDJ FX">
                          {builtIns.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.label}
                            </option>
                          ))}
                        </optgroup>
                      </>
                    );
                  })()}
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
                  <NumericInput
                    step={0.01}
                    min={0}
                    decimals={4}
                    value={selectedVfx.pos}
                    onCommit={(v) => onUpdateVideoFx(selectedVfx.id, { pos: v })}
                  />
                </label>

                <label className="insp-field">
                  <span>Duration (s)</span>
                  <NumericInput
                    step={0.01}
                    min={0.05}
                    decimals={4}
                    value={selectedVfx.length}
                    onCommit={(v) => onUpdateVideoFx(selectedVfx.id, { length: v })}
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
              )}
            </div>
          );
        })()}

        {selectedSongMap && (
          <div className="insp-section">
            <button type="button" className="insp-heading insp-heading-btn" onClick={() => toggleSection('songmap')}>
              {collapsed['songmap'] ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
              <Flag size={14} style={{ color: selectedSongMap.color }} />
              <span>Song Map Section</span>
            </button>
            {!collapsed['songmap'] && (
              <div className="insp-body">

            <label className="insp-field">
              <span>Section Type</span>
              <select
                className="snap-select"
                value={selectedSongMap.kind}
                onChange={(e) => {
                  const kind = e.target.value as SongMapKind;
                  const def = getSongMapPreset(kind);
                  onUpdateSongMap(selectedSongMap.id, {
                    kind,
                    name: def.label,
                    color: def.color,
                    vdjColor: def.vdjColor,
                  });
                }}
              >
                {SONG_MAP_PRESETS.map((p) => (
                  <option key={p.kind} value={p.kind}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="insp-field">
              <span>Section Label</span>
              <input
                type="text"
                value={selectedSongMap.name}
                onChange={(e) =>
                  onUpdateSongMap(selectedSongMap.id, { name: e.target.value })
                }
                placeholder="Intro, Verse, Pre-Chorus, Chorus, Drop, Outro..."
              />
            </label>

            <label className="insp-field">
              <span>Start Position (s)</span>
              <NumericInput
                step={0.01}
                min={0}
                decimals={4}
                value={selectedSongMap.pos}
                onCommit={(v) => onUpdateSongMap(selectedSongMap.id, { pos: v })}
              />
            </label>

            {beatDuration > 0 && (
              <div className="insp-block">
                <span className="insp-label">Nudge Section on Beatgrid</span>
                <div className="nudge-row">
                  <button
                    className="btn btn-xs btn-ghost"
                    onClick={() =>
                      onUpdateSongMap(selectedSongMap.id, {
                        pos: Math.max(0, selectedSongMap.pos - beatDuration * 16),
                      })
                    }
                  >
                    -4 Bars
                  </button>
                  <button
                    className="btn btn-xs btn-ghost"
                    onClick={() =>
                      onUpdateSongMap(selectedSongMap.id, {
                        pos: Math.max(0, selectedSongMap.pos - beatDuration * 4),
                      })
                    }
                  >
                    -1 Bar
                  </button>
                  <button
                    className="btn btn-xs btn-ghost"
                    onClick={() =>
                      onUpdateSongMap(selectedSongMap.id, {
                        pos: selectedSongMap.pos + beatDuration * 4,
                      })
                    }
                  >
                    +1 Bar
                  </button>
                  <button
                    className="btn btn-xs btn-ghost"
                    onClick={() =>
                      onUpdateSongMap(selectedSongMap.id, {
                        pos: selectedSongMap.pos + beatDuration * 16,
                      })
                    }
                  >
                    +4 Bars
                  </button>
                </div>
              </div>
            )}

            <div className="insp-block">
              <span className="insp-label">Section Color</span>
              <div className="phase-color-row">
                {SONG_MAP_PRESETS.filter((p) => p.kind !== 'outro' && p.kind !== 'custom').map(
                  (p) => (
                    <button
                      key={p.kind}
                      className={`phase-swatch-btn ${selectedSongMap.color === p.color ? 'active' : ''}`}
                      style={{ background: p.color }}
                      title={`${p.label} color`}
                      onClick={() =>
                        onUpdateSongMap(selectedSongMap.id, {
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
                  value={selectedSongMap.color}
                  onChange={(e) =>
                    onUpdateSongMap(selectedSongMap.id, {
                      color: e.target.value,
                      vdjColor: hexToVdjArgb(e.target.value),
                    })
                  }
                  title="Pick custom Song Map color"
                />
              </div>
            </div>

            <div className="vfx-script-preview">
              <div>
                <span className="vfx-tag-on">SM</span>{' '}
                <code>{`${Number(selectedSongMap.pos.toFixed(5))}:${songMapKindToVdjCode(selectedSongMap.kind)} (${getSongMapPreset(selectedSongMap.kind).vdjLabel})`}</code>
              </div>
              <div>
                <span className="vfx-tag-off">POI</span>{' '}
                <code>{`<Poi Name="${selectedSongMap.name}" Pos="${formatVdjNumber(selectedSongMap.pos)}" Color="${selectedSongMap.vdjColor}" Type="remix" />`}</code>
              </div>
            </div>

            <div className="insp-actions">
              <button
                className="btn btn-xs btn-ghost"
                onClick={() => onJumpToTime(selectedSongMap.pos)}
              >
                Jump to Start
              </button>
              {onSyncSongMapToVdj && (
                <button
                  className="btn btn-xs btn-primary"
                  disabled={songMapSyncing}
                  onClick={() => onSyncSongMapToVdj()}
                  title="Write this track's Song Map directly into VirtualDJ database.xml (with automatic backup)"
                >
                  <Database size={12} /> {songMapSyncing ? 'Syncing…' : 'Sync to VDJ'}
                </button>
              )}
              <button
                className="btn btn-xs btn-danger-soft"
                onClick={() => onDeleteSongMap(selectedSongMap.id)}
              >
                <Trash2 size={12} /> Delete Section
              </button>
            </div>
              </div>
            )}
          </div>
        )}

        {selectedLyric && (
          <div className="insp-section">
            <button type="button" className="insp-heading insp-heading-btn" onClick={() => toggleSection('lyric')}>
              {collapsed['lyric'] ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
              <MessageSquareText size={14} className="text-cyan" />
              <span>Synced Lyric Line</span>
              {selectedLyric.hasExplicit && (
                <span className="insp-explicit-pill">Explicit</span>
              )}
            </button>
            {!collapsed['lyric'] && (
              <div className="insp-body">

            <label className="insp-field">
              <span>Lyric Text (Enter or blur to apply)</span>
              <textarea
                className="lyric-text-editor"
                rows={2}
                value={lyricTextDraft}
                onChange={(e) => setLyricTextDraft(e.target.value)}
                onBlur={() => {
                  const trimmed = lyricTextDraft.trim();
                  if (trimmed && trimmed !== selectedLyric.text) {
                    onUpdateLyricLine(selectedLyric.id, { text: trimmed });
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    const trimmed = lyricTextDraft.trim();
                    if (trimmed && trimmed !== selectedLyric.text) {
                      onUpdateLyricLine(selectedLyric.id, { text: trimmed });
                    }
                    e.currentTarget.blur();
                  }
                }}
                placeholder="Type lyric line text…"
              />
            </label>

            <div className="insp-grid-2">
              <label className="insp-field">
                <span>Start (s)</span>
                <NumericInput
                  step="0.05"
                  min={0}
                  decimals={3}
                  value={selectedLyric.start}
                  onCommit={(v) =>
                    onUpdateLyricLine(selectedLyric.id, {
                      start: Math.min(v, selectedLyric.end - 0.15),
                      end: selectedLyric.end,
                    })
                  }
                />
              </label>
              <label className="insp-field">
                <span>End (s)</span>
                <NumericInput
                  step="0.05"
                  min={selectedLyric.start + 0.15}
                  decimals={3}
                  value={selectedLyric.end}
                  onCommit={(v) =>
                    onUpdateLyricLine(selectedLyric.id, {
                      start: selectedLyric.start,
                      end: Math.max(selectedLyric.start + 0.15, v),
                    })
                  }
                />
              </label>
            </div>

            <div className="insp-block">
              <span className="insp-label">
                Snap to Playhead ({formatTimecode(currentTime)}) • Duration{' '}
                {(selectedLyric.end - selectedLyric.start).toFixed(2)}s
              </span>
              <div className="insp-actions">
                <button
                  className="btn btn-xs btn-ghost"
                  onClick={() =>
                    onUpdateLyricLine(selectedLyric.id, { moveStart: currentTime })
                  }
                  title="Move entire lyric line so it starts at the current playhead"
                >
                  Move to Playhead
                </button>
                <button
                  className="btn btn-xs btn-ghost"
                  disabled={currentTime <= selectedLyric.start + 0.15}
                  onClick={() =>
                    onUpdateLyricLine(selectedLyric.id, {
                      start: selectedLyric.start,
                      end: Math.max(selectedLyric.start + 0.15, currentTime),
                    })
                  }
                  title="Extend or trim line end to the current playhead"
                >
                  End at Playhead
                </button>
              </div>
            </div>

            <div className="insp-block">
              <span className="insp-label">Nudge This Line</span>
              <div className="insp-actions">
                {[-0.5, -0.1, 0.1, 0.5].map((delta) => (
                  <button
                    key={delta}
                    className="btn btn-xs btn-ghost"
                    onClick={() =>
                      onUpdateLyricLine(selectedLyric.id, {
                        moveStart: Math.max(0, selectedLyric.start + delta),
                      })
                    }
                  >
                    {delta > 0 ? `+${delta}s` : `${delta}s`}
                  </button>
                ))}
              </div>
            </div>

            <div className="insp-block">
              <span className="insp-label">Sentence Timing Tools</span>
              <div className="insp-actions">
                <button
                  className={`btn btn-xs ${tapSyncLineId === selectedLyric.id ? 'btn-primary' : 'btn-accent-soft'}`}
                  disabled={selectedLyric.words.length === 0}
                  onClick={() =>
                    tapSyncLineId === selectedLyric.id
                      ? onFinishTapSync(true)
                      : onStartTapSync(selectedLyric.id)
                  }
                  title="Play from 0.5s before this sentence and press T on each spoken word"
                >
                  <Sparkles size={12} />{' '}
                  {tapSyncLineId === selectedLyric.id ? 'Finish Tap' : 'Tap Sync (T)'}
                </button>
                <button
                  className="btn btn-xs btn-ghost"
                  disabled={
                    currentTime <= selectedLyric.start + 0.05 ||
                    currentTime >= selectedLyric.end - 0.05
                  }
                  onClick={() => onSplitLyricAt(selectedLyric.id, currentTime)}
                  title="Split this sentence at the current playhead"
                >
                  <Scissors size={12} /> Split Here
                </button>
                <button
                  className="btn btn-xs btn-ghost"
                  disabled={(() => {
                    const sorted = [...(lyrics?.lines ?? [])].sort((a, b) => a.start - b.start);
                    const idx = sorted.findIndex((l) => l.id === selectedLyric.id);
                    return idx < 0 || idx >= sorted.length - 1;
                  })()}
                  onClick={() => onMergeLyricWithNext(selectedLyric.id)}
                  title="Merge this sentence with the next lyric sentence"
                >
                  <Layers size={12} /> Merge Next
                </button>
                <button
                  className="btn btn-xs btn-ghost"
                  disabled={selectedLyric.words.length < 2}
                  onClick={() => onExplodeLyricLine(selectedLyric.id)}
                  title="Turn each word into its own independent timeline clip"
                >
                  Explode Words
                </button>
                <button
                  className="btn btn-xs btn-ghost"
                  disabled={selectedLyric.words.length < 2}
                  onClick={() => onRedistributeLyricWords(selectedLyric.id)}
                  title="Evenly redistribute word timestamps across this sentence's span"
                >
                  Even Timing
                </button>
              </div>
            </div>

            {selectedLyric.words.length > 0 && (
              <div className="insp-block">
                <span className="insp-label">
                  Word-by-Word Karaoke Timing ({selectedLyric.words.length})
                </span>
                <div className="lyric-words-editor">
                  {selectedLyric.words.map((w, idx) => {
                    const isWordFocused =
                      selection?.kind === 'lyric' && selection.wordId === w.id;
                    const isWordPlaying =
                      currentTime >= w.start - 0.03 && currentTime <= w.end + 0.03;
                    return (
                      <div
                        key={w.id}
                        className={`lyric-word-row ${w.explicit ? 'explicit' : ''} ${isWordFocused ? 'focused' : ''} ${isWordPlaying ? 'playing' : ''}`}
                      >
                        <button
                          type="button"
                          className="lyric-word-mini-btn"
                          title={`Seek to "${w.text}" (${w.start.toFixed(2)}s)`}
                          onClick={() => onJumpToTime(w.start)}
                        >
                          <Crosshair size={10} />
                        </button>
                        <input
                          className="lyric-word-text-in"
                          type="text"
                          defaultValue={w.text}
                          key={`${w.id}_${w.text}`}
                          onBlur={(e) => {
                            const next = e.target.value.trim();
                            if (next !== w.text) {
                              onUpdateLyricWord(selectedLyric.id, w.id, { text: next });
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') e.currentTarget.blur();
                          }}
                        />
                        <NumericInput
                          className="lyric-word-time-in"
                          step="0.05"
                          min={0}
                          decimals={2}
                          title="Word start (s)"
                          value={w.start}
                          onCommit={(v) =>
                            onUpdateLyricWord(selectedLyric.id, w.id, { start: Math.max(0, v) })
                          }
                        />
                        <span className="lyric-word-dash">–</span>
                        <NumericInput
                          className="lyric-word-time-in"
                          step="0.05"
                          min={0}
                          decimals={2}
                          title="Word end (s)"
                          value={w.end}
                          onCommit={(v) =>
                            onUpdateLyricWord(selectedLyric.id, w.id, {
                              end: Math.max(w.start + 0.03, v),
                            })
                          }
                        />
                        <button
                          type="button"
                          className="lyric-word-mini-btn"
                          title={`Snap "${w.text}" start to playhead (${currentTime.toFixed(2)}s)`}
                          onClick={() =>
                            onUpdateLyricWord(selectedLyric.id, w.id, {
                              start: Math.max(0, currentTime),
                            })
                          }
                        >
                          <SkipBack size={10} />
                        </button>
                        <button
                          type="button"
                          className="lyric-word-mini-btn"
                          disabled={idx < 1}
                          title={
                            idx < 1
                              ? 'Cannot split before the first word'
                              : `Split sentence before "${w.text}"`
                          }
                          onClick={() => onSplitLyricAtWord(selectedLyric.id, idx)}
                        >
                          <Scissors size={10} />
                        </button>
                        <button
                          type="button"
                          className="lyric-word-mini-btn danger"
                          title={`Delete word "${w.text}"`}
                          onClick={() => onDeleteLyricWord(selectedLyric.id, w.id)}
                        >
                          <Trash2 size={10} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="insp-block">
              <span className="insp-label">Shift ALL Lyrics (Global Remix Sync)</span>
              <div className="insp-actions">
                {[-0.5, -0.1, 0.1, 0.5].map((delta) => (
                  <button
                    key={`all_${delta}`}
                    className="btn btn-xs btn-ghost"
                    onClick={() => onShiftAllLyrics(delta)}
                    title="Shift every lyric line in the track together"
                  >
                    {delta > 0 ? `+${delta}s` : `${delta}s`}
                  </button>
                ))}
              </div>
            </div>

            <div className="insp-actions">
              <button
                className="btn btn-xs btn-ghost"
                onClick={() => onJumpToTime(selectedLyric.start)}
              >
                Jump to Line
              </button>
              <button
                className="btn btn-xs btn-ghost"
                onClick={() => onDuplicateLyricNext(selectedLyric.id)}
              >
                <Copy size={12} /> Duplicate
              </button>
              <button
                className="btn btn-xs btn-ghost"
                onClick={() =>
                  onMuteLyricSpan(
                    selectedLyric.start,
                    selectedLyric.end,
                    selectedLyric.text.slice(0, 24)
                  )
                }
              >
                <VolumeX size={12} /> Mute Vocal
              </button>
              <button
                className="btn btn-xs btn-ghost"
                onClick={onAlignFirstLyricToPlayhead}
                title="Shift all lyrics so the first line starts at the current playhead"
              >
                <SkipBack size={12} /> Align 1st Line
              </button>
              <button
                className="btn btn-xs btn-ghost"
                onClick={() => onOpenLyricsAcquire('online')}
                title="Fetch online lyrics (LRCLIB) or run AI vocal-stem transcription"
              >
                <Sparkles size={12} /> Fetch / AI…
              </button>
              <button
                className={`btn btn-xs ${lyricsEdited ? 'btn-primary' : 'btn-ghost'}`}
                onClick={onSyncLyricsToVdj}
                title="Write edited word-by-word lyrics into VirtualDJ extra.db (keeps track as Video, creates automatic backup)"
              >
                <Database size={12} /> Sync to VDJ
              </button>
              <button
                className="btn btn-xs btn-ghost"
                onClick={onSaveLrcFile}
                title="Export external .lrc karaoke file (Save As…)"
              >
                <Save size={12} /> Export .lrc
              </button>
              <button
                className="btn btn-xs btn-danger-soft"
                onClick={() => onDeleteLyricLine(selectedLyric.id)}
              >
                <Trash2 size={12} /> Delete
              </button>
            </div>
              </div>
            )}
          </div>
        )}

        {selectedAutomix && (() => {
          const def = getAutomixPointDef(selectedAutomix.point);
          return (
            <div className="insp-section">
              <button type="button" className="insp-heading insp-heading-btn" onClick={() => toggleSection('automix')}>
                {collapsed['automix'] ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                <Flag size={14} style={{ color: def.color }} />
                <span>VirtualDJ Automix POI</span>
              </button>
              {!collapsed['automix'] && (
                <div className="insp-body">

              <label className="insp-field">
                <span>Automix Point Type</span>
                <select
                  className="snap-select"
                  value={selectedAutomix.point}
                  onChange={(e) =>
                    onUpdateAutomixPoi(selectedAutomix.id, {
                      point: e.target.value as AutomixPointKind,
                    })
                  }
                >
                  {AUTOMIX_POINT_DEFS.map((d) => (
                    <option key={d.point} value={d.point}>
                      {d.label} ({d.point})
                    </option>
                  ))}
                </select>
              </label>

              <p className="insp-hint">{def.description}</p>

              <label className="insp-field">
                <span>Position (s) • {formatTimecode(selectedAutomix.pos)}</span>
                <NumericInput
                  step="0.05"
                  min={0}
                  decimals={4}
                  value={selectedAutomix.pos}
                  onCommit={(v) => onUpdateAutomixPoi(selectedAutomix.id, { pos: Math.max(0, v) })}
                />
              </label>

              <div className="insp-block">
                <span className="insp-label">Quick Position &amp; Nudge</span>
                <div className="insp-actions">
                  <button
                    className="btn btn-xs btn-ghost"
                    onClick={() =>
                      onUpdateAutomixPoi(selectedAutomix.id, { pos: Math.max(0, currentTime) })
                    }
                    title="Move this Automix POI to the current playhead"
                  >
                    Move to Playhead ({formatTimecode(currentTime)})
                  </button>
                </div>
                {beatDuration > 0 && (
                  <div className="insp-actions">
                    <button
                      className="btn btn-xs btn-ghost"
                      onClick={() =>
                        onUpdateAutomixPoi(selectedAutomix.id, {
                          pos: Math.max(0, selectedAutomix.pos - beatDuration * 4),
                        })
                      }
                    >
                      -1 Bar
                    </button>
                    <button
                      className="btn btn-xs btn-ghost"
                      onClick={() =>
                        onUpdateAutomixPoi(selectedAutomix.id, {
                          pos: Math.max(0, selectedAutomix.pos - beatDuration),
                        })
                      }
                    >
                      -1 Beat
                    </button>
                    <button
                      className="btn btn-xs btn-ghost"
                      onClick={() =>
                        onUpdateAutomixPoi(selectedAutomix.id, {
                          pos: selectedAutomix.pos + beatDuration,
                        })
                      }
                    >
                      +1 Beat
                    </button>
                    <button
                      className="btn btn-xs btn-ghost"
                      onClick={() =>
                        onUpdateAutomixPoi(selectedAutomix.id, {
                          pos: selectedAutomix.pos + beatDuration * 4,
                        })
                      }
                    >
                      +1 Bar
                    </button>
                  </div>
                )}
              </div>

              <div className="vfx-script-preview">
                <div>
                  <span className="vfx-tag-on">AM</span>{' '}
                  <code>{`<Poi Pos="${formatVdjNumber(selectedAutomix.pos)}" Type="automix" Point="${selectedAutomix.point}" />`}</code>
                </div>
              </div>

              <div className="insp-actions">
                <button
                  className="btn btn-xs btn-ghost"
                  onClick={() => onJumpToTime(selectedAutomix.pos)}
                >
                  Jump to Point
                </button>
                <button
                  className="btn btn-xs btn-danger-soft"
                  onClick={() => onDeleteAutomixPoi(selectedAutomix.id)}
                >
                  <Trash2 size={12} /> Delete POI
                </button>
              </div>
                </div>
              )}
            </div>
          );
        })()}

        {!selectedVideo && !selectedAudio && !selectedVfx && !selectedSongMap && !selectedAutomix && !selectedLyric && (
          <div className="insp-section">
            <button type="button" className="insp-heading insp-heading-btn" onClick={() => toggleSection('beatgrid')}>
              {collapsed['beatgrid'] ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
              <span>Track Metadata &amp; Beatgrid</span>
            </button>
            {!collapsed['beatgrid'] && (
              <div className="insp-body">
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
              <NumericInput
                step={0.005}
                decimals={4}
                value={phase}
                onCommit={onChangePhase}
              />
            </label>
            <p className="insp-hint">
              Click any video clip to overlay its audio waveform onto A1, auto-align beats/vocals, or slip sync to the millisecond.
            </p>
              </div>
            )}
          </div>
        )}

        {allPois.length > 0 && (
          <div className="insp-section insp-cues">
            <div className="insp-heading insp-cues-header">
              <button type="button" className="insp-heading-btn" onClick={() => toggleSection('cues')}>
                {collapsed['cues'] ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                <Flag size={13} className="text-cyan" />
                <span>VDJ POIs ({allPois.length})</span>
              </button>
              {pureHotCueCount > 0 && (
                <button
                  className="btn btn-xs btn-ghost cue-clear-all-btn"
                  onClick={onClearAllHotCues}
                  title="Delete all VirtualDJ Hot Cues (keeps Remix Points, Beatgrid, Automix, Loops & Action POIs)"
                >
                  <Trash2 size={11} />
                  <span>Clear Cues ({pureHotCueCount})</span>
                </button>
              )}
            </div>
            {!collapsed['cues'] && (
              <div className="insp-body">

            {availablePoiTypes.length > 1 && (
              <div className="poi-filter-bar" role="tablist" aria-label="Filter POIs by type">
                <button
                  type="button"
                  className={`poi-filter-chip ${effectivePoiFilter === 'all' ? 'active' : ''}`}
                  onClick={() => setPoiFilter('all')}
                >
                  All ({allPois.length})
                </button>
                {availablePoiTypes.map((typeKey) => (
                  <button
                    key={typeKey}
                    type="button"
                    className={`poi-filter-chip ${effectivePoiFilter === typeKey ? 'active' : ''}`}
                    onClick={() => setPoiFilter(typeKey)}
                  >
                    {formatPoiTypeLabel(typeKey)} ({poiTypeCounts[typeKey]})
                  </button>
                ))}
              </div>
            )}

            <div className="cue-list">
              {visiblePois.map((cue, idx) => {
                const cueType = (cue.type || 'cue').toLowerCase();
                const cueColor = resolveVdjCueColor(cue);
                const badgeText = getContrastTextColor(cueColor);
                const badgeLabel = getPoiBadgeText(cue);
                const displayName = formatPoiDisplayName(cue);
                const tooltipParts = [
                  `${formatPoiTypeLabel(cueType)} POI: ${displayName}`,
                  `Pos: ${formatTimecode(cue.pos)} (${cue.pos.toFixed(3)}s)`,
                  cue.point ? `Point: ${cue.point}` : null,
                  cue.size ? `Size: ${cue.size} beats` : null,
                  cue.action ? `Action: ${cue.action}` : null,
                ].filter(Boolean);

                return (
                  <div
                    key={`${cueType}-${cue.pos}-${cue.num ?? ''}-${cue.point ?? ''}-${idx}`}
                    className="cue-row"
                    style={{ borderLeft: `3px solid ${cueColor}` }}
                  >
                    <button
                      className="cue-jump-btn"
                      onClick={() => onJumpToTime(cue.pos)}
                      title={tooltipParts.join('\n')}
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
                      <span className="cue-name">{displayName}</span>
                      <span className="cue-type-tag">{formatPoiTypeLabel(cueType)}</span>
                      <span className="cue-time">{formatTimecode(cue.pos)}</span>
                    </button>
                    <button
                      className="btn btn-icon cue-del-btn"
                      onClick={() => onDeleteCue(cue)}
                      title={`Delete ${formatPoiTypeLabel(cueType)} POI "${displayName}"`}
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
        )}
      </div>
    </aside>
  );
};
