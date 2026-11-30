/**
 * VisitorRegistrationPanel — the Fockis Connect form and its confirmation.
 * Used full-page (/organizations/:id/connect, QR codes, kiosks) and as the
 * side panel on the public organization page. No sign-in needed.
 */

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { CircleCheck, Loader2, Send, ShieldCheck, UserPlus, X } from "lucide-react";

import { connectApi, type ConnectConfirmation, type ConnectForm, type ConnectSource } from "./connectApi";
import DynamicVisitorForm, { validateClient, type Answers } from "./DynamicVisitorForm";
import { currentInvite, currentInviteRecipient } from "../invitations/invitationsApi";

interface Props {
  organizationId: string;
  source: ConnectSource;
  branch?: string;
  service?: string;
  /** Services & Schedules occurrence chosen beforehand (service page, QR). */
  occurrence?: string;
  /** Side panel: show a close button. */
  onClose?: () => void;
  /** Hide the organization header (the page around it already shows it). */
  compact?: boolean;
  /** Called with the loaded form (for the page title, banner…). */
  onLoaded?: (form: ConnectForm) => void;
}

const KIOSK_RESET_SECONDS = 20;

function errorText(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

export default function VisitorRegistrationPanel({ organizationId, source, branch, service, occurrence, onClose, compact, onLoaded }: Props) {
  const [occurrenceId, setOccurrenceId] = useState("");
  const [form, setForm] = useState<ConnectForm | null>(null);
  const [loadError, setLoadError] = useState("");
  const [answers, setAnswers] = useState<Answers>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const [done, setDone] = useState<ConnectConfirmation | null>(null);
  const [honeypot, setHoneypot] = useState("");
  const [reload, setReload] = useState(0);
  const [countdown, setCountdown] = useState(KIOSK_RESET_SECONDS);
  const topRef = useRef<HTMLDivElement | null>(null);
  const onLoadedRef = useRef(onLoaded);
  onLoadedRef.current = onLoaded;

  useEffect(() => {
    const controller = new AbortController();
    setLoadError("");
    connectApi
      .form(organizationId, { branch, service, source, occurrence }, controller.signal)
      .then((f) => {
        if (controller.signal.aborted) return;
        // Came through an invitation link: the code question is not needed.
        if (currentInvite(organizationId)) f = { ...f, fields: f.fields.filter((x) => x.id !== "inviteCode") };
        setForm(f);
        setAnswers({ visitDate: f.preselect.visitDate, ...(f.preselect.branchId ? { branchId: f.preselect.branchId } : {}), ...(f.preselect.service ? { service: f.preselect.service } : {}) });
        setOccurrenceId(f.preselect.occurrenceId ?? "");
        onLoadedRef.current?.(f);
      })
      .catch((err) => !controller.signal.aborted && setLoadError(errorText(err, "The registration form could not be opened.")));
    return () => controller.abort();
  }, [organizationId, branch, service, source, occurrence, reload]);

  const reset = useCallback(() => {
    setDone(null);
    setErrors({});
    setSendError("");
    setHoneypot("");
    setReload((n) => n + 1); // fresh form (new anti-spam token)
  }, []);

  // Kiosk: back to an empty form after a short pause.
  useEffect(() => {
    if (!done || source !== "kiosk") return;
    setCountdown(KIOSK_RESET_SECONDS);
    const id = window.setInterval(() => setCountdown((s) => (s <= 1 ? 0 : s - 1)), 1000);
    return () => window.clearInterval(id);
  }, [done, source]);
  useEffect(() => {
    if (done && source === "kiosk" && countdown === 0) reset();
  }, [countdown, done, source, reset]);

  // Services happening today at the chosen location (only offered for today's visits).
  const visitDate = typeof answers.visitDate === "string" ? answers.visitDate : form?.today;
  const chosenBranch = typeof answers.branchId === "string" ? answers.branchId : "";
  const todays = (form?.occurrences ?? []).filter((o) => visitDate === form?.today && (!chosenBranch || !o.branchId || o.branchId === chosenBranch));

  function change(id: string, value: unknown) {
    setAnswers((a) => ({ ...a, [id]: value }));
    setErrors((e) => {
      if (!e[id]) return e;
      const next = { ...e };
      delete next[id];
      return next;
    });
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!form) return;
    const found = validateClient(form, answers);
    setErrors(found);
    if (Object.keys(found).length) {
      document.getElementById(`fcn-${Object.keys(found)[0]}`)?.focus();
      return;
    }
    setSending(true);
    setSendError("");
    try {
      const chosen = todays.find((o) => o.id === occurrenceId);
      const result = await connectApi.submit(organizationId, {
        formToken: form.formToken,
        source,
        answers,
        website: honeypot,
        invite: currentInvite(organizationId) ?? undefined,
        inviteRecipient: currentInviteRecipient(organizationId),
        serviceOccurrenceId: chosen?.id,
      });
      setDone(result);
      setAnswers({});
      topRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    } catch (err) {
      setSendError(errorText(err, "Your registration could not be sent. Please try again."));
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="fcn-panel" ref={topRef}>
      <header className="fcn-panel__head">
        <span className="fcn-panel__icon" aria-hidden="true">
          <UserPlus />
        </span>
        <div>
          <h2>{form?.title ?? "Visitor registration"}</h2>
          {!done && form && <p>{form.welcome}</p>}
        </div>
        {onClose && (
          <button type="button" className="fcn-close" onClick={onClose} aria-label="Close">
            <X aria-hidden="true" />
          </button>
        )}
      </header>

      {!compact && form && (
        <div className="fcn-org">
          {form.organization.logoUrl ? <img src={form.organization.logoUrl} alt="" /> : <span aria-hidden="true">{form.organization.name.charAt(0)}</span>}
          <strong>{form.organization.name}</strong>
        </div>
      )}

      <div className="fcn-panel__body">
        {loadError ? (
          <div className="fcn-alert" role="alert">
            <p>{loadError}</p>
            <button type="button" className="fcn-btn fcn-btn--ghost" onClick={() => setReload((n) => n + 1)}>
              Try again
            </button>
          </div>
        ) : !form ? (
          <div className="fcn-loading" aria-busy="true" aria-live="polite">
            <Loader2 className="fcn-spin" aria-hidden="true" /> Opening the form…
          </div>
        ) : done ? (
          <section className="fcn-done" role="status" aria-live="polite">
            <CircleCheck className="fcn-done__icon" aria-hidden="true" />
            <h3>{done.duplicate ? "We already have your registration" : occurrence ? "Thank you for visiting us today. We are happy to have you here!" : "Registration received"}</h3>
            <p>{done.message}</p>
            <p className="fcn-ref">
              Confirmation <strong>{done.reference}</strong>
            </p>
            {done.membershipInterest && (
              <div className="fcn-info">
                <strong>Interested in membership?</strong>
                <p>Your visitor card doesn't apply for membership. Send a membership request when you're ready — the organization will review it.</p>
              </div>
            )}
            {source === "kiosk" ? (
              <>
                <button type="button" className="fcn-btn fcn-btn--primary" onClick={reset}>
                  Next visitor
                </button>
                <small className="fcn-help">The form resets in {countdown} s.</small>
              </>
            ) : (
              <div className="fcn-actions">
                {done.actions.map((a) =>
                  a.href.includes("#") ? (
                    <a key={a.kind} href={a.href} className={`fcn-btn ${a.kind === "membership" ? "fcn-btn--gold" : "fcn-btn--ghost"}`} onClick={onClose}>
                      {a.label}
                    </a>
                  ) : (
                    <Link key={a.kind} to={a.href} className={`fcn-btn ${a.kind === "membership" ? "fcn-btn--gold" : "fcn-btn--ghost"}`} onClick={onClose}>
                      {a.label}
                    </Link>
                  ),
                )}
              </div>
            )}
          </section>
        ) : (
          <form onSubmit={(e) => void submit(e)} noValidate>
            {/* Hidden from people; bots fill it in. */}
            <div className="fcn-hp" aria-hidden="true">
              <label>
                Website
                <input tabIndex={-1} autoComplete="off" value={honeypot} onChange={(e) => setHoneypot(e.target.value)} />
              </label>
            </div>
            <DynamicVisitorForm form={form} answers={answers} errors={errors} onChange={change} disabled={sending} />
            {todays.length > 0 && (
              <label className="fcn-field fcn-field--full" htmlFor="fcn-occurrence">
                <span className="fcn-label">Which one are you attending? (optional)</span>
                <select id="fcn-occurrence" value={occurrenceId} disabled={sending} onChange={(e) => setOccurrenceId(e.target.value)}>
                  <option value="">Not attending a specific one</option>
                  {todays.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {sendError && (
              <p className="fcn-alert" role="alert">
                {sendError}
              </p>
            )}
            <button type="submit" className="fcn-btn fcn-btn--primary fcn-submit" disabled={sending}>
              {sending ? <Loader2 className="fcn-spin" aria-hidden="true" /> : <Send aria-hidden="true" />} {form.submitLabel}
            </button>
            <p className="fcn-privacy">
              <ShieldCheck aria-hidden="true" /> {form.privacyNotice}
            </p>
          </form>
        )}
      </div>
      <footer className="fcn-powered">
        Powered by <strong>Fockis Connect</strong>
      </footer>
    </div>
  );
}
