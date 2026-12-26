import React, { useEffect, useState } from 'react';
import { Download, ExternalLink, Loader2, RefreshCw, ShieldCheck, X } from 'lucide-react';
import {
  checkForDesktopUpdate,
  getAppVersion,
  installDesktopUpdate,
  onUpdateProgress,
  openExternalUrl,
} from '../tauriBridge';
import type { UpdateCheckResult, UpdateProgressEvent } from '../vite-env';

const PAT_STORAGE_KEY = 'remix-soup-github-pat';
const RELEASES_FALLBACK_URL = 'https://github.com/djsoup/remix-soup/releases';

interface UpdatesModalProps {
  autoCheck?: boolean;
  onClose: () => void;
}

export const UpdatesModal: React.FC<UpdatesModalProps> = ({ autoCheck = false, onClose }) => {
  const [version, setVersion] = useState<string>('1.0.0');
  const [token, setToken] = useState<string>(() => {
    try {
      return localStorage.getItem(PAT_STORAGE_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [checking, setChecking] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [result, setResult] = useState<UpdateCheckResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<UpdateProgressEvent | null>(null);

  useEffect(() => {
    getAppVersion()
      .then(setVersion)
      .catch(() => {});
    const off = onUpdateProgress((evt) => setProgress(evt));
    return () => off();
  }, []);

  const handleSaveToken = (next: string) => {
    setToken(next);
    try {
      if (next.trim()) localStorage.setItem(PAT_STORAGE_KEY, next.trim());
      else localStorage.removeItem(PAT_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  };

  const handleCheck = async () => {
    setChecking(true);
    setError(null);
    setProgress(null);
    try {
      const res = await checkForDesktopUpdate(token);
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    if (autoCheck) {
      void handleCheck();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoCheck]);

  const handleInstall = async () => {
    setInstalling(true);
    setError(null);
    try {
      await installDesktopUpdate();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setInstalling(false);
    }
  };

  const progressPct =
    progress?.stage === 'installing'
      ? 100
      : progress?.stage === 'downloading' && progress.total && progress.total > 0
        ? Math.min(100, Math.round(((progress.downloaded ?? 0) / progress.total) * 100))
        : null;

  const progressText =
    progress?.stage === 'installing'
      ? 'Installing update and restarting…'
      : progress?.stage === 'downloading'
        ? progressPct !== null
          ? `Downloading update… ${progressPct}%`
          : `Downloading update… ${((progress.downloaded ?? 0) / (1024 * 1024)).toFixed(1)} MB`
        : null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-updates" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title">
            <ShieldCheck size={16} className="text-cyan" />
            <span>Desktop Updates</span>
            <span className="pill-mini">v{version}</span>
          </div>
          <button className="btn btn-icon" onClick={onClose} title="Close (Esc)">
            <X size={15} />
          </button>
        </div>

        <div className="updates-body">
          <p className="updates-hint">
            <code>djsoup/remix-soup</code> is a private repository. Paste a fine-grained GitHub
            PAT with <strong>Contents: Read-only</strong> permission to check and install signed
            desktop updates automatically.
          </p>

          <label className="insp-field">
            <span>GitHub Read-Only Token (stored locally)</span>
            <input
              type="password"
              className="updates-token-input"
              placeholder="github_pat_..."
              value={token}
              onChange={(e) => handleSaveToken(e.target.value)}
              disabled={checking || installing}
            />
          </label>

          {error && <div className="updates-status updates-error">{error}</div>}

          {result && !error && (
            <div
              className={`updates-status ${
                result.available ? 'updates-available' : 'updates-ok'
              }`}
            >
              <div className="updates-status-title">{result.message}</div>
              {result.notes && <pre className="updates-notes">{result.notes}</pre>}
            </div>
          )}

          {progressText && (
            <div className="updates-progress-wrap">
              <div className="updates-progress-label">{progressText}</div>
              <div className="project-load-bar-track">
                <div
                  className={`project-load-bar-fill ${(progressPct ?? 0) >= 100 ? 'is-done' : 'is-active'}`}
                  style={{ width: `${progressPct ?? 15}%` }}
                />
              </div>
            </div>
          )}

          <div className="updates-actions">
            <button
              className="btn btn-primary"
              onClick={() => void handleCheck()}
              disabled={checking || installing}
            >
              {checking ? <Loader2 size={13} className="spin" /> : <RefreshCw size={13} />}
              <span>{checking ? 'Checking…' : 'Check for Updates'}</span>
            </button>

            {result?.canInstall && (
              <button
                className="btn btn-accent-soft"
                onClick={() => void handleInstall()}
                disabled={installing}
              >
                {installing ? <Loader2 size={13} className="spin" /> : <Download size={13} />}
                <span>{installing ? 'Installing…' : 'Install & Restart'}</span>
              </button>
            )}

            <button
              className="btn btn-ghost"
              onClick={() =>
                void openExternalUrl(result?.releaseUrl || RELEASES_FALLBACK_URL).catch(() => {})
              }
            >
              <ExternalLink size={13} />
              <span>Open Releases</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
