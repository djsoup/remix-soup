import React, { Suspense, lazy, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { createInitialDocHistory, docHistoryReducer } from '../shared/history';
import type {
  AppTheme,
  AudioEditClip,
  AudioEditKind,
  AutomixPoiMarker,
  AutomixPointKind,
  CacheQuality,
  EditTool,
  LyricLine,
  LyricWord,
  MediaBinItem,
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
  VdjEditDocument,
  VdjLibraryEditEntry,
  VdjLibrarySongEntry,
  VdjTrackMeta,
  VideoCacheSummary,
  VideoEditClip,
  VideoFxActionClip,
  VideoFxPresetId,
  VideoLayerState,
} from '../shared/types';
import {
  getAllVideoFxPresets,
  getDefaultSlidersForPreset,
  getVideoFxPreset,
  registerInstalledVideoFxPlugins,
  type VideoFxPresetDef,
} from '../shared/videoFx';
import {
  detectSongMapsFromWaveform,
  getSongMapPreset,
  nextSongMapNameForKind,
  parseVdjExtraDbSongMap,
  parseVdjScanSongMap,
  serializeVdjScanSongMap,
} from '../shared/songMaps';
import {
  extractAutomixPoisFromCues,
  getAutomixPointDef,
  upsertAutomixPoi,
} from '../shared/automix';
import {
  alignFirstLyricLineToTime,
  createLyricLine,
  deleteLyricWord,
  explodeLyricLineToWords,
  mergeLyricLines,
  moveLyricLine,
  moveLyricWord,
  moveLyricWordsGroup,
  parsePlainLyricsToLines,
  parseVdjLyricsText,
  rebuildLyricsData,
  redistributeLineWords,
  resizeLyricLine,
  resizeLyricWord,
  serializeLyricsToLrc,
  serializeLyricsToVdjWords,
  shiftAllLyrics,
  splitLyricLineAt,
  splitLyricLineAtWord,
  stampLyricWordTap,
  updateLyricLineText,
  updateLyricWord,
} from '../shared/lyrics';
import {
  normalizeMarqueeSelection,
  selectionItemKey,
  toggleSelectionItem,
} from '../shared/selection';
import {
  buildDbiXmlForSave,
  computeNextVersionedPath,
  createClipId,
  createEmptyDocument,
  extractSongMapsFromDbi,
  parseDbiMetadata,
  parseVdjEditXml,
  removeCueFromDbi,
  serializeVdjEditXml,
  stripHotCuesOnlyFromDbi,
} from '../shared/vdjedit';
import {
  applyRippleDelete,
  applyRippleDuplicateNext,
  applySpeedToVideoClip,
  clamp,
  computeEditedDuration,
  findBestWaveformAlignment,
  findTwoAnchorStretchAlignment,
  formatTimecode,
  getClipPlaybackRate,
  snapTime,
  splitAudioEditAt,
  splitVideoClipAt,
} from '../shared/timelineMath';
import { useWaveformStore } from './hooks/useWaveformStore';
import { usePlaybackEngine } from './hooks/usePlaybackEngine';
import { HeaderBar } from './components/HeaderBar';
import { MediaBin } from './components/MediaBin';
import { ProgramMonitor } from './components/ProgramMonitor';
import { InspectorPanel } from './components/InspectorPanel';
import { Timeline } from './components/Timeline';
import {
  checkForDesktopUpdate,
  IS_TAURI,
  notifyAppReady,
  onCheckUpdatesRequested,
  syncNativeWindowTheme,
} from './tauriBridge';
import {
  ProjectLoadingBar,
  type ProjectOpeningState,
} from './components/ProjectLoadingBar';
import { ExitConfirmModal } from './components/ExitConfirmModal';
import { IS_BLOOD, IS_BLOOD_NATIVE_WINDOW } from './bloodBridge';
import type { UpdateCheckResult } from './vite-env';

const XmlModal = lazy(() =>
  import('./components/XmlModal').then((m) => ({ default: m.XmlModal }))
);
const LibraryModal = lazy(() =>
  import('./components/XmlModal').then((m) => ({ default: m.LibraryModal }))
);
const ManualModal = lazy(() =>
  import('./components/ManualModal').then((m) => ({ default: m.ManualModal }))
);
const CacheModal = lazy(() =>
  import('./components/CacheModal').then((m) => ({ default: m.CacheModal }))
);
const UpdatesModal = lazy(() =>
  import('./components/UpdatesModal').then((m) => ({ default: m.UpdatesModal }))
);
const LyricsAcquireModal = lazy(() =>
  import('./components/LyricsAcquireModal').then((m) => ({ default: m.LyricsAcquireModal }))
);

const VIDEO_EXTS = ['.mp4', '.mov', '.m4v', '.webm', '.mkv', '.avi'];

function isVideoPath(p: string): boolean {
  const lower = p.toLowerCase();
  return VIDEO_EXTS.some((ext) => lower.endsWith(ext));
}

function buildDefaultLayers(count: number): VideoLayerState[] {
  const safeCount = Math.max(2, count);
  return Array.from({ length: safeCount }, (_, idx) => ({
    index: idx,
    name: idx === 0 ? 'Original Video' : idx === 1 ? 'Remix Layer' : `Video Layer ${idx + 1}`,
    visible: true,
    // Keep V1 audio audible by default so users can immediately hear & line up original video audio!
    audioMuted: idx !== 0,
    audioSolo: false,
    audioVolume: 0.85,
    stemMode: 'full',
  }));
}

type PendingUnsavedAction =
  | { kind: 'exit' }
  | { kind: 'update' }
  | { kind: 'new' }
  | { kind: 'open' }
  | { kind: 'open-path'; filePath: string }
  | {
      kind: 'open-song';
      song: VdjLibrarySongEntry;
      queue?: VdjLibrarySongEntry[];
      index?: number;
    };

const DRAFT_SAVED_REASONS = new Set([
  'vdj-running',
  'no-audiosig',
  'no-db',
  'db-busy',
  'draft-saved',
]);

export const App: React.FC = () => {
  const [historyState, dispatchHistory] = useReducer(
    docHistoryReducer<VdjEditDocument>,
    undefined,
    () => createInitialDocHistory(createEmptyDocument())
  );
  const { doc, past, future, dirty } = historyState;
  const docSourceRef = useRef(doc.source);
  docSourceRef.current = doc.source;
  const [currentFilePath, setCurrentFilePath] = useState<string | null>(null);
  const [pendingUnsavedAction, setPendingUnsavedAction] =
    useState<PendingUnsavedAction | null>(null);
  const [savingBeforeExit, setSavingBeforeExit] = useState(false);

  const setDoc = useCallback(
    (next: VdjEditDocument | ((prev: VdjEditDocument) => VdjEditDocument)) => {
      dispatchHistory({
        type: 'REPLACE_SILENT',
        updater: typeof next === 'function' ? next : () => next,
      });
    },
    []
  );

  const setDirty = useCallback((next: boolean) => {
    dispatchHistory({ type: 'SET_DIRTY', dirty: next });
  }, []);

  const resetDocHistory = useCallback((nextDoc: VdjEditDocument) => {
    dispatchHistory({ type: 'RESET', doc: nextDoc, dirty: false });
  }, []);

  const commitDoc = useCallback(
    (updater: (prev: VdjEditDocument) => VdjEditDocument, coalesceKey?: string) => {
      dispatchHistory({ type: 'COMMIT', updater, coalesceKey, now: Date.now() });
    },
    []
  );

  const updateDocDrag = useCallback((updater: (prev: VdjEditDocument) => VdjEditDocument) => {
    dispatchHistory({ type: 'DRAG_UPDATE', updater });
  }, []);

  const commitDocDrag = useCallback(() => {
    dispatchHistory({ type: 'DRAG_COMMIT' });
  }, []);

  const handleUndo = useCallback(() => {
    dispatchHistory({ type: 'UNDO' });
  }, []);

  const handleRedo = useCallback(() => {
    dispatchHistory({ type: 'REDO' });
  }, []);

  const isLyricsOnlySong =
    !currentFilePath &&
    Boolean(doc.source) &&
    doc.videoClips.length === 0 &&
    doc.audioEdits.length === 0 &&
    (doc.videoFxClips?.length ?? 0) === 0 &&
    (doc.songMaps?.length ?? 0) === 0 &&
    (doc.automixPois?.length ?? 0) === 0 &&
    (doc.lyrics?.lines.length ?? 0) > 0;
  const hasUnsavedChanges = dirty || Boolean(doc.lyricsEdited);
  const hasUnsavedChangesRef = useRef(false);
  hasUnsavedChangesRef.current = hasUnsavedChanges;

  const [videoLayers, setVideoLayers] = useState<VideoLayerState[]>(() =>
    buildDefaultLayers(2)
  );
  const [showWaveformOverlay, setShowWaveformOverlay] = useState<boolean>(true);
  const [audioMixBalance, setAudioMixBalance] = useState<number>(0.35);
  const [baseAudioMuted, setBaseAudioMuted] = useState<boolean>(false);
  const [baseAudioSolo, setBaseAudioSolo] = useState<boolean>(false);

  const [mediaBin, setMediaBin] = useState<MediaBinItem[]>([]);
  const [activeSourceBinId, setActiveSourceBinId] = useState<string | null>(null);
  const [monitorTab, setMonitorTab] = useState<'program' | 'source' | 'lyrics'>('program');
  const [showLyricsOverlay, setShowLyricsOverlay] = useState<boolean>(true);
  const trackLyrics = doc.lyrics ?? null;
  const lyricsReqIdRef = useRef<number>(0);
  const songMapReqIdRef = useRef<number>(0);
  const [videoFxPresets, setVideoFxPresets] = useState<VideoFxPresetDef[]>(() =>
    getAllVideoFxPresets()
  );

  const [selection, setSelection] = useState<SelectionTarget>(null);
  const [multiSelection, setMultiSelection] = useState<SelectionItem[]>([]);
  const [tapSyncState, setTapSyncState] = useState<{
    lineId: string;
    wordIndex: number;
    origLyrics: TrackLyricsData;
    origLyricsEdited: boolean;
  } | null>(null);

  const selectSingle = useCallback((sel: SelectionTarget) => {
    setSelection(sel);
    setMultiSelection(sel ? [sel] : []);
  }, []);

  const handleSetMultiSelection = useCallback((items: SelectionItem[]) => {
    const normalized = normalizeMarqueeSelection(items);
    setMultiSelection(normalized);
    setSelection(normalized[0] ?? null);
  }, []);

  const handleToggleSelectItem = useCallback(
    (item: SelectionItem) => {
      const next = toggleSelectionItem(multiSelection, item);
      setMultiSelection(next);
      setSelection(next.length > 0 ? next[next.length - 1] : null);
    },
    [multiSelection]
  );
  const [clipboard, setClipboard] = useState<TimelineClipboardItem | null>(null);
  const [tool, setTool] = useState<EditTool>('select');
  const [snapDivision, setSnapDivision] = useState<SnapDivision>(1);
  const [bpm, setBpm] = useState<number>(120);
  const [phase, setPhase] = useState<number>(0);

  const [previewEdited, setPreviewEdited] = useState<boolean>(true);
  const [masterVolume, setMasterVolume] = useState<number>(0.85);
  const [masterMuted, setMasterMuted] = useState<boolean>(false);
  const [mediaDuration, setMediaDuration] = useState<number>(0);

  const [theme, setTheme] = useState<AppTheme>(() => {
    try {
      const saved = localStorage.getItem('blood-soup-theme');
      if (saved === 'marrow' || saved === 'club' || saved === 'bone') return saved;
      return localStorage.getItem('remix-soup-theme') === 'light' ? 'bone' : 'marrow';
    } catch {
      return 'marrow';
    }
  });
  const [isFullscreen, setIsFullscreen] = useState<boolean>(true);

  useEffect(() => {
    if (!window.vdjApi) return;
    window.vdjApi.getFullscreen().then(setIsFullscreen).catch(() => {});
    return window.vdjApi.onFullscreenChanged(setIsFullscreen);
  }, []);

  // Resizable panel layout (Media Pool width, Inspector width, Timeline height) persisted to localStorage
  const DEFAULT_MEDIA_W = 270;
  const DEFAULT_INSPECTOR_W = 285;
  const DEFAULT_TIMELINE_H = 345;
  const [panelLayout, setPanelLayout] = useState<{
    mediaWidth: number;
    inspectorWidth: number;
    timelineHeight: number;
  }>(() => {
    try {
      const raw = localStorage.getItem('remix-soup-layout');
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<{
          mediaWidth: number;
          inspectorWidth: number;
          timelineHeight: number;
        }>;
        return {
          mediaWidth:
            typeof parsed.mediaWidth === 'number' && parsed.mediaWidth >= 170
              ? parsed.mediaWidth
              : DEFAULT_MEDIA_W,
          inspectorWidth:
            typeof parsed.inspectorWidth === 'number' && parsed.inspectorWidth >= 210
              ? parsed.inspectorWidth
              : DEFAULT_INSPECTOR_W,
          timelineHeight:
            typeof parsed.timelineHeight === 'number' && parsed.timelineHeight >= 180
              ? parsed.timelineHeight
              : DEFAULT_TIMELINE_H,
        };
      }
    } catch {
      // ignore storage errors
    }
    return {
      mediaWidth: DEFAULT_MEDIA_W,
      inspectorWidth: DEFAULT_INSPECTOR_W,
      timelineHeight: DEFAULT_TIMELINE_H,
    };
  });
  const [activeSplitter, setActiveSplitter] = useState<
    'media' | 'inspector' | 'timeline' | null
  >(null);

  useEffect(() => {
    try {
      localStorage.setItem('remix-soup-layout', JSON.stringify(panelLayout));
    } catch {
      // ignore storage errors
    }
  }, [panelLayout]);

  // Keep resized panel widths/heights safely inside current viewport bounds (prevents right/bottom clipping!)
  useEffect(() => {
    const clampLayoutToViewport = () => {
      const winW = window.innerWidth || 1280;
      const winH = window.innerHeight || 800;
      setPanelLayout((prev) => {
        const minCenter = 340;
        const maxSideSum = Math.max(380, winW - minCenter - 28);
        let mediaWidth = prev.mediaWidth;
        let inspectorWidth = prev.inspectorWidth;
        if (mediaWidth + inspectorWidth > maxSideSum) {
          const scale = maxSideSum / (mediaWidth + inspectorWidth);
          mediaWidth = Math.max(170, Math.floor(mediaWidth * scale));
          inspectorWidth = Math.max(210, Math.floor(inspectorWidth * scale));
        }
        const timelineHeight = Math.max(180, Math.min(Math.max(220, winH - 240), prev.timelineHeight));
        if (
          mediaWidth === prev.mediaWidth &&
          inspectorWidth === prev.inspectorWidth &&
          timelineHeight === prev.timelineHeight
        ) {
          return prev;
        }
        return { mediaWidth, inspectorWidth, timelineHeight };
      });
    };
    clampLayoutToViewport();
    window.addEventListener('resize', clampLayoutToViewport);
    return () => window.removeEventListener('resize', clampLayoutToViewport);
  }, []);

  const startPanelResize = useCallback(
    (kind: 'media' | 'inspector' | 'timeline', e: React.MouseEvent) => {
      e.preventDefault();
      const startX = e.clientX;
      const startY = e.clientY;
      const startLayout = { ...panelLayout };
      setActiveSplitter(kind);
      document.body.style.cursor = kind === 'timeline' ? 'row-resize' : 'col-resize';

      const onMove = (ev: MouseEvent) => {
        const winW = window.innerWidth || 1280;
        const winH = window.innerHeight || 800;
        if (kind === 'media') {
          const maxW = Math.max(220, winW - startLayout.inspectorWidth - 360);
          const next = Math.round(
            Math.max(170, Math.min(maxW, startLayout.mediaWidth + (ev.clientX - startX)))
          );
          setPanelLayout((prev) => ({ ...prev, mediaWidth: next }));
        } else if (kind === 'inspector') {
          const maxW = Math.max(240, winW - startLayout.mediaWidth - 360);
          const next = Math.round(
            Math.max(210, Math.min(maxW, startLayout.inspectorWidth - (ev.clientX - startX)))
          );
          setPanelLayout((prev) => ({ ...prev, inspectorWidth: next }));
        } else {
          const maxH = Math.max(220, winH - 240);
          const next = Math.round(
            Math.max(180, Math.min(maxH, startLayout.timelineHeight - (ev.clientY - startY)))
          );
          setPanelLayout((prev) => ({ ...prev, timelineHeight: next }));
        }
      };

      const onUp = () => {
        setActiveSplitter(null);
        document.body.style.cursor = '';
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };

      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    },
    [panelLayout]
  );

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    syncNativeWindowTheme(theme === 'bone' ? 'light' : 'dark');
    try {
      localStorage.setItem('blood-soup-theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const [showXmlModal, setShowXmlModal] = useState(false);
  const [showLibraryModal, setShowLibraryModal] = useState(false);
  const [showManualModal, setShowManualModal] = useState(false);
  const [showCacheModal, setShowCacheModal] = useState(false);
  const [showUpdatesModal, setShowUpdatesModal] = useState(false);
  const [updatesAutoCheck, setUpdatesAutoCheck] = useState(false);
  const [updatesAutoInstall, setUpdatesAutoInstall] = useState(false);
  const [availableUpdate, setAvailableUpdate] = useState<UpdateCheckResult | null>(null);
  const [lyricsAcquireModalTab, setLyricsAcquireModalTab] = useState<'online' | 'ai' | null>(null);
  const [librarySongQueue, setLibrarySongQueue] = useState<VdjLibrarySongEntry[]>([]);
  const [librarySongIndex, setLibrarySongIndex] = useState<number>(-1);
  const [pendingDraftCount, setPendingDraftCount] = useState<number>(0);

  const refreshPendingDraftCount = useCallback(() => {
    if (!window.vdjApi) return;
    Promise.all([
      window.vdjApi.countPendingLyricDrafts().catch(() => 0),
      window.vdjApi.countPendingSongMapDrafts().catch(() => 0),
    ])
      .then(([lyricCount, songMapCount]) => {
        setPendingDraftCount((lyricCount || 0) + (songMapCount || 0));
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    notifyAppReady();
    refreshPendingDraftCount();
    const off = onCheckUpdatesRequested(() => {
      setUpdatesAutoInstall(false);
      setUpdatesAutoCheck(true);
      setShowUpdatesModal(true);
    });
    let cancelled = false;
    const timer =
      IS_BLOOD || IS_TAURI
        ? window.setTimeout(() => {
            let savedToken: string | undefined;
            try {
              const raw = localStorage.getItem('remix-soup-github-pat')?.trim();
              if (raw) savedToken = raw;
            } catch {
              // ignore storage errors
            }
            checkForDesktopUpdate(savedToken)
              .then((res) => {
                if (cancelled) return;
                setAvailableUpdate(res);
              })
              .catch(() => {});
          }, 3000)
        : undefined;
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
      off();
    };
  }, [refreshPendingDraftCount]);
  const [cacheSummary, setCacheSummary] = useState<VideoCacheSummary | null>(null);
  const [autoCache, setAutoCache] = useState<boolean>(true);
  const [useCachedProxies, setUseCachedProxies] = useState<boolean>(true);
  const [stemsMap, setStemsMap] = useState<Record<string, StemBundleEntry>>({});
  const [baseStemMode, setBaseStemMode] = useState<StemMode>('full');
  const [songMapSourceInfo, setSongMapSourceInfo] = useState<{
    source: 'vdj-database-xml' | 'vdj-extra-db' | 'draft' | 'vdjedit' | 'detected' | 'manual';
    pendingSync?: boolean;
  } | null>(null);
  const [songMapSyncing, setSongMapSyncing] = useState<boolean>(false);
  const [songMapVdjRunningPrompt, setSongMapVdjRunningPrompt] = useState<string | null>(null);
  const [openingState, setOpeningState] = useState<ProjectOpeningState>({
    active: false,
    title: '',
    detail: '',
    progress: 0,
  });
  const [loadBarDismissed, setLoadBarDismissed] = useState(false);
  const [justFinishedLoading, setJustFinishedLoading] = useState(false);
  const wasBusyRef = useRef(false);
  const [libraryEntries, setLibraryEntries] = useState<VdjLibraryEditEntry[]>([]);
  const [libraryLoading, setLibraryLoading] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const baseAudioRef = useRef<HTMLMediaElement | null>(null);
  const baseAcapellaRef = useRef<HTMLAudioElement | null>(null);
  const baseInstrumentalRef = useRef<HTMLAudioElement | null>(null);
  const layerStemAudioRefs = useRef<Map<number, HTMLAudioElement>>(new Map());
  const layerDeckRefs = useRef<Map<string, HTMLVideoElement>>(new Map());

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3000);
  }, []);

  const beatDuration = bpm > 0 ? 60 / bpm : 0.5;
  const baseIsVideo = isVideoPath(doc.source);

  // Helper: map any source path to its active VDJ stem audio path (Acapella / Instrumental / Full)
  const resolveStemPath = useCallback(
    (sourcePath: string, mode: StemMode): string => {
      if (!sourcePath || mode === 'full') return sourcePath;
      const bundle = stemsMap[sourcePath];
      if (bundle?.status === 'ready') {
        if (mode === 'acapella' && bundle.acapellaPath) return bundle.acapellaPath;
        if (mode === 'instrumental' && bundle.instrumentalPath) return bundle.instrumentalPath;
      }
      return sourcePath;
    },
    [stemsMap]
  );

  // Raw media sources used in the project (for auto-discovering existing .vdjstems files)
  const rawProjectMediaPaths = useMemo(() => {
    const paths = new Set<string>();
    if (doc.source) paths.add(doc.source);
    for (const vc of doc.videoClips) {
      if (vc.source) paths.add(vc.source);
    }
    return Array.from(paths);
  }, [doc.source, doc.videoClips]);

  const rawProjectMediaKey = rawProjectMediaPaths.join('|');

  // Subscribe to VirtualDJ .vdjstems detection/demux updates
  useEffect(() => {
    if (!window.vdjApi) return;
    window.vdjApi.getAllStems().then((entries) => {
      if (entries) setStemsMap(entries);
    });
    return window.vdjApi.onStemsUpdated((entries) => {
      setStemsMap(entries);
    });
  }, []);

  // Automatically locate & load existing .vdjstems files for base track + video clips
  useEffect(() => {
    if (!window.vdjApi || rawProjectMediaPaths.length === 0) return;
    window.vdjApi.prepareStems(rawProjectMediaPaths).then((entries) => {
      if (entries) setStemsMap(entries);
    });
  }, [rawProjectMediaKey]);

  // Auto-discover all installed VirtualDJ Video FX plugins (Plugins64\VideoEffect\*.dll + .ini)
  const handleRefreshInstalledVideoFx = useCallback(
    async (notify = false) => {
      if (!window.vdjApi?.listInstalledVideoFx) return;
      try {
        const plugins = await window.vdjApi.listInstalledVideoFx();
        if (Array.isArray(plugins)) {
          const merged = registerInstalledVideoFxPlugins(plugins);
          setVideoFxPresets([...merged]);
          if (notify) {
            showToast(
              `Loaded ${plugins.length} VirtualDJ Video FX plugin${plugins.length === 1 ? '' : 's'} from Plugins64\\VideoEffect`
            );
          }
        }
      } catch {
        if (notify) showToast('Could not scan VirtualDJ VideoEffect plugins folder.');
      }
    },
    [showToast]
  );

  useEffect(() => {
    void handleRefreshInstalledVideoFx(false);
  }, [handleRefreshInstalledVideoFx]);

  // Explicit, race-safe lyrics loader called ONLY when opening an edit or picking a base source track.
  // Never re-runs on Save / Save As / Save .lrc, so user edits are never overwritten by VirtualDJ's extra.db!
  const loadLyricsForProject = useCallback(
    async (args: {
      filePath?: string;
      audioSig?: string;
      editFilePath?: string;
    }): Promise<{ lyrics: TrackLyricsData; pendingSync: boolean } | null> => {
      const reqId = ++lyricsReqIdRef.current;
      if (!window.vdjApi || (!args.filePath && !args.audioSig && !args.editFilePath)) {
        return null;
      }
      try {
        const res = await window.vdjApi.lookupVdjLyrics(args);
        if (reqId !== lyricsReqIdRef.current) return null;
        if (!res || !res.rawText) return null;
        const parsed = parseVdjLyricsText(res.rawText);
        if (parsed.lines.length === 0) return null;
        return {
          lyrics: {
            source: res.source,
            audioSig: res.audioSig,
            dbPath: res.dbPath,
            words: parsed.words,
            lines: parsed.lines,
          },
          pendingSync: Boolean(res.pendingSync),
        };
      } catch {
        return null;
      }
    },
    []
  );

  // Explicit, race-safe VirtualDJ Song Map loader (pending draft > database.xml <Scan SongMap> > legacy extra.db)
  const loadSongMapForProject = useCallback(
    async (args: {
      filePath?: string;
      audioSig?: string;
      editFilePath?: string;
      skipDraft?: boolean;
    }): Promise<{
      songMaps: SongMapMarker[];
      source: 'vdj-database-xml' | 'vdj-extra-db' | 'draft';
      pendingSync: boolean;
    } | null> => {
      const reqId = ++songMapReqIdRef.current;
      if (!window.vdjApi || (!args.filePath && !args.audioSig && !args.editFilePath)) {
        return null;
      }
      try {
        const res = await window.vdjApi.lookupVdjSongMap(args);
        if (reqId !== songMapReqIdRef.current) return null;
        if (!res || !res.rawData) return null;
        const markers =
          res.format === 'extra-db-json'
            ? parseVdjExtraDbSongMap(res.rawData, () => createClipId('songmap'))
            : parseVdjScanSongMap(res.rawData, {
                createId: () => createClipId('songmap'),
              });
        if (markers.length === 0) return null;
        return {
          songMaps: markers,
          source: res.source,
          pendingSync: Boolean(res.pendingSync),
        };
      } catch {
        return null;
      }
    },
    []
  );

  const getLayerStemMode = useCallback(
    (layerIdx: number): StemMode =>
      videoLayers.find((l) => l.index === layerIdx)?.stemMode ?? 'full',
    [videoLayers]
  );

  // Decode 100Hz waveforms for active per-track stem mode of base track + every video clip!
  const allMediaPathsToDecode = useMemo(() => {
    const paths: string[] = [];
    if (doc.source) {
      paths.push(resolveStemPath(doc.source, baseStemMode));
    }
    for (const vc of doc.videoClips) {
      if (vc.source) {
        const layerMode = getLayerStemMode(vc.layer ?? 0);
        paths.push(resolveStemPath(vc.source, layerMode));
      }
    }
    return paths;
  }, [doc.source, doc.videoClips, baseStemMode, getLayerStemMode, resolveStemPath]);

  const waveformStore = useWaveformStore(allMediaPathsToDecode);
  const activeBaseWaveformPath = doc.source
    ? resolveStemPath(doc.source, baseStemMode)
    : '';
  const baseWaveform = activeBaseWaveformPath
    ? waveformStore[activeBaseWaveformPath]
    : undefined;

  const sourceDuration = useMemo(() => {
    const clipMax = Math.max(
      0,
      ...doc.videoClips.map((c) => c.pos + c.length),
      ...doc.audioEdits.map((e) => e.pos + e.length)
    );
    return Math.max(
      mediaDuration,
      baseWaveform?.duration || 0,
      doc.meta.songLength || 0,
      clipMax
    );
  }, [mediaDuration, baseWaveform?.duration, doc.meta.songLength, doc.videoClips, doc.audioEdits]);

  const editedDuration = useMemo(
    () => computeEditedDuration(sourceDuration, doc.audioEdits),
    [sourceDuration, doc.audioEdits]
  );

  const hiddenVideoLayers = useMemo(() => {
    const s = new Set<number>();
    for (const l of videoLayers) {
      if (!l.visible) s.add(l.index);
    }
    return s;
  }, [videoLayers]);

  // Subscribe to background video cache updates from the Tauri Rust backend
  useEffect(() => {
    if (!window.vdjApi) return;
    window.vdjApi.getCacheSummary().then((sum) => {
      if (sum) setCacheSummary(sum);
    });
    const unsub = window.vdjApi.onCacheUpdated((sum) => {
      setCacheSummary(sum);
    });
    return unsub;
  }, []);

  // Collect all unique video files in the project (clips, media bin, and base track if video)
  const projectVideoSources = useMemo(() => {
    const set = new Set<string>();
    if (doc.source && isVideoPath(doc.source)) set.add(doc.source);
    for (const vc of doc.videoClips) {
      if (vc.source && isVideoPath(vc.source)) set.add(vc.source);
    }
    for (const mb of mediaBin) {
      if (mb.path && isVideoPath(mb.path)) set.add(mb.path);
    }
    return Array.from(set);
  }, [doc.source, doc.videoClips, mediaBin]);

  const projectVideoSourcesKey = projectVideoSources.join('|');

  // Auto-inspect or auto-cache project videos in the background
  useEffect(() => {
    if (!window.vdjApi || projectVideoSources.length === 0) return;
    if (autoCache) {
      window.vdjApi.requestVideoCache(projectVideoSources).then((sum) => {
        if (sum) setCacheSummary(sum);
      });
    } else {
      window.vdjApi.inspectCacheSources(projectVideoSources).then((sum) => {
        if (sum) setCacheSummary(sum);
      });
    }
  }, [projectVideoSourcesKey, autoCache]);

  const playback = usePlaybackEngine({
    baseSourcePath: doc.source,
    baseIsVideo,
    duration: sourceDuration,
    audioEdits: doc.audioEdits,
    videoClips: doc.videoClips,
    videoLayers,
    cacheSummary,
    useCachedProxies,
    stemsMap,
    baseStemMode,
    previewEdited,
    masterVolume,
    masterMuted,
    audioMixBalance,
    baseAudioMuted,
    baseAudioSolo,
    baseAudioRef,
    baseAcapellaRef,
    baseInstrumentalRef,
    layerStemAudioRefs,
    layerDeckRefs,
  });

  // Load a parsed VdjEditDocument + hydrate Media Bin, layers & VirtualDJ beatgrid
  const loadDocument = useCallback(
    async (parsed: VdjEditDocument, filePath: string | null) => {
      playback.pause();
      setLoadBarDismissed(false);
      const displayName = filePath
        ? filePath.split(/[\\/]/).pop() ?? 'Project'
        : 'Project';
      setOpeningState({
        active: true,
        title: `Loading ${displayName}`,
        detail: 'Reading VirtualDJ beatgrid & hot cues…',
        progress: 22,
      });

      try {
        let enrichedMeta = parsed.meta;

        // Hydrate POIs & beatgrid metadata from VirtualDJ database.xml when loading an edit:
        // 1. Check the .vdjedit's own database.xml entry first (VirtualDJ stores edit-specific POIs there!)
        // 2. Fall back to the original base song's database.xml entry if the edit has no cues yet
        if (window.vdjApi) {
          const hasNonBeatgridPois = enrichedMeta.cues.some(
            (c) => (c.type || 'cue').toLowerCase() !== 'beatgrid'
          );
          if (!enrichedMeta.bpm || !hasNonBeatgridPois || !enrichedMeta.songMap) {
            const lookupOrder = [filePath, parsed.source].filter(
              (p): p is string => Boolean(p && p.trim())
            );
            for (const candidatePath of lookupOrder) {
              try {
                const dbMeta = await window.vdjApi.lookupVdjTrackMeta(candidatePath);
                if (!dbMeta) continue;
                const shouldAdoptCues =
                  enrichedMeta.cues.length === 0 ||
                  (!hasNonBeatgridPois &&
                    dbMeta.cues.some((c) => (c.type || 'cue').toLowerCase() !== 'beatgrid'));
                enrichedMeta = {
                  ...dbMeta,
                  ...enrichedMeta,
                  songMap: enrichedMeta.songMap || dbMeta.songMap,
                  cues: shouldAdoptCues && dbMeta.cues.length > 0 ? dbMeta.cues : enrichedMeta.cues,
                };
                if (
                  enrichedMeta.bpm &&
                  enrichedMeta.songMap &&
                  enrichedMeta.cues.some((c) => (c.type || 'cue').toLowerCase() !== 'beatgrid')
                ) {
                  break;
                }
              } catch {
                // ignore lookup failure for this candidate
              }
            }
          }
        }

        const maxLayer = parsed.videoClips.reduce((m, c) => Math.max(m, c.layer ?? 0), 0);
        const layerCount = Math.max(2, parsed.videoLayerCount ?? 2, maxLayer + 1);
        let initialSongMaps: SongMapMarker[] =
          parsed.songMaps && parsed.songMaps.length > 0 ? parsed.songMaps : [];
        let initialSongMapSource: {
          source: 'vdj-database-xml' | 'vdj-extra-db' | 'draft' | 'vdjedit' | 'detected' | 'manual';
          pendingSync?: boolean;
        } | null = initialSongMaps.length > 0 ? { source: 'vdjedit' } : null;

        if (initialSongMaps.length === 0) {
          const loadedSongMap = await loadSongMapForProject({
            filePath: parsed.source,
            audioSig: enrichedMeta.audioSig,
            editFilePath: filePath ?? undefined,
          });
          if (loadedSongMap && loadedSongMap.songMaps.length > 0) {
            initialSongMaps = loadedSongMap.songMaps;
            initialSongMapSource = {
              source: loadedSongMap.source,
              pendingSync: loadedSongMap.pendingSync,
            };
          } else {
            const fromMeta = extractSongMapsFromDbi(enrichedMeta);
            if (fromMeta.length > 0) {
              initialSongMaps = fromMeta;
              initialSongMapSource = {
                source: enrichedMeta.songMap ? 'vdj-database-xml' : 'vdjedit',
              };
            }
          }
        }

        const initialAutomix =
          parsed.automixPois && parsed.automixPois.length > 0
            ? parsed.automixPois
            : extractAutomixPoisFromCues(enrichedMeta.cues);
        const loadedLyricsRes = await loadLyricsForProject({
          filePath: parsed.source,
          audioSig: enrichedMeta.audioSig,
          editFilePath: filePath ?? undefined,
        });

        const finalDoc: VdjEditDocument = {
          ...parsed,
          videoLayerCount: layerCount,
          songMaps: initialSongMaps,
          automixPois: initialAutomix,
          lyrics: loadedLyricsRes?.lyrics ?? null,
          lyricsEdited: Boolean(loadedLyricsRes?.pendingSync),
          meta: enrichedMeta,
        };

        setOpeningState({
          active: true,
          title: `Loading ${displayName}`,
          detail: 'Initializing multi-layer timeline…',
          progress: 48,
        });

        resetDocHistory(finalDoc);
        setSongMapSourceInfo(initialSongMapSource);
        setSongMapVdjRunningPrompt(null);
        setVideoLayers(buildDefaultLayers(layerCount));
        setCurrentFilePath(filePath);
        setSelection(null);
        setMultiSelection([]);
        setTapSyncState(null);
        setMediaDuration(enrichedMeta.songLength ?? 0);
        setBpm(enrichedMeta.bpm ? Number(enrichedMeta.bpm.toFixed(3)) : 120);
        setPhase(enrichedMeta.phase ?? enrichedMeta.beatgridPos ?? 0);
        playback.seek(0);

        const uniqueClipSources: { source: string; size: number }[] = [];
        for (const vc of finalDoc.videoClips) {
          if (!vc.source) continue;
          if (
            uniqueClipSources.some(
              (u) => u.source.toLowerCase() === vc.source.toLowerCase()
            )
          ) {
            continue;
          }
          uniqueClipSources.push({ source: vc.source, size: vc.sourcesize });
        }

        const binItems: MediaBinItem[] = [];
        for (let i = 0; i < uniqueClipSources.length; i++) {
          const { source, size } = uniqueClipSources[i];
          const clipName = source.split(/[\\/]/).pop() ?? source;
          setOpeningState({
            active: true,
            title: `Loading ${displayName}`,
            detail: `Scanning clip metadata (${i + 1}/${uniqueClipSources.length}): ${clipName}`,
            progress: Math.round(52 + ((i + 1) / Math.max(1, uniqueClipSources.length)) * 42),
          });
          let vdjMeta = null;
          if (window.vdjApi) {
            try {
              vdjMeta = await window.vdjApi.lookupVdjTrackMeta(source);
            } catch {
              // ignore
            }
          }
          binItems.push({
            id: createClipId('bin'),
            path: source,
            name: clipName,
            size,
            kind: 'video',
            bpm: vdjMeta?.bpm,
            beatDuration: vdjMeta?.beatDuration,
            beatgridPos: vdjMeta?.beatgridPos,
          });
        }

        setMediaBin(binItems);
        setActiveSourceBinId(binItems[0]?.id ?? null);
        setBaseStemMode('full');
        setMonitorTab('program');
        setOpeningState({
          active: true,
          title: `Loading ${displayName}`,
          detail: 'Preparing waveforms & playback cache…',
          progress: 100,
        });
      } finally {
        setOpeningState({ active: false, title: '', detail: '', progress: 0 });
      }
    },
    [playback, loadLyricsForProject, loadSongMapForProject, resetDocHistory]
  );

  // Layer Controls
  const handleAddVideoLayer = useCallback(() => {
    setVideoLayers((prev) => {
      const nextIdx = prev.length;
      return [
        ...prev,
        {
          index: nextIdx,
          name: `Video Layer ${nextIdx + 1}`,
          visible: true,
          audioMuted: true,
          audioSolo: false,
          audioVolume: 0.85,
          stemMode: 'full',
        },
      ];
    });
    setDoc((prev) => ({
      ...prev,
      videoLayerCount: Math.max(prev.videoLayerCount, videoLayers.length + 1),
    }));
  }, [videoLayers.length]);

  const handleChangeLayerStemMode = useCallback((layerIdx: number, mode: StemMode) => {
    setVideoLayers((prev) =>
      prev.map((l) => (l.index === layerIdx ? { ...l, stemMode: mode } : l))
    );
  }, []);

  const handleToggleLayerVisible = useCallback((layerIdx: number) => {
    setVideoLayers((prev) =>
      prev.map((l) => (l.index === layerIdx ? { ...l, visible: !l.visible } : l))
    );
  }, []);

  const handleToggleLayerAudioMute = useCallback((layerIdx: number) => {
    setVideoLayers((prev) =>
      prev.map((l) => (l.index === layerIdx ? { ...l, audioMuted: !l.audioMuted } : l))
    );
  }, []);

  const handleToggleLayerAudioSolo = useCallback((layerIdx: number) => {
    setVideoLayers((prev) =>
      prev.map((l) => (l.index === layerIdx ? { ...l, audioSolo: !l.audioSolo } : l))
    );
  }, []);

  // File Operations
  const performNew = useCallback(() => {
    lyricsReqIdRef.current++;
    songMapReqIdRef.current++;
    playback.pause();
    resetDocHistory(createEmptyDocument());
    setSongMapSourceInfo(null);
    setSongMapVdjRunningPrompt(null);
    setVideoLayers(buildDefaultLayers(2));
    setCurrentFilePath(null);
    setLibrarySongQueue([]);
    setLibrarySongIndex(-1);
    setSelection(null);
    setMultiSelection([]);
    setTapSyncState(null);
    setMediaBin([]);
    setActiveSourceBinId(null);
    setMediaDuration(0);
    setBpm(120);
    setPhase(0);
    playback.seek(0);
    showToast('Started new .vdjedit project');
  }, [playback, showToast, resetDocHistory]);

  const performOpen = useCallback(async () => {
    if (!window.vdjApi) return;
    const res = await window.vdjApi.openVdjEditDialog();
    if (!res) return;
    try {
      const parsed = parseVdjEditXml(res.content);
      await loadDocument(parsed, res.filePath);
      setLibrarySongQueue([]);
      setLibrarySongIndex(-1);
      showToast(`Opened ${res.filePath.split(/[\\/]/).pop()}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to parse .vdjedit');
    }
  }, [loadDocument, showToast]);

  const handleOpenLibrary = useCallback(async () => {
    setShowLibraryModal(true);
    if (!window.vdjApi) return;
    setLibraryLoading(true);
    try {
      const entries = await window.vdjApi.listVdjLibraryEdits(false);
      setLibraryEntries(entries);
    } finally {
      setLibraryLoading(false);
    }
  }, []);

  const handleRefreshLibrary = useCallback(async () => {
    if (!window.vdjApi) return;
    setLibraryLoading(true);
    try {
      const entries = await window.vdjApi.listVdjLibraryEdits(true);
      setLibraryEntries(entries);
      showToast(`Refreshed VirtualDJ Library (${entries.length} edits cached)`);
    } finally {
      setLibraryLoading(false);
    }
  }, [showToast]);

  const performOpenLibraryPath = useCallback(
    async (filePath: string) => {
      if (!window.vdjApi) return;
      setShowLibraryModal(false);
      setLoadBarDismissed(false);
      const shortName = filePath.split(/[\\/]/).pop() ?? filePath;
      setOpeningState({
        active: true,
        title: `Loading ${shortName}`,
        detail: 'Reading .vdjedit file from disk…',
        progress: 12,
      });
      try {
        const res = await window.vdjApi.readTextFile(filePath);
        const parsed = parseVdjEditXml(res.content);
        await loadDocument(parsed, res.filePath);
        setLibrarySongQueue([]);
        setLibrarySongIndex(-1);
        showToast(`Loaded ${shortName}`);
      } catch (err) {
        setOpeningState({ active: false, title: '', detail: '', progress: 0 });
        showToast(err instanceof Error ? err.message : 'Could not open file');
      }
    },
    [loadDocument, showToast]
  );

  const performOpenVdjSong = useCallback(
    async (
      song: VdjLibrarySongEntry,
      queue?: VdjLibrarySongEntry[],
      index?: number
    ) => {
      playback.pause();
      setShowLibraryModal(false);
      setLoadBarDismissed(false);

      let fileSize = 0;
      if (window.vdjApi) {
        try {
          const st = await window.vdjApi.statFile(song.filePath);
          if (st?.size) fileSize = st.size;
        } catch {
          // ignore stat errors
        }
      }

      const songMeta: VdjTrackMeta = {
        filePath: song.filePath,
        cues: [],
        ...(song.author ? { author: song.author } : {}),
        ...(song.title ? { title: song.title } : {}),
        ...(song.remix ? { remix: song.remix } : {}),
        ...(song.genre ? { genre: song.genre } : {}),
        ...(song.key ? { key: song.key } : {}),
        ...(song.songLength ? { songLength: song.songLength } : {}),
        ...(song.bpm ? { bpm: song.bpm, beatDuration: 60 / song.bpm } : {}),
        ...(song.phase !== undefined ? { phase: song.phase } : {}),
        ...(song.audioSig ? { audioSig: song.audioSig } : {}),
      };

      const freshDoc: VdjEditDocument = {
        ...createEmptyDocument(),
        source: song.filePath,
        sourcesize: fileSize,
        meta: songMeta,
      };

      await loadDocument(freshDoc, null);
      setMonitorTab('lyrics');

      if (queue) {
        setLibrarySongQueue(queue);
        setLibrarySongIndex(
          index ?? queue.findIndex((s) => s.filePath === song.filePath)
        );
      }

      const label = song.title
        ? `${song.author ? `${song.author} — ` : ''}${song.title}`
        : song.fileName;
      showToast(`Loaded "${label}" in Lyrics Studio`);
    },
    [playback, loadDocument, showToast]
  );

  const executePendingAction = useCallback(
    async (action: PendingUnsavedAction) => {
      switch (action.kind) {
        case 'exit':
          if (window.vdjApi?.confirmCloseWindow) {
            await window.vdjApi.confirmCloseWindow().catch(() => {});
          } else {
            window.close();
          }
          break;
        case 'update':
          setUpdatesAutoCheck(false);
          setUpdatesAutoInstall(true);
          setShowUpdatesModal(true);
          break;
        case 'new':
          performNew();
          break;
        case 'open':
          await performOpen();
          break;
        case 'open-path':
          await performOpenLibraryPath(action.filePath);
          break;
        case 'open-song':
          await performOpenVdjSong(action.song, action.queue, action.index);
          break;
      }
    },
    [performNew, performOpen, performOpenLibraryPath, performOpenVdjSong]
  );

  const guardUnsaved = useCallback(
    (action: PendingUnsavedAction) => {
      if (!hasUnsavedChangesRef.current) {
        void executePendingAction(action);
        return;
      }
      setPendingUnsavedAction(action);
    },
    [executePendingAction]
  );

  const handleNew = useCallback(() => {
    guardUnsaved({ kind: 'new' });
  }, [guardUnsaved]);

  const handleOpen = useCallback(() => {
    guardUnsaved({ kind: 'open' });
  }, [guardUnsaved]);

  const handleOpenLibraryPath = useCallback(
    (filePath: string) => {
      guardUnsaved({ kind: 'open-path', filePath });
    },
    [guardUnsaved]
  );

  const handleOpenVdjSong = useCallback(
    (
      song: VdjLibrarySongEntry,
      queue?: VdjLibrarySongEntry[],
      index?: number
    ) => {
      guardUnsaved({ kind: 'open-song', song, queue, index });
    },
    [guardUnsaved]
  );

  const handleStepSongQueue = useCallback(
    (delta: number) => {
      const nextIdx = librarySongIndex + delta;
      if (nextIdx >= 0 && nextIdx < librarySongQueue.length) {
        handleOpenVdjSong(librarySongQueue[nextIdx], librarySongQueue, nextIdx);
      }
    },
    [librarySongIndex, librarySongQueue, handleOpenVdjSong]
  );

  const handleDeleteLibraryPath = useCallback(
    async (filePath: string) => {
      if (!window.vdjApi) return;
      const shortName = filePath.split(/[\\/]/).pop() ?? filePath;
      try {
        const res = await window.vdjApi.deleteVdjEditFile(filePath);
        setLibraryEntries((prev) =>
          prev.filter((e) => e.filePath.toLowerCase() !== filePath.toLowerCase())
        );
        if (currentFilePath && currentFilePath.toLowerCase() === filePath.toLowerCase()) {
          setCurrentFilePath(null);
          setDirty(true);
        }
        if (res.existed) {
          showToast(
            res.trashed
              ? `Moved "${shortName}" to Recycle Bin`
              : `Deleted "${shortName}"`
          );
        } else {
          showToast(`Removed missing entry "${shortName}" from library list`);
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : `Could not delete ${shortName}`);
      }
    },
    [currentFilePath, showToast]
  );

  const handleRenameLibraryPath = useCallback(
    async (filePath: string, newBaseName: string): Promise<boolean> => {
      if (!window.vdjApi) return false;
      try {
        const res = await window.vdjApi.renameVdjEditFile({ filePath, newBaseName });
        setLibraryEntries((prev) =>
          prev
            .map((e) =>
              e.filePath.toLowerCase() === filePath.toLowerCase()
                ? { ...e, filePath: res.newPath, fileName: res.fileName, exists: true }
                : e
            )
            .sort((a, b) => a.fileName.localeCompare(b.fileName))
        );
        if (currentFilePath && currentFilePath.toLowerCase() === filePath.toLowerCase()) {
          setCurrentFilePath(res.newPath);
          setDoc((prev) => ({
            ...prev,
            meta: { ...prev.meta, filePath: res.newPath },
          }));
        }
        showToast(`Renamed to "${res.fileName}"`);
        return true;
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not rename file');
        return false;
      }
    },
    [currentFilePath, showToast]
  );

  // Prepare document with original song's VirtualDJ metadata, POI hot cues, and Video FX Action POIs into <dbi>
  const prepareXmlForSave = useCallback(
    async (
      targetFilePath: string
    ): Promise<{
      xml: string;
      updatedDbi?: string;
      poiCount: number;
      actionPoiCount: number;
      songMapCount: number;
    }> => {
      const hasRichExistingDbi = Boolean(
        doc.rawDbiXml &&
          /<Tags\b[^>]*(?:Author|Title)=/i.test(doc.rawDbiXml) &&
          /<Scan\b/i.test(doc.rawDbiXml)
      );

      let sourceSongXml = doc.meta.rawSongXml;
      // Fetch original song's <Song> XML when this project doesn't already carry both <Tags> and <Scan>
      if (!hasRichExistingDbi && !sourceSongXml && doc.source && window.vdjApi) {
        try {
          const dbMeta = await window.vdjApi.lookupVdjTrackMeta(doc.source);
          if (dbMeta?.rawSongXml) {
            sourceSongXml = dbMeta.rawSongXml;
          }
        } catch {
          // ignore
        }
      }

      const baseDbiTemplate = hasRichExistingDbi
        ? doc.rawDbiXml
        : sourceSongXml ?? doc.rawDbiXml;

      let dbiXml: string | undefined;
      if (baseDbiTemplate) {
        const built = buildDbiXmlForSave({
          sourceSongOrDbiXml: baseDbiTemplate,
          targetVdjEditPath: targetFilePath,
          hasVideoClips: doc.videoClips.length > 0,
          audioEdits: doc.audioEdits,
          remapPoisFromOriginal: !hasRichExistingDbi && Boolean(sourceSongXml),
          sourceDuration,
        });
        dbiXml = built.dbiXml;
      }

      const docWithDbi: VdjEditDocument = {
        ...doc,
        rawDbiXml: dbiXml,
        meta: {
          ...doc.meta,
          filePath: targetFilePath,
          beatDuration: doc.meta.beatDuration ?? (bpm > 0 ? 60 / bpm : undefined),
          phase: doc.meta.phase ?? phase,
          songLength: doc.meta.songLength ?? (sourceDuration > 0 ? sourceDuration : undefined),
          ...(sourceSongXml ? { rawSongXml: sourceSongXml } : {}),
        },
      };

      const xml = serializeVdjEditXml(docWithDbi, {
        hiddenVideoLayers,
      });
      const finalDbiMatch = /<dbi\b[^>]*>[\s\S]*?<\/dbi>/i.exec(xml);
      const finalDbi = finalDbiMatch ? finalDbiMatch[0] : dbiXml;
      const finalCues = finalDbi ? parseDbiMetadata(finalDbi).cues : [];
      const actionPoiCount = finalCues.filter((c) => c.type === 'action').length;
      const songMapCount = finalCues.filter((c) => c.type === 'remix').length;
      const hotCueCount = finalCues.filter((c) => c.type === 'cue').length;

      return {
        xml,
        updatedDbi: finalDbi,
        poiCount: hotCueCount,
        actionPoiCount,
        songMapCount,
      };
    },
    [doc, hiddenVideoLayers, sourceDuration, bpm, phase]
  );

  const formatSaveToast = useCallback(
    (
      shortName: string,
      hotCueCount: number,
      actionPoiCount: number,
      songMapCount: number
    ): string => {
      const parts: string[] = [];
      if (hotCueCount > 0) parts.push(`${hotCueCount} Hot Cues`);
      if (songMapCount > 0) parts.push(`${songMapCount} Song Map sections`);
      if (actionPoiCount > 0) parts.push(`${actionPoiCount} Action POIs`);
      return parts.length > 0
        ? `Saved ${shortName} (${parts.join(' • ')})`
        : `Saved ${shortName}`;
    },
    []
  );

  const saveSidecarLrcIfEdited = useCallback(
    async (
      vdjEditPath: string,
      forceIfCustom = false
    ): Promise<{
      savedDraft: boolean;
      syncedVdj: boolean;
      vdjRunning: boolean;
      failed: boolean;
      errorMessage?: string;
    }> => {
      if (!window.vdjApi || !doc.lyrics || doc.lyrics.lines.length === 0) {
        return { savedDraft: false, syncedVdj: false, vdjRunning: false, failed: false };
      }
      const hasCustomLyrics =
        Boolean(doc.lyricsEdited) || (forceIfCustom && doc.lyrics.source !== 'vdj-extra-db');
      if (!hasCustomLyrics) {
        return { savedDraft: false, syncedVdj: false, vdjRunning: false, failed: false };
      }
      const vdjWordsText = serializeLyricsToVdjWords(doc.lyrics);
      if (!vdjWordsText) {
        return { savedDraft: false, syncedVdj: false, vdjRunning: false, failed: false };
      }

      // Sync directly to VirtualDJ extra.db (with automatic backup) — NEVER drops a `.lrc` file
      // next to the `.vdjedit` because same-name `.lrc` files make VirtualDJ treat the video as Karaoke!
      // If VirtualDJ is currently open, syncLyricsToVdj saves a private AppData draft safely.
      lyricsReqIdRef.current++;
      try {
        const syncRes = await window.vdjApi.syncLyricsToVdj({
          filePath: doc.source,
          editFilePath: vdjEditPath,
          audioSig: doc.meta.audioSig ?? doc.lyrics.audioSig,
          existingDbPath: doc.lyrics.dbPath,
          vdjWordsText,
        });
        refreshPendingDraftCount();

        if (syncRes.ok && syncRes.reason !== 'draft-saved') {
          setDoc((prev) => ({
            ...prev,
            lyricsEdited: false,
            lyrics: prev.lyrics
              ? {
                  ...prev.lyrics,
                  source: 'vdj-extra-db',
                  audioSig: syncRes.audioSig ?? prev.lyrics.audioSig,
                  dbPath: syncRes.extraDbPath ?? prev.lyrics.dbPath,
                }
              : prev.lyrics,
          }));
          return { savedDraft: false, syncedVdj: true, vdjRunning: false, failed: false };
        }

        if (syncRes.reason && DRAFT_SAVED_REASONS.has(syncRes.reason)) {
          setDoc((prev) => ({
            ...prev,
            lyricsEdited: false,
          }));
          return {
            savedDraft: true,
            syncedVdj: false,
            vdjRunning: syncRes.reason === 'vdj-running',
            failed: false,
          };
        }

        return {
          savedDraft: false,
          syncedVdj: false,
          vdjRunning: false,
          failed: true,
          errorMessage: syncRes.message || 'Failed to sync lyrics to VirtualDJ',
        };
      } catch (err) {
        return {
          savedDraft: false,
          syncedVdj: false,
          vdjRunning: false,
          failed: true,
          errorMessage: err instanceof Error ? err.message : 'Failed to sync lyrics to VirtualDJ',
        };
      }
    },
    [doc.lyricsEdited, doc.lyrics, doc.source, doc.meta.audioSig, refreshPendingDraftCount]
  );

  const handleSyncLyricsToVdj = useCallback(async (): Promise<'synced' | 'draft-saved' | 'failed'> => {
    if (!window.vdjApi) return 'failed';
    if (!doc.lyrics || doc.lyrics.lines.length === 0) {
      showToast('No lyrics to sync — add or load lyrics on the LY lane first.');
      return 'failed';
    }
    const vdjWordsText = serializeLyricsToVdjWords(doc.lyrics);
    if (!vdjWordsText) {
      showToast('No lyric words to sync to VirtualDJ.');
      return 'failed';
    }

    try {
      const res = await window.vdjApi.syncLyricsToVdj({
        filePath: doc.source,
        editFilePath: currentFilePath ?? undefined,
        audioSig: doc.meta.audioSig ?? doc.lyrics.audioSig,
        existingDbPath: doc.lyrics.dbPath,
        vdjWordsText,
      });
      refreshPendingDraftCount();

      if (!res.ok) {
        showToast(res.message);
        if (res.reason && DRAFT_SAVED_REASONS.has(res.reason)) {
          setDoc((prev) => ({ ...prev, lyricsEdited: false }));
          if (isLyricsOnlySong) setDirty(false);
          return 'draft-saved';
        }
        return 'failed';
      }

      if (res.reason === 'draft-saved') {
        showToast(res.message);
        setDoc((prev) => ({ ...prev, lyricsEdited: false }));
        if (isLyricsOnlySong) setDirty(false);
        return 'draft-saved';
      }

      lyricsReqIdRef.current++;
      setDoc((prev) => ({
        ...prev,
        lyricsEdited: false,
        lyrics: prev.lyrics
          ? {
              ...prev.lyrics,
              source: 'vdj-extra-db',
              audioSig: res.audioSig ?? prev.lyrics.audioSig,
              dbPath: res.extraDbPath ?? prev.lyrics.dbPath,
            }
          : prev.lyrics,
      }));
      if (isLyricsOnlySong) setDirty(false);
      const cleanedNote =
        res.removedSidecarLrcCount && res.removedSidecarLrcCount > 0
          ? ' • cleaned up sidecar .lrc so VDJ keeps it as Video'
          : '';
      showToast(
        `Synced ${res.wordCount ?? doc.lyrics.words.length} lyric words to VirtualDJ extra.db (backup saved)${cleanedNote}`
      );
      return 'synced';
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to sync lyrics to VirtualDJ');
      return 'failed';
    }
  }, [
    doc.lyrics,
    doc.source,
    doc.meta.audioSig,
    currentFilePath,
    isLyricsOnlySong,
    showToast,
    refreshPendingDraftCount,
  ]);

  const handleSaveLyricsAndNext = useCallback(async () => {
    if (doc.lyrics && doc.lyrics.lines.length > 0) {
      const outcome = await handleSyncLyricsToVdj();
      if (outcome === 'failed') return;
    }
    if (librarySongIndex >= 0 && librarySongIndex + 1 < librarySongQueue.length) {
      if (isLyricsOnlySong) {
        await performOpenVdjSong(
          librarySongQueue[librarySongIndex + 1],
          librarySongQueue,
          librarySongIndex + 1
        );
      } else {
        handleOpenVdjSong(
          librarySongQueue[librarySongIndex + 1],
          librarySongQueue,
          librarySongIndex + 1
        );
      }
    }
  }, [
    doc.lyrics,
    handleSyncLyricsToVdj,
    isLyricsOnlySong,
    librarySongIndex,
    librarySongQueue,
    performOpenVdjSong,
    handleOpenVdjSong,
  ]);

  const handleSaveLrcFile = useCallback(
    async () => {
      if (!window.vdjApi) return;
      if (!doc.lyrics || doc.lyrics.lines.length === 0) {
        showToast('No lyrics to export yet — add a lyric line on the LY lane first.');
        return;
      }
      try {
        const defaultPath = currentFilePath
          ? currentFilePath.replace(/\.[^.]+$/, '.lrc')
          : doc.source
            ? doc.source.replace(/\.[^.]+$/, '.lrc')
            : 'lyrics.lrc';
        const content = serializeLyricsToLrc(doc.lyrics, {
          title: doc.meta.title,
          artist: doc.meta.author,
        });
        const res = await window.vdjApi.saveLrcFile({ defaultPath, content });
        if (!res) return;
        const shortName = res.filePath.split(/[\\/]/).pop() ?? res.filePath;
        showToast(`Exported ${shortName} (${doc.lyrics.lines.length} lines)`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to export .lrc file');
      }
    },
    [doc.lyrics, doc.source, doc.meta.title, doc.meta.author, currentFilePath, showToast]
  );

  const handleSaveAs = useCallback(async (): Promise<boolean> => {
    if (!window.vdjApi) return false;
    try {
      const defaultPath =
        currentFilePath ??
        (doc.source
          ? doc.source.replace(/\.[^.]+$/, ' (Video Edit).vdjedit')
          : 'Untitled.vdjedit');
      const picked = await window.vdjApi.pickSaveVdjEditPath({ defaultPath });
      if (!picked) return false;

      const { xml, updatedDbi, poiCount, actionPoiCount, songMapCount } =
        await prepareXmlForSave(picked.filePath);
      await window.vdjApi.writeTextFile({ filePath: picked.filePath, content: xml });
      const lyricsSave = await saveSidecarLrcIfEdited(picked.filePath, true);
      if (updatedDbi) {
        const parsedMeta = parseDbiMetadata(updatedDbi);
        setDoc((prev) => ({
          ...prev,
          rawDbiXml: updatedDbi,
          meta: { ...prev.meta, ...parsedMeta, cues: parsedMeta.cues },
        }));
      }
      setCurrentFilePath(picked.filePath);
      setDirty(false);
      const shortName = picked.filePath.split(/[\\/]/).pop() ?? picked.filePath;
      if (lyricsSave.failed) {
        showToast(
          `Saved ${shortName}, but lyrics sync failed: ${lyricsSave.errorMessage ?? 'Unknown error'}`
        );
        return false;
      }
      const lyricsSuffix = lyricsSave.syncedVdj
        ? ' + synced lyrics to VDJ extra.db'
        : lyricsSave.vdjRunning
          ? ' • lyric draft saved (close VDJ & click Sync VDJ)'
          : lyricsSave.savedDraft
            ? ' • lyric draft saved'
            : '';
      showToast(
        `${formatSaveToast(shortName, poiCount, actionPoiCount, songMapCount)}${lyricsSuffix}`
      );
      return true;
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save .vdjedit file');
      return false;
    }
  }, [
    doc.source,
    currentFilePath,
    prepareXmlForSave,
    saveSidecarLrcIfEdited,
    formatSaveToast,
    showToast,
  ]);

  const handleSave = useCallback(async (): Promise<boolean> => {
    if (!window.vdjApi) return false;
    if (!currentFilePath) {
      if (isLyricsOnlySong) {
        const outcome = await handleSyncLyricsToVdj();
        return outcome !== 'failed';
      }
      return await handleSaveAs();
    }
    try {
      const { xml, updatedDbi, poiCount, actionPoiCount, songMapCount } =
        await prepareXmlForSave(currentFilePath);
      await window.vdjApi.writeTextFile({ filePath: currentFilePath, content: xml });
      const lyricsSave = await saveSidecarLrcIfEdited(currentFilePath);
      if (updatedDbi) {
        const parsedMeta = parseDbiMetadata(updatedDbi);
        setDoc((prev) => ({
          ...prev,
          rawDbiXml: updatedDbi,
          meta: { ...prev.meta, ...parsedMeta, cues: parsedMeta.cues },
        }));
      }
      setDirty(false);
      const shortName = currentFilePath.split(/[\\/]/).pop() ?? currentFilePath;
      if (lyricsSave.failed) {
        showToast(
          `Saved ${shortName}, but lyrics sync failed: ${lyricsSave.errorMessage ?? 'Unknown error'}`
        );
        return false;
      }
      const lyricsSuffix = lyricsSave.syncedVdj
        ? ' + synced lyrics to VDJ extra.db'
        : lyricsSave.vdjRunning
          ? ' • lyric draft saved (close VDJ & click Sync VDJ)'
          : lyricsSave.savedDraft
            ? ' • lyric draft saved'
            : '';
      showToast(
        `${formatSaveToast(shortName, poiCount, actionPoiCount, songMapCount)}${lyricsSuffix}`
      );
      return true;
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save .vdjedit file');
      return false;
    }
  }, [
    currentFilePath,
    isLyricsOnlySong,
    handleSyncLyricsToVdj,
    handleSaveAs,
    prepareXmlForSave,
    saveSidecarLrcIfEdited,
    formatSaveToast,
    showToast,
  ]);

  const handleRequestExit = useCallback(() => {
    guardUnsaved({ kind: 'exit' });
  }, [guardUnsaved]);

  const handleSaveAndContinue = useCallback(async () => {
    const action = pendingUnsavedAction;
    if (!action) return;
    setSavingBeforeExit(true);
    try {
      const saved = await handleSave();
      if (saved) {
        setPendingUnsavedAction(null);
        await executePendingAction(action);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save changes');
    } finally {
      setSavingBeforeExit(false);
    }
  }, [pendingUnsavedAction, handleSave, executePendingAction, showToast]);

  const handleDiscardAndContinue = useCallback(() => {
    const action = pendingUnsavedAction;
    setPendingUnsavedAction(null);
    if (action) {
      void executePendingAction(action);
    }
  }, [pendingUnsavedAction, executePendingAction]);

  useEffect(() => {
    if (!window.vdjApi?.onCloseRequested) return;
    return window.vdjApi.onCloseRequested(handleRequestExit);
  }, [handleRequestExit]);

  useEffect(() => {
    if (IS_TAURI || IS_BLOOD_NATIVE_WINDOW) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!hasUnsavedChangesRef.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  // Save as an auto-incremented brand-new filename (v2, v3, ...) so VirtualDJ immediately
  // imports every updated Remix Point & Video FX Action POI from <dbi>!
  const handleSaveNewVersion = useCallback(async () => {
    if (!window.vdjApi) return;
    try {
      const basePath =
        currentFilePath ??
        (doc.source ? doc.source.replace(/\.[^.]+$/, ' (SOUP! Video Edit).vdjedit') : null);
      if (!basePath) {
        await handleSaveAs();
        return;
      }

      let { nextPath } = computeNextVersionedPath(basePath);
      for (let attempt = 0; attempt < 50; attempt++) {
        const st = await window.vdjApi.statFile(nextPath);
        if (!st.exists) break;
        nextPath = computeNextVersionedPath(nextPath).nextPath;
      }

      const { xml, updatedDbi, poiCount, actionPoiCount, songMapCount } =
        await prepareXmlForSave(nextPath);
      await window.vdjApi.writeTextFile({ filePath: nextPath, content: xml });
      const lyricsSave = await saveSidecarLrcIfEdited(nextPath, true);
      if (updatedDbi) {
        const parsedMeta = parseDbiMetadata(updatedDbi);
        setDoc((prev) => ({
          ...prev,
          rawDbiXml: updatedDbi,
          meta: { ...prev.meta, ...parsedMeta, cues: parsedMeta.cues },
        }));
      }
      setCurrentFilePath(nextPath);
      setDirty(false);
      const shortName = nextPath.split(/[\\/]/).pop() ?? nextPath;
      if (lyricsSave.failed) {
        showToast(
          `Saved ${shortName}, but lyrics sync failed: ${lyricsSave.errorMessage ?? 'Unknown error'}`
        );
        return;
      }
      const lyricsSuffix = lyricsSave.syncedVdj
        ? ' + synced lyrics to VDJ extra.db'
        : lyricsSave.vdjRunning
          ? ' • lyric draft saved (close VDJ & click Sync VDJ)'
          : lyricsSave.savedDraft
            ? ' • lyric draft saved'
            : '';
      showToast(
        `${formatSaveToast(shortName, poiCount, actionPoiCount, songMapCount)}${lyricsSuffix} • Fresh file for VDJ import`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save new version');
    }
  }, [
    currentFilePath,
    doc.source,
    handleSaveAs,
    prepareXmlForSave,
    saveSidecarLrcIfEdited,
    formatSaveToast,
    showToast,
  ]);

  const handleSetBaseSource = useCallback(async () => {
    if (!window.vdjApi) return;
    const picked = await window.vdjApi.pickMedia({
      multi: false,
      kind: 'audio',
      title: 'Select Base Remix Audio/Video Track',
    });
    if (picked.length === 0) return;
    setLoadBarDismissed(false);
    const file = picked[0];
    const initialFromMeta = file.meta ? extractSongMapsFromDbi(file.meta) : [];
    const hadExistingSongMaps = (doc.songMaps?.length ?? 0) > 0;
    commitDoc((prev) => ({
      ...prev,
      source: file.path,
      sourcesize: file.size,
      songMaps:
        prev.songMaps && prev.songMaps.length > 0 ? prev.songMaps : initialFromMeta,
      automixPois:
        prev.automixPois && prev.automixPois.length > 0
          ? prev.automixPois
          : file.meta?.cues
            ? extractAutomixPoisFromCues(file.meta.cues)
            : [],
      rawDbiXml: file.meta?.rawSongXml
        ? buildDbiXmlForSave({
            sourceSongOrDbiXml: file.meta.rawSongXml,
            targetVdjEditPath:
              currentFilePath ??
              file.path.replace(/\.[^.]+$/, ' (Video Edit).vdjedit'),
            hasVideoClips: prev.videoClips.length > 0,
            audioEdits: prev.audioEdits,
            remapPoisFromOriginal: true,
            sourceDuration: file.meta.songLength,
          }).dbiXml
        : prev.rawDbiXml,
      meta: file.meta ? { ...prev.meta, ...file.meta } : prev.meta,
    }));
    if (file.meta?.bpm) setBpm(Number(file.meta.bpm.toFixed(3)));
    if (file.meta?.phase !== undefined) setPhase(file.meta.phase);
    if (file.meta?.songLength) setMediaDuration(file.meta.songLength);
    // Load VirtualDJ Song Map (draft > database.xml > legacy extra.db) if project has none yet
    if (!hadExistingSongMaps) {
      if (initialFromMeta.length > 0) {
        setSongMapSourceInfo({
          source: file.meta?.songMap ? 'vdj-database-xml' : 'vdjedit',
        });
      }
      const smReqBefore = songMapReqIdRef.current + 1;
      void loadSongMapForProject({
        filePath: file.path,
        audioSig: file.meta?.audioSig,
        editFilePath: currentFilePath ?? undefined,
      }).then((loaded) => {
        if (songMapReqIdRef.current !== smReqBefore || !loaded) return;
        setDoc((prev) =>
          prev.songMaps && prev.songMaps.length > 0 && !loaded.pendingSync
            ? prev
            : { ...prev, songMaps: loaded.songMaps }
        );
        setSongMapSourceInfo({
          source: loaded.source,
          pendingSync: loaded.pendingSync,
        });
      });
    }
    // Load lyrics for the newly selected base source track (sidecar .lrc first, then VDJ extra.db)
    const reqBefore = lyricsReqIdRef.current + 1;
    void loadLyricsForProject({
      filePath: file.path,
      audioSig: file.meta?.audioSig,
      editFilePath: currentFilePath ?? undefined,
    }).then((loaded) => {
      if (lyricsReqIdRef.current !== reqBefore) return;
      setDoc((prev) =>
        prev.lyricsEdited
          ? prev
          : {
              ...prev,
              lyrics: loaded?.lyrics ?? null,
              lyricsEdited: Boolean(loaded?.pendingSync),
            }
      );
    });
    showToast(`Base source set to ${file.name}`);
  }, [commitDoc, currentFilePath, doc.songMaps, loadLyricsForProject, loadSongMapForProject, showToast]);

  const handleAddVideoClips = useCallback(async () => {
    if (!window.vdjApi) return;
    const picked = await window.vdjApi.pickMedia({
      multi: true,
      kind: 'video',
      title: 'Import Video Clips (Original Music Video / B-Roll) into Media Bin',
    });
    if (picked.length === 0) return;
    setLoadBarDismissed(false);

    const added: MediaBinItem[] = picked.map((f) => ({
      id: createClipId('bin'),
      path: f.path,
      name: f.name,
      size: f.size,
      kind: 'video',
      duration: f.meta?.songLength,
      bpm: f.meta?.bpm,
      beatDuration: f.meta?.beatDuration,
      beatgridPos: f.meta?.beatgridPos,
    }));

    setMediaBin((prev) => {
      const existing = new Set(prev.map((i) => i.path.toLowerCase()));
      const fresh = added.filter((a) => !existing.has(a.path.toLowerCase()));
      return [...prev, ...fresh];
    });
    setActiveSourceBinId(added[0].id);
    setMonitorTab('source');
    showToast(`Added ${picked.length} video clip${picked.length > 1 ? 's' : ''} to Media Bin`);
  }, [showToast]);

  // Insert video clip onto timeline
  const insertVideoClip = useCallback(
    (args: {
      item: MediaBinItem;
      pos?: number;
      layer?: number;
      sourcepos?: number;
      sourcelen?: number;
      targetLength?: number;
      mode?: 'normal' | 'stretch';
    }) => {
      const rawPos = args.pos ?? playback.currentTime;
      const snappedPos = snapTime(rawPos, {
        snapDivision,
        beatDuration,
        phase,
      });
      const defaultBeatsLen = beatDuration > 0 ? beatDuration * 16 : 8;
      const length = args.targetLength ?? args.item.duration ?? defaultBeatsLen;
      const srcLen = args.sourcelen ?? length;
      const mode =
        args.mode ?? (Math.abs(srcLen - length) > 0.005 ? 'stretch' : 'normal');

      const newClip: VideoEditClip = {
        id: createClipId('vid'),
        layer: args.layer ?? 0,
        pos: snappedPos,
        length,
        source: args.item.path,
        sourcesize: args.item.size,
        sourcepos: args.sourcepos ?? 0,
        sourcelen: mode === 'stretch' ? srcLen : undefined,
        mode,
      };

      commitDoc((prev) => ({
        ...prev,
        videoClips: [...prev.videoClips, newClip].sort((a, b) => a.pos - b.pos),
      }));
      setSelection({ kind: 'video', id: newClip.id });
      showToast(`Inserted ${args.item.name} on V${newClip.layer + 1}`);
    },
    [playback.currentTime, snapDivision, beatDuration, phase, commitDoc, showToast]
  );

  // 1-Click Auto-Align Video Clip Audio Waveform to Base Remix Audio A1 (Per-Track Stem-Aware!)
  const handleAutoAlignVideoClip = useCallback(
    (clipId: string) => {
      const clip = doc.videoClips.find((c) => c.id === clipId);
      if (!clip) return;
      const clipWavePath = resolveStemPath(clip.source, getLayerStemMode(clip.layer ?? 0));
      const clipWave = waveformStore[clipWavePath] ?? waveformStore[clip.source];
      if (!baseWaveform || baseWaveform.peaks.length === 0 || !clipWave || clipWave.peaks.length === 0) {
        showToast('Both Base Audio and Video Clip waveforms must finish decoding first.');
        return;
      }

      const res = findBestWaveformAlignment({
        basePeaks: baseWaveform.peaks,
        clipPeaks: clipWave.peaks,
        peaksPerSec: baseWaveform.peaksPerSec,
        clipPos: clip.pos,
        clipLength: clip.length,
        clipSourcePos: clip.sourcepos,
        clipPlaybackRate: getClipPlaybackRate(clip),
        maxShiftSec: 5.0,
      });

      if (!res) {
        showToast('Could not find a clear audio match within ±5s — try nudging closer first.');
        return;
      }

      commitDoc((prev) => ({
        ...prev,
        videoClips: prev.videoClips.map((c) =>
          c.id === clipId ? { ...c, sourcepos: res.bestSourcePos } : c
        ),
      }));
      const ms = Math.round(res.shiftSec * 1000);
      const pct = Math.round(res.confidence * 100);
      showToast(`Aligned audio (${ms >= 0 ? '+' : ''}${ms}ms slip • ${pct}% match)`);
    },
    [
      doc.videoClips,
      baseWaveform,
      waveformStore,
      getLayerStemMode,
      resolveStemPath,
      commitDoc,
      showToast,
    ]
  );

  const handleNudgeVideoSourcePos = useCallback(
    (clipId: string, deltaSec: number) => {
      commitDoc((prev) => ({
        ...prev,
        videoClips: prev.videoClips.map((c) =>
          c.id === clipId
            ? { ...c, sourcepos: Math.max(0, c.sourcepos + deltaSec) }
            : c
        ),
      }));
    },
    [commitDoc]
  );

  // 2-Anchor Auto-Stretch Fit: locks Start & End waveforms to Base Audio A1 (Per-Track Stem-Aware!)
  const handleAutoStretchFitVideoClip = useCallback(
    (clipId: string) => {
      const clip = doc.videoClips.find((c) => c.id === clipId);
      if (!clip) return;
      const clipWavePath = resolveStemPath(clip.source, getLayerStemMode(clip.layer ?? 0));
      const clipWave = waveformStore[clipWavePath] ?? waveformStore[clip.source];
      if (
        !baseWaveform ||
        baseWaveform.peaks.length === 0 ||
        !clipWave ||
        clipWave.peaks.length === 0
      ) {
        showToast('Both Base Audio and Video Clip waveforms must finish decoding first.');
        return;
      }

      const res = findTwoAnchorStretchAlignment({
        basePeaks: baseWaveform.peaks,
        clipPeaks: clipWave.peaks,
        peaksPerSec: baseWaveform.peaksPerSec,
        clipPos: clip.pos,
        clipLength: clip.length,
        clipSourcePos: clip.sourcepos,
        initialRate: getClipPlaybackRate(clip),
        maxStartShiftSec: 4.5,
        maxEndDriftSec: 3.5,
      });

      if (!res) {
        showToast('Could not match both ends — try aligning Start or matching BPM first.');
        return;
      }

      commitDoc((prev) => ({
        ...prev,
        videoClips: prev.videoClips.map((c) =>
          c.id === clipId
            ? {
                ...c,
                sourcepos: res.bestSourcePos,
                sourcelen: res.bestSourceLen,
                mode: 'stretch',
              }
            : c
        ),
      }));

      const pct = Math.round(res.confidence * 100);
      showToast(
        `Auto-Stretch Fit: ${res.playbackRate.toFixed(3)}× speed (${pct}% match)`
      );
    },
    [
      doc.videoClips,
      baseWaveform,
      waveformStore,
      getLayerStemMode,
      resolveStemPath,
      commitDoc,
      showToast,
    ]
  );

  const handleApplyVideoSpeed = useCallback(
    (clipId: string, rate: number, anchor: 'timeline' | 'source') => {
      commitDoc(
        (prev) => ({
          ...prev,
          videoClips: prev.videoClips.map((c) =>
            c.id === clipId ? { ...c, ...applySpeedToVideoClip(c, rate, anchor) } : c
          ),
        }),
        `video-speed:${clipId}`
      );
    },
    [commitDoc]
  );

  // Insert Video FX Action POI (paired ON -> OFF) at playhead or explicit timestamp
  const handleAddVideoFx = useCallback(
    (presetId: VideoFxPresetId, beatsLength: number, atPos?: number) => {
      const pos = snapTime(atPos ?? playback.currentTime, {
        snapDivision,
        beatDuration,
        phase,
      });
      const length = beatDuration > 0 ? beatDuration * beatsLength : beatsLength * 0.5;
      const presetDef = getVideoFxPreset(presetId);
      const defaultSliders = getDefaultSlidersForPreset(presetId);
      const newFx: VideoFxActionClip = {
        id: createClipId('vfx'),
        preset: presetId,
        vdjName: presetDef.vdjName,
        label: presetDef.label,
        pos,
        length,
        syntax: 'video_fx_select',
        sliderValue: presetDef.defaultSlider,
        ...(defaultSliders ? { sliders: defaultSliders } : {}),
      };
      commitDoc((prev) => ({
        ...prev,
        videoFxClips: [...(prev.videoFxClips ?? []), newFx].sort((a, b) => a.pos - b.pos),
      }));
      setSelection({ kind: 'vfx', id: newFx.id });
      showToast(`Added ${presetDef.label} Action POI (${beatsLength} beats ON→OFF)`);
    },
    [playback.currentTime, snapDivision, beatDuration, phase, commitDoc, showToast]
  );

  const handleMoveResizeVideoFx = useCallback(
    (fxId: string, patch: Partial<VideoFxActionClip>, commitHistory: boolean) => {
      if (commitHistory) {
        commitDocDrag();
        return;
      }
      updateDocDrag((prev) => ({
        ...prev,
        videoFxClips: (prev.videoFxClips ?? []).map((f) =>
          f.id === fxId ? { ...f, ...patch } : f
        ),
      }));
    },
    [commitDocDrag, updateDocDrag]
  );

  const handleDuplicateVideoFxNext = useCallback(
    (fxId: string) => {
      const orig = (doc.videoFxClips ?? []).find((f) => f.id === fxId);
      if (!orig) return;
      const copy: VideoFxActionClip = {
        ...orig,
        id: createClipId('vfx'),
        pos: orig.pos + orig.length,
        ...(orig.sliders ? { sliders: { ...orig.sliders } } : {}),
      };
      commitDoc((prev) => ({
        ...prev,
        videoFxClips: [...(prev.videoFxClips ?? []), copy].sort((a, b) => a.pos - b.pos),
      }));
      setSelection({ kind: 'vfx', id: copy.id });
    },
    [doc.videoFxClips, commitDoc]
  );

  // Insert Track Cleaner audio edit at playhead
  const handleMuteLyricSpan = useCallback(
    (start: number, end: number, label: string) => {
      const pad = 0.04;
      const pos = Math.max(0, start - pad);
      const length = Math.max(0.18, end - start + pad * 2);
      const newEdit: AudioEditClip = {
        id: createClipId('aud'),
        kind: 'mutevocal',
        pos,
        length,
      };
      commitDoc((prev) => ({
        ...prev,
        audioEdits: [...prev.audioEdits, newEdit].sort((a, b) => a.pos - b.pos),
      }));
      setSelection({ kind: 'audio', id: newEdit.id });
      showToast(`Muted vocals on "${label}"`);
    },
    [commitDoc, showToast]
  );

  const handleMuteAllExplicitLyrics = useCallback(() => {
    if (!trackLyrics) return;
    const explicitWords = trackLyrics.words.filter((w) => w.explicit);
    if (explicitWords.length === 0) {
      showToast('No explicit words detected in these lyrics.');
      return;
    }
    const pad = 0.04;
    const newEdits: AudioEditClip[] = [];
    for (const w of explicitWords) {
      const pos = Math.max(0, w.start - pad);
      const length = Math.max(0.18, w.end - w.start + pad * 2);
      // Skip if an existing mutevocal edit already covers this word
      const alreadyCovered = doc.audioEdits.some(
        (e) =>
          e.kind === 'mutevocal' &&
          e.pos <= w.start + 0.02 &&
          e.pos + e.length >= w.end - 0.02
      );
      if (alreadyCovered) continue;
      // Merge with immediately adjacent explicit word if within 0.15s
      const prev = newEdits[newEdits.length - 1];
      if (prev && pos <= prev.pos + prev.length + 0.15) {
        prev.length = Math.max(prev.length, pos + length - prev.pos);
      } else {
        newEdits.push({
          id: createClipId('aud'),
          kind: 'mutevocal',
          pos,
          length,
        });
      }
    }
    if (newEdits.length === 0) {
      showToast('All explicit words are already muted.');
      return;
    }
    commitDoc((prev) => ({
      ...prev,
      audioEdits: [...prev.audioEdits, ...newEdits].sort((a, b) => a.pos - b.pos),
    }));
    showToast(`Added ${newEdits.length} vocal censor edits from VirtualDJ lyrics`);
  }, [trackLyrics, doc.audioEdits, commitDoc, showToast]);

  const handleAddAudioEdit = useCallback(
    (kind: AudioEditKind, beatsLength: number, atPos?: number) => {
      const pos = snapTime(atPos ?? playback.currentTime, {
        snapDivision,
        beatDuration,
        phase,
      });
      const length = beatDuration > 0 ? beatDuration * beatsLength : beatsLength * 0.5;
      const newEdit: AudioEditClip = {
        id: createClipId('aud'),
        kind,
        pos,
        length,
        ...(kind === 'loop' ? { loop: 2 } : {}),
      };
      commitDoc((prev) => ({
        ...prev,
        audioEdits: [...prev.audioEdits, newEdit].sort((a, b) => a.pos - b.pos),
      }));
      setSelection({ kind: 'audio', id: newEdit.id });
      showToast(`Added <${kind}> edit (${beatsLength} beats)`);
    },
    [playback.currentTime, snapDivision, beatDuration, phase, commitDoc, showToast]
  );

  // Live ripple edit updates (replaces videoClips array from drag snapshot, single undo commit on mouseUp)
  const handleReplaceVideoClips = useCallback(
    (nextClips: VideoEditClip[], commitHistory: boolean) => {
      if (commitHistory) {
        commitDocDrag();
        return;
      }
      updateDocDrag((prev) => ({
        ...prev,
        videoClips: nextClips,
      }));
    },
    [commitDocDrag, updateDocDrag]
  );

  // Live drag/trim/slip updates (batched undo commit on mouseUp)
  const handleMoveResizeVideo = useCallback(
    (clipId: string, patch: Partial<VideoEditClip>, commitHistory: boolean) => {
      if (commitHistory) {
        commitDocDrag();
        return;
      }
      updateDocDrag((prev) => ({
        ...prev,
        videoClips: prev.videoClips.map((c) =>
          c.id === clipId ? { ...c, ...patch } : c
        ),
      }));
    },
    [commitDocDrag, updateDocDrag]
  );

  const handleMoveResizeAudio = useCallback(
    (editId: string, patch: Partial<AudioEditClip>, commitHistory: boolean) => {
      if (commitHistory) {
        commitDocDrag();
        return;
      }
      updateDocDrag((prev) => ({
        ...prev,
        audioEdits: prev.audioEdits.map((e) =>
          e.id === editId ? { ...e, ...patch } : e
        ),
      }));
    },
    [commitDocDrag, updateDocDrag]
  );

  // Split operations
  const handleSplitVideoAt = useCallback(
    (clipId: string, splitPos: number) => {
      const target = doc.videoClips.find((c) => c.id === clipId);
      if (!target) return;
      const parts = splitVideoClipAt(target, splitPos);
      if (!parts) return;
      commitDoc((prev) => ({
        ...prev,
        videoClips: prev.videoClips
          .flatMap((c) => (c.id === clipId ? parts : [c]))
          .sort((a, b) => a.pos - b.pos),
      }));
      setSelection({ kind: 'video', id: parts[1].id });
      showToast('Split video clip');
    },
    [doc.videoClips, commitDoc, showToast]
  );

  const handleSplitAudioAt = useCallback(
    (editId: string, splitPos: number) => {
      const target = doc.audioEdits.find((e) => e.id === editId);
      if (!target) return;
      const parts = splitAudioEditAt(target, splitPos);
      if (!parts) return;
      commitDoc((prev) => ({
        ...prev,
        audioEdits: prev.audioEdits
          .flatMap((e) => (e.id === editId ? parts : [e]))
          .sort((a, b) => a.pos - b.pos),
      }));
      setSelection({ kind: 'audio', id: parts[1].id });
      showToast('Split Track Cleaner edit');
    },
    [doc.audioEdits, commitDoc, showToast]
  );

  // Timeline Lyrics editing handlers (undoable via doc.lyrics + saved to sidecar .lrc)
  const handleMoveResizeLyric = useCallback(
    (
      lineId: string,
      patch: { moveStart?: number; start?: number; end?: number },
      commitHistory: boolean
    ) => {
      if (commitHistory) {
        commitDocDrag();
        return;
      }
      updateDocDrag((prev) => {
        if (!prev.lyrics) return prev;
        const nextLines = prev.lyrics.lines.map((line) => {
          if (line.id !== lineId) return line;
          if (patch.moveStart !== undefined) {
            return moveLyricLine(line, patch.moveStart);
          }
          return resizeLyricLine(
            line,
            patch.start ?? line.start,
            patch.end ?? line.end
          );
        });
        return {
          ...prev,
          lyrics: rebuildLyricsData(prev.lyrics, nextLines),
          lyricsEdited: true,
        };
      });
    },
    [commitDocDrag, updateDocDrag]
  );

  const handleUpdateLyricLine = useCallback(
    (lineId: string, patch: { text?: string; start?: number; end?: number; moveStart?: number }) => {
      commitDoc((prev) => {
        if (!prev.lyrics) return prev;
        const nextLines = prev.lyrics.lines.map((line) => {
          if (line.id !== lineId) return line;
          let updated = line;
          if (patch.moveStart !== undefined) {
            updated = moveLyricLine(updated, patch.moveStart);
          } else if (patch.start !== undefined || patch.end !== undefined) {
            updated = resizeLyricLine(
              updated,
              patch.start ?? updated.start,
              patch.end ?? updated.end
            );
          }
          if (patch.text !== undefined) {
            updated = updateLyricLineText(updated, patch.text);
          }
          return updated;
        });
        return {
          ...prev,
          lyrics: rebuildLyricsData(prev.lyrics, nextLines),
          lyricsEdited: true,
        };
      });
    },
    [commitDoc]
  );

  const handleUpdateLyricWord = useCallback(
    (
      lineId: string,
      wordId: string,
      patch: Partial<Pick<LyricWord, 'text' | 'start' | 'end'>>
    ) => {
      commitDoc((prev) => {
        if (!prev.lyrics) return prev;
        const nextLines = prev.lyrics.lines.map((line) =>
          line.id === lineId ? updateLyricWord(line, wordId, patch) : line
        );
        return {
          ...prev,
          lyrics: rebuildLyricsData(prev.lyrics, nextLines),
          lyricsEdited: true,
        };
      });
    },
    [commitDoc]
  );

  const handleAddLyricLine = useCallback(
    (atPos?: number, initialText = 'New lyric line'): string => {
      const start = Math.max(
        0,
        snapTime(atPos ?? playback.currentTime, {
          snapDivision,
          beatDuration,
          phase,
          maxDuration: sourceDuration > 0 ? sourceDuration : undefined,
        })
      );
      const defaultDur = beatDuration > 0 ? Math.max(1.0, beatDuration * 4) : 2.5;
      const newId = createClipId('lyr');
      const newLine = createLyricLine(start, defaultDur, initialText, newId);
      commitDoc((prev) => ({
        ...prev,
        lyrics: rebuildLyricsData(prev.lyrics, [...(prev.lyrics?.lines ?? []), newLine]),
        lyricsEdited: true,
      }));
      setSelection({ kind: 'lyric', id: newId });
      showToast(`Added lyric line at ${formatTimecode(start)}`);
      return newId;
    },
    [playback.currentTime, snapDivision, beatDuration, phase, sourceDuration, commitDoc, showToast]
  );

  const handleMoveResizeLyricWord = useCallback(
    (
      lineId: string,
      wordId: string,
      patch: { moveStart?: number; ripple?: boolean; start?: number; end?: number },
      commitHistory: boolean
    ) => {
      if (commitHistory) {
        commitDocDrag();
        return;
      }
      updateDocDrag((prev) => {
        if (!prev.lyrics) return prev;
        const nextLines = prev.lyrics.lines.map((line) => {
          if (line.id !== lineId) return line;
          if (patch.moveStart !== undefined) {
            return moveLyricWord(line, wordId, patch.moveStart, { ripple: patch.ripple });
          }
          const origW = line.words.find((w) => w.id === wordId);
          if (!origW) return line;
          return resizeLyricWord(line, wordId, patch.start ?? origW.start, patch.end ?? origW.end);
        });
        return {
          ...prev,
          lyrics: rebuildLyricsData(prev.lyrics, nextLines),
          lyricsEdited: true,
        };
      });
    },
    [commitDocDrag, updateDocDrag]
  );

  const handleDeleteLyricWord = useCallback(
    (lineId: string, wordId: string) => {
      commitDoc((prev) => {
        if (!prev.lyrics) return prev;
        const nextLines: LyricLine[] = [];
        for (const line of prev.lyrics.lines) {
          if (line.id !== lineId) {
            nextLines.push(line);
            continue;
          }
          const updated = deleteLyricWord(line, wordId);
          if (updated) nextLines.push(updated);
        }
        return {
          ...prev,
          lyrics: rebuildLyricsData(prev.lyrics, nextLines),
          lyricsEdited: true,
        };
      });
      selectSingle({ kind: 'lyric', id: lineId });
      showToast('Deleted lyric word');
    },
    [commitDoc, selectSingle, showToast]
  );

  const handleSplitLyricAt = useCallback(
    (lineId: string, splitPos: number) => {
      const target = doc.lyrics?.lines.find((l) => l.id === lineId);
      if (!target) return;
      const parts = splitLyricLineAt(target, splitPos, createClipId('lyr'));
      if (!parts) return;
      commitDoc((prev) => {
        if (!prev.lyrics) return prev;
        const nextLines = prev.lyrics.lines.flatMap((l) => (l.id === lineId ? parts : [l]));
        return {
          ...prev,
          lyrics: rebuildLyricsData(prev.lyrics, nextLines),
          lyricsEdited: true,
        };
      });
      selectSingle({ kind: 'lyric', id: parts[1].id });
      showToast('Split lyric line');
    },
    [doc.lyrics, commitDoc, selectSingle, showToast]
  );

  const handleSplitLyricAtWord = useCallback(
    (lineId: string, wordIndex: number) => {
      const target = doc.lyrics?.lines.find((l) => l.id === lineId);
      if (!target) return;
      const parts = splitLyricLineAtWord(target, wordIndex, createClipId('lyr'));
      if (!parts) return;
      commitDoc((prev) => {
        if (!prev.lyrics) return prev;
        const nextLines = prev.lyrics.lines.flatMap((l) => (l.id === lineId ? parts : [l]));
        return {
          ...prev,
          lyrics: rebuildLyricsData(prev.lyrics, nextLines),
          lyricsEdited: true,
        };
      });
      selectSingle({ kind: 'lyric', id: parts[1].id });
      showToast(`Split sentence before "${parts[1].words[0]?.text ?? 'word'}"`);
    },
    [doc.lyrics, commitDoc, selectSingle, showToast]
  );

  const handleExplodeLyricLine = useCallback(
    (lineId: string) => {
      const target = doc.lyrics?.lines.find((l) => l.id === lineId);
      if (!target || target.words.length < 2) return;
      const pieces = explodeLyricLineToWords(target, () => createClipId('lyr'));
      commitDoc((prev) => {
        if (!prev.lyrics) return prev;
        const nextLines = prev.lyrics.lines.flatMap((l) => (l.id === lineId ? pieces : [l]));
        return {
          ...prev,
          lyrics: rebuildLyricsData(prev.lyrics, nextLines),
          lyricsEdited: true,
        };
      });
      selectSingle({ kind: 'lyric', id: pieces[0].id });
      showToast(`Exploded sentence into ${pieces.length} word clips`);
    },
    [doc.lyrics, commitDoc, selectSingle, showToast]
  );

  const handleMergeLyricWithNext = useCallback(
    (lineId: string) => {
      if (!doc.lyrics) return;
      const sorted = [...doc.lyrics.lines].sort((a, b) => a.start - b.start);
      const idx = sorted.findIndex((l) => l.id === lineId);
      if (idx < 0 || idx >= sorted.length - 1) return;
      const first = sorted[idx];
      const second = sorted[idx + 1];
      const merged = mergeLyricLines(first, second);
      commitDoc((prev) => {
        if (!prev.lyrics) return prev;
        const nextLines = prev.lyrics.lines
          .filter((l) => l.id !== second.id)
          .map((l) => (l.id === first.id ? merged : l));
        return {
          ...prev,
          lyrics: rebuildLyricsData(prev.lyrics, nextLines),
          lyricsEdited: true,
        };
      });
      selectSingle({ kind: 'lyric', id: merged.id });
      showToast('Merged with next lyric line');
    },
    [doc.lyrics, commitDoc, selectSingle, showToast]
  );

  const handleMergeSelectedLyrics = useCallback(() => {
    if (!doc.lyrics) return;
    const selectedIds = new Set(
      multiSelection
        .filter((m): m is Extract<SelectionItem, { kind: 'lyric' }> => m.kind === 'lyric' && !m.wordId)
        .map((m) => m.id)
    );
    if (selectedIds.size < 2) return;
    const linesToMerge = [...doc.lyrics.lines]
      .filter((l) => selectedIds.has(l.id))
      .sort((a, b) => a.start - b.start);
    if (linesToMerge.length < 2) return;
    let merged = linesToMerge[0];
    for (let i = 1; i < linesToMerge.length; i++) {
      merged = mergeLyricLines(merged, linesToMerge[i]);
    }
    const dropIds = new Set(linesToMerge.slice(1).map((l) => l.id));
    commitDoc((prev) => {
      if (!prev.lyrics) return prev;
      const nextLines = prev.lyrics.lines
        .filter((l) => !dropIds.has(l.id))
        .map((l) => (l.id === merged.id ? merged : l));
      return {
        ...prev,
        lyrics: rebuildLyricsData(prev.lyrics, nextLines),
        lyricsEdited: true,
      };
    });
    selectSingle({ kind: 'lyric', id: merged.id });
    showToast(`Merged ${linesToMerge.length} lyric sentences`);
  }, [doc.lyrics, multiSelection, commitDoc, selectSingle, showToast]);

  const handleRedistributeLyricWords = useCallback(
    (lineId: string) => {
      commitDoc((prev) => {
        if (!prev.lyrics) return prev;
        const nextLines = prev.lyrics.lines.map((l) =>
          l.id === lineId ? redistributeLineWords(l) : l
        );
        return {
          ...prev,
          lyrics: rebuildLyricsData(prev.lyrics, nextLines),
          lyricsEdited: true,
        };
      });
      showToast('Evenly redistributed word timing');
    },
    [commitDoc, showToast]
  );

  const handleStartTapSync = useCallback(
    (lineId: string) => {
      if (!doc.lyrics) return;
      const line = doc.lyrics.lines.find((l) => l.id === lineId);
      if (!line || line.words.length === 0) return;
      const origLyrics: TrackLyricsData = {
        ...doc.lyrics,
        lines: doc.lyrics.lines.map((l) => ({
          ...l,
          words: l.words.map((w) => ({ ...w })),
        })),
        words: doc.lyrics.words.map((w) => ({ ...w })),
      };
      setTapSyncState({
        lineId,
        wordIndex: 0,
        origLyrics,
        origLyricsEdited: Boolean(doc.lyricsEdited),
      });
      selectSingle({ kind: 'lyric', id: lineId, wordId: line.words[0].id });
      playback.seek(Math.max(0, line.start - 0.5));
      if (!playback.isPlaying) {
        void playback.play();
      }
      showToast('Tap-Sync armed: press T on each word (Esc to cancel)');
    },
    [doc.lyrics, doc.lyricsEdited, playback, selectSingle, showToast]
  );

  const handleTapSyncStamp = useCallback(() => {
    if (!tapSyncState || !doc.lyrics) return;
    const line = doc.lyrics.lines.find((l) => l.id === tapSyncState.lineId);
    if (!line || tapSyncState.wordIndex >= line.words.length) {
      commitDocDrag();
      setTapSyncState(null);
      return;
    }
    const stampTime = playback.currentTime;
    const curIdx = tapSyncState.wordIndex;
    updateDocDrag((prev) => {
      if (!prev.lyrics) return prev;
      const nextLines = prev.lyrics.lines.map((l) =>
        l.id === tapSyncState.lineId ? stampLyricWordTap(l, curIdx, stampTime) : l
      );
      return {
        ...prev,
        lyrics: rebuildLyricsData(prev.lyrics, nextLines),
        lyricsEdited: true,
      };
    });
    const nextIdx = curIdx + 1;
    if (nextIdx < line.words.length) {
      setTapSyncState((prev) => (prev ? { ...prev, wordIndex: nextIdx } : null));
      selectSingle({ kind: 'lyric', id: line.id, wordId: line.words[nextIdx].id });
    } else {
      commitDocDrag();
      setTapSyncState(null);
      showToast(`Tap-Synced ${line.words.length} words!`);
    }
  }, [tapSyncState, doc.lyrics, playback.currentTime, updateDocDrag, commitDocDrag, selectSingle, showToast]);

  const handleFinishTapSync = useCallback(
    (commit: boolean) => {
      if (!tapSyncState) return;
      if (commit) {
        commitDocDrag();
        showToast('Saved Tap-Sync timings');
      } else {
        const { origLyrics, origLyricsEdited } = tapSyncState;
        dispatchHistory({
          type: 'REPLACE_SILENT',
          updater: (prev) => ({
            ...prev,
            lyrics: origLyrics,
            lyricsEdited: origLyricsEdited,
          }),
        });
        showToast('Canceled Tap-Sync');
      }
      setTapSyncState(null);
    },
    [tapSyncState, commitDocDrag, showToast]
  );

  const applyMultiMoveToDoc = useCallback(
    (
      prev: VdjEditDocument,
      items: SelectionItem[],
      deltaSec: number,
      snapSource: {
        videoClips: VideoEditClip[];
        videoFxClips: VideoFxActionClip[];
        audioEdits: AudioEditClip[];
        songMaps: SongMapMarker[];
        automixPois: AutomixPoiMarker[];
        lyrics: TrackLyricsData | null;
      }
    ): VdjEditDocument => {
      const videoIds = new Set<string>();
      const vfxIds = new Set<string>();
      const audioIds = new Set<string>();
      const songMapIds = new Set<string>();
      const automixIds = new Set<string>();
      const wholeLyricIds = new Set<string>();
      const wordIdsByLine = new Map<string, Set<string>>();

      for (const item of items) {
        if (item.kind === 'video') videoIds.add(item.id);
        else if (item.kind === 'vfx') vfxIds.add(item.id);
        else if (item.kind === 'audio') audioIds.add(item.id);
        else if (item.kind === 'songmap') songMapIds.add(item.id);
        else if (item.kind === 'automix') automixIds.add(item.id);
        else if (item.kind === 'lyric') {
          if (item.wordId) {
            let bucket = wordIdsByLine.get(item.id);
            if (!bucket) {
              bucket = new Set<string>();
              wordIdsByLine.set(item.id, bucket);
            }
            bucket.add(item.wordId);
          } else {
            wholeLyricIds.add(item.id);
          }
        }
      }

      const maxPos = sourceDuration > 0 ? sourceDuration : Infinity;
      const nextVideoClips =
        videoIds.size > 0
          ? snapSource.videoClips.map((c) =>
              videoIds.has(c.id) ? { ...c, pos: Math.max(0, Number((c.pos + deltaSec).toFixed(3))) } : c
            )
          : prev.videoClips;
      const nextVfxClips =
        vfxIds.size > 0
          ? snapSource.videoFxClips.map((f) =>
              vfxIds.has(f.id) ? { ...f, pos: Math.max(0, Number((f.pos + deltaSec).toFixed(3))) } : f
            )
          : prev.videoFxClips;
      const nextAudioEdits =
        audioIds.size > 0
          ? snapSource.audioEdits.map((a) =>
              audioIds.has(a.id) ? { ...a, pos: Math.max(0, Number((a.pos + deltaSec).toFixed(3))) } : a
            )
          : prev.audioEdits;
      const nextSongMaps =
        songMapIds.size > 0
          ? snapSource.songMaps.map((p) =>
              songMapIds.has(p.id)
                ? { ...p, pos: Math.min(maxPos, Math.max(0, Number((p.pos + deltaSec).toFixed(3)))) }
                : p
            )
          : prev.songMaps;
      const nextAutomix =
        automixIds.size > 0
          ? snapSource.automixPois.map((a) =>
              automixIds.has(a.id)
                ? { ...a, pos: Math.min(maxPos, Math.max(0, Number((a.pos + deltaSec).toFixed(3)))) }
                : a
            )
          : prev.automixPois;

      let nextLyrics = prev.lyrics;
      let nextLyricsEdited = prev.lyricsEdited;
      if ((wholeLyricIds.size > 0 || wordIdsByLine.size > 0) && snapSource.lyrics) {
        const nextLines = snapSource.lyrics.lines.map((line) => {
          if (wholeLyricIds.has(line.id)) {
            return moveLyricLine(line, Math.max(0, line.start + deltaSec));
          }
          const wIds = wordIdsByLine.get(line.id);
          if (wIds && wIds.size > 0) {
            return moveLyricWordsGroup(line, wIds, deltaSec);
          }
          return line;
        });
        nextLyrics = rebuildLyricsData(snapSource.lyrics, nextLines);
        nextLyricsEdited = true;
      }

      return {
        ...prev,
        videoClips: nextVideoClips,
        videoFxClips: nextVfxClips,
        audioEdits: nextAudioEdits,
        songMaps: nextSongMaps,
        automixPois: nextAutomix,
        lyrics: nextLyrics,
        lyricsEdited: nextLyricsEdited,
      };
    },
    [sourceDuration]
  );

  const handleMultiMove = useCallback(
    (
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
    ) => {
      if (commitHistory) {
        commitDocDrag();
        return;
      }
      updateDocDrag((prev) => applyMultiMoveToDoc(prev, items, deltaSec, origSnapshot));
    },
    [applyMultiMoveToDoc, commitDocDrag, updateDocDrag]
  );

  const handleNudgeMultiSelection = useCallback(
    (deltaSec: number) => {
      if (multiSelection.length === 0 || Math.abs(deltaSec) < 0.0005) return;
      commitDoc((prev) =>
        applyMultiMoveToDoc(prev, multiSelection, deltaSec, {
          videoClips: prev.videoClips,
          videoFxClips: prev.videoFxClips ?? [],
          audioEdits: prev.audioEdits,
          songMaps: prev.songMaps ?? [],
          automixPois: prev.automixPois ?? [],
          lyrics: prev.lyrics ?? null,
        })
      );
    },
    [multiSelection, applyMultiMoveToDoc, commitDoc]
  );

  const handleShiftAllLyrics = useCallback(
    (deltaSec: number) => {
      if (!doc.lyrics || doc.lyrics.lines.length === 0 || Math.abs(deltaSec) < 0.0005) return;
      commitDoc((prev) => {
        if (!prev.lyrics) return prev;
        return {
          ...prev,
          lyrics: shiftAllLyrics(prev.lyrics, deltaSec),
          lyricsEdited: true,
        };
      });
      const sign = deltaSec > 0 ? '+' : '';
      showToast(`Shifted all ${doc.lyrics.lines.length} lyric lines by ${sign}${deltaSec.toFixed(2)}s`);
    },
    [doc.lyrics, commitDoc, showToast]
  );

  const handleApplyAcquiredLyrics = useCallback(
    (
      rawText: string,
      source: 'online' | 'ai-whisper',
      label: string,
      targetFilePath?: string
    ) => {
      if (
        targetFilePath &&
        docSourceRef.current &&
        targetFilePath.toLowerCase() !== docSourceRef.current.toLowerCase()
      ) {
        showToast('Ignored lyrics result for a previously closed song.');
        return;
      }
      const parsed = parseVdjLyricsText(rawText);
      if (parsed.lines.length === 0) {
        showToast('No timed lyric lines were found.');
        return;
      }
      commitDoc((prev) => ({
        ...prev,
        lyrics: {
          source,
          audioSig: prev.meta.audioSig ?? prev.lyrics?.audioSig,
          dbPath: prev.lyrics?.dbPath,
          words: parsed.words,
          lines: parsed.lines,
        },
        lyricsEdited: true,
      }));
      setMonitorTab('lyrics');
      showToast(label);
    },
    [commitDoc, showToast]
  );

  const handleApplyPlainLyrics = useCallback(
    (plainText: string, label: string, targetFilePath?: string) => {
      if (
        targetFilePath &&
        docSourceRef.current &&
        targetFilePath.toLowerCase() !== docSourceRef.current.toLowerCase()
      ) {
        showToast('Ignored lyrics result for a previously closed song.');
        return;
      }
      const data = parsePlainLyricsToLines(plainText, sourceDuration);
      if (data.lines.length === 0) {
        showToast('No lyric lines found.');
        return;
      }
      commitDoc((prev) => ({
        ...prev,
        lyrics: {
          ...data,
          audioSig: prev.meta.audioSig ?? prev.lyrics?.audioSig,
          dbPath: prev.lyrics?.dbPath,
        },
        lyricsEdited: true,
      }));
      setMonitorTab('lyrics');
      showToast(`${label} — drag lines or use Align 1st Line to fine-tune timing`);
    },
    [sourceDuration, commitDoc, showToast]
  );

  const handleAlignFirstLyricToPlayhead = useCallback(() => {
    if (!doc.lyrics || doc.lyrics.lines.length === 0) return;
    const targetTime = playback.currentTime;
    commitDoc((prev) => {
      if (!prev.lyrics) return prev;
      return {
        ...prev,
        lyrics: alignFirstLyricLineToTime(prev.lyrics, targetTime),
        lyricsEdited: true,
      };
    });
    showToast(`Aligned first lyric line to ${formatTimecode(targetTime)}`);
  }, [doc.lyrics, playback.currentTime, commitDoc, showToast]);

  const handleSplitAtPlayhead = useCallback(() => {
    const t = playback.currentTime;
    let didSplit = false;
    commitDoc((prev) => {
      const nextVideos = prev.videoClips.flatMap((c) => {
        if (t > c.pos + 0.05 && t < c.pos + c.length - 0.05) {
          const parts = splitVideoClipAt(c, t);
          if (parts) {
            didSplit = true;
            return parts;
          }
        }
        return [c];
      });
      const nextAudio = prev.audioEdits.flatMap((e) => {
        if (t > e.pos + 0.05 && t < e.pos + e.length - 0.05) {
          const parts = splitAudioEditAt(e, t);
          if (parts) {
            didSplit = true;
            return parts;
          }
        }
        return [e];
      });
      let nextLyrics = prev.lyrics;
      let nextLyricsEdited = prev.lyricsEdited;
      if (selection?.kind === 'lyric' && prev.lyrics) {
        const nextLines = prev.lyrics.lines.flatMap((l) => {
          if (l.id === selection.id && t > l.start + 0.05 && t < l.end - 0.05) {
            const parts = splitLyricLineAt(l, t, createClipId('lyr'));
            if (parts) {
              didSplit = true;
              nextLyricsEdited = true;
              return parts;
            }
          }
          return [l];
        });
        nextLyrics = rebuildLyricsData(prev.lyrics, nextLines);
      }
      return {
        ...prev,
        videoClips: nextVideos.sort((a, b) => a.pos - b.pos),
        audioEdits: nextAudio.sort((a, b) => a.pos - b.pos),
        lyrics: nextLyrics,
        lyricsEdited: nextLyricsEdited,
      };
    });
    if (didSplit) showToast('Split clip at playhead');
  }, [playback.currentTime, selection, commitDoc, showToast]);

  const handleDeleteTarget = useCallback(
    (target: NonNullable<SelectionTarget>, forceRipple = false, silent = false) => {
      if (target.kind === 'video') {
        if (forceRipple || tool === 'ripple') {
          const res = applyRippleDelete(doc.videoClips, target.id);
          commitDoc((prev) => ({
            ...prev,
            videoClips: applyRippleDelete(prev.videoClips, target.id).clips,
          }));
          setSelection((prev) => (prev?.kind === 'video' && prev.id === target.id ? null : prev));
          if (!silent) {
            showToast(
              res.shiftedCount > 0
                ? `Ripple deleted clip (closed ${res.closedGap.toFixed(2)}s gap across ${res.shiftedCount} clip${res.shiftedCount === 1 ? '' : 's'})`
                : 'Deleted video clip'
            );
          }
          return;
        }
        commitDoc((prev) => ({
          ...prev,
          videoClips: prev.videoClips.filter((c) => c.id !== target.id),
        }));
      } else if (target.kind === 'vfx') {
        commitDoc((prev) => ({
          ...prev,
          videoFxClips: (prev.videoFxClips ?? []).filter((f) => f.id !== target.id),
        }));
      } else if (target.kind === 'songmap') {
        commitDoc((prev) => ({
          ...prev,
          songMaps: (prev.songMaps ?? []).filter((p) => p.id !== target.id),
        }));
      } else if (target.kind === 'automix') {
        commitDoc((prev) => ({
          ...prev,
          automixPois: (prev.automixPois ?? []).filter((a) => a.id !== target.id),
        }));
      } else if (target.kind === 'lyric') {
        commitDoc((prev) => {
          if (!prev.lyrics) return prev;
          if (target.wordId) {
            const nextLines: LyricLine[] = [];
            for (const line of prev.lyrics.lines) {
              if (line.id !== target.id) {
                nextLines.push(line);
                continue;
              }
              const updated = deleteLyricWord(line, target.wordId);
              if (updated) nextLines.push(updated);
            }
            return {
              ...prev,
              lyrics: rebuildLyricsData(prev.lyrics, nextLines),
              lyricsEdited: true,
            };
          }
          const remaining = prev.lyrics.lines.filter((l) => l.id !== target.id);
          return {
            ...prev,
            lyrics: rebuildLyricsData(prev.lyrics, remaining),
            lyricsEdited: true,
          };
        });
      } else {
        commitDoc((prev) => ({
          ...prev,
          audioEdits: prev.audioEdits.filter((e) => e.id !== target.id),
        }));
      }
      const delKey = selectionItemKey(target);
      setSelection((prev) => (prev && selectionItemKey(prev) === delKey ? null : prev));
      setMultiSelection((prev) => prev.filter((item) => selectionItemKey(item) !== delKey));
    },
    [tool, doc.videoClips, commitDoc, showToast]
  );

  const handleDeleteMultiSelection = useCallback(() => {
    if (multiSelection.length === 0) return;
    const videoIds = new Set<string>();
    const vfxIds = new Set<string>();
    const audioIds = new Set<string>();
    const songMapIds = new Set<string>();
    const automixIds = new Set<string>();
    const wholeLyricIds = new Set<string>();
    const wordIdsByLine = new Map<string, Set<string>>();

    for (const item of multiSelection) {
      if (item.kind === 'video') videoIds.add(item.id);
      else if (item.kind === 'vfx') vfxIds.add(item.id);
      else if (item.kind === 'audio') audioIds.add(item.id);
      else if (item.kind === 'songmap') songMapIds.add(item.id);
      else if (item.kind === 'automix') automixIds.add(item.id);
      else if (item.kind === 'lyric') {
        if (item.wordId) {
          let bucket = wordIdsByLine.get(item.id);
          if (!bucket) {
            bucket = new Set<string>();
            wordIdsByLine.set(item.id, bucket);
          }
          bucket.add(item.wordId);
        } else {
          wholeLyricIds.add(item.id);
        }
      }
    }

    const deletedCount = multiSelection.length;
    commitDoc((prev) => {
      let nextLyrics = prev.lyrics;
      let nextLyricsEdited = prev.lyricsEdited;
      if ((wholeLyricIds.size > 0 || wordIdsByLine.size > 0) && prev.lyrics) {
        const nextLines: LyricLine[] = [];
        for (const line of prev.lyrics.lines) {
          if (wholeLyricIds.has(line.id)) continue;
          const wIds = wordIdsByLine.get(line.id);
          if (wIds && wIds.size > 0) {
            let cur: LyricLine | null = line;
            for (const wid of wIds) {
              if (!cur) break;
              cur = deleteLyricWord(cur, wid);
            }
            if (cur) nextLines.push(cur);
          } else {
            nextLines.push(line);
          }
        }
        nextLyrics = rebuildLyricsData(prev.lyrics, nextLines);
        nextLyricsEdited = true;
      }

      return {
        ...prev,
        videoClips: videoIds.size > 0 ? prev.videoClips.filter((c) => !videoIds.has(c.id)) : prev.videoClips,
        videoFxClips:
          vfxIds.size > 0
            ? (prev.videoFxClips ?? []).filter((f) => !vfxIds.has(f.id))
            : prev.videoFxClips,
        audioEdits:
          audioIds.size > 0 ? prev.audioEdits.filter((a) => !audioIds.has(a.id)) : prev.audioEdits,
        songMaps:
          songMapIds.size > 0
            ? (prev.songMaps ?? []).filter((p) => !songMapIds.has(p.id))
            : prev.songMaps,
        automixPois:
          automixIds.size > 0
            ? (prev.automixPois ?? []).filter((a) => !automixIds.has(a.id))
            : prev.automixPois,
        lyrics: nextLyrics,
        lyricsEdited: nextLyricsEdited,
      };
    });
    selectSingle(null);
    showToast(`Deleted ${deletedCount} selected items`);
  }, [multiSelection, commitDoc, selectSingle, showToast]);

  const handleDeleteSelection = useCallback(
    (forceRipple = false) => {
      if (multiSelection.length > 1) {
        handleDeleteMultiSelection();
        return;
      }
      if (!selection) return;
      handleDeleteTarget(selection, forceRipple);
    },
    [multiSelection.length, handleDeleteMultiSelection, selection, handleDeleteTarget]
  );

  // Timeline Clipboard: Copy, Cut, Paste, Duplicate (Video, Video FX, Track Cleaner Audio, Song Maps)
  const buildClipboardFromTarget = useCallback(
    (target: NonNullable<SelectionTarget>): { item: TimelineClipboardItem; label: string } | null => {
      if (target.kind === 'video') {
        const clip = doc.videoClips.find((c) => c.id === target.id);
        if (!clip) return null;
        const name = clip.source.split(/[\\/]/).pop() ?? 'Video Clip';
        return {
          item: { kind: 'video', clip: { ...clip } },
          label: `video clip "${name}"`,
        };
      }
      if (target.kind === 'vfx') {
        const clip = (doc.videoFxClips ?? []).find((f) => f.id === target.id);
        if (!clip) return null;
        return {
          item: {
            kind: 'vfx',
            clip: {
              ...clip,
              ...(clip.sliders ? { sliders: { ...clip.sliders } } : {}),
            },
          },
          label: `${clip.label} FX`,
        };
      }
      if (target.kind === 'audio') {
        const clip = doc.audioEdits.find((e) => e.id === target.id);
        if (!clip) return null;
        return {
          item: { kind: 'audio', clip: { ...clip } },
          label: `<${clip.kind}> audio edit`,
        };
      }
      if (target.kind === 'songmap') {
        const clip = (doc.songMaps ?? []).find((p) => p.id === target.id);
        if (!clip) return null;
        return {
          item: { kind: 'songmap', clip: { ...clip } },
          label: `"${clip.name}" section`,
        };
      }
      if (target.kind === 'automix') {
        const clip = (doc.automixPois ?? []).find((a) => a.id === target.id);
        if (!clip) return null;
        return {
          item: { kind: 'automix', clip: { ...clip } },
          label: `${getAutomixPointDef(clip.point).label} automix POI`,
        };
      }
      const clip = doc.lyrics?.lines.find((l) => l.id === target.id);
      if (!clip) return null;
      return {
        item: {
          kind: 'lyric',
          clip: { ...clip, words: clip.words.map((w) => ({ ...w })) },
        },
        label: `lyric "${clip.text.slice(0, 22)}"`,
      };
    },
    [doc.videoClips, doc.videoFxClips, doc.audioEdits, doc.songMaps, doc.automixPois, doc.lyrics]
  );

  const handleCopyClip = useCallback(
    (target?: SelectionTarget) => {
      const resolved = target ?? selection;
      if (!resolved) return;
      const built = buildClipboardFromTarget(resolved);
      if (!built) return;
      setClipboard(built.item);
      showToast(`Copied ${built.label} (Ctrl+V to paste)`);
    },
    [selection, buildClipboardFromTarget, showToast]
  );

  const handleCutClip = useCallback(
    (target?: SelectionTarget, forceRipple = false) => {
      const resolved = target ?? selection;
      if (!resolved) return;
      const built = buildClipboardFromTarget(resolved);
      if (!built) return;
      setClipboard(built.item);
      handleDeleteTarget(resolved, forceRipple, true);
      showToast(
        forceRipple || (resolved.kind === 'video' && tool === 'ripple')
          ? `Ripple cut ${built.label} (Ctrl+V to paste)`
          : `Cut ${built.label} (Ctrl+V to paste)`
      );
    },
    [selection, buildClipboardFromTarget, handleDeleteTarget, tool, showToast]
  );

  const handlePasteClip = useCallback(
    (opts?: { atPos?: number; targetLayer?: number }) => {
      if (!clipboard) {
        showToast('Clipboard is empty — copy a clip first (Ctrl+C)');
        return;
      }
      const rawPos = Math.max(0, opts?.atPos ?? playback.currentTime);
      const snappedPos = Math.max(
        0,
        snapTime(rawPos, {
          snapDivision:
            clipboard.kind === 'songmap' ? (snapDivision > 0 ? snapDivision : 4) : snapDivision,
          beatDuration,
          phase,
          maxDuration: sourceDuration > 0 ? sourceDuration : undefined,
        })
      );

      if (clipboard.kind === 'video') {
        const maxLayer = Math.max(0, videoLayers.length - 1);
        const layer = clamp(
          opts?.targetLayer !== undefined ? opts.targetLayer : (clipboard.clip.layer ?? 0),
          0,
          maxLayer
        );
        const pasted: VideoEditClip = {
          ...clipboard.clip,
          id: createClipId('vid'),
          pos: snappedPos,
          layer,
        };
        commitDoc((prev) => ({
          ...prev,
          videoClips: [...prev.videoClips, pasted].sort((a, b) => a.pos - b.pos),
        }));
        setSelection({ kind: 'video', id: pasted.id });
        const name = pasted.source.split(/[\\/]/).pop() ?? 'Video Clip';
        showToast(`Pasted "${name}" on V${layer + 1} at ${formatTimecode(snappedPos)}`);
        return;
      }

      if (clipboard.kind === 'vfx') {
        const pasted: VideoFxActionClip = {
          ...clipboard.clip,
          id: createClipId('vfx'),
          pos: snappedPos,
          ...(clipboard.clip.sliders ? { sliders: { ...clipboard.clip.sliders } } : {}),
        };
        commitDoc((prev) => ({
          ...prev,
          videoFxClips: [...(prev.videoFxClips ?? []), pasted].sort((a, b) => a.pos - b.pos),
        }));
        setSelection({ kind: 'vfx', id: pasted.id });
        showToast(`Pasted ${pasted.label} FX at ${formatTimecode(snappedPos)}`);
        return;
      }

      if (clipboard.kind === 'audio') {
        const pasted: AudioEditClip = {
          ...clipboard.clip,
          id: createClipId('aud'),
          pos: snappedPos,
        };
        commitDoc((prev) => ({
          ...prev,
          audioEdits: [...prev.audioEdits, pasted].sort((a, b) => a.pos - b.pos),
        }));
        setSelection({ kind: 'audio', id: pasted.id });
        showToast(`Pasted <${pasted.kind}> edit at ${formatTimecode(snappedPos)}`);
        return;
      }

      if (clipboard.kind === 'automix') {
        const newId = createClipId('amx');
        const pasted: AutomixPoiMarker = {
          id: newId,
          point: clipboard.clip.point,
          pos: snappedPos,
        };
        commitDoc((prev) => ({
          ...prev,
          automixPois: upsertAutomixPoi(prev.automixPois ?? [], pasted),
        }));
        setSelection({ kind: 'automix', id: newId });
        showToast(
          `Pasted ${getAutomixPointDef(pasted.point).label} at ${formatTimecode(snappedPos)}`
        );
        return;
      }

      if (clipboard.kind === 'lyric') {
        const newId = createClipId('lyr');
        const moved = moveLyricLine(
          {
            ...clipboard.clip,
            id: newId,
            words: clipboard.clip.words.map((w, i) => ({ ...w, id: `${newId}_w${i}` })),
          },
          snappedPos
        );
        commitDoc((prev) => ({
          ...prev,
          lyrics: rebuildLyricsData(prev.lyrics, [...(prev.lyrics?.lines ?? []), moved]),
          lyricsEdited: true,
        }));
        setSelection({ kind: 'lyric', id: newId });
        showToast(`Pasted lyric "${moved.text.slice(0, 24)}" at ${formatTimecode(snappedPos)}`);
        return;
      }

      // Song Map section
      const existing = doc.songMaps ?? [];
      const pasted: SongMapMarker = {
        ...clipboard.clip,
        id: createClipId('songmap'),
        name: nextSongMapNameForKind(clipboard.clip.kind, existing),
        pos: snappedPos,
      };
      commitDoc((prev) => ({
        ...prev,
        songMaps: [...(prev.songMaps ?? []), pasted].sort((a, b) => a.pos - b.pos),
      }));
      setSelection({ kind: 'songmap', id: pasted.id });
      showToast(`Pasted "${pasted.name}" section at ${formatTimecode(snappedPos)}`);
    },
    [
      clipboard,
      playback.currentTime,
      snapDivision,
      beatDuration,
      phase,
      sourceDuration,
      videoLayers.length,
      doc.songMaps,
      commitDoc,
      showToast,
    ]
  );

  // Song Map handlers (VirtualDJ Build 9860+ native <Scan SongMap> + Remix POI fallback)
  const handleAutoDetectSongMaps = useCallback(() => {
    if (!baseWaveform || baseWaveform.peaks.length === 0 || sourceDuration <= 0) {
      showToast('Wait for base audio waveform to finish decoding first.');
      return;
    }
    const stemBundle = doc.source ? stemsMap[doc.source] : undefined;
    const vocalEntry =
      stemBundle?.status === 'ready' && stemBundle.acapellaPath
        ? waveformStore[stemBundle.acapellaPath]
        : undefined;

    const detected = detectSongMapsFromWaveform({
      peaks: baseWaveform.peaks,
      peaksPerSec: baseWaveform.peaksPerSec,
      duration: sourceDuration,
      beatDuration,
      phase,
      audioEdits: doc.audioEdits,
      vocalPeaks: vocalEntry?.peaks,
      vocalPeaksPerSec: vocalEntry?.peaksPerSec,
      createId: () => createClipId('songmap'),
    });

    if (detected.length === 0) {
      showToast('Track is too short to auto-detect Song Maps.');
      return;
    }
    commitDoc((prev) => ({
      ...prev,
      songMaps: detected,
    }));
    setSongMapSourceInfo({ source: 'detected', pendingSync: false });
    setSongMapVdjRunningPrompt(null);
    setSelection({ kind: 'songmap', id: detected[0].id });
    showToast(
      `Detected ${detected.length} Song Map sections (${detected.map((p) => p.name).join(' → ')})`
    );
  }, [
    baseWaveform,
    sourceDuration,
    doc.source,
    doc.audioEdits,
    stemsMap,
    waveformStore,
    beatDuration,
    phase,
    commitDoc,
    showToast,
  ]);

  const handleReloadVdjSongMap = useCallback(async () => {
    if (!window.vdjApi) return;
    if (!doc.source && !doc.meta.audioSig && !currentFilePath) {
      showToast('Open a VirtualDJ track or .vdjedit first.');
      return;
    }
    const loaded = await loadSongMapForProject({
      filePath: doc.source,
      audioSig: doc.meta.audioSig,
      editFilePath: currentFilePath ?? undefined,
      skipDraft: true,
    });
    if (!loaded || loaded.songMaps.length === 0) {
      showToast('No VirtualDJ Song Map found for this track — use Auto-Detect to analyze the waveform.');
      return;
    }
    commitDoc((prev) => ({
      ...prev,
      songMaps: loaded.songMaps,
    }));
    setSongMapSourceInfo({ source: loaded.source, pendingSync: false });
    setSongMapVdjRunningPrompt(null);
    setSelection({ kind: 'songmap', id: loaded.songMaps[0].id });
    const srcLabel =
      loaded.source === 'vdj-extra-db' ? 'VirtualDJ extra.db (legacy)' : 'VirtualDJ database.xml';
    showToast(`Reloaded ${loaded.songMaps.length} Song Map sections from ${srcLabel}`);
  }, [doc.source, doc.meta.audioSig, currentFilePath, loadSongMapForProject, commitDoc, showToast]);

  const handleSyncSongMapToVdj = useCallback(
    async (options?: { draftOnly?: boolean; force?: boolean }) => {
      if (!window.vdjApi) return;
      const markers = doc.songMaps ?? [];
      if (markers.length === 0) {
        showToast('Add or detect at least one Song Map section before syncing to VirtualDJ.');
        return;
      }
      if (!doc.source && !doc.meta.audioSig && !currentFilePath) {
        showToast('No source track linked — pick a base audio track first.');
        return;
      }
      // Always sync original source-audio timestamps (never cut-remapped) to VirtualDJ database.xml!
      const rawDuration = sourceDuration > 0 ? sourceDuration : doc.meta.songLength;
      const songMapAttr = serializeVdjScanSongMap(markers, rawDuration);
      if (!songMapAttr) {
        showToast('Song Map is empty — nothing to sync.');
        return;
      }
      setSongMapSyncing(true);
      try {
        const res = await window.vdjApi.syncSongMapToVdj({
          filePath: doc.source || undefined,
          editFilePath: currentFilePath ?? undefined,
          audioSig: doc.meta.audioSig,
          songMapAttr,
          draftOnly: options?.draftOnly,
          force: options?.force,
        });
        refreshPendingDraftCount();
        if (res.ok) {
          setSongMapVdjRunningPrompt(null);
          setSongMapSourceInfo({ source: 'vdj-database-xml', pendingSync: false });
          showToast(res.message);
        } else if (res.reason === 'vdj-running') {
          setSongMapVdjRunningPrompt(res.message);
          setSongMapSourceInfo({ source: 'draft', pendingSync: true });
          showToast('VirtualDJ is running — Song Map draft saved. Close VDJ to sync or click Force Sync.');
        } else if (res.reason === 'draft-saved') {
          setSongMapSourceInfo({ source: 'draft', pendingSync: true });
          showToast(res.message);
        } else {
          showToast(res.message || 'Could not sync Song Map to VirtualDJ.');
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to sync Song Map to VirtualDJ.');
      } finally {
        setSongMapSyncing(false);
      }
    },
    [
      doc.songMaps,
      doc.source,
      doc.meta.audioSig,
      doc.meta.songLength,
      currentFilePath,
      sourceDuration,
      refreshPendingDraftCount,
      showToast,
    ]
  );

  const handleSyncAllPendingDrafts = useCallback(async () => {
    if (!window.vdjApi) return;
    try {
      const [lyricRes, songMapRes] = await Promise.all([
        window.vdjApi.syncAllPendingLyricDrafts(),
        window.vdjApi.syncAllPendingSongMapDrafts(),
      ]);
      refreshPendingDraftCount();
      if (songMapRes.syncedCount > 0 && songMapRes.failedCount === 0) {
        setSongMapVdjRunningPrompt(null);
        setSongMapSourceInfo((prev) =>
          prev?.pendingSync ? { source: 'vdj-database-xml', pendingSync: false } : prev
        );
      }
      const totalSynced = (lyricRes.syncedCount || 0) + (songMapRes.syncedCount || 0);
      const totalFailed = (lyricRes.failedCount || 0) + (songMapRes.failedCount || 0);
      if (lyricRes.reason === 'vdj-running' || songMapRes.reason === 'vdj-running') {
        showToast('VirtualDJ is currently running — close VirtualDJ first to flush pending drafts.');
      } else if (totalSynced > 0) {
        const detailParts: string[] = [];
        if (lyricRes.syncedCount > 0) detailParts.push(`${lyricRes.syncedCount} lyric`);
        if (songMapRes.syncedCount > 0) detailParts.push(`${songMapRes.syncedCount} Song Map`);
        const failSuffix = totalFailed > 0 ? ` (${totalFailed} failed)` : '';
        showToast(`Synced ${detailParts.join(' + ')} draft(s) into VirtualDJ${failSuffix}`);
      } else if (totalFailed > 0) {
        showToast(`${totalFailed} draft(s) could not be synced yet.`);
      } else {
        showToast('No pending drafts to sync.');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to sync pending drafts.');
    }
  }, [refreshPendingDraftCount, showToast]);

  const handleAddSongMap = useCallback(
    (kind: SongMapKind, atPos?: number) => {
      const targetPos = snapTime(atPos ?? playback.currentTime, {
        snapDivision: snapDivision > 0 ? snapDivision : 4,
        beatDuration,
        phase,
        maxDuration: sourceDuration,
      });
      const preset = getSongMapPreset(kind);
      const existing = doc.songMaps ?? [];
      const newSection: SongMapMarker = {
        id: createClipId('songmap'),
        kind,
        name: nextSongMapNameForKind(kind, existing),
        pos: Math.max(0, targetPos),
        color: preset.color,
        vdjColor: preset.vdjColor,
      };
      commitDoc((prev) => ({
        ...prev,
        songMaps: [...(prev.songMaps ?? []), newSection].sort((a, b) => a.pos - b.pos),
      }));
      setSelection({ kind: 'songmap', id: newSection.id });
      showToast(`Added "${newSection.name}" Song Map section`);
    },
    [
      playback.currentTime,
      snapDivision,
      beatDuration,
      phase,
      sourceDuration,
      doc.songMaps,
      commitDoc,
      showToast,
    ]
  );

  const handleMoveSongMap = useCallback(
    (sectionId: string, newPos: number, commitHistory: boolean) => {
      if (commitHistory) {
        commitDocDrag();
        return;
      }
      updateDocDrag((prev) => ({
        ...prev,
        songMaps: (prev.songMaps ?? [])
          .map((p) => (p.id === sectionId ? { ...p, pos: Math.max(0, newPos) } : p))
          .sort((a, b) => a.pos - b.pos),
      }));
    },
    [commitDocDrag, updateDocDrag]
  );

  const handleAddAutomixPoi = useCallback(
    (point: AutomixPointKind, atPos?: number) => {
      const targetPos = Math.max(
        0,
        snapTime(atPos ?? playback.currentTime, {
          snapDivision,
          beatDuration,
          phase,
          maxDuration: sourceDuration > 0 ? sourceDuration : undefined,
        })
      );
      const newId = createClipId('amx');
      const marker: AutomixPoiMarker = { id: newId, point, pos: targetPos };
      commitDoc((prev) => ({
        ...prev,
        automixPois: upsertAutomixPoi(prev.automixPois ?? [], marker),
      }));
      setSelection({ kind: 'automix', id: newId });
      showToast(`Set ${getAutomixPointDef(point).label} at ${formatTimecode(targetPos)}`);
    },
    [playback.currentTime, snapDivision, beatDuration, phase, sourceDuration, commitDoc, showToast]
  );

  const handleMoveAutomixPoi = useCallback(
    (amxId: string, newPos: number, commitHistory: boolean) => {
      if (commitHistory) {
        commitDocDrag();
        return;
      }
      updateDocDrag((prev) => ({
        ...prev,
        automixPois: (prev.automixPois ?? [])
          .map((a) => (a.id === amxId ? { ...a, pos: Math.max(0, newPos) } : a))
          .sort((a, b) => a.pos - b.pos),
      }));
    },
    [commitDocDrag, updateDocDrag]
  );

  const handleDeleteVdjCue = useCallback(
    (cue: VdjCuePoint) => {
      const targetType = (cue.type || 'cue').toLowerCase();
      commitDoc((prev) => {
        let removedOne = false;
        const nextCues = prev.meta.cues.filter((c) => {
          if (removedOne) return true;
          const sameType = (c.type || 'cue').toLowerCase() === targetType;
          const samePos = Math.abs(c.pos - cue.pos) <= 0.003;
          const sameNum = cue.num === undefined || c.num === cue.num;
          const sameName = cue.name === undefined || c.name === cue.name;
          const samePoint = cue.point === undefined || c.point === cue.point;
          const sameAction = cue.action === undefined || c.action === cue.action;
          if (sameType && samePos && sameNum && sameName && samePoint && sameAction) {
            removedOne = true;
            return false;
          }
          return true;
        });

        const nextRawDbi = prev.rawDbiXml
          ? removeCueFromDbi(prev.rawDbiXml, cue).dbiXml
          : prev.rawDbiXml;
        const nextRawSong = prev.meta.rawSongXml
          ? removeCueFromDbi(prev.meta.rawSongXml, cue).dbiXml
          : prev.meta.rawSongXml;

        // If user deleted a remix POI from the Cues list, remove matching Song Map section too
        let nextSongMaps = prev.songMaps;
        if (targetType === 'remix' && prev.songMaps) {
          let removedSection = false;
          nextSongMaps = prev.songMaps.filter((p) => {
            if (removedSection) return true;
            if (
              Math.abs(p.pos - cue.pos) <= 0.05 &&
              (!cue.name || p.name === cue.name)
            ) {
              removedSection = true;
              return false;
            }
            return true;
          });
        }

        // If user deleted an automix POI from the Cues list, remove matching Automix marker too
        let nextAutomix = prev.automixPois;
        if (targetType === 'automix' && prev.automixPois) {
          let removedAmx = false;
          nextAutomix = prev.automixPois.filter((a) => {
            if (removedAmx) return true;
            if (
              Math.abs(a.pos - cue.pos) <= 0.05 &&
              (!cue.point || a.point === cue.point)
            ) {
              removedAmx = true;
              return false;
            }
            return true;
          });
        }

        return {
          ...prev,
          rawDbiXml: nextRawDbi,
          songMaps: nextSongMaps,
          automixPois: nextAutomix,
          meta: {
            ...prev.meta,
            cues: nextCues,
            ...(nextRawSong !== undefined ? { rawSongXml: nextRawSong } : {}),
          },
        };
      });

      const label = cue.name ? `"${cue.name}"` : cue.num !== undefined ? `#${cue.num}` : cue.type;
      showToast(`Deleted VDJ ${targetType === 'cue' ? 'Hot Cue' : targetType} ${label} (Ctrl+Z to undo)`);
    },
    [commitDoc, showToast]
  );

  const handleClearAllHotCues = useCallback(() => {
    const count = doc.meta.cues.filter((c) => (c.type || 'cue').toLowerCase() === 'cue').length;
    if (count === 0) {
      showToast('No VirtualDJ Hot Cues to clear.');
      return;
    }
    commitDoc((prev) => ({
      ...prev,
      rawDbiXml: prev.rawDbiXml
        ? stripHotCuesOnlyFromDbi(prev.rawDbiXml).dbiXml
        : prev.rawDbiXml,
      meta: {
        ...prev.meta,
        cues: prev.meta.cues.filter((c) => (c.type || 'cue').toLowerCase() !== 'cue'),
        ...(prev.meta.rawSongXml
          ? { rawSongXml: stripHotCuesOnlyFromDbi(prev.meta.rawSongXml).dbiXml }
          : {}),
      },
    }));
    showToast(`Deleted ${count} VDJ Hot Cue${count === 1 ? '' : 's'} (Ctrl+Z to undo)`);
  }, [doc.meta.cues, commitDoc, showToast]);

  const handleDuplicateVideoNext = useCallback(
    (clipId: string) => {
      const orig = doc.videoClips.find((c) => c.id === clipId);
      if (!orig) return;
      const newId = createClipId('vid');
      if (tool === 'ripple') {
        commitDoc((prev) => ({
          ...prev,
          videoClips: applyRippleDuplicateNext(prev.videoClips, clipId, newId).clips,
        }));
        setSelection({ kind: 'video', id: newId });
        showToast('Ripple duplicated clip (shifted downstream clips right)');
        return;
      }
      const copy: VideoEditClip = {
        ...orig,
        id: newId,
        pos: orig.pos + orig.length,
      };
      commitDoc((prev) => ({
        ...prev,
        videoClips: [...prev.videoClips, copy].sort((a, b) => a.pos - b.pos),
      }));
      setSelection({ kind: 'video', id: copy.id });
    },
    [doc.videoClips, tool, commitDoc, showToast]
  );

  const handleDuplicateClip = useCallback(
    (target?: SelectionTarget) => {
      const resolved = target ?? selection;
      if (!resolved) return;
      if (resolved.kind === 'video') {
        handleDuplicateVideoNext(resolved.id);
        return;
      }
      if (resolved.kind === 'vfx') {
        handleDuplicateVideoFxNext(resolved.id);
        return;
      }
      if (resolved.kind === 'audio') {
        const orig = doc.audioEdits.find((e) => e.id === resolved.id);
        if (!orig) return;
        const copy: AudioEditClip = {
          ...orig,
          id: createClipId('aud'),
          pos: orig.pos + orig.length,
        };
        commitDoc((prev) => ({
          ...prev,
          audioEdits: [...prev.audioEdits, copy].sort((a, b) => a.pos - b.pos),
        }));
        setSelection({ kind: 'audio', id: copy.id });
        showToast(`Duplicated <${orig.kind}> edit`);
        return;
      }
      if (resolved.kind === 'lyric') {
        const orig = doc.lyrics?.lines.find((l) => l.id === resolved.id);
        if (!orig) return;
        const newId = createClipId('lyr');
        const dup = moveLyricLine(
          {
            ...orig,
            id: newId,
            words: orig.words.map((w, i) => ({ ...w, id: `${newId}_w${i}` })),
          },
          orig.end + 0.05
        );
        commitDoc((prev) => ({
          ...prev,
          lyrics: rebuildLyricsData(prev.lyrics, [...(prev.lyrics?.lines ?? []), dup]),
          lyricsEdited: true,
        }));
        setSelection({ kind: 'lyric', id: newId });
        showToast(`Duplicated lyric "${dup.text.slice(0, 24)}"`);
        return;
      }
      const orig = (doc.songMaps ?? []).find((p) => p.id === resolved.id);
      if (!orig) return;
      const offset = beatDuration > 0 ? beatDuration * 4 : 2;
      const nextPos = Math.min(
        sourceDuration > 0 ? Math.max(0, sourceDuration - 0.1) : orig.pos + offset,
        orig.pos + offset
      );
      const copy: SongMapMarker = {
        ...orig,
        id: createClipId('songmap'),
        name: nextSongMapNameForKind(orig.kind, doc.songMaps ?? []),
        pos: nextPos,
      };
      commitDoc((prev) => ({
        ...prev,
        songMaps: [...(prev.songMaps ?? []), copy].sort((a, b) => a.pos - b.pos),
      }));
      setSelection({ kind: 'songmap', id: copy.id });
      showToast(`Duplicated "${copy.name}" section`);
    },
    [
      selection,
      handleDuplicateVideoNext,
      handleDuplicateVideoFxNext,
      doc.audioEdits,
      doc.songMaps,
      doc.lyrics,
      beatDuration,
      sourceDuration,
      commitDoc,
      showToast,
    ]
  );

  const anyModalOpen = Boolean(
    pendingUnsavedAction ||
      showXmlModal ||
      showLibraryModal ||
      showManualModal ||
      showCacheModal ||
      showUpdatesModal ||
      lyricsAcquireModalTab
  );

  // Keyboard shortcuts (bound once via ref so playback ticks never tear down / re-bind listeners)
  const onKeyDownRef = useRef<(e: KeyboardEvent) => void>(() => {});
  onKeyDownRef.current = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    const isInput =
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable);

    if (e.key === 'F1') {
      e.preventDefault();
      setShowManualModal((prev) => !prev);
      return;
    }
    if (e.key === 'F11') {
      e.preventDefault();
      window.vdjApi?.toggleFullscreen().then(setIsFullscreen).catch(() => {});
      return;
    }
    if (e.key === 'Escape') {
      if (pendingUnsavedAction) {
        if (!savingBeforeExit) setPendingUnsavedAction(null);
        return;
      }
      if (tapSyncState) {
        handleFinishTapSync(false);
        return;
      }
      if (!anyModalOpen && multiSelection.length > 0) {
        selectSingle(null);
        return;
      }
      setShowManualModal(false);
      setShowXmlModal(false);
      setShowLibraryModal(false);
      setShowCacheModal(false);
      setShowUpdatesModal(false);
      setLyricsAcquireModalTab(null);
      return;
    }

    if (anyModalOpen) return;

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (e.altKey) handleSaveNewVersion();
      else if (e.shiftKey) handleSaveAs();
      else handleSave();
      return;
    }

    if (isInput) return;

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) handleRedo();
      else handleUndo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      handleRedo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
      e.preventDefault();
      handleOpen();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
      e.preventDefault();
      handleNew();
      return;
    }

    // Standard timeline clip clipboard shortcuts: Ctrl+C, Ctrl+X, Ctrl+V, Ctrl+D
    if (e.ctrlKey || e.metaKey) {
      const key = e.key.toLowerCase();
      const hasTextSelection = Boolean(window.getSelection()?.toString());
      if (key === 'c') {
        if (!hasTextSelection && selection) {
          e.preventDefault();
          handleCopyClip();
        }
        return;
      }
      if (key === 'x') {
        if (!hasTextSelection && selection) {
          e.preventDefault();
          handleCutClip(undefined, e.shiftKey);
        }
        return;
      }
      if (key === 'v') {
        if (clipboard) {
          e.preventDefault();
          handlePasteClip();
        }
        return;
      }
      if (key === 'd') {
        if (selection) {
          e.preventDefault();
          handleDuplicateClip();
        }
        return;
      }
      return;
    }

    if (e.altKey) return;

    if (e.key.toLowerCase() === 't' && tapSyncState) {
      e.preventDefault();
      handleTapSyncStamp();
      return;
    }
    if (e.code === 'Space') {
      e.preventDefault();
      playback.togglePlay();
    } else if (e.key.toLowerCase() === 'v') {
      setTool('select');
    } else if (e.key.toLowerCase() === 'b') {
      setTool('ripple');
    } else if (e.key.toLowerCase() === 'y') {
      setTool('slip');
    } else if (e.key.toLowerCase() === 'r') {
      setTool('stretch');
    } else if (e.key.toLowerCase() === 'c') {
      setTool('razor');
    } else if (e.key.toLowerCase() === 's') {
      e.preventDefault();
      handleSplitAtPlayhead();
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      handleDeleteSelection(e.shiftKey);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      playback.seek(playback.currentTime - beatDuration * (e.shiftKey ? 4 : 1));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      playback.seek(playback.currentTime + beatDuration * (e.shiftKey ? 4 : 1));
    } else if (e.key === 'Home') {
      e.preventDefault();
      playback.seek(0);
    }
  };

  useEffect(() => {
    const handler = (e: KeyboardEvent) => onKeyDownRef.current(e);
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  const activeSourceBinItem =
    mediaBin.find((b) => b.id === activeSourceBinId) ?? null;

  const selectedVideoClip =
    selection?.kind === 'video'
      ? doc.videoClips.find((c) => c.id === selection.id) ?? null
      : null;

  const selectedClipSourceBpm = selectedVideoClip
    ? mediaBin.find(
        (b) => b.path.toLowerCase() === selectedVideoClip.source.toLowerCase()
      )?.bpm
    : undefined;

  const canAutoAlign = Boolean(
    selectedVideoClip &&
      baseWaveform &&
      baseWaveform.peaks.length > 0 &&
      (waveformStore[
        resolveStemPath(selectedVideoClip.source, getLayerStemMode(selectedVideoClip.layer ?? 0))
      ]?.peaks.length > 0 ||
        waveformStore[selectedVideoClip.source]?.peaks.length > 0)
  );

  const baseStemBundle = doc.source ? stemsMap[doc.source] : undefined;

  const handleLinkStemsForPath = useCallback(
    async (sourcePath: string) => {
      if (!window.vdjApi || !sourcePath) return;
      setLoadBarDismissed(false);
      const entry = await window.vdjApi.pickAndLinkStems(sourcePath);
      if (!entry) return;
      if (entry.status === 'ready') {
        showToast('Linked VirtualDJ .vdjstems (Acapella & Instrumental ready)');
      } else if (entry.error) {
        showToast(entry.error);
      }
    },
    [showToast]
  );

  const activeVideoFx = useMemo(
    () =>
      (doc.videoFxClips ?? []).filter(
        (fx) =>
          playback.currentTime >= fx.pos &&
          playback.currentTime < fx.pos + fx.length
      ),
    [doc.videoFxClips, playback.currentTime]
  );

  const generatedXml = useMemo(
    () =>
      showXmlModal
        ? serializeVdjEditXml(doc, {
            hiddenVideoLayers,
          })
        : '',
    [showXmlModal, doc, hiddenVideoLayers]
  );

  // Header Cache Status Pill state
  const { cacheStatusLabel, cacheStatusKind } = useMemo<{
    cacheStatusLabel: string;
    cacheStatusKind: 'ready' | 'caching' | 'idle' | 'off';
  }>(() => {
    if (!useCachedProxies) {
      return { cacheStatusLabel: 'Cache: Off', cacheStatusKind: 'off' };
    }
    if (projectVideoSources.length === 0) {
      return { cacheStatusLabel: 'Cache', cacheStatusKind: 'idle' };
    }
    const entries = projectVideoSources.map((s) => cacheSummary?.entries[s]);
    const active = entries.find((e) => e?.status === 'caching');
    if (active) {
      return {
        cacheStatusLabel: `Caching ${active.progress}%`,
        cacheStatusKind: 'caching',
      };
    }
    const queued = entries.some((e) => e?.status === 'queued');
    if (queued) {
      return { cacheStatusLabel: 'Caching…', cacheStatusKind: 'caching' };
    }
    const readyCount = entries.filter((e) => e?.status === 'ready').length;
    if (readyCount === projectVideoSources.length) {
      return {
        cacheStatusLabel: `Cached ${readyCount}/${projectVideoSources.length}`,
        cacheStatusKind: 'ready',
      };
    }
    return {
      cacheStatusLabel: `Cache ${readyCount}/${projectVideoSources.length}`,
      cacheStatusKind: 'idle',
    };
  }, [useCachedProxies, projectVideoSources, cacheSummary]);

  const handleCacheAll = useCallback(async () => {
    if (!window.vdjApi || projectVideoSources.length === 0) return;
    setLoadBarDismissed(false);
    const sum = await window.vdjApi.requestVideoCache(projectVideoSources);
    if (sum) setCacheSummary(sum);
    showToast('Started background video proxy caching');
  }, [projectVideoSources, showToast]);

  const handleChangeCacheQuality = useCallback(
    async (q: CacheQuality) => {
      if (!window.vdjApi) return;
      const sum = await window.vdjApi.setCacheQuality(q);
      if (sum) setCacheSummary(sum);
      if (autoCache && projectVideoSources.length > 0) {
        const sum2 = await window.vdjApi.requestVideoCache(projectVideoSources);
        if (sum2) setCacheSummary(sum2);
      }
    },
    [autoCache, projectVideoSources]
  );

  const handleClearCache = useCallback(async () => {
    if (!window.vdjApi) return;
    const sum = await window.vdjApi.clearVideoCache();
    if (sum) setCacheSummary(sum);
    showToast('Cleared video proxy cache');
  }, [showToast]);

  const handleCancelCache = useCallback(async () => {
    if (!window.vdjApi) return;
    const sum = await window.vdjApi.cancelVideoCache();
    if (sum) setCacheSummary(sum);
    showToast('Stopped background caching');
  }, [showToast]);

  // Aggregate live loading progress across project open, waveform decoding, and proxy caching
  const uniqueWaveformPaths = useMemo(
    () => Array.from(new Set(allMediaPathsToDecode.filter(Boolean))),
    [allMediaPathsToDecode]
  );
  const waveformTotal = uniqueWaveformPaths.length;
  const waveformDone = uniqueWaveformPaths.filter(
    (p) => waveformStore[p] && !waveformStore[p].loading
  ).length;
  const activeWaveformFile =
    uniqueWaveformPaths.find((p) => !waveformStore[p] || waveformStore[p].loading) ?? null;

  const cacheTotal = useCachedProxies ? projectVideoSources.length : 0;
  const cacheReady = useCachedProxies
    ? projectVideoSources.filter((s) => cacheSummary?.entries[s]?.status === 'ready').length
    : 0;
  const activeCacheEntry = useCachedProxies
    ? projectVideoSources
        .map((s) => cacheSummary?.entries[s])
        .find((e) => e?.status === 'caching' || e?.status === 'queued') ?? null
    : null;
  const cacheActivePercent = activeCacheEntry
    ? activeCacheEntry.status === 'caching'
      ? activeCacheEntry.progress
      : 0
    : null;
  const cacheActiveFile = activeCacheEntry?.sourcePath ?? null;

  const anyProjectLoading =
    openingState.active ||
    (waveformTotal > 0 && waveformDone < waveformTotal) ||
    cacheActivePercent !== null;

  // Auto-show "Project Ready" briefly when loading completes
  useEffect(() => {
    if (anyProjectLoading) {
      wasBusyRef.current = true;
      setJustFinishedLoading(false);
    } else if (wasBusyRef.current) {
      wasBusyRef.current = false;
      setJustFinishedLoading(true);
      const timer = setTimeout(() => setJustFinishedLoading(false), 2400);
      return () => clearTimeout(timer);
    }
  }, [anyProjectLoading]);

  const showLoadStrip = !loadBarDismissed && (anyProjectLoading || justFinishedLoading);

  return (
    <div
      className={`app-shell ${showLoadStrip ? 'has-load-strip' : ''} ${activeSplitter ? 'is-resizing' : ''}`}
      style={
        {
          '--media-bin-w': `${panelLayout.mediaWidth}px`,
          '--inspector-w': `${panelLayout.inspectorWidth}px`,
          '--timeline-h': `${panelLayout.timelineHeight}px`,
        } as React.CSSProperties
      }
    >
      <HeaderBar
        currentFilePath={currentFilePath}
        activeSongTitle={
          !currentFilePath && doc.source
            ? doc.meta.title
              ? `${doc.meta.author ? `${doc.meta.author} — ` : ''}${doc.meta.title}`
              : (doc.source.split(/[\\/]/).pop() ?? doc.source)
            : undefined
        }
        songQueueIndex={librarySongIndex}
        songQueueTotal={librarySongQueue.length}
        pendingDraftCount={pendingDraftCount}
        onSyncPendingDrafts={handleSyncAllPendingDrafts}
        onStepSongQueue={handleStepSongQueue}
        onSaveLyricsAndNext={handleSaveLyricsAndNext}
        dirty={hasUnsavedChanges}
        bpm={bpm}
        snapDivision={snapDivision}
        sourceDuration={sourceDuration}
        editedDuration={editedDuration}
        canUndo={past.length > 0}
        canRedo={future.length > 0}
        onNew={handleNew}
        onOpen={handleOpen}
        onOpenLibrary={handleOpenLibrary}
        onSave={handleSave}
        onSaveNewVersion={handleSaveNewVersion}
        onSaveAs={handleSaveAs}
        onInspectXml={() => setShowXmlModal(true)}
        onOpenManual={() => setShowManualModal(true)}
        onOpenUpdates={
          IS_TAURI || IS_BLOOD
            ? () => {
                setUpdatesAutoInstall(false);
                setUpdatesAutoCheck(false);
                setShowUpdatesModal(true);
              }
            : undefined
        }
        availableUpdateVersion={
          availableUpdate?.available ? availableUpdate.latestVersion : null
        }
        onOpenCache={() => setShowCacheModal(true)}
        cacheStatusLabel={cacheStatusLabel}
        cacheStatusKind={cacheStatusKind}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onChangeBpm={setBpm}
        onChangeSnap={setSnapDivision}
        theme={theme}
        onChangeTheme={setTheme}
        isFullscreen={isFullscreen}
        onToggleFullscreen={() => {
          window.vdjApi?.toggleFullscreen().then(setIsFullscreen).catch(() => {});
        }}
        onMinimizeWindow={() => {
          window.vdjApi?.minimizeWindow().catch(() => {});
        }}
        onCloseWindow={handleRequestExit}
      />

      <ProjectLoadingBar
        opening={openingState}
        waveformTotal={waveformTotal}
        waveformDone={waveformDone}
        activeWaveformFile={activeWaveformFile}
        cacheTotal={cacheTotal}
        cacheReady={cacheReady}
        cacheActivePercent={cacheActivePercent}
        cacheActiveFile={cacheActiveFile}
        justFinished={justFinishedLoading}
        dismissed={loadBarDismissed}
        onDismiss={() => setLoadBarDismissed(true)}
        onOpenCacheManager={() => setShowCacheModal(true)}
      />

      <main className="workspace-top">
        <MediaBin
          baseSourcePath={doc.source}
          baseSourceSize={doc.sourcesize}
          items={mediaBin}
          activeSourceBinId={activeSourceBinId}
          onSetBaseSource={handleSetBaseSource}
          onAddVideoClips={handleAddVideoClips}
          onSelectBinItem={(item) => {
            setActiveSourceBinId(item.id);
            setMonitorTab('source');
          }}
          onInsertAtPlayhead={(item) => insertVideoClip({ item })}
          onRemoveBinItem={(id) => {
            setMediaBin((prev) => prev.filter((i) => i.id !== id));
            if (activeSourceBinId === id) setActiveSourceBinId(null);
          }}
        />

        <div
          className={`panel-splitter splitter-vertical ${activeSplitter === 'media' ? 'active' : ''}`}
          role="separator"
          aria-orientation="vertical"
          title="Drag to resize Media Pool • Double-click to reset"
          onMouseDown={(e) => startPanelResize('media', e)}
          onDoubleClick={() =>
            setPanelLayout((prev) => ({ ...prev, mediaWidth: DEFAULT_MEDIA_W }))
          }
        >
          <span className="splitter-grip" />
        </div>

        <ProgramMonitor
          baseSourcePath={doc.source}
          baseIsVideo={baseIsVideo}
          currentTime={playback.currentTime}
          duration={sourceDuration}
          beatDuration={beatDuration}
          phase={phase}
          isPlaying={playback.isPlaying}
          previewEdited={previewEdited}
          masterVolume={masterVolume}
          masterMuted={masterMuted}
          audioMixBalance={audioMixBalance}
          videoLayers={videoLayers}
          layerDecks={playback.layerDecks}
          cacheSummary={cacheSummary}
          useCachedProxies={useCachedProxies}
          baseStemBundle={baseStemBundle}
          baseStemMode={baseStemMode}
          layerStemUrls={playback.layerStemUrls}
          activeVideoClip={playback.activeVideoClip}
          activeVideoFx={activeVideoFx}
          activeAudioEdits={playback.activeAudioEdits}
          loopProgress={playback.loopProgress}
          waveformError={baseWaveform?.error ?? null}
          baseAudioRef={baseAudioRef}
          baseAcapellaRef={baseAcapellaRef}
          baseInstrumentalRef={baseInstrumentalRef}
          layerStemAudioRefs={layerStemAudioRefs}
          layerDeckRefs={layerDeckRefs}
          sourceBinItem={activeSourceBinItem}
          monitorTab={monitorTab}
          lyrics={trackLyrics}
          showLyricsOverlay={showLyricsOverlay}
          allAudioEdits={doc.audioEdits}
          onToggleLyricsOverlay={() => setShowLyricsOverlay((v) => !v)}
          onMuteLyricSpan={handleMuteLyricSpan}
          onMuteAllExplicitLyrics={handleMuteAllExplicitLyrics}
          onOpenLyricsAcquire={(tab) => setLyricsAcquireModalTab(tab)}
          onAlignFirstLyricToPlayhead={handleAlignFirstLyricToPlayhead}
          onSyncLyricsToVdj={handleSyncLyricsToVdj}
          onOpenLibrary={handleOpenLibrary}
          onOpenFile={handleOpen}
          onNewProject={handleNew}
          onChangeMonitorTab={setMonitorTab}
          onChangeBaseStemMode={setBaseStemMode}
          onLinkBaseStems={() => handleLinkStemsForPath(doc.source)}
          onTogglePlay={playback.togglePlay}
          onSeek={playback.seek}
          onTogglePreviewEdited={() => setPreviewEdited((p) => !p)}
          onChangeMasterVolume={(v) => {
            setMasterVolume(v);
            if (v > 0 && masterMuted) setMasterMuted(false);
          }}
          onToggleMasterMute={() => setMasterMuted((m) => !m)}
          onChangeAudioMixBalance={setAudioMixBalance}
          onBaseDurationKnown={(d) => setMediaDuration(d)}
          onInsertTrimmedClip={({ item, sourcepos, sourcelen, targetLength, mode, layer }) =>
            insertVideoClip({ item, sourcepos, sourcelen, targetLength, mode, layer })
          }
        />

        <div
          className={`panel-splitter splitter-vertical ${activeSplitter === 'inspector' ? 'active' : ''}`}
          role="separator"
          aria-orientation="vertical"
          title="Drag to resize Inspector • Double-click to reset"
          onMouseDown={(e) => startPanelResize('inspector', e)}
          onDoubleClick={() =>
            setPanelLayout((prev) => ({ ...prev, inspectorWidth: DEFAULT_INSPECTOR_W }))
          }
        >
          <span className="splitter-grip" />
        </div>

        <InspectorPanel
          selection={selection}
          multiSelection={multiSelection}
          onNudgeMultiSelection={handleNudgeMultiSelection}
          onDeleteMultiSelection={handleDeleteMultiSelection}
          onMergeSelectedLyrics={handleMergeSelectedLyrics}
          videoClips={doc.videoClips}
          videoFxClips={doc.videoFxClips ?? []}
          videoFxPresets={videoFxPresets}
          songMaps={doc.songMaps ?? []}
          songMapSyncing={songMapSyncing}
          sourceDuration={sourceDuration}
          automixPois={doc.automixPois ?? []}
          lyrics={trackLyrics}
          lyricsEdited={Boolean(doc.lyricsEdited)}
          currentTime={playback.currentTime}
          videoLayers={videoLayers}
          audioEdits={doc.audioEdits}
          meta={doc.meta}
          trackBpm={bpm}
          selectedClipSourceBpm={selectedClipSourceBpm}
          selectedClipStemBundle={
            selectedVideoClip ? stemsMap[selectedVideoClip.source] : undefined
          }
          selectedLayerStemMode={
            selectedVideoClip ? getLayerStemMode(selectedVideoClip.layer ?? 0) : 'full'
          }
          beatDuration={beatDuration}
          phase={phase}
          canAutoAlign={canAutoAlign}
          onChangeLayerStemMode={handleChangeLayerStemMode}
          onLinkClipStems={handleLinkStemsForPath}
          onAutoAlignVideoClip={handleAutoAlignVideoClip}
          onAutoStretchFitVideoClip={handleAutoStretchFitVideoClip}
          onApplyVideoSpeed={handleApplyVideoSpeed}
          onNudgeVideoSourcePos={handleNudgeVideoSourcePos}
          onUpdateVideoClip={(id, patch) =>
            commitDoc((prev) => ({
              ...prev,
              videoClips: prev.videoClips.map((c) => (c.id === id ? { ...c, ...patch } : c)),
            }))
          }
          onDeleteVideoClip={(id) => {
            commitDoc((prev) => ({
              ...prev,
              videoClips: prev.videoClips.filter((c) => c.id !== id),
            }));
            selectSingle(null);
          }}
          onDuplicateVideoNext={handleDuplicateVideoNext}
          onUpdateVideoFx={(id, patch) =>
            commitDoc(
              (prev) => ({
                ...prev,
                videoFxClips: (prev.videoFxClips ?? []).map((f) =>
                  f.id === id ? { ...f, ...patch } : f
                ),
              }),
              patch.sliders !== undefined || patch.sliderValue !== undefined
                ? `vfx-slider:${id}`
                : undefined
            )
          }
          onDeleteVideoFx={(id) => {
            commitDoc((prev) => ({
              ...prev,
              videoFxClips: (prev.videoFxClips ?? []).filter((f) => f.id !== id),
            }));
            selectSingle(null);
          }}
          onDuplicateVideoFxNext={handleDuplicateVideoFxNext}
          onUpdateSongMap={(id, patch) => {
            commitDoc((prev) => ({
              ...prev,
              songMaps: (prev.songMaps ?? [])
                .map((p) => (p.id === id ? { ...p, ...patch } : p))
                .sort((a, b) => a.pos - b.pos),
            }));
          }}
          onDeleteSongMap={(id) => {
            commitDoc((prev) => ({
              ...prev,
              songMaps: (prev.songMaps ?? []).filter((p) => p.id !== id),
            }));
            selectSingle(null);
          }}
          onSyncSongMapToVdj={handleSyncSongMapToVdj}
          onUpdateAutomixPoi={(id, patch) => {
            commitDoc((prev) => {
              const cur = (prev.automixPois ?? []).find((a) => a.id === id);
              if (!cur) return prev;
              const updated: AutomixPoiMarker = { ...cur, ...patch };
              return {
                ...prev,
                automixPois: upsertAutomixPoi(prev.automixPois ?? [], updated),
              };
            });
          }}
          onDeleteAutomixPoi={(id) => handleDeleteTarget({ kind: 'automix', id })}
          onUpdateLyricLine={handleUpdateLyricLine}
          onUpdateLyricWord={handleUpdateLyricWord}
          onDeleteLyricWord={handleDeleteLyricWord}
          onSplitLyricAt={handleSplitLyricAt}
          onSplitLyricAtWord={handleSplitLyricAtWord}
          onExplodeLyricLine={handleExplodeLyricLine}
          onMergeLyricWithNext={handleMergeLyricWithNext}
          onRedistributeLyricWords={handleRedistributeLyricWords}
          tapSyncLineId={tapSyncState?.lineId ?? null}
          onStartTapSync={handleStartTapSync}
          onFinishTapSync={handleFinishTapSync}
          onDeleteLyricLine={(id) => handleDeleteTarget({ kind: 'lyric', id })}
          onDuplicateLyricNext={(id) => handleDuplicateClip({ kind: 'lyric', id })}
          onMuteLyricSpan={handleMuteLyricSpan}
          onShiftAllLyrics={handleShiftAllLyrics}
          onSaveLrcFile={handleSaveLrcFile}
          onSyncLyricsToVdj={handleSyncLyricsToVdj}
          onOpenLyricsAcquire={(tab) => setLyricsAcquireModalTab(tab)}
          onAlignFirstLyricToPlayhead={handleAlignFirstLyricToPlayhead}
          onUpdateAudioEdit={(id, patch) =>
            commitDoc((prev) => ({
              ...prev,
              audioEdits: prev.audioEdits.map((e) => (e.id === id ? { ...e, ...patch } : e)),
            }))
          }
          onDeleteAudioEdit={(id) => {
            commitDoc((prev) => ({
              ...prev,
              audioEdits: prev.audioEdits.filter((e) => e.id !== id),
            }));
            selectSingle(null);
          }}
          onChangePhase={setPhase}
          onJumpToTime={(t) => playback.seek(t)}
          onDeleteCue={handleDeleteVdjCue}
          onClearAllHotCues={handleClearAllHotCues}
        />
      </main>

      <div
        className={`panel-splitter splitter-horizontal ${activeSplitter === 'timeline' ? 'active' : ''}`}
        role="separator"
        aria-orientation="horizontal"
        title="Drag to resize Timeline height • Double-click to reset"
        onMouseDown={(e) => startPanelResize('timeline', e)}
        onDoubleClick={() =>
          setPanelLayout((prev) => ({ ...prev, timelineHeight: DEFAULT_TIMELINE_H }))
        }
      >
        <span className="splitter-grip" />
      </div>

      <Timeline
        theme={theme}
        duration={sourceDuration}
        currentTime={playback.currentTime}
        beatDuration={beatDuration}
        phase={phase}
        snapDivision={snapDivision}
        tool={tool}
        cues={doc.meta.cues}
        onDeleteCue={handleDeleteVdjCue}
        baseWaveform={baseWaveform}
        waveformStore={waveformStore}
        stemsMap={stemsMap}
        baseSourcePath={doc.source}
        baseStemMode={baseStemMode}
        resolveClipWaveformPath={(src, layerIdx) =>
          resolveStemPath(src, getLayerStemMode(layerIdx))
        }
        cacheSummary={cacheSummary}
        useCachedProxies={useCachedProxies}
        videoLayers={videoLayers}
        videoClips={doc.videoClips}
        videoFxClips={doc.videoFxClips ?? []}
        videoFxPresets={videoFxPresets}
        onRefreshVideoFx={() => void handleRefreshInstalledVideoFx(true)}
        songMaps={doc.songMaps ?? []}
        songMapSourceInfo={songMapSourceInfo}
        songMapSyncing={songMapSyncing}
        songMapVdjRunningPrompt={songMapVdjRunningPrompt}
        onDismissSongMapPrompt={() => setSongMapVdjRunningPrompt(null)}
        automixPois={doc.automixPois ?? []}
        lyrics={trackLyrics}
        lyricsEdited={Boolean(doc.lyricsEdited)}
        onMuteLyricSpan={handleMuteLyricSpan}
        onMoveResizeLyric={handleMoveResizeLyric}
        onMoveResizeLyricWord={handleMoveResizeLyricWord}
        onUpdateLyricWord={handleUpdateLyricWord}
        onDeleteLyricWord={handleDeleteLyricWord}
        onUpdateLyricText={(id, text) => handleUpdateLyricLine(id, { text })}
        onAddLyricLine={handleAddLyricLine}
        onSplitLyricAt={handleSplitLyricAt}
        onSplitLyricAtWord={handleSplitLyricAtWord}
        onExplodeLyricLine={handleExplodeLyricLine}
        onMergeLyricWithNext={handleMergeLyricWithNext}
        onRedistributeLyricWords={handleRedistributeLyricWords}
        tapSyncState={
          tapSyncState
            ? { lineId: tapSyncState.lineId, wordIndex: tapSyncState.wordIndex }
            : null
        }
        onStartTapSync={handleStartTapSync}
        onTapSyncStamp={handleTapSyncStamp}
        onFinishTapSync={handleFinishTapSync}
        onShiftAllLyrics={handleShiftAllLyrics}
        onSaveLrcFile={handleSaveLrcFile}
        onSyncLyricsToVdj={handleSyncLyricsToVdj}
        onOpenLyricsAcquire={(tab) => setLyricsAcquireModalTab(tab)}
        onAlignFirstLyricToPlayhead={handleAlignFirstLyricToPlayhead}
        audioEdits={doc.audioEdits}
        selection={selection}
        multiSelection={multiSelection}
        clipboard={clipboard}
        baseAudioMuted={baseAudioMuted}
        baseAudioSolo={baseAudioSolo}
        showWaveformOverlay={showWaveformOverlay}
        onToggleWaveformOverlay={() => setShowWaveformOverlay((v) => !v)}
        onToggleBaseAudioMute={() => setBaseAudioMuted((m) => !m)}
        onToggleBaseAudioSolo={() => setBaseAudioSolo((s) => !s)}
        onChangeBaseStemMode={setBaseStemMode}
        onChangeLayerStemMode={handleChangeLayerStemMode}
        onAddVideoLayer={handleAddVideoLayer}
        onToggleLayerVisible={handleToggleLayerVisible}
        onToggleLayerAudioMute={handleToggleLayerAudioMute}
        onToggleLayerAudioSolo={handleToggleLayerAudioSolo}
        onSelect={selectSingle}
        onSetMultiSelection={handleSetMultiSelection}
        onToggleSelectItem={handleToggleSelectItem}
        onMultiMove={handleMultiMove}
        onChangeTool={setTool}
        onSeek={playback.seek}
        onReloadVdjSongMap={handleReloadVdjSongMap}
        onAutoDetectSongMaps={handleAutoDetectSongMaps}
        onAddSongMap={handleAddSongMap}
        onMoveSongMap={handleMoveSongMap}
        onSyncSongMapToVdj={handleSyncSongMapToVdj}
        onAddAutomixPoi={handleAddAutomixPoi}
        onMoveAutomixPoi={handleMoveAutomixPoi}
        onAddVideoFx={handleAddVideoFx}
        onAddAudioEdit={handleAddAudioEdit}
        onSplitAtPlayhead={handleSplitAtPlayhead}
        onSplitVideoAt={handleSplitVideoAt}
        onSplitAudioAt={handleSplitAudioAt}
        onMoveResizeVideo={handleMoveResizeVideo}
        onReplaceVideoClips={handleReplaceVideoClips}
        onMoveResizeVideoFx={handleMoveResizeVideoFx}
        onMoveResizeAudio={handleMoveResizeAudio}
        onCopyClip={handleCopyClip}
        onCutClip={handleCutClip}
        onPasteClip={handlePasteClip}
        onDuplicateClip={handleDuplicateClip}
        onDeleteTarget={handleDeleteTarget}
        onAutoAlignVideoClip={handleAutoAlignVideoClip}
        onResetVideoSpeed={(clipId) => handleApplyVideoSpeed(clipId, 1, 'timeline')}
        onDropBinItemAt={(binId, pos, layer) => {
          const item = mediaBin.find((b) => b.id === binId);
          if (item) insertVideoClip({ item, pos, layer });
        }}
      />

      <Suspense fallback={null}>
        {showXmlModal && (
          <XmlModal xml={generatedXml} onClose={() => setShowXmlModal(false)} />
        )}

        {showLibraryModal && (
          <LibraryModal
            entries={libraryEntries}
            loading={libraryLoading}
            onRefresh={handleRefreshLibrary}
            onSelect={handleOpenLibraryPath}
            onSelectSong={handleOpenVdjSong}
            onOpenAiSettings={() => setLyricsAcquireModalTab('ai')}
            onDraftsChanged={() => refreshPendingDraftCount()}
            onNotify={showToast}
            onRename={handleRenameLibraryPath}
            onDelete={handleDeleteLibraryPath}
            onClose={() => setShowLibraryModal(false)}
          />
        )}

        {showManualModal && (
          <ManualModal onClose={() => setShowManualModal(false)} />
        )}

        {showCacheModal && (
          <CacheModal
            summary={cacheSummary}
            projectVideoSources={projectVideoSources}
            autoCache={autoCache}
            useCachedProxies={useCachedProxies}
            onToggleAutoCache={() => setAutoCache((v) => !v)}
            onToggleUseCachedProxies={() => setUseCachedProxies((v) => !v)}
            onChangeQuality={handleChangeCacheQuality}
            onCacheAll={handleCacheAll}
            onCancelQueue={handleCancelCache}
            onClearCache={handleClearCache}
            onClose={() => setShowCacheModal(false)}
          />
        )}

        {showUpdatesModal && (
          <UpdatesModal
            autoCheck={updatesAutoCheck}
            autoInstall={updatesAutoInstall}
            initialResult={availableUpdate}
            hasUnsavedChanges={hasUnsavedChanges}
            onUpdateResult={setAvailableUpdate}
            onRequestGuardedInstall={() => {
              setShowUpdatesModal(false);
              setUpdatesAutoInstall(false);
              guardUnsaved({ kind: 'update' });
            }}
            onClose={() => {
              setUpdatesAutoCheck(false);
              setUpdatesAutoInstall(false);
              setShowUpdatesModal(false);
            }}
          />
        )}

        {lyricsAcquireModalTab && (
          <LyricsAcquireModal
            initialTab={lyricsAcquireModalTab}
            filePath={doc.source || undefined}
            artist={doc.meta.author}
            title={doc.meta.title}
            duration={sourceDuration > 0 ? sourceDuration : undefined}
            stemBundle={baseStemBundle ?? null}
            onApplySyncedLyrics={handleApplyAcquiredLyrics}
            onApplyPlainLyrics={handleApplyPlainLyrics}
            onClose={() => setLyricsAcquireModalTab(null)}
          />
        )}
      </Suspense>

      {pendingUnsavedAction && (() => {
        const activeDisplayTitle = currentFilePath
          ? (currentFilePath.split(/[\\/]/).pop() ?? currentFilePath)
          : doc.source
            ? doc.meta.title
              ? `${doc.meta.author ? `${doc.meta.author} — ` : ''}${doc.meta.title}`
              : (doc.source.split(/[\\/]/).pop() ?? doc.source)
            : 'Untitled.vdjedit';
        const isExit = pendingUnsavedAction.kind === 'exit';
        const isUpdate = pendingUnsavedAction.kind === 'update';
        const actionPhrase =
          isExit
            ? 'exiting'
            : isUpdate
              ? 'updating Blood Soup'
              : pendingUnsavedAction.kind === 'new'
                ? 'starting a new project'
                : pendingUnsavedAction.kind === 'open-song'
                  ? 'switching songs'
                  : 'opening another project';
        const actionVerb =
          isExit
            ? 'Exit'
            : isUpdate
              ? 'Update'
              : pendingUnsavedAction.kind === 'new'
                ? 'Continue'
                : pendingUnsavedAction.kind === 'open-song'
                  ? 'Switch'
                  : 'Open';
        return (
          <ExitConfirmModal
            title={isLyricsOnlySong ? 'Unsaved Lyrics Changes' : 'Unsaved Project Changes'}
            message={
              isLyricsOnlySong
                ? `You have unsaved lyrics changes for "${activeDisplayTitle}". Save them to VirtualDJ extra.db (or as a pending draft if VirtualDJ is running) before ${actionPhrase}?`
                : `You have unsaved changes in "${activeDisplayTitle}". Save before ${actionPhrase}?`
            }
            saveLabel={isLyricsOnlySong ? `Save Lyrics & ${actionVerb}` : `Save & ${actionVerb}`}
            discardLabel={
              isExit
                ? 'Exit Without Saving'
                : isUpdate
                  ? 'Update Without Saving'
                  : 'Discard Changes'
            }
            saving={savingBeforeExit}
            onSaveAndExit={() => void handleSaveAndContinue()}
            onDiscardAndExit={handleDiscardAndContinue}
            onCancel={() => {
              if (!savingBeforeExit) setPendingUnsavedAction(null);
            }}
          />
        );
      })()}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
};
