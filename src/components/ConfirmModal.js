import React, { useEffect, useState } from 'react';
import './ConfirmModal.css';

// Three decimals so ⅛ steps (0.125) survive the float cleanup.
function round(v) {
  return Math.round(v * 1000) / 1000;
}

export default function ConfirmModal({
  title,
  hint,
  amount,
  confirmLabel,
  destructive,
  busy,
  onConfirm,
  onClose,
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(amount?.value ?? null);
  const [text, setText] = useState(amount ? String(round(amount.value)) : '');

  const close = React.useCallback(() => {
    if (busy) return;
    setOpen(false);
    setTimeout(onClose, 180);
  }, [busy, onClose]);

  useEffect(() => {
    const id = requestAnimationFrame(() => setOpen(true));
    return () => cancelAnimationFrame(id);
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close]);

  const handleBackdrop = (e) => {
    if (e.target === e.currentTarget) close();
  };

  const normalize = (v) => {
    const snapped = amount.snapToStep ? Math.round(v / amount.step) * amount.step : v;
    return round(Math.max(amount.min, Math.min(amount.max, snapped)));
  };

  const parseText = () => {
    const parsed = Number(text);
    return text.trim() !== '' && Number.isFinite(parsed) ? normalize(parsed) : value;
  };

  const commitText = () => {
    const next = parseText();
    setValue(next);
    setText(String(next));
    return next;
  };

  const step = (dir) => {
    if (!amount) return;
    const next = normalize(commitText() + dir * amount.step);
    setValue(next);
    setText(String(next));
  };

  const handleConfirm = async () => {
    try {
      await onConfirm(amount ? commitText() : undefined);
    } finally {
      setOpen(false);
      setTimeout(onClose, 180);
    }
  };

  const canDec = amount ? round(value - amount.step) >= amount.min : false;
  const canInc = amount ? round(value + amount.step) <= amount.max : false;
  const detail = amount?.detail ? amount.detail(parseText()) : null;

  return (
    <>
      <div className={'cm-scrim' + (open ? ' on' : '')} onClick={handleBackdrop} />
      <div className={'cm-sheet' + (open ? ' on' : '')} role="dialog" aria-modal="true">
        <div className="cm-grab" aria-hidden="true" />
        <div className="cm-title">{title}</div>
        {amount && (
          <div className="cm-amt">
            <button
              type="button"
              className="cm-step"
              onClick={() => step(-1)}
              disabled={busy || !canDec}
              aria-label="Decrease"
            >
              −
            </button>
            <div className="cm-amt__value">
              <input
                className="cm-amt__input"
                type="text"
                inputMode="decimal"
                value={text}
                onChange={(e) => setText(e.target.value)}
                onBlur={commitText}
                onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                disabled={busy}
                aria-label={`Amount in ${amount.unit}`}
              />
              <span>{detail ? `${amount.unit} · ${detail}` : amount.unit}</span>
            </div>
            <button
              type="button"
              className="cm-step"
              onClick={() => step(1)}
              disabled={busy || !canInc}
              aria-label="Increase"
            >
              +
            </button>
          </div>
        )}
        {hint && <p className="cm-hint">{hint}</p>}
        <div className="cm-actions">
          <button
            type="button"
            className="cm-btn cm-btn--cancel"
            onClick={close}
            disabled={busy}
          >
            Cancel
          </button>
          <button
            type="button"
            className={'cm-btn cm-btn--primary' + (destructive ? ' cm-btn--danger' : '')}
            onClick={handleConfirm}
            disabled={busy}
          >
            {busy ? 'Working…' : confirmLabel}
          </button>
        </div>
      </div>
    </>
  );
}
