import React, { useEffect, useRef, useState } from 'react';

interface NumericInputProps {
  value: number;
  onCommit: (next: number) => void;
  min?: number;
  max?: number;
  step?: number | string;
  decimals?: number;
  integer?: boolean;
  className?: string;
  placeholder?: string;
  disabled?: boolean;
  title?: string;
}

function formatNumericValue(value: number, decimals?: number): string {
  if (!Number.isFinite(value)) return '';
  if (decimals !== undefined) {
    return String(Number(value.toFixed(decimals)));
  }
  return String(value);
}

/**
 * Draft-buffered numeric input so intermediate keystrokes (e.g. typing "95" over "120"
 * or clearing before entering a new value) never snap back until Enter or blur.
 */
export const NumericInput: React.FC<NumericInputProps> = ({
  value,
  onCommit,
  min,
  max,
  step,
  decimals,
  integer = false,
  className,
  placeholder,
  disabled,
  title,
}) => {
  const [draft, setDraft] = useState<string>(() => formatNumericValue(value, decimals));
  const focusedRef = useRef(false);
  const skipNextBlurCommitRef = useRef(false);

  useEffect(() => {
    if (!focusedRef.current) {
      setDraft(formatNumericValue(value, decimals));
    }
  }, [value, decimals]);

  const commitDraft = () => {
    const trimmed = draft.trim();
    const parsed = integer ? parseInt(trimmed, 10) : parseFloat(trimmed);
    const validMin = min === undefined || parsed >= min;
    const validMax = max === undefined || parsed <= max;
    if (trimmed !== '' && Number.isFinite(parsed) && validMin && validMax) {
      const normalized = integer ? Math.round(parsed) : parsed;
      if (Math.abs(normalized - value) < 1e-9) {
        setDraft(formatNumericValue(value, decimals));
        return;
      }
      onCommit(normalized);
      setDraft(formatNumericValue(normalized, decimals));
    } else {
      setDraft(formatNumericValue(value, decimals));
    }
  };

  return (
    <input
      type="number"
      className={className}
      min={min}
      max={max}
      step={step}
      placeholder={placeholder}
      disabled={disabled}
      title={title}
      value={draft}
      onFocus={() => {
        focusedRef.current = true;
      }}
      onChange={(e) => {
        setDraft(e.target.value);
      }}
      onBlur={() => {
        focusedRef.current = false;
        if (skipNextBlurCommitRef.current) {
          skipNextBlurCommitRef.current = false;
          return;
        }
        commitDraft();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          skipNextBlurCommitRef.current = true;
          commitDraft();
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          skipNextBlurCommitRef.current = true;
          setDraft(formatNumericValue(value, decimals));
          e.currentTarget.blur();
        }
      }}
    />
  );
};
