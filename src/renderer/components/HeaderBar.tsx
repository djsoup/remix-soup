import React from 'react';
import {
  BookOpen,
  Code2,
  Disc3,
  Download,
  FilePlus2,
  FolderOpen,
  Library,
  Loader2,
  Magnet,
  Maximize2,
  Minimize2,
  Minus,
  Moon,
  Redo2,
  Save,
  SaveAll,
  Sun,
  Undo2,
  X,
  Zap,
} from 'lucide-react';
import type { SnapDivision } from '../../shared/types';
import { formatTimecode } from '../../shared/timelineMath';
import { computeNextVersionedPath } from '../../shared/vdjedit';

interface HeaderBarProps {
  currentFilePath: string | null;
  dirty: boolean;
  bpm: number;
  snapDivision: SnapDivision;
  sourceDuration: number;
  editedDuration: number;
  canUndo: boolean;
  canRedo: boolean;
  onNew: () => void;
  onOpen: () => void;
  onOpenLibrary: () => void;
  onSave: () => void;
  onSaveNewVersion: () => void;
  onSaveAs: () => void;
  onInspectXml: () => void;
  onOpenManual: () => void;
  onOpenUpdates?: () => void;
  onOpenCache: () => void;
  cacheStatusLabel: string;
  cacheStatusKind: 'ready' | 'caching' | 'idle' | 'off';
  onUndo: () => void;
  onRedo: () => void;
  onChangeBpm: (bpm: number) => void;
  onChangeSnap: (div: SnapDivision) => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onMinimizeWindow: () => void;
  onCloseWindow: () => void;
  songQueueIndex?: number;
  songQueueTotal?: number;
  pendingDraftCount?: number;
  activeSongTitle?: string;
  onStepSongQueue?: (delta: number) => void;
  onSaveLyricsAndNext?: () => void;
}

const SNAP_OPTIONS: { value: SnapDivision; label: string }[] = [
  { value: 0, label: 'Free' },
  { value: 0.25, label: '1/4 Beat' },
  { value: 0.5, label: '1/2 Beat' },
  { value: 1, label: '1 Beat' },
  { value: 2, label: '2 Beats' },
  { value: 4, label: '4 Beats (1 Bar)' },
  { value: 8, label: '8 Beats (2 Bars)' },
];

export const HeaderBar: React.FC<HeaderBarProps> = ({
  currentFilePath,
  dirty,
  bpm,
  snapDivision,
  sourceDuration,
  editedDuration,
  canUndo,
  canRedo,
  onNew,
  onOpen,
  onOpenLibrary,
  onSave,
  onSaveNewVersion,
  onSaveAs,
  onInspectXml,
  onOpenManual,
  onOpenUpdates,
  onOpenCache,
  cacheStatusLabel,
  cacheStatusKind,
  onUndo,
  onRedo,
  onChangeBpm,
  onChangeSnap,
  theme,
  onToggleTheme,
  isFullscreen,
  onToggleFullscreen,
  onMinimizeWindow,
  onCloseWindow,
  songQueueIndex,
  songQueueTotal,
  pendingDraftCount,
  activeSongTitle,
  onStepSongQueue,
  onSaveLyricsAndNext,
}) => {
  const fileName = currentFilePath
    ? currentFilePath.split(/[\\/]/).pop() ?? currentFilePath
    : activeSongTitle || 'Untitled.vdjedit';

  const nextVerLabel = currentFilePath
    ? `v${computeNextVersionedPath(currentFilePath).versionNumber}`
    : 'v2';

  const hasSongQueue =
    !currentFilePath &&
    songQueueTotal !== undefined &&
    songQueueTotal > 0 &&
    songQueueIndex !== undefined &&
    songQueueIndex >= 0;

  return (
    <header className="header-bar">
      <div className="header-left">
        <div className="brand-badge">
          <img src="./icon.png" alt="Remix Soup" className="brand-logo-img" />
          <span className="brand-title">Remix Soup</span>
        </div>

        <div className="header-divider" />

        <div className="btn-group">
          <button className="btn btn-ghost" onClick={onNew} title="New .vdjedit project (Ctrl+N)">
            <FilePlus2 size={14} />
            <span>New</span>
          </button>
          <button className="btn btn-ghost" onClick={onOpen} title="Open .vdjedit file (Ctrl+O)">
            <FolderOpen size={14} />
            <span>Open</span>
          </button>
          <button
            className="btn btn-accent-soft"
            onClick={onOpenLibrary}
            title="Browse existing .vdjedit files in your VirtualDJ database"
          >
            <Library size={14} />
            <span>VDJ Library</span>
          </button>
          <button className="btn btn-primary" onClick={onSave} title="Save .vdjedit (Ctrl+S)">
            <Save size={14} />
            <span>Save</span>
          </button>
          <button
            className="btn btn-accent-soft"
            onClick={onSaveNewVersion}
            title={`Save as a fresh ${nextVerLabel} copy so VirtualDJ automatically imports all updated Remix Points & Action POIs (Ctrl+Alt+S)`}
          >
            <SaveAll size={13} />
            <span>Save {nextVerLabel}</span>
          </button>
          <button className="btn btn-ghost" onClick={onSaveAs} title="Save As... (Ctrl+Shift+S)">
            <SaveAll size={14} />
          </button>
        </div>

        <div className="header-divider" />

        <div className="btn-group">
          <button
            className="btn btn-icon"
            onClick={onUndo}
            disabled={!canUndo}
            title="Undo (Ctrl+Z)"
          >
            <Undo2 size={14} />
          </button>
          <button
            className="btn btn-icon"
            onClick={onRedo}
            disabled={!canRedo}
            title="Redo (Ctrl+Y)"
          >
            <Redo2 size={14} />
          </button>
        </div>
      </div>

      <div className="header-center">
        <span className="project-filename" title={currentFilePath ?? activeSongTitle ?? 'Unsaved .vdjedit'}>
          {fileName}
          {dirty ? <span className="dirty-dot" title="Unsaved changes">●</span> : null}
        </span>
        {sourceDuration > 0 && (
          <span className="duration-pill" title="Edited duration vs Source duration">
            Out: <strong>{formatTimecode(editedDuration)}</strong>
            {Math.abs(editedDuration - sourceDuration) > 0.05 && (
              <span className="duration-orig"> (Src {formatTimecode(sourceDuration)})</span>
            )}
          </span>
        )}
        {hasSongQueue && onStepSongQueue && (
          <div className="song-queue-stepper">
            <button
              className="btn btn-xs btn-ghost"
              disabled={(songQueueIndex ?? 0) <= 0}
              onClick={() => onStepSongQueue(-1)}
              title="Open previous song in library queue"
            >
              ← Prev
            </button>
            <span className="song-queue-count">
              {(songQueueIndex ?? 0) + 1} / {songQueueTotal}
            </span>
            {onSaveLyricsAndNext && (
              <button
                className="btn btn-xs btn-primary"
                onClick={onSaveLyricsAndNext}
                title="Save lyrics to VirtualDJ extra.db (or draft if VDJ is open) and advance to the next song"
              >
                Save &amp; Next →
              </button>
            )}
            <button
              className="btn btn-xs btn-ghost"
              disabled={(songQueueIndex ?? 0) + 1 >= (songQueueTotal ?? 0)}
              onClick={() => onStepSongQueue(1)}
              title="Skip to next song in library queue"
            >
              Next →
            </button>
          </div>
        )}
        {pendingDraftCount !== undefined && pendingDraftCount > 0 && (
          <button
            className="btn btn-xs btn-accent-soft"
            onClick={onOpenLibrary}
            title="You have pending lyric drafts waiting to sync into VirtualDJ extra.db"
          >
            {pendingDraftCount} Draft{pendingDraftCount === 1 ? '' : 's'}
          </button>
        )}
      </div>

      <div className="header-right">
        <label className="compact-control" title="Track BPM (VirtualDJ beatgrid)">
          <span className="compact-label">BPM</span>
          <input
            type="number"
            className="bpm-input"
            value={bpm > 0 ? Number(bpm.toFixed(2)) : ''}
            min={40}
            max={240}
            step={0.1}
            placeholder="120"
            onChange={(e) => {
              const v = parseFloat(e.target.value);
              if (Number.isFinite(v) && v >= 30 && v <= 300) {
                onChangeBpm(v);
              }
            }}
          />
        </label>

        <label className="compact-control" title="Beatgrid magnetic snap">
          <Magnet size={13} className={snapDivision > 0 ? 'text-cyan' : 'text-muted'} />
          <select
            className="snap-select"
            value={snapDivision}
            onChange={(e) => onChangeSnap(Number(e.target.value) as SnapDivision)}
          >
            {SNAP_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        <button
          className={`btn btn-cache-${cacheStatusKind}`}
          onClick={onOpenCache}
          title="Video Playback Cache Manager (fast-seek proxies & A/B pre-buffering)"
        >
          {cacheStatusKind === 'caching' ? (
            <Loader2 size={13} className="spin" />
          ) : (
            <Zap size={13} />
          )}
          <span>{cacheStatusLabel}</span>
        </button>

        <button
          className="btn btn-ghost"
          onClick={onInspectXml}
          title="Inspect & copy generated .vdjedit XML"
        >
          <Code2 size={14} />
          <span>XML</span>
        </button>

        {onOpenUpdates && (
          <button
            className="btn btn-ghost"
            onClick={onOpenUpdates}
            title="Check for signed desktop updates"
          >
            <Download size={14} />
            <span>Updates</span>
          </button>
        )}

        <button
          className="btn btn-ghost"
          onClick={onOpenManual}
          title="Open built-in User Manual (F1)"
        >
          <BookOpen size={14} />
          <span>Manual</span>
        </button>

        <button
          className="btn btn-theme-toggle"
          onClick={onToggleTheme}
          title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
        >
          {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
          <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
        </button>

        <div className="btn-group window-controls">
          {isFullscreen && (
            <button
              className="btn btn-icon"
              onClick={onMinimizeWindow}
              title="Minimize Window"
            >
              <Minus size={14} />
            </button>
          )}
          <button
            className="btn btn-icon"
            onClick={onToggleFullscreen}
            title={
              isFullscreen
                ? 'Exit Borderless Fullscreen (F11)'
                : 'Enter Borderless Fullscreen (F11)'
            }
          >
            {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
          {isFullscreen && (
            <button
              className="btn btn-icon btn-win-close"
              onClick={onCloseWindow}
              title="Close Remix Soup (Alt+F4)"
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
