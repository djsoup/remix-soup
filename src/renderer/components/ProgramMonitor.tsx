import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Database,
  Eye,
  FilePlus2,
  Film,
  FolderOpen,
  Globe,
  Library,
  Link2,
  Loader2,
  MessageSquareText,
  Mic2,
  MonitorPlay,
  Music2,
  Pause,
  Play,
  PlusCircle,
  Repeat,
  RotateCcw,
  Scissors,
  Search,
  ShieldAlert,
  SkipBack,
  Sparkles,
  Volume2,
  VolumeX,
  Wand2,
} from 'lucide-react';
import type {
  AudioEditClip,
  MediaBinItem,
  StemBundleEntry,
  StemMode,
  TrackLyricsData,
  VideoCacheSummary,
  VideoEditClip,
  VideoFxActionClip,
  VideoLayerState,
} from '../../shared/types';
import { findActiveLyricAtTime } from '../../shared/lyrics';
import { computeLiveVideoFxStyle } from '../../shared/videoFx';
import {
  deckKey,
  type LayerDeckRenderState,
} from '../hooks/usePlaybackEngine';
import {
  formatBarsBeats,
  formatTimecode,
  getClipPlaybackRate,
} from '../../shared/timelineMath';

interface ProgramMonitorProps {
  baseSourcePath: string;
  baseIsVideo: boolean;
  currentTime: number;
  duration: number;
  beatDuration: number;
  phase: number;
  isPlaying: boolean;
  previewEdited: boolean;
  masterVolume: number;
  masterMuted: boolean;
  audioMixBalance: number;
  videoLayers: VideoLayerState[];
  layerDecks: Record<number, LayerDeckRenderState>;
  cacheSummary: VideoCacheSummary | null;
  useCachedProxies: boolean;
  baseStemBundle?: StemBundleEntry;
  baseStemMode: StemMode;
  layerStemUrls: Record<number, string | null>;
  activeVideoClip: VideoEditClip | null;
  activeVideoFx: VideoFxActionClip[];
  activeAudioEdits: AudioEditClip[];
  loopProgress: { editId: string; iteration: number; total: number } | null;
  waveformError: string | null;
  baseAudioRef: React.RefObject<HTMLMediaElement | null>;
  baseAcapellaRef: React.RefObject<HTMLAudioElement | null>;
  baseInstrumentalRef: React.RefObject<HTMLAudioElement | null>;
  layerStemAudioRefs: React.RefObject<Map<number, HTMLAudioElement>>;
  layerDeckRefs: React.RefObject<Map<string, HTMLVideoElement>>;
  sourceBinItem: MediaBinItem | null;
  monitorTab: 'program' | 'source' | 'lyrics';
  lyrics: TrackLyricsData | null;
  showLyricsOverlay: boolean;
  allAudioEdits: AudioEditClip[];
  onToggleLyricsOverlay: () => void;
  onMuteLyricSpan: (start: number, end: number, label: string) => void;
  onMuteAllExplicitLyrics: () => void;
  onOpenLyricsAcquire: (tab: 'online' | 'ai') => void;
  onAlignFirstLyricToPlayhead: () => void;
  onSyncLyricsToVdj: () => void;
  onOpenLibrary?: () => void;
  onOpenFile?: () => void;
  onNewProject?: () => void;
  onChangeMonitorTab: (tab: 'program' | 'source' | 'lyrics') => void;
  onChangeBaseStemMode: (mode: StemMode) => void;
  onLinkBaseStems: () => void;
  onTogglePlay: () => void;
  onSeek: (time: number) => void;
  onTogglePreviewEdited: () => void;
  onChangeMasterVolume: (v: number) => void;
  onToggleMasterMute: () => void;
  onChangeAudioMixBalance: (balance: number) => void;
  onBaseDurationKnown: (dur: number) => void;
  onInsertTrimmedClip: (args: {
    item: MediaBinItem;
    sourcepos: number;
    sourcelen: number;
    targetLength: number;
    mode: 'normal' | 'stretch';
    layer: number;
  }) => void;
}

export const ProgramMonitor: React.FC<ProgramMonitorProps> = ({
  baseSourcePath,
  baseIsVideo,
  currentTime,
  duration,
  beatDuration,
  phase,
  isPlaying,
  previewEdited,
  masterVolume,
  masterMuted,
  audioMixBalance,
  videoLayers,
  layerDecks,
  cacheSummary,
  useCachedProxies,
  baseStemBundle,
  baseStemMode,
  layerStemUrls,
  activeVideoClip,
  activeVideoFx,
  activeAudioEdits,
  loopProgress,
  waveformError,
  baseAudioRef,
  baseAcapellaRef,
  baseInstrumentalRef,
  layerStemAudioRefs,
  layerDeckRefs,
  sourceBinItem,
  monitorTab,
  lyrics,
  showLyricsOverlay,
  allAudioEdits,
  onToggleLyricsOverlay,
  onMuteLyricSpan,
  onMuteAllExplicitLyrics,
  onOpenLyricsAcquire,
  onAlignFirstLyricToPlayhead,
  onSyncLyricsToVdj,
  onOpenLibrary,
  onOpenFile,
  onNewProject,
  onChangeMonitorTab,
  onChangeBaseStemMode,
  onLinkBaseStems,
  onTogglePlay,
  onSeek,
  onTogglePreviewEdited,
  onChangeMasterVolume,
  onToggleMasterMute,
  onChangeAudioMixBalance,
  onBaseDurationKnown,
  onInsertTrimmedClip,
}) => {
  const resolvedBasePath =
    useCachedProxies &&
    baseIsVideo &&
    cacheSummary?.entries[baseSourcePath]?.status === 'ready' &&
    cacheSummary.entries[baseSourcePath]?.proxyPath
      ? cacheSummary.entries[baseSourcePath].proxyPath!
      : baseSourcePath;

  const baseMediaUrl =
    resolvedBasePath &&
    !resolvedBasePath.toLowerCase().endsWith('.vdjcache') &&
    window.vdjApi
      ? window.vdjApi.toMediaUrl(resolvedBasePath)
      : '';

  const srcVideoRef = useRef<HTMLVideoElement | null>(null);
  const [srcTime, setSrcTime] = useState(0);
  const [srcDuration, setSrcDuration] = useState(0);
  const [srcPlaying, setSrcPlaying] = useState(false);
  const [markIn, setMarkIn] = useState(0);
  const [markOut, setMarkOut] = useState(4.5);
  const [targetBeats, setTargetBeats] = useState<number>(8);
  const [stretchMode, setStretchMode] = useState<boolean>(false);
  const [targetLayer, setTargetLayer] = useState<number>(0);
  const safeTargetLayer = videoLayers.some((l) => l.index === targetLayer)
    ? targetLayer
    : (videoLayers[0]?.index ?? 0);

  useEffect(() => {
    if (safeTargetLayer !== targetLayer) {
      setTargetLayer(safeTargetLayer);
    }
  }, [safeTargetLayer, targetLayer]);
  const [lyricQuery, setLyricQuery] = useState<string>('');
  const activeLyricRowRef = useRef<HTMLDivElement | null>(null);

  const activeLyric = useMemo(
    () => findActiveLyricAtTime(lyrics, currentTime),
    [lyrics, currentTime]
  );

  const explicitWordCount = useMemo(
    () => (lyrics ? lyrics.words.filter((w) => w.explicit).length : 0),
    [lyrics]
  );

  const filteredLyricLines = useMemo(() => {
    if (!lyrics) return [];
    const q = lyricQuery.trim().toLowerCase();
    if (!q) return lyrics.lines;
    return lyrics.lines.filter((l) => l.text.toLowerCase().includes(q));
  }, [lyrics, lyricQuery]);

  // Smoothly auto-scroll active lyric line into view inside the Lyrics tab while playing
  useEffect(() => {
    if (monitorTab === 'lyrics' && !lyricQuery && activeLyricRowRef.current) {
      activeLyricRowRef.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [activeLyric.lineIndex, monitorTab, lyricQuery]);

  const isWordMuted = (start: number, end: number): boolean =>
    allAudioEdits.some(
      (e) =>
        e.kind === 'mutevocal' &&
        e.pos <= start + 0.04 &&
        e.pos + e.length >= end - 0.04
    );

  useEffect(() => {
    setSrcTime(0);
    setSrcDuration(0);
    setSrcPlaying(false);
    setMarkIn(0);
    const defaultSrcLen = sourceBinItem?.beatDuration
      ? sourceBinItem.beatDuration * 8
      : beatDuration
        ? beatDuration * 8
        : 4.5;
    setMarkOut(defaultSrcLen);
  }, [sourceBinItem?.id]);

  const srcResolvedPath =
    sourceBinItem &&
    useCachedProxies &&
    cacheSummary?.entries[sourceBinItem.path]?.status === 'ready' &&
    cacheSummary.entries[sourceBinItem.path]?.proxyPath
      ? cacheSummary.entries[sourceBinItem.path].proxyPath!
      : sourceBinItem?.path ?? '';

  const srcUrl =
    srcResolvedPath && window.vdjApi ? window.vdjApi.toMediaUrl(srcResolvedPath) : '';

  const toggleSrcPlay = () => {
    const v = srcVideoRef.current;
    if (!v) return;
    if (v.paused) {
      v.play().catch(() => {});
      setSrcPlaying(true);
    } else {
      v.pause();
      setSrcPlaying(false);
    }
  };

  const handleInsertFromSource = () => {
    if (!sourceBinItem) return;
    const sourcelen = Math.max(0.1, markOut - markIn);
    const targetLength =
      stretchMode && beatDuration > 0 && targetBeats > 0
        ? targetBeats * beatDuration
        : sourcelen;
    onInsertTrimmedClip({
      item: sourceBinItem,
      sourcepos: Math.max(0, markIn),
      sourcelen,
      targetLength,
      mode: stretchMode ? 'stretch' : 'normal',
      layer: safeTargetLayer,
    });
    onChangeMonitorTab('program');
  };

  const stepBeats = (deltaBeats: number) => {
    const step = beatDuration > 0 ? beatDuration * deltaBeats : deltaBeats * 0.5;
    onSeek(currentTime + step);
  };

  const liveFxStyle = previewEdited
    ? computeLiveVideoFxStyle(activeVideoFx, currentTime, beatDuration)
    : { filter: 'none', transform: 'none' };

  const anyVisibleOverlay = videoLayers.some((l) => {
    const deck = layerDecks[l.index];
    if (!l.visible || !deck || !deck.activeHasClip) return false;
    return Boolean(deck.activeSlot === 'A' ? deck.urlA : deck.urlB);
  });

  const mixLabel =
    audioMixBalance <= 0.05
      ? 'Base A1'
      : audioMixBalance >= 0.95
        ? 'Vid Audio'
        : `${Math.round((1 - audioMixBalance) * 100)}/${Math.round(audioMixBalance * 100)}`;

  return (
    <section className="panel monitor-panel">
      <div className="panel-header monitor-header">
        <div className="monitor-tabs">
          <button
            className={`monitor-tab ${monitorTab === 'program' ? 'active' : ''}`}
            onClick={() => onChangeMonitorTab('program')}
          >
            <MonitorPlay size={14} />
            <span>Program Output</span>
          </button>
          <button
            className={`monitor-tab ${monitorTab === 'source' ? 'active' : ''}`}
            onClick={() => onChangeMonitorTab('source')}
            disabled={!sourceBinItem}
            title={
              sourceBinItem
                ? `Trim ${sourceBinItem.name}`
                : 'Select a video clip in Media Bin to trim'
            }
          >
            <Film size={14} />
            <span>
              Source Trimmer{sourceBinItem ? `: ${sourceBinItem.name.slice(0, 22)}` : ''}
            </span>
          </button>
          <button
            className={`monitor-tab ${monitorTab === 'lyrics' ? 'active' : ''}`}
            onClick={() => onChangeMonitorTab('lyrics')}
            title={
              lyrics
                ? `VirtualDJ Synced Lyrics (${lyrics.words.length} words from ${lyrics.source === 'vdj-extra-db' ? 'VirtualDJ extra.db' : '.lrc'})`
                : 'VirtualDJ Lyrics (none cached for this track)'
            }
          >
            <MessageSquareText size={14} />
            <span>Lyrics{lyrics ? ` (${lyrics.lines.length})` : ''}</span>
          </button>
        </div>

        <div className="monitor-header-right">
          {lyrics && (
            <button
              className={`btn btn-xs ${showLyricsOverlay ? 'btn-accent-soft' : 'btn-ghost'}`}
              onClick={onToggleLyricsOverlay}
              title="Toggle live synced VirtualDJ karaoke lyrics overlay on the video preview"
            >
              <MessageSquareText size={11} />
              <span>{showLyricsOverlay ? 'Lyrics ON' : 'Lyrics'}</span>
            </button>
          )}
          {/* VirtualDJ Stems Quick Switcher for Base Track A1 */}
          <div className="stem-switch-group" title="VirtualDJ Stems for Base Track (A1) — switches playback, waveform, and auto-align!">
            <span className="stem-group-tag">A1</span>
            {baseStemBundle?.status === 'ready' ? (
              <div className="stem-pills">
                <button
                  className={`stem-pill ${baseStemMode === 'full' ? 'active' : ''}`}
                  onClick={() => onChangeBaseStemMode('full')}
                >
                  Full
                </button>
                <button
                  className={`stem-pill stem-aca ${baseStemMode === 'acapella' ? 'active' : ''}`}
                  onClick={() => onChangeBaseStemMode('acapella')}
                  title="Isolate VirtualDJ Vocal Stem (Acapella)"
                >
                  <Mic2 size={11} /> Aca
                </button>
                <button
                  className={`stem-pill stem-inst ${baseStemMode === 'instrumental' ? 'active' : ''}`}
                  onClick={() => onChangeBaseStemMode('instrumental')}
                  title="Isolate VirtualDJ Instrumental (Instruments + Bass + Drums)"
                >
                  <Music2 size={11} /> Inst
                </button>
              </div>
            ) : baseStemBundle?.status === 'extracting' ? (
              <span className="stem-extracting-pill">
                <Loader2 size={11} className="spin" /> Stems…
              </span>
            ) : (
              <button
                className="btn btn-xs btn-ghost"
                onClick={onLinkBaseStems}
                disabled={!baseSourcePath}
                title="No .vdjstems file found next to base track — click to link a VirtualDJ .vdjstems file"
              >
                <Link2 size={11} /> Link Stems
              </button>
            )}
          </div>

          <button
            className={`btn btn-xs ${previewEdited ? 'btn-accent-soft' : 'btn-ghost'}`}
            onClick={onTogglePreviewEdited}
            title="Toggle between Edited Output (applies cuts/loops/censor) and Raw Source"
          >
            <Eye size={12} />
            <span>{previewEdited ? 'Edited' : 'Raw'}</span>
          </button>
        </div>
      </div>

      <div className="monitor-viewport-wrap">
        <div
          className="monitor-viewport"
          style={{ display: monitorTab === 'program' ? 'flex' : 'none' }}
        >
          <div
            className="viewport-video-stage"
            style={{
              filter: liveFxStyle.filter,
              transform: liveFxStyle.transform,
            }}
          >
            {baseIsVideo ? (
              <video
                ref={baseAudioRef as React.RefObject<HTMLVideoElement>}
                src={baseMediaUrl || undefined}
                className={`viewport-video ${anyVisibleOverlay ? 'dimmed-underlay' : ''}`}
                playsInline
                onLoadedMetadata={(e) => {
                  const d = e.currentTarget.duration;
                  if (Number.isFinite(d) && d > 0) onBaseDurationKnown(d);
                }}
              />
            ) : (
              <audio
                ref={baseAudioRef as React.RefObject<HTMLAudioElement>}
                src={baseMediaUrl || undefined}
                onLoadedMetadata={(e) => {
                  const d = e.currentTarget.duration;
                  if (Number.isFinite(d) && d > 0) onBaseDurationKnown(d);
                }}
              />
            )}

            {/* Synced VirtualDJ Base Track Stem Elements (Zero-Latency Full/Acapella/Instrumental Switching) */}
            <audio
              ref={baseAcapellaRef}
              src={
                baseStemBundle?.status === 'ready' &&
                baseStemBundle.acapellaPath &&
                window.vdjApi
                  ? window.vdjApi.toMediaUrl(baseStemBundle.acapellaPath)
                  : undefined
              }
              preload="auto"
            />
            <audio
              ref={baseInstrumentalRef}
              src={
                baseStemBundle?.status === 'ready' &&
                baseStemBundle.instrumentalPath &&
                window.vdjApi
                  ? window.vdjApi.toMediaUrl(baseStemBundle.instrumentalPath)
                  : undefined
              }
              preload="auto"
            />
            {/* Per-Video-Layer Companion Stem Audio Elements (V1, V2, V3 independent stems!) */}
            {videoLayers.map((layer) => (
              <audio
                key={`stem-aud-${layer.index}`}
                ref={(el) => {
                  const map = layerStemAudioRefs.current;
                  if (!map) return;
                  if (el) map.set(layer.index, el);
                  else map.delete(layer.index);
                }}
                src={layerStemUrls[layer.index] || undefined}
                preload="auto"
              />
            ))}

            {/* Double-Buffered A/B Lookahead Multi-Layer Video Elements (V1 bottom -> V2 -> V3 top) */}
            {videoLayers.map((layer) => {
              const deck = layerDecks[layer.index];
              const showA =
                layer.visible &&
                Boolean(deck?.activeHasClip) &&
                deck?.activeSlot === 'A' &&
                Boolean(deck?.urlA);
              const showB =
                layer.visible &&
                Boolean(deck?.activeHasClip) &&
                deck?.activeSlot === 'B' &&
                Boolean(deck?.urlB);
              const keyA = deckKey(layer.index, 'A');
              const keyB = deckKey(layer.index, 'B');
              return (
                <React.Fragment key={layer.index}>
                  <video
                    ref={(el) => {
                      const map = layerDeckRefs.current;
                      if (!map) return;
                      if (el) map.set(keyA, el);
                      else map.delete(keyA);
                    }}
                    src={deck?.urlA || undefined}
                    preload="auto"
                    playsInline
                    className="viewport-video overlay-video"
                    style={{
                      zIndex: layer.index * 2 + (showA ? 2 : 1),
                      opacity: showA ? 1 : 0,
                      pointerEvents: 'none',
                    }}
                  />
                  <video
                    ref={(el) => {
                      const map = layerDeckRefs.current;
                      if (!map) return;
                      if (el) map.set(keyB, el);
                      else map.delete(keyB);
                    }}
                    src={deck?.urlB || undefined}
                    preload="auto"
                    playsInline
                    className="viewport-video overlay-video"
                    style={{
                      zIndex: layer.index * 2 + (showB ? 2 : 1),
                      opacity: showB ? 1 : 0,
                      pointerEvents: 'none',
                    }}
                  />
                </React.Fragment>
              );
            })}
          </div>

          {!anyVisibleOverlay && !baseIsVideo && (
            <div className="viewport-placeholder">
              {baseSourcePath ? (
                <>
                  <Film size={32} className="text-muted" />
                  <div className="placeholder-title">
                    {baseSourcePath.split(/[\\/]/).pop()}
                  </div>
                  <div className="placeholder-sub">
                    {waveformError
                      ? waveformError
                      : 'No visible video clip at playhead — drag a video clip onto V1/V2'}
                  </div>
                </>
              ) : (
                <>
                  <img src="./icon.png" alt="Blood Soup" className="empty-brand-icon" />
                  <div className="placeholder-title">Blood Soup Studio</div>
                  <div className="empty-brand-tagline">Bone-Clean Edits. Blood-Fast Engine.</div>
                  <div className="placeholder-sub">
                    {waveformError
                      ? waveformError
                      : 'Open a VirtualDJ song, edit file, or start a fresh .vdjedit timeline.'}
                  </div>
                  {(onOpenLibrary || onOpenFile || onNewProject) && (
                    <div className="bs-empty-actions">
                      {onOpenLibrary && (
                        <button className="btn btn-primary" onClick={onOpenLibrary}>
                          <Library size={14} />
                          <span>Browse VDJ Songs</span>
                        </button>
                      )}
                      {onOpenFile && (
                        <button className="btn btn-accent-soft" onClick={onOpenFile}>
                          <FolderOpen size={14} />
                          <span>Open .vdjedit</span>
                        </button>
                      )}
                      {onNewProject && (
                        <button className="btn btn-ghost" onClick={onNewProject}>
                          <FilePlus2 size={14} />
                          <span>New Project</span>
                        </button>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* Live HUD Badges */}
          <div className="viewport-hud-top">
            {baseStemBundle?.status === 'ready' && baseStemMode !== 'full' && (
              <div className={`hud-pill ${baseStemMode === 'acapella' ? 'hud-stem-aca' : 'hud-stem-inst'}`}>
                {baseStemMode === 'acapella' ? <Mic2 size={11} /> : <Music2 size={11} />}
                <span>A1: {baseStemMode === 'acapella' ? 'ACAPELLA' : 'INSTRUMENTAL'}</span>
              </div>
            )}
            {videoLayers
              .filter((l) => l.stemMode !== 'full' && Boolean(layerStemUrls[l.index]))
              .map((l) => (
                <div
                  key={`hud-stem-${l.index}`}
                  className={`hud-pill ${l.stemMode === 'acapella' ? 'hud-stem-aca' : 'hud-stem-inst'}`}
                >
                  {l.stemMode === 'acapella' ? <Mic2 size={11} /> : <Music2 size={11} />}
                  <span>
                    V{l.index + 1}: {l.stemMode === 'acapella' ? 'ACAPELLA' : 'INSTRUMENTAL'}
                  </span>
                </div>
              ))}
            {activeVideoClip && (
              <div className="hud-pill hud-video">
                <Film size={11} />
                <span>
                  V{(activeVideoClip.layer ?? 0) + 1}:{' '}
                  {activeVideoClip.source.split(/[\\/]/).pop()}
                </span>
                {activeVideoClip.mode === 'stretch' && (
                  <strong>{getClipPlaybackRate(activeVideoClip).toFixed(2)}×</strong>
                )}
              </div>
            )}

            {previewEdited &&
              activeVideoFx.map((fx) => (
                <div key={fx.id} className="hud-pill hud-vfx">
                  <Wand2 size={11} />
                  <span>VFX: {fx.label.toUpperCase()}</span>
                </div>
              ))}

            {previewEdited &&
              activeAudioEdits.map((ed) => (
                <div key={ed.id} className={`hud-pill hud-audio-${ed.kind}`}>
                  {ed.kind === 'cut' && <Scissors size={11} />}
                  {ed.kind === 'mutevocal' && <VolumeX size={11} />}
                  {ed.kind === 'reverse' && <RotateCcw size={11} />}
                  {ed.kind === 'loop' && <Repeat size={11} />}
                  <span>
                    {ed.kind === 'cut'
                      ? 'CUT'
                      : ed.kind === 'mutevocal'
                        ? 'MUTE VOCAL'
                        : ed.kind === 'reverse'
                          ? 'REVERSE'
                          : loopProgress && loopProgress.editId === ed.id
                            ? `LOOP ${loopProgress.iteration}/${loopProgress.total}`
                            : `LOOP ×${ed.loop ?? 2}`}
                  </span>
                </div>
              ))}
          </div>

          {/* Live Synced VirtualDJ Karaoke Lyrics Overlay */}
          {showLyricsOverlay && lyrics && (activeLyric.line || activeLyric.nextLine) && (
            <div className="viewport-lyrics-overlay">
              {activeLyric.line ? (
                <div className="lyrics-overlay-current">
                  {activeLyric.line.words.map((w, idx) => {
                    const isCurrent = idx === activeLyric.activeWordIndex;
                    const isSung = idx < activeLyric.activeWordIndex;
                    const muted = previewEdited && isWordMuted(w.start, w.end);
                    return (
                      <span
                        key={w.id}
                        className={`lyrics-overlay-word ${isCurrent ? 'current' : isSung ? 'sung' : ''} ${w.explicit ? 'explicit' : ''} ${muted ? 'muted' : ''}`}
                        style={
                          isCurrent
                            ? ({
                                '--word-progress': `${Math.round(activeLyric.wordProgress * 100)}%`,
                              } as React.CSSProperties)
                            : undefined
                        }
                      >
                        {w.text}{' '}
                      </span>
                    );
                  })}
                </div>
              ) : (
                <div className="lyrics-overlay-leadin">♪</div>
              )}
              {activeLyric.nextLine && (
                <div className="lyrics-overlay-next">{activeLyric.nextLine.text}</div>
              )}
            </div>
          )}
        </div>

        {/* VirtualDJ Synced Lyrics Browser & 1-Click Vocal Censor Tab */}
        {monitorTab === 'lyrics' && (
          <div className="monitor-viewport lyrics-viewport">
            {!lyrics ? (
              <div className="viewport-placeholder">
                <MessageSquareText size={32} className="text-muted" />
                <div className="placeholder-title">No lyrics loaded for this track yet</div>
                <div className="placeholder-sub">
                  Fetch synced lyrics free from <strong>LRCLIB</strong> or run built-in <strong>AI Vocal-Stem Transcription</strong> (uses VirtualDJ&apos;s isolated vocal stem when available).
                </div>
                <div className="lyrics-empty-actions">
                  <button
                    className="btn btn-xs btn-primary"
                    disabled={!baseSourcePath}
                    onClick={() => onOpenLyricsAcquire('online')}
                  >
                    <Globe size={12} />
                    <span>Fetch Online (LRCLIB)</span>
                  </button>
                  <button
                    className="btn btn-xs btn-accent-soft"
                    disabled={!baseSourcePath}
                    onClick={() => onOpenLyricsAcquire('ai')}
                  >
                    <Mic2 size={12} />
                    <span>AI Transcribe Vocals</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="lyrics-panel-body">
                <div className="lyrics-toolbar">
                  <div className="lyrics-search-wrap">
                    <Search size={12} />
                    <input
                      type="text"
                      className="lyrics-search-input"
                      placeholder="Search lyrics or words…"
                      value={lyricQuery}
                      onChange={(e) => setLyricQuery(e.target.value)}
                    />
                  </div>
                  <span className="lyrics-meta-badge">
                    {lyrics.source === 'vdj-extra-db'
                      ? 'VDJ extra.db'
                      : lyrics.source === 'online'
                        ? 'LRCLIB'
                        : lyrics.source === 'ai-whisper'
                          ? 'AI Whisper'
                          : '.lrc'}{' '}
                    • {lyrics.words.length} words
                  </span>
                  <button
                    className="btn btn-xs btn-ghost"
                    onClick={() => onOpenLyricsAcquire('online')}
                    title="Fetch or replace lyrics from LRCLIB or AI Vocal-Stem Whisper"
                  >
                    <Sparkles size={11} />
                    <span>Fetch / AI</span>
                  </button>
                  <button
                    className="btn btn-xs btn-ghost"
                    onClick={onAlignFirstLyricToPlayhead}
                    title="Globally shift all lyrics so the first line starts right at the current playhead"
                  >
                    <SkipBack size={11} />
                    <span>Align 1st Line</span>
                  </button>
                  <button
                    className="btn btn-xs btn-accent-soft"
                    onClick={onSyncLyricsToVdj}
                    title="Save word-by-word #CUSTOM lyrics into VirtualDJ extra.db (or private draft if VDJ is open)"
                  >
                    <Database size={11} />
                    <span>Save to VDJ</span>
                  </button>
                  {explicitWordCount > 0 && (
                    <button
                      className="btn btn-xs btn-mutevocal"
                      onClick={onMuteAllExplicitLyrics}
                      title="Drop precision Track Cleaner <mutevocal> blocks over every flagged explicit word"
                    >
                      <ShieldAlert size={11} />
                      <span>Mute {explicitWordCount} Explicit</span>
                    </button>
                  )}
                </div>

                <div className="lyrics-scroll-list">
                  {filteredLyricLines.map((line) => {
                    const isActive = activeLyric.line?.id === line.id;
                    return (
                      <div
                        key={line.id}
                        ref={isActive ? activeLyricRowRef : null}
                        className={`lyrics-row ${isActive ? 'active' : ''} ${line.hasExplicit ? 'has-explicit' : ''}`}
                      >
                        <button
                          className="lyrics-time-btn"
                          onClick={() => onSeek(line.start)}
                          title={`Jump playhead to ${formatTimecode(line.start)}`}
                        >
                          {formatTimecode(line.start)}
                        </button>
                        <div className="lyrics-words-wrap">
                          {line.words.map((w, idx) => {
                            const isActiveWord = isActive && idx === activeLyric.activeWordIndex;
                            const muted = isWordMuted(w.start, w.end);
                            return (
                              <button
                                key={w.id}
                                className={`lyric-word-chip ${isActiveWord ? 'active' : ''} ${w.explicit ? 'explicit' : ''} ${muted ? 'muted' : ''}`}
                                onClick={(e) => {
                                  if (e.shiftKey) {
                                    onMuteLyricSpan(w.start, w.end, w.text);
                                  } else {
                                    onSeek(w.start);
                                  }
                                }}
                                onContextMenu={(e) => {
                                  e.preventDefault();
                                  onMuteLyricSpan(w.start, w.end, w.text);
                                }}
                                title={`${w.text} (${formatTimecode(w.start)}–${formatTimecode(w.end)})\nClick: Jump playhead • Shift+Click or Right-Click: Mute Vocal`}
                              >
                                {w.text}
                              </button>
                            );
                          })}
                        </div>
                        <button
                          className="btn btn-xs btn-ghost lyrics-mute-btn"
                          onClick={() =>
                            onMuteLyricSpan(
                              line.start,
                              line.end,
                              line.text.slice(0, 24)
                            )
                          }
                          title="Mute vocals (<mutevocal>) across this entire lyric line"
                        >
                          <VolumeX size={11} />
                        </button>
                      </div>
                    );
                  })}
                </div>
                <div className="lyrics-footer-hint">
                  Click any word to seek • <strong>Shift+Click</strong> or <strong>Right-Click</strong> any word to drop a precision <code>&lt;mutevocal&gt;</code> censor edit
                </div>
              </div>
            )}
          </div>
        )}

        {/* Source Clip Trimmer Viewport */}
        {monitorTab === 'source' && sourceBinItem && (
          <div className="monitor-viewport source-viewport">
            <video
              ref={srcVideoRef}
              src={srcUrl || undefined}
              className="viewport-video"
              playsInline
              onLoadedMetadata={(e) => {
                const d = e.currentTarget.duration;
                if (Number.isFinite(d) && d > 0) {
                  setSrcDuration(d);
                  setMarkOut((prev) => Math.min(d, Math.max(0.5, prev)));
                }
              }}
              onTimeUpdate={(e) => setSrcTime(e.currentTarget.currentTime)}
              onEnded={() => setSrcPlaying(false)}
            />
            <div className="source-trim-overlay">
              <div className="source-scrubber-row">
                <button className="btn btn-icon" onClick={toggleSrcPlay}>
                  {srcPlaying ? <Pause size={14} /> : <Play size={14} />}
                </button>
                <input
                  type="range"
                  className="source-range"
                  min={0}
                  max={Math.max(0.1, srcDuration)}
                  step={0.01}
                  value={srcTime}
                  onChange={(e) => {
                    const t = parseFloat(e.target.value);
                    setSrcTime(t);
                    if (srcVideoRef.current) srcVideoRef.current.currentTime = t;
                  }}
                />
                <span className="timecode-mini">{formatTimecode(srcTime)}</span>
              </div>

              <div className="source-controls-row">
                <button
                  className="btn btn-xs btn-ghost"
                  onClick={() => {
                    setMarkIn(srcTime);
                    if (markOut <= srcTime + 0.1) {
                      setMarkOut(
                        Math.min(
                          srcDuration || srcTime + 10,
                          srcTime + (beatDuration ? beatDuration * 8 : 4)
                        )
                      );
                    }
                  }}
                >
                  Mark In ({formatTimecode(markIn)})
                </button>
                <button
                  className="btn btn-xs btn-ghost"
                  onClick={() => {
                    if (srcTime > markIn + 0.05) setMarkOut(srcTime);
                  }}
                >
                  Mark Out ({formatTimecode(markOut)})
                </button>
                <button
                  className="btn btn-xs btn-ghost"
                  onClick={() => {
                    setMarkIn(0);
                    if (srcDuration > 0) setMarkOut(srcDuration);
                  }}
                  title="Select full original video length to align against remix audio"
                >
                  Full Video
                </button>

                <select
                  className="snap-select"
                  value={safeTargetLayer}
                  onChange={(e) => setTargetLayer(Number(e.target.value))}
                  title="Target video layer"
                >
                  {videoLayers.map((l) => (
                    <option key={l.index} value={l.index}>
                      Layer V{l.index + 1}
                    </option>
                  ))}
                </select>

                <label className="inline-check">
                  <input
                    type="checkbox"
                    checked={stretchMode}
                    onChange={(e) => setStretchMode(e.target.checked)}
                  />
                  <span>Stretch</span>
                </label>

                {stretchMode && (
                  <select
                    className="snap-select"
                    value={targetBeats}
                    onChange={(e) => setTargetBeats(Number(e.target.value))}
                    title="Target clip length on timeline in beats"
                  >
                    <option value={2}>2 Beats</option>
                    <option value={4}>4 Beats</option>
                    <option value={8}>8 Beats</option>
                    <option value={16}>16 Beats</option>
                    <option value={32}>32 Beats</option>
                  </select>
                )}

                <button className="btn btn-xs btn-primary" onClick={handleInsertFromSource}>
                  <PlusCircle size={13} />
                  <span>Insert at Playhead</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Program Transport + Dual Audio Mix Bar */}
      <div className="transport-bar">
        <div className="transport-timecodes">
          <div className="transport-lcd-group">
            <span className="timecode-main">{formatTimecode(currentTime)}</span>
            <span className="timecode-slash">/</span>
            <span className="timecode-total">{formatTimecode(duration)}</span>
            <span className="barbeat-pill" title="Bar.Beat position">
              Bar {formatBarsBeats(currentTime, beatDuration, phase)}
            </span>
          </div>
        </div>

        <div className="transport-controls">
          <button
            className="btn btn-icon"
            onClick={() => onSeek(0)}
            title="Return to start (Home)"
          >
            <SkipBack size={15} />
          </button>
          <button
            className="btn btn-icon"
            onClick={() => stepBeats(-4)}
            title="Back 4 beats (Shift+Left)"
          >
            <ChevronLeft size={15} />
            <span className="mini-step">4</span>
          </button>
          <button
            className="btn btn-icon"
            onClick={() => stepBeats(-1)}
            title="Back 1 beat (Left)"
          >
            <ChevronLeft size={15} />
          </button>
          <button
            className="btn btn-play"
            onClick={onTogglePlay}
            title="Play / Pause (Space)"
          >
            {isPlaying ? <Pause size={16} /> : <Play size={16} />}
          </button>
          <button
            className="btn btn-icon"
            onClick={() => stepBeats(1)}
            title="Forward 1 beat (Right)"
          >
            <ChevronRight size={15} />
          </button>
          <button
            className="btn btn-icon"
            onClick={() => stepBeats(4)}
            title="Forward 4 beats (Shift+Right)"
          >
            <span className="mini-step">4</span>
            <ChevronRight size={15} />
          </button>
        </div>

        <div className="transport-audio-right">
          {/* Dual Audio Mix Balance (A1 Remix vs Original Video Clip Audio) */}
          <div
            className="audio-mix-pill"
            title="Blend between Base Remix Audio (A1) and Original Video Clip Audio (unmute a V-layer speaker to hear video audio!)"
          >
            <span className="mix-end">A1</span>
            <input
              type="range"
              className="mix-slider"
              min={0}
              max={1}
              step={0.05}
              value={audioMixBalance}
              onChange={(e) => onChangeAudioMixBalance(parseFloat(e.target.value))}
            />
            <span className="mix-end mix-end-vid">VID</span>
            <span className="mix-readout">{mixLabel}</span>
          </div>

          <div className="transport-volume">
            <button className="btn btn-icon" onClick={onToggleMasterMute} title="Master Mute">
              {masterMuted || masterVolume === 0 ? <VolumeX size={15} /> : <Volume2 size={15} />}
            </button>
            <input
              type="range"
              className="volume-slider"
              min={0}
              max={1}
              step={0.02}
              value={masterMuted ? 0 : masterVolume}
              onChange={(e) => onChangeMasterVolume(parseFloat(e.target.value))}
            />
          </div>
        </div>
      </div>
    </section>
  );
};
