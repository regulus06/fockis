/**
 * The guest's details for "Accept" and "Quick Registration" (one form, one
 * endpoint). Fields follow the organization's settings; the server checks them
 * again. Consent is optional and unchecked. A returning visitor can fill their
 * details with a one-time email code — nothing is shown for an email address
 * alone.
 */

import { useState } from "react";
import { KeyRound, Loader2, ShieldCheck } from "lucide-react";

import { ChurchApiError } from "../../api/organizationApi";
import { invitationsApi, type PublicInvitePage, type RespondBody, type RespondResult } from "../invitationsApi";
import type { T } from "./inviteI18n";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^\+?[0-9()\s.-]{6,24}$/;

interface Props {
  token: string;
  r?: string;
  page: PublicInvitePage;
  mode: "accept" | "register";
  t: T;
  submitLabel: string;
  compact?: boolean;
  onDone: (res: RespondResult) => void;
}

export default function InviteForm({ token, r, page, mode, t, submitLabel, compact, onDone }: Props): React.JSX.Element {
  const f = page.quickFields;
  const dest = page.destination;
  const [v, setV] = useState({
    firstName: page.viewer?.firstName ?? "",
    lastName: page.viewer?.lastName ?? "",
    email: page.viewer?.email ?? "",
    phone: "",
    guests: 0,
    attendance: (dest.online && !dest.inPerson ? "online" : "in_person") as "in_person" | "online",
    message: "",
    consent: false,
    website: "",
  });
  const [verified, setVerified] = useState<string | undefined>();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState("");
  const set = <K extends keyof typeof v>(k: K, val: (typeof v)[K]) => setV((x) => ({ ...x, [k]: val }));
  const id = (k: string) => `fiv-${mode}-${k}`;

  // returning visitor
  const [otpOpen, setOtpOpen] = useState(false);
  const [otpEmail, setOtpEmail] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpStage, setOtpStage] = useState<"email" | "code" | "done">("email");
  const [otpMsg, setOtpMsg] = useState("");
  const [otpBusy, setOtpBusy] = useState(false);

  function validate(): boolean {
    const e: Record<string, string> = {};
    if (!v.firstName.trim()) e.firstName = t("required");
    if (!v.lastName.trim()) e.lastName = t("required");
    if (f.email === "required" && !v.email.trim()) e.email = t("required");
    else if (v.email.trim() && !EMAIL_RE.test(v.email.trim())) e.email = t("invalidEmail");
    if (f.phone === "required" && !v.phone.trim()) e.phone = t("required");
    else if (v.phone.trim() && !PHONE_RE.test(v.phone.trim())) e.phone = t("invalidPhone");
    if (f.message === "required" && !v.message.trim()) e.message = t("required");
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    setFail("");
    if (!validate()) return;
    setBusy(true);
    const body: RespondBody = {
      mode,
      formToken: page.formToken,
      website: v.website,
      r,
      firstName: v.firstName.trim(),
      lastName: v.lastName.trim(),
      email: f.email === "hidden" ? undefined : v.email.trim() || undefined,
      phone: f.phone === "hidden" ? undefined : v.phone.trim() || undefined,
      guests: f.guests === "hidden" ? undefined : v.guests,
      attendance: f.attendance === "hidden" ? undefined : v.attendance,
      message: f.message === "hidden" ? undefined : v.message.trim() || undefined,
      consent: v.consent,
      verified,
    };
    try {
      onDone(await invitationsApi.respond(token, body));
    } catch (e) {
      setFail(e instanceof ChurchApiError && e.message ? e.message : t("error"));
    } finally {
      setBusy(false);
    }
  }

  async function sendCode() {
    if (!EMAIL_RE.test(otpEmail.trim())) {
      setOtpMsg(t("invalidEmail"));
      return;
    }
    setOtpBusy(true);
    try {
      await invitationsApi.verifyStart(token, otpEmail.trim());
      setOtpMsg(t("codeSent"));
      setOtpStage("code");
    } catch (e) {
      setOtpMsg(e instanceof ChurchApiError && e.message ? e.message : t("error"));
    } finally {
      setOtpBusy(false);
    }
  }

  async function confirmCode() {
    setOtpBusy(true);
    try {
      const d = await invitationsApi.verifyConfirm(token, otpEmail.trim(), otpCode.trim());
      setV((x) => ({ ...x, firstName: d.firstName || x.firstName, lastName: d.lastName || x.lastName, email: d.email, phone: d.phone || x.phone }));
      setVerified(d.verified);
      setOtpStage("done");
      setOtpMsg(t("detailsFilled"));
    } catch {
      setOtpMsg(t("invalidCode"));
    } finally {
      setOtpBusy(false);
    }
  }

  const label = (k: "email" | "phone", text: string) => (f[k] === "optional" ? `${text} ${t("optional")}` : text);
  const req = <span className="fiv-req" aria-hidden="true">*</span>;

  return (
    <form className={`fiv-form${compact ? " fiv-form--compact" : ""}`} onSubmit={(e) => void submit(e)} noValidate>
      <div className="fiv-form__row">
        <label className="fiv-input" htmlFor={id("first")}>
          <span className="fiv-sr">{t("firstName")}</span>
          <input id={id("first")} autoComplete="given-name" placeholder={t("firstName")} value={v.firstName} maxLength={60} required aria-invalid={Boolean(errors.firstName)} onChange={(e) => set("firstName", e.target.value)} />
          {req}
          {errors.firstName && <small className="fiv-err">{errors.firstName}</small>}
        </label>
        <label className="fiv-input" htmlFor={id("last")}>
          <span className="fiv-sr">{t("lastName")}</span>
          <input id={id("last")} autoComplete="family-name" placeholder={t("lastName")} value={v.lastName} maxLength={60} required aria-invalid={Boolean(errors.lastName)} onChange={(e) => set("lastName", e.target.value)} />
          {req}
          {errors.lastName && <small className="fiv-err">{errors.lastName}</small>}
        </label>
      </div>
      {f.email !== "hidden" && (
        <label className="fiv-input" htmlFor={id("email")}>
          <span className="fiv-sr">{t("email")}</span>
          <input id={id("email")} type="email" autoComplete="email" placeholder={label("email", t("email"))} value={v.email} maxLength={254} aria-invalid={Boolean(errors.email)} onChange={(e) => set("email", e.target.value)} />
          {f.email === "required" && req}
          {errors.email && <small className="fiv-err">{errors.email}</small>}
        </label>
      )}
      {f.phone !== "hidden" && (
        <label className="fiv-input" htmlFor={id("phone")}>
          <span className="fiv-sr">{t("phone")}</span>
          <input id={id("phone")} type="tel" autoComplete="tel" placeholder={label("phone", t("phone"))} value={v.phone} maxLength={24} aria-invalid={Boolean(errors.phone)} onChange={(e) => set("phone", e.target.value)} />
          {f.phone === "required" && req}
          {errors.phone && <small className="fiv-err">{errors.phone}</small>}
        </label>
      )}
      {f.attendance !== "hidden" && (
        <fieldset className="fiv-choice">
          <legend>{t("attendance")}</legend>
          {(["in_person", "online"] as const).map((a) => (
            <label key={a}>
              <input type="radio" name={id("attendance")} checked={v.attendance === a} onChange={() => set("attendance", a)} /> {a === "online" ? t("online") : t("inPerson")}
            </label>
          ))}
        </fieldset>
      )}
      {f.guests !== "hidden" && (
        <label className="fiv-input fiv-input--inline" htmlFor={id("guests")}>
          <span>{t("guests")}</span>
          <input id={id("guests")} type="number" min={0} max={30} value={v.guests} onChange={(e) => set("guests", Math.max(0, Math.min(30, Math.floor(Number(e.target.value) || 0))))} />
        </label>
      )}
      {f.message !== "hidden" && (
        <label className="fiv-input" htmlFor={id("message")}>
          <span className="fiv-sr">{t("message")}</span>
          <textarea id={id("message")} rows={2} placeholder={t("message")} value={v.message} maxLength={500} aria-invalid={Boolean(errors.message)} onChange={(e) => set("message", e.target.value)} />
          {errors.message && <small className="fiv-err">{errors.message}</small>}
        </label>
      )}
      <label className="fiv-consent">
        <input type="checkbox" checked={v.consent} onChange={(e) => set("consent", e.target.checked)} /> <span>{t("consent", { org: page.organization.name })}</span>
      </label>
      {/* Bots fill this; people never see it. */}
      <label className="fiv-hp" aria-hidden="true">
        Website
        <input tabIndex={-1} autoComplete="off" value={v.website} onChange={(e) => set("website", e.target.value)} />
      </label>

      {fail && (
        <p className="fiv-alert" role="alert">
          {fail}
        </p>
      )}
      <button type="submit" className="fiv-btn fiv-btn--primary fiv-btn--block" disabled={busy}>
        {busy ? <Loader2 className="fiv-spin" aria-hidden="true" /> : null} {busy ? t("sending") : submitLabel}
      </button>

      {!page.viewer && f.email !== "hidden" && (
        <div className="fiv-otp">
          {!otpOpen ? (
            <button type="button" className="fiv-link" onClick={() => setOtpOpen(true)}>
              <KeyRound aria-hidden="true" /> {t("beenBefore")}
            </button>
          ) : otpStage === "done" ? (
            <p className="fiv-otp__msg" role="status">
              {otpMsg}
            </p>
          ) : (
            <div className="fiv-otp__box">
              {otpStage === "email" ? (
                <>
                  <input type="email" aria-label={t("email")} placeholder={t("email")} value={otpEmail} onChange={(e) => setOtpEmail(e.target.value)} />
                  <button type="button" className="fiv-btn fiv-btn--ghost" disabled={otpBusy} onClick={() => void sendCode()}>
                    {t("sendCode")}
                  </button>
                </>
              ) : (
                <>
                  <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} aria-label={t("code")} placeholder={t("code")} value={otpCode} onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ""))} />
                  <button type="button" className="fiv-btn fiv-btn--ghost" disabled={otpBusy || otpCode.length !== 6} onClick={() => void confirmCode()}>
                    {t("useDetails")}
                  </button>
                </>
              )}
              {otpMsg && (
                <p className="fiv-otp__msg" role="status">
                  {otpMsg}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      <p className="fiv-privacy">
        <ShieldCheck aria-hidden="true" /> {t("privacy")}
      </p>
    </form>
  );
}
