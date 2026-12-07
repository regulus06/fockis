/**
 * Official Fockis Services & Support — the four public forms (professional
 * service request, support ticket, consultation, contact) and the
 * confirmation shown only after the server saved the record.
 *
 * No account is needed. Signed-in people get their own name and email
 * filled in. Nothing here creates an account, a business or an organization.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AlertTriangle, CalendarCheck2, CalendarDays, CheckCircle2, Download, Info, Loader2, Paperclip, ShieldCheck, Trash2 } from "lucide-react";

import { CONSENTS, errText, ssApi, type CaseKind, type Hold, type SubmitResult } from "../ssApi";
import { BookingPicker, useAvailability } from "./SsBooking";
import { SsShell, usePageCtx } from "./SsPublicPages";

type F = Record<string, any>;

export const CUSTOMER_TYPES: [string, string][] = [
  ["individual", "Individual"],
  ["business", "Business"],
  ["church", "Church"],
  ["organization", "Organization"],
  ["school", "School"],
  ["academy", "Academy"],
  ["nonprofit", "Nonprofit"],
  ["seller", "Marketplace Seller"],
  ["employer", "Employer"],
  ["other", "Other"],
];
export const PLATFORMS: [string, string][] = [
  ["public_pages", "Public pages"],
  ["business_pages", "Business pages"],
  ["organization_pages", "Organization pages"],
  ["church_pages", "Church pages"],
  ["academy", "Academy"],
  ["marketplace", "Marketplace"],
  ["seller_center", "Seller Center"],
  ["employer_center", "Employer Center"],
  ["live_streaming", "Live streaming"],
  ["meetings", "Meetings"],
  ["messages", "Messages"],
  ["payments", "Payments"],
  ["billing", "Billing"],
  ["subscriptions", "Subscriptions"],
  ["account_security", "Account security"],
  ["mobile_apps", "Mobile applications"],
  ["other", "Other Fockis features"],
];
export const CATEGORIES: [string, string][] = [
  ["page_not_loading", "Page not loading"],
  ["unable_to_save", "Unable to save changes"],
  ["feature_not_working", "Feature not working"],
  ["login_problem", "Login problem"],
  ["permission_problem", "Permission problem"],
  ["payment_problem", "Payment problem"],
  ["upload_problem", "Upload problem"],
  ["missing_information", "Missing information"],
  ["display_problem", "Display problem"],
  ["security_concern", "Security concern"],
  ["other", "Other"],
];
const LANGS: [string, string][] = [
  ["en", "English"],
  ["fr", "Français"],
  ["ht", "Kreyòl ayisyen"],
  ["es", "Español"],
];
const ACCEPT = "image/png,image/jpeg,image/gif,image/webp,video/mp4,video/webm,video/quicktime,application/pdf,text/plain";
const ORG_TYPES = new Set(["business", "church", "organization", "school", "academy", "nonprofit", "seller", "employer"]);

const COPY: Record<CaseKind, { title: string; intro: string; button: string; done: string }> = {
  service_request: {
    title: "Request Professional Services",
    intro: "Tell us what you need. Submitting a request is free and does not create an account, a page or a business — our team will contact you to discuss the next steps.",
    button: "Submit Service Request",
    done: "Thank you for choosing Fockis. We have successfully received your service request. A member of our team will review your information and contact you very soon to discuss your needs and the next steps.",
  },
  ticket: {
    title: "Submit a Fockis Support Ticket",
    intro: "You are contacting official Fockis Support. Use this form for technical problems with the Fockis platform, your account or your page.",
    button: "Submit Ticket",
    done: "Thank you for contacting official Fockis Support. Your support ticket has been successfully submitted. Our technical support team will review the reported issue and contact you as soon as possible.",
  },
  consultation: {
    title: "Schedule a Consultation",
    intro: "Choose a time to discuss your needs with our team. You will see whether the appointment is confirmed right away or waiting for the team's confirmation.",
    button: "Request Consultation",
    done: "Thank you for contacting Fockis LLC. Our team will review your request and contact you regarding the next steps.",
  },
  contact: {
    title: "Contact the Fockis Team",
    intro: "Have a question? Send us a message.",
    button: "Send Message",
    done: "Thank you for contacting the Fockis team. We received your message and will reply as soon as possible.",
  },
};

/** Browser, system and page — shown to the person before sending; never cookies, tokens or page contents. */
function diagnostics() {
  const ua = navigator.userAgent;
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "Other";
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Other";
  const ref = document.referrer && new URL(document.referrer).origin === window.location.origin ? new URL(document.referrer).pathname : "";
  return { browser, os, device: /Mobi/.test(ua) ? "Mobile" : "Desktop", screen: `${window.screen.width}x${window.screen.height}`, language: navigator.language, appVersion: String(import.meta.env?.VITE_APP_VERSION ?? "web"), pageUrl: ref, module: "" };
}

function Field({ label, req, hint, children, wide }: { label: string; req?: boolean; hint?: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <label className={`ss-field${wide ? " ss-field--wide" : ""}`}>
      <span>
        {label}
        {req && <em aria-hidden="true"> *</em>}
      </span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

export function SsFormPage({ kind }: { kind: CaseKind }) {
  return (
    <SsShell title={COPY[kind].title}>
      <FormBody kind={kind} />
    </SsShell>
  );
}

function FormBody({ kind }: { kind: CaseKind }) {
  const { data } = usePageCtx();
  const [params] = useSearchParams();
  const draftKey = `fockis.ss.draft.${kind}`;
  const initial = useMemo<F>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(draftKey) ?? "null");
      // Consent boxes are never restored from a draft: the person checks them each time.
      if (saved && typeof saved === "object") return { ...saved, consents: {}, marketing: false, consent: undefined, holdToken: undefined };
    } catch {
      /* ignore */
    }
    return {
      customerType: "individual",
      language: "en",
      contactMethod: "email",
      serviceIds: params.get("service") ? [params.get("service")] : [],
      urgency: "normal",
      platform: params.get("platform") ?? "other",
      category: "other",
      pageUrl: params.get("page") ?? "",
      affectedEntityType: params.get("entityType") ?? "",
      affectedEntityId: params.get("entityId") ?? "",
      method: "online",
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      consents: {},
      marketing: false,
    };
  }, [draftKey, params]);
  const [f, setF] = useState<F>(initial);
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [pct, setPct] = useState(0);
  const [err, setErr] = useState("");
  const [saved, setSaved] = useState("");
  const [done, setDone] = useState<SubmitResult | null>(null);
  const [diag] = useState(diagnostics);
  const [sendDiag, setSendDiag] = useState(true);
  const fileRef = useRef<HTMLInputElement>(null);
  const set = (k: string, v: unknown) => setF((x) => ({ ...x, [k]: v }));
  const avail = useAvailability();
  const booking = Boolean(avail?.enabled) && (kind === "consultation" || kind === "service_request");
  const [hold, setHold] = useState<Hold | null>(null);
  const [wantAppt, setWantAppt] = useState(kind === "consultation");
  const holdRef = useRef<Hold | null>(null);
  holdRef.current = hold;
  const sent = useRef(false);
  // Leaving the form gives the held time back to other customers.
  useEffect(
    () => () => {
      if (holdRef.current && !sent.current) void ssApi.releaseHold(holdRef.current.holdToken).catch(() => undefined);
    },
    [],
  );
  const consents = (f.consents ?? {}) as Record<string, boolean>;
  const setConsent = (k: string, v: boolean) => setF((x) => ({ ...x, consents: { ...(x.consents ?? {}), [k]: v } }));

  useEffect(() => {
    if (!data?.signedIn) return;
    ssApi
      .prefill()
      .then((p) => p && setF((x) => ({ ...x, firstName: x.firstName || p.firstName, lastName: x.lastName || p.lastName, email: x.email || p.email, phone: x.phone || p.phone })))
      .catch(() => undefined);
  }, [data?.signedIn]);

  if (!data) return null;
  const c = COPY[kind];
  const services = data.services.filter((s) => s.available);
  // "Need a Custom Service?" — a request for something not in the catalog.
  const custom = kind === "service_request" && params.get("custom") === "1";
  const orgFields = ORG_TYPES.has(f.customerType);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (CONSENTS.some((x) => !consents[x.key])) {
      setErr("Please check each required consent box.");
      return;
    }
    if (booking && wantAppt && !hold) {
      setErr("Choose an available date and time, or choose “No appointment needed”.");
      return;
    }
    setBusy(true);
    setErr("");
    setPct(0);
    try {
      const { marketing, ...rest } = f;
      const body = {
        ...rest,
        consents: { ...consents, marketing: Boolean(marketing) },
        holdToken: booking && wantAppt && hold ? hold.holdToken : undefined,
        ...(kind === "ticket" ? { diagnostics: sendDiag ? diag : null } : {}),
        ...(custom ? { custom: true, serviceIds: [], customService: String(f.customService ?? "").trim(), title: String(f.title ?? "").trim() || String(f.customService ?? "").trim() } : {}),
        source: "public_website",
      };
      const r = await ssApi.submit(kind, body, files, setPct);
      // Success is shown only after the server confirmed the record was saved.
      sent.current = true;
      setDone(r);
      try {
        localStorage.removeItem(draftKey);
        sessionStorage.setItem(`fockis.ss.track.${r.reference}`, r.trackToken);
      } catch {
        /* private mode */
      }
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (x) {
      setErr(errText(x, "Your request could not be submitted. Check the form and try again."));
    } finally {
      setBusy(false);
    }
  }

  function saveDraft() {
    try {
      const { consents: _c, marketing: _m, ...keep } = f;
      localStorage.setItem(draftKey, JSON.stringify(keep));
      setSaved("Draft saved on this device (files are not saved).");
    } catch {
      setSaved("This browser cannot save drafts.");
    }
  }

  if (done) {
    return (
      <div className="ss-done" role="status">
        <CheckCircle2 className="ss-done__icon" aria-hidden="true" />
        <h1>Thank you{done.name ? `, ${done.name}` : ""}!</h1>
        <h2 className="ss-done__sub">Your request has been received.</h2>
        <p>{done.duplicate ? "We already received this request a moment ago — here are its details." : c.done}</p>
        <dl className="ss-facts">
          <div>
            <dt>Reference</dt>
            <dd>{done.reference}</dd>
          </div>
          <div>
            <dt>{kind === "service_request" ? "Requested services" : "Subject"}</dt>
            <dd>{kind === "service_request" && done.services.length ? done.services.join(", ") : done.title}</dd>
          </div>
          <div>
            <dt>Submitted</dt>
            <dd>{new Date(done.createdAt).toLocaleString()}</dd>
          </div>
          <div>
            <dt>Status</dt>
            <dd>{done.statusLabel}</dd>
          </div>
          {done.appointment && (
            <div>
              <dt>Appointment</dt>
              <dd>
                {done.appointment.when} · {done.appointment.methodLabel} — <b>{done.appointment.statusLabel}</b>
              </dd>
            </div>
          )}
        </dl>
        {done.appointmentError && (
          <p className="ss-error" role="alert">
            <AlertTriangle aria-hidden="true" /> {done.appointmentError}
          </p>
        )}
        <p className="ss-muted">
          Next steps: our team reviews your {kind === "ticket" ? "ticket" : "request"} and contacts you by your preferred method. A confirmation email with a secure tracking link is on its way to the address you gave (check your spam folder if you do not see it).
        </p>
        <div className="ss-done__btns">
          <Link to={`/support/track?token=${encodeURIComponent(done.trackToken)}`} className="ss-btn ss-btn--primary">
            Track My Request
          </Link>
          {done.appointment && (
            <Link to={`/support/track?token=${encodeURIComponent(done.trackToken)}#appointment`} className="ss-btn ss-btn--outline">
              <CalendarCheck2 aria-hidden="true" /> View Appointment
            </Link>
          )}
          <button type="button" className="ss-btn ss-btn--outline" onClick={() => downloadConfirmation(done, kind)}>
            <Download aria-hidden="true" /> Download Confirmation
          </button>
          <Link to="/support" className="ss-btn ss-btn--outline">
            Return to Support
          </Link>
        </div>
      </div>
    );
  }

  return (
    <form className="ss-form" onSubmit={submit} noValidate={false}>
      <h1 className="ss-h1">{c.title}</h1>
      {kind === "ticket" ? (
        <p className="ss-official">
          <ShieldCheck aria-hidden="true" />
          <span>
            <b>You are contacting official Fockis Support.</b> For membership, attendance, events or other matters of an organization, church, business or school, <Link to="/support/find-organization">contact it directly</Link>.
          </span>
        </p>
      ) : (
        <p className="ss-lead">{c.intro}</p>
      )}
      {err && (
        <p className="ss-error" role="alert">
          <AlertTriangle aria-hidden="true" /> {err}
        </p>
      )}

      {/* Spam trap: people never see or fill this field. */}
      <input type="text" name="website_confirm" tabIndex={-1} autoComplete="off" className="ss-hp" value={f.website_confirm ?? ""} onChange={(e) => set("website_confirm", e.target.value)} aria-hidden="true" />

      <fieldset className="ss-fs">
        <legend>Your information</legend>
        <div className="ss-grid2">
          <Field label="First name" req>
            <input required maxLength={80} autoComplete="given-name" value={f.firstName ?? ""} onChange={(e) => set("firstName", e.target.value)} />
          </Field>
          <Field label="Last name">
            <input maxLength={80} autoComplete="family-name" value={f.lastName ?? ""} onChange={(e) => set("lastName", e.target.value)} />
          </Field>
          <Field label="Email address" req>
            <input required type="email" maxLength={200} autoComplete="email" value={f.email ?? ""} onChange={(e) => set("email", e.target.value)} />
          </Field>
          <Field label={kind === "ticket" ? "Phone number (optional)" : "Phone number"}>
            <input type="tel" maxLength={40} autoComplete="tel" value={f.phone ?? ""} onChange={(e) => set("phone", e.target.value)} />
          </Field>
          {kind !== "ticket" && (
            <>
              <Field label="WhatsApp (optional)">
                <input type="tel" maxLength={40} value={f.whatsapp ?? ""} onChange={(e) => set("whatsapp", e.target.value)} />
              </Field>
              <Field label="Preferred language">
                <select value={f.language} onChange={(e) => set("language", e.target.value)}>
                  {LANGS.map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Preferred contact method">
                <select value={f.contactMethod} onChange={(e) => set("contactMethod", e.target.value)}>
                  <option value="email">Email</option>
                  <option value="phone">Telephone</option>
                  <option value="whatsapp">WhatsApp</option>
                  <option value="any">Any</option>
                </select>
              </Field>
              <Field label="Best time to contact you">
                <input maxLength={80} placeholder="e.g. Weekdays after 3 PM" value={f.contactTime ?? ""} onChange={(e) => set("contactTime", e.target.value)} />
              </Field>
            </>
          )}
        </div>
      </fieldset>

      {kind === "service_request" && (
        <>
          <fieldset className="ss-fs">
            <legend>About you or your organization</legend>
            <div className="ss-grid2">
              <Field label="You are" req>
                <select value={f.customerType} onChange={(e) => set("customerType", e.target.value)}>
                  {CUSTOMER_TYPES.map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </Field>
              {orgFields && (
                <>
                  <Field label="Business or organization name">
                    <input maxLength={160} value={f.name ?? ""} onChange={(e) => set("name", e.target.value)} />
                  </Field>
                  <Field label="Category">
                    <input maxLength={80} placeholder="e.g. Restaurant, Methodist church" value={f.category ?? ""} onChange={(e) => set("category", e.target.value)} />
                  </Field>
                  <Field label="Representative name">
                    <input maxLength={120} value={f.representative ?? ""} onChange={(e) => set("representative", e.target.value)} />
                  </Field>
                  <Field label="Representative position">
                    <input maxLength={80} value={f.position ?? ""} onChange={(e) => set("position", e.target.value)} />
                  </Field>
                  <Field label="Existing Fockis page (if any)">
                    <input maxLength={300} placeholder="https://…" value={f.fockisPage ?? ""} onChange={(e) => set("fockisPage", e.target.value)} />
                  </Field>
                  <Field label="Existing website">
                    <input maxLength={300} placeholder="https://…" value={f.website ?? ""} onChange={(e) => set("website", e.target.value)} />
                  </Field>
                  <Field label="Social media links" hint="Separate with spaces or commas.">
                    <input maxLength={600} value={f.social ?? ""} onChange={(e) => set("social", e.target.value)} />
                  </Field>
                </>
              )}
              <Field label="Street address">
                <input maxLength={200} autoComplete="street-address" value={f.street ?? ""} onChange={(e) => set("street", e.target.value)} />
              </Field>
              <Field label="City">
                <input maxLength={100} autoComplete="address-level2" value={f.city ?? ""} onChange={(e) => set("city", e.target.value)} />
              </Field>
              <Field label="State or region">
                <input maxLength={100} autoComplete="address-level1" value={f.region ?? ""} onChange={(e) => set("region", e.target.value)} />
              </Field>
              <Field label="Postal code">
                <input maxLength={20} autoComplete="postal-code" value={f.postalCode ?? ""} onChange={(e) => set("postalCode", e.target.value)} />
              </Field>
              <Field label="Country">
                <input maxLength={80} autoComplete="country-name" value={f.country ?? ""} onChange={(e) => set("country", e.target.value)} />
              </Field>
            </div>
          </fieldset>
          <fieldset className="ss-fs">
            <legend>{custom ? "Describe the service you need" : "What do you need?"}</legend>
            {custom && (
              <div className="ss-grid2">
                <Field label="Service you need" req wide>
                  <input required maxLength={200} placeholder="e.g. Security cameras for our church" value={f.customService ?? ""} onChange={(e) => set("customService", e.target.value)} />
                </Field>
              </div>
            )}
            {!custom && (
            <div className="ss-checks" role="group" aria-label="Requested services">
              {services.map((s) => (
                <label key={s.id} className={`ss-check${(f.serviceIds ?? []).includes(s.id) ? " is-on" : ""}`}>
                  <input
                    type="checkbox"
                    checked={(f.serviceIds ?? []).includes(s.id)}
                    onChange={(e) => set("serviceIds", e.target.checked ? [...(f.serviceIds ?? []), s.id] : (f.serviceIds ?? []).filter((x: string) => x !== s.id))}
                  />
                  <span>{s.name}</span>
                </label>
              ))}
            </div>
            )}
            {(f.serviceIds ?? []).map((id: string) => {
              const s = data.services.find((x) => x.id === id);
              return s?.requiredInfo || s?.documents ? (
                <p key={id} className="ss-note">
                  <Info aria-hidden="true" /> <b>{s.name}:</b> {s.requiredInfo} {s.documents && `Helpful documents: ${s.documents}`}
                </p>
              ) : null;
            })}
            <div className="ss-grid2">
              <Field label="Request title" wide>
                <input maxLength={160} placeholder="e.g. Website for our church" value={f.title ?? ""} onChange={(e) => set("title", e.target.value)} />
              </Field>
              <Field label="Describe the work you need" req wide>
                <textarea required minLength={10} maxLength={5000} rows={5} value={f.description ?? ""} onChange={(e) => set("description", e.target.value)} />
              </Field>
              <Field label="Project objectives">
                <textarea maxLength={3000} rows={3} value={f.objectives ?? ""} onChange={(e) => set("objectives", e.target.value)} />
              </Field>
              <Field label="Existing problems">
                <textarea maxLength={3000} rows={3} value={f.problems ?? ""} onChange={(e) => set("problems", e.target.value)} />
              </Field>
              <Field label="Additional requirements">
                <textarea maxLength={3000} rows={3} value={f.requirements ?? ""} onChange={(e) => set("requirements", e.target.value)} />
              </Field>
              <div className="ss-grid2 ss-grid2--inner">
                <Field label="Expected completion (optional)">
                  <input type="date" value={f.expectedDate ?? ""} onChange={(e) => set("expectedDate", e.target.value)} />
                </Field>
                <Field label="Estimated budget (optional)">
                  <input maxLength={80} placeholder="e.g. 300 USD" value={f.budget ?? ""} onChange={(e) => set("budget", e.target.value)} />
                </Field>
              </div>
            </div>
          </fieldset>
        </>
      )}

      {kind === "ticket" && (
        <fieldset className="ss-fs">
          <legend>The problem</legend>
          <div className="ss-grid2">
            <Field label="Where is the problem?" req>
              <select value={f.platform} onChange={(e) => set("platform", e.target.value)}>
                {PLATFORMS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Issue category" req>
              <select value={f.category} onChange={(e) => set("category", e.target.value)}>
                {CATEGORIES.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Affected page address" hint="Copy it from the address bar. Sign-in codes and tokens are removed automatically.">
              <input maxLength={500} placeholder="https://…" value={f.pageUrl ?? ""} onChange={(e) => set("pageUrl", e.target.value)} />
            </Field>
            <Field label="How urgent is it for you?">
              <select value={f.urgency} onChange={(e) => set("urgency", e.target.value)}>
                <option value="low">Low</option>
                <option value="normal">Normal</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </Field>
            <Field label="Subject" req wide>
              <input required minLength={4} maxLength={160} value={f.subject ?? ""} onChange={(e) => set("subject", e.target.value)} />
            </Field>
            <Field label="Describe the problem" req wide>
              <textarea required minLength={10} maxLength={5000} rows={5} value={f.description ?? ""} onChange={(e) => set("description", e.target.value)} />
            </Field>
            <Field label="Steps to reproduce">
              <textarea maxLength={3000} rows={3} placeholder={"1. Open…\n2. Click…"} value={f.steps ?? ""} onChange={(e) => set("steps", e.target.value)} />
            </Field>
            <Field label="Error message (if any)">
              <textarea maxLength={2000} rows={3} value={f.errorMessage ?? ""} onChange={(e) => set("errorMessage", e.target.value)} />
            </Field>
            <Field label="What did you expect?">
              <textarea maxLength={2000} rows={2} value={f.expected ?? ""} onChange={(e) => set("expected", e.target.value)} />
            </Field>
            <Field label="What happened instead?">
              <textarea maxLength={2000} rows={2} value={f.actual ?? ""} onChange={(e) => set("actual", e.target.value)} />
            </Field>
            <Field label="When did it start?">
              <input type="date" value={f.startedOn ?? ""} onChange={(e) => set("startedOn", e.target.value)} />
            </Field>
          </div>
          <div className="ss-diag">
            <label className="ss-check">
              <input type="checkbox" checked={sendDiag} onChange={(e) => setSendDiag(e.target.checked)} />
              <span>Include this technical information (helps us find the problem)</span>
            </label>
            <dl>
              <dt>Browser</dt>
              <dd>{diag.browser}</dd>
              <dt>System</dt>
              <dd>{diag.os}</dd>
              <dt>Device</dt>
              <dd>
                {diag.device} · {diag.screen}
              </dd>
              <dt>Language</dt>
              <dd>{diag.language}</dd>
              {diag.pageUrl && (
                <>
                  <dt>Previous Fockis page</dt>
                  <dd>{diag.pageUrl}</dd>
                </>
              )}
            </dl>
            <small>Never sent: passwords, sign-in tokens, cookies, payment details or the contents of your pages.</small>
          </div>
        </fieldset>
      )}

      {kind === "consultation" && (
        <fieldset className="ss-fs">
          <legend>Your consultation</legend>
          <div className="ss-grid2">
            <Field label="Topic" req>
              <select value={f.consultationType ?? ""} onChange={(e) => set("consultationType", e.target.value)} required>
                <option value="">Choose…</option>
                {data.services.map((s) => (
                  <option key={s.id} value={s.name}>
                    {s.name}
                  </option>
                ))}
                <option value="General">General question</option>
              </select>
            </Field>
            {!booking && avail !== undefined && (
              <>
                <Field label="Meeting method" req>
                  <select value={f.method} onChange={(e) => set("method", e.target.value)}>
                    <option value="online">Online consultation</option>
                    <option value="fockis_meeting">Fockis Meeting</option>
                    <option value="telephone">Telephone</option>
                    <option value="in_person">In person</option>
                    <option value="other">Other</option>
                  </select>
                </Field>
                <Field label="Preferred date" req>
                  <input type="date" required min={new Date().toISOString().slice(0, 10)} value={f.preferredDate ?? ""} onChange={(e) => set("preferredDate", e.target.value)} />
                </Field>
                <Field label="Preferred time" req>
                  <input type="time" required value={f.preferredTime ?? ""} onChange={(e) => set("preferredTime", e.target.value)} />
                </Field>
                <Field label="Time zone">
                  <input maxLength={60} value={f.timeZone ?? ""} onChange={(e) => set("timeZone", e.target.value)} />
                </Field>
              </>
            )}
            <Field label="What would you like to discuss?" req wide>
              <textarea required minLength={5} maxLength={5000} rows={4} value={f.description ?? ""} onChange={(e) => set("description", e.target.value)} />
            </Field>
          </div>
          {booking && avail && (
            <div className="ss-fs__book">
              <h3>
                <CalendarDays aria-hidden="true" /> Choose your appointment
              </h3>
              <BookingPicker methods={avail.methods} hold={hold} onHold={setHold} />
            </div>
          )}
        </fieldset>
      )}

      {kind === "service_request" && booking && avail && (
        <fieldset className="ss-fs">
          <legend>Appointment (optional)</legend>
          <div className="ss-seg" role="radiogroup" aria-label="Do you need an appointment?">
            <button type="button" role="radio" aria-checked={wantAppt} className={wantAppt ? "is-on" : ""} onClick={() => setWantAppt(true)}>
              <CalendarDays aria-hidden="true" /> Book an appointment
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={!wantAppt}
              className={!wantAppt ? "is-on" : ""}
              onClick={() => {
                setWantAppt(false);
                if (hold) void ssApi.releaseHold(hold.holdToken).catch(() => undefined);
                setHold(null);
              }}
            >
              No appointment needed
            </button>
          </div>
          {wantAppt ? <BookingPicker methods={avail.methods} hold={hold} onHold={setHold} /> : <p className="ss-muted">The team can work on many requests without a meeting. They will contact you if a call or a visit is useful.</p>}
        </fieldset>
      )}

      {kind === "contact" && (
        <fieldset className="ss-fs">
          <legend>Your message</legend>
          <div className="ss-grid2">
            <Field label="Subject" req wide>
              <input required maxLength={160} value={f.subject ?? ""} onChange={(e) => set("subject", e.target.value)} />
            </Field>
            <Field label="Message" req wide>
              <textarea required minLength={5} maxLength={5000} rows={6} value={f.message ?? ""} onChange={(e) => set("message", e.target.value)} />
            </Field>
          </div>
        </fieldset>
      )}

      <fieldset className="ss-fs">
        <legend>{kind === "service_request" ? "Supporting materials (optional)" : kind === "ticket" ? "Screenshots, videos or files (optional)" : "Attachments (optional)"}</legend>
        <p className="ss-muted">
          {kind === "service_request" ? "Logos, cover photos, photos of your business or organization, documents." : "Images, short videos, PDFs or text files."} Up to 8 files, 25 MB each. Files are private: only you and Fockis support can open them.
        </p>
        <input ref={fileRef} type="file" multiple accept={ACCEPT} hidden onChange={(e) => setFiles([...files, ...Array.from(e.target.files ?? [])].slice(0, 8))} />
        <button type="button" className="ss-btn ss-btn--outline" onClick={() => fileRef.current?.click()} disabled={files.length >= 8}>
          <Paperclip aria-hidden="true" /> Add files
        </button>
        {files.length > 0 && (
          <ul className="ss-files">
            {files.map((x, i) => (
              <li key={`${x.name}-${i}`}>
                <span>{x.name}</span>
                <small>{(x.size / 1024 / 1024).toFixed(1)} MB</small>
                <button type="button" aria-label={`Remove ${x.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}>
                  <Trash2 aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </fieldset>

      <fieldset className="ss-fs ss-consents">
        <legend>Review, consent &amp; submit</legend>
        {CONSENTS.map((x) => (
          <label key={x.key} className="ss-check ss-consent">
            <input type="checkbox" required checked={Boolean(consents[x.key])} onChange={(e) => setConsent(x.key, e.target.checked)} />
            <span>
              {x.key === "terms" ? (
                <>
                  I acknowledge the Fockis{" "}
                  <Link to="/policies/privacy" target="_blank">
                    Privacy Policy
                  </Link>{" "}
                  and applicable{" "}
                  <Link to="/policies/terms" target="_blank">
                    Service Terms
                  </Link>
                  .
                </>
              ) : (
                x.text
              )}
              <em aria-hidden="true"> *</em>
            </span>
          </label>
        ))}
        <label className="ss-check ss-consent ss-consent--optional">
          <input type="checkbox" checked={Boolean(f.marketing)} onChange={(e) => set("marketing", e.target.checked)} />
          <span>I agree to receive updates, tips and offers from Fockis (optional).</span>
        </label>
      </fieldset>

      <div className="ss-form__foot">
        <button type="submit" className="ss-btn ss-btn--primary ss-btn--lg" disabled={busy}>
          {busy ? <Loader2 className="ss-spin" aria-hidden="true" /> : null} {busy ? (files.length ? `Uploading… ${pct}%` : "Submitting…") : c.button}
        </button>
        <button type="button" className="ss-btn ss-btn--outline" onClick={saveDraft} disabled={busy}>
          Save Draft
        </button>
        <Link to="/support" className="ss-btn ss-btn--link">
          Cancel
        </Link>
        {saved && <span className="ss-muted">{saved}</span>}
      </div>
    </form>
  );
}

/** A copy of the confirmation the server returned (nothing is invented). */
function downloadConfirmation(done: SubmitResult, kind: CaseKind) {
  const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
  const rows: [string, string][] = [
    ["Reference", done.reference],
    [kind === "service_request" ? "Requested services" : "Subject", kind === "service_request" && done.services.length ? done.services.join(", ") : done.title],
    ["Submitted", new Date(done.createdAt).toLocaleString()],
    ["Status", done.statusLabel],
  ];
  if (done.appointment) rows.push(["Appointment", `${done.appointment.when} · ${done.appointment.methodLabel} — ${done.appointment.statusLabel}`]);
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Fockis — ${esc(done.reference)}</title><style>body{font-family:Arial,sans-serif;color:#0b1f4d;max-width:640px;margin:40px auto;padding:0 20px}h1{font-size:22px;margin:0 0 4px}p{color:#3c4a6b}table{border-collapse:collapse;width:100%;margin-top:18px}td{border-bottom:1px solid #dfe6f3;padding:10px 6px;vertical-align:top}td:first-child{font-weight:bold;width:38%}.brand{color:#1450c8;font-weight:bold;letter-spacing:.02em}</style></head><body><p class="brand">FOCKIS LLC — Services &amp; Support</p><h1>Your request has been received.</h1><p>Thank you for contacting Fockis LLC. Our team will review your request and contact you regarding the next steps.</p><table>${rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join("")}</table><p style="margin-top:24px;font-size:13px">Keep this reference. To follow your request, use the secure link sent to your email.</p></body></html>`;
  const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `fockis-${done.reference}.html`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
