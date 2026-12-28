import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Icon } from './Icons.jsx';

export function Button({ variant = 'default', size, loading, block, children, className = '', ...p }) {
  const cls = ['btn', variant !== 'default' && `btn-${variant}`, size && `btn-${size}`, block && 'btn-block', className].filter(Boolean).join(' ');
  return (
    <button className={cls} disabled={loading || p.disabled} {...p}>
      {loading && <span className="spinner" style={{ width: 14, height: 14 }} />}
      {children}
    </button>
  );
}

export const Spinner = ({ lg }) => <span className={`spinner ${lg ? 'spinner-lg' : ''}`} role="status" aria-label="Loading" />;
export const Loading = () => <div className="center"><Spinner lg /></div>;

export function Progress({ value }) {
  return (
    <div className="progress" role="progressbar" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100}>
      <div style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

export function Notice({ kind = 'info', children, title }) {
  const ic = { warning: Icon.Alert, danger: Icon.Alert, info: Icon.Info, success: Icon.Check }[kind];
  return (
    <div className={`notice notice-${kind}`} role={kind === 'danger' ? 'alert' : 'note'}>
      {ic({})}
      <div>{title && <strong style={{ display: 'block', marginBottom: 2 }}>{title}</strong>}{children}</div>
    </div>
  );
}

export function Empty({ icon = Icon.Film, title, children, action }) {
  return (
    <div className="empty">
      {icon({})}
      <h3 style={{ color: 'var(--text)', marginBottom: 6 }}>{title}</h3>
      <div className="muted">{children}</div>
      {action && <div style={{ marginTop: 16 }}>{action}</div>}
    </div>
  );
}

export function Modal({ open, onClose, title, children, wide, footer }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className={`modal ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="row-between" style={{ marginBottom: 16 }}>
          <h3 style={{ fontSize: 18 }}>{title}</h3>
          <button className="btn btn-ghost icon-btn" onClick={onClose} aria-label="Close"><Icon.X /></button>
        </div>
        {children}
        {footer && <div className="row" style={{ justifyContent: 'flex-end', marginTop: 20 }}>{footer}</div>}
      </div>
    </div>
  );
}

export function Switch({ checked, onChange, label }) {
  return (
    <label className="switch" title={label}>
      <input type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} aria-label={label} />
      <span />
    </label>
  );
}

export function Seg({ value, options, onChange, ariaLabel }) {
  return (
    <div className="seg" role="radiogroup" aria-label={ariaLabel}>
      {options.map((o) => {
        const v = typeof o === 'object' ? o.value : o;
        const l = typeof o === 'object' ? o.label : o;
        return (
          <button key={String(v)} type="button" role="radio" aria-checked={value === v} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>
            {l}
          </button>
        );
      })}
    </div>
  );
}

const STATUS = {
  queued: ['Queued', 'badge'], ingesting: ['Importing', 'badge-info'], transcribing: ['Transcribing', 'badge-info'],
  analyzing: ['Analyzing', 'badge-primary'], rendering: ['Rendering', 'badge-primary'], ready: ['Ready', 'badge-success'],
  failed: ['Failed', 'badge-danger'], draft: ['Edited', 'badge-warning'], active: ['Running', 'badge-info'], completed: ['Done', 'badge-success'],
  pending: ['Pending', 'badge-warning'], scheduled: ['Scheduled', 'badge-info'], publishing: ['Publishing', 'badge-primary'],
  published: ['Published', 'badge-success'], manual_pending: ['Manual upload', 'badge-warning'], canceled: ['Canceled', 'badge'],
  succeeded: ['Paid', 'badge-success'],
};
export function StatusBadge({ status }) {
  const [label, cls] = STATUS[status] || [status, 'badge'];
  const live = ['ingesting', 'transcribing', 'analyzing', 'rendering', 'active', 'publishing', 'queued'].includes(status);
  return <span className={`badge ${cls}`}><span className={`dot ${live ? 'pulse' : ''}`} />{label}</span>;
}

export function Field({ label, error, children, hint }) {
  return (
    <div className="field">
      {label && <label className="label">{label}</label>}
      {children}
      {hint && !error && <div className="faint small" style={{ marginTop: 6 }}>{hint}</div>}
      {error && <div className="field-error">{error}</div>}
    </div>
  );
}

// ───────── Toasts ─────────
const ToastCtx = createContext(() => {});
export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const push = useCallback((message, kind = 'info') => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t, { id, message, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => <div key={t.id} className={`toast toast-${t.kind}`}>{t.message}</div>)}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

export function useConfirm() {
  const [state, setState] = useState(null);
  const confirm = (opts) => new Promise((resolve) => setState({ ...opts, resolve }));
  const close = (v) => {
    state?.resolve(v);
    setState(null);
  };
  const dialog = (
    <Modal open={!!state} onClose={() => close(false)} title={state?.title || 'Are you sure?'}
      footer={<><Button variant="ghost" onClick={() => close(false)}>Cancel</Button><Button variant={state?.danger ? 'danger' : 'primary'} onClick={() => close(true)}>{state?.confirmLabel || 'Confirm'}</Button></>}>
      <p className="muted">{state?.message}</p>
    </Modal>
  );
  return [confirm, dialog];
}
