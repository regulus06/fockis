import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Loader2, X } from "lucide-react";

import { errText } from "../../gifts-coins/gcApi";

export type Lean = Record<string, any>;

export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);
  const fn = useRef(load);
  fn.current = load;
  const refetch = useCallback(async () => {
    const n = ++seq.current;
    setLoading(true);
    setError("");
    try {
      const r = await fn.current();
      if (n === seq.current) setData(r);
    } catch (e) {
      if (n === seq.current) setError(errText(e, "Couldn't load this."));
    } finally {
      if (n === seq.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    void refetch();
  }, [refetch]);
  return { data, setData, error, loading, refetch };
}

export function State({ loading, error, onRetry, empty, children }: { loading?: boolean; error?: string; onRetry?: () => void; empty?: string | false; children?: ReactNode }) {
  if (error)
    return (
      <div className="gca-state" role="alert">
        <p className="gca-error">{error}</p>
        {onRetry && (
          <button type="button" className="gca-btn gca-btn--outline" onClick={onRetry}>
            Try again
          </button>
        )}
      </div>
    );
  if (loading)
    return (
      <div className="gca-state" role="status">
        <Loader2 size={20} className="gca-spin" aria-hidden="true" /> Loading…
      </div>
    );
  if (empty) return <div className="gca-state gca-muted">{empty}</div>;
  return <>{children}</>;
}

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} className={`gca-switch${checked ? " is-on" : ""}`} onClick={() => onChange(!checked)}>
      <span />
    </button>
  );
}

export function Modal({ title, children, onClose, wide }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);
  return createPortal(
    <div className="gca gca-modal" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`gca-modal__box${wide ? " gca-modal__box--wide" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
        <header>
          <h2>{title}</h2>
          <button type="button" className="gca-icon-btn" aria-label="Close" onClick={onClose}>
            <X size={18} />
          </button>
        </header>
        <div className="gca-modal__body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

/**
 * Confirmation for platform-wide or account restrictions: a reason is
 * required and goes in the audit log.
 */
export function ConfirmReason({ title, text, confirmLabel, onConfirm, onClose, danger }: { title: string; text: string; confirmLabel: string; onConfirm: (reason: string) => Promise<void>; onClose: () => void; danger?: boolean }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Modal title={title} onClose={onClose}>
      <p>{text}</p>
      <label className="gca-field">
        <span>Reason (recorded in the audit log)</span>
        <textarea value={reason} maxLength={500} rows={3} onChange={(e) => setReason(e.target.value)} />
      </label>
      {error && <p className="gca-error">{error}</p>}
      <div className="gca-actions">
        <button type="button" className="gca-btn gca-btn--outline" onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button
          type="button"
          className={`gca-btn ${danger ? "gca-btn--danger" : "gca-btn--primary"}`}
          disabled={busy || reason.trim().length < 3}
          onClick={async () => {
            setBusy(true);
            setError("");
            try {
              await onConfirm(reason.trim());
              onClose();
            } catch (e) {
              setError(errText(e));
              setBusy(false);
            }
          }}
        >
          {busy && <Loader2 size={16} className="gca-spin" aria-hidden="true" />} {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

export function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) {
  if (pages <= 1) return null;
  return (
    <nav className="gca-pager" aria-label="Pages">
      <button type="button" className="gca-btn gca-btn--outline gca-btn--sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Previous
      </button>
      <span>
        Page {page} of {pages}
      </span>
      <button type="button" className="gca-btn gca-btn--outline gca-btn--sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        Next
      </button>
    </nav>
  );
}

/** Restrained navy bar chart (no colours), with an accessible table fallback. */
export function Bars({ rows, label, valueLabel }: { rows: { key: string; value: number }[]; label: string; valueLabel: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="gca-muted gca-small">No activity in this period.</p>;
  return (
    <figure className="gca-bars">
      <div className="gca-bars__plot" aria-hidden="true">
        {rows.map((r) => (
          <div key={r.key} className="gca-bars__col" title={`${r.key}: ${r.value.toLocaleString()} ${valueLabel}`}>
            <span style={{ height: `${Math.max(2, (r.value / max) * 100)}%` }} />
          </div>
        ))}
      </div>
      <figcaption className="gca-muted gca-small">
        {label}: {rows[0].key} – {rows[rows.length - 1].key}, peak {max.toLocaleString()} {valueLabel}
      </figcaption>
      <table className="gca-sr">
        <caption>{label}</caption>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <th>{r.key}</th>
              <td>{r.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

export const when = (d: string | null | undefined) => (d ? new Date(d).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "—");
export const n = (v: number | null | undefined) => Number(v ?? 0).toLocaleString("en-US");
export const usd = (cents: number | null | undefined, currency = "USD") => (cents === null || cents === undefined ? "—" : new Intl.NumberFormat("en-US", { style: "currency", currency }).format(cents / 100));

export function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}
