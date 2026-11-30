/**
 * CheckInScanPage — /check-in/:qrToken (what the shared QR code opens).
 *
 * One code for everyone: the server validates the rotating code and says
 * whether the person is a recognized member. Members submit their presence
 * (signed in, with an emailed code, or on a trusted device); visitors go to
 * the organization's visitor registration for this session. Nothing is
 * recorded from a typed name, email or member number alone.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { AlertTriangle, CheckCircle2, Clock, Loader2, LogIn, Mail, MapPin, ShieldCheck, UserRound, Users } from "lucide-react";

import { getAuthToken } from "../../api/organizationApi";
import { errorMessage } from "../../ui/orgUi";
import { checkinApi, deviceToken, rememberDevice, type ScanResult, type SubmitResult } from "../checkinApi";
import { browserLang, fmtTime } from "../checkinText";
import "./checkinScan.scss";

const PASS_KEY = "fockis.checkin.pass";
type Saved = { qr: string; pass: string; expiresAt: string };

function savedPass(): Saved | null {
  try {
    const s = JSON.parse(sessionStorage.getItem(PASS_KEY) ?? "null") as Saved | null;
    return s && new Date(s.expiresAt).getTime() > Date.now() ? s : null;
  } catch {
    return null;
  }
}

const COPY = {
  en: { welcome: "Welcome", member: "I Am a Member", visitor: "I Am a Visitor", submit: "Submit Presence", done: "Presence submitted successfully. Thank you for attending!" },
  fr: { welcome: "Bienvenue", member: "Je suis membre", visitor: "Je suis visiteur", submit: "Confirmer ma présence", done: "Présence enregistrée avec succès. Merci de votre présence !" },
  ht: { welcome: "Byenveni", member: "Mwen se manm", visitor: "Mwen se vizitè", submit: "Konfime prezans mwen", done: "Prezans ou anrejistre. Mèsi paske ou te la!" },
  es: { welcome: "Bienvenido", member: "Soy miembro", visitor: "Soy visitante", submit: "Confirmar asistencia", done: "Asistencia registrada con éxito. ¡Gracias por asistir!" },
};

export default function CheckInScanPage(): React.JSX.Element {
  const { qrToken = "" } = useParams<{ qrToken: string }>();
  const navigate = useNavigate();
  const lang = useMemo(browserLang, []);
  const c = COPY[lang];
  const [scan, setScan] = useState<ScanResult | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [choice, setChoice] = useState<"member" | null>(null);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [codeSent, setCodeSent] = useState("");
  const [trust, setTrust] = useState(false);
  const [memberPass, setMemberPass] = useState<string | null>(null);
  const [verifiedName, setVerifiedName] = useState("");
  const [shareLocation, setShareLocation] = useState(false);
  const [result, setResult] = useState<SubmitResult | null>(null);

  const load = useCallback(async () => {
    setErr("");
    const s0 = savedPass();
    try {
      let r = await checkinApi.scan(qrToken, null);
      // After signing in the code on the screen has rotated: continue with the pass of this visit.
      if ((r.status === "expired" || r.status === "invalid") && s0 && s0.qr === qrToken) r = await checkinApi.resume(s0.pass, null);
      // A trusted device of this organization is recognized once we know which organization it is.
      if (r.status === "open" && !r.member && r.organization && deviceToken(r.organization.id) && r.pass) r = await checkinApi.resume(r.pass, deviceToken(r.organization.id));
      if (r.status === "open" && r.pass && r.passExpiresAt) {
        try {
          sessionStorage.setItem(PASS_KEY, JSON.stringify({ qr: qrToken, pass: r.pass, expiresAt: r.passExpiresAt } satisfies Saved));
        } catch {
          /* private mode */
        }
      }
      setScan(r);
    } catch (e) {
      setErr(errorMessage(e, "This check-in could not be opened."));
    }
  }, [qrToken]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (scan?.organization) document.title = `${scan.organization.name} · Check-in`;
  }, [scan]);

  const orgId = scan?.organization?.id ?? "";
  const firstName = verifiedName || scan?.member?.firstName || "";
  const identified = Boolean(scan?.member || memberPass);
  const tz = scan?.session?.timeZone ?? "UTC";

  async function locate(): Promise<{ lat: number; lng: number; accuracy: number } | null> {
    if (!shareLocation || !navigator.geolocation) return null;
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
        () => resolve(null),
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 },
      );
    });
  }

  async function submit() {
    if (!scan?.pass) return;
    setBusy(true);
    setErr("");
    try {
      const r = await checkinApi.submit({ pass: scan.pass, memberPass: memberPass ?? undefined, deviceToken: orgId ? deviceToken(orgId) : null, location: await locate() });
      setResult(r);
      try {
        sessionStorage.removeItem(PASS_KEY);
      } catch {
        /* ignore */
      }
    } catch (e) {
      setErr(errorMessage(e, "Your presence could not be submitted."));
    } finally {
      setBusy(false);
    }
  }

  async function sendCode(e: React.FormEvent) {
    e.preventDefault();
    if (!scan?.pass) return;
    setBusy(true);
    setErr("");
    try {
      const r = await checkinApi.requestCode(scan.pass, email);
      setCodeSent(r.message);
    } catch (x) {
      setErr(errorMessage(x, "The code could not be sent."));
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    if (!scan?.pass) return;
    setBusy(true);
    setErr("");
    try {
      const r = await checkinApi.verifyCode(scan.pass, email, code, trust);
      setMemberPass(r.memberPass);
      setVerifiedName(r.firstName);
      if (r.deviceToken && orgId) rememberDevice(orgId, r.deviceToken);
    } catch (x) {
      setErr(errorMessage(x, "The code could not be checked."));
    } finally {
      setBusy(false);
    }
  }

  const here = `/check-in/${encodeURIComponent(qrToken)}`;

  return (
    <div className="fcs">
      <div className="fcs-card">
        {scan?.organization && (
          <header className="fcs-head">
            {scan.organization.logoUrl && <img src={scan.organization.logoUrl} alt="" />}
            <div>
              <b>{scan.organization.name}</b>
              {scan.session && (
                <span>
                  {scan.session.name} · {fmtTime(scan.session.startsAt, tz)}
                </span>
              )}
            </div>
          </header>
        )}

        {err && (
          <p className="fcs-error" role="alert">
            <AlertTriangle aria-hidden="true" /> {err}
          </p>
        )}

        {!scan && !err && (
          <p className="fcs-loading">
            <Loader2 className="fcs-spin" aria-hidden="true" /> Checking the code…
          </p>
        )}

        {scan && scan.status !== "open" && !result && (
          <div className="fcs-state">
            {scan.status === "upcoming" ? <Clock aria-hidden="true" /> : <AlertTriangle aria-hidden="true" />}
            <h1>
              {scan.status === "expired"
                ? "This code has expired"
                : scan.status === "invalid"
                  ? "This code is not valid"
                  : scan.status === "upcoming"
                    ? "Attendance is not open yet"
                    : scan.status === "cancelled"
                      ? "This session was cancelled"
                      : "Attendance is closed"}
            </h1>
            <p>
              {scan.status === "expired" || scan.status === "invalid"
                ? "Scan the QR code shown on the screen again — it changes regularly for security."
                : scan.status === "upcoming" && scan.session
                  ? `Check-in opens at ${fmtTime(scan.session.opensAt, tz)}.`
                  : "Ask a staff member if you need your attendance recorded."}
            </p>
          </div>
        )}

        {result && (
          <div className="fcs-done" role="status">
            <CheckCircle2 aria-hidden="true" />
            {result.status === "pending_review" ? (
              <>
                <h1>Thank you, {result.firstName}!</h1>
                <p>Your check-in was received and will be confirmed by an administrator.</p>
              </>
            ) : result.status === "already" ? (
              <>
                <h1>You are already checked in</h1>
                <p>Recorded at {fmtTime(result.arrival, tz)}. Thank you for attending!</p>
              </>
            ) : (
              <>
                <h1>{c.done}</h1>
                <p>
                  {result.session.name} · {fmtTime(result.arrival, tz)}
                  {result.late && result.lateMinutes > 0 ? ` · ${result.lateMinutes} min late` : ""}
                </p>
              </>
            )}
            {orgId && getAuthToken() && (
              <Link to={`/organizations/${encodeURIComponent(orgId)}/my-attendance`} className="fcs-btn fcs-btn--ghost">
                My Attendance
              </Link>
            )}
          </div>
        )}

        {scan?.status === "open" && !result && (
          <>
            {identified ? (
              <div className="fcs-member">
                <h1>
                  {c.welcome}
                  {firstName ? `, ${firstName}` : ""}!
                </h1>
                {scan.member?.alreadyCheckedIn ? (
                  <p className="fcs-ok">
                    <CheckCircle2 aria-hidden="true" /> {scan.member.pendingReview ? "Your check-in is waiting for confirmation." : `You checked in at ${fmtTime(scan.member.checkedInAt, tz)}.`}
                  </p>
                ) : scan.member && !scan.member.eligible ? (
                  <p className="fcs-warn">This session is for another group of members. A staff member can record your attendance.</p>
                ) : !scan.membersAllowed ? (
                  <p className="fcs-warn">Member check-in is not available for this session.</p>
                ) : (
                  <>
                    <p>{scan.session?.name}</p>
                    <p className="fcs-ok">
                      <CheckCircle2 aria-hidden="true" /> Attendance is Open{scan.session ? ` · closes at ${fmtTime(scan.session.closesAt, tz)}` : ""}
                    </p>
                    {scan.locationRequested && (
                      <label className="fcs-check">
                        <input type="checkbox" checked={shareLocation} onChange={(e) => setShareLocation(e.target.checked)} />
                        <span>
                          <MapPin aria-hidden="true" /> Share my location for this check-in only (optional — without it an administrator may confirm your check-in).
                        </span>
                      </label>
                    )}
                    <button type="button" className="fcs-btn fcs-btn--primary fcs-btn--lg" disabled={busy} onClick={() => void submit()}>
                      {busy ? <Loader2 className="fcs-spin" aria-hidden="true" /> : <CheckCircle2 aria-hidden="true" />} {c.submit}
                    </button>
                  </>
                )}
                {scan.visitorPath && !scan.member?.alreadyCheckedIn && (
                  <button type="button" className="fcs-link" onClick={() => navigate(scan.visitorPath!)}>
                    Not you? Register as a visitor
                  </button>
                )}
              </div>
            ) : choice === "member" ? (
              <div className="fcs-member">
                <h1>Member check-in</h1>
                <p>Confirm who you are. Your name alone is never enough to check in.</p>
                <Link to={`/login?returnTo=${encodeURIComponent(here)}`} className="fcs-btn fcs-btn--primary">
                  <LogIn aria-hidden="true" /> Sign in with Fockis
                </Link>
                {scan.emailCode && (
                  <>
                    <div className="fcs-or">or</div>
                    {!codeSent ? (
                      <form onSubmit={sendCode} className="fcs-form">
                        <label>
                          <span>Email of your Fockis account</span>
                          <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
                        </label>
                        <button type="submit" className="fcs-btn fcs-btn--ghost" disabled={busy || !email}>
                          <Mail aria-hidden="true" /> Email me a code
                        </button>
                      </form>
                    ) : (
                      <form onSubmit={verify} className="fcs-form">
                        <p className="fcs-muted">{codeSent}</p>
                        <label>
                          <span>6-digit code</span>
                          <input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
                        </label>
                        <label className="fcs-check">
                          <input type="checkbox" checked={trust} onChange={(e) => setTrust(e.target.checked)} />
                          <span>
                            <ShieldCheck aria-hidden="true" /> Trust this device for future check-ins (only on your own phone)
                          </span>
                        </label>
                        <button type="submit" className="fcs-btn fcs-btn--primary" disabled={busy || code.length !== 6}>
                          Confirm
                        </button>
                        <button type="button" className="fcs-link" onClick={() => setCodeSent("")}>
                          Use another email
                        </button>
                      </form>
                    )}
                  </>
                )}
                <button type="button" className="fcs-link" onClick={() => setChoice(null)}>
                  Back
                </button>
              </div>
            ) : (
              <div className="fcs-choose">
                <h1>Welcome!</h1>
                <p>{scan.session?.name}</p>
                {scan.membersAllowed && (
                  <button type="button" className="fcs-choice" onClick={() => setChoice("member")}>
                    <UserRound aria-hidden="true" />
                    <span>
                      <b>{c.member}</b>
                      <small>Submit your presence</small>
                    </span>
                  </button>
                )}
                {scan.visitorPath && (
                  <button type="button" className="fcs-choice" onClick={() => navigate(scan.visitorPath!)}>
                    <Users aria-hidden="true" />
                    <span>
                      <b>{c.visitor}</b>
                      <small>Register your visit</small>
                    </span>
                  </button>
                )}
              </div>
            )}
          </>
        )}
        <footer className="fcs-foot">Powered by Fockis Attendance</footer>
      </div>
    </div>
  );
}
