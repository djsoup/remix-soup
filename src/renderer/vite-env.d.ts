/// <reference types="vite/client" />
import type {
  AiDownloadProgressEvent,
  AiLyricsStatus,
  AiTranscribeProgressEvent,
  AiTranscribeResult,
  BatchLyricsProgressEvent,
  BatchPopulateLyricsArgs,
  BatchPopulateLyricsResult,
  BatchSyncDraftsResult,
  CacheQuality,
  InstalledVdjVideoFxPlugin,
  OnlineLyricsCandidate,
  SearchVdjSongsArgs,
  SearchVdjSongsResult,
  StemBundleEntry,
  SyncSongMapToVdjResult,
  VdjLibraryEditEntry,
  VdjRawSongMapResult,
  VdjTrackMeta,
  VideoCacheSummary,
} from '../shared/types';

export interface PickedMediaResult {
  path: string;
  name: string;
  size: number;
  kind: 'video' | 'audio';
  meta: VdjTrackMeta | null;
}

export interface UpdateCheckResult {
  available: boolean;
  currentVersion: string;
  latestVersion: string | null;
  notes: string | null;
  releaseUrl: string;
  canInstall: boolean;
  installMode?: 'nsis' | 'portable' | 'dev-repo' | 'tauri';
  authRequired?: boolean;
  message: string;
}

export interface UpdateProgressEvent {
  stage: 'downloading' | 'verifying' | 'installing';
  downloaded?: number;
  total?: number | null;
  message?: string;
}

export interface VdjDesktopApi {
  openVdjEditDialog: () => Promise<{ filePath: string; content: string } | null>;
  readTextFile: (filePath: string) => Promise<{ filePath: string; content: string }>;
  pickSaveVdjEditPath: (args: {
    defaultPath?: string;
  }) => Promise<{ filePath: string } | null>;
  writeTextFile: (args: {
    filePath: string;
    content: string;
  }) => Promise<{ filePath: string }>;
  pickMedia: (args?: {
    multi?: boolean;
    title?: string;
    kind?: 'all' | 'video' | 'audio';
  }) => Promise<PickedMediaResult[]>;
  statFile: (
    filePath: string
  ) => Promise<{ exists: boolean; size: number; name: string }>;
  listVdjLibraryEdits: (forceRefresh?: boolean) => Promise<VdjLibraryEditEntry[]>;
  searchVdjSongs: (args: SearchVdjSongsArgs) => Promise<SearchVdjSongsResult>;
  deleteVdjEditFile: (
    filePath: string
  ) => Promise<{ deleted: boolean; existed: boolean; trashed: boolean; filePath: string }>;
  renameVdjEditFile: (args: {
    filePath: string;
    newBaseName: string;
  }) => Promise<{ oldPath: string; newPath: string; fileName: string }>;
  lookupVdjTrackMeta: (filePath: string) => Promise<VdjTrackMeta | null>;
  lookupVdjLyrics: (args: {
    filePath?: string;
    audioSig?: string;
    editFilePath?: string;
  }) => Promise<{
    source: 'vdj-extra-db' | 'lrc-file' | 'edited';
    rawText: string;
    audioSig?: string;
    dbPath?: string;
    pendingSync?: boolean;
  } | null>;
  saveLrcFile: (args: {
    filePath?: string;
    defaultPath?: string;
    content: string;
  }) => Promise<{ filePath: string } | null>;
  syncLyricsToVdj: (args: {
    filePath?: string;
    editFilePath?: string;
    audioSig?: string;
    existingDbPath?: string;
    vdjWordsText: string;
    draftOnly?: boolean;
  }) => Promise<{
    ok: boolean;
    reason?: 'vdj-running' | 'no-audiosig' | 'no-db' | 'db-busy' | 'empty' | 'error' | 'draft-saved';
    message: string;
    extraDbPath?: string;
    backupPath?: string;
    audioSig?: string;
    wordCount?: number;
    removedSidecarLrcCount?: number;
  }>;
  syncAllPendingLyricDrafts: () => Promise<BatchSyncDraftsResult>;
  countPendingLyricDrafts: () => Promise<number>;
  lookupVdjSongMap: (args: {
    filePath?: string;
    audioSig?: string;
    editFilePath?: string;
    skipDraft?: boolean;
  }) => Promise<VdjRawSongMapResult | null>;
  syncSongMapToVdj: (args: {
    filePath?: string;
    editFilePath?: string;
    audioSig?: string;
    songMapAttr: string;
    draftOnly?: boolean;
    force?: boolean;
  }) => Promise<SyncSongMapToVdjResult>;
  syncAllPendingSongMapDrafts: () => Promise<BatchSyncDraftsResult>;
  countPendingSongMapDrafts: () => Promise<number>;
  searchOnlineLyrics: (args: {
    artist?: string;
    title?: string;
    fileName?: string;
    duration?: number;
  }) => Promise<OnlineLyricsCandidate[]>;
  getAiLyricsStatus: () => Promise<AiLyricsStatus>;
  downloadAiEngine: (variant: 'cpu' | 'cuda') => Promise<AiLyricsStatus>;
  downloadAiModel: (modelId: string) => Promise<AiLyricsStatus>;
  transcribeTrackLyrics: (args: {
    filePath: string;
    provider: 'local' | 'cloud';
    modelId?: string;
    useGpu?: boolean;
    language?: string;
    preferVocalStem?: boolean;
    explicitStemsPath?: string;
    promptHint?: string;
    cloudEndpoint?: string;
    cloudModel?: string;
    cloudApiKey?: string;
  }) => Promise<AiTranscribeResult>;
  cancelAiLyrics: () => Promise<void>;
  onAiDownloadProgress: (callback: (evt: AiDownloadProgressEvent) => void) => () => void;
  onAiTranscribeProgress: (callback: (evt: AiTranscribeProgressEvent) => void) => () => void;
  batchPopulateLyrics: (args: BatchPopulateLyricsArgs) => Promise<BatchPopulateLyricsResult>;
  cancelBatchPopulateLyrics: () => Promise<void>;
  onBatchLyricsProgress: (callback: (evt: BatchLyricsProgressEvent) => void) => () => void;
  listInstalledVideoFx: () => Promise<InstalledVdjVideoFxPlugin[]>;
  toMediaUrl: (filePath: string) => string;
  getCacheSummary: () => Promise<VideoCacheSummary | null>;
  inspectCacheSources: (sourcePaths: string[]) => Promise<VideoCacheSummary | null>;
  requestVideoCache: (sourcePaths: string[]) => Promise<VideoCacheSummary | null>;
  setCacheQuality: (quality: CacheQuality) => Promise<VideoCacheSummary | null>;
  cancelVideoCache: () => Promise<VideoCacheSummary | null>;
  clearVideoCache: () => Promise<VideoCacheSummary | null>;
  onCacheUpdated: (callback: (summary: VideoCacheSummary) => void) => () => void;
  getAllStems: () => Promise<Record<string, StemBundleEntry>>;
  prepareStems: (sourcePaths: string[]) => Promise<Record<string, StemBundleEntry>>;
  pickAndLinkStems: (sourcePath: string) => Promise<StemBundleEntry | null>;
  onStemsUpdated: (
    callback: (entries: Record<string, StemBundleEntry>) => void
  ) => () => void;
  getFullscreen: () => Promise<boolean>;
  toggleFullscreen: () => Promise<boolean>;
  minimizeWindow: () => Promise<void>;
  confirmCloseWindow: () => Promise<void>;
  onCloseRequested: (callback: () => void) => () => void;
  onFullscreenChanged: (callback: (isFs: boolean) => void) => () => void;
}

interface TauriGlobal {
  core?: {
    invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  };
  event?: {
    listen: <T = unknown>(
      event: string,
      handler: (event: { event: string; id: number; payload: T }) => void
    ) => Promise<() => void>;
  };
}

export interface BloodBootstrapConfig {
  apiBase: string;
  mediaBase: string;
  token: string;
  /** Scoped token for query-string media/SSE URLs; never grants RPC access. */
  queryToken?: string;
  version: string;
  /** True when hosted inside Blood Soup's native Win32 + WebView2 desktop window. */
  nativeWindow?: boolean;
}

declare global {
  interface Window {
    vdjApi?: VdjDesktopApi;
    __TAURI__?: TauriGlobal;
    __REMIX_SOUP_MEDIA_BASE__?: string;
    __REMIX_SOUP_BLOOD__?: BloodBootstrapConfig;
  }
}
