import React from 'react';
import { AlertTriangle, Loader2, Save, X } from 'lucide-react';

interface ExitConfirmModalProps {
  title: string;
  message: string;
  saveLabel: string;
  discardLabel?: string;
  saving: boolean;
  onSaveAndExit: () => void;
  onDiscardAndExit: () => void;
  onCancel: () => void;
}

export const ExitConfirmModal: React.FC<ExitConfirmModalProps> = ({
  title,
  message,
  saveLabel,
  discardLabel = 'Exit Without Saving',
  saving,
  onSaveAndExit,
  onDiscardAndExit,
  onCancel,
}) => {
  return (
    <div className="modal-backdrop" onClick={saving ? undefined : onCancel}>
      <div
        className="modal-card modal-exit-confirm"
        role="dialog"
        aria-modal="true"
        aria-labelledby="exit-confirm-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="modal-title" id="exit-confirm-title">
            <AlertTriangle size={16} className="text-orange" />
            <span>{title}</span>
          </div>
          <button
            className="btn btn-icon"
            onClick={onCancel}
            disabled={saving}
            title="Cancel (Esc)"
          >
            <X size={15} />
          </button>
        </div>

        <div className="exit-confirm-body">
          <p className="exit-confirm-msg">{message}</p>
          <div className="exit-confirm-actions">
            <button
              className="btn btn-ghost"
              onClick={onCancel}
              disabled={saving}
            >
              Cancel
            </button>
            <button
              className="btn btn-danger-soft"
              onClick={onDiscardAndExit}
              disabled={saving}
            >
              {discardLabel}
            </button>
            <button
              className="btn btn-primary"
              onClick={onSaveAndExit}
              disabled={saving}
              autoFocus
            >
              {saving ? <Loader2 size={13} className="spin" /> : <Save size={13} />}
              <span>{saving ? 'Saving…' : saveLabel}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
