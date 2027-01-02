import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Database,
  FileCode2,
  FolderOpen,
  Globe,
  Loader2,
  Mic2,
  Music,
  Pencil,
  RefreshCw,
  Settings2,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AiLyricsConfig,
  BatchLyricsMode,
  BatchLyricsProgressEvent,
  SearchVdjSongsResult,
  SongLibraryFilter,
  SongLibrarySort,
  SongLyricsStatus,
  VdjLibraryEditEntry,
  VdjLibrarySongEntry,
} from '../../shared/types';
import { formatTimecode } from '../../shared/timelineMath';

function readStoredAiConfig(): AiLyricsConfig {
  const defaults: AiLyricsConfig = {
    provider: 'local',
    modelId: 'small-q5_1',
    useGpu: true,
    language: 'auto',
    preferVocalStem: true,
    cloudEndpoint: 'https://api.groq.com/openai/v1/audio/transcriptions',
    cloudModel: 'whisper-large-v3-turbo',
    cloudApiKey: '',
  };
  try {
    const raw = localStorage.getItem('remix-soup-ai-lyrics-config');
    if (!raw) return defaults;
    return { ...defaults, ...(JSON.parse(raw) as Partial<AiLyricsConfig>) };
  } catch {
    return defaults;
  }
}

const LYRICS_STATUS_LABELS: Record<SongLyricsStatus, string> = {
  custom: 'Fixed #CUSTOM',
  vdj: 'VDJ Lyrics',
  draft: 'Draft',
  missing: 'Missing',
  'no-sig': 'Unanalyzed',
};

interface XmlModalProps {
  xml: string;
  onClose: () => void;
}

export const XmlModal: React.FC<XmlModalProps> = ({ xml, onClose }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(xml);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title">
            <FileCode2 size={16} className="text-cyan" />
            <span>Generated .vdjedit XML</span>
          </div>
          <div className="btn-group">
            <button className="btn btn-xs btn-primary" onClick={handleCopy}>
              {copied ? <Check size={13} /> : <Copy size={13} />}
              <span>{copied ? 'Copied' : 'Copy XML'}</span>
            </button>
            <button className="btn btn-icon" onClick={onClose}>
              <X size={15} />
            </button>
          </div>
        </div>
        <pre className="xml-preview">{xml}</pre>
      </div>
    </div>
  );
};

interface LibraryModalProps {
  entries: VdjLibraryEditEntry[];
  loading: boolean;
  onRefresh: () => void;
  onSelect: (filePath: string) => void;
  onSelectSong: (
    song: VdjLibrarySongEntry,
    queue: VdjLibrarySongEntry[],
    index: number
  ) => void;
  onOpenAiSettings: () => void;
  onDraftsChanged?: (pendingCount: number) => void;
  onNotify?: (msg: string) => void;
  onRename: (filePath: string, newBaseName: string) => Promise<boolean>;
  onDelete: (filePath: string) => Promise<void>;
  onClose: () => void;
}

export const LibraryModal: React.FC<LibraryModalProps> = ({
  entries,
  loading,
  onRefresh,
  onSelect,
  onSelectSong,
  onOpenAiSettings,
  onDraftsChanged,
  onNotify,
  onRename,
  onDelete,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<'songs' | 'edits'>('songs');

  // .vdjedit Edits tab state
  const [query, setQuery] = useState('');
  const [confirmPath, setConfirmPath] = useState<string | null>(null);
  const [deletingPath, setDeletingPath] = useState<string | null>(null);
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [savingRename, setSavingRename] = useState(false);

  // All VDJ Songs tab state
  const [songQuery, setSongQuery] = useState('');
  const [songFilter, setSongFilter] = useState<SongLibraryFilter>('all');
  const [songSort, setSongSort] = useState<SongLibrarySort>('artist');
  const [songOffset, setSongOffset] = useState(0);
  const [songLoading, setSongLoading] = useState(false);
  const [songData, setSongData] = useState<SearchVdjSongsResult | null>(null);
  const [syncingDrafts, setSyncingDrafts] = useState(false);
  const [selectedPaths, setSelectedPaths] = useState<Record<string, VdjLibrarySongEntry>>({});
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchProgress, setBatchProgress] = useState<BatchLyricsProgressEvent | null>(null);
  const [batchSummary, setBatchSummary] = useState<string | null>(null);

  const PAGE_SIZE = 100;

  const fetchSongs = useCallback(
    async (opts?: { force?: boolean; offset?: number }) => {
      if (!window.vdjApi) return;
      const nextOffset = opts?.offset ?? songOffset;
      setSongLoading(true);
      try {
        const res = await window.vdjApi.searchVdjSongs({
          query: songQuery.trim() || undefined,
          filter: songFilter,
          sort: songSort,
          offset: nextOffset,
          limit: PAGE_SIZE,
          forceRefresh: Boolean(opts?.force),
        });
        setSongData(res);
        setSongOffset(res.offset);
        onDraftsChanged?.(res.pendingDraftCount);
      } catch (err) {
        onNotify?.(err instanceof Error ? err.message : 'Could not scan VirtualDJ songs.');
      } finally {
        setSongLoading(false);
      }
    },
    [songQuery, songFilter, songSort, songOffset, onDraftsChanged, onNotify]
  );

  const prevSongQueryRef = useRef(songQuery);

  useEffect(() => {
    if (activeTab !== 'songs') return;
    const queryChanged = prevSongQueryRef.current !== songQuery;
    prevSongQueryRef.current = songQuery;
    if (!queryChanged) {
      void fetchSongs({ offset: songOffset });
      return;
    }
    const t = setTimeout(() => {
      void fetchSongs({ offset: songOffset });
    }, 150);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, songQuery, songFilter, songSort, songOffset]);

  useEffect(() => {
    if (!window.vdjApi) return;
    const off = window.vdjApi.onBatchLyricsProgress((evt) => {
      setBatchProgress(evt);
    });
    return () => off();
  }, []);

  const filtered = entries.filter((e) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      e.fileName.toLowerCase().includes(q) ||
      (e.author ?? '').toLowerCase().includes(q) ||
      (e.title ?? '').toLowerCase().includes(q)
    );
  });

  const startRename = (item: VdjLibraryEditEntry) => {
    setConfirmPath(null);
    setRenamingPath(item.filePath);
    setRenameDraft(item.fileName.replace(/\.vdjedit$/i, ''));
  };

  const cancelRename = () => {
    setRenamingPath(null);
    setRenameDraft('');
  };

  const commitRename = async (filePath: string) => {
    const clean = renameDraft.trim();
    if (!clean) return;
    setSavingRename(true);
    try {
      const ok = await onRename(filePath, clean);
      if (ok) {
        setRenamingPath(null);
        setRenameDraft('');
      }
    } finally {
      setSavingRename(false);
    }
  };

  const handleConfirmDelete = async (filePath: string) => {
    setDeletingPath(filePath);
    try {
      await onDelete(filePath);
      setConfirmPath(null);
    } finally {
      setDeletingPath(null);
    }
  };

  const handleSyncAllDrafts = async () => {
    if (!window.vdjApi) return;
    setSyncingDrafts(true);
    try {
      const [lyricRes, songMapRes] = await Promise.all([
        window.vdjApi.syncAllPendingLyricDrafts(),
        window.vdjApi.syncAllPendingSongMapDrafts(),
      ]);
      const combinedMsg =
        songMapRes.syncedCount > 0
          ? `${lyricRes.message} • ${songMapRes.message}`
          : lyricRes.message;
      setBatchSummary(combinedMsg);
      onNotify?.(combinedMsg);
      await fetchSongs({ offset: songOffset });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setBatchSummary(msg);
      onNotify?.(msg);
    } finally {
      setSyncingDrafts(false);
    }
  };

  const toggleSelectSong = (song: VdjLibrarySongEntry) => {
    setSelectedPaths((prev) => {
      const next = { ...prev };
      if (next[song.filePath]) delete next[song.filePath];
      else next[song.filePath] = song;
      return next;
    });
  };

  const selectAllVisible = () => {
    const visible = songData?.songs ?? [];
    setSelectedPaths((prev) => {
      const next = { ...prev };
      for (const s of visible) next[s.filePath] = s;
      return next;
    });
  };

  const selectedList = Object.values(selectedPaths);

  const runBatch = async (mode: BatchLyricsMode) => {
    if (!window.vdjApi || selectedList.length === 0) return;
    const cfg = readStoredAiConfig();
    setBatchRunning(true);
    setBatchSummary(null);
    setBatchProgress({
      index: 0,
      total: selectedList.length,
      filePath: '',
      displayTitle: 'Starting batch…',
      stage: mode,
      succeeded: 0,
      skipped: 0,
      failed: 0,
      lastNote: '',
    });
    try {
      const res = await window.vdjApi.batchPopulateLyrics({
        songs: selectedList.map((s) => ({
          filePath: s.filePath,
          fileName: s.fileName,
          author: s.author,
          title: s.title,
          duration: s.songLength,
          audioSig: s.audioSig,
        })),
        mode,
        provider: cfg.provider,
        modelId: cfg.modelId,
        useGpu: cfg.useGpu,
        language: cfg.language,
        preferVocalStem: cfg.preferVocalStem,
        cloudEndpoint: cfg.cloudEndpoint,
        cloudModel: cfg.cloudModel,
        cloudApiKey: cfg.cloudApiKey,
        autoSyncAfter: true,
      });
      setBatchSummary(res.message);
      onNotify?.(res.message);
      setSelectedPaths({});
      await fetchSongs({ offset: songOffset });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setBatchSummary(msg);
      onNotify?.(msg);
    } finally {
      setBatchRunning(false);
    }
  };

  const counts = songData?.counts;
  const currentSongs = songData?.songs ?? [];
  const totalMatched = songData?.totalMatched ?? 0;
  const pageStart = totalMatched === 0 ? 0 : songOffset + 1;
  const pageEnd = Math.min(totalMatched, songOffset + currentSongs.length);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-wide modal-library-xl" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title">
            <FolderOpen size={16} className="text-cyan" />
            <span>VirtualDJ Library</span>
            <div className="btn-group">
              <button
                className={`btn btn-xs ${activeTab === 'songs' ? 'btn-accent-soft' : 'btn-ghost'}`}
                onClick={() => setActiveTab('songs')}
              >
                <Music size={12} />
                <span>All VDJ Songs{counts ? ` (${counts.all})` : ''}</span>
              </button>
              <button
                className={`btn btn-xs ${activeTab === 'edits' ? 'btn-accent-soft' : 'btn-ghost'}`}
                onClick={() => setActiveTab('edits')}
              >
                <FileCode2 size={12} />
                <span>.vdjedit Edits ({entries.length})</span>
              </button>
            </div>
          </div>
          <div className="btn-group">
            {activeTab === 'songs' && (
              <button
                className="btn btn-xs btn-ghost"
                onClick={onOpenAiSettings}
                title="Configure local whisper.cpp (CPU/CUDA) or Cloud Whisper settings"
              >
                <Settings2 size={12} />
                <span>AI Settings</span>
              </button>
            )}
            <button
              className="btn btn-xs btn-ghost"
              onClick={() => {
                if (activeTab === 'songs') {
                  void fetchSongs({ force: true, offset: 0 });
                } else {
                  onRefresh();
                }
              }}
              disabled={activeTab === 'songs' ? songLoading : loading}
              title="Re-scan VirtualDJ database.xml files"
            >
              <RefreshCw
                size={12}
                className={(activeTab === 'songs' ? songLoading : loading) ? 'spin' : ''}
              />
              <span>
                {(activeTab === 'songs' ? songLoading : loading) ? 'Scanning…' : 'Rescan VDJ DB'}
              </span>
            </button>
            <button className="btn btn-icon" onClick={onClose}>
              <X size={15} />
            </button>
          </div>
        </div>

        {activeTab === 'songs' ? (
          <>
            <div className="modal-search-row library-songs-search-row">
              <input
                type="text"
                className="modal-search"
                placeholder="Search artist, title, remix, genre, filename, or folder…"
                value={songQuery}
                onChange={(e) => {
                  setSongQuery(e.target.value);
                  setSongOffset(0);
                }}
                autoFocus
              />
              <select
                className="snap-select"
                value={songSort}
                onChange={(e) => {
                  setSongSort(e.target.value as SongLibrarySort);
                  setSongOffset(0);
                }}
                title="Sort songs"
              >
                <option value="artist">Sort: Artist</option>
                <option value="title">Sort: Title</option>
                <option value="bpm">Sort: BPM</option>
                <option value="duration">Sort: Length</option>
                <option value="status">Sort: Lyrics Status</option>
              </select>
            </div>

            <div className="song-filter-bar">
              {(
                [
                  { id: 'all', label: `All (${counts?.all ?? 0})` },
                  { id: 'missing', label: `Missing Lyrics (${counts?.missing ?? 0})` },
                  { id: 'has-lyrics', label: `Has Lyrics (${counts?.hasLyrics ?? 0})` },
                  { id: 'custom', label: `Fixed #CUSTOM (${counts?.custom ?? 0})` },
                  { id: 'draft', label: `Pending Drafts (${counts?.draft ?? 0})` },
                  { id: 'no-sig', label: `Unanalyzed (${counts?.noSig ?? 0})` },
                ] as Array<{ id: SongLibraryFilter; label: string }>
              ).map((chip) => (
                <button
                  key={chip.id}
                  className={`song-filter-chip ${songFilter === chip.id ? 'active' : ''}`}
                  onClick={() => {
                    setSongFilter(chip.id);
                    setSongOffset(0);
                  }}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            {(songData?.pendingDraftCount ?? 0) > 0 && (
              <div className="song-draft-banner">
                <span>
                  <strong>{songData!.pendingDraftCount}</strong> pending lyric draft(s) saved safely in Blood Soup.
                  {songData!.vdjRunning ? ' Close VirtualDJ first to flush into extra.db.' : ''}
                </span>
                <button
                  className="btn btn-xs btn-primary"
                  disabled={syncingDrafts || batchRunning || songData!.vdjRunning}
                  onClick={() => void handleSyncAllDrafts()}
                >
                  {syncingDrafts ? <Loader2 size={12} className="spin" /> : <Database size={12} />}
                  <span>Sync All ({songData!.pendingDraftCount}) Drafts to VDJ</span>
                </button>
              </div>
            )}

            <div className="song-batch-bar">
              <div className="btn-group">
                <button className="btn btn-xs btn-ghost" onClick={selectAllVisible} disabled={batchRunning}>
                  Select Visible ({currentSongs.length})
                </button>
                {selectedList.length > 0 && (
                  <button
                    className="btn btn-xs btn-ghost"
                    onClick={() => setSelectedPaths({})}
                    disabled={batchRunning}
                  >
                    Clear ({selectedList.length})
                  </button>
                )}
              </div>

              <div className="btn-group">
                <button
                  className="btn btn-xs btn-ghost"
                  disabled={selectedList.length === 0 || batchRunning}
                  onClick={() => void runBatch('online-only')}
                  title="Fetch synced LRCLIB lyrics for selected songs"
                >
                  <Globe size={12} />
                  <span>Batch Fetch Online ({selectedList.length})</span>
                </button>
                <button
                  className="btn btn-xs btn-accent-soft"
                  disabled={selectedList.length === 0 || batchRunning}
                  onClick={() => void runBatch('online-then-ai')}
                  title="Try LRCLIB synced lyrics first, then fall back to AI vocal-stem transcription (using plain lyrics as hint)"
                >
                  <Sparkles size={12} />
                  <span>Batch Online + AI</span>
                </button>
                <button
                  className="btn btn-xs btn-primary"
                  disabled={selectedList.length === 0 || batchRunning}
                  onClick={() => void runBatch('ai-only')}
                  title="Run AI vocal-stem transcription for selected songs"
                >
                  <Mic2 size={12} />
                  <span>Batch AI Transcribe</span>
                </button>
                {batchRunning && (
                  <button
                    className="btn btn-xs btn-danger"
                    onClick={() => void window.vdjApi?.cancelBatchPopulateLyrics().catch(() => {})}
                  >
                    <Square size={11} />
                    <span>Cancel</span>
                  </button>
                )}
              </div>
            </div>

            {batchRunning && batchProgress && (
              <div className="song-batch-progress">
                <div className="updates-progress-label">
                  [{batchProgress.index}/{batchProgress.total}] {batchProgress.lastNote} —{' '}
                  {batchProgress.succeeded} ok • {batchProgress.skipped} skipped •{' '}
                  {batchProgress.failed} failed
                </div>
                <div className="project-load-bar-track">
                  <div
                    className="project-load-bar-fill is-active"
                    style={{
                      width: `${Math.round((batchProgress.index / Math.max(1, batchProgress.total)) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {batchSummary && !batchRunning && (
              <div className="song-batch-summary">{batchSummary}</div>
            )}

            <div className="library-list">
              {songLoading && currentSongs.length === 0 ? (
                <div className="library-empty">Scanning VirtualDJ databases…</div>
              ) : currentSongs.length === 0 ? (
                <div className="library-empty">No songs match the current search or filter.</div>
              ) : (
                currentSongs.map((song, idx) => {
                  const checked = Boolean(selectedPaths[song.filePath]);
                  return (
                    <div key={song.filePath} className={`library-row song-row ${checked ? 'is-selected' : ''}`}>
                      <input
                        type="checkbox"
                        className="song-row-check"
                        checked={checked}
                        disabled={batchRunning}
                        onChange={() => toggleSelectSong(song)}
                        title="Select for batch lyrics fetch / AI transcription"
                      />
                      <button
                        className="library-row-open"
                        onClick={() => onSelectSong(song, currentSongs, idx)}
                      >
                        <div className="library-row-main">
                          <div className="library-row-title">
                            {song.title
                              ? `${song.author ? `${song.author} — ` : ''}${song.title}${song.remix ? ` (${song.remix})` : ''}`
                              : song.fileName}
                          </div>
                          <div className="library-row-path">{song.filePath}</div>
                        </div>
                        <div className="library-row-meta">
                          {song.hasStems && (
                            <span className="pill-mini pill-stems" title="VirtualDJ .vdjstems file detected">
                              Stems
                            </span>
                          )}
                          <span className={`pill-mini pill-status-${song.lyricsStatus}`}>
                            {LYRICS_STATUS_LABELS[song.lyricsStatus] ?? song.lyricsStatus}
                          </span>
                          {song.bpm ? (
                            <span className="pill-mini">{song.bpm.toFixed(1)} BPM</span>
                          ) : null}
                          {song.songLength ? (
                            <span className="library-dur">{formatTimecode(song.songLength)}</span>
                          ) : null}
                        </div>
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            <div className="song-pagination-row">
              <span className="acquire-cand-sub">
                Showing {pageStart}–{pageEnd} of {totalMatched} matching songs
              </span>
              <div className="btn-group">
                <button
                  className="btn btn-xs btn-ghost"
                  disabled={songOffset <= 0 || songLoading}
                  onClick={() => setSongOffset(Math.max(0, songOffset - PAGE_SIZE))}
                >
                  ← Prev
                </button>
                <button
                  className="btn btn-xs btn-ghost"
                  disabled={songOffset + PAGE_SIZE >= totalMatched || songLoading}
                  onClick={() => setSongOffset(songOffset + PAGE_SIZE)}
                >
                  Next →
                </button>
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="modal-search-row">
              <input
                type="text"
                className="modal-search"
                placeholder="Filter by title, artist, or filename..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                autoFocus
              />
            </div>

            <div className="library-list">
              {loading && filtered.length === 0 ? (
                <div className="library-empty">Scanning VirtualDJ databases…</div>
              ) : filtered.length === 0 ? (
                <div className="library-empty">
                  No `.vdjedit` files found in your VirtualDJ databases.
                </div>
              ) : (
                filtered.map((item) => {
                  const isConfirming = confirmPath === item.filePath;
                  const isDeleting = deletingPath === item.filePath;
                  const isRenaming = renamingPath === item.filePath;
                  return (
                    <div
                      key={item.filePath}
                      className={`library-row ${item.exists ? '' : 'missing'} ${isConfirming ? 'confirming-delete' : ''} ${isRenaming ? 'is-renaming' : ''}`}
                    >
                      {isRenaming ? (
                        <div className="library-rename-form">
                          <input
                            type="text"
                            className="library-rename-input"
                            value={renameDraft}
                            disabled={savingRename}
                            autoFocus
                            onFocus={(e) => e.currentTarget.select()}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void commitRename(item.filePath);
                              } else if (e.key === 'Escape') {
                                e.preventDefault();
                                e.stopPropagation();
                                cancelRename();
                              }
                            }}
                          />
                          <span className="library-rename-ext">.vdjedit</span>
                          <button
                            className="btn btn-xs btn-primary"
                            disabled={savingRename || !renameDraft.trim()}
                            onClick={() => void commitRename(item.filePath)}
                            title="Save new filename (Enter)"
                          >
                            <Check size={12} />
                            <span>{savingRename ? '…' : 'Rename'}</span>
                          </button>
                          <button
                            className="btn btn-xs btn-ghost"
                            disabled={savingRename}
                            onClick={cancelRename}
                            title="Cancel rename (Esc)"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <>
                          <button
                            className="library-row-open"
                            disabled={!item.exists || isDeleting}
                            onClick={() => onSelect(item.filePath)}
                          >
                            <div className="library-row-main">
                              <div className="library-row-title">
                                {item.title
                                  ? `${item.author ? `${item.author} — ` : ''}${item.title}`
                                  : item.fileName}
                              </div>
                              <div className="library-row-path">{item.filePath}</div>
                            </div>
                            <div className="library-row-meta">
                              {item.bpm ? (
                                <span className="pill-mini">{item.bpm.toFixed(1)} BPM</span>
                              ) : null}
                              {item.songLength ? (
                                <span className="library-dur">{formatTimecode(item.songLength)}</span>
                              ) : null}
                              {!item.exists && <span className="pill-missing">Missing</span>}
                            </div>
                          </button>

                          <div className="library-row-actions">
                            {isConfirming ? (
                              <div className="library-delete-confirm">
                                <span className="library-delete-prompt">
                                  {item.exists ? 'Trash?' : 'Remove?'}
                                </span>
                                <button
                                  className="btn btn-xs btn-danger"
                                  disabled={isDeleting}
                                  onClick={() => handleConfirmDelete(item.filePath)}
                                  title={
                                    item.exists
                                      ? 'Confirm moving this .vdjedit file to the Recycle Bin'
                                      : 'Confirm removing missing entry from library cache'
                                  }
                                >
                                  {isDeleting ? '…' : 'Delete'}
                                </button>
                                <button
                                  className="btn btn-xs btn-ghost"
                                  disabled={isDeleting}
                                  onClick={() => setConfirmPath(null)}
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <>
                                {item.exists && (
                                  <button
                                    className="btn btn-icon library-rename-btn"
                                    disabled={isDeleting}
                                    onClick={() => startRename(item)}
                                    title="Rename this .vdjedit file"
                                  >
                                    <Pencil size={13} />
                                  </button>
                                )}
                                <button
                                  className="btn btn-icon library-delete-btn"
                                  disabled={isDeleting}
                                  onClick={() => setConfirmPath(item.filePath)}
                                  title={
                                    item.exists
                                      ? 'Move this .vdjedit file to the Recycle Bin'
                                      : 'Remove missing entry from Blood Soup cache'
                                  }
                                >
                                  <Trash2 size={13} />
                                </button>
                              </>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
