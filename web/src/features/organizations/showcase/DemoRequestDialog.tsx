/**
 * DemoRequestDialog.tsx — "Request a Demonstration".
 *
 * This is the one REAL action of the Showcase: it creates an "Organization
 * Demonstration" consultation in the existing Platform Services & Support
 * Center (POST /services-support/submit/consultation). The request gets a
 * reference, the requester gets the confirmation email, the support team is
 * alerted, and it appears under Support & Requests → Demonstration Requests.
 *
 * When online booking is on, only times the team made available can be
 * chosen (the existing BookingPicker holds the slot); the result is shown as
 * "Requested — not confirmed yet" until staff confirm it.
 */

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { CalendarDays, CheckCircle2, Loader2, WifiOff } from "lucide-react";

import { CONSENTS, errText, ssApi, type Hold, type SubmitResult } from "../../services-support/ssApi";
import { BookingPicker, useAvailability } from "../../services-support/public/SsBooking";
import { DEMO_MODELS } from "./showcaseData";
import { Modal } from "./ShowcaseParts";
import { useShowcaseText } from "./showcaseText";
import { useOrgHomeText } from "../home/orgHomeText";
import "../../services-support/public/ssPublic.scss";

const LANGS = ["English", "Français", "Kreyòl ayisyen", "Español"];
const INTERESTS = ["Public website", "Members & roles", "Events & tickets", "Attendance & check-in", "Giving & payments", "Media & livestream", "Member badges", "Organization domain"];

export default function DemoRequestDialog({ onClose, category }: { onClose: () => void; category?: string }): React.JSX.Element {
  const { tx } = useShowcaseText();
  const { cat } = useOrgHomeText();
  const avail = useAvailability();
  const booking = Boolean(avail?.enabled);
  const closed = avail?.state === "temporarily_unavailable";
  const [online, setOnline] = useState(typeof navigator === "undefined" ? true : navigator.onLine);
  const [hold, setHold] = useState<Hold | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState<SubmitResult | null>(null);
  const sent = useRef(false);
  const holdRef = useRef<Hold | null>(null);
  holdRef.current = hold;
  const tz = (() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    } catch {
      return "";
    }
  })();
  const [f, setF] = useState({
    firstName: "",
    lastName: "",
    orgName: "",
    category: category ?? "",
    orgType: "",
    position: "",
    email: "",
    phone: "",
    country: "",
    region: "",
    city: "",
    language: LANGS[0],
    method: "fockis_meeting",
    date: "",
    time: "",
    timeZone: tz,
    attendees: "",
    interests: [] as string[],
    more: "",
    website_confirm: "",
  });
  const [consents, setConsents] = useState<Record<string, boolean>>({});
  const set = (k: keyof typeof f, v: string | string[]) => setF((x) => ({ ...x, [k]: v }));

  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
      // A held time that was not used is released for other people.
      if (holdRef.current && !sent.current) void ssApi.releaseHold(holdRef.current.holdToken).catch(() => undefined);
    };
  }, []);

  // Without online booking: the methods offered are online and phone (in person only through the booking settings).
  const methods = [
    { value: "fockis_meeting", label: "Online meeting (Fockis Meeting)" },
    { value: "telephone", label: "Phone call" },
  ];

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr("");
    if (!online) return setErr(tx("offline"));
    if (!f.firstName.trim() || !f.email.trim() || !f.orgName.trim() || !f.category) return setErr(tx("required"));
    if (booking && !hold) return setErr(tx("pickDate"));
    if (!booking && (!f.date || !f.time)) return setErr(tx("required"));
    if (CONSENTS.some((c) => !consents[c.key])) return setErr(tx("required"));
    const lines = [
      `Organization Demonstration Request`,
      `Organization: ${f.orgName}`,
      `Category: ${cat(f.category)}`,
      f.orgType && `Organization type: ${f.orgType}`,
      f.position && `Role: ${f.position}`,
      `Preferred language: ${f.language}`,
      f.attendees && `Estimated attendees: ${f.attendees}`,
      f.interests.length && `Interested in: ${f.interests.join(", ")}`,
      f.more && `Additional information: ${f.more}`,
    ].filter(Boolean);
    setBusy(true);
    try {
      const r = await ssApi.submit(
        "consultation",
        {
          consultationType: "organization_demo",
          title: `Organization demonstration — ${f.orgName}`.slice(0, 160),
          description: lines.join("\n"),
          firstName: f.firstName,
          lastName: f.lastName,
          email: f.email,
          phone: f.phone,
          customerType: "organization",
          name: f.orgName,
          category: f.category,
          position: f.position,
          city: f.city,
          region: f.region,
          country: f.country,
          preferredLanguage: f.language,
          ...(booking ? { holdToken: hold?.holdToken } : { preferredDate: f.date, preferredTime: f.time, timeZone: f.timeZone, method: f.method }),
          consents: { ...consents, marketing: false },
          website_confirm: f.website_confirm,
        },
        [],
      );
      sent.current = true;
      setDone(r);
    } catch (e2) {
      setErr(errText(e2, "Your request could not be sent. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={tx("reqTitle")} onClose={onClose} wide>
      {done ? (
        <div className="fksc-req__done">
          <CheckCircle2 aria-hidden="true" />
          <span className="fksc-pill fksc-pill--amber">{tx("requested")}</span>
          <p>{tx("requestedText", { ref: done.reference })}</p>
          {done.appointment && (
            <p>
              <CalendarDays aria-hidden="true" /> {done.appointment.when} · {done.appointment.methodLabel} · {done.appointment.statusLabel}
            </p>
          )}
          {done.appointmentError && <p className="fksc-req__err">{done.appointmentError}</p>}
          <button type="button" className="fksc-btn fksc-btn--primary" onClick={onClose}>
            {tx("close")}
          </button>
        </div>
      ) : closed ? (
        <div className="fksc-req__closed">
          <p>
            <b>{tx("closed")}</b> {avail?.message}
          </p>
          <p>{tx("closedAlt")}</p>
          <Link to="/support/contact" className="fksc-btn fksc-btn--primary">
            {tx("contactSupport")}
          </Link>
        </div>
      ) : (
        <form className="fksc-req" onSubmit={submit} noValidate>
          <p className="fksc-req__intro">{tx("reqIntro")}</p>
          {!online && (
            <p className="fksc-req__err" role="status">
              <WifiOff aria-hidden="true" /> {tx("offline")}
            </p>
          )}
          <div className="fksc-req__grid">
            <label>
              <span>{tx("firstName")} *</span>
              <input required autoComplete="given-name" maxLength={80} value={f.firstName} onChange={(e) => set("firstName", e.target.value)} />
            </label>
            <label>
              <span>{tx("lastName")}</span>
              <input autoComplete="family-name" maxLength={80} value={f.lastName} onChange={(e) => set("lastName", e.target.value)} />
            </label>
            <label>
              <span>{tx("orgName")} *</span>
              <input required autoComplete="organization" maxLength={160} value={f.orgName} onChange={(e) => set("orgName", e.target.value)} />
            </label>
            <label>
              <span>{tx("category")} *</span>
              <select required value={f.category} onChange={(e) => set("category", e.target.value)}>
                <option value="">—</option>
                {DEMO_MODELS.map((m) => (
                  <option key={m.category} value={m.category}>
                    {cat(m.category)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>{tx("orgType")}</span>
              <input maxLength={80} value={f.orgType} onChange={(e) => set("orgType", e.target.value)} list="fksc-req-types" />
              <datalist id="fksc-req-types">
                {(DEMO_MODELS.find((m) => m.category === f.category)?.types ?? []).map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </label>
            <label>
              <span>{tx("role")}</span>
              <input maxLength={80} value={f.position} onChange={(e) => set("position", e.target.value)} />
            </label>
            <label>
              <span>{tx("email")} *</span>
              <input required type="email" autoComplete="email" maxLength={200} value={f.email} onChange={(e) => set("email", e.target.value)} />
            </label>
            <label>
              <span>{tx("phone")}</span>
              <input type="tel" autoComplete="tel" maxLength={40} value={f.phone} onChange={(e) => set("phone", e.target.value)} />
            </label>
            <label>
              <span>{tx("country")}</span>
              <input autoComplete="country-name" maxLength={80} value={f.country} onChange={(e) => set("country", e.target.value)} />
            </label>
            <label>
              <span>{tx("region")}</span>
              <input maxLength={100} value={f.region} onChange={(e) => set("region", e.target.value)} />
            </label>
            <label>
              <span>{tx("city")}</span>
              <input autoComplete="address-level2" maxLength={100} value={f.city} onChange={(e) => set("city", e.target.value)} />
            </label>
            <label>
              <span>{tx("language")}</span>
              <select value={f.language} onChange={(e) => set("language", e.target.value)}>
                {LANGS.map((l) => (
                  <option key={l}>{l}</option>
                ))}
              </select>
            </label>
          </div>

          <fieldset className="fksc-req__when">
            <legend>
              <CalendarDays aria-hidden="true" /> {tx("method")} · {tx("date")} · {tx("time")}
            </legend>
            {avail === undefined ? (
              <div className="fksc-skel" style={{ height: 120 }} aria-busy="true" />
            ) : booking && avail ? (
              <div className="ss fksc-ssembed">
                <BookingPicker methods={avail.methods} hold={hold} onHold={setHold} />
              </div>
            ) : (
              <div className="fksc-req__grid">
                <label>
                  <span>{tx("method")} *</span>
                  <select value={f.method} onChange={(e) => set("method", e.target.value)}>
                    {methods.map((x) => (
                      <option key={x.value} value={x.value}>
                        {x.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>{tx("date")} *</span>
                  <input type="date" required min={new Date().toISOString().slice(0, 10)} value={f.date} onChange={(e) => set("date", e.target.value)} />
                </label>
                <label>
                  <span>{tx("time")} *</span>
                  <input type="time" required value={f.time} onChange={(e) => set("time", e.target.value)} />
                </label>
                <label>
                  <span>{tx("timezone")}</span>
                  <input maxLength={60} value={f.timeZone} onChange={(e) => set("timeZone", e.target.value)} />
                </label>
              </div>
            )}
            <p className="fksc-req__hint">{tx("requested")}</p>
          </fieldset>

          <div className="fksc-req__grid">
            <label>
              <span>{tx("attendees")}</span>
              <input type="number" min={1} max={500} value={f.attendees} onChange={(e) => set("attendees", e.target.value)} />
            </label>
          </div>
          <fieldset className="fksc-req__chips">
            <legend>{tx("interests")}</legend>
            {INTERESTS.map((x) => {
              const on = f.interests.includes(x);
              return (
                <button key={x} type="button" aria-pressed={on} className={on ? "is-on" : ""} onClick={() => set("interests", on ? f.interests.filter((y) => y !== x) : [...f.interests, x])}>
                  {x}
                </button>
              );
            })}
          </fieldset>
          <label className="fksc-req__wide">
            <span>{tx("more")}</span>
            <textarea rows={3} maxLength={2000} value={f.more} onChange={(e) => set("more", e.target.value)} />
          </label>
          {/* Honeypot: hidden from people, filled only by bots. */}
          <input className="fksc-hp" tabIndex={-1} autoComplete="off" aria-hidden="true" value={f.website_confirm} onChange={(e) => set("website_confirm", e.target.value)} />
          <fieldset className="fksc-req__consents">
            {CONSENTS.map((c) => (
              <label key={c.key}>
                <input type="checkbox" checked={Boolean(consents[c.key])} onChange={(e) => setConsents((x) => ({ ...x, [c.key]: e.target.checked }))} /> {c.text}
              </label>
            ))}
          </fieldset>
          {err && (
            <p className="fksc-req__err" role="alert">
              {err}
            </p>
          )}
          <div className="fksc-req__actions">
            <button type="button" className="fksc-btn fksc-btn--ghost" onClick={onClose}>
              {tx("close")}
            </button>
            <button type="submit" className="fksc-btn fksc-btn--gold" disabled={busy || !online}>
              {busy ? <Loader2 className="fksc-spin" aria-hidden="true" /> : null} {busy ? tx("sending") : tx("send")}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
