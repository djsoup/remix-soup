import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  Download,
  ExternalLink,
  Loader2,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { IS_BLOOD } from '../bloodBridge';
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
  autoInstall?: boolean;
  initialResult?: UpdateCheckResult | null;
  hasUnsavedChanges?: boolean;
  onUpdateResult?: (res: UpdateCheckResult) => void;
  onRequestGuardedInstall?: () => void;
  onClose: () => void;
}

function formatInstallModeLabel(mode?: UpdateCheckResult['installMode']): string | null {
  if (mode === 'nsis') return 'NSIS Installer';
  if (mode === 'portable') return 'Portable';
  if (mode === 'dev-repo') return 'Source Checkout';
  if (mode === 'tauri') return 'Tauri';
  return null;
}

export const UpdatesModal: React.FC<UpdatesModalProps> = ({
  autoCheck = false,
  autoInstall = false,
  initialResult = null,
  hasUnsavedChanges = false,
  onUpdateResult,
  onRequestGuardedInstall,
  onClose,
}) => {
  const [version, setVersion] = useState<string>('1.0.0');
  const [token, setToken] = useState<string>(() => {
    try {
      return localStorage.getItem(PAT_STORAGE_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [tokenOpen, setTokenOpen] = useState<boolean>(() => {
    try {
      return Boolean(localStorage.getItem(PAT_STORAGE_KEY)?.trim() || initialResult?.authRequired);
    } catch {
      return Boolean(initialResult?.authRequired);
    }
  });
  const [checking, setChecking] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [result, setResult] = useState<UpdateCheckResult | null>(initialResult);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<UpdateProgressEvent | null>(null);

  useEffect(() => {
    getAppVersion()
      .then(setVersion)
      .catch(() => {});
    const off = onUpdateProgress((evt) => setProgress(evt));
    return () => off();
  }, []);

  useEffect(() => {
    if (initialResult && !result) {
      setResult(initialResult);
      if (initialResult.authRequired) setTokenOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialResult]);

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
      const res = await checkForDesktopUpdate(token.trim() ? token.trim() : undefined);
      setResult(res);
      if (res.authRequired) setTokenOpen(true);
      onUpdateResult?.(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setChecking(false);
    }
  };

  const runInstallNow = async () => {
    setInstalling(true);
    setError(null);
    try {
      await installDesktopUpdate();
      if (IS_BLOOD) {
        setRestarting(true);
        window.setTimeout(() => {
          window.close();
        }, 450);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setInstalling(false);
      setRestarting(false);
    }
  };

  const handleInstall = async () => {
    if (hasUnsavedChanges && onRequestGuardedInstall) {
      onRequestGuardedInstall();
      return;
    }
    await runInstallNow();
  };

  useEffect(() => {
    if (autoCheck) {
      void handleCheck();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoCheck]);

  useEffect(() => {
    if (autoInstall && result?.canInstall && !installing) {
      void runInstallNow();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoInstall]);

  const cleanVersion = version.replace(/^v/i, '');
  const modeLabel = formatInstallModeLabel(result?.installMode);

  const progressPct =
    progress?.stage === 'installing' || restarting
      ? 100
      : progress?.stage === 'verifying'
        ? 96
        : progress?.stage === 'downloading' && progress.total && progress.total > 0
          ? Math.min(94, Math.round(((progress.downloaded ?? 0) / progress.total) * 94))
          : null;

  const progressText = restarting
    ? 'Restarting Blood Soup…'
    : progress?.message
      ? progress.message
      : progress?.stage === 'installing'
        ? 'Applying update and restarting Blood Soup…'
        : progress?.stage === 'verifying'
          ? 'Verifying SHA-256 checksum…'
          : progress?.stage === 'downloading'
            ? progressPct !== null
              ? `Downloading update… ${progressPct}%`
              : `Downloading update… ${((progress.downloaded ?? 0) / (1024 * 1024)).toFixed(1)} MB`
            : null;

  return (
    <div className="modal-backdrop" onClick={() => { if (!installing) onClose(); }}>
      <div className="modal-card modal-updates" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title">
            <ShieldCheck size={16} className="text-cyan" />
            <span>Blood Soup Updates</span>
            <span className="pill-mini">v{cleanVersion}</span>
            {modeLabel && <span className="updates-mode-pill">{modeLabel}</span>}
          </div>
          <button
            className="btn btn-icon"
            onClick={onClose}
            disabled={installing}
            title="Close (Esc)"
          >
            <X size={15} />
          </button>
        </div>

        <div className="updates-body">
          <p className="updates-hint">
            Checks stable GitHub Releases for <strong>Blood Soup</strong>, verifies the downloaded
            installer or portable archive against <code>SHA256SUMS</code>, applies the upgrade, and
            relaunches automatically.
          </p>

          {error && <div className="updates-status updates-error">{error}</div>}

          {result && !error && (
            <div
              className={`updates-status ${
                result.available
                  ? 'updates-available'
                  : result.authRequired
                    ? 'updates-error'
                    : 'updates-ok'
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

          <details
            className="updates-details"
            open={tokenOpen}
            onToggle={(e) => setTokenOpen((e.target as HTMLDetailsElement).open)}
          >
            <summary className="updates-details-summary">
              <ChevronDown size={13} className={tokenOpen ? 'updates-caret-open' : 'updates-caret'} />
              <span>Private Repo Token (optional)</span>
            </summary>
            <div className="updates-details-body">
              <p className="updates-hint">
                Public releases require no token. If <code>djsoup/remix-soup</code> is still
                private and <code>gh</code> CLI is not signed in locally, paste a read-only
                fine-grained GitHub PAT below.
              </p>
              <input
                type="password"
                className="updates-token-input"
                placeholder="github_pat_..."
                value={token}
                onChange={(e) => handleSaveToken(e.target.value)}
                disabled={checking || installing}
              />
            </div>
          </details>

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
                <span>{restarting ? 'Restarting…' : installing ? 'Installing…' : 'Install & Restart'}</span>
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
