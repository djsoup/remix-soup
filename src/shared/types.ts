export type AppTheme = 'marrow' | 'club' | 'bone';

export type AudioEditKind = 'cut' | 'mutevocal' | 'reverse' | 'loop';

export interface AudioEditClip {
  id: string;
  kind: AudioEditKind;
  /** Position on the source audio timeline in seconds */
  pos: number;
  /** Length on the source audio timeline in seconds */
  length: number;
  /** For 'loop' edits: total play count (e.g. loop="3" repeats the section) */
  loop?: number;
  /** Optional extra attributes preserved verbatim on round-trip */
  extraAttrs?: Record<string, string>;
}

export type VideoClipMode = 'normal' | 'stretch';

export interface VideoEditClip {
  id: string;
  /** Video layer index (0 = V1 bottom, 1 = V2 middle, 2 = V3 top...) */
  layer: number;
  /** Position on the timeline in seconds */
  pos: number;
  /** Duration on the timeline in seconds */
  length: number;
  /** Absolute file path to the video file */
  source: string;
  /** File size in bytes (VirtualDJ uses this to verify the file) */
  sourcesize: number;
  /** Start offset inside the source video file in seconds */
  sourcepos: number;
  /** Source duration in seconds (used when mode === 'stretch') */
  sourcelen?: number;
  /** 'normal' plays at 1x speed; 'stretch' scales playback rate to sourcelen / length */
  mode: VideoClipMode;
  /** Optional extra attributes preserved verbatim on round-trip */
  extraAttrs?: Record<string, string>;
}

export interface VideoLayerState {
  index: number;
  name: string;
  visible: boolean;
  audioMuted: boolean;
  audioSolo: boolean;
  audioVolume: number;
  stemMode: StemMode;
}

export interface VdjCuePoint {
  name?: string;
  pos: number;
  num?: number;
  type: string;
  point?: string;
  color?: string;
  action?: string;
  size?: number;
  bpm?: number;
}

export interface VdjTrackMeta {
  filePath?: string;
  fileSize?: number;
  author?: string;
  title?: string;
  genre?: string;
  remix?: string;
  key?: string;
  /** VirtualDJ stores Bpm as seconds-per-beat (e.g., 0.5 = 120 BPM) */
  beatDuration?: number;
  /** Derived BPM = 60 / beatDuration */
  bpm?: number;
  /** Beatgrid phase anchor in seconds */
  phase?: number;
  /** Primary beatgrid POI position in seconds */
  beatgridPos?: number;
  songLength?: number;
  /** VirtualDJ URL-safe Base64 audio fingerprint used as 18-byte lid key in extra.db */
  audioSig?: string;
  /** VirtualDJ native `<Scan SongMap="pos:code,..." />` attribute string */
  songMap?: string;
  cues: VdjCuePoint[];
  /** Verbatim <Song>...</Song> XML from VirtualDJ database.xml for lossless <dbi> export */
  rawSongXml?: string;
}

export interface LyricWord {
  id: string;
  start: number;
  end: number;
  text: string;
  explicit?: boolean;
}

export interface LyricLine {
  id: string;
  start: number;
  end: number;
  words: LyricWord[];
  text: string;
  hasExplicit?: boolean;
}

export interface TrackLyricsData {
  source: 'vdj-extra-db' | 'lrc-file' | 'edited' | 'online' | 'ai-whisper';
  audioSig?: string;
  dbPath?: string;
  words: LyricWord[];
  lines: LyricLine[];
}

export type BuiltInVideoFxPresetId =
  | 'colorize'
  | 'negative'
  | 'strobe'
  | 'blur'
  | 'boom'
  | 'shake'
  | 'blur_bars'
  | 'video_rotation'
  | 'sepia'
  | 'solarize'
  | 'mirror'
  | 'boombastic'
  | 'chromatic'
  | 'colorpop'
  | 'frostbite'
  | 'heatwave'
  | 'pixelize'
  | 'retrovision'
  | 'soup'
  | 'custom';

/** Built-in preset ID or dynamically discovered VirtualDJ plugin ID (`plugin_<slug>`) */
export type VideoFxPresetId = BuiltInVideoFxPresetId | (string & {});

export interface InstalledVdjVideoFxPlugin {
  id: string;
  vdjName: string;
  label: string;
  dllPath: string;
  iniPath?: string;
  sliders: Array<{
    index: number;
    label: string;
    defaultValue: number;
    format: 'percent' | 'degrees' | 'off-percent' | 'bipolar-percent';
  }>;
  buttons: Array<{
    index: number;
    label: string;
    defaultOn: boolean;
  }>;
}

export type VdjFxScriptSyntax = 'effect_active' | 'video_fx_select' | 'custom';

export interface VideoFxActionClip {
  id: string;
  preset: VideoFxPresetId;
  /** Exact VirtualDJ effect name used in VDJScript (e.g., "colorize", "negative") */
  vdjName: string;
  /** Display label shown on timeline & POI Name (e.g., "Colorize") */
  label: string;
  /** Timeline start position where the ON Action POI fires (seconds) */
  pos: number;
  /** Duration until the OFF Action POI fires (seconds) */
  length: number;
  /** VDJScript syntax style */
  syntax: VdjFxScriptSyntax;
  /** Legacy single slider 1 value 0..100 (kept in sync with sliders[1]) */
  sliderValue?: number;
  /** Multi-slider values indexed by 1-based VirtualDJ slider number (e.g. Colorize 1..5) */
  sliders?: Record<number, number>;
  /** Custom ON VDJScript when syntax === 'custom' */
  customOnAction?: string;
  /** Custom OFF VDJScript when syntax === 'custom' */
  customOffAction?: string;
}

export type SongMapKind =
  | 'intro'
  | 'outro'
  | 'buildup'
  | 'drop'
  | 'groove'
  | 'breakdown'
  | 'prechorus'
  | 'postchorus'
  | 'chorus'
  | 'verse'
  | 'bridge'
  | 'break'
  | 'instrumental'
  | 'custom';

export interface SongMapMarker {
  id: string;
  kind: SongMapKind;
  /** Display label / POI Name exported in `<Scan SongMap="..." />` & `<Poi Type="remix" />` */
  name: string;
  /** Timeline start position in seconds */
  pos: number;
  /** Display hex color (e.g., "#4a86e6") */
  color: string;
  /** VirtualDJ 32-bit ARGB decimal color string (e.g., "4283074278") */
  vdjColor: string;
}

export interface VdjRawSongMapResult {
  source: 'draft' | 'vdj-database-xml' | 'vdj-extra-db';
  format: 'scan-attr' | 'extra-db-json';
  rawData: string;
  audioSig?: string;
  dbPath?: string;
  pendingSync?: boolean;
}

export interface SyncSongMapToVdjResult {
  ok: boolean;
  reason?: 'vdj-running' | 'no-track' | 'no-db' | 'not-in-db' | 'empty' | 'error' | 'draft-saved';
  message: string;
  dbPath?: string;
  backupPath?: string;
  sectionCount?: number;
}

export type AutomixPointKind =
  | 'realStart'
  | 'cutStart'
  | 'fadeStart'
  | 'tempoStart'
  | 'tempoEnd'
  | 'fadeEnd'
  | 'cutEnd'
  | 'realEnd';

export interface AutomixPoiMarker {
  id: string;
  /** VirtualDJ Automix Point attribute (e.g., "fadeStart", "tempoEnd", "realEnd") */
  point: AutomixPointKind;
  /** Timeline position in seconds */
  pos: number;
}

export interface VdjEditDocument {
  /** Path to the base audio or video source file */
  source: string;
  /** Byte size of the base source file */
  sourcesize: number;
  /** Extra root <edit> attributes preserved on round-trip */
  extraEditAttrs?: Record<string, string>;
  /** Track Cleaner / audio timeline edits (<audio>) */
  audioEdits: AudioEditClip[];
  /** Raw unknown child elements inside <audio> preserved verbatim */
  rawAudioElements: string[];
  /** Multi-layer video remix / overlay timeline clips (<video>) */
  videoClips: VideoEditClip[];
  /** Number of video layers in the NLE workspace (min 2 so multi-layer is ready immediately) */
  videoLayerCount: number;
  /** Video FX Action POI spans (exported as paired Type="action" On/Off <Poi> tags in <dbi>) */
  videoFxClips: VideoFxActionClip[];
  /** VirtualDJ Song Map sections (exported as `<Scan SongMap="..." />` & `Type="remix"` POIs in `<dbi>`) */
  songMaps: SongMapMarker[];
  /** VirtualDJ Automix markers (exported as Type="automix" Point="..." <Poi> tags in <dbi>) */
  automixPois?: AutomixPoiMarker[];
  /** Synced lyrics loaded from VirtualDJ extra.db / .lrc and editable on the timeline */
  lyrics?: TrackLyricsData | null;
  /** Whether lyrics were edited in this session (prompts sidecar .lrc save) */
  lyricsEdited?: boolean;
  /** Raw unknown child elements inside <video> preserved verbatim */
  rawVideoElements: string[];
  /** Raw <dbi>...</dbi> XML block preserved verbatim */
  rawDbiXml?: string;
  /** Parsed metadata from <dbi> (or VDJ database.xml lookup) */
  meta: VdjTrackMeta;
}

export interface MediaBinItem {
  id: string;
  path: string;
  name: string;
  size: number;
  kind: 'video' | 'audio';
  duration?: number;
  bpm?: number;
  beatDuration?: number;
  beatgridPos?: number;
  isBaseSource?: boolean;
}

export interface VdjLibraryEditEntry {
  filePath: string;
  fileName: string;
  fileSize: number;
  author?: string;
  title?: string;
  songLength?: number;
  bpm?: number;
  exists: boolean;
}

export type SnapDivision = 0 | 0.25 | 0.5 | 1 | 2 | 4 | 8;

export type EditTool = 'select' | 'ripple' | 'razor' | 'slip' | 'stretch';

export type SelectionTarget =
  | { kind: 'video'; id: string }
  | { kind: 'audio'; id: string }
  | { kind: 'vfx'; id: string }
  | { kind: 'songmap'; id: string }
  | { kind: 'automix'; id: string }
  | { kind: 'lyric'; id: string; wordId?: string }
  | null;

export type SelectionItem = NonNullable<SelectionTarget>;

export type TimelineClipboardItem =
  | { kind: 'video'; clip: VideoEditClip }
  | { kind: 'vfx'; clip: VideoFxActionClip }
  | { kind: 'audio'; clip: AudioEditClip }
  | { kind: 'songmap'; clip: SongMapMarker }
  | { kind: 'automix'; clip: AutomixPoiMarker }
  | { kind: 'lyric'; clip: LyricLine };

export type CacheQuality = '540p' | '720p' | '1080p';

export type CacheItemStatus = 'idle' | 'queued' | 'caching' | 'ready' | 'error';

export interface VideoCacheEntry {
  sourcePath: string;
  proxyPath: string | null;
  status: CacheItemStatus;
  progress: number;
  proxySizeBytes: number;
  quality: CacheQuality;
  error?: string;
}

export interface VideoCacheSummary {
  ffmpegAvailable: boolean;
  ffmpegPath: string | null;
  cacheDir: string;
  quality: CacheQuality;
  totalFiles: number;
  totalBytes: number;
  entries: Record<string, VideoCacheEntry>;
}

export type StemMode = 'full' | 'acapella' | 'instrumental';

export type StemStatus = 'none' | 'extracting' | 'ready' | 'error';

export interface StemBundleEntry {
  sourcePath: string;
  stemsFilePath: string | null;
  status: StemStatus;
  availableTracks: string[];
  acapellaPath: string | null;
  instrumentalPath: string | null;
  error?: string;
}

export type SongLyricsStatus = 'custom' | 'vdj' | 'draft' | 'missing' | 'no-sig';

export interface VdjLibrarySongEntry {
  filePath: string;
  fileName: string;
  author?: string;
  title?: string;
  remix?: string;
  genre?: string;
  key?: string;
  songLength?: number;
  bpm?: number;
  phase?: number;
  audioSig?: string;
  flag?: number;
  lyricsStatus: SongLyricsStatus;
  hasStems: boolean;
}

export type SongLibraryFilter =
  | 'all'
  | 'missing'
  | 'has-lyrics'
  | 'custom'
  | 'draft'
  | 'no-sig';

export type SongLibrarySort = 'artist' | 'title' | 'bpm' | 'duration' | 'status';

export interface SearchVdjSongsArgs {
  query?: string;
  filter?: SongLibraryFilter;
  sort?: SongLibrarySort;
  offset?: number;
  limit?: number;
  forceRefresh?: boolean;
}

export interface VdjSongCounts {
  all: number;
  missing: number;
  hasLyrics: number;
  custom: number;
  draft: number;
  noSig: number;
}

export interface SearchVdjSongsResult {
  songs: VdjLibrarySongEntry[];
  totalMatched: number;
  counts: VdjSongCounts;
  pendingDraftCount: number;
  vdjRunning: boolean;
  offset: number;
  limit: number;
}

export interface BatchSyncDraftsResult {
  ok: boolean;
  reason?: string;
  syncedCount: number;
  skippedNoSigCount: number;
  failedCount: number;
  message: string;
  backupPaths: string[];
}

export interface OnlineLyricsCandidate {
  id: number;
  trackName: string;
  artistName: string;
  albumName?: string;
  duration?: number;
  instrumental: boolean;
  hasSynced: boolean;
  hasPlain: boolean;
  syncedLyrics?: string;
  plainLyrics?: string;
  durationDiffSec?: number;
}

export interface AiModelStatus {
  id: string;
  label: string;
  fileName: string;
  approxBytes: number;
  description: string;
  installed: boolean;
  sizeBytes: number;
}

export interface AiLyricsStatus {
  ffmpegAvailable: boolean;
  nvidiaGpu: string | null;
  whisperTag: string;
  engineCpuInstalled: boolean;
  engineCudaInstalled: boolean;
  enginePathFallback: string | null;
  installDir: string;
  platformSupportsAutoDownload: boolean;
  models: AiModelStatus[];
}

export interface AiLyricsConfig {
  provider: 'local' | 'cloud';
  modelId: string;
  useGpu: boolean;
  language: string;
  preferVocalStem: boolean;
  cloudEndpoint: string;
  cloudModel: string;
  cloudApiKey: string;
}

export interface AiTranscribeResult {
  vdjWordsText: string;
  wordCount: number;
  usedVocalStem: boolean;
  engineUsed: string;
  message: string;
}

export interface AiDownloadProgressEvent {
  kind: 'engine' | 'model';
  id: string;
  stage: 'downloading' | 'extracting' | 'ready';
  downloadedBytes: number;
  totalBytes: number | null;
  percent: number;
  message: string;
}

export interface AiTranscribeProgressEvent {
  percent: number;
  stage: 'preparing' | 'transcribing' | 'done';
  message: string;
}

export type BatchLyricsMode = 'online-only' | 'online-then-ai' | 'ai-only';

export interface BatchPopulateLyricsArgs {
  songs: Array<{
    filePath: string;
    fileName: string;
    author?: string;
    title?: string;
    duration?: number;
    audioSig?: string;
  }>;
  mode: BatchLyricsMode;
  provider?: 'local' | 'cloud';
  modelId?: string;
  useGpu?: boolean;
  language?: string;
  preferVocalStem?: boolean;
  cloudEndpoint?: string;
  cloudModel?: string;
  cloudApiKey?: string;
  autoSyncAfter?: boolean;
}

export interface BatchLyricsProgressEvent {
  index: number;
  total: number;
  filePath: string;
  displayTitle: string;
  stage: string;
  succeeded: number;
  skipped: number;
  failed: number;
  lastNote: string;
}

export interface BatchPopulateLyricsResult {
  canceled: boolean;
  processed: number;
  succeeded: number;
  skipped: number;
  failed: number;
  syncedToVdj: number;
  message: string;
}
