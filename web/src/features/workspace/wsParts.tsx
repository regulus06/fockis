/**
 * wsParts.tsx — small building blocks shared by the workspace pages:
 * form controls, the branded email preview, the modal, the "subscription
 * required" dialog (keeps the draft) and the contact-conflict chooser.
 */

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Info, Lock, Video, X } from "lucide-react";

import { FockisMark } from "./WorkspaceLayout";
import { wsApi, type Contact, type Lean, type WsError } from "./wsApi";

/* ---------------------------------------------------------------- controls */

export function Check({ label, checked, onChange, disabled, hint }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; hint?: string }) {
  return (
    <label className={"wsx-check" + (disabled ? " is-disabled" : "")}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>
        {label}
        {hint && <Hint text={hint} />}
      </span>
    </label>
  );
}

export function Radio({ name, label, checked, onChange }: { name: string; label: ReactNode; checked: boolean; onChange: () => void }) {
  return (
    <label className="wsx-radio">
      <input type="radio" name={name} checked={checked} onChange={onChange} />
      <span>{label}</span>
    </label>
  );
}

export function Toggle({ label, checked, onChange, disabled }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="wsx-toggle">
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="wsx-toggle__track" aria-hidden="true" />
      <span>{label}</span>
    </label>
  );
}

export function Hint({ text }: { text: string }) {
  return (
    <span className="wsx-info" title={text} aria-label={text} role="img">
      {" "}
      <Info />
    </span>
  );
}

export function Field({ label, required, children, hint, className }: { label: ReactNode; required?: boolean; children: ReactNode; hint?: string; className?: string }) {
  return (
    <label className={"wsx-field" + (className ? ` ${className}` : "")}>
      <span>
        {label}
        {required && <span className="wsx-req"> *</span>}
      </span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

export function Section({ icon: Icon, title, extra, children, className }: { icon: typeof Info; title: ReactNode; extra?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={"wsx-sec" + (className ? ` ${className}` : "")}>
      <header className="wsx-sec__head">
        <Icon aria-hidden="true" />
        <h2>{title}</h2>
        {extra && <div className="wsx-sec__extra">{extra}</div>}
      </header>
      <div className="wsx-sec__body">{children}</div>
    </section>
  );
}

/* ---------------------------------------------------------------- modal */

export function Modal({ title, onClose, children, foot }: { title: string; onClose: () => void; children: ReactNode; foot?: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      prev?.focus?.();
    };
  }, [onClose]);
  return (
    <div className="wsx wsx-modal" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="wsx-modal__box" ref={box} tabIndex={-1}>
        <div className="wsx-modal__head">
          <h2>{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close">
            <X />
          </button>
        </div>
        <div className="wsx-modal__body">{children}</div>
        {foot && <div className="wsx-modal__foot">{foot}</div>}
      </div>
    </div>
  );
}

export function Confirm({ title, text, confirm, danger, onYes, onClose, reason }: { title: string; text: ReactNode; confirm: string; danger?: boolean; onYes: (reason: string) => void | Promise<void>; onClose: () => void; reason?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState("");
  return (
    <Modal
      title={title}
      onClose={onClose}
      foot={
        <>
          <button type="button" className="wsx-btn" onClick={onClose}>
            Keep it
          </button>
          <button
            type="button"
            className={"wsx-btn " + (danger ? "wsx-btn--danger" : "wsx-btn--primary")}
            disabled={busy || (reason && why.trim().length < 3)}
            onClick={async () => {
              setBusy(true);
              try {
                await onYes(why.trim());
              } finally {
                setBusy(false);
              }
            }}
          >
            {confirm}
          </button>
        </>
      }
    >
      <div>{text}</div>
      {reason && (
        <Field label="Reason" required>
          <textarea className="wsx-textarea" value={why} onChange={(e) => setWhy(e.target.value)} />
        </Field>
      )}
    </Modal>
  );
}

/* ---------------------------------------------------------------- email preview */

export function EmailPreview({ subject, html, join, note, banner = "Meeting Follow-Up" }: { subject: string; html: string; join?: string | null; note?: string; banner?: string }) {
  return (
    <div className="wsx-mail">
      <div className="wsx-mail__head">
        <FockisMark size={30} />
        {banner && <b>{banner}</b>}
        <svg viewBox="0 0 300 50" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 46 C 110 40, 200 20, 300 2" fill="none" stroke="#f5c518" strokeWidth="7" strokeLinecap="round" />
        </svg>
      </div>
      <div className="wsx-mail__subject">
        <b>Subject:</b> {subject || <em>(no subject)</em>}
      </div>
      <div className="wsx-mail__body">
        {/* The server renders and escapes this HTML (whitelisted tags only). */}
        <div dangerouslySetInnerHTML={{ __html: html }} />
        {join !== undefined && join !== null && (
          <div style={{ textAlign: "center" }}>
            <span className="wsx-join">
              <Video aria-hidden="true" /> Join Fockis Meeting
            </span>
          </div>
        )}
        <svg className="wsx-mail__swoosh" viewBox="0 0 220 34" preserveAspectRatio="none" aria-hidden="true">
          <path d="M4 30 C 70 30, 140 14, 216 6" fill="none" stroke="#f5c518" strokeWidth="5" strokeLinecap="round" />
        </svg>
      </div>
      {note && <div className="wsx-mail__note">{note}</div>}
    </div>
  );
}

/* ---------------------------------------------------------------- subscription */

export function SubscriptionDialog({ error, onClose, returnTo }: { error: WsError; onClose: () => void; returnTo: string }) {
  const [plans, setPlans] = useState<Lean[] | null>(null);
  const [sub, setSub] = useState<Lean | null>(null);
  useEffect(() => {
    wsApi
      .plans(error.features ?? [])
      .then((r) => {
        setPlans(r.plans);
        setSub(r.subscription);
      })
      .catch(() => setPlans([]));
  }, [error.features]);
  useEffect(() => {
    // Remembered so the form can offer the saved draft after checkout.
    try {
      if (error.draftId) sessionStorage.setItem("ws.pendingDraft", JSON.stringify({ id: error.draftId, returnTo, at: Date.now() }));
    } catch {
      /* storage unavailable */
    }
  }, [error.draftId, returnTo]);

  const money = (v: number, c = "USD") => {
    try {
      return new Intl.NumberFormat(undefined, { style: "currency", currency: c }).format(v);
    } catch {
      return `${v} ${c}`;
    }
  };

  return (
    <Modal
      title="Unlock Your Personal Workspace"
      onClose={onClose}
      foot={
        <>
          <button type="button" className="wsx-btn" onClick={onClose}>
            Keep Editing
          </button>
          <Link className="wsx-btn wsx-btn--primary" to={`/subscriptions/plans?returnTo=${encodeURIComponent(returnTo)}`}>
            <Lock /> See Plans &amp; Subscribe
          </Link>
        </>
      }
    >
      <p style={{ marginTop: 0 }}>{error.message}</p>
      {error.draftId ? (
        <div className="wsx-toast wsx-toast--ok" style={{ marginBottom: 12 }}>
          Your form was saved as a draft. Nothing was lost — you can finish it after subscribing.
        </div>
      ) : (
        <div className="wsx-toast wsx-toast--info" style={{ marginBottom: 12 }}>
          Your form is still open on this page.
        </div>
      )}
      {sub && (
        <p>
          Current plan: <b>{sub.plan}</b> ({String(sub.status).toLowerCase()})
        </p>
      )}
      {plans === null ? (
        <p>Loading plans…</p>
      ) : plans.length ? (
        <ul className="wsx-list">
          {plans.map((p) => (
            <li key={p.plan}>
              <div className="wsx-list__main">
                <b>{p.name}</b> {p.popular && <span className="wsx-badge wsx-badge--blue">Popular</span>}
                <small>{p.description}</small>
              </div>
              <span>
                {money(p.monthlyPrice, p.currency)}/mo
                {p.yearlyPrice ? <small style={{ display: "block", color: "#55627f" }}>{money(p.yearlyPrice, p.currency)}/yr</small> : null}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p>No plan currently includes these features. Contact support for help.</p>
      )}
    </Modal>
  );
}

/* ---------------------------------------------------------------- conflicts */

export function ConflictDialog({ message, candidates, onPick, onClose }: { message: string; candidates: Contact[]; onPick: (id: string) => void; onClose: () => void }) {
  return (
    <Modal title="Choose the right contact" onClose={onClose}>
      <p style={{ marginTop: 0 }}>{message}</p>
      <ul className="wsx-list">
        {candidates.map((c) => (
          <li key={c.id}>
            <div className="wsx-list__main">
              <b>{c.fullName || `${c.firstName} ${c.lastName}`}</b>
              <small>{[c.email, c.phone, c.organization].filter(Boolean).join(" · ")}</small>
            </div>
            <button type="button" className="wsx-btn wsx-btn--sm" onClick={() => onPick(c.id)}>
              Use this contact
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
