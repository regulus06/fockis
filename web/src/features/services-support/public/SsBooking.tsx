/**
 * Appointments on the public side of Services & Support:
 *  - AvailabilityStrip: the live indicator under the hero (real settings only;
 *    hidden while online booking is off).
 *  - BookingPicker: month calendar + time slots. Unavailable and past dates
 *    cannot be selected; the server checks everything again.
 *  - AppointmentCard: a customer's appointment with cancel / reschedule.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, CalendarCheck2, CalendarDays, ChevronLeft, ChevronRight, Clock, Loader2, MapPin, Phone, Video } from "lucide-react";

import { errText, ssApi, type Availability, type CalendarMonth, type CustomerAppointment, type DaySlots, type Hold } from "../ssApi";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const addMonth = (m: string, n: number) => {
  const [y, mo] = m.split("-").map(Number);
  const d = new Date(Date.UTC(y, mo - 1 + n, 1));
  return d.toISOString().slice(0, 7);
};
const monthName = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
const dayName = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
/** A slot time as the team's local clock shows it. */
const teamTime = (iso: string, tz: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", timeZone: tz });
const viewerTz = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return "";
  }
};
const tzName = (tz: string) => {
  try {
    return new Intl.DateTimeFormat(undefined, { timeZone: tz, timeZoneName: "long" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value ?? tz;
  } catch {
    return tz;
  }
};

/** undefined while loading, null when it could not be read. */
export function useAvailability() {
  const [a, setA] = useState<Availability | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    ssApi
      .availability()
      .then((x) => alive && setA(x))
      .catch(() => alive && setA(null));
    return () => {
      alive = false;
    };
  }, []);
  return a;
}

const TONE: Record<Availability["state"], string> = {
  available_now: "ok",
  closes_soon: "warn",
  opens_soon: "info",
  fully_booked_today: "full",
  by_appointment: "info",
  temporarily_unavailable: "off",
  unavailable: "off",
};

export function nextText(a: Availability) {
  if (!a.next) return "";
  const d = new Date(a.next.startsAt);
  return `${d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", timeZone: a.timeZone })} at ${teamTime(a.next.startsAt, a.timeZone)}`;
}

/** Shown under the hero of the public page while online booking is on. */
export function AvailabilityStrip() {
  const a = useAvailability();
  if (!a || !a.enabled) return null;
  return (
    <section className="ss-wrap ss-avail" aria-label="Availability">
      <div className={`ss-avail__card ss-avail__card--${TONE[a.state]}`}>
        <span className="ss-avail__dot" aria-hidden="true" />
        <div className="ss-avail__text">
          <b>{a.label}</b>
          {a.state === "temporarily_unavailable" ? (
            <span>
              {a.message || "New appointments are paused."}
              {a.reopenAt ? ` Reopens ${new Date(a.reopenAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}.` : ""}
            </span>
          ) : a.next ? (
            <span>Next available appointment: {nextText(a)}</span>
          ) : (
            <span>No appointment times are open right now.</span>
          )}
        </div>
        {a.state !== "temporarily_unavailable" && a.next && (
          <Link to="/support/consultations" className="ss-btn ss-btn--primary">
            <CalendarDays aria-hidden="true" /> Schedule an Appointment
          </Link>
        )}
      </div>
    </section>
  );
}

/* ================================================================ picker */

interface PickerProps {
  /** Methods offered by the team (from the availability settings). */
  methods: { value: string; label: string }[];
  /** "hold": choosing a time reserves it for a few minutes. "pick": only returns the date and time. */
  mode?: "hold" | "pick";
  hold?: Hold | null;
  onHold?: (h: Hold | null) => void;
  picked?: { date: string; time: string; method: string } | null;
  onPick?: (p: { date: string; time: string; method: string } | null) => void;
  /** First month to show (YYYY-MM). */
  start?: string | null;
  fixedMethod?: string;
}

export function BookingPicker({ methods, mode = "hold", hold, onHold, picked, onPick, start, fixedMethod }: PickerProps) {
  const [month, setMonth] = useState<string>(start ?? "");
  const [cal, setCal] = useState<CalendarMonth | null>(null);
  const [date, setDate] = useState<string>(hold?.date ?? picked?.date ?? "");
  const [slots, setSlots] = useState<DaySlots | null>(null);
  const [method, setMethod] = useState<string>(fixedMethod ?? hold?.method ?? picked?.method ?? methods[0]?.value ?? "");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [expired, setExpired] = useState(false);
  const holdRef = useRef(hold);
  holdRef.current = hold;

  const loadMonth = useCallback(async (m: string) => {
    setErr("");
    try {
      const c = await ssApi.calendar(m);
      setCal(c);
      if (!m) setMonth(c.month);
    } catch (e) {
      setErr(errText(e, "The calendar could not be loaded."));
    }
  }, []);
  useEffect(() => {
    void loadMonth(month);
  }, [month, loadMonth]);

  const loadSlots = useCallback(async (d: string) => {
    setSlots(null);
    try {
      setSlots(await ssApi.slots(d));
    } catch (e) {
      setErr(errText(e, "The times could not be loaded."));
    }
  }, []);
  useEffect(() => {
    if (date) void loadSlots(date);
  }, [date, loadSlots]);

  // A held time is released when its few minutes are over.
  useEffect(() => {
    if (!hold) return;
    setExpired(false);
    const ms = new Date(hold.expiresAt).getTime() - Date.now();
    const t = window.setTimeout(() => {
      setExpired(true);
      onHold?.(null);
      if (date) void loadSlots(date);
    }, Math.max(0, ms));
    return () => window.clearTimeout(t);
  }, [hold, onHold, date, loadSlots]);

  async function choose(time: string) {
    setErr("");
    if (!method) {
      setErr("Choose how you would like to meet first.");
      return;
    }
    if (mode === "pick") {
      onPick?.({ date, time, method });
      return;
    }
    setBusy(time);
    try {
      const h = await ssApi.hold({ date, time, method, replaceToken: holdRef.current?.holdToken });
      onHold?.(h);
    } catch (e) {
      setErr(errText(e, "That time could not be reserved. Choose another time."));
      void loadSlots(date);
      void loadMonth(month);
    } finally {
      setBusy("");
    }
  }

  async function changeMethod(m: string) {
    setMethod(m);
    if (mode === "hold" && holdRef.current) {
      // The held time keeps its slot; the method is chosen again with it.
      const h = holdRef.current;
      try {
        onHold?.(await ssApi.hold({ date: h.date, time: h.time, method: m, replaceToken: h.holdToken }));
      } catch (e) {
        onHold?.(null);
        setErr(errText(e, "Choose the time again."));
      }
    } else if (mode === "pick" && picked) onPick?.({ ...picked, method: m });
  }

  const sel = mode === "hold" ? hold : picked;
  const lead = cal ? new Date(`${cal.month}-01T12:00:00Z`).getUTCDay() : 0;
  const viewer = viewerTz();
  const thisMonth = cal ? cal.today.slice(0, 7) : "";

  if (cal && !cal.enabled) {
    return (
      <p className="ss-error" role="status">
        <AlertTriangle aria-hidden="true" /> Online appointments are not available right now. You can still send your request without an appointment and the team will contact you.
      </p>
    );
  }

  return (
    <div className="ss-book">
      {!fixedMethod && methods.length > 1 && (
        <div className="ss-book__methods" role="radiogroup" aria-label="Meeting method">
          {methods.map((m) => (
            <button key={m.value} type="button" role="radio" aria-checked={method === m.value} className={`ss-chip${method === m.value ? " is-on" : ""}`} onClick={() => void changeMethod(m.value)}>
              {m.value === "phone" ? <Phone aria-hidden="true" /> : m.value === "video" ? <Video aria-hidden="true" /> : m.value === "remote" ? <Video aria-hidden="true" /> : <MapPin aria-hidden="true" />} {m.label}
            </button>
          ))}
        </div>
      )}
      {err && (
        <p className="ss-error" role="alert">
          <AlertTriangle aria-hidden="true" /> {err}
        </p>
      )}
      {expired && !hold && (
        <p className="ss-error" role="status">
          <Clock aria-hidden="true" /> The time we were holding for you was released. Please choose a time again.
        </p>
      )}
      <div className="ss-book__grid">
        <div className="ss-cal" aria-label="Choose a date">
          <div className="ss-cal__head">
            <button type="button" aria-label="Previous month" onClick={() => setMonth(addMonth(cal?.month ?? month, -1))} disabled={!cal || cal.month <= thisMonth}>
              <ChevronLeft aria-hidden="true" />
            </button>
            <b>{cal ? monthName(cal.month) : "…"}</b>
            <button type="button" aria-label="Next month" onClick={() => setMonth(addMonth(cal?.month ?? month, 1))} disabled={!cal}>
              <ChevronRight aria-hidden="true" />
            </button>
          </div>
          <div className="ss-cal__days" role="grid">
            {WEEKDAYS.map((w) => (
              <span key={w} className="ss-cal__wd" role="columnheader">
                {w}
              </span>
            ))}
            {Array.from({ length: lead }).map((_, i) => (
              <span key={`b${i}`} />
            ))}
            {cal?.days.map((d) => {
              const can = d.state === "available";
              const on = date === d.date;
              return (
                <button
                  key={d.date}
                  type="button"
                  role="gridcell"
                  className={`ss-cal__d is-${d.state}${on ? " is-selected" : ""}${d.date === cal.today ? " is-today" : ""}`}
                  disabled={!can}
                  aria-selected={on}
                  aria-label={`${dayName(d.date)} — ${can ? `${d.free} time${d.free === 1 ? "" : "s"} available` : d.state === "full" ? "fully booked" : "unavailable"}`}
                  onClick={() => setDate(d.date)}
                >
                  {Number(d.date.slice(8))}
                </button>
              );
            })}
          </div>
          <ul className="ss-cal__legend" aria-label="Legend">
            <li className="is-available">Available</li>
            <li className="is-selected">Selected</li>
            <li className="is-unavailable">Unavailable</li>
            <li className="is-full">Fully booked</li>
          </ul>
        </div>
        <div className="ss-slots">
          <h4>{date ? `Available times — ${dayName(date)}` : "Choose a date to see the times"}</h4>
          {date && !slots && <Loader2 className="ss-spin" aria-label="Loading times" />}
          {slots && !slots.items.some((x) => x.available) && <p className="ss-muted">No times are left on this date. Choose another date.</p>}
          {slots && (
            <div className="ss-slots__list" role="radiogroup" aria-label="Available times">
              {slots.items
                .filter((x) => x.available || (sel?.date === date && sel?.time === x.time))
                .map((x) => {
                  const on = sel?.date === date && sel?.time === x.time;
                  const mine = viewer && viewer !== slots.timeZone ? new Date(x.startsAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : "";
                  return (
                    <button key={x.time} type="button" role="radio" aria-checked={on} className={`ss-slot${on ? " is-on" : ""}`} disabled={Boolean(busy)} onClick={() => void choose(x.time)}>
                      {busy === x.time ? <Loader2 className="ss-spin" aria-hidden="true" /> : <Clock aria-hidden="true" />}
                      <span>
                        {teamTime(x.startsAt, slots.timeZone)} – {teamTime(new Date(new Date(x.startsAt).getTime() + slots.slotMinutes * 60000).toISOString(), slots.timeZone)}
                        {mine && <small> ({mine} your time)</small>}
                      </span>
                    </button>
                  );
                })}
            </div>
          )}
          {cal && (
            <p className="ss-muted ss-book__tz">
              Times are shown in {tzName(cal.timeZone)}
              {slots ? ` · ${slots.slotMinutes} minutes` : ""}
            </p>
          )}
        </div>
      </div>
      {mode === "hold" && hold && (
        <p className="ss-book__held" role="status">
          <CalendarCheck2 aria-hidden="true" /> <b>{hold.when}</b> — {hold.methodLabel}. We are holding this time for you until {new Date(hold.expiresAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}. Submit the form to request it.
        </p>
      )}
    </div>
  );
}

/* =========================================================== appointment */

export function AppointmentCard({ a, onAction, methods }: { a: CustomerAppointment; onAction: (action: string, data?: Record<string, unknown>) => Promise<void>; methods?: { value: string; label: string }[] }) {
  const [mode, setMode] = useState<"" | "reschedule" | "cancel">("");
  const [picked, setPicked] = useState<{ date: string; time: string; method: string } | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const live = a.status === "pending" || a.status === "confirmed";

  async function run(action: string, data?: Record<string, unknown>) {
    setBusy(true);
    setErr("");
    try {
      await onAction(action, data);
      setMode("");
      setPicked(null);
    } catch (e) {
      setErr(errText(e, "That did not work. Try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={`ss-appt ss-appt--${a.status}`} aria-label="Your appointment">
      <header>
        <CalendarCheck2 aria-hidden="true" />
        <div>
          <h3>Your appointment</h3>
          <p>
            <b>{a.when}</b> · {a.methodLabel}
          </p>
        </div>
        <span className={`ss-appt__status is-${a.status}`}>{a.statusLabel}</span>
      </header>
      {a.needsReschedule && live && <p className="ss-error">We need to change this appointment. Please choose a new time below — your current time stays in place until then.</p>}
      {a.status === "pending" && <p className="ss-muted">The team will confirm this time with you. It is not confirmed yet.</p>}
      {a.phone && (
        <p>
          <Phone aria-hidden="true" /> We will call you, or you can reach us at {a.phone}.
        </p>
      )}
      {a.location && (
        <p>
          <MapPin aria-hidden="true" /> {a.location}
        </p>
      )}
      {a.instructions && <p className="ss-muted">{a.instructions}</p>}
      {a.status === "cancelled" && a.cancelReason && <p className="ss-muted">Reason: {a.cancelReason}</p>}
      {err && (
        <p className="ss-error" role="alert">
          <AlertTriangle aria-hidden="true" /> {err}
        </p>
      )}
      {live && (
        <div className="ss-appt__btns">
          {a.canReschedule && (
            <button type="button" className="ss-btn ss-btn--outline" onClick={() => setMode(mode === "reschedule" ? "" : "reschedule")}>
              Reschedule
            </button>
          )}
          {a.canCancel && (
            <button type="button" className="ss-btn ss-btn--outline ss-btn--danger" onClick={() => setMode(mode === "cancel" ? "" : "cancel")}>
              Cancel appointment
            </button>
          )}
          {!a.canCancel && !a.canReschedule && <p className="ss-muted">Changes are possible online up to {a.cancelHours} hours before. Write to the team below for anything else.</p>}
        </div>
      )}
      {mode === "reschedule" && (
        <div className="ss-appt__panel">
          <BookingPicker methods={methods?.length ? methods : [{ value: a.method, label: a.methodLabel }]} mode="pick" picked={picked} onPick={setPicked} start={a.date.slice(0, 7)} fixedMethod={methods?.length ? undefined : a.method} />
          <button type="button" className="ss-btn ss-btn--primary" disabled={!picked || busy} onClick={() => picked && void run("reschedule_appointment", picked)}>
            {busy && <Loader2 className="ss-spin" aria-hidden="true" />} Confirm new time
          </button>
        </div>
      )}
      {mode === "cancel" && (
        <div className="ss-appt__panel">
          <label className="ss-field ss-field--wide">
            <span>Reason (optional)</span>
            <input maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <button type="button" className="ss-btn ss-btn--primary ss-btn--danger" disabled={busy} onClick={() => void run("cancel_appointment", { reason })}>
            {busy && <Loader2 className="ss-spin" aria-hidden="true" />} Yes, cancel the appointment
          </button>
        </div>
      )}
    </section>
  );
}
