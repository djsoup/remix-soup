import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Cloud,
  Cpu,
  Download,
  Globe,
  Loader2,
  Mic2,
  RefreshCw,
  Search,
  Sparkles,
  Square,
  X,
  Zap,
} from 'lucide-react';
import type {
  AiDownloadProgressEvent,
  AiLyricsConfig,
  AiLyricsStatus,
  AiTranscribeProgressEvent,
  OnlineLyricsCandidate,
  StemBundleEntry,
} from '../../shared/types';
import { formatTimecode } from '../../shared/timelineMath';

export const AI_LYRICS_CONFIG_KEY = 'remix-soup-ai-lyrics-config';

export const DEFAULT_AI_LYRICS_CONFIG: AiLyricsConfig = {
  provider: 'local',
  modelId: 'small-q5_1',
  useGpu: true,
  language: 'auto',
  preferVocalStem: true,
  cloudEndpoint: 'https://api.groq.com/openai/v1/audio/transcriptions',
  cloudModel: 'whisper-large-v3-turbo',
  cloudApiKey: '',
};

export function loadAiLyricsConfig(): AiLyricsConfig {
  try {
    const raw = localStorage.getItem(AI_LYRICS_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_AI_LYRICS_CONFIG };
    const parsed = JSON.parse(raw) as Partial<AiLyricsConfig>;
    return {
      ...DEFAULT_AI_LYRICS_CONFIG,
      ...parsed,
      provider: parsed.provider === 'cloud' ? 'cloud' : 'local',
      modelId: parsed.modelId || DEFAULT_AI_LYRICS_CONFIG.modelId,
      language: parsed.language || 'auto',
      cloudEndpoint: parsed.cloudEndpoint || DEFAULT_AI_LYRICS_CONFIG.cloudEndpoint,
      cloudModel: parsed.cloudModel || DEFAULT_AI_LYRICS_CONFIG.cloudModel,
      cloudApiKey: parsed.cloudApiKey ?? '',
    };
  } catch {
    return { ...DEFAULT_AI_LYRICS_CONFIG };
  }
}

export function saveAiLyricsConfig(cfg: AiLyricsConfig): void {
  try {
    localStorage.setItem(AI_LYRICS_CONFIG_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage errors
  }
}

const LANGUAGE_OPTIONS = [
  { code: 'auto', label: 'Auto-Detect' },
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Spanish' },
  { code: 'fr', label: 'French' },
  { code: 'de', label: 'German' },
  { code: 'pt', label: 'Portuguese' },
  { code: 'it', label: 'Italian' },
  { code: 'ja', label: 'Japanese' },
  { code: 'ko', label: 'Korean' },
  { code: 'zh', label: 'Chinese' },
];

interface LyricsAcquireModalProps {
  initialTab: 'online' | 'ai';
  filePath?: string;
  artist?: string;
  title?: string;
  duration?: number;
  stemBundle?: StemBundleEntry | null;
  onApplySyncedLyrics: (
    rawText: string,
    source: 'online' | 'ai-whisper',
    label: string,
    targetFilePath?: string
  ) => void;
  onApplyPlainLyrics: (plainText: string, label: string, targetFilePath?: string) => void;
  onClose: () => void;
}

export const LyricsAcquireModal: React.FC<LyricsAcquireModalProps> = ({
  initialTab,
  filePath,
  artist,
  title,
  duration,
  stemBundle,
  onApplySyncedLyrics,
  onApplyPlainLyrics,
  onClose,
}) => {
  const [tab, setTab] = useState<'online' | 'ai'>(initialTab);
  const [config, setConfig] = useState<AiLyricsConfig>(() => loadAiLyricsConfig());
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Online LRCLIB state
  const fileName = filePath ? filePath.split(/[\\/]/).pop() ?? filePath : '';
  const [artistInput, setArtistInput] = useState(artist ?? '');
  const [titleInput, setTitleInput] = useState(title ?? '');
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<OnlineLyricsCandidate[]>([]);
  const [selectedCandId, setSelectedCandId] = useState<number | null>(null);

  // AI Whisper state
  const [aiStatus, setAiStatus] = useState<AiLyricsStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<AiDownloadProgressEvent | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [transcribing, setTranscribing] = useState(false);
  const [transcribeProgress, setTranscribeProgress] = useState<AiTranscribeProgressEvent | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [promptHint, setPromptHint] = useState('');

  const updateConfig = (patch: Partial<AiLyricsConfig>) => {
    setConfig((prev) => {
      const next = { ...prev, ...patch };
      saveAiLyricsConfig(next);
      return next;
    });
  };

  const refreshAiStatus = async () => {
    if (!window.vdjApi) return;
    setLoadingStatus(true);
    try {
      const st = await window.vdjApi.getAiLyricsStatus();
      if (!mountedRef.current) return;
      setAiStatus(st);
    } catch (err) {
      if (!mountedRef.current) return;
      setAiError(err instanceof Error ? err.message : String(err));
    } finally {
      if (mountedRef.current) setLoadingStatus(false);
    }
  };

  const runOnlineSearch = async () => {
    if (!window.vdjApi) return;
    setSearching(true);
    setSearchError(null);
    try {
      const res = await window.vdjApi.searchOnlineLyrics({
        artist: artistInput.trim() || undefined,
        title: titleInput.trim() || undefined,
        fileName: fileName || undefined,
        duration: duration && duration > 0 ? duration : undefined,
      });
      if (!mountedRef.current) return;
      setCandidates(res);
      setSelectedCandId(res[0]?.id ?? null);
      if (res.length === 0) {
        setSearchError('No matching lyrics found on LRCLIB — try simplifying the title or switch to AI Transcribe.');
      }
    } catch (err) {
      if (!mountedRef.current) return;
      setSearchError(err instanceof Error ? err.message : String(err));
    } finally {
      if (mountedRef.current) setSearching(false);
    }
  };

  useEffect(() => {
    void refreshAiStatus();
    if (filePath && (artist || title || fileName) && initialTab === 'online') {
      void runOnlineSearch();
    }
    if (!window.vdjApi) return;
    const offDl = window.vdjApi.onAiDownloadProgress((evt) => {
      setDownloadProgress(evt);
    });
    const offTr = window.vdjApi.onAiTranscribeProgress((evt) => {
      setTranscribeProgress(evt);
    });
    return () => {
      offDl();
      offTr();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedCandidate = candidates.find((c) => c.id === selectedCandId) ?? null;

  const handleDownloadEngine = async (variant: 'cpu' | 'cuda') => {
    if (!window.vdjApi) return;
    setAiError(null);
    setDownloadingId(`engine:${variant}`);
    setDownloadProgress(null);
    try {
      const st = await window.vdjApi.downloadAiEngine(variant);
      setAiStatus(st);
      if (variant === 'cuda') updateConfig({ useGpu: true });
    } catch (err) {
      setAiError(err instanceof Error ? err.message : String(err));
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDownloadModel = async (modelId: string) => {
    if (!window.vdjApi) return;
    setAiError(null);
    setDownloadingId(`model:${modelId}`);
    setDownloadProgress(null);
    try {
      const st = await window.vdjApi.downloadAiModel(modelId);
      setAiStatus(st);
      updateConfig({ modelId });
    } catch (err) {
      setAiError(err instanceof Error ? err.message : String(err));
    } finally {
      setDownloadingId(null);
    }
  };

  const handleCancelActive = async () => {
    if (!window.vdjApi) return;
    await window.vdjApi.cancelAiLyrics().catch(() => {});
  };

  const handleTranscribe = async () => {
    if (!window.vdjApi || !filePath) return;
    const requestFilePath = filePath;
    setAiError(null);
    setTranscribing(true);
    setTranscribeProgress({ percent: 2, stage: 'preparing', message: 'Starting transcription…' });
    try {
      const res = await window.vdjApi.transcribeTrackLyrics({
        filePath: requestFilePath,
        provider: config.provider,
        modelId: config.modelId,
        useGpu: config.useGpu,
        language: config.language,
        preferVocalStem: config.preferVocalStem,
        explicitStemsPath: stemBundle?.stemsFilePath ?? undefined,
        promptHint: promptHint.trim() || undefined,
        cloudEndpoint: config.cloudEndpoint,
        cloudModel: config.cloudModel,
        cloudApiKey: config.cloudApiKey,
      });
      if (!mountedRef.current) return;
      onApplySyncedLyrics(res.vdjWordsText, 'ai-whisper', res.message, requestFilePath);
      onClose();
    } catch (err) {
      if (!mountedRef.current) return;
      setAiError(err instanceof Error ? err.message : String(err));
    } finally {
      if (mountedRef.current) setTranscribing(false);
    }
  };

  const hasStemsReady = Boolean(
    stemBundle?.stemsFilePath || stemBundle?.status === 'ready'
  );
  const localEngineReady = Boolean(
    aiStatus?.engineCudaInstalled || aiStatus?.engineCpuInstalled || aiStatus?.enginePathFallback
  );
  const selectedModelInstalled = Boolean(
    aiStatus?.models.find((m) => m.id === config.modelId)?.installed
  );

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-lyrics-acquire" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title">
            <Sparkles size={16} className="text-cyan" />
            <span>Get Synced Lyrics</span>
            {fileName && <span className="pill-mini">{fileName}</span>}
          </div>
          <div className="btn-group">
            <button
              className={`btn btn-xs ${tab === 'online' ? 'btn-accent-soft' : 'btn-ghost'}`}
              onClick={() => setTab('online')}
            >
              <Globe size={12} />
              <span>Online (LRCLIB)</span>
            </button>
            <button
              className={`btn btn-xs ${tab === 'ai' ? 'btn-accent-soft' : 'btn-ghost'}`}
              onClick={() => setTab('ai')}
            >
              <Mic2 size={12} />
              <span>AI Vocal-Stem</span>
            </button>
            <button className="btn btn-icon" onClick={onClose} title="Close (Esc)">
              <X size={15} />
            </button>
          </div>
        </div>

        {tab === 'online' && (
          <div className="acquire-body">
            <div className="acquire-search-grid">
              <label className="insp-field">
                <span>Artist</span>
                <input
                  type="text"
                  value={artistInput}
                  onChange={(e) => setArtistInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && void runOnlineSearch()}
                  placeholder="Artist name…"
                />
              </label>
              <label className="insp-field">
                <span>Title</span>
                <input
                  type="text"
                  value={titleInput}
                  onChange={(e) => setTitleInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && void runOnlineSearch()}
                  placeholder="Track title…"
                />
              </label>
              <div className="acquire-search-action">
                <button
                  className="btn btn-primary"
                  onClick={() => void runOnlineSearch()}
                  disabled={searching || (!artistInput.trim() && !titleInput.trim() && !fileName)}
                >
                  {searching ? <Loader2 size={13} className="spin" /> : <Search size={13} />}
                  <span>{searching ? 'Searching…' : 'Search LRCLIB'}</span>
                </button>
              </div>
            </div>

            {searchError && <div className="acquire-banner acquire-warn">{searchError}</div>}

            <div className="acquire-online-split">
              <div className="acquire-cand-list">
                {candidates.length === 0 && !searching ? (
                  <div className="library-empty">
                    {filePath
                      ? 'Search free synced lyrics from LRCLIB (DJ tags like Clean / Intro / BPM are stripped automatically).'
                      : 'Open a song from VDJ Library first to search lyrics for it.'}
                  </div>
                ) : (
                  candidates.map((cand) => {
                    const active = cand.id === selectedCandId;
                    return (
                      <button
                        key={cand.id}
                        className={`acquire-cand-row ${active ? 'active' : ''}`}
                        onClick={() => setSelectedCandId(cand.id)}
                      >
                        <div className="acquire-cand-main">
                          <div className="acquire-cand-title">
                            {cand.artistName} — {cand.trackName}
                          </div>
                          <div className="acquire-cand-sub">
                            {cand.albumName || 'Single'}
                            {cand.duration ? ` • ${formatTimecode(cand.duration)}` : ''}
                            {cand.durationDiffSec !== undefined && cand.durationDiffSec > 1
                              ? ` (${cand.durationDiffSec.toFixed(0)}s diff)`
                              : ''}
                          </div>
                        </div>
                        <div className="acquire-cand-badges">
                          {cand.hasSynced && <span className="pill-lrc-synced">Synced</span>}
                          {!cand.hasSynced && cand.hasPlain && (
                            <span className="pill-lrc-plain">Plain</span>
                          )}
                          {cand.instrumental && <span className="pill-mini">Inst</span>}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>

              <div className="acquire-preview-pane">
                {selectedCandidate ? (
                  <>
                    <pre className="acquire-preview-text">
                      {selectedCandidate.syncedLyrics ||
                        selectedCandidate.plainLyrics ||
                        '(Instrumental track — no lyrics)'}
                    </pre>
                    <div className="acquire-preview-actions">
                      {selectedCandidate.syncedLyrics && (
                        <button
                          className="btn btn-primary"
                          onClick={() => {
                            onApplySyncedLyrics(
                              selectedCandidate.syncedLyrics!,
                              'online',
                              `Loaded synced lyrics from LRCLIB (${selectedCandidate.artistName} — ${selectedCandidate.trackName})`,
                              filePath
                            );
                            onClose();
                          }}
                        >
                          <Check size={13} />
                          <span>Apply Synced Lyrics</span>
                        </button>
                      )}
                      {selectedCandidate.plainLyrics && (
                        <>
                          <button
                            className="btn btn-accent-soft"
                            onClick={() => {
                              setPromptHint(selectedCandidate.plainLyrics!.slice(0, 400));
                              setTab('ai');
                            }}
                            title="Use these lyrics as a spelling prompt hint for AI vocal-stem transcription"
                          >
                            <Mic2 size={13} />
                            <span>Use as AI Hint</span>
                          </button>
                          <button
                            className="btn btn-ghost"
                            onClick={() => {
                              onApplyPlainLyrics(
                                selectedCandidate.plainLyrics!,
                                `Imported plain lyrics from LRCLIB (${selectedCandidate.trackName})`,
                                filePath
                              );
                              onClose();
                            }}
                          >
                            Import Plain Lines
                          </button>
                        </>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="library-empty">Select a match to preview lyrics.</div>
                )}
              </div>
            </div>
          </div>
        )}

        {tab === 'ai' && (
          <div className="acquire-body">
            <div className="acquire-provider-row">
              <div className="btn-group">
                <button
                  className={`btn btn-xs ${config.provider === 'local' ? 'btn-primary' : 'btn-ghost'}`}
                  onClick={() => updateConfig({ provider: 'local' })}
                >
                  <Cpu size={12} />
                  <span>Local whisper.cpp (Free &amp; Offline)</span>
                </button>
                <button
                  className={`btn btn-xs ${config.provider === 'cloud' ? 'btn-primary' : 'btn-ghost'}`}
                  onClick={() => updateConfig({ provider: 'cloud' })}
                >
                  <Cloud size={12} />
                  <span>Cloud Whisper (Groq / OpenAI)</span>
                </button>
              </div>

              <button
                className="btn btn-xs btn-ghost"
                onClick={() => void refreshAiStatus()}
                disabled={loadingStatus}
              >
                <RefreshCw size={12} className={loadingStatus ? 'spin' : ''} />
                <span>Refresh Status</span>
              </button>
            </div>

            {filePath && (
              <div className="acquire-stem-banner">
                <label className="inline-check">
                  <input
                    type="checkbox"
                    checked={config.preferVocalStem}
                    onChange={(e) => updateConfig({ preferVocalStem: e.target.checked })}
                  />
                  <span>
                    Use isolated <strong>VirtualDJ Vocal Stem</strong> when available (cleaner singing &amp; word timing)
                  </span>
                </label>
                <span className={`pill-mini ${hasStemsReady ? 'pill-status-custom' : ''}`}>
                  {hasStemsReady ? '.vdjstems detected' : 'Full mix fallback'}
                </span>
              </div>
            )}

            {aiStatus && !aiStatus.ffmpegAvailable && (
              <div className="acquire-banner acquire-error">
                FFmpeg was not detected. Install FFmpeg to extract 16 kHz vocal audio for AI transcription.
              </div>
            )}

            {config.provider === 'local' ? (
              <div className="acquire-local-grid">
                <div className="acquire-card">
                  <div className="acquire-card-title">
                    <span>1. Engine ({aiStatus?.whisperTag ?? 'b5907'})</span>
                    {aiStatus?.nvidiaGpu ? (
                      <span className="pill-status-custom pill-mini">
                        <Zap size={10} /> {aiStatus.nvidiaGpu}
                      </span>
                    ) : (
                      <span className="pill-mini">CPU Mode</span>
                    )}
                  </div>
                  <div className="acquire-engine-buttons">
                    <button
                      className={`btn btn-xs ${aiStatus?.engineCudaInstalled ? 'btn-accent-soft' : 'btn-primary'}`}
                      disabled={Boolean(downloadingId) || transcribing || !aiStatus?.platformSupportsAutoDownload}
                      onClick={() => void handleDownloadEngine('cuda')}
                    >
                      {downloadingId === 'engine:cuda' ? (
                        <Loader2 size={12} className="spin" />
                      ) : aiStatus?.engineCudaInstalled ? (
                        <Check size={12} />
                      ) : (
                        <Download size={12} />
                      )}
                      <span>
                        {aiStatus?.engineCudaInstalled
                          ? 'CUDA Engine Installed'
                          : 'Download NVIDIA CUDA (~735 MB)'}
                      </span>
                    </button>
                    <button
                      className={`btn btn-xs ${aiStatus?.engineCpuInstalled ? 'btn-accent-soft' : 'btn-ghost'}`}
                      disabled={Boolean(downloadingId) || transcribing || !aiStatus?.platformSupportsAutoDownload}
                      onClick={() => void handleDownloadEngine('cpu')}
                    >
                      {downloadingId === 'engine:cpu' ? (
                        <Loader2 size={12} className="spin" />
                      ) : aiStatus?.engineCpuInstalled ? (
                        <Check size={12} />
                      ) : (
                        <Download size={12} />
                      )}
                      <span>
                        {aiStatus?.engineCpuInstalled
                          ? 'CPU Engine Installed'
                          : 'Download CPU Engine (~9 MB)'}
                      </span>
                    </button>
                  </div>
                  {aiStatus?.engineCudaInstalled && (
                    <label className="inline-check acquire-gpu-check">
                      <input
                        type="checkbox"
                        checked={config.useGpu}
                        onChange={(e) => updateConfig({ useGpu: e.target.checked })}
                      />
                      <span>Use NVIDIA GPU acceleration (CUDA, falls back to CPU automatically)</span>
                    </label>
                  )}
                </div>

                <div className="acquire-card">
                  <div className="acquire-card-title">
                    <span>2. Whisper Model</span>
                  </div>
                  <div className="acquire-model-list">
                    {(aiStatus?.models ?? []).map((m) => {
                      const active = config.modelId === m.id;
                      const isDl = downloadingId === `model:${m.id}`;
                      return (
                        <div
                          key={m.id}
                          className={`acquire-model-row ${active ? 'active' : ''}`}
                          onClick={() => updateConfig({ modelId: m.id })}
                        >
                          <div className="acquire-model-meta">
                            <div className="acquire-model-name">
                              <input
                                type="radio"
                                checked={active}
                                onChange={() => updateConfig({ modelId: m.id })}
                              />
                              <strong>{m.label}</strong>
                            </div>
                            <div className="acquire-cand-sub">{m.description}</div>
                          </div>
                          {m.installed ? (
                            <span className="pill-status-custom pill-mini">Ready</span>
                          ) : (
                            <button
                              className="btn btn-xs btn-primary"
                              disabled={Boolean(downloadingId) || transcribing}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleDownloadModel(m.id);
                              }}
                            >
                              {isDl ? <Loader2 size={11} className="spin" /> : <Download size={11} />}
                              <span>{(m.approxBytes / (1024 * 1024)).toFixed(0)} MB</span>
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : (
              <div className="acquire-card">
                <div className="acquire-card-title">
                  <span>Cloud Whisper API (OpenAI-Compatible)</span>
                  <div className="btn-group">
                    <button
                      className="btn btn-xs btn-ghost"
                      onClick={() =>
                        updateConfig({
                          cloudEndpoint: 'https://api.groq.com/openai/v1/audio/transcriptions',
                          cloudModel: 'whisper-large-v3-turbo',
                        })
                      }
                    >
                      Groq Preset
                    </button>
                    <button
                      className="btn btn-xs btn-ghost"
                      onClick={() =>
                        updateConfig({
                          cloudEndpoint: 'https://api.openai.com/v1/audio/transcriptions',
                          cloudModel: 'whisper-1',
                        })
                      }
                    >
                      OpenAI Preset
                    </button>
                  </div>
                </div>
                <div className="insp-grid-2">
                  <label className="insp-field">
                    <span>Endpoint (HTTPS)</span>
                    <input
                      type="text"
                      value={config.cloudEndpoint}
                      onChange={(e) => updateConfig({ cloudEndpoint: e.target.value })}
                    />
                  </label>
                  <label className="insp-field">
                    <span>Model</span>
                    <input
                      type="text"
                      value={config.cloudModel}
                      onChange={(e) => updateConfig({ cloudModel: e.target.value })}
                    />
                  </label>
                </div>
                <label className="insp-field">
                  <span>API Key (stored locally on this PC)</span>
                  <input
                    type="password"
                    value={config.cloudApiKey}
                    onChange={(e) => updateConfig({ cloudApiKey: e.target.value })}
                    placeholder="gsk_... or sk-..."
                  />
                </label>
              </div>
            )}

            <div className="acquire-options-row">
              <label className="insp-field">
                <span>Language</span>
                <select
                  value={config.language}
                  onChange={(e) => updateConfig({ language: e.target.value })}
                >
                  {LANGUAGE_OPTIONS.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="insp-field acquire-hint-field">
                <span>Optional Spelling Hint / Plain Lyrics (improves chorus &amp; name accuracy)</span>
                <input
                  type="text"
                  value={promptHint}
                  onChange={(e) => setPromptHint(e.target.value)}
                  placeholder="Optional title, artist, slang, or plain lyrics from LRCLIB…"
                />
              </label>
            </div>

            {downloadProgress && downloadingId && (
              <div className="updates-progress-wrap">
                <div className="updates-progress-label">{downloadProgress.message}</div>
                <div className="project-load-bar-track">
                  <div
                    className={`project-load-bar-fill ${downloadProgress.percent >= 100 ? 'is-done' : 'is-active'}`}
                    style={{ width: `${downloadProgress.percent}%` }}
                  />
                </div>
              </div>
            )}

            {transcribing && transcribeProgress && (
              <div className="updates-progress-wrap">
                <div className="updates-progress-label">{transcribeProgress.message}</div>
                <div className="project-load-bar-track">
                  <div
                    className={`project-load-bar-fill ${transcribeProgress.percent >= 100 ? 'is-done' : 'is-active'}`}
                    style={{ width: `${transcribeProgress.percent}%` }}
                  />
                </div>
              </div>
            )}

            {aiError && <div className="acquire-banner acquire-error">{aiError}</div>}

            <div className="acquire-footer-actions">
              {filePath ? (
                <button
                  className="btn btn-primary"
                  disabled={
                    transcribing ||
                    Boolean(downloadingId) ||
                    !aiStatus?.ffmpegAvailable ||
                    (config.provider === 'local'
                      ? !localEngineReady || !selectedModelInstalled
                      : !config.cloudApiKey.trim())
                  }
                  onClick={() => void handleTranscribe()}
                >
                  {transcribing ? <Loader2 size={13} className="spin" /> : <Mic2 size={13} />}
                  <span>{transcribing ? 'Transcribing…' : 'Transcribe Vocals'}</span>
                </button>
              ) : (
                <span className="acquire-cand-sub">
                  AI settings are saved automatically for both single-song and batch mode.
                </span>
              )}

              {(transcribing || downloadingId) && (
                <button className="btn btn-danger" onClick={() => void handleCancelActive()}>
                  <Square size={12} />
                  <span>Cancel</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
