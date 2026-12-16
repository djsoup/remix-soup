import React from 'react';
import {
  CheckCircle2,
  HardDrive,
  Loader2,
  Play,
  Square,
  Trash2,
  X,
  Zap,
  AlertCircle,
} from 'lucide-react';
import type { CacheQuality, VideoCacheSummary } from '../../shared/types';

interface CacheModalProps {
  summary: VideoCacheSummary | null;
  projectVideoSources: string[];
  autoCache: boolean;
  useCachedProxies: boolean;
  onToggleAutoCache: () => void;
  onToggleUseCachedProxies: () => void;
  onChangeQuality: (q: CacheQuality) => void;
  onCacheAll: () => void;
  onCancelQueue: () => void;
  onClearCache: () => void;
  onClose: () => void;
}

function formatBytes(bytes: number): string {
  if (!bytes) return '0 MB';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export const CacheModal: React.FC<CacheModalProps> = ({
  summary,
  projectVideoSources,
  autoCache,
  useCachedProxies,
  onToggleAutoCache,
  onToggleUseCachedProxies,
  onChangeQuality,
  onCacheAll,
  onCancelQueue,
  onClearCache,
  onClose,
}) => {
  const entries = projectVideoSources.map((src) => {
    const entry = summary?.entries[src];
    return {
      sourcePath: src,
      fileName: src.split(/[\\/]/).pop() ?? src,
      status: entry?.status ?? 'idle',
      progress: entry?.progress ?? 0,
      proxySizeBytes: entry?.proxySizeBytes ?? 0,
      error: entry?.error,
    };
  });

  const isBusy = entries.some((e) => e.status === 'caching' || e.status === 'queued');

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title">
            <Zap size={16} className="text-green" />
            <span>Video Playback Cache Manager</span>
          </div>
          <button className="btn btn-icon" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="cache-modal-body">
          <div className="cache-info-banner">
            <div>
              <strong>Fast-Seek Edit Proxies + Lookahead A/B Decks</strong>
              <p>
                Transcodes project videos in the background into short-GOP (<code>-g 10</code>, zero
                B-frame) edit proxies for instant scrubbing &amp; stutter-free cuts. Your saved{' '}
                <code>.vdjedit</code> files always keep the original full-resolution paths.
              </p>
            </div>
            <div className="cache-disk-stat">
              <HardDrive size={14} className="text-cyan" />
              <span>
                {summary ? `${summary.totalFiles} cached • ${formatBytes(summary.totalBytes)}` : '—'}
              </span>
            </div>
          </div>

          <div className="cache-controls-grid">
            <label className="cache-toggle-row">
              <input
                type="checkbox"
                checked={useCachedProxies}
                onChange={onToggleUseCachedProxies}
              />
              <span>
                <strong>Use Cached Proxies for Playback</strong> (uncheck to preview raw original files)
              </span>
            </label>

            <label className="cache-toggle-row">
              <input
                type="checkbox"
                checked={autoCache}
                onChange={onToggleAutoCache}
              />
              <span>
                <strong>Auto-Cache Imported Videos</strong> in the background when opened or added
              </span>
            </label>

            <div className="cache-quality-row">
              <span className="insp-label">Proxy Resolution:</span>
              <div className="segmented cache-qual-seg">
                {(['540p', '720p', '1080p'] as CacheQuality[]).map((q) => (
                  <button
                    key={q}
                    className={summary?.quality === q ? 'active' : ''}
                    onClick={() => onChangeQuality(q)}
                  >
                    {q === '540p' ? '540p Fastest' : q === '720p' ? '720p Balanced' : '1080p Sharp'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {summary && !summary.ffmpegAvailable && (
            <div className="cache-warn">
              <AlertCircle size={14} />
              <span>
                FFmpeg was not detected on this system. Lookahead A/B double-buffering is still
                active for smoother cuts, and installing FFmpeg enables fast-seek disk proxies.
              </span>
            </div>
          )}

          <div className="cache-action-bar">
            <div className="btn-group">
              <button
                className="btn btn-xs btn-primary"
                onClick={onCacheAll}
                disabled={!summary?.ffmpegAvailable || projectVideoSources.length === 0}
              >
                <Play size={12} />
                <span>Cache All Project Videos</span>
              </button>
              {isBusy && (
                <button className="btn btn-xs btn-ghost" onClick={onCancelQueue}>
                  <Square size={11} />
                  <span>Stop Queue</span>
                </button>
              )}
            </div>
            <button className="btn btn-xs btn-danger-soft" onClick={onClearCache}>
              <Trash2 size={12} />
              <span>Clear Disk Cache</span>
            </button>
          </div>

          <div className="cache-list">
            {entries.length === 0 ? (
              <div className="library-empty">
                No video files in the current project yet. Open a `.vdjedit` or add videos to cache them.
              </div>
            ) : (
              entries.map((item) => (
                <div key={item.sourcePath} className="cache-row">
                  <div className="cache-row-top">
                    <span className="cache-row-name" title={item.sourcePath}>
                      {item.fileName}
                    </span>
                    <span className={`cache-status-pill status-${item.status}`}>
                      {item.status === 'ready' && <CheckCircle2 size={11} />}
                      {item.status === 'caching' && <Loader2 size={11} className="spin" />}
                      {item.status === 'error' && <AlertCircle size={11} />}
                      <span>
                        {item.status === 'ready'
                          ? `Ready (${formatBytes(item.proxySizeBytes)})`
                          : item.status === 'caching'
                            ? `Caching ${item.progress}%`
                            : item.status === 'queued'
                              ? 'Queued'
                              : item.status === 'error'
                                ? 'Failed'
                                : 'Not Cached'}
                      </span>
                    </span>
                  </div>
                  {(item.status === 'caching' || item.status === 'ready') && (
                    <div className="cache-progress-track">
                      <div
                        className={`cache-progress-fill ${item.status === 'ready' ? 'is-ready' : ''}`}
                        style={{ width: `${item.status === 'ready' ? 100 : item.progress}%` }}
                      />
                    </div>
                  )}
                  {item.error && <div className="cache-row-err">{item.error}</div>}
                </div>
              ))
            )}
          </div>

          {summary?.cacheDir && (
            <div className="cache-dir-foot">Cache folder: {summary.cacheDir}</div>
          )}
        </div>
      </div>
    </div>
  );
};
