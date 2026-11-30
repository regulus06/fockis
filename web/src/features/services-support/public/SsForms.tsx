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
import { AlertTriangle, CheckCircle2, Info, Loader2, Paperclip, ShieldCheck, Trash2 } from "lucide-react";

import { errText, ssApi, type CaseKind, type SubmitResult } from "../ssApi";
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
    intro: "Choose a preferred time to discuss your needs with our team. A team member confirms the appointment with you — it is not booked until then.",
    button: "Request Consultation",
    done: "Thank you. We received your consultation request. A team member will confirm the appointment with you.",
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
      if (saved && typeof saved === "object") return saved;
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
      consent: false,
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
  const orgFields = ORG_TYPES.has(f.customerType);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    setPct(0);
    try {
      const body = { ...f, ...(kind === "ticket" ? { diagnostics: sendDiag ? diag : null } : {}), source: "public_website" };
      const r = await ssApi.submit(kind, body, files, setPct);
      // Success is shown only after the server confirmed the record was saved.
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
      localStorage.setItem(draftKey, JSON.stringify(f));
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
        </dl>
        <p className="ss-muted">
          Next steps: our team reviews your {kind === "ticket" ? "ticket" : "request"} and contacts you by your preferred method. A confirmation email with a secure tracking link is on its way to the address you gave (check your spam folder if you do not see it).
        </p>
        <div className="ss-done__btns">
          <Link to={`/support/track?token=${encodeURIComponent(done.trackToken)}`} className="ss-btn ss-btn--primary">
            Track My Request
          </Link>
          <Link to="/support" className="ss-btn ss-btn--outline">
            Return to Fockis Services &amp; Support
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
            <legend>What do you need?</legend>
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
            <Field label="What would you like to discuss?" req wide>
              <textarea required minLength={5} maxLength={5000} rows={4} value={f.description ?? ""} onChange={(e) => set("description", e.target.value)} />
            </Field>
          </div>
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

      <label className="ss-check ss-consent">
        <input type="checkbox" required checked={Boolean(f.consent)} onChange={(e) => set("consent", e.target.checked)} />
        <span>
          I agree that Fockis LLC may contact me about this {kind === "ticket" ? "ticket" : "request"} using the details above. My information is used only to handle it, as described in the{" "}
          <Link to="/policies/privacy" target="_blank">
            Privacy Policy
          </Link>
          .
        </span>
      </label>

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
