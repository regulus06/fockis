/**
 * Admin Center → Services & Support → Availability & Schedule, Appointments,
 * and the appointment panel of a request. Everything here reads and writes
 * the real booking settings; the API checks every permission again.
 */

import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, CalendarCheck2, CalendarDays, CalendarOff, CheckCircle2, ChevronLeft, ChevronRight, Clock, Copy, Lock, Plus, RotateCcw, Save, Settings2, Trash2, UserRound, XCircle } from "lucide-react";

import { Card, Pill, SmEmpty, SmError, SmLoading, formatDateTime, useAdminQuery, type Tone } from "../support/components/SmParts";
import { errText, ssAvailApi, ssDeskApi, type AdminAppointment, type AdminDay, type AdminMonth, type AvailSettings, type DayChange } from "../../services-support/ssApi";
import { BookingPicker } from "../../services-support/public/SsBooking";
import "../../services-support/public/ssPublic.scss";
import { BASE, useSsAdmin } from "./SsAdmin";

type Period = { open: string; close: string };
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const CLOSURES: [string, string][] = [
  ["paused", "Pause all new bookings"],
  ["vacation", "Vacation mode"],
  ["holiday", "Holiday closure"],
  ["temporary", "Temporary unavailability"],
  ["emergency", "Emergency closure"],
];
const STATUS_TONE: Record<string, Tone> = { pending: "amber", confirmed: "blue", cancelled: "gray", completed: "green", no_show: "red" };
const STATUS_LABEL: Record<string, string> = { pending: "Pending", confirmed: "Confirmed", cancelled: "Cancelled", completed: "Completed", no_show: "No-show" };

const addMonth = (m: string, n: number) => {
  const [y, mo] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1 + n, 1)).toISOString().slice(0, 7);
};
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const monthName = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
const longDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const hhmm12 = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};

function Notice({ ok, err }: { ok?: string; err?: string }) {
  if (err)
    return (
      <p className="fksm-alert fksm-alert--error ss-error" role="alert">
        <AlertTriangle size={16} aria-hidden="true" /> {err}
      </p>
    );
  if (ok)
    return (
      <p className="fkss-ok" role="status">
        <CheckCircle2 size={16} aria-hidden="true" /> {ok}
      </p>
    );
  return null;
}

/* ================================================== Availability & Schedule */

type Tab = "calendar" | "weekly" | "blocked" | "closures" | "settings";

export function SsAvailabilityPage() {
  const { perms } = useSsAdmin();
  const s = useAdminQuery(() => ssAvailApi.settings(), []);
  const [tab, setTab] = useState<Tab>("calendar");
  if (s.loading && !s.data) return <SmLoading />;
  if (s.error) return <SmError message={s.error} onRetry={s.refetch} />;
  const d = s.data!;
  const tabs: [Tab, string, typeof CalendarDays][] = [
    ["calendar", "Calendar", CalendarDays],
    ["weekly", "Weekly Availability", Clock],
    ["blocked", "Blocked Dates", CalendarOff],
    ["closures", "Time Off & Holidays", Lock],
    ["settings", "Booking Settings", Settings2],
  ];
  return (
    <div className="fkss-avail">
      <header className="fkss-pagehead">
        <CalendarDays size={30} aria-hidden="true" />
        <div>
          <h2>Availability &amp; Schedule</h2>
          <p className="fksm-muted">Manage the dates, hours and time slots customers can book, and the booking rules. Times are in {d.settings.timeZone}.</p>
        </div>
        {perms.appointments || perms.view ? (
          <Link to={`${BASE}/appointments`} className="fksm-btn fksm-btn--secondary">
            <CalendarCheck2 size={16} aria-hidden="true" /> Appointments
          </Link>
        ) : null}
      </header>
      {!d.settings.enabled && (
        <p className="fkss-banner fkss-banner--amber">
          <AlertTriangle size={16} aria-hidden="true" /> Online booking is off: customers cannot choose a time and the public page shows no availability. Turn it on in Booking Settings.
        </p>
      )}
      {d.settings.closure.mode && (
        <p className="fkss-banner fkss-banner--red">
          <Lock size={16} aria-hidden="true" /> {CLOSURES.find((c) => c[0] === d.settings.closure.mode)?.[1] ?? "Closed"}
          {d.settings.closure.reopenAt ? ` until ${formatDateTime(d.settings.closure.reopenAt)}` : ""}. New bookings are refused; existing appointments are kept.
        </p>
      )}
      <nav className="fkss-tabs fkss-tabs--lg" aria-label="Availability sections">
        {tabs.map(([k, label, Icon]) => (
          <button key={k} type="button" className={tab === k ? "is-on" : ""} aria-pressed={tab === k} onClick={() => setTab(k)}>
            <Icon size={15} aria-hidden="true" /> {label}
          </button>
        ))}
      </nav>
      {!d.canManage && <p className="fksm-muted">You can view availability. Changing it needs the “Manage Availability &amp; Schedule” permission.</p>}
      {tab === "calendar" && <CalendarTab canManage={d.canManage} settings={d.settings} />}
      {tab === "weekly" && <WeeklyTab settings={d.settings} canManage={d.canManage} onSaved={() => void s.refetch()} />}
      {tab === "blocked" && <BlockedTab canManage={d.canManage} />}
      {tab === "closures" && <ClosureTab settings={d.settings} canManage={d.canManage} onSaved={() => void s.refetch()} />}
      {tab === "settings" && <SettingsTab settings={d.settings} methods={d.methods} canManage={d.canManage} onSaved={() => void s.refetch()} />}
    </div>
  );
}

/* ------------------------------------------------------------- decisions */

/** Asked when a change would leave existing appointments outside the availability. */
function useDecision() {
  const [pending, setPending] = useState<{ affected: AdminAppointment[]; run: (onExisting: string, reason: string) => Promise<void> } | null>(null);
  const modal = pending ? <DecisionModal affected={pending.affected} onCancel={() => setPending(null)} onChoose={async (o, r) => {
    await pending.run(o, r);
    setPending(null);
  }} /> : null;
  /** Runs a change; when appointments are affected, asks first and runs it again with the answer. */
  async function apply(send: (extra: Record<string, unknown>) => Promise<DayChange>, done: (r: DayChange) => void) {
    const r = await send({});
    if (r.needsDecision) {
      setPending({ affected: r.affected, run: async (onExisting, reason) => done(await send({ onExisting, reason })) });
      return;
    }
    done(r);
  }
  return { modal, apply };
}

function DecisionModal({ affected, onCancel, onChoose }: { affected: AdminAppointment[]; onCancel: () => void; onChoose: (onExisting: string, reason: string) => Promise<void> }) {
  const [choice, setChoice] = useState("keep");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  return (
    <div className="fkss-modal" role="dialog" aria-modal="true" aria-labelledby="fkss-decide-title">
      <div className="fkss-modal__box">
        <h3 id="fkss-decide-title">
          <AlertTriangle size={20} aria-hidden="true" /> {affected.length} existing appointment{affected.length === 1 ? "" : "s"} on this change
        </h3>
        <p className="fksm-muted">Nothing has changed yet. Existing appointments are never cancelled without your choice.</p>
        <ul className="fkss-mini">
          {affected.map((a) => (
            <li key={a.id}>
              <span>
                <b>{a.when}</b> · {a.methodLabel}
              </span>
              <span>
                {a.reference} — {a.customer}
              </span>
              <Pill tone={STATUS_TONE[a.status]}>{STATUS_LABEL[a.status]}</Pill>
            </li>
          ))}
        </ul>
        <fieldset className="fkss-choices">
          <legend>What should happen to them?</legend>
          {[
            ["keep", "Keep existing appointments and block new bookings"],
            ["reschedule", "Ask the customers to choose a new time (the current time stays until they do)"],
            ["cancel", "Cancel the affected appointments and notify the customers"],
          ].map(([v, l]) => (
            <label key={v} className="fksm-check">
              <input type="radio" name="onExisting" checked={choice === v} onChange={() => setChoice(v)} /> {l}
            </label>
          ))}
        </fieldset>
        {choice !== "keep" && (
          <label className="fksm-field">
            <span>Message to the customers{choice === "cancel" ? " (reason)" : ""}</span>
            <input className="fksm-input" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Our team is unavailable on this date." />
          </label>
        )}
        <Notice err={err} />
        <div className="fksm-row">
          <button
            type="button"
            className={`fksm-btn ${choice === "cancel" ? "fksm-btn--danger" : "fksm-btn--primary"}`}
            disabled={busy || (choice === "cancel" && reason.trim().length < 3)}
            onClick={async () => {
              setBusy(true);
              setErr("");
              try {
                await onChoose(choice, reason);
              } catch (e) {
                setErr(errText(e, "The change could not be saved."));
              } finally {
                setBusy(false);
              }
            }}
          >
            Apply change
          </button>
          <button type="button" className="fksm-btn fksm-btn--secondary" onClick={onCancel} disabled={busy}>
            Go back
          </button>
        </div>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------- calendar */

function CalendarTab({ canManage, settings }: { canManage: boolean; settings: AvailSettings }) {
  const [month, setMonth] = useState("");
  const m = useAdminQuery(() => ssAvailApi.month(month), [month]);
  const [selected, setSelected] = useState<string[]>([]);
  const [multi, setMulti] = useState(false);
  const [msg, setMsg] = useState({ ok: "", err: "" });
  const { modal, apply } = useDecision();
  const one = selected.length === 1 ? selected[0] : "";
  const day = useAdminQuery(() => (one ? ssAvailApi.day(one) : Promise.resolve(null as AdminDay | null)), [one]);
  const data = m.data;
  if (m.error) return <SmError message={m.error} onRetry={m.refetch} />;
  if (!data) return <SmLoading />;
  const lead = new Date(`${data.month}-01T12:00:00Z`).getUTCDay();

  function toggle(d: string, e: React.MouseEvent) {
    if (e.shiftKey && selected.length) {
      const last = selected[selected.length - 1];
      const [a, b] = last < d ? [last, d] : [d, last];
      const range: string[] = [];
      for (let x = a; x <= b; x = addDays(x, 1)) range.push(x);
      setSelected([...new Set([...selected, ...range])].sort());
      return;
    }
    if (multi || e.ctrlKey || e.metaKey) setSelected(selected.includes(d) ? selected.filter((x) => x !== d) : [...selected, d].sort());
    else setSelected(selected.length === 1 && selected[0] === d ? [] : [d]);
  }

  async function change(body: Record<string, unknown>, okText: string) {
    setMsg({ ok: "", err: "" });
    try {
      await apply(
        (extra) => ssAvailApi.days({ ...body, ...extra }),
        (r) => {
          if (r.applied) setMsg({ ok: okText + (r.affected ? ` ${r.affected} appointment(s) handled (${r.onExisting}).` : ""), err: "" });
          void m.refetch();
          void day.refetch();
        },
      );
    } catch (e) {
      setMsg({ ok: "", err: errText(e, "The change could not be saved.") });
    }
  }

  return (
    <div className="fkss-calwrap">
      <Card
        title={
          <span className="fkss-calhead">
            <button type="button" aria-label="Previous month" onClick={() => setMonth(addMonth(data.month, -1))}>
              <ChevronLeft size={18} />
            </button>
            {monthName(data.month)}
            <button type="button" aria-label="Next month" onClick={() => setMonth(addMonth(data.month, 1))}>
              <ChevronRight size={18} />
            </button>
          </span>
        }
      >
        <div className="ss-cal fkss-cal">
          <div className="ss-cal__days" role="grid" aria-label="Dates">
            {SHORT.map((w) => (
              <span key={w} className="ss-cal__wd">
                {w}
              </span>
            ))}
            {Array.from({ length: lead }).map((_, i) => (
              <span key={`b${i}`} />
            ))}
            {data.days.map((d) => (
              <button
                key={d.date}
                type="button"
                className={`ss-cal__d fkss-cal__d is-${d.state}${selected.includes(d.date) ? " is-selected" : ""}${d.date === data.today ? " is-today" : ""}`}
                disabled={d.state === "past"}
                aria-pressed={selected.includes(d.date)}
                aria-label={`${longDay(d.date)}: ${d.state}${d.booked ? `, ${d.booked} booked` : ""}`}
                onClick={(e) => toggle(d.date, e)}
              >
                <span>{Number(d.date.slice(8))}</span>
                {d.booked > 0 && <small>{d.booked}</small>}
              </button>
            ))}
          </div>
          <ul className="ss-cal__legend fkss-legend">
            <li className="is-available">Available</li>
            <li className="is-selected">Selected</li>
            <li className="is-unavailable">Unavailable</li>
            <li className="is-full">Fully booked</li>
            <li className="is-blocked">Blocked</li>
          </ul>
          <label className="fksm-check fkss-multi">
            <input type="checkbox" checked={multi} onChange={(e) => setMulti(e.target.checked)} /> Select several dates
          </label>
          <p className="fksm-muted">Tap a date to see its time slots. With “Select several dates” (or Ctrl/⌘-click) you can pick many; Shift-click selects a range. Small numbers show booked appointments.</p>
        </div>
      </Card>
      <div className="fkss-calside">
        <Notice ok={msg.ok} err={msg.err} />
        {!selected.length && <SmEmpty icon={<CalendarDays size={22} />} title="Choose a date" text="Select one or more dates to see the time slots and the date actions." />}
        {selected.length > 1 && (
          <Card title={`${selected.length} dates selected`}>
            <p className="fksm-muted">{selected.map(longDay).join(" · ")}</p>
            {canManage && <BulkActions dates={selected} change={change} mode={settings.mode} />}
            <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" onClick={() => setSelected([])}>
              Clear selection
            </button>
          </Card>
        )}
        {one && day.error && <SmError message={day.error} onRetry={day.refetch} />}
        {one && day.data && <DayPanel d={day.data} canManage={canManage} change={change} mode={settings.mode} />}
        {canManage && selected.length > 0 && <CopyWeek from={selected[0]} change={async (to) => {
          setMsg({ ok: "", err: "" });
          try {
            await apply(
              (extra) => ssAvailApi.copyWeek({ from: selected[0], to, ...extra }),
              () => {
                setMsg({ ok: "Week copied.", err: "" });
                void m.refetch();
              },
            );
          } catch (e) {
            setMsg({ ok: "", err: errText(e, "The week could not be copied.") });
          }
        }} />}
      </div>
      {modal}
    </div>
  );
}

function PeriodsEditor({ value, onChange, disabled }: { value: Period[]; onChange: (p: Period[]) => void; disabled?: boolean }) {
  return (
    <div className="fkss-periods">
      {value.map((p, i) => (
        <div key={i} className="fkss-period">
          <input type="time" className="fksm-input" value={p.open} disabled={disabled} aria-label="Opens" onChange={(e) => onChange(value.map((x, j) => (j === i ? { ...x, open: e.target.value } : x)))} />
          <span>to</span>
          <input type="time" className="fksm-input" value={p.close} disabled={disabled} aria-label="Closes" onChange={(e) => onChange(value.map((x, j) => (j === i ? { ...x, close: e.target.value } : x)))} />
          {!disabled && (
            <button type="button" className="fksm-btn fksm-btn--danger-ghost fksm-btn--sm" aria-label="Remove period" onClick={() => onChange(value.filter((_, j) => j !== i))}>
              <Trash2 size={14} />
            </button>
          )}
        </div>
      ))}
      {!disabled && value.length < 6 && (
        <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" onClick={() => onChange([...value, value.length ? { open: value[value.length - 1].close, close: "17:00" } : { open: "09:00", close: "17:00" }])}>
          <Plus size={14} /> Add working period
        </button>
      )}
    </div>
  );
}

type Change = (body: Record<string, unknown>, okText: string) => Promise<void>;

function BulkActions({ dates, change, mode }: { dates: string[]; change: Change; mode: string }) {
  const [hours, setHours] = useState<Period[]>([{ open: "09:00", close: "17:00" }]);
  return (
    <div className="fksm-stack">
      <div className="fksm-row">
        <button type="button" className="fksm-btn fksm-btn--primary fksm-btn--sm" onClick={() => void change({ dates, action: "activate" }, "Selected dates activated.")}>
          <CheckCircle2 size={14} /> Activate selected dates
        </button>
        <button type="button" className="fksm-btn fksm-btn--danger fksm-btn--sm" onClick={() => void change({ dates, action: "deactivate" }, "Selected dates deactivated.")}>
          <XCircle size={14} /> Deactivate selected dates
        </button>
        <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" onClick={() => void change({ dates, action: "restore" }, "Default hours restored.")}>
          <RotateCcw size={14} /> Restore default hours
        </button>
      </div>
      <details>
        <summary>Set custom hours for these dates</summary>
        <PeriodsEditor value={hours} onChange={setHours} />
        <button type="button" className="fksm-btn fksm-btn--primary fksm-btn--sm" onClick={() => void change({ dates, action: "custom", periods: hours }, "Custom hours saved.")}>
          Save custom hours
        </button>
      </details>
      {mode === "manual" && <p className="fksm-muted">Manual mode: only activated dates can be booked.</p>}
    </div>
  );
}

function DayPanel({ d, canManage, change, mode }: { d: AdminDay; canManage: boolean; change: Change; mode: string }) {
  const [hours, setHours] = useState<Period[]>(d.periods ?? [{ open: "09:00", close: "17:00" }]);
  const [block, setBlock] = useState<Period>({ open: "12:00", close: "13:00" });
  const [newSlot, setNewSlot] = useState("");
  const [cap, setCap] = useState(String(d.override?.capacity ?? ""));
  useEffect(() => {
    setHours(d.periods ?? [{ open: "09:00", close: "17:00" }]);
    setCap(String(d.override?.capacity ?? ""));
  }, [d]);
  const one = { dates: [d.date] };
  const tone: Record<string, Tone> = { available: "blue", full: "purple", blocked: "red", unavailable: "gray", past: "gray" };
  return (
    <Card title={`Date actions — ${longDay(d.date)}`} action={<Pill tone={tone[d.state]}>{d.state === "full" ? "Fully booked" : d.state[0].toUpperCase() + d.state.slice(1)}</Pill>}>
      {canManage && (
        <div className="fkss-dayacts">
          {d.open ? (
            <button type="button" className="fkss-dayact fkss-dayact--red" onClick={() => void change({ ...one, action: "deactivate" }, "Date deactivated.")}>
              <XCircle size={18} /> <b>Deactivate this date</b> <small>Customers can no longer book it</small>
            </button>
          ) : (
            <button type="button" className="fkss-dayact" onClick={() => void change({ ...one, action: "activate" }, "Date activated.")}>
              <CheckCircle2 size={18} /> <b>Activate this date</b> <small>{mode === "manual" ? "Open it for booking" : "Back to the weekly hours"}</small>
            </button>
          )}
          <details className="fkss-dayact">
            <summary>
              <Clock size={18} /> <b>Set custom hours</b>
            </summary>
            <PeriodsEditor value={hours} onChange={setHours} />
            <div className="fksm-row">
              <button type="button" className="fksm-btn fksm-btn--primary fksm-btn--sm" onClick={() => void change({ ...one, action: "custom", periods: hours }, "Custom hours saved.")}>
                Save hours
              </button>
              {d.override && (
                <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" onClick={() => void change({ ...one, action: "restore" }, "Default hours restored.")}>
                  <RotateCcw size={14} /> Restore default hours
                </button>
              )}
            </div>
          </details>
          <details className="fkss-dayact">
            <summary>
              <Lock size={18} /> <b>Block specific hours</b>
            </summary>
            <div className="fkss-period">
              <input type="time" className="fksm-input" value={block.open} onChange={(e) => setBlock({ ...block, open: e.target.value })} aria-label="From" />
              <span>to</span>
              <input type="time" className="fksm-input" value={block.close} onChange={(e) => setBlock({ ...block, close: e.target.value })} aria-label="To" />
              <button type="button" className="fksm-btn fksm-btn--primary fksm-btn--sm" onClick={() => void change({ ...one, action: "block", open: block.open, close: block.close }, "Hours blocked.")}>
                Block
              </button>
            </div>
            {(d.override?.blocked ?? []).map((b: Period) => (
              <p key={b.open} className="fkss-blocked">
                Blocked {hhmm12(b.open)} – {hhmm12(b.close)}
                <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" onClick={() => void change({ ...one, action: "unblock", open: b.open, close: b.close }, "Hours unblocked.")}>
                  Unblock
                </button>
              </p>
            ))}
          </details>
          <details className="fkss-dayact">
            <summary>
              <UserRound size={18} /> <b>Appointment capacity</b> <small>{d.capacity} per time slot</small>
            </summary>
            <div className="fksm-row">
              <input type="number" min={1} max={100} className="fksm-input fkss-num" value={cap} placeholder="Default" onChange={(e) => setCap(e.target.value)} aria-label="Capacity per slot" />
              <button type="button" className="fksm-btn fksm-btn--primary fksm-btn--sm" onClick={() => void change({ ...one, action: "capacity", capacity: cap === "" ? null : Number(cap) }, "Capacity saved.")}>
                Save
              </button>
            </div>
          </details>
        </div>
      )}
      <h3 className="fkss-h3">Time slots</h3>
      {!d.slots.length && <p className="fksm-muted">No time slots on this date.</p>}
      <ul className="fkss-slots">
        {d.slots.map((x) => (
          <li key={x.time} className={x.disabled ? "is-off" : x.booked ? "is-booked" : ""}>
            <span>
              {hhmm12(x.time)} – {hhmm12(x.end)}
            </span>
            <span className="fksm-muted">{x.disabled ? "Deactivated" : x.booked ? `${x.booked}/${d.capacity} booked` : "Open"}</span>
            {canManage &&
              (x.disabled ? (
                <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" onClick={() => void change({ ...one, action: "enable_slots", times: [x.time] }, "Time slot activated.")}>
                  Activate
                </button>
              ) : (
                <button type="button" className="fksm-btn fksm-btn--danger-ghost fksm-btn--sm" onClick={() => void change({ ...one, action: "disable_slots", times: [x.time] }, "Time slot deactivated.")}>
                  Deactivate
                </button>
              ))}
          </li>
        ))}
      </ul>
      {canManage && (
        <div className="fksm-row">
          <input type="time" className="fksm-input" value={newSlot} onChange={(e) => setNewSlot(e.target.value)} aria-label="New time slot" />
          <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" disabled={!newSlot} onClick={() => void change({ ...one, action: "add_slot", times: [newSlot] }, "Time slot added.")}>
            <Plus size={14} /> Add time slot
          </button>
        </div>
      )}
      {d.bookings.length > 0 && (
        <>
          <h3 className="fkss-h3">Appointments on this date</h3>
          <ul className="fkss-mini">
            {d.bookings.map((b) => (
              <li key={b.id}>
                <span>
                  <b>{hhmm12(b.time)}</b> · {b.methodLabel}
                </span>
                <span>{b.caseId ? <Link to={`${BASE}/cases/${b.caseId}`}>{b.reference}</Link> : b.reference} — {b.customer}</span>
                <Pill tone={STATUS_TONE[b.status]}>{STATUS_LABEL[b.status]}</Pill>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

function CopyWeek({ from, change }: { from: string; change: (to: string[]) => Promise<void> }) {
  const [to, setTo] = useState("");
  return (
    <Card title="Copy availability to another week">
      <p className="fksm-muted">Copies the date changes of the week of {longDay(addDays(from, -new Date(`${from}T00:00:00Z`).getUTCDay()))} (activated or deactivated dates, custom hours, blocked hours and slots).</p>
      <div className="fksm-row">
        <input type="date" className="fksm-input" value={to} onChange={(e) => setTo(e.target.value)} aria-label="A date in the target week" />
        <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" disabled={!to} onClick={() => void change([to])}>
          <Copy size={14} /> Copy to that week
        </button>
      </div>
    </Card>
  );
}

/* ----------------------------------------------------------------- weekly */

function WeeklyTab({ settings, canManage, onSaved }: { settings: AvailSettings; canManage: boolean; onSaved: () => void }) {
  const { me } = useSsAdmin();
  const [week, setWeek] = useState<Period[][]>(() => WEEKDAYS.map((_, i) => settings.weekly.find((w) => w.day === i)?.periods ?? []));
  const [mode, setMode] = useState(settings.mode);
  const [tz, setTz] = useState(settings.timeZone);
  const [defaults, setDefaults] = useState<Period[]>(settings.defaultHours);
  const [msg, setMsg] = useState({ ok: "", err: "" });
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    setMsg({ ok: "", err: "" });
    try {
      await ssAvailApi.save({ weekly: week.map((periods, day) => ({ day, periods })), timeZone: tz, defaultHours: defaults, ...(mode !== settings.mode ? { mode } : {}) });
      setMsg({ ok: "Weekly availability saved.", err: "" });
      onSaved();
    } catch (e) {
      setMsg({ ok: "", err: errText(e, "Could not save.") });
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card title="Weekly availability">
      <div className="fksm-stack">
        <fieldset className="fkss-choices">
          <legend>Availability mode {me.superAdmin ? "" : "(Super Admin only)"}</legend>
          <label className="fksm-check">
            <input type="radio" checked={mode === "weekly"} disabled={!me.superAdmin || !canManage} onChange={() => setMode("weekly")} /> Recurring weekly availability, with manually blocked dates
          </label>
          <label className="fksm-check">
            <input type="radio" checked={mode === "manual"} disabled={!me.superAdmin || !canManage} onChange={() => setMode("manual")} /> Manually selected dates only — every other date is unavailable
          </label>
        </fieldset>
        <label className="fksm-field">
          <span>Time zone</span>
          <input className="fksm-input" value={tz} disabled={!canManage} onChange={(e) => setTz(e.target.value)} list="fkss-tz" />
          <datalist id="fkss-tz">
            {["America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "America/Port-au-Prince", "America/Santo_Domingo", "America/Toronto", "Europe/Paris", "Europe/London", "UTC"].map((z) => (
              <option key={z} value={z} />
            ))}
          </datalist>
        </label>
        <div className="fkss-week">
          {WEEKDAYS.map((name, i) => (
            <div key={name} className="fkss-week__day">
              <label className="fksm-check">
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={week[i].length > 0}
                  onChange={(e) => setWeek(week.map((p, j) => (j === i ? (e.target.checked ? [{ open: "09:00", close: "12:00" }, { open: "13:00", close: "17:00" }] : []) : p)))}
                />
                <b>{name}</b>
              </label>
              {week[i].length ? <PeriodsEditor value={week[i]} disabled={!canManage} onChange={(p) => setWeek(week.map((x, j) => (j === i ? p : x)))} /> : <span className="fksm-muted">Unavailable</span>}
            </div>
          ))}
        </div>
        <p className="fksm-muted">Use several working periods for a lunch break (for example 9:00–12:00 and 13:00–17:00).</p>
        {mode === "manual" && (
          <div>
            <h3 className="fkss-h3">Hours of an activated date with no weekly hours</h3>
            <PeriodsEditor value={defaults} onChange={setDefaults} disabled={!canManage} />
          </div>
        )}
        <Notice ok={msg.ok} err={msg.err} />
        {canManage && (
          <button type="button" className="fksm-btn fksm-btn--primary" disabled={busy} onClick={() => void save()}>
            <Save size={16} /> Save weekly availability
          </button>
        )}
      </div>
    </Card>
  );
}

/* ---------------------------------------------------------------- blocked */

function BlockedTab({ canManage }: { canManage: boolean }) {
  const [months, setMonths] = useState<AdminMonth[] | null>(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState({ ok: "", err: "" });
  const [range, setRange] = useState({ from: "", to: "" });
  const { modal, apply } = useDecision();
  async function load() {
    try {
      const first = await ssAvailApi.month("");
      const rest = await Promise.all([1, 2, 3, 4, 5].map((n) => ssAvailApi.month(addMonth(first.month, n))));
      setMonths([first, ...rest]);
    } catch (e) {
      setErr(errText(e, "Could not load the dates."));
    }
  }
  useEffect(() => {
    void load();
  }, []);
  async function change(body: Record<string, unknown>, okText: string) {
    setMsg({ ok: "", err: "" });
    try {
      await apply(
        (extra) => ssAvailApi.days({ ...body, ...extra }),
        () => {
          setMsg({ ok: okText, err: "" });
          void load();
        },
      );
    } catch (e) {
      setMsg({ ok: "", err: errText(e, "The change could not be saved.") });
    }
  }
  if (err) return <SmError message={err} onRetry={() => void load()} />;
  if (!months) return <SmLoading />;
  const rows = months.flatMap((m) => m.days.filter((d) => d.state !== "past" && d.override && (d.override.state === "closed" || (d.override.blocked ?? []).length || (d.override.disabledSlots ?? []).length)));
  return (
    <div className="fksm-stack">
      {canManage && (
        <Card title="Deactivate or activate a date range">
          <div className="fksm-row">
            <label className="fksm-field">
              <span>From</span>
              <input type="date" className="fksm-input" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} />
            </label>
            <label className="fksm-field">
              <span>To</span>
              <input type="date" className="fksm-input" value={range.to} min={range.from} onChange={(e) => setRange({ ...range, to: e.target.value })} />
            </label>
            <button type="button" className="fksm-btn fksm-btn--danger" disabled={!range.from || !range.to} onClick={() => void change({ ...range, action: "deactivate" }, "Date range deactivated.")}>
              Deactivate date range
            </button>
            <button type="button" className="fksm-btn fksm-btn--secondary" disabled={!range.from || !range.to} onClick={() => void change({ ...range, action: "activate" }, "Date range activated.")}>
              Activate date range
            </button>
          </div>
        </Card>
      )}
      <Notice ok={msg.ok} err={msg.err} />
      <Card title="Blocked dates and hours (next 6 months)">
        {!rows.length ? (
          <p className="fksm-muted">No blocked dates.</p>
        ) : (
          <ul className="fkss-mini">
            {rows.map((d) => (
              <li key={d.date}>
                <span>
                  <b>{longDay(d.date)}</b>
                </span>
                <span>
                  {d.override!.state === "closed" ? "Deactivated" : ""}
                  {(d.override!.blocked ?? []).map((b: Period) => ` Blocked ${hhmm12(b.open)}–${hhmm12(b.close)}`).join(",")}
                  {(d.override!.disabledSlots ?? []).length ? ` ${(d.override!.disabledSlots as string[]).length} slot(s) off` : ""}
                </span>
                {d.booked > 0 && <Pill tone="amber">{d.booked} appointment(s)</Pill>}
                {canManage && (
                  <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" onClick={() => void change({ dates: [d.date], action: d.override!.state === "closed" ? "activate" : "restore" }, "Date restored.")}>
                    {d.override!.state === "closed" ? "Reactivate" : "Restore"}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
      {modal}
    </div>
  );
}

/* --------------------------------------------------------------- closures */

function ClosureTab({ settings, canManage, onSaved }: { settings: AvailSettings; canManage: boolean; onSaved: () => void }) {
  const [mode, setMode] = useState(settings.closure.mode || "paused");
  const [message, setMessage] = useState(settings.closure.message ?? "");
  const [reopen, setReopen] = useState(settings.closure.reopenAt ? settings.closure.reopenAt.slice(0, 10) : "");
  const [msg, setMsg] = useState({ ok: "", err: "" });
  const active = Boolean(settings.closure.mode);
  async function run(body: { mode: string; message?: string; reopenAt?: string | null }, ok: string) {
    setMsg({ ok: "", err: "" });
    try {
      await ssAvailApi.closure(body);
      setMsg({ ok, err: "" });
      onSaved();
    } catch (e) {
      setMsg({ ok: "", err: errText(e, "Could not save.") });
    }
  }
  return (
    <Card title="Time off, holidays and temporary closures">
      <div className="fksm-stack">
        <p className="fksm-muted">A closure refuses new bookings on every date. Existing appointments stay — to move or cancel them, deactivate their dates in the Calendar.</p>
        <label className="fksm-field">
          <span>Type</span>
          <select className="fksm-select" value={mode} disabled={!canManage} onChange={(e) => setMode(e.target.value)}>
            {CLOSURES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label className="fksm-field">
          <span>Public message</span>
          <input className="fksm-input" maxLength={500} value={message} disabled={!canManage} onChange={(e) => setMessage(e.target.value)} placeholder="e.g. Our team is on holiday. We will be back on January 5." />
        </label>
        <label className="fksm-field">
          <span>Reopening date (optional)</span>
          <input type="date" className="fksm-input" value={reopen} disabled={!canManage} onChange={(e) => setReopen(e.target.value)} />
        </label>
        <Notice ok={msg.ok} err={msg.err} />
        {canManage && (
          <div className="fksm-row">
            <button type="button" className="fksm-btn fksm-btn--danger" onClick={() => void run({ mode, message, reopenAt: reopen ? new Date(`${reopen}T00:00:00`).toISOString() : null }, active ? "Closure updated." : "Bookings closed.")}>
              <Lock size={16} /> {active ? "Update closure" : "Close new bookings"}
            </button>
            {active && (
              <button type="button" className="fksm-btn fksm-btn--success" onClick={() => void run({ mode: "" }, "Bookings resumed.")}>
                <CheckCircle2 size={16} /> Resume bookings
              </button>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}

/* --------------------------------------------------------------- settings */

function SettingsTab({ settings, methods, canManage, onSaved }: { settings: AvailSettings; methods: { value: string; label: string }[]; canManage: boolean; onSaved: () => void }) {
  const [f, setF] = useState(settings);
  const [msg, setMsg] = useState({ ok: "", err: "" });
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof AvailSettings>(k: K, v: AvailSettings[K]) => setF((x) => ({ ...x, [k]: v }));
  const num = (k: keyof AvailSettings, label: string, suffix: string, min: number, max: number, scale = 1) => (
    <label className="fksm-field">
      <span>{label}</span>
      <span className="fkss-numrow">
        <input type="number" className="fksm-input fkss-num" min={min} max={max} disabled={!canManage} value={Math.round(Number(f[k]) / scale)} onChange={(e) => set(k, (Number(e.target.value) * scale) as never)} />
        {suffix}
      </span>
    </label>
  );
  async function save() {
    setBusy(true);
    setMsg({ ok: "", err: "" });
    try {
      const { closure: _c, mode: _m, weekly: _w, defaultHours: _d, timeZone: _t, ...rest } = f;
      await ssAvailApi.save(rest);
      setMsg({ ok: "Booking settings saved.", err: "" });
      onSaved();
    } catch (e) {
      setMsg({ ok: "", err: errText(e, "Could not save.") });
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card title="Booking settings">
      <div className="fksm-stack">
        <label className="fksm-check fkss-toggle">
          <input type="checkbox" checked={f.enabled} disabled={!canManage} onChange={(e) => set("enabled", e.target.checked)} /> <b>Online booking is on</b> — customers can choose available times on the public page
        </label>
        <div className="fkss-grid3">
          {num("slotMinutes", "Appointment duration", "minutes", 10, 480)}
          {num("bufferMinutes", "Buffer between appointments", "minutes", 0, 240)}
          {num("capacity", "Appointments per time slot", "", 1, 100)}
          {num("maxPerDay", "Maximum appointments per day (0 = no limit)", "", 0, 500)}
          {num("minNoticeMinutes", "Minimum advance notice", "hours", 0, 720, 60)}
          {num("maxAdvanceDays", "Maximum advance booking", "days", 1, 365)}
          {num("holdMinutes", "Hold a chosen time while the form is completed", "minutes", 2, 30)}
          {num("cancelHours", "Customers can cancel up to", "hours before", 0, 336)}
          {num("rescheduleHours", "Customers can reschedule up to", "hours before", 0, 336)}
        </div>
        <label className="fksm-check">
          <input type="checkbox" checked={f.autoConfirm} disabled={!canManage} onChange={(e) => set("autoConfirm", e.target.checked)} /> Confirm appointments automatically (otherwise a team member confirms each one)
        </label>
        <fieldset className="fkss-choices">
          <legend>Appointment methods offered</legend>
          {methods.map((m) => (
            <label key={m.value} className="fksm-check">
              <input type="checkbox" disabled={!canManage} checked={f.methods.includes(m.value)} onChange={(e) => set("methods", e.target.checked ? [...f.methods, m.value] : f.methods.filter((x) => x !== m.value))} /> {m.label}
            </label>
          ))}
        </fieldset>
        <fieldset className="fkss-choices">
          <legend>Reminders to the customer</legend>
          {[
            [1440, "24 hours before"],
            [60, "1 hour before"],
          ].map(([v, l]) => (
            <label key={v} className="fksm-check">
              <input type="checkbox" disabled={!canManage} checked={f.reminders.includes(Number(v))} onChange={(e) => set("reminders", e.target.checked ? [...f.reminders, Number(v)] : f.reminders.filter((x) => x !== Number(v)))} /> {l}
            </label>
          ))}
        </fieldset>
        <label className="fksm-field">
          <span>Approved phone number (shown on confirmed phone appointments)</span>
          <input className="fksm-input" maxLength={300} disabled={!canManage} value={f.phone} onChange={(e) => set("phone", e.target.value)} />
        </label>
        <label className="fksm-field">
          <span>Location for in-person appointments (shown once confirmed)</span>
          <input className="fksm-input" maxLength={300} disabled={!canManage} value={f.location} onChange={(e) => set("location", e.target.value)} />
        </label>
        <label className="fksm-field">
          <span>Instructions for confirmed appointments</span>
          <textarea className="fksm-input" rows={3} maxLength={1000} disabled={!canManage} value={f.instructions} onChange={(e) => set("instructions", e.target.value)} />
        </label>
        <Notice ok={msg.ok} err={msg.err} />
        {canManage && (
          <button type="button" className="fksm-btn fksm-btn--primary" disabled={busy} onClick={() => void save()}>
            <Save size={16} /> Save booking settings
          </button>
        )}
      </div>
    </Card>
  );
}

/* ============================================================ appointments */

export function SsAppointmentsPage() {
  const [q, setQ] = useState<{ scope: string; status: string; flagged: string; mine: string }>({ scope: "upcoming", status: "", flagged: "", mine: "" });
  const list = useAdminQuery(() => ssAvailApi.appointments(q), [q.scope, q.status, q.flagged, q.mine]);
  const s = useAdminQuery(() => ssAvailApi.settings(), []);
  const staff = useAdminQuery(() => ssDeskApi.options().then((o) => o.staff).catch(() => []), []);
  const [open, setOpen] = useState<string>("");
  const byDate = useMemo(() => {
    const out = new Map<string, AdminAppointment[]>();
    for (const a of list.data?.items ?? []) out.set(a.date, [...(out.get(a.date) ?? []), a]);
    return [...out.entries()];
  }, [list.data]);
  if (list.error) return <SmError message={list.error} onRetry={list.refetch} />;
  const st = list.data?.stats;
  return (
    <div className="fksm-stack">
      <header className="fkss-pagehead">
        <CalendarCheck2 size={30} aria-hidden="true" />
        <div>
          <h2>Appointments</h2>
          <p className="fksm-muted">Every appointment booked online or scheduled by the team{list.data ? ` · times in ${list.data.timeZone}` : ""}.</p>
        </div>
        <Link to={`${BASE}/availability`} className="fksm-btn fksm-btn--secondary">
          <CalendarDays size={16} aria-hidden="true" /> Availability &amp; Schedule
        </Link>
      </header>
      {st && (
        <div className="fkss-stats">
          <button type="button" className="fkss-stat fkss-stat--blue" onClick={() => setQ({ ...q, scope: "upcoming", status: "", flagged: "" })}>
            <b>{st.today}</b>
            <span>Today's appointments</span>
          </button>
          <button type="button" className="fkss-stat fkss-stat--teal" onClick={() => setQ({ ...q, scope: "upcoming", status: "", flagged: "" })}>
            <b>{st.upcoming}</b>
            <span>Upcoming</span>
          </button>
          <button type="button" className="fkss-stat fkss-stat--amber" onClick={() => setQ({ ...q, status: "pending", flagged: "" })}>
            <b>{st.pending}</b>
            <span>Waiting for confirmation</span>
          </button>
          <button type="button" className="fkss-stat fkss-stat--red" onClick={() => setQ({ ...q, flagged: "1", status: "" })}>
            <b>{st.flagged}</b>
            <span>Need a new time</span>
          </button>
        </div>
      )}
      <div className="fksm-row">
        <select className="fksm-select" value={q.scope} onChange={(e) => setQ({ ...q, scope: e.target.value })} aria-label="Period">
          <option value="upcoming">Upcoming</option>
          <option value="past">Past 90 days</option>
        </select>
        <select className="fksm-select" value={q.status} onChange={(e) => setQ({ ...q, status: e.target.value })} aria-label="Status">
          <option value="">All statuses</option>
          {Object.entries(STATUS_LABEL).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <label className="fksm-check">
          <input type="checkbox" checked={q.mine === "1"} onChange={(e) => setQ({ ...q, mine: e.target.checked ? "1" : "" })} /> Assigned to me
        </label>
        {q.flagged && (
          <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" onClick={() => setQ({ ...q, flagged: "" })}>
            Show all
          </button>
        )}
      </div>
      {list.loading && !list.data && <SmLoading />}
      {list.data && !list.data.items.length && <SmEmpty icon={<CalendarDays size={22} />} title="No appointments" text="Appointments booked by customers or scheduled by the team appear here." />}
      {byDate.map(([date, items]) => (
        <Card key={date} title={longDay(date)}>
          <ul className="fkss-appts">
            {items.map((a) => (
              <li key={a.id}>
                <button type="button" className="fkss-appts__row" aria-expanded={open === a.id} onClick={() => setOpen(open === a.id ? "" : a.id)}>
                  <b>{hhmm12(a.time)}</b>
                  <span>{a.methodLabel}</span>
                  <span>
                    {a.reference} — {a.customer}
                  </span>
                  <span className="fksm-muted">{a.staffName || "Unassigned"}</span>
                  <Pill tone={STATUS_TONE[a.status]}>{STATUS_LABEL[a.status]}</Pill>
                  {a.needsReschedule && <Pill tone="red">Needs new time</Pill>}
                </button>
                {open === a.id && <AppointmentActions a={a} methods={s.data?.methods ?? []} canAct={Boolean(s.data?.canCoordinate)} staff={staff.data ?? []} onDone={() => void list.refetch()} />}
              </li>
            ))}
          </ul>
        </Card>
      ))}
    </div>
  );
}

function AppointmentActions({ a, methods, canAct, staff, onDone }: { a: AdminAppointment; methods: { value: string; label: string }[]; canAct: boolean; staff: { id: string; name: string }[]; onDone: () => void }) {
  const [mode, setMode] = useState<"" | "move" | "cancel">("");
  const [picked, setPicked] = useState<{ date: string; time: string; method: string } | null>(null);
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState({ ok: "", err: "" });
  const [busy, setBusy] = useState(false);
  const live = a.status === "pending" || a.status === "confirmed";
  const started = new Date(a.startsAt).getTime() <= Date.now();
  async function act(action: string, data: Record<string, unknown> = {}, ok = "Saved.") {
    setBusy(true);
    setMsg({ ok: "", err: "" });
    try {
      await ssAvailApi.act(a.id, action, data);
      setMsg({ ok, err: "" });
      setMode("");
      onDone();
    } catch (e) {
      setMsg({ ok: "", err: errText(e, "That did not work.") });
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="fkss-appts__panel">
      <p>
        <b>{a.when}</b> · {a.methodLabel}
        {a.location ? ` · ${a.location}` : ""}
        {a.caseId && (
          <>
            {" "}
            · <Link to={`${BASE}/cases/${a.caseId}`}>Open request {a.reference}</Link>
          </>
        )}
      </p>
      {a.cancelReason && <p className="fksm-muted">Cancellation reason: {a.cancelReason}</p>}
      <Notice ok={msg.ok} err={msg.err} />
      {canAct && live && (
        <div className="fksm-row">
          {a.status === "pending" && (
            <button type="button" className="fksm-btn fksm-btn--primary fksm-btn--sm" disabled={busy} onClick={() => void act("confirm", {}, "Appointment confirmed. The customer was notified.")}>
              <CheckCircle2 size={14} /> Confirm
            </button>
          )}
          <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" onClick={() => setMode(mode === "move" ? "" : "move")}>
            <CalendarDays size={14} /> Reschedule
          </button>
          <button type="button" className="fksm-btn fksm-btn--danger-ghost fksm-btn--sm" onClick={() => setMode(mode === "cancel" ? "" : "cancel")}>
            <XCircle size={14} /> Cancel
          </button>
          {started && (
            <>
              <button type="button" className="fksm-btn fksm-btn--success fksm-btn--sm" disabled={busy} onClick={() => void act("complete", {}, "Marked as completed.")}>
                Completed
              </button>
              <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" disabled={busy} onClick={() => void act("no_show", {}, "Marked as no-show.")}>
                No-show
              </button>
            </>
          )}
          <select className="fksm-select" value={a.staffId ?? ""} disabled={busy} aria-label="Assigned team member" onChange={(e) => void act("assign", { staffId: e.target.value || null }, "Assignment saved.")}>
            <option value="">Unassigned</option>
            {staff.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      )}
      {mode === "move" && (
        <div className="ss ss--embed">
          <BookingPicker methods={methods} mode="pick" picked={picked} onPick={setPicked} start={a.date.slice(0, 7)} />
          <button type="button" className="fksm-btn fksm-btn--primary fksm-btn--sm" disabled={!picked || busy} onClick={() => picked && void act("reschedule", picked, "Appointment moved. The customer was notified.")}>
            Move appointment
          </button>
        </div>
      )}
      {mode === "cancel" && (
        <div className="fksm-row">
          <input className="fksm-input" maxLength={300} placeholder="Reason sent to the customer" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Cancellation reason" />
          <button type="button" className="fksm-btn fksm-btn--danger fksm-btn--sm" disabled={busy || reason.trim().length < 3} onClick={() => void act("cancel", { reason }, "Appointment cancelled. The customer was notified.")}>
            Cancel appointment
          </button>
        </div>
      )}
      {a.history.length > 0 && (
        <details>
          <summary>History</summary>
          <ul className="fkss-mini">
            {a.history.map((h, i) => (
              <li key={i}>
                <span>{h.action.replace(/_/g, " ")}</span>
                <span>{h.byName}</span>
                <span className="fksm-muted">
                  {formatDateTime(h.at)}
                  {h.note ? ` · ${h.note}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/* ========================================================== case panel */

/** Appointment of one request: shows it, or lets the team schedule one with the same rules as customers. */
export function SsCaseAppointment({ c, onChange }: { c: Record<string, any>; onChange: () => void }) {
  const { perms } = useSsAdmin();
  const s = useAdminQuery(() => ssAvailApi.settings(), []);
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<{ date: string; time: string; method: string } | null>(null);
  const [msg, setMsg] = useState({ ok: "", err: "" });
  const [busy, setBusy] = useState(false);
  const a = c.appointment as AdminAppointment | null;
  const canAct = perms.appointments || perms.availability;
  if (c.status === "draft") return null;
  const live = a && (a.status === "pending" || a.status === "confirmed");
  return (
    <Card title="Appointment" icon={<CalendarCheck2 size={18} aria-hidden="true" />}>
      {a ? (
        <div className="fksm-stack">
          <p>
            <b>{a.when}</b>
            <br />
            {a.methodLabel}
          </p>
          <div className="fksm-row">
            <Pill tone={STATUS_TONE[a.status]}>{STATUS_LABEL[a.status]}</Pill>
            {a.needsReschedule && <Pill tone="red">Needs new time</Pill>}
          </div>
          <Link to={`${BASE}/appointments`} className="fksm-btn fksm-btn--secondary fksm-btn--sm">
            Manage in Appointments
          </Link>
        </div>
      ) : (
        <p className="fksm-muted">No appointment.</p>
      )}
      {canAct && s.data?.settings.enabled && !live && (
        <>
          {!open ? (
            <button type="button" className="fksm-btn fksm-btn--primary fksm-btn--sm" onClick={() => setOpen(true)}>
              <CalendarDays size={14} /> Schedule appointment
            </button>
          ) : (
            <div className="ss ss--embed">
              <BookingPicker methods={s.data.methods} mode="pick" picked={picked} onPick={setPicked} />
              <Notice ok={msg.ok} err={msg.err} />
              <button
                type="button"
                className="fksm-btn fksm-btn--primary fksm-btn--sm"
                disabled={!picked || busy}
                onClick={async () => {
                  if (!picked) return;
                  setBusy(true);
                  setMsg({ ok: "", err: "" });
                  try {
                    await ssAvailApi.bookForCase(String(c.id), picked);
                    setOpen(false);
                    onChange();
                  } catch (e) {
                    setMsg({ ok: "", err: errText(e, "The appointment could not be scheduled.") });
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Confirm appointment
              </button>
            </div>
          )}
        </>
      )}
      {canAct && s.data && !s.data.settings.enabled && <p className="fksm-muted">Turn on online booking in Availability &amp; Schedule to schedule appointments here.</p>}
    </Card>
  );
}
