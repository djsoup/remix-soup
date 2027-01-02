import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  ClipboardPaste,
  Copy,
  CopyPlus,
  Crosshair,
  Database,
  Eraser,
  Eye,
  EyeOff,
  Gauge,
  Globe,
  Layers,
  Maximize2,
  Mic2,
  MousePointer2,
  MoveHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Repeat,
  RotateCcw,
  Save,
  Scissors,
  SkipBack,
  Sparkles,
  SplitSquareHorizontal,
  Trash2,
  Volume2,
  VolumeX,
  Wand2,
  Waves,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  AudioEditClip,
  AppTheme,
  AudioEditKind,
  AutomixPoiMarker,
  AutomixPointKind,
  EditTool,
  LyricLine,
  LyricWord,
  SelectionItem,
  SelectionTarget,
  SnapDivision,
  SongMapKind,
  SongMapMarker,
  StemBundleEntry,
  StemMode,
  TimelineClipboardItem,
  TrackLyricsData,
  VdjCuePoint,
  VideoCacheSummary,
  VideoEditClip,
  VideoFxActionClip,
  VideoFxPresetId,
  VideoLayerState,
} from '../../shared/types';
import {
  getAllVideoFxPresets,
  getVideoFxPreset,
  type VideoFxPresetDef,
} from '../../shared/videoFx';
import { resolveVdjCueColor, SONG_MAP_PRESETS } from '../../shared/songMaps';
import {
  AUTOMIX_POINT_DEFS,
  getAutomixPointDef,
  suggestNextAutomixPoint,
} from '../../shared/automix';
import { selectionItemKey } from '../../shared/selection';
import type { WaveformEntry } from '../hooks/useWaveformStore';
import {
  applyRippleMove,
  applyRippleTrimLeft,
  applyRippleTrimRight,
  clamp,
  formatTimecode,
  getClipPlaybackRate,
  snapTime,
} from '../../shared/timelineMath';

function getCssToken(name: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

interface ClipWaveformProps {
  clip: VideoEditClip;
  entry?: WaveformEntry;
  clipLeftPx: number;
  widthPx: number;
  heightPx: number;
  viewStartX: number;
  viewEndX: number;
  theme?: AppTheme;
}

const ClipWaveformCanvas: React.FC<ClipWaveformProps> = React.memo(
  ({ clip, entry, clipLeftPx, widthPx, heightPx, viewStartX, viewEndX, theme }) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      const clipEndPx = clipLeftPx + widthPx;
      const visStart = Math.max(clipLeftPx, viewStartX);
      const visEnd = Math.min(clipEndPx, viewEndX);
      const visW = Math.min(4096, Math.max(0, Math.ceil(visEnd - visStart)));
      const h = Math.max(12, Math.round(heightPx));

      if (visW < 2 || !entry || entry.peaks.length === 0) {
        canvas.width = 1;
        canvas.height = 1;
        canvas.style.width = '0px';
        canvas.style.height = '0px';
        return;
      }

      const offsetInClip = visStart - clipLeftPx;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.max(1, Math.round(visW * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      canvas.style.width = `${visW}px`;
      canvas.style.height = `${h}px`;
      canvas.style.transform = `translate3d(${offsetInClip}px, 0, 0)`;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, visW, h);

      const peaks = entry.peaks;
      const pps = entry.peaksPerSec;
      const rate = getClipPlaybackRate(clip);
      const midY = h * 0.56;
      const maxH = h * 0.72;

      ctx.fillStyle = getCssToken('--clip-wave', 'rgba(244, 63, 94, 0.56)');
      const step = visW > 1800 ? 2 : 1;
      for (let x = 0; x < visW; x += step) {
        const tOffset = ((offsetInClip + x) / Math.max(1, widthPx)) * clip.length;
        const srcTime = clip.sourcepos + tOffset * rate;
        const idx = Math.floor(srcTime * pps);
        if (idx < 0 || idx >= peaks.length) continue;
        const amp = peaks[idx];
        const barH = Math.max(1, amp * maxH);
        ctx.fillRect(x, midY - barH / 2, step, barH);
      }
    }, [
      clip.sourcepos,
      clip.length,
      clip.sourcelen,
      clip.mode,
      entry,
      clipLeftPx,
      widthPx,
      heightPx,
      viewStartX,
      viewEndX,
      theme,
    ]);

    return <canvas ref={canvasRef} className="clip-wave-canvas" />;
  }
);

interface TimelineProps {
  theme?: AppTheme;
  duration: number;
  currentTime: number;
  beatDuration: number;
  phase: number;
  snapDivision: SnapDivision;
  tool: EditTool;
  cues: VdjCuePoint[];
  onDeleteCue?: (cue: VdjCuePoint) => void;
  baseWaveform?: WaveformEntry;
  waveformStore: Record<string, WaveformEntry>;
  stemsMap: Record<string, StemBundleEntry>;
  baseSourcePath: string;
  baseStemMode: StemMode;
  resolveClipWaveformPath?: (sourcePath: string, layerIdx: number) => string;
  cacheSummary: VideoCacheSummary | null;
  useCachedProxies: boolean;
  videoLayers: VideoLayerState[];
  videoClips: VideoEditClip[];
  videoFxClips: VideoFxActionClip[];
  videoFxPresets?: VideoFxPresetDef[];
  onRefreshVideoFx?: () => void;
  songMaps: SongMapMarker[];
  songMapSourceInfo?: {
    source: 'vdj-database-xml' | 'vdj-extra-db' | 'draft' | 'vdjedit' | 'detected' | 'manual';
    pendingSync?: boolean;
  } | null;
  songMapSyncing?: boolean;
  songMapVdjRunningPrompt?: string | null;
  onDismissSongMapPrompt?: () => void;
  automixPois: AutomixPoiMarker[];
  lyrics: TrackLyricsData | null;
  lyricsEdited?: boolean;
  onMuteLyricSpan: (start: number, end: number, label: string) => void;
  onMoveResizeLyric: (
    lineId: string,
    patch: { moveStart?: number; start?: number; end?: number },
    commitHistory: boolean
  ) => void;
  onMoveResizeLyricWord: (
    lineId: string,
    wordId: string,
    patch: { moveStart?: number; ripple?: boolean; start?: number; end?: number },
    commitHistory: boolean
  ) => void;
  onUpdateLyricWord: (
    lineId: string,
    wordId: string,
    patch: Partial<Pick<LyricWord, 'text' | 'start' | 'end'>>
  ) => void;
  onDeleteLyricWord: (lineId: string, wordId: string) => void;
  onUpdateLyricText: (lineId: string, text: string) => void;
  onAddLyricLine: (atPos?: number, initialText?: string) => string;
  onSplitLyricAt: (lineId: string, splitPos: number) => void;
  onSplitLyricAtWord: (lineId: string, wordIndex: number) => void;
  onExplodeLyricLine: (lineId: string) => void;
  onMergeLyricWithNext: (lineId: string) => void;
  onRedistributeLyricWords: (lineId: string) => void;
  tapSyncState: { lineId: string; wordIndex: number } | null;
  onStartTapSync: (lineId: string) => void;
  onTapSyncStamp: () => void;
  onFinishTapSync: (commit: boolean) => void;
  onShiftAllLyrics: (deltaSec: number) => void;
  onSaveLrcFile: () => void;
  onSyncLyricsToVdj: () => void;
  onOpenLyricsAcquire: (tab: 'online' | 'ai') => void;
  onAlignFirstLyricToPlayhead: () => void;
  audioEdits: AudioEditClip[];
  selection: SelectionTarget;
  multiSelection: SelectionItem[];
  clipboard: TimelineClipboardItem | null;
  baseAudioMuted: boolean;
  baseAudioSolo: boolean;
  showWaveformOverlay: boolean;
  onToggleWaveformOverlay: () => void;
  onToggleBaseAudioMute: () => void;
  onToggleBaseAudioSolo: () => void;
  onChangeBaseStemMode: (mode: StemMode) => void;
  onChangeLayerStemMode: (layerIdx: number, mode: StemMode) => void;
  onAddVideoLayer: () => void;
  onToggleLayerVisible: (layerIdx: number) => void;
  onToggleLayerAudioMute: (layerIdx: number) => void;
  onToggleLayerAudioSolo: (layerIdx: number) => void;
  onSelect: (sel: SelectionTarget) => void;
  onSetMultiSelection: (items: SelectionItem[]) => void;
  onToggleSelectItem: (item: SelectionItem) => void;
  onMultiMove: (
    items: SelectionItem[],
    deltaSec: number,
    origSnapshot: {
      videoClips: VideoEditClip[];
      videoFxClips: VideoFxActionClip[];
      audioEdits: AudioEditClip[];
      songMaps: SongMapMarker[];
      automixPois: AutomixPoiMarker[];
      lyrics: TrackLyricsData | null;
    },
    commitHistory: boolean
  ) => void;
  onChangeTool: (tool: EditTool) => void;
  onSeek: (time: number) => void;
  onReloadVdjSongMap: () => void;
  onAutoDetectSongMaps: () => void;
  onAddSongMap: (kind: SongMapKind, atPos?: number) => void;
  onMoveSongMap: (sectionId: string, newPos: number, commitHistory: boolean) => void;
  onSyncSongMapToVdj: (options?: { draftOnly?: boolean; force?: boolean }) => void;
  onAddAutomixPoi: (point: AutomixPointKind, atPos?: number) => void;
  onMoveAutomixPoi: (amxId: string, newPos: number, commitHistory: boolean) => void;
  onAddVideoFx: (preset: VideoFxPresetId, beatsLength: number, atPos?: number) => void;
  onAddAudioEdit: (kind: AudioEditKind, beatsLength: number, atPos?: number) => void;
  onSplitAtPlayhead: () => void;
  onSplitVideoAt: (clipId: string, splitPos: number) => void;
  onSplitAudioAt: (editId: string, splitPos: number) => void;
  onMoveResizeVideo: (
    clipId: string,
    patch: Partial<VideoEditClip>,
    commitHistory: boolean
  ) => void;
  onReplaceVideoClips: (nextClips: VideoEditClip[], commitHistory: boolean) => void;
  onMoveResizeVideoFx: (
    fxId: string,
    patch: Partial<VideoFxActionClip>,
    commitHistory: boolean
  ) => void;
  onMoveResizeAudio: (
    editId: string,
    patch: Partial<AudioEditClip>,
    commitHistory: boolean
  ) => void;
  onCopyClip: (target?: SelectionTarget) => void;
  onCutClip: (target?: SelectionTarget, forceRipple?: boolean) => void;
  onPasteClip: (opts?: { atPos?: number; targetLayer?: number }) => void;
  onDuplicateClip: (target?: SelectionTarget) => void;
  onDeleteTarget: (target: NonNullable<SelectionTarget>, forceRipple?: boolean) => void;
  onAutoAlignVideoClip: (clipId: string) => void;
  onResetVideoSpeed: (clipId: string) => void;
  onDropBinItemAt: (binId: string, pos: number, layer: number) => void;
}

type TimelineContextMenuTarget =
  | { kind: 'video'; clip: VideoEditClip }
  | { kind: 'vfx'; clip: VideoFxActionClip }
  | { kind: 'audio'; clip: AudioEditClip }
  | { kind: 'songmap'; clip: SongMapMarker }
  | { kind: 'automix'; clip: AutomixPoiMarker }
  | { kind: 'lyric'; clip: LyricLine }
  | { kind: 'lyric-word'; line: LyricLine; word: LyricWord; wordIndex: number }
  | { kind: 'lane-video'; layerIndex: number }
  | { kind: 'lane-vfx' }
  | { kind: 'lane-audio' }
  | { kind: 'lane-songmap' }
  | { kind: 'lane-automix' }
  | { kind: 'lane-lyrics' }
  | { kind: 'lane-wave' };

interface TimelineContextMenuState {
  x: number;
  y: number;
  clickTime: number;
  target: TimelineContextMenuTarget;
}

function describeClipboardItem(item: TimelineClipboardItem | null): string {
  if (!item) return '';
  if (item.kind === 'video') {
    const name = item.clip.source.split(/[\\/]/).pop() ?? 'Video Clip';
    return name.length > 22 ? `${name.slice(0, 20)}…` : name;
  }
  if (item.kind === 'vfx') return `${item.clip.label} FX`;
  if (item.kind === 'audio') return `<${item.clip.kind}> Edit`;
  if (item.kind === 'automix') return `${getAutomixPointDef(item.clip.point).label} (AM)`;
  if (item.kind === 'lyric') {
    const txt = item.clip.text;
    return `Lyric "${txt.length > 18 ? `${txt.slice(0, 16)}…` : txt}"`;
  }
  return `"${item.clip.name}" Section`;
}

type DragOp =
  | {
      kind: 'scrub';
    }
  | {
      kind:
        | 'video-move'
        | 'video-trim-left'
        | 'video-trim-right'
        | 'video-stretch-left'
        | 'video-stretch-right'
        | 'video-slip'
        | 'video-ripple-move'
        | 'video-ripple-trim-left'
        | 'video-ripple-trim-right';
      clipId: string;
      startX: number;
      startY: number;
      orig: VideoEditClip;
      origClips?: VideoEditClip[];
    }
  | {
      kind: 'vfx-move' | 'vfx-trim-left' | 'vfx-trim-right';
      fxId: string;
      startX: number;
      orig: VideoFxActionClip;
    }
  | {
      kind: 'audio-move' | 'audio-trim-left' | 'audio-trim-right';
      editId: string;
      startX: number;
      orig: AudioEditClip;
    }
  | {
      kind: 'songmap-move';
      sectionId: string;
      startX: number;
      orig: SongMapMarker;
    }
  | {
      kind: 'automix-move';
      amxId: string;
      startX: number;
      orig: AutomixPoiMarker;
    }
  | {
      kind: 'lyric-move' | 'lyric-trim-left' | 'lyric-trim-right';
      lineId: string;
      startX: number;
      orig: LyricLine;
    }
  | {
      kind: 'lyric-word-move' | 'lyric-word-trim-left' | 'lyric-word-trim-right';
      lineId: string;
      wordId: string;
      startX: number;
      origLine: LyricLine;
      origWord: LyricWord;
    }
  | {
      kind: 'marquee';
      startClientX: number;
      startClientY: number;
      startStackX: number;
      startStackY: number;
      additive: boolean;
      baseSelection: SelectionItem[];
      active: boolean;
    }
  | {
      kind: 'multi-move';
      startX: number;
      anchorStart: number;
      items: SelectionItem[];
      origSnapshot: {
        videoClips: VideoEditClip[];
        videoFxClips: VideoFxActionClip[];
        audioEdits: AudioEditClip[];
        songMaps: SongMapMarker[];
        automixPois: AutomixPoiMarker[];
        lyrics: TrackLyricsData | null;
      };
    };

const VIDEO_LANE_HEIGHT = 64;

export const Timeline: React.FC<TimelineProps> = ({
  theme = 'marrow',
  duration,
  currentTime,
  beatDuration,
  phase,
  snapDivision,
  tool,
  cues,
  onDeleteCue,
  baseWaveform,
  waveformStore,
  stemsMap,
  baseSourcePath,
  baseStemMode,
  resolveClipWaveformPath,
  cacheSummary,
  useCachedProxies,
  videoLayers,
  videoClips,
  videoFxClips,
  videoFxPresets,
  onRefreshVideoFx,
  songMaps,
  songMapSourceInfo = null,
  songMapSyncing = false,
  songMapVdjRunningPrompt = null,
  onDismissSongMapPrompt,
  automixPois,
  lyrics,
  lyricsEdited = false,
  onMuteLyricSpan,
  onMoveResizeLyric,
  onMoveResizeLyricWord,
  onUpdateLyricWord,
  onDeleteLyricWord,
  onUpdateLyricText,
  onAddLyricLine,
  onSplitLyricAt,
  onSplitLyricAtWord,
  onExplodeLyricLine,
  onMergeLyricWithNext,
  onRedistributeLyricWords,
  tapSyncState,
  onStartTapSync,
  onTapSyncStamp,
  onFinishTapSync,
  onShiftAllLyrics,
  onSaveLrcFile,
  onSyncLyricsToVdj,
  onOpenLyricsAcquire,
  onAlignFirstLyricToPlayhead,
  audioEdits,
  selection,
  multiSelection,
  clipboard,
  baseAudioMuted,
  baseAudioSolo,
  showWaveformOverlay,
  onToggleWaveformOverlay,
  onToggleBaseAudioMute,
  onToggleBaseAudioSolo,
  onChangeBaseStemMode,
  onChangeLayerStemMode,
  onAddVideoLayer,
  onToggleLayerVisible,
  onToggleLayerAudioMute,
  onToggleLayerAudioSolo,
  onSelect,
  onSetMultiSelection,
  onToggleSelectItem,
  onMultiMove,
  onChangeTool,
  onSeek,
  onReloadVdjSongMap,
  onAutoDetectSongMaps,
  onAddSongMap,
  onMoveSongMap,
  onSyncSongMapToVdj,
  onAddAutomixPoi,
  onMoveAutomixPoi,
  onAddVideoFx,
  onAddAudioEdit,
  onSplitAtPlayhead,
  onSplitVideoAt,
  onSplitAudioAt,
  onMoveResizeVideo,
  onReplaceVideoClips,
  onMoveResizeVideoFx,
  onMoveResizeAudio,
  onCopyClip,
  onCutClip,
  onPasteClip,
  onDuplicateClip,
  onDeleteTarget,
  onAutoAlignVideoClip,
  onResetVideoSpeed,
  onDropBinItemAt,
}) => {
  const [pxPerSec, setPxPerSec] = useState(32);
  const [newEditBeats, setNewEditBeats] = useState(4);
  const [editingLyricId, setEditingLyricId] = useState<string | null>(null);
  const [editingLyricText, setEditingLyricText] = useState<string>('');
  const [editingWordKey, setEditingWordKey] = useState<string | null>(null);
  const [editingWordText, setEditingWordText] = useState<string>('');
  const [showLyricWordsLane, setShowLyricWordsLane] = useState<boolean>(true);
  const [marqueeBox, setMarqueeBox] = useState<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null>(null);
  const canvasStackRef = useRef<HTMLDivElement | null>(null);
  const justFinishedMarqueeRef = useRef<boolean>(false);
  const [contextMenu, setContextMenu] = useState<TimelineContextMenuState | null>(null);
  const [menuPos, setMenuPos] = useState<{ left: number; top: number }>({ left: 0, top: 0 });
  const contextMenuRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const rulerCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const waveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<DragOp | null>(null);
  const currentTimeRef = useRef<number>(currentTime);
  currentTimeRef.current = currentTime;
  const pendingZoomScrollRef = useRef<number | null>(null);
  const [viewport, setViewport] = useState<{ scrollLeft: number; width: number }>({
    scrollLeft: 0,
    width: 1400,
  });

  const selectedKeys = useMemo(
    () => new Set(multiSelection.map(selectionItemKey)),
    [multiSelection]
  );
  const isItemSelected = useCallback(
    (item: SelectionItem) => selectedKeys.has(selectionItemKey(item)),
    [selectedKeys]
  );
  const makeMultiSnapshot = useCallback(
    () => ({
      videoClips: videoClips.map((c) => ({ ...c })),
      videoFxClips: videoFxClips.map((f) => ({ ...f })),
      audioEdits: audioEdits.map((a) => ({ ...a })),
      songMaps: songMaps.map((sm) => ({ ...sm })),
      automixPois: automixPois.map((am) => ({ ...am })),
      lyrics: lyrics
        ? {
            ...lyrics,
            lines: lyrics.lines.map((l) => ({
              ...l,
              words: l.words.map((w) => ({ ...w })),
            })),
            words: lyrics.words.map((w) => ({ ...w })),
          }
        : null,
    }),
    [videoClips, videoFxClips, audioEdits, songMaps, automixPois, lyrics]
  );
  const tryStartMultiMove = useCallback(
    (e: React.MouseEvent, item: SelectionItem, anchorStart: number): boolean => {
      if (
        multiSelection.length > 1 &&
        isItemSelected(item) &&
        !e.shiftKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        tool !== 'razor'
      ) {
        dragRef.current = {
          kind: 'multi-move',
          startX: e.clientX,
          anchorStart,
          items: multiSelection,
          origSnapshot: makeMultiSnapshot(),
        };
        return true;
      }
      return false;
    },
    [multiSelection, isItemSelected, tool, makeMultiSnapshot]
  );
  const lyricsExpanded = Boolean(showLyricWordsLane && lyrics && lyrics.lines.length > 0);
  const safeDuration = Math.max(duration, 60);
  const contentWidth = Math.max(900, Math.ceil((safeDuration + 8) * pxPerSec));

  // Track visible horizontal scroll window so canvases never exceed Chromium's GPU texture size limit
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    let rafId: number | null = null;
    const syncViewport = () => {
      rafId = null;
      const sl = scroller.scrollLeft;
      const w = scroller.clientWidth || 1400;
      setViewport((prev) =>
        Math.abs(prev.scrollLeft - sl) < 1 && Math.abs(prev.width - w) < 1
          ? prev
          : { scrollLeft: sl, width: w }
      );
    };
    const onScroll = () => {
      if (rafId === null) {
        rafId = requestAnimationFrame(syncViewport);
      }
    };
    syncViewport();
    scroller.addEventListener('scroll', onScroll, { passive: true });
    const ro = new ResizeObserver(syncViewport);
    ro.observe(scroller);
    return () => {
      scroller.removeEventListener('scroll', onScroll);
      ro.disconnect();
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, []);

  const overscan = 240;
  const viewStartX = Math.max(0, Math.floor(viewport.scrollLeft - overscan));
  const viewEndX = Math.min(
    contentWidth,
    Math.ceil(viewport.scrollLeft + Math.max(600, viewport.width) + overscan)
  );
  const viewW = Math.max(1, Math.min(4096, viewEndX - viewStartX));

  // Clamp context menu within the viewport so it never clips off the bottom/right edges
  useLayoutEffect(() => {
    if (!contextMenu) return;
    const margin = 8;
    const rect = contextMenuRef.current?.getBoundingClientRect();
    const menuW = rect?.width ?? 230;
    const menuH = rect?.height ?? 260;
    const maxX = Math.max(margin, window.innerWidth - menuW - margin);
    const maxY = Math.max(margin, window.innerHeight - menuH - margin);
    setMenuPos({
      left: clamp(contextMenu.x, margin, maxX),
      top: clamp(contextMenu.y, margin, maxY),
    });
  }, [contextMenu]);

  // Dismiss context menu on outside click, Escape, scroll, blur, or resize
  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onMouseDown = (e: MouseEvent) => {
      if (contextMenuRef.current?.contains(e.target as Node)) return;
      close();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
      }
    };
    const scroller = scrollRef.current;
    window.addEventListener('mousedown', onMouseDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', close);
    window.addEventListener('blur', close);
    scroller?.addEventListener('scroll', close, { passive: true });
    return () => {
      window.removeEventListener('mousedown', onMouseDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('blur', close);
      scroller?.removeEventListener('scroll', close);
    };
  }, [contextMenu]);

  const openContextMenu = useCallback(
    (e: React.MouseEvent, target: TimelineContextMenuTarget) => {
      e.preventDefault();
      e.stopPropagation();
      const scroller = scrollRef.current;
      const clickTime = scroller
        ? clamp((e.clientX - scroller.getBoundingClientRect().left + scroller.scrollLeft) / pxPerSec, 0, safeDuration)
        : currentTimeRef.current;
      setMenuPos({ left: e.clientX, top: e.clientY });
      setContextMenu({
        x: e.clientX,
        y: e.clientY,
        clickTime,
        target,
      });
    },
    [pxPerSec, safeDuration]
  );

  const runMenuAction = useCallback((fn: () => void) => {
    setContextMenu(null);
    fn();
  }, []);

  // Display video layers top-to-bottom (highest layer index on top: V3, V2, V1)
  const displayLayers = useMemo(
    () => [...videoLayers].sort((a, b) => b.index - a.index),
    [videoLayers]
  );

  const selectedVideoClip = useMemo(
    () =>
      selection?.kind === 'video'
        ? videoClips.find((c) => c.id === selection.id) ?? null
        : null,
    [selection, videoClips]
  );

  // Collect magnetic snap edges from all clips
  const snapEdges = useMemo(() => {
    const edges = new Set<number>([0, currentTime]);
    for (const v of videoClips) {
      edges.add(v.pos);
      edges.add(v.pos + v.length);
    }
    for (const a of audioEdits) {
      edges.add(a.pos);
      edges.add(a.pos + a.length);
    }
    for (const c of cues) {
      if (c.type === 'cue' || c.type === 'remix') edges.add(c.pos);
    }
    for (const p of songMaps) {
      edges.add(p.pos);
    }
    return Array.from(edges);
  }, [videoClips, audioEdits, cues, songMaps, currentTime]);

  const timeFromClientX = (clientX: number): number => {
    const scroller = scrollRef.current;
    if (!scroller) return 0;
    const rect = scroller.getBoundingClientRect();
    const x = clientX - rect.left + scroller.scrollLeft;
    return clamp(x / pxPerSec, 0, safeDuration);
  };

  // Draw Time Ruler + Beatgrid (viewport-windowed so deep zoom never overflows GPU canvas limits)
  useEffect(() => {
    const canvas = rulerCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const height = 28;
    const sliceW = Math.max(1, viewW);
    const sliceEndX = viewStartX + sliceW;
    canvas.width = Math.round(sliceW * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${sliceW}px`;
    canvas.style.height = `${height}px`;
    canvas.style.transform = `translate3d(${viewStartX}px, 0, 0)`;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, -viewStartX * dpr, 0);
    ctx.clearRect(viewStartX, 0, sliceW, height);

    const rulerBg = getCssToken('--ruler-bg', '#120e10');
    const gridBar = getCssToken('--grid-bar', 'rgba(212, 163, 115, 0.28)');
    const gridBeat = getCssToken('--grid-beat', 'rgba(184, 173, 160, 0.11)');
    const rulerText = getCssToken('--ruler-text', '#b8ada0');
    const rulerTick = getCssToken('--ruler-tick', 'rgba(184, 173, 160, 0.35)');
    ctx.fillStyle = rulerBg;
    ctx.fillRect(viewStartX, 0, sliceW, height);

    const viewStartTime = Math.max(0, viewStartX / pxPerSec);
    const viewEndTime = Math.min(safeDuration, sliceEndX / pxPerSec);

    if (beatDuration > 0 && beatDuration * pxPerSec >= 6) {
      const startBeat = Math.floor((viewStartTime - phase) / beatDuration);
      const endBeat = Math.ceil((viewEndTime - phase) / beatDuration);
      for (let b = startBeat; b <= endBeat; b++) {
        const t = phase + b * beatDuration;
        if (t < viewStartTime || t > viewEndTime) continue;
        const x = t * pxPerSec;
        const isBar = ((b % 4) + 4) % 4 === 0;
        ctx.strokeStyle = isBar ? gridBar : gridBeat;
        ctx.beginPath();
        ctx.moveTo(x, isBar ? 13 : 20);
        ctx.lineTo(x, height);
        ctx.stroke();
      }
    }

    const minLabelGap = 78;
    const rawStep = minLabelGap / pxPerSec;
    const niceSteps = [0.25, 0.5, 1, 2, 5, 10, 15, 30, 60];
    const step = niceSteps.find((s) => s >= rawStep) ?? 60;

    ctx.font = '10px "Cascadia Mono", Consolas, monospace';
    ctx.fillStyle = rulerText;
    ctx.strokeStyle = rulerTick;
    const firstTick = Math.max(0, Math.floor(viewStartTime / step) * step);
    for (let t = firstTick; t <= viewEndTime + step; t += step) {
      if (t > safeDuration) break;
      const x = Math.round(t * pxPerSec) + 0.5;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 11);
      ctx.stroke();
      const mins = Math.floor(t / 60);
      const secs = Math.floor(t % 60);
      const ms = Math.round((t - Math.floor(t)) * 10);
      const label =
        step < 1
          ? `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${ms}`
          : `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
      ctx.fillText(label, x + 4, 10);
    }

    for (const cue of cues) {
      if (cue.type !== 'cue' && cue.type !== 'remix') continue;
      const x = cue.pos * pxPerSec;
      if (x < viewStartX - 8 || x > sliceEndX + 8) continue;
      ctx.fillStyle = resolveVdjCueColor(cue);
      ctx.beginPath();
      ctx.moveTo(x, height - 1);
      ctx.lineTo(x - 4, height - 8);
      ctx.lineTo(x + 4, height - 8);
      ctx.closePath();
      ctx.fill();
    }

    // DaVinci-style 3px Render Cache Status Bar along bottom edge of ruler
    if (useCachedProxies && cacheSummary && videoClips.length > 0) {
      for (const clip of videoClips) {
        const x0 = clip.pos * pxPerSec;
        const x1 = x0 + Math.max(2, clip.length * pxPerSec);
        if (x1 < viewStartX || x0 > sliceEndX) continue;
        const drawX0 = Math.max(viewStartX, x0);
        const drawX1 = Math.min(sliceEndX, x1);
        const entry = cacheSummary.entries[clip.source];
        if (entry?.status === 'ready') {
          ctx.fillStyle = '#10b981'; // Emerald = Fast-Seek Proxy Cached!
        } else if (entry?.status === 'caching' || entry?.status === 'queued') {
          ctx.fillStyle = getCssToken('--brass', '#d4a373'); // Brass = Caching in background
        } else {
          ctx.fillStyle = 'rgba(245, 158, 11, 0.55)'; // Amber = Raw uncached
        }
        ctx.fillRect(drawX0, height - 3, Math.max(1, drawX1 - drawX0), 3);
      }
    }
  }, [
    contentWidth,
    viewStartX,
    viewW,
    pxPerSec,
    safeDuration,
    beatDuration,
    phase,
    cues,
    useCachedProxies,
    cacheSummary,
    videoClips,
    theme,
  ]);

  // Draw High-DPI Base Audio Waveform + Optional Selected Video Clip Waveform Overlay (viewport-windowed!)
  useEffect(() => {
    const canvas = waveCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const height = 74;
    const sliceW = Math.max(1, viewW);
    const sliceEndX = viewStartX + sliceW;
    canvas.width = Math.round(sliceW * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${sliceW}px`;
    canvas.style.height = `${height}px`;
    canvas.style.transform = `translate3d(${viewStartX}px, 0, 0)`;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, -viewStartX * dpr, 0);
    ctx.clearRect(viewStartX, 0, sliceW, height);

    const waveBg = getCssToken('--wave-bg', '#0c090a');
    const gridBar = getCssToken('--grid-bar', 'rgba(212, 163, 115, 0.28)');
    const gridBeat = getCssToken('--grid-beat', 'rgba(184, 173, 160, 0.11)');
    const centerline = getCssToken('--centerline', 'rgba(212, 163, 115, 0.24)');
    const waveBase = getCssToken('--wave-base', '#e5dccb');
    const waveBaseDim = getCssToken('--wave-base-dim', 'rgba(229, 220, 203, 0.68)');
    const waveOverlay = getCssToken('--wave-overlay', 'rgba(244, 63, 94, 0.82)');
    const waveOverlayBand = getCssToken('--wave-overlay-band', 'rgba(225, 29, 72, 0.11)');
    const waveOverlayStroke = getCssToken('--wave-overlay-stroke', 'rgba(244, 63, 94, 0.85)');
    ctx.fillStyle = waveBg;
    ctx.fillRect(viewStartX, 0, sliceW, height);

    const viewStartTime = Math.max(0, viewStartX / pxPerSec);
    const viewEndTime = Math.min(safeDuration, sliceEndX / pxPerSec);

    // Beatgrid vertical lines
    if (beatDuration > 0 && beatDuration * pxPerSec >= 8) {
      const startBeat = Math.floor((viewStartTime - phase) / beatDuration);
      const endBeat = Math.ceil((viewEndTime - phase) / beatDuration);
      for (let b = startBeat; b <= endBeat; b++) {
        const t = phase + b * beatDuration;
        if (t < viewStartTime || t > viewEndTime) continue;
        const x = t * pxPerSec;
        const isBar = ((b % 4) + 4) % 4 === 0;
        ctx.strokeStyle = isBar ? gridBar : gridBeat;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
      }
    }

    const midY = height / 2;
    ctx.strokeStyle = centerline;
    ctx.beginPath();
    ctx.moveTo(viewStartX, midY);
    ctx.lineTo(sliceEndX, midY);
    ctx.stroke();

    // Base Remix Audio Waveform (Electric Blue / Cyan) — draw ONLY visible X pixels
    if (baseWaveform && baseWaveform.peaks.length > 0) {
      const peaks = baseWaveform.peaks;
      const pps = baseWaveform.peaksPerSec;
      const maxX = Math.min(sliceEndX, Math.ceil((peaks.length / pps) * pxPerSec));

      ctx.fillStyle =
        showWaveformOverlay && selectedVideoClip ? waveBaseDim : waveBase;

      for (let x = viewStartX; x < maxX; x++) {
        const t = x / pxPerSec;
        const idx = Math.floor(t * pps);
        if (idx < 0 || idx >= peaks.length) continue;
        const amp = peaks[idx];
        const barH = Math.max(1, amp * (height - 10));
        ctx.fillRect(x, midY - barH / 2, 1, barH);
      }
    }

    // Selected Video Clip Audio Waveform Overlay (High-Contrast Magenta) for exact visual alignment!
    if (showWaveformOverlay && selectedVideoClip) {
      const clipWaveKey = resolveClipWaveformPath
        ? resolveClipWaveformPath(selectedVideoClip.source, selectedVideoClip.layer ?? 0)
        : selectedVideoClip.source;
      const clipWave = waveformStore[clipWaveKey] ?? waveformStore[selectedVideoClip.source];
      if (clipWave && clipWave.peaks.length > 0) {
        const clipStartX = Math.max(0, Math.floor(selectedVideoClip.pos * pxPerSec));
        const clipEndX = Math.min(
          contentWidth,
          Math.ceil((selectedVideoClip.pos + selectedVideoClip.length) * pxPerSec)
        );
        const startX = Math.max(viewStartX, clipStartX);
        const endX = Math.min(sliceEndX, clipEndX);
        if (endX > startX) {
          const rate = getClipPlaybackRate(selectedVideoClip);
          const pps = clipWave.peaksPerSec;

          // Subtle highlight band showing comparison range
          ctx.fillStyle = waveOverlayBand;
          ctx.fillRect(startX, 0, Math.max(1, endX - startX), height);

          ctx.fillStyle = waveOverlay;
          for (let x = startX; x < endX; x++) {
            const t = x / pxPerSec;
            const srcT = selectedVideoClip.sourcepos + (t - selectedVideoClip.pos) * rate;
            const idx = Math.floor(srcT * pps);
            if (idx < 0 || idx >= clipWave.peaks.length) continue;
            const amp = clipWave.peaks[idx];
            const barH = Math.max(1, amp * (height - 10));
            // Draw slightly offset top-half/full ghost so both cyan & magenta transients pop out!
            ctx.fillRect(x, midY - barH / 2, 1, barH);
          }

          // Border markers for selected clip span
          ctx.strokeStyle = waveOverlayStroke;
          ctx.beginPath();
          if (clipStartX >= viewStartX && clipStartX <= sliceEndX) {
            ctx.moveTo(clipStartX + 0.5, 0);
            ctx.lineTo(clipStartX + 0.5, height);
          }
          if (clipEndX >= viewStartX && clipEndX <= sliceEndX) {
            ctx.moveTo(clipEndX - 0.5, 0);
            ctx.lineTo(clipEndX - 0.5, height);
          }
          ctx.stroke();
        }
      }
    }

    // Track Cleaner Edit Overlays on waveform
    for (const edit of audioEdits) {
      const x0 = edit.pos * pxPerSec;
      const x1 = x0 + edit.length * pxPerSec;
      if (x1 < viewStartX || x0 > sliceEndX) continue;
      const drawX0 = Math.max(viewStartX, x0);
      const drawW = Math.max(1, Math.min(sliceEndX, x1) - drawX0);
      if (edit.kind === 'cut') {
        ctx.fillStyle = 'rgba(245, 158, 11, 0.22)';
        ctx.fillRect(drawX0, 0, drawW, height);
      } else if (edit.kind === 'mutevocal') {
        ctx.fillStyle = 'rgba(239, 68, 68, 0.18)';
        ctx.fillRect(drawX0, 0, drawW, height);
      } else if (edit.kind === 'reverse') {
        ctx.fillStyle = 'rgba(168, 85, 247, 0.18)';
        ctx.fillRect(drawX0, 0, drawW, height);
      } else if (edit.kind === 'loop') {
        ctx.fillStyle = 'rgba(16, 185, 129, 0.16)';
        ctx.fillRect(drawX0, 0, drawW, height);
      }
    }
  }, [
    contentWidth,
    viewStartX,
    viewW,
    pxPerSec,
    safeDuration,
    beatDuration,
    phase,
    baseWaveform,
    waveformStore,
    resolveClipWaveformPath,
    showWaveformOverlay,
    selectedVideoClip,
    audioEdits,
    theme,
  ]);

  // Global mouse move / up for dragging, trimming, vertical layer moves, and Slip sourcepos!
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const op = dragRef.current;
      if (!op) return;

      if (op.kind === 'scrub') {
        onSeek(timeFromClientX(e.clientX));
        return;
      }
      if (op.kind === 'marquee') {
        const moved = Math.hypot(e.clientX - op.startClientX, e.clientY - op.startClientY);
        if (!op.active && moved < 4) return;
        op.active = true;
        const stackEl = canvasStackRef.current;
        if (!stackEl) return;
        const stackRect = stackEl.getBoundingClientRect();
        const curStackX = clamp(e.clientX - stackRect.left, 0, stackRect.width);
        const curStackY = clamp(e.clientY - stackRect.top, 0, stackRect.height);
        setMarqueeBox({
          x1: op.startStackX,
          y1: op.startStackY,
          x2: curStackX,
          y2: curStackY,
        });
        const boxLeft = Math.min(op.startClientX, e.clientX);
        const boxRight = Math.max(op.startClientX, e.clientX);
        const boxTop = Math.min(op.startClientY, e.clientY);
        const boxBottom = Math.max(op.startClientY, e.clientY);
        const hits: SelectionItem[] = [];
        const nodes = stackEl.querySelectorAll<HTMLElement>('[data-sel-kind]');
        nodes.forEach((el) => {
          const r = el.getBoundingClientRect();
          if (r.width <= 0 || r.height <= 0) return;
          if (r.right >= boxLeft && r.left <= boxRight && r.bottom >= boxTop && r.top <= boxBottom) {
            const kind = el.dataset.selKind;
            const id = el.dataset.selId;
            if (!kind || !id) return;
            if (kind === 'lyric') {
              const wordId = el.dataset.selWordId;
              hits.push(wordId ? { kind: 'lyric', id, wordId } : { kind: 'lyric', id });
            } else if (
              kind === 'video' ||
              kind === 'vfx' ||
              kind === 'audio' ||
              kind === 'songmap' ||
              kind === 'automix'
            ) {
              hits.push({ kind, id });
            }
          }
        });
        onSetMultiSelection(op.additive ? [...op.baseSelection, ...hits] : hits);
        return;
      }

      const dxSec = (e.clientX - op.startX) / pxPerSec;
      const disableSnap = e.altKey;
      const snap = (t: number, excludeEdges?: number[]) =>
        disableSnap
          ? clamp(t, 0, safeDuration)
          : snapTime(t, {
              snapDivision,
              beatDuration,
              phase,
              snapEdges: excludeEdges
                ? snapEdges.filter((edge) => !excludeEdges.includes(edge))
                : snapEdges,
              edgeThresholdSec: 10 / pxPerSec,
              maxDuration: safeDuration,
            });

      if (op.kind === 'video-slip') {
        // Dragging right shifts the clip's audio waveform RIGHT on the timeline
        // which means starting EARLIER in the source video (sourcepos decreases)!
        const rate = getClipPlaybackRate(op.orig);
        const nextSourcePos = Math.max(0, op.orig.sourcepos - dxSec * rate);
        onMoveResizeVideo(op.clipId, { sourcepos: nextSourcePos }, false);
      } else if (op.kind === 'video-move') {
        const rawPos = Math.max(0, op.orig.pos + dxSec);
        const snappedPos = snap(rawPos, [op.orig.pos, op.orig.pos + op.orig.length]);

        // Vertical drag between video layers (remember displayLayers is reversed: up = higher layer)
        const dy = e.clientY - op.startY;
        const layerDelta = Math.round(-dy / VIDEO_LANE_HEIGHT);
        const maxLayer = Math.max(0, videoLayers.length - 1);
        const nextLayer = clamp((op.orig.layer ?? 0) + layerDelta, 0, maxLayer);

        onMoveResizeVideo(
          op.clipId,
          { pos: snappedPos, layer: nextLayer },
          false
        );
      } else if (op.kind === 'video-stretch-right') {
        // Rate Stretch from right edge: keep sourcepos & sourcelen FIXED, stretch timeline length!
        const rawEnd = Math.max(op.orig.pos + 0.1, op.orig.pos + op.orig.length + dxSec);
        const snappedEnd = Math.max(
          op.orig.pos + 0.1,
          snap(rawEnd, [op.orig.pos + op.orig.length])
        );
        const newLen = snappedEnd - op.orig.pos;
        const fixedSrcLen = op.orig.sourcelen ?? op.orig.length;
        onMoveResizeVideo(
          op.clipId,
          {
            length: newLen,
            sourcelen: fixedSrcLen,
            mode: 'stretch',
          },
          false
        );
      } else if (op.kind === 'video-stretch-left') {
        // Rate Stretch from left edge: keep right edge & sourcelen FIXED, stretch from left!
        const origEnd = op.orig.pos + op.orig.length;
        const rawPos = clamp(op.orig.pos + dxSec, 0, origEnd - 0.1);
        const snappedPos = Math.min(origEnd - 0.1, snap(rawPos, [op.orig.pos]));
        const newLen = origEnd - snappedPos;
        const fixedSrcLen = op.orig.sourcelen ?? op.orig.length;
        onMoveResizeVideo(
          op.clipId,
          {
            pos: snappedPos,
            length: newLen,
            sourcelen: fixedSrcLen,
            mode: 'stretch',
          },
          false
        );
      } else if (op.kind === 'video-ripple-move') {
        const rawPos = Math.max(0, op.orig.pos + dxSec);
        const snappedPos = snap(rawPos, [op.orig.pos, op.orig.pos + op.orig.length]);
        const deltaPos = snappedPos - op.orig.pos;
        onReplaceVideoClips(
          applyRippleMove(op.origClips ?? videoClips, op.clipId, deltaPos),
          false
        );
      } else if (op.kind === 'video-ripple-trim-right') {
        const rawEnd = Math.max(op.orig.pos + 0.1, op.orig.pos + op.orig.length + dxSec);
        const snappedEnd = Math.max(
          op.orig.pos + 0.1,
          snap(rawEnd, [op.orig.pos + op.orig.length])
        );
        const newLen = snappedEnd - op.orig.pos;
        onReplaceVideoClips(
          applyRippleTrimRight(op.origClips ?? videoClips, op.clipId, newLen),
          false
        );
      } else if (op.kind === 'video-ripple-trim-left') {
        const rawDelta = dxSec;
        const rawPos = op.orig.pos + rawDelta;
        const snappedPos = snap(rawPos, [op.orig.pos]);
        const trimDelta = snappedPos - op.orig.pos;
        onReplaceVideoClips(
          applyRippleTrimLeft(op.origClips ?? videoClips, op.clipId, trimDelta),
          false
        );
      } else if (op.kind === 'video-trim-right') {
        // Trim from right edge: preserve current playback speed!
        const rawEnd = Math.max(op.orig.pos + 0.1, op.orig.pos + op.orig.length + dxSec);
        const snappedEnd = Math.max(
          op.orig.pos + 0.1,
          snap(rawEnd, [op.orig.pos + op.orig.length])
        );
        const newLen = snappedEnd - op.orig.pos;
        if (op.orig.mode === 'stretch' && op.orig.sourcelen) {
          const rate = op.orig.sourcelen / op.orig.length;
          onMoveResizeVideo(
            op.clipId,
            {
              length: newLen,
              sourcelen: Math.max(0.05, newLen * rate),
            },
            false
          );
        } else {
          onMoveResizeVideo(op.clipId, { length: newLen }, false);
        }
      } else if (op.kind === 'video-trim-left') {
        const origEnd = op.orig.pos + op.orig.length;
        const rawPos = clamp(op.orig.pos + dxSec, 0, origEnd - 0.1);
        const snappedPos = Math.min(origEnd - 0.1, snap(rawPos, [op.orig.pos]));
        const delta = snappedPos - op.orig.pos;
        const newLen = origEnd - snappedPos;
        if (op.orig.mode === 'stretch' && op.orig.sourcelen) {
          const rate = op.orig.sourcelen / op.orig.length;
          onMoveResizeVideo(
            op.clipId,
            {
              pos: snappedPos,
              length: newLen,
              sourcepos: Math.max(0, op.orig.sourcepos + delta * rate),
              sourcelen: Math.max(0.05, op.orig.sourcelen - delta * rate),
            },
            false
          );
        } else {
          onMoveResizeVideo(
            op.clipId,
            {
              pos: snappedPos,
              length: newLen,
              sourcepos: Math.max(0, op.orig.sourcepos + delta),
            },
            false
          );
        }
      } else if (op.kind === 'vfx-move') {
        const rawPos = Math.max(0, op.orig.pos + dxSec);
        const snappedPos = snap(rawPos, [op.orig.pos, op.orig.pos + op.orig.length]);
        onMoveResizeVideoFx(op.fxId, { pos: snappedPos }, false);
      } else if (op.kind === 'vfx-trim-right') {
        const rawEnd = Math.max(op.orig.pos + 0.05, op.orig.pos + op.orig.length + dxSec);
        const snappedEnd = Math.max(
          op.orig.pos + 0.05,
          snap(rawEnd, [op.orig.pos + op.orig.length])
        );
        onMoveResizeVideoFx(op.fxId, { length: snappedEnd - op.orig.pos }, false);
      } else if (op.kind === 'vfx-trim-left') {
        const origEnd = op.orig.pos + op.orig.length;
        const rawPos = clamp(op.orig.pos + dxSec, 0, origEnd - 0.05);
        const snappedPos = Math.min(origEnd - 0.05, snap(rawPos, [op.orig.pos]));
        onMoveResizeVideoFx(
          op.fxId,
          { pos: snappedPos, length: origEnd - snappedPos },
          false
        );
      } else if (op.kind === 'audio-move') {
        const rawPos = Math.max(0, op.orig.pos + dxSec);
        const snappedPos = snap(rawPos, [op.orig.pos, op.orig.pos + op.orig.length]);
        onMoveResizeAudio(op.editId, { pos: snappedPos }, false);
      } else if (op.kind === 'audio-trim-right') {
        const rawEnd = Math.max(op.orig.pos + 0.05, op.orig.pos + op.orig.length + dxSec);
        const snappedEnd = Math.max(
          op.orig.pos + 0.05,
          snap(rawEnd, [op.orig.pos + op.orig.length])
        );
        onMoveResizeAudio(op.editId, { length: snappedEnd - op.orig.pos }, false);
      } else if (op.kind === 'audio-trim-left') {
        const origEnd = op.orig.pos + op.orig.length;
        const rawPos = clamp(op.orig.pos + dxSec, 0, origEnd - 0.05);
        const snappedPos = Math.min(origEnd - 0.05, snap(rawPos, [op.orig.pos]));
        onMoveResizeAudio(
          op.editId,
          { pos: snappedPos, length: origEnd - snappedPos },
          false
        );
      } else if (op.kind === 'songmap-move') {
        const rawPos = clamp(op.orig.pos + dxSec, 0, safeDuration);
        const snappedPos = snap(rawPos, [op.orig.pos]);
        onMoveSongMap(op.sectionId, snappedPos, false);
      } else if (op.kind === 'automix-move') {
        const rawPos = clamp(op.orig.pos + dxSec, 0, safeDuration);
        const snappedPos = e.altKey ? rawPos : snap(rawPos, [op.orig.pos]);
        onMoveAutomixPoi(op.amxId, snappedPos, false);
      } else if (op.kind === 'lyric-move') {
        const rawStart = Math.max(0, op.orig.start + dxSec);
        const snappedStart = e.altKey
          ? rawStart
          : snap(rawStart, [op.orig.start, op.orig.end]);
        onMoveResizeLyric(op.lineId, { moveStart: snappedStart }, false);
      } else if (op.kind === 'lyric-trim-right') {
        const rawEnd = Math.max(op.orig.start + 0.15, op.orig.end + dxSec);
        const snappedEnd = Math.max(
          op.orig.start + 0.15,
          e.altKey ? rawEnd : snap(rawEnd, [op.orig.end])
        );
        onMoveResizeLyric(op.lineId, { start: op.orig.start, end: snappedEnd }, false);
      } else if (op.kind === 'lyric-trim-left') {
        const rawStart = clamp(op.orig.start + dxSec, 0, op.orig.end - 0.15);
        const snappedStart = Math.min(
          op.orig.end - 0.15,
          e.altKey ? rawStart : snap(rawStart, [op.orig.start])
        );
        onMoveResizeLyric(op.lineId, { start: snappedStart, end: op.orig.end }, false);
      } else if (op.kind === 'lyric-word-move') {
        const rawStart = Math.max(0, op.origWord.start + dxSec);
        onMoveResizeLyricWord(
          op.lineId,
          op.wordId,
          { moveStart: rawStart, ripple: e.shiftKey },
          false
        );
      } else if (op.kind === 'lyric-word-trim-right') {
        const rawEnd = Math.max(op.origWord.start + 0.04, op.origWord.end + dxSec);
        onMoveResizeLyricWord(
          op.lineId,
          op.wordId,
          { start: op.origWord.start, end: rawEnd },
          false
        );
      } else if (op.kind === 'lyric-word-trim-left') {
        const rawStart = clamp(op.origWord.start + dxSec, 0, op.origWord.end - 0.04);
        onMoveResizeLyricWord(
          op.lineId,
          op.wordId,
          { start: rawStart, end: op.origWord.end },
          false
        );
      } else if (op.kind === 'multi-move') {
        const lyricsOnly = op.items.every((it) => it.kind === 'lyric');
        const deltaSec =
          e.altKey || lyricsOnly || snapDivision === 0 || beatDuration <= 0
            ? dxSec
            : snap(Math.max(0, op.anchorStart + dxSec), []) - op.anchorStart;
        onMultiMove(op.items, deltaSec, op.origSnapshot, false);
      }
    };

    const onUp = () => {
      const op = dragRef.current;
      if (!op) return;
      dragRef.current = null;
      if (
        op.kind === 'video-ripple-move' ||
        op.kind === 'video-ripple-trim-left' ||
        op.kind === 'video-ripple-trim-right'
      ) {
        onReplaceVideoClips(videoClips, true);
      } else if (
        op.kind === 'video-move' ||
        op.kind === 'video-trim-left' ||
        op.kind === 'video-trim-right' ||
        op.kind === 'video-stretch-left' ||
        op.kind === 'video-stretch-right' ||
        op.kind === 'video-slip'
      ) {
        onMoveResizeVideo(op.clipId, {}, true);
      } else if (
        op.kind === 'vfx-move' ||
        op.kind === 'vfx-trim-left' ||
        op.kind === 'vfx-trim-right'
      ) {
        onMoveResizeVideoFx(op.fxId, {}, true);
      } else if (
        op.kind === 'audio-move' ||
        op.kind === 'audio-trim-left' ||
        op.kind === 'audio-trim-right'
      ) {
        onMoveResizeAudio(op.editId, {}, true);
      } else if (op.kind === 'songmap-move') {
        onMoveSongMap(op.sectionId, op.orig.pos, true);
      } else if (op.kind === 'automix-move') {
        onMoveAutomixPoi(op.amxId, op.orig.pos, true);
      } else if (
        op.kind === 'lyric-move' ||
        op.kind === 'lyric-trim-left' ||
        op.kind === 'lyric-trim-right'
      ) {
        onMoveResizeLyric(op.lineId, {}, true);
      } else if (
        op.kind === 'lyric-word-move' ||
        op.kind === 'lyric-word-trim-left' ||
        op.kind === 'lyric-word-trim-right'
      ) {
        onMoveResizeLyricWord(op.lineId, op.wordId, {}, true);
      } else if (op.kind === 'multi-move') {
        onMultiMove(op.items, 0, op.origSnapshot, true);
      } else if (op.kind === 'marquee') {
        if (op.active) {
          justFinishedMarqueeRef.current = true;
          window.setTimeout(() => {
            justFinishedMarqueeRef.current = false;
          }, 0);
        }
        setMarqueeBox(null);
      }
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [
    pxPerSec,
    safeDuration,
    snapDivision,
    beatDuration,
    phase,
    snapEdges,
    videoLayers.length,
    onSeek,
    onMoveResizeVideo,
    onReplaceVideoClips,
    onMoveResizeVideoFx,
    onMoveResizeAudio,
    onMoveSongMap,
    onMoveAutomixPoi,
    onMoveResizeLyric,
    onMoveResizeLyricWord,
    onSetMultiSelection,
    onMultiMove,
    videoClips,
  ]);

  // Apply playhead-anchored scrollLeft synchronously right after DOM width updates (zero flicker!)
  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    if (pendingZoomScrollRef.current !== null) {
      const maxScroll = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
      scroller.scrollLeft = clamp(pendingZoomScrollRef.current, 0, maxScroll);
      pendingZoomScrollRef.current = null;
    }
    setViewport({
      scrollLeft: scroller.scrollLeft,
      width: scroller.clientWidth || 1400,
    });
  }, [pxPerSec]);

  // Anchor all timeline zooming (Ctrl+Wheel, +/- buttons, zoom slider, =/- keys) onto the playhead
  const zoomAroundPlayhead = useCallback((computeNext: (prev: number) => number) => {
    setPxPerSec((prev) => {
      const next = clamp(computeNext(prev), 4, 320);
      if (Math.abs(next - prev) < 1e-4) return prev;
      const scroller = scrollRef.current;
      if (scroller) {
        const playheadTime = currentTimeRef.current;
        const playheadScreenX = playheadTime * prev - scroller.scrollLeft;
        // Keep playhead pinned at its current screen X if visible; otherwise center it in view
        const margin = 24;
        const anchorX =
          playheadScreenX >= margin && playheadScreenX <= scroller.clientWidth - margin
            ? playheadScreenX
            : scroller.clientWidth * 0.5;
        pendingZoomScrollRef.current = Math.max(0, playheadTime * next - anchorX);
      }
      return next;
    });
  }, []);

  // Playhead-anchored Ctrl+Wheel zoom (non-passive so preventDefault works cleanly without console warnings)
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const onNativeWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.22 : 0.82;
        zoomAroundPlayhead((prev) => prev * factor);
      }
    };
    scroller.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => scroller.removeEventListener('wheel', onNativeWheel);
  }, [zoomAroundPlayhead]);

  // Keyboard shortcuts: '=' / '+' Zoom In on playhead, '-' Zoom Out on playhead
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === '=' || e.key === '+') {
        e.preventDefault();
        zoomAroundPlayhead((z) => z * 1.28);
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        zoomAroundPlayhead((z) => z * 0.78);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [zoomAroundPlayhead]);

  const fitTimelineToView = () => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const avail = Math.max(400, scroller.clientWidth - 40);
    pendingZoomScrollRef.current = 0;
    setPxPerSec(clamp(avail / safeDuration, 4, 160));
  };

  const playheadX = currentTime * pxPerSec;

  return (
    <section className="panel timeline-panel">
      {/* Timeline Action Toolbar */}
      <div className="timeline-toolbar">
        <div className="btn-group">
          <button
            className={`btn btn-xs ${tool === 'select' ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => onChangeTool('select')}
            title="Select / Move / Trim Tool (V)"
          >
            <MousePointer2 size={13} />
            <span>Select</span>
          </button>
          <button
            className={`btn btn-xs ${tool === 'ripple' ? 'btn-ripple-active' : 'btn-ghost'}`}
            onClick={() => onChangeTool('ripple')}
            title="Ripple Edit Tool (B) — trim, move, duplicate, or delete (Del / Shift+Del) a video clip and automatically shift all downstream clips on that layer!"
          >
            <ArrowLeftRight size={13} />
            <span>Ripple</span>
          </button>
          <button
            className={`btn btn-xs ${tool === 'slip' ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => onChangeTool('slip')}
            title="Slip Audio/Video Sync Tool (Y) — or Shift+Drag any video clip to slide its waveform in place!"
          >
            <MoveHorizontal size={13} />
            <span>Slip</span>
          </button>
          <button
            className={`btn btn-xs ${tool === 'stretch' ? 'btn-stretch-active' : 'btn-ghost'}`}
            onClick={() => onChangeTool('stretch')}
            title="Rate Stretch Tool (R) — drag any video clip's left/right edge (or Ctrl+Drag edge) to timestretch its footage & waveform live!"
          >
            <Gauge size={13} />
            <span>Stretch</span>
          </button>
          <button
            className={`btn btn-xs ${tool === 'razor' ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => onChangeTool('razor')}
            title="Razor Split Tool (C) — click any clip to slice it"
          >
            <Scissors size={13} />
            <span>Razor</span>
          </button>
          <button
            className="btn btn-xs btn-ghost"
            onClick={onSplitAtPlayhead}
            title="Split clip(s) at playhead (S)"
          >
            <SplitSquareHorizontal size={13} />
            <span>Split</span>
          </button>
        </div>

        <div className="header-divider" />

        <div className="btn-group">
          <button
            className="btn btn-xs btn-ghost"
            onClick={onAddVideoLayer}
            title="Add another video layer (V3, V4...)"
          >
            <Layers size={12} />
            <Plus size={11} />
            <span>Layer</span>
          </button>
          <button
            className={`btn btn-xs ${showWaveformOverlay ? 'btn-magenta-soft' : 'btn-ghost'}`}
            onClick={onToggleWaveformOverlay}
            title="Overlay the selected video clip's audio waveform directly on top of the Base Audio A1 waveform to visually align kicks & vocals!"
          >
            <Waves size={12} />
            <span>Overlay Wave Sync</span>
          </button>
        </div>

        <div className="header-divider" />

        {/* Song Maps (VirtualDJ Build 9860+ native <Scan SongMap> + Remix POI fallback) */}
        <div className="btn-group">
          <button
            className="btn btn-xs btn-ghost"
            onClick={onReloadVdjSongMap}
            disabled={!baseSourcePath}
            title="Reload VirtualDJ's native Song Map (database.xml or legacy extra.db) for this track"
          >
            <RefreshCw size={11} />
            <span>Reload VDJ</span>
          </button>
          <button
            className="btn btn-xs btn-phases-auto"
            onClick={onAutoDetectSongMaps}
            disabled={!baseWaveform || baseWaveform.peaks.length === 0}
            title="Auto-detect Song Maps from the waveform onto beatgrid bars (offline fallback for tracks without a VirtualDJ Song Map)"
          >
            <Sparkles size={11} />
            <span>Auto-Detect</span>
          </button>
          <select
            className="snap-select"
            value=""
            onChange={(e) => {
              const kind = e.target.value as SongMapKind | '';
              if (!kind) return;
              onAddSongMap(kind);
            }}
            title="Drop a VirtualDJ Song Map section marker at playhead"
          >
            <option value="" disabled>
              + Section…
            </option>
            {SONG_MAP_PRESETS.filter((p) => p.kind !== 'custom').map((p) => (
              <option key={p.kind} value={p.kind}>
                + {p.label}
              </option>
            ))}
          </select>
          <button
            className="btn btn-xs btn-accent-soft"
            onClick={() => onSyncSongMapToVdj()}
            disabled={songMapSyncing || songMaps.length === 0}
            title="Write original-timeline Song Map to VirtualDJ database.xml (with automatic backup & draft fallback if VirtualDJ is running)"
          >
            <Database size={11} />
            <span>{songMapSyncing ? 'Syncing…' : 'Sync to VDJ'}</span>
          </button>
          {songMapVdjRunningPrompt && (
            <span
              className="songmap-vdj-prompt"
              title={songMapVdjRunningPrompt}
            >
              <span>VDJ running • Draft saved</span>
              <button
                type="button"
                className="btn btn-xs btn-danger-soft"
                disabled={songMapSyncing}
                onClick={() => onSyncSongMapToVdj({ force: true })}
                title="Write directly to VirtualDJ database.xml anyway (automatic backup is still created first)"
              >
                Force Sync
              </button>
              {onDismissSongMapPrompt && (
                <button
                  type="button"
                  className="btn btn-xs btn-ghost"
                  onClick={onDismissSongMapPrompt}
                  title="Keep draft and dismiss notice"
                >
                  <X size={11} />
                </button>
              )}
            </span>
          )}
        </div>

        <div className="header-divider" />

        {/* Video FX Action POIs Quick-Add Dropdown */}
        <div className="btn-group">
          <span className="toolbar-caption" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <Wand2 size={11} /> VFX POI:
          </span>
          <select
            className="snap-select"
            value=""
            onChange={(e) => {
              const id = e.target.value as VideoFxPresetId;
              if (!id) return;
              onAddVideoFx(id, newEditBeats);
            }}
            title="Insert a Video FX ON → OFF Action POI span at the playhead"
          >
            <option value="" disabled>
              + Add Video FX…
            </option>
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
                          + {p.label}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  <optgroup label="Built-In VirtualDJ FX">
                    {builtIns.map((p) => (
                      <option key={p.id} value={p.id}>
                        + {p.label}
                      </option>
                    ))}
                  </optgroup>
                </>
              );
            })()}
          </select>
          {onRefreshVideoFx && (
            <button
              className="btn btn-xs btn-ghost"
              onClick={onRefreshVideoFx}
              title="Rescan VirtualDJ Plugins64\\VideoEffect folder for newly installed VFX plugins"
            >
              <RefreshCw size={11} />
            </button>
          )}
        </div>

        <div className="header-divider" />

        {/* Track Cleaner Quick-Add Toolbar */}
        <div className="btn-group">
          <span className="toolbar-caption">Cleaner:</span>
          <button
            className="btn btn-xs btn-cut"
            onClick={() => onAddAudioEdit('cut', newEditBeats)}
            title="Insert <cut> removal block at playhead"
          >
            <Scissors size={11} /> Cut
          </button>
          <button
            className="btn btn-xs btn-mutevocal"
            onClick={() => onAddAudioEdit('mutevocal', newEditBeats)}
            title="Insert <mutevocal> stem vocal censor at playhead"
          >
            <VolumeX size={11} /> Mute Vox
          </button>
          <button
            className="btn btn-xs btn-reverse"
            onClick={() => onAddAudioEdit('reverse', newEditBeats)}
            title="Insert <reverse> censor block at playhead"
          >
            <RotateCcw size={11} /> Rev
          </button>
          <button
            className="btn btn-xs btn-loop"
            onClick={() => onAddAudioEdit('loop', newEditBeats)}
            title="Insert <loop> stretch/repeat block at playhead"
          >
            <Repeat size={11} /> Loop
          </button>
          <select
            className="snap-select"
            value={newEditBeats}
            onChange={(e) => setNewEditBeats(Number(e.target.value))}
            title="Default beat length for new Track Cleaner edits"
          >
            <option value={1}>1b</option>
            <option value={2}>2b</option>
            <option value={4}>4b</option>
            <option value={8}>8b</option>
            <option value={16}>16b</option>
            <option value={32}>32b</option>
          </select>
        </div>

        {multiSelection.length > 1 && (
          <div
            className="tl-multi-pill"
            title="Drag any selected item to move all together • Press Delete to remove • Esc to clear"
          >
            <span>{multiSelection.length} selected</span>
            <button
              type="button"
              className="tl-multi-clear"
              onClick={() => onSelect(null)}
              title="Clear multi-selection (Esc)"
            >
              <X size={11} />
            </button>
          </div>
        )}

        <div className="timeline-zoom">
          <button
            className="btn btn-icon-xs"
            onClick={() => zoomAroundPlayhead((z) => z * 0.78)}
            title="Zoom Out on Playhead (-)"
          >
            <ZoomOut size={13} />
          </button>
          <input
            type="range"
            min={4}
            max={320}
            step={1}
            value={Math.round(pxPerSec)}
            onChange={(e) => {
              const targetZoom = Number(e.target.value);
              zoomAroundPlayhead(() => targetZoom);
            }}
            className="zoom-slider"
            title="Zoom on Playhead (Ctrl + Wheel, or + / - keys)"
          />
          <button
            className="btn btn-icon-xs"
            onClick={() => zoomAroundPlayhead((z) => z * 1.28)}
            title="Zoom In on Playhead (+)"
          >
            <ZoomIn size={13} />
          </button>
          <button
            className="btn btn-icon-xs"
            onClick={fitTimelineToView}
            title="Fit entire track in view"
          >
            <Maximize2 size={12} />
          </button>
        </div>
      </div>

      {/* Scrollable Vertical + Horizontal Track Area */}
      <div className="timeline-body">
        <div className="track-headers">
          <div className="track-header-cell ruler-spacer">TIME / CUES</div>

          <div className="track-header-cell track-h-phases">
            <span className="track-badge badge-phases">SM</span>
            <div className="track-header-meta">
              <div className="track-name">Song Maps</div>
              <div className="track-sub">
                {songMaps.length} section{songMaps.length === 1 ? '' : 's'}
                {songMapSourceInfo?.pendingSync
                  ? ' • Draft'
                  : songMapSourceInfo?.source === 'vdj-database-xml'
                    ? ' • VDJ DB'
                    : songMapSourceInfo?.source === 'vdj-extra-db'
                      ? ' • extra.db'
                      : songMapSourceInfo?.source === 'detected'
                        ? ' • Detected'
                        : ''}
              </div>
            </div>
          </div>

          <div className="track-header-cell track-h-automix">
            <span className="track-badge badge-automix">AM</span>
            <div className="track-header-meta">
              <div className="track-name">Automix POIs</div>
              <div className="track-sub">{automixPois.length}/8 points</div>
            </div>
            <div className="track-header-toggles">
              <button
                className="mini-toggle"
                onClick={() => {
                  const suggested = suggestNextAutomixPoint(
                    automixPois,
                    currentTimeRef.current,
                    safeDuration
                  );
                  onAddAutomixPoi(suggested, currentTimeRef.current);
                }}
                title="Add next VirtualDJ Automix POI at playhead (or right-click lane to pick exact point)"
              >
                <Plus size={11} />
              </button>
            </div>
          </div>

          <div className="track-header-cell track-h-vfx">
            <span className="track-badge badge-vfx">VFX</span>
            <div className="track-header-meta">
              <div className="track-name">Video FX POIs</div>
              <div className="track-sub">{videoFxClips.length} On/Off</div>
            </div>
          </div>

          {displayLayers.map((layer) => {
            const layerClips = videoClips.filter(
              (c) => (c.layer ?? 0) === layer.index
            );
            const layerHasStems = layerClips.some(
              (c) => stemsMap[c.source]?.status === 'ready'
            );
            return (
              <div
                key={layer.index}
                className={`track-header-cell track-h-video ${!layer.visible ? 'layer-hidden' : ''}`}
              >
                <span className={`track-badge badge-v${Math.min(3, layer.index + 1)}`}>
                  V{layer.index + 1}
                </span>
                <div className="track-header-meta">
                  <div className="track-name">{layer.name}</div>
                  {layerHasStems ? (
                    <div
                      className="track-stem-pills"
                      title={`V${layer.index + 1} VirtualDJ Stems (Full / Acapella / Instrumental)`}
                    >
                      <button
                        className={`tstem-btn ${layer.stemMode === 'full' ? 'active' : ''}`}
                        onClick={() => onChangeLayerStemMode(layer.index, 'full')}
                      >
                        Full
                      </button>
                      <button
                        className={`tstem-btn tstem-aca ${layer.stemMode === 'acapella' ? 'active' : ''}`}
                        onClick={() => onChangeLayerStemMode(layer.index, 'acapella')}
                      >
                        Aca
                      </button>
                      <button
                        className={`tstem-btn tstem-inst ${layer.stemMode === 'instrumental' ? 'active' : ''}`}
                        onClick={() => onChangeLayerStemMode(layer.index, 'instrumental')}
                      >
                        Inst
                      </button>
                    </div>
                  ) : (
                    <div className="track-sub">{layerClips.length} clips</div>
                  )}
                </div>
                <div className="track-header-toggles">
                  <button
                    className={`mini-toggle ${layer.visible ? 'on' : ''}`}
                    onClick={() => onToggleLayerVisible(layer.index)}
                    title={layer.visible ? 'Hide video layer' : 'Show video layer'}
                  >
                    {layer.visible ? <Eye size={12} /> : <EyeOff size={12} />}
                  </button>
                  <button
                    className={`mini-toggle ${!layer.audioMuted ? 'on-audio' : ''}`}
                    onClick={() => onToggleLayerAudioMute(layer.index)}
                    title={
                      layer.audioMuted
                        ? 'Unmute this video layer audio to line up with remix audio'
                        : 'Mute this video layer audio'
                    }
                  >
                    {layer.audioMuted ? <VolumeX size={12} /> : <Volume2 size={12} />}
                  </button>
                  <button
                    className={`mini-toggle mini-solo ${layer.audioSolo ? 'on-solo' : ''}`}
                    onClick={() => onToggleLayerAudioSolo(layer.index)}
                    title="Solo this layer's audio"
                  >
                    S
                  </button>
                </div>
              </div>
            );
          })}

          <div className={`track-header-cell track-h-lyrics ${lyricsExpanded ? 'expanded' : ''}`}>
            <span className="track-badge badge-lyrics">LY</span>
            <div className="track-header-meta">
              <div className="track-name">
                Lyrics{lyricsEdited ? ' *' : ''}
              </div>
              <div className="track-sub">
                {lyrics && lyrics.lines.length > 0
                  ? `${lyrics.lines.length}L • ${lyrics.words.length}W`
                  : 'Double-click lane'}
              </div>
            </div>
            <div className="track-header-toggles">
              <button
                className={`mini-toggle mini-words-toggle ${showLyricWordsLane ? 'on-audio' : ''}`}
                disabled={!lyrics || lyrics.lines.length === 0}
                onClick={() => setShowLyricWordsLane((v) => !v)}
                title="Toggle expandable Word-by-Word timing sub-lane right above the A1 waveform"
              >
                W
              </button>
              <button
                className="mini-toggle"
                onClick={() => {
                  const newId = onAddLyricLine(undefined, 'New lyric line');
                  setEditingLyricId(newId);
                  setEditingLyricText('New lyric line');
                }}
                title="Add a new synced lyric line at playhead"
              >
                <Plus size={11} />
              </button>
              <button
                className="mini-toggle"
                onClick={() => onOpenLyricsAcquire('online')}
                title="Fetch Online (LRCLIB) or AI Vocal-Stem Lyrics"
              >
                <Sparkles size={11} />
              </button>
              <button
                className={`mini-toggle ${lyricsEdited ? 'on-audio' : ''}`}
                disabled={!lyrics || lyrics.lines.length === 0}
                onClick={onSyncLyricsToVdj}
                title="Sync edited word-by-word lyrics into VirtualDJ extra.db (keeps track as Video, with automatic backup)"
              >
                <Database size={11} />
              </button>
              <button
                className="mini-toggle"
                disabled={!lyrics || lyrics.lines.length === 0}
                onClick={onSaveLrcFile}
                title="Export external .lrc karaoke file (Save As…)"
              >
                <Save size={11} />
              </button>
            </div>
          </div>

          <div className="track-header-cell track-h-wave">
            <span className="track-badge badge-a1">A1</span>
            <div className="track-header-meta">
              <div className="track-name">Base Audio</div>
              {baseSourcePath && stemsMap[baseSourcePath]?.status === 'ready' ? (
                <div
                  className="track-stem-pills"
                  title="Base Track A1 VirtualDJ Stems (Full / Acapella / Instrumental)"
                >
                  <button
                    className={`tstem-btn ${baseStemMode === 'full' ? 'active' : ''}`}
                    onClick={() => onChangeBaseStemMode('full')}
                  >
                    Full
                  </button>
                  <button
                    className={`tstem-btn tstem-aca ${baseStemMode === 'acapella' ? 'active' : ''}`}
                    onClick={() => onChangeBaseStemMode('acapella')}
                  >
                    Aca
                  </button>
                  <button
                    className={`tstem-btn tstem-inst ${baseStemMode === 'instrumental' ? 'active' : ''}`}
                    onClick={() => onChangeBaseStemMode('instrumental')}
                  >
                    Inst
                  </button>
                </div>
              ) : (
                <div className="track-sub">
                  {baseWaveform?.loading
                    ? 'Decoding…'
                    : showWaveformOverlay && selectedVideoClip
                      ? 'Overlay ON'
                      : 'Remix Track'}
                </div>
              )}
            </div>
            <div className="track-header-toggles">
              <button
                className={`mini-toggle ${!baseAudioMuted ? 'on-cyan' : ''}`}
                onClick={onToggleBaseAudioMute}
                title={baseAudioMuted ? 'Unmute Base Remix Audio' : 'Mute Base Remix Audio'}
              >
                {baseAudioMuted ? <VolumeX size={12} /> : <Volume2 size={12} />}
              </button>
              <button
                className={`mini-toggle mini-solo ${baseAudioSolo ? 'on-solo' : ''}`}
                onClick={onToggleBaseAudioSolo}
                title="Solo Base Remix Audio"
              >
                S
              </button>
            </div>
          </div>

          <div className="track-header-cell track-h-edits">
            <span className="track-badge badge-fx">FX</span>
            <div className="track-header-meta">
              <div className="track-name">Track Cleaner</div>
              <div className="track-sub">{audioEdits.length} edits</div>
            </div>
          </div>
        </div>

        <div
          className={`timeline-scroll ${tool === 'razor' ? 'cursor-razor' : tool === 'slip' ? 'cursor-slip' : ''}`}
          ref={scrollRef}
        >
          {tapSyncState && (() => {
            const tsLine = lyrics?.lines.find((l) => l.id === tapSyncState.lineId);
            if (!tsLine) return null;
            const prevWord = tapSyncState.wordIndex > 0 ? tsLine.words[tapSyncState.wordIndex - 1] : null;
            const curWord = tsLine.words[tapSyncState.wordIndex] ?? null;
            const nextWords = tsLine.words.slice(tapSyncState.wordIndex + 1, tapSyncState.wordIndex + 4);
            return (
              <div className="tl-tapsync-bar">
                <span className="tl-tapsync-badge">TAP SYNC</span>
                <div className="tl-tapsync-words">
                  {prevWord && <span className="ts-prev">{prevWord.text}</span>}
                  {curWord && <span className="ts-cur">{curWord.text}</span>}
                  {nextWords.map((nw) => (
                    <span key={nw.id} className="ts-next">{nw.text}</span>
                  ))}
                </div>
                <span className="tl-tapsync-count">
                  {Math.min(tapSyncState.wordIndex + 1, tsLine.words.length)}/{tsLine.words.length}
                </span>
                <button
                  type="button"
                  className="btn btn-xs btn-primary"
                  onClick={onTapSyncStamp}
                >
                  Tap (T)
                </button>
                <button
                  type="button"
                  className="btn btn-xs btn-accent-soft"
                  onClick={() => onFinishTapSync(true)}
                >
                  <Check size={11} /> Done
                </button>
                <button
                  type="button"
                  className="btn btn-xs btn-ghost"
                  onClick={() => onFinishTapSync(false)}
                >
                  <X size={11} /> Cancel (Esc)
                </button>
              </div>
            );
          })()}

          <div
            ref={canvasStackRef}
            className="timeline-canvas-stack"
            style={{ width: `${contentWidth}px` }}
            onMouseDown={(e) => {
              if (e.button !== 0 || tool === 'razor') return;
              const targetEl = e.target as HTMLElement;
              if (targetEl.closest('input, textarea, button, select')) return;
              if (targetEl.closest('[data-sel-kind], .timeline-ruler, .lane-wave')) return;
              const stackEl = canvasStackRef.current;
              if (!stackEl) return;
              const rect = stackEl.getBoundingClientRect();
              dragRef.current = {
                kind: 'marquee',
                startClientX: e.clientX,
                startClientY: e.clientY,
                startStackX: e.clientX - rect.left,
                startStackY: e.clientY - rect.top,
                additive: e.shiftKey,
                baseSelection: multiSelection,
                active: false,
              };
            }}
          >
            {/* Ruler */}
            <div
              className="timeline-ruler"
              title="Click/drag to scrub • Right-click a Hot Cue flag on the ruler to delete it"
              onMouseDown={(e) => {
                if (e.button !== 0) return;
                e.stopPropagation();
                dragRef.current = { kind: 'scrub' };
                onSeek(timeFromClientX(e.clientX));
              }}
              onContextMenu={(e) => {
                if (!onDeleteCue) return;
                const clickT = timeFromClientX(e.clientX);
                const hitThresholdSec = 14 / pxPerSec;
                const nearestCue = cues
                  .filter((c) => (c.type || 'cue').toLowerCase() === 'cue')
                  .sort((a, b) => Math.abs(a.pos - clickT) - Math.abs(b.pos - clickT))[0];
                if (nearestCue && Math.abs(nearestCue.pos - clickT) <= hitThresholdSec) {
                  e.preventDefault();
                  onDeleteCue(nearestCue);
                }
              }}
            >
              <canvas ref={rulerCanvasRef} />
            </div>

            {/* SONG MAPS: Color-Coded VirtualDJ Song Map Bar (<Scan SongMap> + Type="remix" POIs) */}
            <div
              className="track-lane lane-phases"
              onClick={(e) => {
                if (justFinishedMarqueeRef.current) return;
                if (e.target === e.currentTarget) {
                  if (tool === 'razor') {
                    onAddSongMap('verse', timeFromClientX(e.clientX));
                  } else {
                    onSelect(null);
                    onSeek(timeFromClientX(e.clientX));
                  }
                }
              }}
              onContextMenu={(e) => {
                if (e.target === e.currentTarget) {
                  openContextMenu(e, { kind: 'lane-songmap' });
                }
              }}
            >
              {songMaps.length === 0 ? (
                <div
                  className="phase-empty-hint"
                  onContextMenu={(e) => openContextMenu(e, { kind: 'lane-songmap' })}
                >
                  Click <strong>Reload VDJ</strong> to pull VirtualDJ&apos;s Song Map, or <strong>Auto-Detect</strong> to analyze the waveform
                </div>
              ) : (
                [...songMaps]
                  .sort((a, b) => a.pos - b.pos)
                  .map((sm, idx, arr) => {
                    const nextPos = idx + 1 < arr.length ? arr[idx + 1].pos : safeDuration;
                    const dur = Math.max(0.1, nextPos - sm.pos);
                    const left = sm.pos * pxPerSec;
                    const width = Math.max(18, dur * pxPerSec);
                    const isSelected = isItemSelected({ kind: 'songmap', id: sm.id });
                    const bars = beatDuration > 0 ? dur / (beatDuration * 4) : null;
                    return (
                      <div
                        key={sm.id}
                        data-sel-kind="songmap"
                        data-sel-id={sm.id}
                        className={`tl-phase-block ${isSelected ? 'selected' : ''} ${isSelected && multiSelection.length > 1 ? 'multi-selected' : ''}`}
                        style={{
                          left: `${left}px`,
                          width: `${width}px`,
                          borderTopColor: sm.color,
                          borderLeftColor: sm.color,
                          background: `${sm.color}28`,
                        }}
                        title={`${sm.name} (Song Map Section)\nStart: ${formatTimecode(sm.pos)}${bars ? ` • ${bars.toFixed(1)} bars` : ''}\nDouble-click to jump • Right-click for menu`}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          onSeek(sm.pos);
                        }}
                        onContextMenu={(e) => {
                          onSelect({ kind: 'songmap', id: sm.id });
                          openContextMenu(e, { kind: 'songmap', clip: sm });
                        }}
                        onMouseDown={(e) => {
                          if (e.button !== 0) return;
                          e.stopPropagation();
                          if (tool === 'razor') {
                            onAddSongMap(sm.kind === 'verse' ? 'chorus' : 'verse', timeFromClientX(e.clientX));
                            return;
                          }
                          if (e.shiftKey || e.ctrlKey || e.metaKey) {
                            onToggleSelectItem({ kind: 'songmap', id: sm.id });
                            return;
                          }
                          if (tryStartMultiMove(e, { kind: 'songmap', id: sm.id }, sm.pos)) return;
                          onSelect({ kind: 'songmap', id: sm.id });
                          dragRef.current = {
                            kind: 'songmap-move',
                            sectionId: sm.id,
                            startX: e.clientX,
                            orig: { ...sm },
                          };
                        }}
                      >
                        <span
                          className="phase-dot"
                          style={{ background: sm.color }}
                        />
                        <span className="phase-label">{sm.name}</span>
                        {width > 74 && bars !== null && (
                          <span className="phase-bars">{Math.round(bars)}b</span>
                        )}
                      </div>
                    );
                  })
              )}
            </div>

            {/* AM: VirtualDJ Automix POIs Lane (realStart/cutStart/fadeStart/tempoStart -> tempoEnd/fadeEnd/cutEnd/realEnd) */}
            <div
              className="track-lane lane-automix"
              onClick={(e) => {
                if (justFinishedMarqueeRef.current) return;
                if (e.target === e.currentTarget) {
                  onSelect(null);
                  onSeek(timeFromClientX(e.clientX));
                }
              }}
              onDoubleClick={(e) => {
                if (e.target === e.currentTarget) {
                  const t = timeFromClientX(e.clientX);
                  const suggested = suggestNextAutomixPoint(automixPois, t, safeDuration);
                  onAddAutomixPoi(suggested, t);
                }
              }}
              onContextMenu={(e) => {
                if (e.target === e.currentTarget) {
                  openContextMenu(e, { kind: 'lane-automix' });
                }
              }}
            >
              {(() => {
                const sortedAm = [...automixPois].sort((a, b) => a.pos - b.pos);
                const inPts = sortedAm.filter((m) => getAutomixPointDef(m.point).side === 'in');
                const outPts = sortedAm.filter((m) => getAutomixPointDef(m.point).side === 'out');
                const inZoneStart = inPts.length > 0 ? inPts[0].pos : null;
                const inZoneEnd = inPts.length > 1 ? inPts[inPts.length - 1].pos : null;
                const outZoneStart = outPts.length > 1 ? outPts[0].pos : null;
                const outZoneEnd = outPts.length > 0 ? outPts[outPts.length - 1].pos : null;

                // Stagger nearby Automix pills vertically across 2 rows so close markers stay clickable
                let lastRow0Right = -Infinity;
                let lastRow1Right = -Infinity;

                return (
                  <>
                    {inZoneStart !== null && inZoneEnd !== null && inZoneEnd > inZoneStart + 0.05 && (
                      <div
                        className="automix-zone automix-zone-in"
                        style={{
                          left: `${inZoneStart * pxPerSec}px`,
                          width: `${Math.max(4, (inZoneEnd - inZoneStart) * pxPerSec)}px`,
                        }}
                      />
                    )}
                    {outZoneStart !== null && outZoneEnd !== null && outZoneEnd > outZoneStart + 0.05 && (
                      <div
                        className="automix-zone automix-zone-out"
                        style={{
                          left: `${outZoneStart * pxPerSec}px`,
                          width: `${Math.max(4, (outZoneEnd - outZoneStart) * pxPerSec)}px`,
                        }}
                      />
                    )}
                    {sortedAm.length === 0 ? (
                      <div
                        className="automix-empty-hint"
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          const t = timeFromClientX(e.clientX);
                          const suggested = suggestNextAutomixPoint(automixPois, t, safeDuration);
                          onAddAutomixPoi(suggested, t);
                        }}
                        onContextMenu={(e) => openContextMenu(e, { kind: 'lane-automix' })}
                      >
                        Double-click or right-click to place VirtualDJ Automix POIs (Real / Cut / Fade / Tempo In &amp; Out)
                      </div>
                    ) : (
                      sortedAm.map((am) => {
                        const def = getAutomixPointDef(am.point);
                        const x = am.pos * pxPerSec;
                        const isSelected = isItemSelected({ kind: 'automix', id: am.id });
                        const estW = 66;
                        let row = 0;
                        if (x < lastRow0Right + 2 && x >= lastRow1Right + 2) {
                          row = 1;
                          lastRow1Right = x + estW;
                        } else if (x < lastRow0Right + 2 && x < lastRow1Right + 2) {
                          row = lastRow0Right <= lastRow1Right ? 0 : 1;
                          if (row === 0) lastRow0Right = x + estW;
                          else lastRow1Right = x + estW;
                        } else {
                          row = 0;
                          lastRow0Right = x + estW;
                        }
                        return (
                          <div
                            key={am.id}
                            data-sel-kind="automix"
                            data-sel-id={am.id}
                            className={`tl-automix-pin row-${row} side-${def.side} ${isSelected ? 'selected' : ''} ${isSelected && multiSelection.length > 1 ? 'multi-selected' : ''}`}
                            style={{ left: `${x}px`, '--amx-color': def.color } as React.CSSProperties}
                            title={`${def.label} (Type="automix" Point="${am.point}")\n${def.description}\nPos: ${formatTimecode(am.pos)} (${am.pos.toFixed(3)}s)\nDrag to move (Alt = free) • Double-click to jump • Right-click for menu`}
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              onSeek(am.pos);
                            }}
                            onContextMenu={(e) => {
                              onSelect({ kind: 'automix', id: am.id });
                              openContextMenu(e, { kind: 'automix', clip: am });
                            }}
                            onMouseDown={(e) => {
                              if (e.button !== 0) return;
                              e.stopPropagation();
                              if (e.shiftKey || e.ctrlKey || e.metaKey) {
                                onToggleSelectItem({ kind: 'automix', id: am.id });
                                return;
                              }
                              if (tryStartMultiMove(e, { kind: 'automix', id: am.id }, am.pos)) return;
                              onSelect({ kind: 'automix', id: am.id });
                              dragRef.current = {
                                kind: 'automix-move',
                                amxId: am.id,
                                startX: e.clientX,
                                orig: { ...am },
                              };
                            }}
                          >
                            <span className="automix-stem" />
                            <span className="automix-pill">
                              <span className="automix-dot" />
                              {def.shortLabel}
                            </span>
                          </div>
                        );
                      })
                    )}
                  </>
                );
              })()}
            </div>

            {/* VFX: Video FX Action POIs Lane (Paired ON -> OFF) */}
            <div
              className="track-lane lane-vfx"
              onClick={(e) => {
                if (justFinishedMarqueeRef.current) return;
                if (e.target === e.currentTarget) {
                  onSelect(null);
                  onSeek(timeFromClientX(e.clientX));
                }
              }}
              onContextMenu={(e) => {
                if (e.target === e.currentTarget) {
                  openContextMenu(e, { kind: 'lane-vfx' });
                }
              }}
            >
              {videoFxClips.map((fx) => {
                const left = fx.pos * pxPerSec;
                const width = Math.max(14, fx.length * pxPerSec);
                const isSelected = isItemSelected({ kind: 'vfx', id: fx.id });
                const presetDef = getVideoFxPreset(fx.preset);
                const beats = beatDuration > 0 ? fx.length / beatDuration : null;
                return (
                  <div
                    key={fx.id}
                    data-sel-kind="vfx"
                    data-sel-id={fx.id}
                    className={`tl-clip tl-vfx-clip ${isSelected ? 'selected' : ''} ${isSelected && multiSelection.length > 1 ? 'multi-selected' : ''}`}
                    style={{
                      left: `${left}px`,
                      width: `${width}px`,
                      borderColor: presetDef.color,
                      background: `linear-gradient(180deg, ${presetDef.color}55, ${presetDef.color}2e)`,
                    }}
                    title={`${fx.label} (Action POI ON → OFF)\nON: ${formatTimecode(fx.pos)} • OFF: ${formatTimecode(fx.pos + fx.length)}\nEffect: '${fx.vdjName}' • Right-click for menu`}
                    onContextMenu={(e) => {
                      onSelect({ kind: 'vfx', id: fx.id });
                      openContextMenu(e, { kind: 'vfx', clip: fx });
                    }}
                    onMouseDown={(e) => {
                      if (e.button !== 0) return;
                      e.stopPropagation();
                      if (e.shiftKey || e.ctrlKey || e.metaKey) {
                        onToggleSelectItem({ kind: 'vfx', id: fx.id });
                        return;
                      }
                      if (tryStartMultiMove(e, { kind: 'vfx', id: fx.id }, fx.pos)) return;
                      onSelect({ kind: 'vfx', id: fx.id });
                      dragRef.current = {
                        kind: 'vfx-move',
                        fxId: fx.id,
                        startX: e.clientX,
                        orig: { ...fx },
                      };
                    }}
                  >
                    <div
                      className="clip-handle handle-left"
                      title="Drag to move ON Action POI"
                      onMouseDown={(e) => {
                        if (e.button !== 0) return;
                        e.stopPropagation();
                        onSelect({ kind: 'vfx', id: fx.id });
                        dragRef.current = {
                          kind: 'vfx-trim-left',
                          fxId: fx.id,
                          startX: e.clientX,
                          orig: { ...fx },
                        };
                      }}
                    />
                    <div className="clip-content">
                      <span className="clip-label">
                        ✦ {fx.label}
                        {width > 95 ? ' (ON→OFF)' : ''}
                      </span>
                      {width > 60 && (
                        <span className="clip-meta">
                          {beats ? `${beats.toFixed(1)}b` : `${fx.length.toFixed(2)}s`}
                        </span>
                      )}
                    </div>
                    <div
                      className="clip-handle handle-right"
                      title="Drag to move OFF Action POI"
                      onMouseDown={(e) => {
                        if (e.button !== 0) return;
                        e.stopPropagation();
                        onSelect({ kind: 'vfx', id: fx.id });
                        dragRef.current = {
                          kind: 'vfx-trim-right',
                          fxId: fx.id,
                          startX: e.clientX,
                          orig: { ...fx },
                        };
                      }}
                    />
                  </div>
                );
              })}
            </div>

            {/* Multi-layer Video Tracks (V3, V2, V1) */}
            {displayLayers.map((layer) => {
              const clipsOnLayer = videoClips.filter(
                (c) => (c.layer ?? 0) === layer.index
              );
              return (
                <div
                  key={layer.index}
                  className={`track-lane lane-video ${!layer.visible ? 'lane-muted-visual' : ''}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'copy';
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const binId = e.dataTransfer.getData('application/vdj-bin-id');
                    if (!binId) return;
                    const dropT = snapTime(timeFromClientX(e.clientX), {
                      snapDivision,
                      beatDuration,
                      phase,
                      snapEdges,
                      edgeThresholdSec: 10 / pxPerSec,
                      maxDuration: safeDuration,
                    });
                    onDropBinItemAt(binId, dropT, layer.index);
                  }}
                  onClick={(e) => {
                    if (justFinishedMarqueeRef.current) return;
                    if (e.target === e.currentTarget) {
                      onSelect(null);
                      onSeek(timeFromClientX(e.clientX));
                    }
                  }}
                  onContextMenu={(e) => {
                    if (e.target === e.currentTarget) {
                      openContextMenu(e, { kind: 'lane-video', layerIndex: layer.index });
                    }
                  }}
                >
                  {clipsOnLayer.map((clip) => {
                    const left = clip.pos * pxPerSec;
                    const width = Math.max(10, clip.length * pxPerSec);
                    const isSelected = isItemSelected({ kind: 'video', id: clip.id });
                    const name = clip.source.split(/[\\/]/).pop() ?? 'Video Clip';
                    const rate = getClipPlaybackRate(clip);
                    const beats = beatDuration > 0 ? clip.length / beatDuration : null;
                    const waveKey = resolveClipWaveformPath
                      ? resolveClipWaveformPath(clip.source, layer.index)
                      : clip.source;
                    const waveEntry = waveformStore[waveKey] ?? waveformStore[clip.source];

                    return (
                      <div
                        key={clip.id}
                        data-sel-kind="video"
                        data-sel-id={clip.id}
                        className={`tl-clip tl-video-clip layer-color-${layer.index % 3} ${isSelected ? 'selected' : ''} ${isSelected && multiSelection.length > 1 ? 'multi-selected' : ''} ${clip.mode === 'stretch' ? 'is-stretch' : ''}`}
                        style={{ left: `${left}px`, width: `${width}px` }}
                        title={`${name} (V${layer.index + 1})\nPos: ${formatTimecode(clip.pos)} • Len: ${clip.length.toFixed(3)}s\nSrc In: ${formatTimecode(clip.sourcepos)} • Rate: ${rate.toFixed(2)}×\nTip: Right-click for menu • Ctrl+C/X/V/D • Hold Shift+Drag to slip sync`}
                        onContextMenu={(e) => {
                          onSelect({ kind: 'video', id: clip.id });
                          openContextMenu(e, { kind: 'video', clip });
                        }}
                        onMouseDown={(e) => {
                          if (e.button !== 0) return;
                          e.stopPropagation();
                          if (tool === 'razor') {
                            const splitT = snapTime(timeFromClientX(e.clientX), {
                              snapDivision,
                              beatDuration,
                              phase,
                              maxDuration: safeDuration,
                            });
                            onSplitVideoAt(clip.id, splitT);
                            return;
                          }
                          if (e.ctrlKey || e.metaKey) {
                            onToggleSelectItem({ kind: 'video', id: clip.id });
                            return;
                          }
                          if (tryStartMultiMove(e, { kind: 'video', id: clip.id }, clip.pos)) return;
                          onSelect({ kind: 'video', id: clip.id });
                          const isSlip = tool === 'slip' || e.shiftKey;
                          const isRipple = !isSlip && tool === 'ripple';
                          dragRef.current = {
                            kind: isSlip
                              ? 'video-slip'
                              : isRipple
                                ? 'video-ripple-move'
                                : 'video-move',
                            clipId: clip.id,
                            startX: e.clientX,
                            startY: e.clientY,
                            orig: { ...clip },
                            ...(isRipple ? { origClips: videoClips.map((c) => ({ ...c })) } : {}),
                          };
                        }}
                      >
                        {/* Embedded Clip Audio Waveform (viewport-windowed) */}
                        <ClipWaveformCanvas
                          clip={clip}
                          entry={waveEntry}
                          clipLeftPx={left}
                          widthPx={width}
                          heightPx={VIDEO_LANE_HEIGHT - 12}
                          viewStartX={viewStartX}
                          viewEndX={viewEndX}
                          theme={theme}
                        />

                        <div
                          className={`clip-handle handle-left ${tool === 'stretch' ? 'handle-stretch' : tool === 'ripple' ? 'handle-ripple' : ''}`}
                          title={
                            tool === 'stretch'
                              ? 'Drag to Rate-Stretch clip from left (hold Alt for free unsnapped stretch)'
                              : tool === 'ripple'
                                ? 'Ripple Trim Left: trim clip in-point in place and shift all downstream clips on this layer'
                                : 'Drag to Trim left edge • Hold Ctrl+Drag to Rate-Stretch'
                          }
                          onMouseDown={(e) => {
                            if (e.button !== 0) return;
                            e.stopPropagation();
                            onSelect({ kind: 'video', id: clip.id });
                            const isStretch = tool === 'stretch' || e.ctrlKey || e.metaKey;
                            const isRipple = !isStretch && tool === 'ripple';
                            dragRef.current = {
                              kind: isStretch
                                ? 'video-stretch-left'
                                : isRipple
                                  ? 'video-ripple-trim-left'
                                  : 'video-trim-left',
                              clipId: clip.id,
                              startX: e.clientX,
                              startY: e.clientY,
                              orig: { ...clip },
                              ...(isRipple ? { origClips: videoClips.map((c) => ({ ...c })) } : {}),
                            };
                          }}
                        />
                        <div className="clip-content">
                          <span className="clip-label">{name}</span>
                          {width > 64 && (
                            <span className="clip-meta">
                              {clip.mode === 'stretch' ? `⚡${rate.toFixed(2)}×` : '1.00×'}
                              {beats ? ` • ${beats.toFixed(1)}b` : ''}
                              {` • in ${clip.sourcepos.toFixed(2)}s`}
                            </span>
                          )}
                        </div>
                        <div
                          className={`clip-handle handle-right ${tool === 'stretch' ? 'handle-stretch' : tool === 'ripple' ? 'handle-ripple' : ''}`}
                          title={
                            tool === 'stretch'
                              ? 'Drag to Rate-Stretch clip from right (hold Alt for free unsnapped stretch)'
                              : tool === 'ripple'
                                ? 'Ripple Trim Right: extend/trim clip and shift all downstream clips on this layer'
                                : 'Drag to Trim right edge • Hold Ctrl+Drag to Rate-Stretch'
                          }
                          onMouseDown={(e) => {
                            if (e.button !== 0) return;
                            e.stopPropagation();
                            onSelect({ kind: 'video', id: clip.id });
                            const isStretch = tool === 'stretch' || e.ctrlKey || e.metaKey;
                            const isRipple = !isStretch && tool === 'ripple';
                            dragRef.current = {
                              kind: isStretch
                                ? 'video-stretch-right'
                                : isRipple
                                  ? 'video-ripple-trim-right'
                                  : 'video-trim-right',
                              clipId: clip.id,
                              startX: e.clientX,
                              startY: e.clientY,
                              orig: { ...clip },
                              ...(isRipple ? { origClips: videoClips.map((c) => ({ ...c })) } : {}),
                            };
                          }}
                        />
                      </div>
                    );
                  })}
                </div>
              );
            })}

            {/* LY: Expandable 2-Row Synced Lyrics Lane (Sentences + Word-by-Word timing directly above A1 waveform) */}
            <div
              className={`track-lane lane-lyrics ${lyricsExpanded ? 'expanded' : ''}`}
              onClick={(e) => {
                if (justFinishedMarqueeRef.current) return;
                if (
                  e.target === e.currentTarget ||
                  (e.target as HTMLElement).classList.contains('lane-lyrics-sentences') ||
                  (e.target as HTMLElement).classList.contains('lane-lyrics-words')
                ) {
                  onSelect(null);
                  onSeek(timeFromClientX(e.clientX));
                }
              }}
              onDoubleClick={(e) => {
                if (
                  e.target === e.currentTarget ||
                  (e.target as HTMLElement).classList.contains('lane-lyrics-sentences')
                ) {
                  const t = timeFromClientX(e.clientX);
                  const newId = onAddLyricLine(t, 'New lyric line');
                  setEditingLyricId(newId);
                  setEditingLyricText('New lyric line');
                }
              }}
              onContextMenu={(e) => {
                if (
                  e.target === e.currentTarget ||
                  (e.target as HTMLElement).classList.contains('lane-lyrics-sentences') ||
                  (e.target as HTMLElement).classList.contains('lane-lyrics-words')
                ) {
                  openContextMenu(e, { kind: 'lane-lyrics' });
                }
              }}
            >
              {(!lyrics || lyrics.lines.length === 0) ? (
                <div
                  className="lyric-empty-hint"
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    const t = timeFromClientX(e.clientX);
                    const newId = onAddLyricLine(t, 'New lyric line');
                    setEditingLyricId(newId);
                    setEditingLyricText('New lyric line');
                  }}
                  onContextMenu={(e) => openContextMenu(e, { kind: 'lane-lyrics' })}
                >
                  Double-click or right-click to add synced lyrics (or load a track with VirtualDJ lyrics)
                </div>
              ) : (
                <>
                  <div className="lane-lyrics-sentences">
                    {lyrics.lines.map((line) => {
                      const left = line.start * pxPerSec;
                      const width = Math.max(24, (line.end - line.start) * pxPerSec);
                      const isEditing = editingLyricId === line.id;
                      const isLineSelected = isItemSelected({ kind: 'lyric', id: line.id });
                      const isChildFocused =
                        selection?.kind === 'lyric' && selection.id === line.id && Boolean(selection.wordId);
                      const isSelected = isLineSelected || isChildFocused;
                      if (
                        !isEditing &&
                        (left + width < viewport.scrollLeft - 240 ||
                          left > viewport.scrollLeft + viewport.width + 240)
                      ) {
                        return null;
                      }
                      const isActive =
                        currentTime >= line.start - 0.08 && currentTime <= line.end + 0.15;
                      const lineSpan = Math.max(0.05, line.end - line.start);

                      const commitInlineEdit = () => {
                        const trimmed = editingLyricText.trim();
                        if (trimmed && trimmed !== line.text) {
                          onUpdateLyricText(line.id, trimmed);
                        }
                        setEditingLyricId(null);
                      };

                      return (
                        <div
                          key={line.id}
                          data-sel-kind="lyric"
                          data-sel-id={line.id}
                          className={`tl-lyric-pill ${isActive ? 'active' : ''} ${isSelected ? 'selected' : ''} ${isLineSelected && multiSelection.length > 1 ? 'multi-selected' : ''} ${line.hasExplicit ? 'explicit' : ''} ${isEditing ? 'editing' : ''}`}
                          style={{
                            left: `${left}px`,
                            width: isEditing ? `${Math.max(width, 210)}px` : `${width}px`,
                          }}
                          title={`${line.text}\n${formatTimecode(line.start)} – ${formatTimecode(line.end)}\nDrag to move • Drag edges to scale • Double-click to edit text • Right-click for Tap-Sync / Split / Merge / Explode`}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            onSelect({ kind: 'lyric', id: line.id });
                            setEditingLyricId(line.id);
                            setEditingLyricText(line.text);
                          }}
                          onMouseDown={(e) => {
                            if (isEditing || e.button !== 0) return;
                            e.stopPropagation();
                            if (tool === 'razor') {
                              const splitT = snapTime(timeFromClientX(e.clientX), {
                                snapDivision,
                                beatDuration,
                                phase,
                                maxDuration: safeDuration,
                              });
                              onSplitLyricAt(line.id, splitT);
                              return;
                            }
                            if (e.shiftKey || e.ctrlKey || e.metaKey) {
                              onToggleSelectItem({ kind: 'lyric', id: line.id });
                              return;
                            }
                            if (tryStartMultiMove(e, { kind: 'lyric', id: line.id }, line.start)) {
                              return;
                            }
                            onSelect({ kind: 'lyric', id: line.id });
                            dragRef.current = {
                              kind: 'lyric-move',
                              lineId: line.id,
                              startX: e.clientX,
                              orig: { ...line, words: line.words.map((w) => ({ ...w })) },
                            };
                          }}
                          onContextMenu={(e) => {
                            onSelect({ kind: 'lyric', id: line.id });
                            openContextMenu(e, { kind: 'lyric', clip: line });
                          }}
                        >
                          {!isEditing && line.words.slice(1).map((w) => {
                            const pct = clamp(((w.start - line.start) / lineSpan) * 100, 1, 99);
                            return (
                              <span
                                key={`tk_${w.id}`}
                                className="tl-lyric-word-tick"
                                style={{ left: `${pct}%` }}
                              />
                            );
                          })}

                          {!isEditing && (
                            <div
                              className="lyric-handle handle-left"
                              title="Drag to adjust lyric start time (Alt for free timing)"
                              onMouseDown={(e) => {
                                if (e.button !== 0) return;
                                e.stopPropagation();
                                onSelect({ kind: 'lyric', id: line.id });
                                dragRef.current = {
                                  kind: 'lyric-trim-left',
                                  lineId: line.id,
                                  startX: e.clientX,
                                  orig: { ...line, words: line.words.map((w) => ({ ...w })) },
                                };
                              }}
                            />
                          )}

                          {isEditing ? (
                            <input
                              className="tl-lyric-inline-input"
                              type="text"
                              value={editingLyricText}
                              autoFocus
                              onFocus={(e) => e.currentTarget.select()}
                              onChange={(e) => setEditingLyricText(e.target.value)}
                              onMouseDown={(e) => e.stopPropagation()}
                              onClick={(e) => e.stopPropagation()}
                              onBlur={commitInlineEdit}
                              onKeyDown={(e) => {
                                e.stopPropagation();
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  commitInlineEdit();
                                } else if (e.key === 'Escape') {
                                  e.preventDefault();
                                  setEditingLyricId(null);
                                }
                              }}
                            />
                          ) : (
                            <>
                              {line.hasExplicit && <span className="lyric-exp-dot" />}
                              <span className="tl-lyric-text">{line.text}</span>
                            </>
                          )}

                          {!isEditing && (
                            <div
                              className="lyric-handle handle-right"
                              title="Drag to adjust lyric end time (Alt for free timing)"
                              onMouseDown={(e) => {
                                if (e.button !== 0) return;
                                e.stopPropagation();
                                onSelect({ kind: 'lyric', id: line.id });
                                dragRef.current = {
                                  kind: 'lyric-trim-right',
                                  lineId: line.id,
                                  startX: e.clientX,
                                  orig: { ...line, words: line.words.map((w) => ({ ...w })) },
                                };
                              }}
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {lyricsExpanded && (
                    <div className="lane-lyrics-words">
                      {lyrics.lines.map((line) => {
                        const lineLeft = line.start * pxPerSec;
                        const lineWidth = Math.max(24, (line.end - line.start) * pxPerSec);
                        const isParentSelected =
                          selection?.kind === 'lyric' && selection.id === line.id;
                        const isLineWholeSelected = isItemSelected({ kind: 'lyric', id: line.id });
                        const hasEditingWord = line.words.some(
                          (w) => editingWordKey === `${line.id}:${w.id}`
                        );
                        if (
                          !hasEditingWord &&
                          (lineLeft + lineWidth < viewport.scrollLeft - 240 ||
                            lineLeft > viewport.scrollLeft + viewport.width + 240)
                        ) {
                          return null;
                        }
                        return line.words.map((w, wordIdx) => {
                          const wLeft = w.start * pxPerSec;
                          const wWidth = Math.max(10, (w.end - w.start) * pxPerSec);
                          const wKey = `${line.id}:${w.id}`;
                          const isEditingW = editingWordKey === wKey;
                          const isWordSel = isItemSelected({ kind: 'lyric', id: line.id, wordId: w.id });
                          const isWordFocused =
                            selection?.kind === 'lyric' &&
                            selection.id === line.id &&
                            selection.wordId === w.id;
                          const isWordActive =
                            currentTime >= w.start - 0.03 && currentTime <= w.end + 0.03;
                          const isTapTarget =
                            tapSyncState?.lineId === line.id &&
                            tapSyncState.wordIndex === wordIdx;

                          const commitWordEdit = () => {
                            const trimmed = editingWordText.trim();
                            if (trimmed && trimmed !== w.text) {
                              onUpdateLyricWord(line.id, w.id, { text: trimmed });
                            }
                            setEditingWordKey(null);
                          };

                          const prevWord = wordIdx > 0 ? line.words[wordIdx - 1] : null;
                          const showGapSplit =
                            isParentSelected &&
                            !isEditingW &&
                            wordIdx >= 1 &&
                            prevWord !== null &&
                            pxPerSec >= 24;
                          const splitMidX = prevWord
                            ? ((prevWord.end + w.start) / 2) * pxPerSec
                            : wLeft;

                          return (
                            <React.Fragment key={w.id}>
                              {showGapSplit && (
                                <button
                                  type="button"
                                  className="tl-word-split-btn"
                                  style={{ left: `${splitMidX}px` }}
                                  title={`Split sentence before "${w.text}"`}
                                  onMouseDown={(e) => e.stopPropagation()}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onSplitLyricAtWord(line.id, wordIdx);
                                  }}
                                >
                                  <Scissors size={9} />
                                </button>
                              )}
                              <div
                                data-sel-kind="lyric"
                                data-sel-id={line.id}
                                data-sel-word-id={w.id}
                                className={`tl-word-pill ${isWordActive ? 'active' : ''} ${isWordSel || isLineWholeSelected ? 'selected' : ''} ${isWordFocused ? 'word-focused' : ''} ${w.explicit ? 'explicit' : ''} ${isEditingW ? 'editing' : ''} ${wWidth < 22 ? 'compact' : ''} ${isTapTarget ? 'tap-target' : ''}`}
                                style={{
                                  left: `${wLeft}px`,
                                  width: isEditingW ? `${Math.max(wWidth, 92)}px` : `${wWidth}px`,
                                }}
                                title={`"${w.text}" (${formatTimecode(w.start)} – ${formatTimecode(w.end)})\nDrag: slide word • Shift+Drag: ripple-slide rest of sentence • Drag edges: resize • Double-click: edit • Right-click: menu`}
                                onDoubleClick={(e) => {
                                  e.stopPropagation();
                                  onSelect({ kind: 'lyric', id: line.id, wordId: w.id });
                                  setEditingWordKey(wKey);
                                  setEditingWordText(w.text);
                                }}
                                onMouseDown={(e) => {
                                  if (isEditingW || e.button !== 0) return;
                                  e.stopPropagation();
                                  if (tool === 'razor') {
                                    if (wordIdx >= 1) {
                                      onSplitLyricAtWord(line.id, wordIdx);
                                    } else {
                                      onSplitLyricAt(line.id, timeFromClientX(e.clientX));
                                    }
                                    return;
                                  }
                                  if (e.ctrlKey || e.metaKey) {
                                    onToggleSelectItem({ kind: 'lyric', id: line.id, wordId: w.id });
                                    return;
                                  }
                                  if (
                                    tryStartMultiMove(
                                      e,
                                      { kind: 'lyric', id: line.id, wordId: w.id },
                                      w.start
                                    )
                                  ) {
                                    return;
                                  }
                                  onSelect({ kind: 'lyric', id: line.id, wordId: w.id });
                                  dragRef.current = {
                                    kind: 'lyric-word-move',
                                    lineId: line.id,
                                    wordId: w.id,
                                    startX: e.clientX,
                                    origLine: { ...line, words: line.words.map((lw) => ({ ...lw })) },
                                    origWord: { ...w },
                                  };
                                }}
                                onContextMenu={(e) => {
                                  onSelect({ kind: 'lyric', id: line.id, wordId: w.id });
                                  openContextMenu(e, {
                                    kind: 'lyric-word',
                                    line,
                                    word: w,
                                    wordIndex: wordIdx,
                                  });
                                }}
                              >
                                {!isEditingW && wWidth >= 18 && (
                                  <div
                                    className="word-handle handle-left"
                                    title="Drag to adjust word start"
                                    onMouseDown={(e) => {
                                      if (e.button !== 0) return;
                                      e.stopPropagation();
                                      onSelect({ kind: 'lyric', id: line.id, wordId: w.id });
                                      dragRef.current = {
                                        kind: 'lyric-word-trim-left',
                                        lineId: line.id,
                                        wordId: w.id,
                                        startX: e.clientX,
                                        origLine: { ...line, words: line.words.map((lw) => ({ ...lw })) },
                                        origWord: { ...w },
                                      };
                                    }}
                                  />
                                )}
                                {isEditingW ? (
                                  <input
                                    className="tl-word-inline-input"
                                    type="text"
                                    value={editingWordText}
                                    autoFocus
                                    onFocus={(e) => e.currentTarget.select()}
                                    onChange={(e) => setEditingWordText(e.target.value)}
                                    onMouseDown={(e) => e.stopPropagation()}
                                    onClick={(e) => e.stopPropagation()}
                                    onBlur={commitWordEdit}
                                    onKeyDown={(e) => {
                                      e.stopPropagation();
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        commitWordEdit();
                                      } else if (e.key === 'Escape') {
                                        e.preventDefault();
                                        setEditingWordKey(null);
                                      }
                                    }}
                                  />
                                ) : (
                                  wWidth >= 18 && <span className="tl-word-text">{w.text}</span>
                                )}
                                {!isEditingW && wWidth >= 18 && (
                                  <div
                                    className="word-handle handle-right"
                                    title="Drag to adjust word end"
                                    onMouseDown={(e) => {
                                      if (e.button !== 0) return;
                                      e.stopPropagation();
                                      onSelect({ kind: 'lyric', id: line.id, wordId: w.id });
                                      dragRef.current = {
                                        kind: 'lyric-word-trim-right',
                                        lineId: line.id,
                                        wordId: w.id,
                                        startX: e.clientX,
                                        origLine: { ...line, words: line.words.map((lw) => ({ ...lw })) },
                                        origWord: { ...w },
                                      };
                                    }}
                                  />
                                )}
                              </div>
                            </React.Fragment>
                          );
                        });
                      })}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* A1: Base Audio Waveform + Dual-Waveform Overlay Lane */}
            <div
              className="track-lane lane-wave"
              onMouseDown={(e) => {
                if (e.button !== 0) return;
                e.stopPropagation();
                dragRef.current = { kind: 'scrub' };
                onSeek(timeFromClientX(e.clientX));
              }}
              onContextMenu={(e) => openContextMenu(e, { kind: 'lane-wave' })}
            >
              <canvas ref={waveCanvasRef} />
            </div>

            {/* FX: Track Cleaner Audio Edits Lane */}
            <div
              className="track-lane lane-audio-edits"
              onClick={(e) => {
                if (justFinishedMarqueeRef.current) return;
                if (e.target === e.currentTarget) {
                  onSelect(null);
                  onSeek(timeFromClientX(e.clientX));
                }
              }}
              onContextMenu={(e) => {
                if (e.target === e.currentTarget) {
                  openContextMenu(e, { kind: 'lane-audio' });
                }
              }}
            >
              {audioEdits.map((edit) => {
                const left = edit.pos * pxPerSec;
                const width = Math.max(10, edit.length * pxPerSec);
                const isSelected = isItemSelected({ kind: 'audio', id: edit.id });
                const label =
                  edit.kind === 'cut'
                    ? 'CUT'
                    : edit.kind === 'mutevocal'
                      ? 'MUTE VOCAL'
                      : edit.kind === 'reverse'
                        ? 'REVERSE'
                        : `LOOP ×${edit.loop ?? 2}`;

                return (
                  <div
                    key={edit.id}
                    data-sel-kind="audio"
                    data-sel-id={edit.id}
                    className={`tl-clip tl-audio-clip tl-kind-${edit.kind} ${isSelected ? 'selected' : ''} ${isSelected && multiSelection.length > 1 ? 'multi-selected' : ''}`}
                    style={{ left: `${left}px`, width: `${width}px` }}
                    title={`${label}\nPos: ${formatTimecode(edit.pos)} • Len: ${edit.length.toFixed(3)}s\nRight-click for menu • Ctrl+C/X/V/D`}
                    onContextMenu={(e) => {
                      onSelect({ kind: 'audio', id: edit.id });
                      openContextMenu(e, { kind: 'audio', clip: edit });
                    }}
                    onMouseDown={(e) => {
                      if (e.button !== 0) return;
                      e.stopPropagation();
                      if (tool === 'razor') {
                        const splitT = snapTime(timeFromClientX(e.clientX), {
                          snapDivision,
                          beatDuration,
                          phase,
                          maxDuration: safeDuration,
                        });
                        onSplitAudioAt(edit.id, splitT);
                        return;
                      }
                      if (e.shiftKey || e.ctrlKey || e.metaKey) {
                        onToggleSelectItem({ kind: 'audio', id: edit.id });
                        return;
                      }
                      if (tryStartMultiMove(e, { kind: 'audio', id: edit.id }, edit.pos)) return;
                      onSelect({ kind: 'audio', id: edit.id });
                      dragRef.current = {
                        kind: 'audio-move',
                        editId: edit.id,
                        startX: e.clientX,
                        orig: { ...edit },
                      };
                    }}
                  >
                    <div
                      className="clip-handle handle-left"
                      onMouseDown={(e) => {
                        if (e.button !== 0) return;
                        e.stopPropagation();
                        onSelect({ kind: 'audio', id: edit.id });
                        dragRef.current = {
                          kind: 'audio-trim-left',
                          editId: edit.id,
                          startX: e.clientX,
                          orig: { ...edit },
                        };
                      }}
                    />
                    <div className="clip-content">
                      <span className="clip-label">{label}</span>
                      {width > 64 && (
                        <span className="clip-meta">{edit.length.toFixed(2)}s</span>
                      )}
                    </div>
                    <div
                      className="clip-handle handle-right"
                      onMouseDown={(e) => {
                        if (e.button !== 0) return;
                        e.stopPropagation();
                        onSelect({ kind: 'audio', id: edit.id });
                        dragRef.current = {
                          kind: 'audio-trim-right',
                          editId: edit.id,
                          startX: e.clientX,
                          orig: { ...edit },
                        };
                      }}
                    />
                  </div>
                );
              })}
            </div>

            {/* Marquee Multi-Selection Box */}
            {marqueeBox && (
              <div
                className="tl-marquee-box"
                style={{
                  left: `${Math.min(marqueeBox.x1, marqueeBox.x2)}px`,
                  top: `${Math.min(marqueeBox.y1, marqueeBox.y2)}px`,
                  width: `${Math.abs(marqueeBox.x2 - marqueeBox.x1)}px`,
                  height: `${Math.abs(marqueeBox.y2 - marqueeBox.y1)}px`,
                }}
              />
            )}

            {/* Global Playhead Needle */}
            <div
              className="playhead-line"
              style={{ transform: `translateX(${playheadX}px)` }}
            >
              <div className="playhead-cap" />
            </div>
          </div>
        </div>
      </div>

      {/* Right-Click Context Menu */}
      {contextMenu && (() => {
        const { target, clickTime } = contextMenu;
        const clipDesc = describeClipboardItem(clipboard);
        const snappedClick = snapTime(clickTime, {
          snapDivision,
          beatDuration,
          phase,
          maxDuration: safeDuration,
        });

        const resolveSplitPoint = (pos: number, length: number): number | null => {
          if (snappedClick > pos + 0.05 && snappedClick < pos + length - 0.05) {
            return snappedClick;
          }
          if (clickTime > pos + 0.05 && clickTime < pos + length - 0.05) {
            return clickTime;
          }
          return null;
        };

        let headerTitle = '';
        let headerTime = formatTimecode(clickTime);
        if (target.kind === 'video') {
          const name = target.clip.source.split(/[\\/]/).pop() ?? 'Video Clip';
          headerTitle = `V${(target.clip.layer ?? 0) + 1} • ${name}`;
          headerTime = formatTimecode(target.clip.pos);
        } else if (target.kind === 'vfx') {
          headerTitle = `Video FX • ${target.clip.label}`;
          headerTime = formatTimecode(target.clip.pos);
        } else if (target.kind === 'audio') {
          headerTitle = `Track Cleaner • ${target.clip.kind.toUpperCase()}`;
          headerTime = formatTimecode(target.clip.pos);
        } else if (target.kind === 'songmap') {
          headerTitle = `Song Map • ${target.clip.name}`;
          headerTime = formatTimecode(target.clip.pos);
        } else if (target.kind === 'automix') {
          const def = getAutomixPointDef(target.clip.point);
          headerTitle = `Automix • ${def.label}`;
          headerTime = formatTimecode(target.clip.pos);
        } else if (target.kind === 'lyric') {
          headerTitle = `Lyric • "${target.clip.text}"`;
          headerTime = formatTimecode(target.clip.start);
        } else if (target.kind === 'lyric-word') {
          headerTitle = `Word • "${target.word.text}"`;
          headerTime = formatTimecode(target.word.start);
        } else if (target.kind === 'lane-video') {
          headerTitle = `Video Lane V${target.layerIndex + 1}`;
        } else if (target.kind === 'lane-vfx') {
          headerTitle = 'Video FX Lane';
        } else if (target.kind === 'lane-audio') {
          headerTitle = 'Track Cleaner Lane';
        } else if (target.kind === 'lane-songmap') {
          headerTitle = 'Song Maps Lane';
        } else if (target.kind === 'lane-automix') {
          headerTitle = 'Automix POIs Lane';
        } else if (target.kind === 'lane-lyrics') {
          headerTitle = 'Synced Lyrics Lane';
        } else {
          headerTitle = 'Base Audio Timeline';
        }

        const canAutoAlignClip = (clip: VideoEditClip): boolean => {
          if (!baseWaveform || baseWaveform.peaks.length === 0) return false;
          const waveKey = resolveClipWaveformPath
            ? resolveClipWaveformPath(clip.source, clip.layer ?? 0)
            : clip.source;
          return Boolean(
            (waveformStore[waveKey]?.peaks.length ?? 0) > 0 ||
              (waveformStore[clip.source]?.peaks.length ?? 0) > 0
          );
        };

        return (
          <div
            ref={contextMenuRef}
            className="tl-context-menu"
            role="menu"
            style={{ left: `${menuPos.left}px`, top: `${menuPos.top}px` }}
            onContextMenu={(e) => e.preventDefault()}
          >
            <div className="tl-ctx-header">
              <span className="tl-ctx-title" title={headerTitle}>
                {headerTitle}
              </span>
              <span className="tl-ctx-time">{headerTime}</span>
            </div>

            {target.kind === 'video' && (() => {
              const { clip } = target;
              const splitAt = resolveSplitPoint(clip.pos, clip.length);
              const rate = getClipPlaybackRate(clip);
              const isStretched = clip.mode === 'stretch' || Math.abs(rate - 1) > 0.005;
              const alignReady = canAutoAlignClip(clip);
              return (
                <>
                  <button
                    type="button"
                    className="tl-ctx-item"
                    role="menuitem"
                    onClick={() => runMenuAction(() => onCutClip({ kind: 'video', id: clip.id }))}
                  >
                    <Scissors size={13} />
                    <span className="tl-ctx-label">Cut</span>
                    <span className="tl-ctx-shortcut">Ctrl+X</span>
                  </button>
                  <button
                    type="button"
                    className="tl-ctx-item"
                    role="menuitem"
                    onClick={() => runMenuAction(() => onCopyClip({ kind: 'video', id: clip.id }))}
                  >
                    <Copy size={13} />
                    <span className="tl-ctx-label">Copy</span>
                    <span className="tl-ctx-shortcut">Ctrl+C</span>
                  </button>
                  <button
                    type="button"
                    className="tl-ctx-item"
                    role="menuitem"
                    disabled={!clipboard}
                    onClick={() =>
                      runMenuAction(() =>
                        onPasteClip({
                          targetLayer: clipboard?.kind === 'video' ? (clip.layer ?? 0) : undefined,
                        })
                      )
                    }
                  >
                    <ClipboardPaste size={13} />
                    <span className="tl-ctx-label">
                      {clipboard ? `Paste ${clipDesc} at Playhead` : 'Paste (Empty)'}
                    </span>
                    <span className="tl-ctx-shortcut">Ctrl+V</span>
                  </button>
                  <button
                    type="button"
                    className="tl-ctx-item"
                    role="menuitem"
                    onClick={() =>
                      runMenuAction(() => onDuplicateClip({ kind: 'video', id: clip.id }))
                    }
                  >
                    <CopyPlus size={13} />
                    <span className="tl-ctx-label">Duplicate Next</span>
                    <span className="tl-ctx-shortcut">Ctrl+D</span>
                  </button>
                  <div className="tl-ctx-sep" />
                  <button
                    type="button"
                    className="tl-ctx-item"
                    role="menuitem"
                    disabled={splitAt === null}
                    onClick={() =>
                      splitAt !== null &&
                      runMenuAction(() => onSplitVideoAt(clip.id, splitAt))
                    }
                  >
                    <SplitSquareHorizontal size={13} />
                    <span className="tl-ctx-label">
                      Split Here ({formatTimecode(splitAt ?? clickTime)})
                    </span>
                    <span className="tl-ctx-shortcut">S</span>
                  </button>
                  <button
                    type="button"
                    className="tl-ctx-item"
                    role="menuitem"
                    disabled={!alignReady}
                    onClick={() => runMenuAction(() => onAutoAlignVideoClip(clip.id))}
                  >
                    <Wand2 size={13} />
                    <span className="tl-ctx-label">Auto-Align Start to Audio</span>
                  </button>
                  {isStretched && (
                    <button
                      type="button"
                      className="tl-ctx-item"
                      role="menuitem"
                      onClick={() => runMenuAction(() => onResetVideoSpeed(clip.id))}
                    >
                      <RotateCcw size={13} />
                      <span className="tl-ctx-label">
                        Reset Speed to 1.00× (was {rate.toFixed(2)}×)
                      </span>
                    </button>
                  )}
                  <div className="tl-ctx-sep" />
                  <button
                    type="button"
                    className="tl-ctx-item tl-ctx-warn"
                    role="menuitem"
                    onClick={() =>
                      runMenuAction(() => onDeleteTarget({ kind: 'video', id: clip.id }, true))
                    }
                  >
                    <MoveHorizontal size={13} />
                    <span className="tl-ctx-label">Ripple Delete</span>
                    <span className="tl-ctx-shortcut">Shift+Del</span>
                  </button>
                  <button
                    type="button"
                    className="tl-ctx-item tl-ctx-danger"
                    role="menuitem"
                    onClick={() =>
                      runMenuAction(() => onDeleteTarget({ kind: 'video', id: clip.id }, false))
                    }
                  >
                    <Trash2 size={13} />
                    <span className="tl-ctx-label">Delete Clip</span>
                    <span className="tl-ctx-shortcut">Del</span>
                  </button>
                </>
              );
            })()}

            {target.kind === 'vfx' && (
              <>
                <button
                  type="button"
                  className="tl-ctx-item"
                  role="menuitem"
                  onClick={() =>
                    runMenuAction(() => onCutClip({ kind: 'vfx', id: target.clip.id }))
                  }
                >
                  <Scissors size={13} />
                  <span className="tl-ctx-label">Cut</span>
                  <span className="tl-ctx-shortcut">Ctrl+X</span>
                </button>
                <button
                  type="button"
                  className="tl-ctx-item"
                  role="menuitem"
                  onClick={() =>
                    runMenuAction(() => onCopyClip({ kind: 'vfx', id: target.clip.id }))
                  }
                >
                  <Copy size={13} />
                  <span className="tl-ctx-label">Copy</span>
                  <span className="tl-ctx-shortcut">Ctrl+C</span>
                </button>
                <button
                  type="button"
                  className="tl-ctx-item"
                  role="menuitem"
                  disabled={!clipboard}
                  onClick={() => runMenuAction(() => onPasteClip())}
                >
                  <ClipboardPaste size={13} />
                  <span className="tl-ctx-label">
                    {clipboard ? `Paste ${clipDesc} at Playhead` : 'Paste (Empty)'}
                  </span>
                  <span className="tl-ctx-shortcut">Ctrl+V</span>
                </button>
                <button
                  type="button"
                  className="tl-ctx-item"
                  role="menuitem"
                  onClick={() =>
                    runMenuAction(() => onDuplicateClip({ kind: 'vfx', id: target.clip.id }))
                  }
                >
                  <CopyPlus size={13} />
                  <span className="tl-ctx-label">Duplicate Next</span>
                  <span className="tl-ctx-shortcut">Ctrl+D</span>
                </button>
                <div className="tl-ctx-sep" />
                <button
                  type="button"
                  className="tl-ctx-item tl-ctx-danger"
                  role="menuitem"
                  onClick={() =>
                    runMenuAction(() => onDeleteTarget({ kind: 'vfx', id: target.clip.id }))
                  }
                >
                  <Trash2 size={13} />
                  <span className="tl-ctx-label">Delete Video FX</span>
                  <span className="tl-ctx-shortcut">Del</span>
                </button>
              </>
            )}

            {target.kind === 'audio' && (() => {
              const splitAt = resolveSplitPoint(target.clip.pos, target.clip.length);
              return (
                <>
                  <button
                    type="button"
                    className="tl-ctx-item"
                    role="menuitem"
                    onClick={() =>
                      runMenuAction(() => onCutClip({ kind: 'audio', id: target.clip.id }))
                    }
                  >
                    <Scissors size={13} />
                    <span className="tl-ctx-label">Cut</span>
                    <span className="tl-ctx-shortcut">Ctrl+X</span>
                  </button>
                  <button
                    type="button"
                    className="tl-ctx-item"
                    role="menuitem"
                    onClick={() =>
                      runMenuAction(() => onCopyClip({ kind: 'audio', id: target.clip.id }))
                    }
                  >
                    <Copy size={13} />
                    <span className="tl-ctx-label">Copy</span>
                    <span className="tl-ctx-shortcut">Ctrl+C</span>
                  </button>
                  <button
                    type="button"
                    className="tl-ctx-item"
                    role="menuitem"
                    disabled={!clipboard}
                    onClick={() => runMenuAction(() => onPasteClip())}
                  >
                    <ClipboardPaste size={13} />
                    <span className="tl-ctx-label">
                      {clipboard ? `Paste ${clipDesc} at Playhead` : 'Paste (Empty)'}
                    </span>
                    <span className="tl-ctx-shortcut">Ctrl+V</span>
                  </button>
                  <button
                    type="button"
                    className="tl-ctx-item"
                    role="menuitem"
                    onClick={() =>
                      runMenuAction(() => onDuplicateClip({ kind: 'audio', id: target.clip.id }))
                    }
                  >
                    <CopyPlus size={13} />
                    <span className="tl-ctx-label">Duplicate Next</span>
                    <span className="tl-ctx-shortcut">Ctrl+D</span>
                  </button>
                  <div className="tl-ctx-sep" />
                  <button
                    type="button"
                    className="tl-ctx-item"
                    role="menuitem"
                    disabled={splitAt === null}
                    onClick={() =>
                      splitAt !== null &&
                      runMenuAction(() => onSplitAudioAt(target.clip.id, splitAt))
                    }
                  >
                    <SplitSquareHorizontal size={13} />
                    <span className="tl-ctx-label">
                      Split Here ({formatTimecode(splitAt ?? clickTime)})
                    </span>
                    <span className="tl-ctx-shortcut">S</span>
                  </button>
                  <div className="tl-ctx-sep" />
                  <button
                    type="button"
                    className="tl-ctx-item tl-ctx-danger"
                    role="menuitem"
                    onClick={() =>
                      runMenuAction(() => onDeleteTarget({ kind: 'audio', id: target.clip.id }))
                    }
                  >
                    <Trash2 size={13} />
                    <span className="tl-ctx-label">Delete Audio Edit</span>
                    <span className="tl-ctx-shortcut">Del</span>
                  </button>
                </>
              );
            })()}

            {target.kind === 'songmap' && (
              <>
                <button
                  type="button"
                  className="tl-ctx-item"
                  role="menuitem"
                  onClick={() =>
                    runMenuAction(() => onCutClip({ kind: 'songmap', id: target.clip.id }))
                  }
                >
                  <Scissors size={13} />
                  <span className="tl-ctx-label">Cut Section</span>
                  <span className="tl-ctx-shortcut">Ctrl+X</span>
                </button>
                <button
                  type="button"
                  className="tl-ctx-item"
                  role="menuitem"
                  onClick={() =>
                    runMenuAction(() => onCopyClip({ kind: 'songmap', id: target.clip.id }))
                  }
                >
                  <Copy size={13} />
                  <span className="tl-ctx-label">Copy Section</span>
                  <span className="tl-ctx-shortcut">Ctrl+C</span>
                </button>
                <button
                  type="button"
                  className="tl-ctx-item"
                  role="menuitem"
                  disabled={!clipboard}
                  onClick={() => runMenuAction(() => onPasteClip())}
                >
                  <ClipboardPaste size={13} />
                  <span className="tl-ctx-label">
                    {clipboard ? `Paste ${clipDesc} at Playhead` : 'Paste (Empty)'}
                  </span>
                  <span className="tl-ctx-shortcut">Ctrl+V</span>
                </button>
                <button
                  type="button"
                  className="tl-ctx-item"
                  role="menuitem"
                  onClick={() =>
                    runMenuAction(() => onDuplicateClip({ kind: 'songmap', id: target.clip.id }))
                  }
                >
                  <CopyPlus size={13} />
                  <span className="tl-ctx-label">Duplicate Section</span>
                  <span className="tl-ctx-shortcut">Ctrl+D</span>
                </button>
                <div className="tl-ctx-sep" />
                <button
                  type="button"
                  className="tl-ctx-item"
                  role="menuitem"
                  onClick={() => runMenuAction(() => onSeek(target.clip.pos))}
                >
                  <Crosshair size={13} />
                  <span className="tl-ctx-label">Jump Playhead to Start</span>
                </button>
                <div className="tl-ctx-sep" />
                <button
                  type="button"
                  className="tl-ctx-item tl-ctx-danger"
                  role="menuitem"
                  onClick={() =>
                    runMenuAction(() => onDeleteTarget({ kind: 'songmap', id: target.clip.id }))
                  }
                >
                  <Trash2 size={13} />
                  <span className="tl-ctx-label">Delete Section</span>
                  <span className="tl-ctx-shortcut">Del</span>
                </button>
              </>
            )}

            {target.kind === 'lyric' && (() => {
              const { clip } = target;
              const splitAt = resolveSplitPoint(clip.start, clip.end - clip.start);
              return (
                <>
                  <button
                    type="button"
                    className="tl-ctx-item"
                    role="menuitem"
                    onClick={() =>
                      runMenuAction(() => {
                        onSelect({ kind: 'lyric', id: clip.id });
                        setEditingLyricId(clip.id);
                        setEditingLyricText(clip.text);
                      })
                    }
                  >
                    <Pencil size={13} />
                    <span className="tl-ctx-label">Edit Text Inline</span>
                    <span className="tl-ctx-shortcut">Dbl-Click</span>
                  </button>
                  <div className="tl-ctx-sep" />
                  <button
                    type="button"
                    className="tl-ctx-item"
                    role="menuitem"
                    onClick={() =>
                      runMenuAction(() => onCutClip({ kind: 'lyric', id: clip.id }))
                    }
                  >
                    <Scissors size={13} />
                    <span className="tl-ctx-label">Cut Lyric</span>
                    <span className="tl-ctx-shortcut">Ctrl+X</span>
                  </button>
                  <button
                    type="button"
                    className="tl-ctx-item"
                    role="menuitem"
                    onClick={() =>
                      runMenuAction(() => onCopyClip({ kind: 'lyric', id: clip.id }))
                    }
                  >
                    <Copy size={13} />
                    <span className="tl-ctx-label">Copy Lyric</span>
                    <span className="tl-ctx-shortcut">Ctrl+C</span>
                  </button>
                  <button
                    type="button"
                    className="tl-ctx-item"
                    role="menuitem"
                    disabled={!clipboard}
                    onClick={() => runMenuAction(() => onPasteClip())}
                  >
                    <ClipboardPaste size={13} />
                    <span className="tl-ctx-label">
                      {clipboard ? `Paste ${clipDesc} at Playhead` : 'Paste (Empty)'}
                    </span>
                    <span className="tl-ctx-shortcut">Ctrl+V</span>
                  </button>
                  <button
                    type="button"
                    className="tl-ctx-item"
                    role="menuitem"
                    onClick={() =>
                      runMenuAction(() => onDuplicateClip({ kind: 'lyric', id: clip.id }))
                    }
                  >
                    <CopyPlus size={13} />
                    <span className="tl-ctx-label">Duplicate Next</span>
                    <span className="tl-ctx-shortcut">Ctrl+D</span>
                  </button>
                  <div className="tl-ctx-sep" />
                  <button
                    type="button"
                    className="tl-ctx-item"
                    role="menuitem"
                    disabled={splitAt === null}
                    onClick={() =>
                      splitAt !== null &&
                      runMenuAction(() => onSplitLyricAt(clip.id, splitAt))
                    }
                  >
                    <SplitSquareHorizontal size={13} />
                    <span className="tl-ctx-label">
                      Split Line Here ({formatTimecode(splitAt ?? clickTime)})
                    </span>
                    <span className="tl-ctx-shortcut">S</span>
                  </button>
                  <button
                    type="button"
                    className="tl-ctx-item"
                    role="menuitem"
                    disabled={clip.words.length === 0}
                    onClick={() => runMenuAction(() => onStartTapSync(clip.id))}
                  >
                    <Sparkles size={13} />
                    <span className="tl-ctx-label">Tap-Sync Words (Live)</span>
                    <span className="tl-ctx-shortcut">T</span>
                  </button>
                  <button
                    type="button"
                    className="tl-ctx-item"
                    role="menuitem"
                    onClick={() => runMenuAction(() => onMergeLyricWithNext(clip.id))}
                  >
                    <Layers size={13} />
                    <span className="tl-ctx-label">Merge with Next Line</span>
                  </button>
                  <button
                    type="button"
                    className="tl-ctx-item"
                    role="menuitem"
                    disabled={clip.words.length < 2}
                    onClick={() => runMenuAction(() => onExplodeLyricLine(clip.id))}
                  >
                    <Scissors size={13} />
                    <span className="tl-ctx-label">Explode into Individual Words</span>
                  </button>
                  <button
                    type="button"
                    className="tl-ctx-item"
                    role="menuitem"
                    disabled={clip.words.length < 2}
                    onClick={() => runMenuAction(() => onRedistributeLyricWords(clip.id))}
                  >
                    <Repeat size={13} />
                    <span className="tl-ctx-label">Reset Even Word Timing</span>
                  </button>
                  <button
                    type="button"
                    className="tl-ctx-item"
                    role="menuitem"
                    onClick={() => runMenuAction(() => onSeek(clip.start))}
                  >
                    <Crosshair size={13} />
                    <span className="tl-ctx-label">Jump Playhead to Start</span>
                  </button>
                  <button
                    type="button"
                    className="tl-ctx-item tl-ctx-warn"
                    role="menuitem"
                    onClick={() =>
                      runMenuAction(() =>
                        onMuteLyricSpan(clip.start, clip.end, clip.text.slice(0, 24))
                      )
                    }
                  >
                    <VolumeX size={13} />
                    <span className="tl-ctx-label">Mute Vocals on Line (&lt;mutevocal&gt;)</span>
                  </button>
                  <div className="tl-ctx-sep" />
                  <button
                    type="button"
                    className="tl-ctx-item tl-ctx-danger"
                    role="menuitem"
                    onClick={() =>
                      runMenuAction(() => onDeleteTarget({ kind: 'lyric', id: clip.id }))
                    }
                  >
                    <Trash2 size={13} />
                    <span className="tl-ctx-label">Delete Lyric Line</span>
                    <span className="tl-ctx-shortcut">Del</span>
                  </button>
                </>
              );
            })()}

            {target.kind === 'lyric-word' && (() => {
              const { line, word, wordIndex } = target;
              return (
                <>
                  <button
                    type="button"
                    className="tl-ctx-item"
                    role="menuitem"
                    onClick={() =>
                      runMenuAction(() => {
                        onSelect({ kind: 'lyric', id: line.id, wordId: word.id });
                        setEditingWordKey(`${line.id}:${word.id}`);
                        setEditingWordText(word.text);
                      })
                    }
                  >
                    <Pencil size={13} />
                    <span className="tl-ctx-label">Edit Word Text</span>
                    <span className="tl-ctx-shortcut">Dbl-Click</span>
                  </button>
                  <button
                    type="button"
                    className="tl-ctx-item"
                    role="menuitem"
                    onClick={() =>
                      runMenuAction(() =>
                        onUpdateLyricWord(line.id, word.id, { start: currentTimeRef.current })
                      )
                    }
                  >
                    <SkipBack size={13} />
                    <span className="tl-ctx-label">Snap Word Start to Playhead</span>
                  </button>
                  <button
                    type="button"
                    className="tl-ctx-item"
                    role="menuitem"
                    disabled={currentTimeRef.current <= word.start + 0.04}
                    onClick={() =>
                      runMenuAction(() =>
                        onUpdateLyricWord(line.id, word.id, {
                          end: Math.max(word.start + 0.04, currentTimeRef.current),
                        })
                      )
                    }
                  >
                    <Crosshair size={13} />
                    <span className="tl-ctx-label">Snap Word End to Playhead</span>
                  </button>
                  <button
                    type="button"
                    className="tl-ctx-item"
                    role="menuitem"
                    disabled={wordIndex < 1}
                    onClick={() => runMenuAction(() => onSplitLyricAtWord(line.id, wordIndex))}
                  >
                    <SplitSquareHorizontal size={13} />
                    <span className="tl-ctx-label">Split Sentence Before Word</span>
                  </button>
                  <button
                    type="button"
                    className="tl-ctx-item tl-ctx-warn"
                    role="menuitem"
                    onClick={() =>
                      runMenuAction(() =>
                        onMuteLyricSpan(word.start, word.end, word.text.slice(0, 24))
                      )
                    }
                  >
                    <VolumeX size={13} />
                    <span className="tl-ctx-label">Mute Vocals on Word (&lt;mutevocal&gt;)</span>
                  </button>
                  <div className="tl-ctx-sep" />
                  <button
                    type="button"
                    className="tl-ctx-item tl-ctx-danger"
                    role="menuitem"
                    onClick={() => runMenuAction(() => onDeleteLyricWord(line.id, word.id))}
                  >
                    <Trash2 size={13} />
                    <span className="tl-ctx-label">Delete Word</span>
                    <span className="tl-ctx-shortcut">Del</span>
                  </button>
                </>
              );
            })()}

            {target.kind === 'automix' && (
              <>
                <button
                  type="button"
                  className="tl-ctx-item"
                  role="menuitem"
                  onClick={() =>
                    runMenuAction(() => onCutClip({ kind: 'automix', id: target.clip.id }))
                  }
                >
                  <Scissors size={13} />
                  <span className="tl-ctx-label">Cut Automix POI</span>
                  <span className="tl-ctx-shortcut">Ctrl+X</span>
                </button>
                <button
                  type="button"
                  className="tl-ctx-item"
                  role="menuitem"
                  onClick={() =>
                    runMenuAction(() => onCopyClip({ kind: 'automix', id: target.clip.id }))
                  }
                >
                  <Copy size={13} />
                  <span className="tl-ctx-label">Copy Automix POI</span>
                  <span className="tl-ctx-shortcut">Ctrl+C</span>
                </button>
                <button
                  type="button"
                  className="tl-ctx-item"
                  role="menuitem"
                  disabled={!clipboard}
                  onClick={() => runMenuAction(() => onPasteClip())}
                >
                  <ClipboardPaste size={13} />
                  <span className="tl-ctx-label">
                    {clipboard ? `Paste ${clipDesc} at Playhead` : 'Paste (Empty)'}
                  </span>
                  <span className="tl-ctx-shortcut">Ctrl+V</span>
                </button>
                <div className="tl-ctx-sep" />
                <button
                  type="button"
                  className="tl-ctx-item"
                  role="menuitem"
                  onClick={() => runMenuAction(() => onSeek(target.clip.pos))}
                >
                  <Crosshair size={13} />
                  <span className="tl-ctx-label">Jump Playhead to Point</span>
                </button>
                <button
                  type="button"
                  className="tl-ctx-item"
                  role="menuitem"
                  onClick={() =>
                    runMenuAction(() => onAddAutomixPoi(target.clip.point, currentTimeRef.current))
                  }
                >
                  <MoveHorizontal size={13} />
                  <span className="tl-ctx-label">
                    Move to Playhead ({formatTimecode(currentTimeRef.current)})
                  </span>
                </button>
                <div className="tl-ctx-sep" />
                <button
                  type="button"
                  className="tl-ctx-item tl-ctx-danger"
                  role="menuitem"
                  onClick={() =>
                    runMenuAction(() => onDeleteTarget({ kind: 'automix', id: target.clip.id }))
                  }
                >
                  <Trash2 size={13} />
                  <span className="tl-ctx-label">Delete Automix POI</span>
                  <span className="tl-ctx-shortcut">Del</span>
                </button>
              </>
            )}

            {(target.kind === 'lane-video' ||
              target.kind === 'lane-vfx' ||
              target.kind === 'lane-audio' ||
              target.kind === 'lane-songmap' ||
              target.kind === 'lane-automix' ||
              target.kind === 'lane-lyrics' ||
              target.kind === 'lane-wave') && (
              <>
                <button
                  type="button"
                  className="tl-ctx-item"
                  role="menuitem"
                  disabled={!clipboard}
                  onClick={() =>
                    runMenuAction(() =>
                      onPasteClip({
                        atPos: clickTime,
                        targetLayer:
                          target.kind === 'lane-video' && clipboard?.kind === 'video'
                            ? target.layerIndex
                            : undefined,
                      })
                    )
                  }
                >
                  <ClipboardPaste size={13} />
                  <span className="tl-ctx-label">
                    {clipboard
                      ? target.kind === 'lane-video' && clipboard.kind === 'video'
                        ? `Paste ${clipDesc} Here (V${target.layerIndex + 1})`
                        : `Paste ${clipDesc} Here`
                      : 'Paste Here (Clipboard Empty)'}
                  </span>
                  <span className="tl-ctx-shortcut">Ctrl+V</span>
                </button>
                <button
                  type="button"
                  className="tl-ctx-item"
                  role="menuitem"
                  onClick={() => runMenuAction(() => onSeek(snappedClick))}
                >
                  <Crosshair size={13} />
                  <span className="tl-ctx-label">
                    Move Playhead Here ({formatTimecode(snappedClick)})
                  </span>
                </button>

                {target.kind === 'lane-vfx' && (
                  <>
                    <div className="tl-ctx-sep" />
                    <button
                      type="button"
                      className="tl-ctx-item"
                      role="menuitem"
                      onClick={() =>
                        runMenuAction(() => onAddVideoFx('soup', newEditBeats, clickTime))
                      }
                    >
                      <Sparkles size={13} />
                      <span className="tl-ctx-label">Add Soup FX Here ({newEditBeats}b)</span>
                    </button>
                    <button
                      type="button"
                      className="tl-ctx-item"
                      role="menuitem"
                      onClick={() =>
                        runMenuAction(() => onAddVideoFx('boombastic', newEditBeats, clickTime))
                      }
                    >
                      <Sparkles size={13} />
                      <span className="tl-ctx-label">Add Boombastic FX Here ({newEditBeats}b)</span>
                    </button>
                    <button
                      type="button"
                      className="tl-ctx-item"
                      role="menuitem"
                      onClick={() =>
                        runMenuAction(() => onAddVideoFx('chromatic', newEditBeats, clickTime))
                      }
                    >
                      <Sparkles size={13} />
                      <span className="tl-ctx-label">Add Chromatic FX Here ({newEditBeats}b)</span>
                    </button>
                    <button
                      type="button"
                      className="tl-ctx-item"
                      role="menuitem"
                      onClick={() =>
                        runMenuAction(() => onAddVideoFx('colorize', newEditBeats, clickTime))
                      }
                    >
                      <Sparkles size={13} />
                      <span className="tl-ctx-label">Add Colorize FX Here ({newEditBeats}b)</span>
                    </button>
                    {onRefreshVideoFx && (
                      <>
                        <div className="tl-ctx-sep" />
                        <button
                          type="button"
                          className="tl-ctx-item"
                          role="menuitem"
                          onClick={() => runMenuAction(onRefreshVideoFx)}
                        >
                          <RefreshCw size={13} />
                          <span className="tl-ctx-label">Rescan VirtualDJ VFX Plugins</span>
                        </button>
                      </>
                    )}
                  </>
                )}

                {target.kind === 'lane-audio' && (
                  <>
                    <div className="tl-ctx-sep" />
                    <button
                      type="button"
                      className="tl-ctx-item"
                      role="menuitem"
                      onClick={() =>
                        runMenuAction(() => onAddAudioEdit('cut', newEditBeats, clickTime))
                      }
                    >
                      <Eraser size={13} />
                      <span className="tl-ctx-label">Add Cut Here ({newEditBeats}b)</span>
                    </button>
                    <button
                      type="button"
                      className="tl-ctx-item"
                      role="menuitem"
                      onClick={() =>
                        runMenuAction(() =>
                          onAddAudioEdit('mutevocal', Math.min(2, newEditBeats), clickTime)
                        )
                      }
                    >
                      <VolumeX size={13} />
                      <span className="tl-ctx-label">
                        Add Mute Vocal Here ({Math.min(2, newEditBeats)}b)
                      </span>
                    </button>
                    <button
                      type="button"
                      className="tl-ctx-item"
                      role="menuitem"
                      onClick={() =>
                        runMenuAction(() => onAddAudioEdit('loop', newEditBeats, clickTime))
                      }
                    >
                      <Repeat size={13} />
                      <span className="tl-ctx-label">Add Loop Here ({newEditBeats}b)</span>
                    </button>
                  </>
                )}

                {target.kind === 'lane-lyrics' && (
                  <>
                    <div className="tl-ctx-sep" />
                    <button
                      type="button"
                      className="tl-ctx-item"
                      role="menuitem"
                      onClick={() =>
                        runMenuAction(() => {
                          const newId = onAddLyricLine(clickTime, 'New lyric line');
                          setEditingLyricId(newId);
                          setEditingLyricText('New lyric line');
                        })
                      }
                    >
                      <Plus size={13} />
                      <span className="tl-ctx-label">Add Lyric Line Here</span>
                    </button>
                    <button
                      type="button"
                      className="tl-ctx-item"
                      role="menuitem"
                      onClick={() => runMenuAction(() => onOpenLyricsAcquire('online'))}
                    >
                      <Globe size={13} />
                      <span className="tl-ctx-label">Fetch Online Lyrics (LRCLIB)…</span>
                    </button>
                    <button
                      type="button"
                      className="tl-ctx-item"
                      role="menuitem"
                      onClick={() => runMenuAction(() => onOpenLyricsAcquire('ai'))}
                    >
                      <Mic2 size={13} />
                      <span className="tl-ctx-label">Transcribe Vocals (AI)…</span>
                    </button>
                    {lyrics && lyrics.lines.length > 0 && (
                      <>
                        <button
                          type="button"
                          className="tl-ctx-item"
                          role="menuitem"
                          onClick={() => runMenuAction(onAlignFirstLyricToPlayhead)}
                        >
                          <SkipBack size={13} />
                          <span className="tl-ctx-label">Align First Line to Playhead</span>
                        </button>
                        <button
                          type="button"
                          className="tl-ctx-item"
                          role="menuitem"
                          onClick={() => runMenuAction(() => onShiftAllLyrics(-0.25))}
                        >
                          <ArrowLeftRight size={13} />
                          <span className="tl-ctx-label">Shift All Lyrics Earlier (-0.25s)</span>
                        </button>
                        <button
                          type="button"
                          className="tl-ctx-item"
                          role="menuitem"
                          onClick={() => runMenuAction(() => onShiftAllLyrics(0.25))}
                        >
                          <ArrowLeftRight size={13} />
                          <span className="tl-ctx-label">Shift All Lyrics Later (+0.25s)</span>
                        </button>
                        <button
                          type="button"
                          className="tl-ctx-item"
                          role="menuitem"
                          onClick={() => runMenuAction(onSyncLyricsToVdj)}
                        >
                          <Database size={13} />
                          <span className="tl-ctx-label">Sync Lyrics to VirtualDJ (extra.db)</span>
                        </button>
                        <button
                          type="button"
                          className="tl-ctx-item"
                          role="menuitem"
                          onClick={() => runMenuAction(onSaveLrcFile)}
                        >
                          <Save size={13} />
                          <span className="tl-ctx-label">Save Synced Lyrics (.lrc)</span>
                        </button>
                      </>
                    )}
                  </>
                )}

                {target.kind === 'lane-automix' && (
                  <>
                    <div className="tl-ctx-sep" />
                    {AUTOMIX_POINT_DEFS.map((def) => {
                      const exists = automixPois.some((m) => m.point === def.point);
                      return (
                        <button
                          key={def.point}
                          type="button"
                          className="tl-ctx-item"
                          role="menuitem"
                          onClick={() =>
                            runMenuAction(() => onAddAutomixPoi(def.point, clickTime))
                          }
                        >
                          <span
                            className="tl-ctx-dot"
                            style={{ background: def.color }}
                          />
                          <span className="tl-ctx-label">
                            {exists ? `Move ${def.label} Here` : `Set ${def.label} Here`}
                          </span>
                        </button>
                      );
                    })}
                  </>
                )}

                {target.kind === 'lane-songmap' && (
                  <>
                    <div className="tl-ctx-sep" />
                    <button
                      type="button"
                      className="tl-ctx-item"
                      role="menuitem"
                      onClick={() => runMenuAction(() => onAddSongMap('verse', clickTime))}
                    >
                      <Plus size={13} />
                      <span className="tl-ctx-label">Add Verse Here</span>
                    </button>
                    <button
                      type="button"
                      className="tl-ctx-item"
                      role="menuitem"
                      onClick={() => runMenuAction(() => onAddSongMap('chorus', clickTime))}
                    >
                      <Plus size={13} />
                      <span className="tl-ctx-label">Add Chorus Here</span>
                    </button>
                    <button
                      type="button"
                      className="tl-ctx-item"
                      role="menuitem"
                      onClick={() => runMenuAction(() => onAddSongMap('drop', clickTime))}
                    >
                      <Plus size={13} />
                      <span className="tl-ctx-label">Add Drop Here</span>
                    </button>
                    <div className="tl-ctx-sep" />
                    <button
                      type="button"
                      className="tl-ctx-item"
                      role="menuitem"
                      onClick={() => runMenuAction(() => onReloadVdjSongMap())}
                    >
                      <RefreshCw size={13} />
                      <span className="tl-ctx-label">Reload VirtualDJ Song Map</span>
                    </button>
                    {songMaps.length > 0 && (
                      <button
                        type="button"
                        className="tl-ctx-item"
                        role="menuitem"
                        onClick={() => runMenuAction(() => onSyncSongMapToVdj())}
                      >
                        <Database size={13} />
                        <span className="tl-ctx-label">Sync Song Map to VirtualDJ</span>
                      </button>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        );
      })()}
    </section>
  );
};
