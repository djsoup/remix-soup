import type {
  AiDownloadProgressEvent,
  AiLyricsStatus,
  AiTranscribeProgressEvent,
  AiTranscribeResult,
  BatchLyricsProgressEvent,
  BatchPopulateLyricsResult,
  BatchSyncDraftsResult,
  CacheQuality,
  InstalledVdjVideoFxPlugin,
  OnlineLyricsCandidate,
  SearchVdjSongsResult,
  StemBundleEntry,
  VdjLibraryEditEntry,
  VdjTrackMeta,
  VideoCacheSummary,
} from '../shared/types';
import type {
  PickedMediaResult,
  UpdateCheckResult,
  UpdateProgressEvent,
  VdjDesktopApi,
} from './vite-env';
import {
  checkForBloodUpdate,
  getBloodAppVersion,
  installBloodUpdate,
  IS_BLOOD,
  notifyBloodAppReady,
  onBloodCheckUpdatesRequested,
  onBloodUpdateProgress,
  openBloodExternalUrl,
  syncBloodWindowTheme,
} from './bloodBridge';

export const IS_TAURI = Boolean(
  typeof window !== 'undefined' &&
    window.__TAURI__ &&
    window.__TAURI__.core &&
    typeof window.__TAURI__.core.invoke === 'function'
);

function invokeTauri<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!IS_TAURI || !window.__TAURI__?.core?.invoke) {
    return Promise.reject(new Error('Tauri runtime is not available'));
  }
  return window.__TAURI__.core.invoke<T>(cmd, args);
}

function subscribeTauriEvent<T>(eventName: string, callback: (payload: T) => void): () => void {
  const listen = window.__TAURI__?.event?.listen;
  if (!IS_TAURI || typeof listen !== 'function') {
    return () => {};
  }
  let disposed = false;
  let unlisten: (() => void) | null = null;
  listen<T>(eventName, (evt) => {
    if (!disposed) {
      callback(evt.payload);
    }
  })
    .then((fn) => {
      if (disposed) {
        fn();
      } else {
        unlisten = fn;
      }
    })
    .catch(() => {});

  return () => {
    disposed = true;
    if (unlisten) {
      unlisten();
      unlisten = null;
    }
  };
}

let externalInterceptorInstalled = false;

function installExternalLinkGuard(): void {
  if (externalInterceptorInstalled || !IS_TAURI) return;
  externalInterceptorInstalled = true;
  document.addEventListener('click', (e) => {
    const target = e.target as HTMLElement | null;
    const link = target?.closest?.('a[target="_blank"][href^="http"]') as HTMLAnchorElement | null;
    if (!link) return;
    e.preventDefault();
    void openExternalUrl(link.href).catch(() => {});
  });
}

export function installTauriVdjApi(): void {
  if (!IS_TAURI) return;

  installExternalLinkGuard();

  const api: VdjDesktopApi = {
    openVdjEditDialog: () =>
      invokeTauri<{ filePath: string; content: string } | null>('open_vdj_edit_dialog'),

    readTextFile: (filePath: string) =>
      invokeTauri<{ filePath: string; content: string }>('read_text_file', { filePath }),

    pickSaveVdjEditPath: (args: { defaultPath?: string }) =>
      invokeTauri<{ filePath: string } | null>('pick_save_vdj_edit_path', {
        defaultPath: args.defaultPath ?? null,
      }),

    writeTextFile: (args: { filePath: string; content: string }) =>
      invokeTauri<{ filePath: string }>('write_text_file', {
        filePath: args.filePath,
        content: args.content,
      }),

    pickMedia: (args) =>
      invokeTauri<PickedMediaResult[]>('pick_media', { args: args ?? null }),

    statFile: (filePath: string) =>
      invokeTauri<{ exists: boolean; size: number; name: string }>('stat_file', { filePath }),

    listVdjLibraryEdits: (forceRefresh?: boolean) =>
      invokeTauri<VdjLibraryEditEntry[]>('list_vdj_library_edits', {
        forceRefresh: Boolean(forceRefresh),
      }),

    searchVdjSongs: (args) =>
      invokeTauri<SearchVdjSongsResult>('search_vdj_songs', { args }),

    deleteVdjEditFile: (filePath: string) =>
      invokeTauri<{ deleted: boolean; existed: boolean; trashed: boolean; filePath: string }>(
        'delete_vdj_edit_file',
        { filePath }
      ),

    renameVdjEditFile: (args: { filePath: string; newBaseName: string }) =>
      invokeTauri<{ oldPath: string; newPath: string; fileName: string }>('rename_vdj_edit_file', {
        filePath: args.filePath,
        newBaseName: args.newBaseName,
      }),

    lookupVdjTrackMeta: (filePath: string) =>
      invokeTauri<VdjTrackMeta | null>('lookup_vdj_track_meta', { filePath }),

    lookupVdjLyrics: (args) =>
      invokeTauri<{
        source: 'vdj-extra-db' | 'lrc-file' | 'edited';
        rawText: string;
        audioSig?: string;
        dbPath?: string;
        pendingSync?: boolean;
      } | null>('lookup_vdj_lyrics', { args }),

    saveLrcFile: (args) =>
      invokeTauri<{ filePath: string } | null>('save_lrc_file', { args }),

    syncLyricsToVdj: (args) =>
      invokeTauri<{
        ok: boolean;
        reason?: 'vdj-running' | 'no-audiosig' | 'no-db' | 'db-busy' | 'empty' | 'error' | 'draft-saved';
        message: string;
        extraDbPath?: string;
        backupPath?: string;
        audioSig?: string;
        wordCount?: number;
        removedSidecarLrcCount?: number;
      }>('sync_lyrics_to_extra_db', { args }),

    syncAllPendingLyricDrafts: () =>
      invokeTauri<BatchSyncDraftsResult>('sync_all_pending_lyric_drafts'),

    countPendingLyricDrafts: () =>
      invokeTauri<number>('count_pending_lyric_drafts'),

    lookupVdjSongMap: () => Promise.resolve(null),

    syncSongMapToVdj: () =>
      Promise.resolve({
        ok: false,
        reason: 'error' as const,
        message: 'Song Maps sync requires the Blood Soup backend.',
      }),

    syncAllPendingSongMapDrafts: () =>
      Promise.resolve({
        ok: true,
        syncedCount: 0,
        skippedNoSigCount: 0,
        failedCount: 0,
        message: 'No pending Song Map drafts.',
        backupPaths: [],
      }),

    countPendingSongMapDrafts: () => Promise.resolve(0),

    searchOnlineLyrics: (args) =>
      invokeTauri<OnlineLyricsCandidate[]>('search_online_lyrics', { args }),

    getAiLyricsStatus: () =>
      invokeTauri<AiLyricsStatus>('ai_lyrics_get_status'),

    downloadAiEngine: (variant) =>
      invokeTauri<AiLyricsStatus>('ai_lyrics_download_engine', { variant }),

    downloadAiModel: (modelId) =>
      invokeTauri<AiLyricsStatus>('ai_lyrics_download_model', { modelId }),

    transcribeTrackLyrics: (args) =>
      invokeTauri<AiTranscribeResult>('ai_lyrics_transcribe_track', { args }),

    cancelAiLyrics: () =>
      invokeTauri<void>('ai_lyrics_cancel'),

    onAiDownloadProgress: (callback) =>
      subscribeTauriEvent<AiDownloadProgressEvent>('ai-lyrics:download-progress', callback),

    onAiTranscribeProgress: (callback) =>
      subscribeTauriEvent<AiTranscribeProgressEvent>('ai-lyrics:progress', callback),

    batchPopulateLyrics: (args) =>
      invokeTauri<BatchPopulateLyricsResult>('batch_populate_lyrics', { args }),

    cancelBatchPopulateLyrics: () =>
      invokeTauri<void>('batch_populate_lyrics_cancel'),

    onBatchLyricsProgress: (callback) =>
      subscribeTauriEvent<BatchLyricsProgressEvent>('lyrics-batch:progress', callback),

    listInstalledVideoFx: () =>
      invokeTauri<InstalledVdjVideoFxPlugin[]>('list_installed_video_fx'),

    toMediaUrl: (filePath: string): string => {
      const base = window.__REMIX_SOUP_MEDIA_BASE__ ?? '';
      return base ? `${base}/media?path=${encodeURIComponent(filePath)}` : filePath;
    },

    getCacheSummary: () => invokeTauri<VideoCacheSummary | null>('cache_get_summary'),

    inspectCacheSources: (sourcePaths: string[]) =>
      invokeTauri<VideoCacheSummary | null>('cache_inspect', { sourcePaths }),

    requestVideoCache: (sourcePaths: string[]) =>
      invokeTauri<VideoCacheSummary | null>('cache_request', { sourcePaths }),

    setCacheQuality: (quality: CacheQuality) =>
      invokeTauri<VideoCacheSummary | null>('cache_set_quality', { quality }),

    cancelVideoCache: () => invokeTauri<VideoCacheSummary | null>('cache_cancel'),

    clearVideoCache: () => invokeTauri<VideoCacheSummary | null>('cache_clear'),

    onCacheUpdated: (callback) => subscribeTauriEvent<VideoCacheSummary>('cache:updated', callback),

    getAllStems: () => invokeTauri<Record<string, StemBundleEntry>>('stems_get_all'),

    prepareStems: (sourcePaths: string[]) =>
      invokeTauri<Record<string, StemBundleEntry>>('stems_prepare', { sourcePaths }),

    pickAndLinkStems: (sourcePath: string) =>
      invokeTauri<StemBundleEntry | null>('stems_pick_and_link', { sourcePath }),

    onStemsUpdated: (callback) =>
      subscribeTauriEvent<Record<string, StemBundleEntry>>('stems:updated', callback),

    getFullscreen: () => invokeTauri<boolean>('window_get_fullscreen'),

    toggleFullscreen: () => invokeTauri<boolean>('window_toggle_fullscreen'),

    minimizeWindow: () => invokeTauri<void>('window_minimize'),

    confirmCloseWindow: () => invokeTauri<void>('window_confirm_close'),

    onCloseRequested: (callback) =>
      subscribeTauriEvent<void>('app://close-requested', callback),

    onFullscreenChanged: (callback) =>
      subscribeTauriEvent<boolean>('window:fullscreenChanged', (isFs) => callback(Boolean(isFs))),
  };

  window.vdjApi = api;
}

export function notifyAppReady(): void {
  if (IS_BLOOD) {
    notifyBloodAppReady();
    return;
  }
  if (!IS_TAURI) return;
  void invokeTauri('app_ready').catch(() => {});
}

export function syncNativeWindowTheme(mode: 'system' | 'light' | 'dark'): void {
  if (IS_BLOOD) {
    syncBloodWindowTheme(mode);
    return;
  }
  if (!IS_TAURI) return;
  void invokeTauri('set_window_theme', { mode }).catch(() => {});
}

export function getAppVersion(): Promise<string> {
  if (IS_BLOOD) return getBloodAppVersion();
  if (!IS_TAURI) return Promise.resolve('1.0.0');
  return invokeTauri<string>('get_app_version');
}

export function openExternalUrl(url: string): Promise<void> {
  if (IS_BLOOD) return openBloodExternalUrl(url);
  if (!IS_TAURI) return Promise.resolve();
  return invokeTauri<void>('open_external_url', { url });
}

export function checkForDesktopUpdate(githubToken?: string): Promise<UpdateCheckResult> {
  if (IS_BLOOD) return checkForBloodUpdate(githubToken);
  return invokeTauri<UpdateCheckResult>('check_for_update', {
    githubToken: githubToken?.trim() ? githubToken.trim() : null,
  });
}

export function installDesktopUpdate(): Promise<void> {
  if (IS_BLOOD) return installBloodUpdate();
  return invokeTauri<void>('install_update');
}

export function onCheckUpdatesRequested(callback: () => void): () => void {
  if (IS_BLOOD) return onBloodCheckUpdatesRequested(callback);
  return subscribeTauriEvent<void>('app://check-updates', callback);
}

export function onUpdateProgress(callback: (evt: UpdateProgressEvent) => void): () => void {
  if (IS_BLOOD) return onBloodUpdateProgress(callback);
  return subscribeTauriEvent<UpdateProgressEvent>('app://update-progress', callback);
}
