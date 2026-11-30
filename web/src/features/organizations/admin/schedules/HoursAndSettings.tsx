/** Opening hours (per location and kind), temporary closures / special hours, and settings. */

import { useEffect, useMemo, useState } from "react";
import { CalendarX, Clock, ImagePlus, Loader2, Plus, Save, Trash2 } from "lucide-react";

import { DAY_NAMES, dateIn, dayText } from "../../schedules/scheduleFormat";
import { schedulesApi, type DayHours, type DayMode, type HoursPayload, type Options, type ScheduleSettings, type ServiceSummary } from "../../schedules/schedulesApi";
import { errorMessage } from "../../ui/orgUi";
import { Modal, Switch } from "./scheduleAdminParts";

const EXC_LABEL: Record<string, string> = {
  holiday: "Public holiday",
  special_event: "Special event",
  emergency: "Emergency closure",
  maintenance: "Maintenance",
  weather: "Weather-related closure",
  vacation: "Vacation period",
  special_hours: "Special opening hours",
};

function emptyWeek(): DayHours[] {
  return [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, mode: "closed" as DayMode, periods: [] }));
}

export function OpeningHoursTab({ organizationId, options }: { organizationId: string; options: Options }) {
  const [branch, setBranch] = useState<string>(options.scopeAll ? "" : options.branches[0]?.id ?? "");
  const [kind, setKind] = useState(options.settings.primaryHoursKind || "visiting");
  const [season, setSeason] = useState<{ from: string; to: string }>({ from: "", to: "" });
  const [data, setData] = useState<HoursPayload | null>(null);
  const [week, setWeek] = useState<DayHours[]>(emptyWeek());
  const [label, setLabel] = useState("");
  const [published, setPublished] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [closure, setClosure] = useState(false);
  const [tick, setTick] = useState(0);
  const can = options.can.hours;

  useEffect(() => {
    const c = new AbortController();
    schedulesApi
      .hours(organizationId, { branch: branch || undefined }, c.signal)
      .then((d) => !c.signal.aborted && setData(d))
      .catch((e) => !c.signal.aborted && setMsg({ tone: "error", text: errorMessage(e, "Opening hours could not be loaded.") }));
    return () => c.abort();
  }, [organizationId, branch, tick]);

  const current = useMemo(() => data?.hours.find((h) => (h.branchId ?? "") === branch && h.kind === kind && h.seasonFrom === season.from) ?? null, [data, branch, kind, season.from]);
  useEffect(() => {
    setWeek(current ? emptyWeek().map((d) => current.days.find((x) => x.day === d.day) ?? d) : emptyWeek());
    setLabel(current?.label ?? "");
    setPublished(current?.published ?? true);
  }, [current]);

  const setDay = (day: number, patch: Partial<DayHours>) => setWeek((w) => w.map((d) => (d.day === day ? { ...d, ...patch } : d)));
  const order = options.settings.weekStart === 1 ? [1, 2, 3, 4, 5, 6, 0] : [0, 1, 2, 3, 4, 5, 6];

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      await schedulesApi.saveHours(organizationId, { branchId: branch || null, kind, label, seasonFrom: season.from, seasonTo: season.to, published, days: week });
      setMsg({ tone: "ok", text: "Opening hours saved. Public pages show them right away." });
      setTick((x) => x + 1);
    } catch (e) {
      setMsg({ tone: "error", text: errorMessage(e, "Could not save the opening hours.") });
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (!current || !window.confirm("Delete these opening hours? Public pages will show “Hours Not Available” if nothing else is set.")) return;
    await schedulesApi.deleteHours(organizationId, current.id).catch((e) => setMsg({ tone: "error", text: errorMessage(e, "Could not delete.") }));
    setTick((x) => x + 1);
  }
  function copyMonday() {
    const mon = week.find((d) => d.day === 1);
    if (!mon) return;
    setWeek((w) => w.map((d) => (d.day >= 2 && d.day <= 5 ? { ...d, mode: mon.mode, periods: mon.periods.map((p) => ({ ...p })) } : d)));
  }

  return (
    <div className="fsa-two">
      <section className="fsa-card">
        <header className="fsa-card__head">
          <h2>
            <Clock aria-hidden="true" /> Opening Hours
          </h2>
          <p className="fsa-muted">Opening hours are separate from services. The public status (Open Now, Closed…) is calculated from them automatically.</p>
        </header>
        <div className="fsa-toolbar">
          <label>
            <span>Location</span>
            <select value={branch} onChange={(e) => setBranch(e.target.value)}>
              {options.scopeAll && <option value="">Whole organization</option>}
              {options.branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Hours</span>
            <select value={kind} onChange={(e) => setKind(e.target.value)}>
              {options.hoursKinds.map((k) => (
                <option key={k.key} value={k.key}>
                  {k.label}
                  {k.key === options.settings.primaryHoursKind ? " (public status)" : ""}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Season (optional)</span>
            <span className="fsa-inline">
              <input placeholder="MM-DD" value={season.from} maxLength={5} onChange={(e) => setSeason({ ...season, from: e.target.value })} style={{ width: 76 }} />–
              <input placeholder="MM-DD" value={season.to} maxLength={5} onChange={(e) => setSeason({ ...season, to: e.target.value })} style={{ width: 76 }} />
            </span>
          </label>
        </div>
        {msg && <p className={msg.tone === "ok" ? "fsa-ok" : "fsa-alert"}>{msg.text}</p>}
        <div className="fsa-hours">
          {order.map((dow) => {
            const d = week.find((x) => x.day === dow)!;
            return (
              <div key={dow} className="fsa-hours__row">
                <strong>{DAY_NAMES[dow]}</strong>
                <select value={d.mode} disabled={!can} onChange={(e) => setDay(dow, { mode: e.target.value as DayMode, periods: e.target.value === "open" && !d.periods.length ? [{ open: "08:00", close: "17:00" }] : d.periods })}>
                  <option value="open">Open</option>
                  <option value="closed">Closed</option>
                  <option value="24h">Open 24 hours</option>
                  <option value="appointment">By appointment only</option>
                </select>
                <div className="fsa-hours__periods">
                  {(d.mode === "open" || d.mode === "appointment") &&
                    d.periods.map((p, i) => (
                      <span key={i} className="fsa-period">
                        <input type="time" value={p.open} disabled={!can} onChange={(e) => setDay(dow, { periods: d.periods.map((x, j) => (j === i ? { ...x, open: e.target.value } : x)) })} aria-label="Opens" />
                        –
                        <input type="time" value={p.close} disabled={!can} onChange={(e) => setDay(dow, { periods: d.periods.map((x, j) => (j === i ? { ...x, close: e.target.value } : x)) })} aria-label="Closes" />
                        {can && (
                          <button type="button" className="fsa-iconbtn" aria-label="Remove period" onClick={() => setDay(dow, { periods: d.periods.filter((_, j) => j !== i) })}>
                            <Trash2 aria-hidden="true" />
                          </button>
                        )}
                      </span>
                    ))}
                  {can && (d.mode === "open" || d.mode === "appointment") && d.periods.length < 6 && (
                    <button type="button" className="fsa-link" onClick={() => setDay(dow, { periods: [...d.periods, { open: d.periods.at(-1)?.close ?? "13:00", close: "17:00" }] })}>
                      <Plus aria-hidden="true" /> {d.periods.length ? "Add period (e.g. after lunch)" : "Add hours"}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        {can && (
          <div className="fsa-actions">
            <label className="fsa-field">
              <span>Label shown to visitors</span>
              <input value={label} maxLength={60} placeholder={options.wording.hoursTitle} onChange={(e) => setLabel(e.target.value)} />
            </label>
            <label className="fsa-check">
              <input type="checkbox" checked={published} onChange={(e) => setPublished(e.target.checked)} /> Show on public pages
            </label>
            <button type="button" className="fsa-btn fsa-btn--ghost" onClick={copyMonday}>
              Copy Monday to Tue–Fri
            </button>
            {current && (
              <button type="button" className="fsa-btn fsa-btn--ghost" onClick={() => void remove()}>
                <Trash2 aria-hidden="true" /> Delete
              </button>
            )}
            <button type="button" className="fsa-btn fsa-btn--primary" disabled={busy} onClick={() => void save()}>
              {busy ? <Loader2 className="fsa-spin" aria-hidden="true" /> : <Save aria-hidden="true" />} Save hours
            </button>
          </div>
        )}
        {data && data.hours.length > 0 && (
          <details className="fsa-saved">
            <summary>All saved opening hours ({data.hours.length})</summary>
            <ul>
              {data.hours.map((h) => (
                <li key={h.id}>
                  <strong>{options.branches.find((b) => b.id === h.branchId)?.name ?? "Whole organization"}</strong> · {options.hoursKinds.find((k) => k.key === h.kind)?.label ?? h.kind}
                  {h.seasonFrom && ` · ${h.seasonFrom} to ${h.seasonTo}`}
                  {!h.published && " · hidden"}
                  <small>{h.days.filter((d) => d.mode !== "closed").map((d) => `${DAY_NAMES[d.day].slice(0, 3)} ${dayText(d, options.settings.timeFormat)}`).join(" · ") || "Closed every day"}</small>
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <section className="fsa-card" id="closures">
        <header className="fsa-card__head">
          <h2>
            <CalendarX aria-hidden="true" /> Temporary Closures &amp; Special Hours
          </h2>
          {options.can.closures && (
            <button type="button" className="fsa-btn fsa-btn--gold" onClick={() => setClosure(true)}>
              <Plus aria-hidden="true" /> Add
            </button>
          )}
        </header>
        <p className="fsa-muted">Closures override the regular hours and end automatically. Nothing is deleted: services, members and history stay as they are.</p>
        <ul className="fsa-exc">
          {(data?.exceptions ?? []).map((e) => (
            <li key={e.id} className={e.active ? "is-active" : ""}>
              <div>
                <strong>{e.title}</strong>
                <span>
                  {EXC_LABEL[e.type] ?? e.type} · {options.branches.find((b) => b.id === e.branchId)?.name ?? "All locations"}
                </span>
                <span>
                  {dateIn(e.startsAt, data!.timeZone, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} → {dateIn(e.endsAt, data!.timeZone, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
                </span>
                {!e.closed && <span>Special hours: {e.periods.map((p) => `${p.open}–${p.close}`).join(", ")}</span>}
                {e.publicNote && <em>{e.publicNote}</em>}
              </div>
              {e.active && <span className="fsa-pill fsa-pill--paused">In effect</span>}
              {options.can.closures && new Date(e.endsAt).getTime() > Date.now() && (
                <button type="button" className="fsa-btn fsa-btn--sm fsa-btn--ghost" onClick={() => void schedulesApi.endException(organizationId, e.id).then(() => setTick((x) => x + 1))}>
                  {e.active ? "End now" : "Remove"}
                </button>
              )}
            </li>
          ))}
          {data && !data.exceptions.length && <li className="fsa-muted">No closures or special hours.</li>}
        </ul>
      </section>

      {closure && (
        <ClosureDialog
          organizationId={organizationId}
          options={options}
          onClose={() => setClosure(false)}
          onSaved={() => {
            setClosure(false);
            setTick((x) => x + 1);
          }}
        />
      )}
    </div>
  );
}

function ClosureDialog({ organizationId, options, onClose, onSaved }: { organizationId: string; options: Options; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ type: "holiday", branchId: options.scopeAll ? "" : options.branches[0]?.id ?? "", title: "", publicNote: "", startDate: options.today, startTime: "", endDate: options.today, endTime: "", announce: false, open: "09:00", close: "12:00" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const special = f.type === "special_hours";
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      await schedulesApi.createException(organizationId, {
        type: f.type,
        branchId: f.branchId || null,
        title: f.title,
        publicNote: f.publicNote,
        startDate: f.startDate,
        startTime: f.startTime || undefined,
        endDate: f.endDate,
        endTime: f.endTime || undefined,
        announce: f.announce,
        periods: special ? [{ open: f.open, close: f.close }] : [],
      });
      onSaved();
    } catch (x) {
      setErr(errorMessage(x, "Could not save."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Temporary closure or special hours" onClose={onClose}>
      <form className="fsa-grid" onSubmit={(e) => void save(e)}>
        {err && <p className="fsa-alert fsa-span2">{err}</p>}
        <label className="fsa-field">
          <span>Type</span>
          <select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>
            {options.exceptionTypes.map((t) => (
              <option key={t} value={t}>
                {EXC_LABEL[t] ?? t}
              </option>
            ))}
          </select>
        </label>
        <label className="fsa-field">
          <span>Location</span>
          <select value={f.branchId} onChange={(e) => setF({ ...f, branchId: e.target.value })}>
            {options.scopeAll && <option value="">All locations</option>}
            {options.branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
        <label className="fsa-field fsa-span2">
          <span>Title *</span>
          <input required maxLength={120} value={f.title} placeholder="e.g. Christmas Day" onChange={(e) => setF({ ...f, title: e.target.value })} />
        </label>
        <label className="fsa-field">
          <span>From</span>
          <input type="date" required value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} />
        </label>
        <label className="fsa-field">
          <span>Time (optional)</span>
          <input type="time" value={f.startTime} onChange={(e) => setF({ ...f, startTime: e.target.value })} />
        </label>
        <label className="fsa-field">
          <span>Until (inclusive)</span>
          <input type="date" required value={f.endDate} min={f.startDate} onChange={(e) => setF({ ...f, endDate: e.target.value })} />
        </label>
        <label className="fsa-field">
          <span>Time (optional)</span>
          <input type="time" value={f.endTime} onChange={(e) => setF({ ...f, endTime: e.target.value })} />
        </label>
        {special && (
          <label className="fsa-field fsa-span2">
            <span>Open on those days</span>
            <span className="fsa-inline">
              <input type="time" value={f.open} onChange={(e) => setF({ ...f, open: e.target.value })} /> – <input type="time" value={f.close} onChange={(e) => setF({ ...f, close: e.target.value })} />
            </span>
          </label>
        )}
        <label className="fsa-field fsa-span2">
          <span>Public explanation</span>
          <textarea rows={2} maxLength={500} value={f.publicNote} onChange={(e) => setF({ ...f, publicNote: e.target.value })} />
        </label>
        <label className="fsa-check fsa-span2">
          <input type="checkbox" checked={f.announce} onChange={(e) => setF({ ...f, announce: e.target.checked })} /> Notify members
        </label>
        <div className="fsa-actions fsa-span2">
          <button type="button" className="fsa-btn fsa-btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="fsa-btn fsa-btn--gold" disabled={busy}>
            {busy && <Loader2 className="fsa-spin" aria-hidden="true" />} Save
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function ScheduleSettingsTab({ organizationId, options, onSaved }: { organizationId: string; options: Options; onSaved: () => void }) {
  const [s, setS] = useState<ScheduleSettings | null>(null);
  const [services, setServices] = useState<ServiceSummary[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  useEffect(() => {
    const c = new AbortController();
    schedulesApi.settings(organizationId, c.signal).then((x) => !c.signal.aborted && setS(x)).catch(() => undefined);
    schedulesApi.services(organizationId, { status: "published" }, c.signal).then((x) => !c.signal.aborted && setServices(x.items)).catch(() => undefined);
    return () => c.abort();
  }, [organizationId]);
  if (!s) return <div className="fsa-card"><p className="fsa-loading"><Loader2 className="fsa-spin" aria-hidden="true" /> Loading…</p></div>;
  const ro = !s.canEdit;
  const set = <K extends keyof ScheduleSettings>(k: K, v: ScheduleSettings[K]) => setS({ ...s, [k]: v });
  const sec = s.section;
  const setSec = (patch: Partial<ScheduleSettings["section"]>) => setS({ ...s, section: { ...sec, ...patch } });
  const num = (k: keyof ScheduleSettings, label: string, max = 240) => (
    <label className="fsa-field">
      <span>{label}</span>
      <input type="number" min={0} max={max} value={Number(s[k])} disabled={ro} onChange={(e) => set(k, Number(e.target.value) as never)} />
    </label>
  );
  const toggle = (k: keyof ScheduleSettings, label: string) => (
    <div className="fsa-toggle">
      <Switch on={Boolean(s[k])} disabled={ro} label={label} onChange={(v) => set(k, v as never)} />
      <span>{label}</span>
    </div>
  );
  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      const { canEdit: _c, effectiveTimeZone: _e, ...body } = s!;
      void _c;
      void _e;
      setS(await schedulesApi.saveSettings(organizationId, body));
      setMsg({ tone: "ok", text: "Settings saved." });
      onSaved();
    } catch (e) {
      setMsg({ tone: "error", text: errorMessage(e, "Could not save the settings.") });
    } finally {
      setBusy(false);
    }
  }
  async function uploadBg(file: File) {
    try {
      const r = await schedulesApi.upload(organizationId, file);
      setSec({ backgroundUrl: r.fileUrl });
    } catch (e) {
      setMsg({ tone: "error", text: errorMessage(e, "Upload failed.") });
    }
  }
  return (
    <div className="fsa-card">
      <header className="fsa-card__head">
        <h2>Services &amp; Schedules Settings</h2>
      </header>
      {ro && <p className="fsa-note">You can view these settings. Changing them needs “Schedule settings”.</p>}
      {msg && <p className={msg.tone === "ok" ? "fsa-ok" : "fsa-alert"}>{msg.text}</p>}
      <h3 className="fsa-sub">General</h3>
      <div className="fsa-grid fsa-grid--3">
        {toggle("enabled", "Scheduling enabled")}
        <label className="fsa-field">
          <span>Time zone (IANA)</span>
          <input value={s.timeZone} placeholder={s.effectiveTimeZone} disabled={ro} onChange={(e) => set("timeZone", e.target.value)} />
        </label>
        <label className="fsa-field">
          <span>Time format</span>
          <select value={s.timeFormat} disabled={ro} onChange={(e) => set("timeFormat", e.target.value as "12" | "24")}>
            <option value="12">12-hour (2:30 PM)</option>
            <option value="24">24-hour (14:30)</option>
          </select>
        </label>
        <label className="fsa-field">
          <span>First day of the week</span>
          <select value={s.weekStart} disabled={ro} onChange={(e) => set("weekStart", Number(e.target.value) as 0 | 1)}>
            <option value={0}>Sunday</option>
            <option value={1}>Monday</option>
          </select>
        </label>
        {num("defaultDuration", "Default duration (minutes)", 1440)}
        <label className="fsa-field">
          <span>Default recurrence</span>
          <select value={s.defaultRecurrence} disabled={ro} onChange={(e) => set("defaultRecurrence", e.target.value)}>
            {options.recurrences.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </label>
        <label className="fsa-field">
          <span>Default visibility</span>
          <select value={s.defaultVisibility} disabled={ro} onChange={(e) => set("defaultVisibility", e.target.value as ScheduleSettings["defaultVisibility"])}>
            <option value="public">Public</option>
            <option value="members">Members only</option>
            <option value="private">Private</option>
          </select>
        </label>
        <label className="fsa-field">
          <span>Hours used for the public status</span>
          <select value={s.primaryHoursKind} disabled={ro} onChange={(e) => set("primaryHoursKind", e.target.value)}>
            {options.hoursKinds.map((k) => (
              <option key={k.key} value={k.key}>
                {k.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <h3 className="fsa-sub">Real-time status</h3>
      <div className="fsa-grid fsa-grid--3">
        {num("openingSoonMinutes", "“Opening Soon” (minutes)")}
        {num("closingSoonMinutes", "“Closing Soon” (minutes)")}
        {num("startingSoonMinutes", "“Starting Soon” (minutes)")}
        {num("endingSoonMinutes", "“Ending Soon” (minutes)")}
        {toggle("publicStatus", "Show the opening status publicly")}
        {toggle("countdowns", "Show countdowns")}
      </div>
      <h3 className="fsa-sub">Public pages</h3>
      <div className="fsa-grid fsa-grid--3">
        {toggle("publicSchedule", "Public service schedule")}
        {toggle("publicCalendar", "Public calendar")}
        {toggle("guestRegistration", "Guest registration")}
        {toggle("memberInvitations", "Members can invite guests")}
      </div>
      <h3 className="fsa-sub">Homepage section (Customize Page)</h3>
      <div className="fsa-grid fsa-grid--3">
        <div className="fsa-toggle">
          <Switch on={sec.show} disabled={ro} label="Show the schedule section" onChange={(v) => setSec({ show: v })} />
          <span>Show the schedule section</span>
        </div>
        <div className="fsa-toggle">
          <Switch on={sec.showHours} disabled={ro} label="Show opening hours" onChange={(v) => setSec({ showHours: v })} />
          <span>Show opening hours</span>
        </div>
        <div className="fsa-toggle">
          <Switch on={sec.showStatus} disabled={ro} label="Show real-time opening status" onChange={(v) => setSec({ showStatus: v })} />
          <span>Show real-time opening status</span>
        </div>
        <div className="fsa-toggle">
          <Switch on={sec.showToday} disabled={ro} label="Show Today at a Glance" onChange={(v) => setSec({ showToday: v })} />
          <span>Show “Today at a Glance”</span>
        </div>
        <label className="fsa-field">
          <span>Section title</span>
          <input value={sec.title} maxLength={60} placeholder={options.wording.sectionTitle} disabled={ro} onChange={(e) => setSec({ title: e.target.value })} />
        </label>
        <label className="fsa-field">
          <span>Layout</span>
          <select value={sec.layout} disabled={ro} onChange={(e) => setSec({ layout: e.target.value as ScheduleSettings["section"]["layout"] })}>
            <option value="expanded">Full weekly schedule</option>
            <option value="compact">Compact opening hours card</option>
            <option value="cards">Service cards</option>
            <option value="today">Today at a Glance panel</option>
            <option value="sidebar">Sidebar schedule widget</option>
            <option value="hero">Hero schedule card</option>
            <option value="calendar">Calendar layout (link)</option>
          </select>
        </label>
        <label className="fsa-field">
          <span>Upcoming services shown</span>
          <input type="number" min={1} max={20} value={sec.upcomingCount} disabled={ro} onChange={(e) => setSec({ upcomingCount: Number(e.target.value) })} />
        </label>
        <label className="fsa-field">
          <span>Section color</span>
          <span className="fsa-inline">
            <input type="color" value={sec.accent || "#1450c8"} disabled={ro} onChange={(e) => setSec({ accent: e.target.value })} />
            {sec.accent && (
              <button type="button" className="fsa-link" disabled={ro} onClick={() => setSec({ accent: "" })}>
                Use the template color
              </button>
            )}
          </span>
        </label>
        <label className="fsa-field">
          <span>Section order (−50 first … 50 last)</span>
          <input type="number" min={-50} max={50} value={sec.order} disabled={ro} onChange={(e) => setSec({ order: Number(e.target.value) })} />
        </label>
        <div className="fsa-field">
          <span>Background image</span>
          <span className="fsa-inline">
            {sec.backgroundUrl && <img src={sec.backgroundUrl} alt="" className="fsa-thumb" />}
            {!ro && (
              <label className="fsa-btn fsa-btn--ghost fsa-btn--sm">
                <ImagePlus aria-hidden="true" /> Upload
                <input type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && void uploadBg(e.target.files[0])} />
              </label>
            )}
            {sec.backgroundUrl && !ro && (
              <button type="button" className="fsa-link" onClick={() => setSec({ backgroundUrl: "" })}>
                Remove
              </button>
            )}
          </span>
        </div>
        <div className="fsa-field fsa-span3">
          <span>Featured services (none = all published services)</span>
          <div className="fsa-chips">
            {services.map((x) => (
              <label key={x.id} className={sec.featuredServiceIds.includes(x.id) ? "is-on" : ""}>
                <input
                  type="checkbox"
                  disabled={ro}
                  checked={sec.featuredServiceIds.includes(x.id)}
                  onChange={(e) => setSec({ featuredServiceIds: e.target.checked ? [...sec.featuredServiceIds, x.id] : sec.featuredServiceIds.filter((y) => y !== x.id) })}
                />
                {x.name}
              </label>
            ))}
            {!services.length && <span className="fsa-muted">No published services yet.</span>}
          </div>
        </div>
      </div>
      <p className="fsa-muted">The section adapts to whichever public page template is selected; switching templates keeps every schedule and setting.</p>
      <h3 className="fsa-sub">Attendance</h3>
      <div className="fsa-grid fsa-grid--3">
        {num("checkInOpensMinutes", "Check-in opens (minutes before)", 600)}
        {num("checkInClosesMinutes", "Check-in closes (minutes after)", 1440)}
      </div>
      <h3 className="fsa-sub">Notifications</h3>
      <div className="fsa-grid fsa-grid--3">
        {toggle("notifyOnPublish", "Tell members when a service is published")}
        {toggle("notifyOnChange", "Tell registered people about cancellations and changes")}
        {toggle("reminders", "Remind registered people before the start")}
        {num("reminderMinutes", "Reminder (minutes before)", 2880)}
      </div>
      <h3 className="fsa-sub">History</h3>
      <div className="fsa-grid fsa-grid--3">{num("retentionYears", "Keep history (years, 0 = always)", 100)}</div>
      {!ro && (
        <div className="fsa-actions">
          <button type="button" className="fsa-btn fsa-btn--primary" disabled={busy} onClick={() => void save()}>
            {busy ? <Loader2 className="fsa-spin" aria-hidden="true" /> : <Save aria-hidden="true" />} Save settings
          </button>
        </div>
      )}
    </div>
  );
}
