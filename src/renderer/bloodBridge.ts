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
  SyncSongMapToVdjResult,
  VdjLibraryEditEntry,
  VdjRawSongMapResult,
  VdjTrackMeta,
  VideoCacheSummary,
} from '../shared/types';
import type {
  BloodBootstrapConfig,
  PickedMediaResult,
  UpdateCheckResult,
  UpdateProgressEvent,
  VdjDesktopApi,
} from './vite-env';

function getBloodConfig(): BloodBootstrapConfig | null {
  if (typeof window === 'undefined') return null;
  const cfg = window.__REMIX_SOUP_BLOOD__;
  if (!cfg || typeof cfg.apiBase !== 'string' || !cfg.apiBase) return null;
  const fallbackToken =
    !cfg.token && typeof window.location?.search === 'string'
      ? new URLSearchParams(window.location.search).get('token') ?? ''
      : cfg.token;
  return {
    apiBase: cfg.apiBase.replace(/\/+$/, ''),
    mediaBase: (cfg.mediaBase || cfg.apiBase).replace(/\/+$/, ''),
    token: fallbackToken,
    queryToken: cfg.queryToken ?? fallbackToken,
    version: cfg.version || '1.0.0-blood',
    nativeWindow: Boolean(cfg.nativeWindow),
  };
}

export const IS_BLOOD = Boolean(getBloodConfig());
export const IS_BLOOD_NATIVE_WINDOW = Boolean(getBloodConfig()?.nativeWindow);

export async function invokeBlood<T>(
  cmd: string,
  args?: Record<string, unknown>
): Promise<T> {
  const cfg = getBloodConfig();
  if (!cfg) {
    throw new Error('Blood backend runtime is not available');
  }
  const resp = await fetch(`${cfg.apiBase}/api/${encodeURIComponent(cmd)}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Remix-Token': cfg.token,
    },
    body: JSON.stringify(args ?? {}),
  });

  const rawText = await resp.text();
  let parsed: unknown = null;
  if (rawText.length > 0) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = rawText;
    }
  }

  if (!resp.ok) {
    const errMsg =
      parsed && typeof parsed === 'object' && 'error' in parsed && typeof (parsed as { error?: unknown }).error === 'string'
        ? (parsed as { error: string }).error
        : `Blood RPC ${cmd} failed (HTTP ${resp.status})`;
    throw new Error(errMsg);
  }

  return parsed as T;
}

type SseListener = (payload: unknown) => void;
const sseListeners = new Map<string, Set<SseListener>>();
let sharedEventSource: EventSource | null = null;
const boundEventNames = new Set<string>();

function ensureEventSource(): EventSource | null {
  const cfg = getBloodConfig();
  if (!cfg || !(cfg.queryToken || cfg.token) || typeof EventSource === 'undefined') return null;
  if (sharedEventSource) return sharedEventSource;

  const url = `${cfg.apiBase}/events?token=${encodeURIComponent(cfg.queryToken || cfg.token)}`;
  const es = new EventSource(url);
  sharedEventSource = es;

  for (const name of sseListeners.keys()) {
    attachSseEventName(es, name);
  }
  return es;
}

function attachSseEventName(es: EventSource, eventName: string): void {
  if (boundEventNames.has(eventName)) return;
  boundEventNames.add(eventName);
  es.addEventListener(eventName, (evt: Event) => {
    const msg = evt as MessageEvent<string>;
    let payload: unknown = msg.data;
    if (typeof msg.data === 'string' && msg.data.length > 0) {
      try {
        payload = JSON.parse(msg.data);
      } catch {
        payload = msg.data;
      }
    }
    const set = sseListeners.get(eventName);
    if (!set) return;
    for (const cb of set) {
      try {
        cb(payload);
      } catch {
        // ignore listener errors
      }
    }
  });
}

export function subscribeBloodEvent<T>(
  eventName: string,
  callback: (payload: T) => void
): () => void {
  if (!getBloodConfig()) return () => {};
  let set = sseListeners.get(eventName);
  if (!set) {
    set = new Set();
    sseListeners.set(eventName, set);
  }
  const wrapped: SseListener = (payload) => callback(payload as T);
  set.add(wrapped);

  const es = ensureEventSource();
  if (es) {
    attachSseEventName(es, eventName);
  }

  return () => {
    set?.delete(wrapped);
  };
}

let bloodExternalInterceptorInstalled = false;

function installBloodExternalLinkGuard(): void {
  if (bloodExternalInterceptorInstalled || !getBloodConfig()) return;
  bloodExternalInterceptorInstalled = true;
  document.addEventListener('click', (e) => {
    const target = e.target as HTMLElement | null;
    const link = target?.closest?.('a[target="_blank"][href^="http"]') as HTMLAnchorElement | null;
    if (!link) return;
    e.preventDefault();
    void openBloodExternalUrl(link.href).catch(() => {});
  });
}

export function installBloodVdjApi(): void {
  const cfg = getBloodConfig();
  if (!cfg) return;

  installBloodExternalLinkGuard();
  window.__REMIX_SOUP_MEDIA_BASE__ = cfg.mediaBase;

  const api: VdjDesktopApi = {
    openVdjEditDialog: () =>
      invokeBlood<{ filePath: string; content: string } | null>('open_vdj_edit_dialog'),

    readTextFile: (filePath: string) =>
      invokeBlood<{ filePath: string; content: string }>('read_text_file', { filePath }),

    pickSaveVdjEditPath: (args: { defaultPath?: string }) =>
      invokeBlood<{ filePath: string } | null>('pick_save_vdj_edit_path', {
        defaultPath: args.defaultPath ?? null,
      }),

    writeTextFile: (args: { filePath: string; content: string }) =>
      invokeBlood<{ filePath: string }>('write_text_file', {
        filePath: args.filePath,
        content: args.content,
      }),

    pickMedia: (args) =>
      invokeBlood<PickedMediaResult[]>('pick_media', { args: args ?? null }),

    statFile: (filePath: string) =>
      invokeBlood<{ exists: boolean; size: number; name: string }>('stat_file', { filePath }),

    listVdjLibraryEdits: (forceRefresh?: boolean) =>
      invokeBlood<VdjLibraryEditEntry[]>('list_vdj_library_edits', {
        forceRefresh: Boolean(forceRefresh),
      }),

    searchVdjSongs: (args) =>
      invokeBlood<SearchVdjSongsResult>('search_vdj_songs', { args }),

    deleteVdjEditFile: (filePath: string) =>
      invokeBlood<{ deleted: boolean; existed: boolean; trashed: boolean; filePath: string }>(
        'delete_vdj_edit_file',
        { filePath }
      ),

    renameVdjEditFile: (args: { filePath: string; newBaseName: string }) =>
      invokeBlood<{ oldPath: string; newPath: string; fileName: string }>('rename_vdj_edit_file', {
        filePath: args.filePath,
        newBaseName: args.newBaseName,
      }),

    lookupVdjTrackMeta: (filePath: string) =>
      invokeBlood<VdjTrackMeta | null>('lookup_vdj_track_meta', { filePath }),

    lookupVdjLyrics: (args) =>
      invokeBlood<{
        source: 'vdj-extra-db' | 'lrc-file' | 'edited';
        rawText: string;
        audioSig?: string;
        dbPath?: string;
        pendingSync?: boolean;
      } | null>('lookup_vdj_lyrics', { args }),

    saveLrcFile: (args) =>
      invokeBlood<{ filePath: string } | null>('save_lrc_file', { args }),

    syncLyricsToVdj: (args) =>
      invokeBlood<{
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
      invokeBlood<BatchSyncDraftsResult>('sync_all_pending_lyric_drafts'),

    countPendingLyricDrafts: () =>
      invokeBlood<number>('count_pending_lyric_drafts'),

    lookupVdjSongMap: (args) =>
      invokeBlood<VdjRawSongMapResult | null>('lookup_vdj_song_map', { args }),

    syncSongMapToVdj: (args) =>
      invokeBlood<SyncSongMapToVdjResult>('sync_song_map_to_vdj', { args }),

    syncAllPendingSongMapDrafts: () =>
      invokeBlood<BatchSyncDraftsResult>('sync_all_pending_song_map_drafts'),

    countPendingSongMapDrafts: () =>
      invokeBlood<number>('count_pending_song_map_drafts'),

    searchOnlineLyrics: (args) =>
      invokeBlood<OnlineLyricsCandidate[]>('search_online_lyrics', { args }),

    getAiLyricsStatus: () =>
      invokeBlood<AiLyricsStatus>('ai_lyrics_get_status'),

    downloadAiEngine: (variant) =>
      invokeBlood<AiLyricsStatus>('ai_lyrics_download_engine', { variant }),

    downloadAiModel: (modelId) =>
      invokeBlood<AiLyricsStatus>('ai_lyrics_download_model', { modelId }),

    transcribeTrackLyrics: (args) =>
      invokeBlood<AiTranscribeResult>('ai_lyrics_transcribe_track', { args }),

    cancelAiLyrics: () =>
      invokeBlood<void>('ai_lyrics_cancel'),

    onAiDownloadProgress: (callback) =>
      subscribeBloodEvent<AiDownloadProgressEvent>('ai-lyrics:download-progress', callback),

    onAiTranscribeProgress: (callback) =>
      subscribeBloodEvent<AiTranscribeProgressEvent>('ai-lyrics:progress', callback),

    batchPopulateLyrics: (args) =>
      invokeBlood<BatchPopulateLyricsResult>('batch_populate_lyrics', { args }),

    cancelBatchPopulateLyrics: () =>
      invokeBlood<void>('batch_populate_lyrics_cancel'),

    onBatchLyricsProgress: (callback) =>
      subscribeBloodEvent<BatchLyricsProgressEvent>('lyrics-batch:progress', callback),

    listInstalledVideoFx: () =>
      invokeBlood<InstalledVdjVideoFxPlugin[]>('list_installed_video_fx'),

    toMediaUrl: (filePath: string): string => {
      const live = getBloodConfig();
      if (!live) return filePath;
      const base = live.mediaBase || live.apiBase;
      const qs = `path=${encodeURIComponent(filePath)}&token=${encodeURIComponent(live.queryToken || live.token)}`;
      return `${base}/media?${qs}`;
    },

    getCacheSummary: () => invokeBlood<VideoCacheSummary | null>('cache_get_summary'),

    inspectCacheSources: (sourcePaths: string[]) =>
      invokeBlood<VideoCacheSummary | null>('cache_inspect', { sourcePaths }),

    requestVideoCache: (sourcePaths: string[]) =>
      invokeBlood<VideoCacheSummary | null>('cache_request', { sourcePaths }),

    setCacheQuality: (quality: CacheQuality) =>
      invokeBlood<VideoCacheSummary | null>('cache_set_quality', { quality }),

    cancelVideoCache: () => invokeBlood<VideoCacheSummary | null>('cache_cancel'),

    clearVideoCache: () => invokeBlood<VideoCacheSummary | null>('cache_clear'),

    onCacheUpdated: (callback) => subscribeBloodEvent<VideoCacheSummary>('cache:updated', callback),

    getAllStems: () => invokeBlood<Record<string, StemBundleEntry>>('stems_get_all'),

    prepareStems: (sourcePaths: string[]) =>
      invokeBlood<Record<string, StemBundleEntry>>('stems_prepare', { sourcePaths }),

    pickAndLinkStems: (sourcePath: string) =>
      invokeBlood<StemBundleEntry | null>('stems_pick_and_link', { sourcePath }),

    onStemsUpdated: (callback) =>
      subscribeBloodEvent<Record<string, StemBundleEntry>>('stems:updated', callback),

    getFullscreen: async () => {
      if (getBloodConfig()?.nativeWindow) {
        return invokeBlood<boolean>('window_get_fullscreen');
      }
      if (typeof document !== 'undefined' && document.fullscreenEnabled) {
        return Boolean(document.fullscreenElement);
      }
      return invokeBlood<boolean>('window_get_fullscreen');
    },

    toggleFullscreen: async () => {
      if (getBloodConfig()?.nativeWindow) {
        return invokeBlood<boolean>('window_toggle_fullscreen');
      }
      if (typeof document !== 'undefined' && document.fullscreenEnabled) {
        try {
          if (document.fullscreenElement) {
            await document.exitFullscreen();
            return false;
          }
          await document.documentElement.requestFullscreen();
          return true;
        } catch {
          // Fall back to server state toggle
        }
      }
      return invokeBlood<boolean>('window_toggle_fullscreen');
    },

    minimizeWindow: () => invokeBlood<void>('window_minimize'),

    confirmCloseWindow: async () => {
      await invokeBlood<void>('window_confirm_close').catch(() => {});
      if (typeof window !== 'undefined' && !getBloodConfig()?.nativeWindow) {
        window.close();
      }
    },

    onCloseRequested: (callback) =>
      subscribeBloodEvent<void>('app://close-requested', callback),

    onFullscreenChanged: (callback) => {
      const unsubSse = subscribeBloodEvent<boolean>('window:fullscreenChanged', (isFs) =>
        callback(Boolean(isFs))
      );
      if (typeof document === 'undefined') return unsubSse;
      const onDomFs = () => callback(Boolean(document.fullscreenElement));
      document.addEventListener('fullscreenchange', onDomFs);
      return () => {
        unsubSse();
        document.removeEventListener('fullscreenchange', onDomFs);
      };
    },
  };

  window.vdjApi = api;
  // Open SSE stream proactively so progress/window events are live immediately
  ensureEventSource();
}

export function notifyBloodAppReady(): void {
  if (!getBloodConfig()) return;
  void invokeBlood('app_ready').catch(() => {});
}

export function syncBloodWindowTheme(mode: 'system' | 'light' | 'dark'): void {
  if (!getBloodConfig()) return;
  void invokeBlood('set_window_theme', { mode }).catch(() => {});
}

export function getBloodAppVersion(): Promise<string> {
  const cfg = getBloodConfig();
  if (!cfg) return Promise.resolve('1.0.0-blood');
  return invokeBlood<string>('get_app_version').catch(() => cfg.version);
}

export function openBloodExternalUrl(url: string): Promise<void> {
  if (!getBloodConfig()) return Promise.resolve();
  return invokeBlood<void>('open_external_url', { url });
}

export function checkForBloodUpdate(githubToken?: string): Promise<UpdateCheckResult> {
  return invokeBlood<UpdateCheckResult>('check_for_update', {
    githubToken: githubToken?.trim() ? githubToken.trim() : null,
  });
}

export function installBloodUpdate(): Promise<void> {
  return invokeBlood<void>('install_update');
}

export function onBloodCheckUpdatesRequested(callback: () => void): () => void {
  return subscribeBloodEvent<void>('app://check-updates', callback);
}

export function onBloodUpdateProgress(callback: (evt: UpdateProgressEvent) => void): () => void {
  return subscribeBloodEvent<UpdateProgressEvent>('app://update-progress', callback);
}
