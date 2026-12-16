import React from 'react';
import { CheckCircle2, Loader2, Waves, X, Zap } from 'lucide-react';

export interface ProjectOpeningState {
  active: boolean;
  title: string;
  detail: string;
  progress: number; // 0..100
}

export interface ProjectLoadingBarProps {
  opening: ProjectOpeningState;
  waveformTotal: number;
  waveformDone: number;
  activeWaveformFile: string | null;
  cacheTotal: number;
  cacheReady: number;
  cacheActivePercent: number | null;
  cacheActiveFile: string | null;
  justFinished: boolean;
  dismissed: boolean;
  onDismiss: () => void;
  onOpenCacheManager: () => void;
}

export const ProjectLoadingBar: React.FC<ProjectLoadingBarProps> = ({
  opening,
  waveformTotal,
  waveformDone,
  activeWaveformFile,
  cacheTotal,
  cacheReady,
  cacheActivePercent,
  cacheActiveFile,
  justFinished,
  dismissed,
  onDismiss,
  onOpenCacheManager,
}) => {
  const waveformsBusy = waveformTotal > 0 && waveformDone < waveformTotal;
  const cacheBusy = cacheActivePercent !== null;
  const isBusy = opening.active || waveformsBusy || cacheBusy;

  // Compute smooth overall progress 0..100 across active background tasks
  let percent = 100;
  let stageText = 'Project ready';
  let stageKind: 'opening' | 'wave' | 'cache' | 'done' = 'done';

  if (opening.active) {
    percent = opening.progress;
    stageText = `${opening.title} — ${opening.detail}`;
    stageKind = 'opening';
  } else if (waveformsBusy || cacheBusy) {
    const waveWeight = waveformTotal > 0 ? 0.5 : 0;
    const cacheWeight = cacheTotal > 0 && (cacheBusy || cacheReady < cacheTotal) ? 0.5 : 0;
    const totalWeight = Math.max(0.01, waveWeight + cacheWeight);

    const waveFrac = waveformTotal > 0 ? waveformDone / waveformTotal : 1;
    const cacheFrac =
      cacheTotal > 0
        ? (cacheReady + (cacheActivePercent !== null ? cacheActivePercent / 100 : 0)) /
          cacheTotal
        : 1;

    percent = Math.max(
      4,
      Math.min(99, Math.round(((waveFrac * waveWeight + cacheFrac * cacheWeight) / totalWeight) * 100))
    );

    if (waveformsBusy) {
      stageKind = 'wave';
      const shortName = activeWaveformFile
        ? activeWaveformFile.split(/[\\/]/).pop()
        : '';
      stageText = `Decoding audio waveforms (${waveformDone}/${waveformTotal})${shortName ? ` • ${shortName}` : ''}`;
      if (cacheBusy && cacheActivePercent !== null) {
        stageText += `  |  Proxy cache ${cacheActivePercent}%`;
      }
    } else if (cacheBusy) {
      stageKind = 'cache';
      const shortName = cacheActiveFile ? cacheActiveFile.split(/[\\/]/).pop() : '';
      stageText = `Caching fast-seek video proxy (${cacheReady}/${cacheTotal} ready • ${cacheActivePercent}%)${shortName ? ` — ${shortName}` : ''}`;
    }
  } else if (justFinished) {
    percent = 100;
    stageText = 'Project loaded — waveforms & playback cache ready';
    stageKind = 'done';
  }

  const showTopStrip = !dismissed && (isBusy || justFinished);

  return (
    <>
      {/* Non-blocking top-of-workspace loading bar */}
      {showTopStrip && (
        <div className={`project-load-strip stage-${stageKind}`}>
          <div className="project-load-left">
            {stageKind === 'done' ? (
              <CheckCircle2 size={14} className="text-green shrink-0" />
            ) : stageKind === 'wave' ? (
              <Waves size={14} className="text-cyan shrink-0" />
            ) : stageKind === 'cache' ? (
              <Zap size={14} className="text-cyan shrink-0" />
            ) : (
              <Loader2 size={14} className="text-cyan spin shrink-0" />
            )}
            <span className="project-load-label" title={stageText}>
              {stageText}
            </span>
          </div>

          <div className="project-load-bar-track">
            <div
              className={`project-load-bar-fill ${stageKind === 'done' ? 'is-done' : 'is-active'}`}
              style={{ width: `${percent}%` }}
            />
          </div>

          <div className="project-load-right">
            <span className="project-load-pct">{percent}%</span>
            {stageKind === 'cache' && (
              <button
                className="btn btn-xs btn-ghost"
                onClick={onOpenCacheManager}
                title="View Video Cache Manager"
              >
                Details
              </button>
            )}
            <button
              className="btn btn-icon-xs"
              onClick={onDismiss}
              title="Hide loading bar (tasks continue in background)"
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      {/* Initial project-open overlay while reading .vdjedit & VDJ database */}
      {opening.active && (
        <div className="opening-overlay">
          <div className="opening-card">
            <div className="opening-head">
              <Loader2 size={18} className="text-cyan spin" />
              <div className="opening-title">{opening.title}</div>
            </div>
            <div className="opening-detail">{opening.detail}</div>
            <div className="opening-track">
              <div
                className="opening-fill"
                style={{ width: `${Math.max(8, opening.progress)}%` }}
              />
            </div>
            <div className="opening-pct">{opening.progress}%</div>
          </div>
        </div>
      )}
    </>
  );
};
