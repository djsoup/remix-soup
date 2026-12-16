import React, { useState } from 'react';
import { Check, Copy, FileCode2, FolderOpen, Pencil, RefreshCw, Trash2, X } from 'lucide-react';
import type { VdjLibraryEditEntry } from '../../shared/types';
import { formatTimecode } from '../../shared/timelineMath';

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
  onRename: (filePath: string, newBaseName: string) => Promise<boolean>;
  onDelete: (filePath: string) => Promise<void>;
  onClose: () => void;
}

export const LibraryModal: React.FC<LibraryModalProps> = ({
  entries,
  loading,
  onRefresh,
  onSelect,
  onRename,
  onDelete,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [confirmPath, setConfirmPath] = useState<string | null>(null);
  const [deletingPath, setDeletingPath] = useState<string | null>(null);
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [savingRename, setSavingRename] = useState(false);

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

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title">
            <FolderOpen size={16} className="text-cyan" />
            <span>VirtualDJ Library — Cached .vdjedit Files ({entries.length})</span>
          </div>
          <div className="btn-group">
            <button
              className="btn btn-xs btn-ghost"
              onClick={onRefresh}
              disabled={loading}
              title="Re-scan VirtualDJ database.xml files for newly created edits"
            >
              <RefreshCw size={12} className={loading ? 'spin' : ''} />
              <span>{loading ? 'Scanning…' : 'Rescan VDJ DB'}</span>
            </button>
            <button className="btn btn-icon" onClick={onClose}>
              <X size={15} />
            </button>
          </div>
        </div>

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
                                  : 'Remove missing entry from Remix Soup cache'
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
      </div>
    </div>
  );
};
