import React from 'react';
import {
  Film,
  Music,
  Plus,
  PlusCircle,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type { MediaBinItem } from '../../shared/types';

interface MediaBinProps {
  baseSourcePath: string;
  baseSourceSize: number;
  items: MediaBinItem[];
  activeSourceBinId: string | null;
  onSetBaseSource: () => void;
  onAddVideoClips: () => void;
  onSelectBinItem: (item: MediaBinItem) => void;
  onInsertAtPlayhead: (item: MediaBinItem) => void;
  onRemoveBinItem: (id: string) => void;
}

function formatBytes(bytes: number): string {
  if (!bytes) return '0 B';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const MediaBin: React.FC<MediaBinProps> = ({
  baseSourcePath,
  baseSourceSize,
  items,
  activeSourceBinId,
  onSetBaseSource,
  onAddVideoClips,
  onSelectBinItem,
  onInsertAtPlayhead,
  onRemoveBinItem,
}) => {
  const baseName = baseSourcePath
    ? baseSourcePath.split(/[\\/]/).pop() ?? baseSourcePath
    : 'No base track selected';

  return (
    <aside className="panel media-bin">
      <div className="panel-header">
        <span className="panel-title">Media Bin</span>
        <button
          className="btn btn-xs btn-primary"
          onClick={onAddVideoClips}
          title="Import video clips (.mp4, .mov, .webm) to bin"
        >
          <Plus size={13} />
          <span>Add Video</span>
        </button>
      </div>

      {/* Base Source Track Card */}
      <div className="bin-section">
        <div className="bin-section-label">BASE TRACK (&lt;edit source&gt;)</div>
        <div className={`base-track-card ${baseSourcePath ? '' : 'empty'}`}>
          <div className="base-track-info">
            <Music size={15} className="text-cyan shrink-0" />
            <div className="min-w-0">
              <div className="bin-item-name" title={baseSourcePath}>
                {baseName}
              </div>
              <div className="bin-item-sub">
                {baseSourcePath ? formatBytes(baseSourceSize) : 'Pick audio/video base file'}
              </div>
            </div>
          </div>
          <button
            className="btn btn-xs btn-ghost"
            onClick={onSetBaseSource}
            title="Select or relink base audio/video source file"
          >
            <RefreshCw size={12} />
            <span>{baseSourcePath ? 'Relink' : 'Browse'}</span>
          </button>
        </div>
      </div>

      {/* Video Clips List */}
      <div className="bin-section bin-list-wrap">
        <div className="bin-section-label">
          VIDEO CLIPS ({items.length})
        </div>

        {items.length === 0 ? (
          <div className="bin-empty">
            <Film size={24} className="text-muted" />
            <p>Import video clips to trim in the Source Monitor or insert onto the timeline.</p>
          </div>
        ) : (
          <div className="bin-list">
            {items.map((item) => {
              const isSelected = item.id === activeSourceBinId;
              return (
                <div
                  key={item.id}
                  className={`bin-item ${isSelected ? 'selected' : ''}`}
                  onClick={() => onSelectBinItem(item)}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData('application/vdj-bin-id', item.id);
                    e.dataTransfer.effectAllowed = 'copy';
                  }}
                >
                  <Film size={14} className="text-purple shrink-0" />
                  <div className="bin-item-body">
                    <div className="bin-item-name" title={item.path}>
                      {item.name}
                    </div>
                    <div className="bin-item-sub">
                      <span>{formatBytes(item.size)}</span>
                      {item.bpm ? (
                        <span className="pill-mini">{item.bpm.toFixed(1)} BPM</span>
                      ) : null}
                    </div>
                  </div>
                  <div className="bin-item-actions">
                    <button
                      className="btn btn-icon-xs"
                      title="Insert onto timeline at playhead"
                      onClick={(e) => {
                        e.stopPropagation();
                        onInsertAtPlayhead(item);
                      }}
                    >
                      <PlusCircle size={14} />
                    </button>
                    <button
                      className="btn btn-icon-xs text-danger"
                      title="Remove from Media Bin"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveBinItem(item.id);
                      }}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
};
