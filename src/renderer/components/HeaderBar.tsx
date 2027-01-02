import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  Code2,
  Download,
  FilePlus2,
  FolderOpen,
  Library,
  Loader2,
  Magnet,
  Maximize2,
  Minimize2,
  Minus,
  Palette,
  Redo2,
  Save,
  SaveAll,
  Undo2,
  X,
  Zap,
} from 'lucide-react';
import type { AppTheme, SnapDivision } from '../../shared/types';
import { formatTimecode } from '../../shared/timelineMath';
import { computeNextVersionedPath } from '../../shared/vdjedit';
import { NumericInput } from './NumericInput';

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
  availableUpdateVersion?: string | null;
  onOpenCache: () => void;
  cacheStatusLabel: string;
  cacheStatusKind: 'ready' | 'caching' | 'idle' | 'off';
  onUndo: () => void;
  onRedo: () => void;
  onChangeBpm: (bpm: number) => void;
  onChangeSnap: (div: SnapDivision) => void;
  theme: AppTheme;
  onChangeTheme: (theme: AppTheme) => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onMinimizeWindow: () => void;
  onCloseWindow: () => void;
  songQueueIndex?: number;
  songQueueTotal?: number;
  pendingDraftCount?: number;
  onSyncPendingDrafts?: () => void;
  activeSongTitle?: string;
  onStepSongQueue?: (delta: number) => void;
  onSaveLyricsAndNext?: () => void;
}

const THEME_OPTIONS: { value: AppTheme; label: string }[] = [
  { value: 'marrow', label: 'Obsidian Marrow' },
  { value: 'club', label: 'Velvet Club' },
  { value: 'bone', label: 'Bleached Bone' },
];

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
  availableUpdateVersion,
  onOpenCache,
  cacheStatusLabel,
  cacheStatusKind,
  onUndo,
  onRedo,
  onChangeBpm,
  onChangeSnap,
  theme,
  onChangeTheme,
  isFullscreen,
  onToggleFullscreen,
  onMinimizeWindow,
  onCloseWindow,
  songQueueIndex,
  songQueueTotal,
  pendingDraftCount,
  onSyncPendingDrafts,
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

  const [saveMenuOpen, setSaveMenuOpen] = useState(false);
  const saveMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!saveMenuOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (saveMenuRef.current && !saveMenuRef.current.contains(e.target as Node)) {
        setSaveMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSaveMenuOpen(false);
    };
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [saveMenuOpen]);

  const hasSongQueue =
    !currentFilePath &&
    songQueueTotal !== undefined &&
    songQueueTotal > 0 &&
    songQueueIndex !== undefined &&
    songQueueIndex >= 0;

  return (
    <header className="header-bar">
      <div className="header-left">
        <div className="brand-badge" title="Blood Soup Studio">
          <img src="./icon.png" alt="Blood Soup" className="brand-logo-img" />
          <span className="brand-title">Blood Soup</span>
          <span className="brand-heartbeat" aria-hidden="true" />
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
          <div className="save-split-group" ref={saveMenuRef}>
            <button
              className="btn btn-primary save-split-main"
              onClick={onSave}
              title="Save .vdjedit (Ctrl+S)"
            >
              <Save size={14} />
              <span>Save</span>
            </button>
            <button
              type="button"
              className="btn btn-primary save-split-caret"
              aria-haspopup="menu"
              aria-expanded={saveMenuOpen}
              onClick={() => setSaveMenuOpen((open) => !open)}
              title="More save options (Save version, Save As, Inspect XML)"
            >
              <ChevronDown size={13} />
            </button>
            {saveMenuOpen && (
              <div className="save-dropdown-menu" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  className="save-dropdown-item"
                  onClick={() => {
                    setSaveMenuOpen(false);
                    onSaveNewVersion();
                  }}
                  title={`Save as a fresh ${nextVerLabel} copy so VirtualDJ automatically imports all updated Remix Points & Action POIs (Ctrl+Alt+S)`}
                >
                  <SaveAll size={13} />
                  <span>Save {nextVerLabel} (New Copy)</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="save-dropdown-item"
                  onClick={() => {
                    setSaveMenuOpen(false);
                    onSaveAs();
                  }}
                  title="Save As... (Ctrl+Shift+S)"
                >
                  <SaveAll size={13} />
                  <span>Save As…</span>
                </button>
                <div className="save-dropdown-sep" />
                <button
                  type="button"
                  role="menuitem"
                  className="save-dropdown-item"
                  onClick={() => {
                    setSaveMenuOpen(false);
                    onInspectXml();
                  }}
                  title="Inspect & copy generated .vdjedit XML"
                >
                  <Code2 size={13} />
                  <span>Inspect XML</span>
                </button>
              </div>
            )}
          </div>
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
            onClick={onSyncPendingDrafts ?? onOpenLibrary}
            title="Sync pending lyric & Song Map drafts into VirtualDJ"
          >
            Sync {pendingDraftCount} Draft{pendingDraftCount === 1 ? '' : 's'}
          </button>
        )}
      </div>

      <div className="header-right">
        <label className="compact-control" title="Track BPM (VirtualDJ beatgrid)">
          <span className="compact-label">BPM</span>
          <NumericInput
            className="bpm-input"
            value={bpm > 0 ? bpm : 120}
            min={30}
            max={300}
            step={0.1}
            decimals={2}
            placeholder="120"
            onCommit={onChangeBpm}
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

        {onOpenUpdates && (
          <button
            className={availableUpdateVersion ? 'btn btn-update-ready' : 'btn btn-ghost'}
            onClick={onOpenUpdates}
            title={
              availableUpdateVersion
                ? `Blood Soup ${availableUpdateVersion} is available — click to install`
                : 'Check for Blood Soup updates'
            }
          >
            {availableUpdateVersion && <span className="update-dot" aria-hidden="true" />}
            <Download size={14} />
            <span>{availableUpdateVersion ? `Update ${availableUpdateVersion}` : 'Updates'}</span>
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

        <label className="theme-select-wrap" title="Switch Blood & Bone color template">
          <Palette size={13} />
          <select
            className="theme-select"
            aria-label="Color template"
            value={theme}
            onChange={(e) => onChangeTheme(e.target.value as AppTheme)}
          >
            {THEME_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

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
              title="Close Blood Soup (Alt+F4)"
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
