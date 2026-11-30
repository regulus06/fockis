/**
 * Create / edit a service in 7 steps: basics, schedule, location &
 * participation, registration, attendance, publication, preview. The server
 * validates everything again. When an existing schedule changes, the admin
 * chooses whether it applies to the whole series or from a date on (past
 * occurrences never change).
 */

import { useEffect, useMemo, useState } from "react";
import { Check, ChevronLeft, ChevronRight, ImagePlus, Loader2, Trash2 } from "lucide-react";

import { DAY_NAMES, DAY_SHORT, PARTICIPATION_LABEL, range } from "../../schedules/scheduleFormat";
import { iconFor } from "../../schedules/serviceIcons";
import { schedulesApi, type Options, type RecurrenceType, type ServiceDetail } from "../../schedules/schedulesApi";
import { errorMessage } from "../../ui/orgUi";
import { listGroups } from "../../api/groupsApi";

const STEPS = ["Basic Information", "Schedule", "Location & Participation", "Registration", "Attendance", "Publication", "Preview & Publish"] as const;

const REC_LABEL: Record<RecurrenceType, string> = {
  once: "One-time",
  daily: "Daily",
  weekly: "Weekly",
  biweekly: "Every two weeks",
  monthly: "Monthly",
  yearly: "Yearly",
  weekdays: "Selected days of the week",
  custom: "Custom",
};

type Form = {
  name: string;
  type: string;
  typeLabel: string;
  shortDescription: string;
  description: string;
  coverUrl: string;
  icon: string;
  branchId: string;
  departmentId: string;
  responsibleMembershipId: string;
  contactEmail: string;
  contactPhone: string;
  adminNote: string;
  schedule: { startDate: string; startTime: string; endTime: string; timeZone: string; recurrence: { type: RecurrenceType; interval: number; unit: "day" | "week" | "month"; weekdays: number[]; monthlyMode: "day" | "nth"; endDate: string } };
  participation: "in_person" | "online" | "hybrid";
  location: { name: string; address: string };
  online: { source: "none" | "fockis_live" | "meeting" | "external"; liveEventId: string; url: string; label: string };
  registration: { mode: "none" | "optional" | "required"; guests: boolean; members: boolean; capacity: string; opensHoursBefore: string; closesMinutesBefore: string };
  attendance: { enabled: boolean; members: boolean; visitors: boolean; qr: boolean; manual: boolean; online: boolean; opensMinutesBefore: string; closesMinutesAfter: string; lateTracking: boolean; graceMinutes: string; eligible: string; groupId: string };
  publication: { visibility: "public" | "members" | "private"; showOnSchedule: boolean; showOnCalendar: boolean; allowVisitorRegistration: boolean; allowInvites: boolean; featured: boolean };
  publish: "draft" | "now" | "schedule";
  publishAt: string;
};

function addMinutes(hhmm: string, mins: number): string {
  const [h, m] = hhmm.split(":").map(Number);
  const t = (h * 60 + m + mins) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
}

function initial(o: Options, s?: ServiceDetail | null): Form {
  const today = o.today;
  const main = o.branches.find((b) => b.main) ?? o.branches[0];
  if (s) {
    return {
      name: s.name,
      type: s.type,
      typeLabel: s.typeLabel,
      shortDescription: s.shortDescription,
      description: s.description,
      coverUrl: s.coverUrl,
      icon: s.icon,
      branchId: s.branchId ?? "",
      departmentId: s.departmentId ?? "",
      responsibleMembershipId: s.responsibleMembershipId ?? "",
      contactEmail: s.contactEmail,
      contactPhone: s.contactPhone,
      adminNote: s.adminNote,
      schedule: { ...s.schedule, recurrence: { ...s.schedule.recurrence, endDate: s.schedule.recurrence.endDate ?? "" } },
      participation: s.participation,
      location: s.location,
      online: { ...s.online, liveEventId: s.online.liveEventId ?? "" },
      registration: { ...s.registration, capacity: s.registration.capacity ? String(s.registration.capacity) : "", opensHoursBefore: s.registration.opensHoursBefore ? String(s.registration.opensHoursBefore) : "", closesMinutesBefore: String(s.registration.closesMinutesBefore ?? 0) },
      attendance: { ...s.attendance, opensMinutesBefore: String(s.attendance.opensMinutesBefore), closesMinutesAfter: String(s.attendance.closesMinutesAfter), graceMinutes: String(s.attendance.graceMinutes ?? 0), eligible: s.attendance.eligible ?? "all", groupId: s.attendance.groupId ?? "" },
      publication: s.publication,
      publish: "draft",
      publishAt: "",
    };
  }
  const start = "09:00";
  const t = o.types[0];
  return {
    name: "",
    type: t?.key ?? "other",
    typeLabel: "",
    shortDescription: "",
    description: "",
    coverUrl: "",
    icon: t?.icon ?? "calendar",
    branchId: o.scopeAll ? "" : main?.id ?? "",
    departmentId: "",
    responsibleMembershipId: "",
    contactEmail: "",
    contactPhone: "",
    adminNote: "",
    schedule: {
      startDate: today,
      startTime: start,
      endTime: addMinutes(start, o.settings.defaultDuration),
      timeZone: main?.timeZone || o.timeZone,
      recurrence: { type: (o.recurrences.includes(o.settings.defaultRecurrence as RecurrenceType) ? o.settings.defaultRecurrence : "weekly") as RecurrenceType, interval: 1, unit: "week", weekdays: [new Date(`${today}T12:00:00Z`).getUTCDay()], monthlyMode: "day", endDate: "" },
    },
    participation: "in_person",
    location: { name: "", address: "" },
    online: { source: "none", liveEventId: "", url: "", label: "" },
    registration: { mode: "none", guests: o.settings.guestRegistration, members: true, capacity: "", opensHoursBefore: "", closesMinutesBefore: "0" },
    attendance: { enabled: true, members: true, visitors: true, qr: true, manual: true, online: false, opensMinutesBefore: String(o.settings.checkInOpensMinutes), closesMinutesAfter: String(o.settings.checkInClosesMinutes), lateTracking: false, graceMinutes: String(o.settings.lateAfterMinutes ?? 0), eligible: "all", groupId: "" },
    publication: { visibility: o.settings.defaultVisibility, showOnSchedule: true, showOnCalendar: true, allowVisitorRegistration: true, allowInvites: o.settings.memberInvitations, featured: false },
    publish: "draft",
    publishAt: "",
  };
}

const TZS: string[] = (() => {
  try {
    return (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone") ?? [];
  } catch {
    return [];
  }
})();

export default function ServiceWizard({ organizationId, options, serviceId, onDone }: { organizationId: string; options: Options; serviceId?: string; onDone: (id?: string) => void }) {
  const [loaded, setLoaded] = useState<ServiceDetail | null>(null);
  const [f, setF] = useState<Form>(() => initial(options));
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [uploading, setUploading] = useState(false);
  const [scope, setScope] = useState<"series" | "future">("series");
  const [fromDate, setFromDate] = useState(options.today);
  const editing = Boolean(serviceId);
  const [groups, setGroups] = useState<{ id: string; name: string }[]>([]);

  useEffect(() => {
    if (f.attendance.eligible !== "group" || groups.length) return;
    const c = new AbortController();
    listGroups(organizationId, { pageSize: 100 }, c.signal)
      .then((r) => !c.signal.aborted && setGroups(r.items.map((g) => ({ id: g.id, name: g.name }))))
      .catch(() => undefined);
    return () => c.abort();
  }, [organizationId, f.attendance.eligible, groups.length]);

  useEffect(() => {
    if (!serviceId) return;
    const c = new AbortController();
    schedulesApi
      .service(organizationId, serviceId, c.signal)
      .then((s) => {
        if (c.signal.aborted) return;
        setLoaded(s);
        setF(initial(options, s));
      })
      .catch((e) => !c.signal.aborted && setErr(errorMessage(e, "This service could not be loaded.")));
    return () => c.abort();
  }, [organizationId, serviceId, options]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  const sch = f.schedule;
  const rec = sch.recurrence;
  const setRec = (patch: Partial<Form["schedule"]["recurrence"]>) => setF((x) => ({ ...x, schedule: { ...x.schedule, recurrence: { ...x.schedule.recurrence, ...patch } } }));
  const scheduleChanged = useMemo(() => {
    if (!loaded) return false;
    const a = loaded.schedule;
    return JSON.stringify([a.startDate, a.startTime, a.endTime, a.timeZone, a.recurrence.type, a.recurrence.interval, a.recurrence.unit, [...a.recurrence.weekdays].sort(), a.recurrence.monthlyMode, a.recurrence.endDate ?? ""]) !==
      JSON.stringify([sch.startDate, sch.startTime, sch.endTime, sch.timeZone, rec.type, rec.interval, rec.unit, [...rec.weekdays].sort(), rec.monthlyMode, rec.endDate ?? ""]) || (loaded.branchId ?? "") !== f.branchId;
  }, [loaded, sch, rec, f.branchId]);

  function validate(i: number): string {
    if (i === 0 && !f.name.trim()) return "Enter the service name.";
    if (i === 1) {
      if (!sch.startDate || !sch.startTime || !sch.endTime) return "Enter the start date and times.";
      if (sch.startTime === sch.endTime) return "The end time must differ from the start time.";
      if (rec.type === "weekdays" && !rec.weekdays.length) return "Choose at least one day.";
      if (rec.endDate && rec.endDate < sch.startDate) return "The end date is before the start date.";
    }
    if (i === 2 && f.participation !== "in_person" && f.online.source === "external" && !/^https:\/\//.test(f.online.url)) return "Enter a secure (https) meeting link.";
    if (i === 3 && f.registration.mode !== "none" && !f.registration.guests && !f.registration.members) return "Allow guests, members, or both.";
    if (i === 5 && f.publish === "schedule" && !f.publishAt) return "Choose when to publish.";
    return "";
  }

  function next() {
    const e = validate(step);
    setErr(e);
    if (!e) setStep((s) => Math.min(STEPS.length - 1, s + 1));
  }

  async function upload(file: File) {
    setUploading(true);
    try {
      const r = await schedulesApi.upload(organizationId, file);
      set("coverUrl", r.fileUrl);
    } catch (e) {
      setErr(errorMessage(e, "The image could not be uploaded."));
    } finally {
      setUploading(false);
    }
  }

  async function save() {
    for (let i = 0; i < STEPS.length; i++) {
      const e = validate(i);
      if (e) {
        setStep(i);
        setErr(e);
        return;
      }
    }
    setBusy(true);
    setErr("");
    const body: Record<string, unknown> = {
      ...f,
      branchId: f.branchId || null,
      departmentId: f.departmentId || null,
      responsibleMembershipId: f.responsibleMembershipId || null,
      schedule: { ...sch, recurrence: { ...rec, endDate: rec.endDate || null } },
      online: { ...f.online, liveEventId: f.online.liveEventId || null },
      registration: {
        ...f.registration,
        capacity: f.registration.capacity ? Number(f.registration.capacity) : null,
        opensHoursBefore: f.registration.opensHoursBefore ? Number(f.registration.opensHoursBefore) : null,
        closesMinutesBefore: Number(f.registration.closesMinutesBefore || 0),
      },
      attendance: { ...f.attendance, opensMinutesBefore: Number(f.attendance.opensMinutesBefore || 0), closesMinutesAfter: Number(f.attendance.closesMinutesAfter || 0), graceMinutes: Number(f.attendance.graceMinutes || 0), groupId: f.attendance.eligible === "group" ? f.attendance.groupId || null : null },
      publishAt: f.publish === "schedule" ? new Date(f.publishAt).toISOString() : undefined,
    };
    try {
      let saved: ServiceDetail;
      if (editing) {
        saved = await schedulesApi.update(organizationId, serviceId!, { ...body, ...(scheduleChanged && scope === "future" ? { scope: "future", fromDate } : {}) });
        if (f.publish === "now" && saved.status !== "published") saved = await schedulesApi.action(organizationId, saved.id, "publish");
      } else {
        saved = await schedulesApi.create(organizationId, body);
      }
      onDone(saved.id);
    } catch (e) {
      setErr(errorMessage(e, "The service could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  if (editing && !loaded) {
    return <div className="fsa-card">{err ? <p className="fsa-alert">{err}</p> : <p className="fsa-loading"><Loader2 className="fsa-spin" aria-hidden="true" /> Loading…</p>}</div>;
  }

  const Icon = iconFor(f.icon);
  const branch = options.branches.find((b) => b.id === f.branchId);
  const yes = (v: boolean) => (v ? "Yes" : "No");
  const recText = rec.type === "weekly" || rec.type === "biweekly" || rec.type === "weekdays" ? `${REC_LABEL[rec.type]} · ${rec.weekdays.map((d) => DAY_SHORT[d]).join(", ")}` : REC_LABEL[rec.type];

  return (
    <div className="fsa-card fsa-wizard">
      <header className="fsa-wizard__head">
        <h2>{editing ? `Edit ${loaded?.name}` : `Create ${options.wording.singular}`}</h2>
        <button type="button" className="fsa-btn fsa-btn--ghost" onClick={() => onDone()}>
          Cancel
        </button>
      </header>
      <ol className="fsa-steps" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li key={s} className={i === step ? "is-on" : i < step ? "is-done" : ""}>
            <button type="button" onClick={() => (i < step || !validate(step) ? setStep(i) : setErr(validate(step)))}>
              <span>{i < step ? <Check aria-hidden="true" /> : i + 1}</span>
              {s}
            </button>
          </li>
        ))}
      </ol>
      {err && (
        <p className="fsa-alert" role="alert">
          {err}
        </p>
      )}

      <div className="fsa-wizard__body">
        {step === 0 && (
          <div className="fsa-grid">
            <label className="fsa-field fsa-span2">
              <span>Service name *</span>
              <input value={f.name} maxLength={120} onChange={(e) => set("name", e.target.value)} placeholder={options.types[0]?.label ?? "Name"} />
            </label>
            <label className="fsa-field">
              <span>Type</span>
              <select
                value={options.types.some((t) => t.key === f.type) ? f.type : "__custom"}
                onChange={(e) => {
                  const t = options.types.find((x) => x.key === e.target.value);
                  if (t) setF((x) => ({ ...x, type: t.key, typeLabel: "", icon: t.icon }));
                  else setF((x) => ({ ...x, type: "custom", typeLabel: x.typeLabel || "" }));
                }}
              >
                {options.types.map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.label}
                  </option>
                ))}
                <option value="__custom">Custom type…</option>
              </select>
            </label>
            {!options.types.some((t) => t.key === f.type) && (
              <label className="fsa-field">
                <span>Custom type name</span>
                <input value={f.typeLabel} maxLength={60} onChange={(e) => set("typeLabel", e.target.value)} />
              </label>
            )}
            <div className="fsa-field fsa-span2">
              <span>Icon</span>
              <div className="fsa-icons" role="radiogroup" aria-label="Icon">
                {options.icons.map((ic) => {
                  const I = iconFor(ic);
                  return (
                    <button key={ic} type="button" role="radio" aria-checked={f.icon === ic} aria-label={ic} className={f.icon === ic ? "is-on" : ""} onClick={() => set("icon", ic)}>
                      <I aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            </div>
            <label className="fsa-field fsa-span2">
              <span>Short description</span>
              <input value={f.shortDescription} maxLength={200} onChange={(e) => set("shortDescription", e.target.value)} />
            </label>
            <label className="fsa-field fsa-span2">
              <span>Full description</span>
              <textarea rows={4} value={f.description} maxLength={4000} onChange={(e) => set("description", e.target.value)} />
            </label>
            <div className="fsa-field fsa-span2">
              <span>Cover image</span>
              <div className="fsa-cover">
                {f.coverUrl ? <img src={f.coverUrl} alt="" /> : <span className="fsa-cover__empty"><Icon aria-hidden="true" /></span>}
                <label className="fsa-btn fsa-btn--ghost">
                  {uploading ? <Loader2 className="fsa-spin" aria-hidden="true" /> : <ImagePlus aria-hidden="true" />} Upload
                  <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
                </label>
                {f.coverUrl && (
                  <button type="button" className="fsa-btn fsa-btn--ghost" onClick={() => set("coverUrl", "")}>
                    <Trash2 aria-hidden="true" /> Remove
                  </button>
                )}
              </div>
            </div>
            <label className="fsa-field">
              <span>Location (branch)</span>
              <select value={f.branchId} onChange={(e) => setF((x) => ({ ...x, branchId: e.target.value, schedule: { ...x.schedule, timeZone: options.branches.find((b) => b.id === e.target.value)?.timeZone || x.schedule.timeZone } }))}>
                {options.scopeAll && <option value="">Whole organization</option>}
                {options.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                    {b.main ? " (main)" : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="fsa-field">
              <span>Department or ministry</span>
              <select value={f.departmentId} onChange={(e) => set("departmentId", e.target.value)}>
                <option value="">None</option>
                {options.departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="fsa-field">
              <span>Responsible staff member</span>
              <select value={f.responsibleMembershipId} onChange={(e) => set("responsibleMembershipId", e.target.value)}>
                <option value="">Not set</option>
                {options.staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="fsa-field">
              <span>Contact email</span>
              <input type="email" value={f.contactEmail} onChange={(e) => set("contactEmail", e.target.value)} />
            </label>
            <label className="fsa-field">
              <span>Contact phone</span>
              <input type="tel" value={f.contactPhone} onChange={(e) => set("contactPhone", e.target.value)} />
            </label>
            <label className="fsa-field fsa-span2">
              <span>Internal note (never public)</span>
              <input value={f.adminNote} maxLength={1000} onChange={(e) => set("adminNote", e.target.value)} />
            </label>
          </div>
        )}

        {step === 1 && (
          <div className="fsa-grid">
            <label className="fsa-field">
              <span>Start date *</span>
              <input type="date" value={sch.startDate} onChange={(e) => set("schedule", { ...sch, startDate: e.target.value })} />
            </label>
            <label className="fsa-field">
              <span>Time zone</span>
              <input list="fsa-tz" value={sch.timeZone} onChange={(e) => set("schedule", { ...sch, timeZone: e.target.value })} />
              <datalist id="fsa-tz">
                {TZS.map((z) => (
                  <option key={z} value={z} />
                ))}
              </datalist>
            </label>
            <label className="fsa-field">
              <span>Start time *</span>
              <input type="time" value={sch.startTime} onChange={(e) => set("schedule", { ...sch, startTime: e.target.value })} />
            </label>
            <label className="fsa-field">
              <span>End time *</span>
              <input type="time" value={sch.endTime} onChange={(e) => set("schedule", { ...sch, endTime: e.target.value })} />
              {sch.endTime && sch.startTime && sch.endTime < sch.startTime && <small className="fsa-muted">Ends the next day (past midnight).</small>}
            </label>
            <label className="fsa-field">
              <span>Recurrence</span>
              <select value={rec.type} onChange={(e) => setRec({ type: e.target.value as RecurrenceType })}>
                {options.recurrences.map((r) => (
                  <option key={r} value={r}>
                    {REC_LABEL[r]}
                  </option>
                ))}
              </select>
            </label>
            {rec.type !== "once" && (
              <label className="fsa-field">
                <span>Ends on (optional)</span>
                <input type="date" value={rec.endDate} min={sch.startDate} onChange={(e) => setRec({ endDate: e.target.value })} />
              </label>
            )}
            {rec.type === "custom" && (
              <div className="fsa-field fsa-span2 fsa-inline">
                <span>Every</span>
                <input type="number" min={1} max={52} value={rec.interval} onChange={(e) => setRec({ interval: Math.max(1, Number(e.target.value) || 1) })} style={{ width: 80 }} />
                <select value={rec.unit} onChange={(e) => setRec({ unit: e.target.value as "day" | "week" | "month" })}>
                  <option value="day">days</option>
                  <option value="week">weeks</option>
                  <option value="month">months</option>
                </select>
              </div>
            )}
            {(["weekly", "biweekly", "weekdays"].includes(rec.type) || (rec.type === "custom" && rec.unit === "week")) && (
              <div className="fsa-field fsa-span2">
                <span>Days of the week</span>
                <div className="fsa-days">
                  {DAY_SHORT.map((d, i) => (
                    <button key={d} type="button" aria-pressed={rec.weekdays.includes(i)} className={rec.weekdays.includes(i) ? "is-on" : ""} onClick={() => setRec({ weekdays: rec.weekdays.includes(i) ? rec.weekdays.filter((x) => x !== i) : [...rec.weekdays, i] })}>
                      {d}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {(rec.type === "monthly" || (rec.type === "custom" && rec.unit === "month")) && (
              <label className="fsa-field">
                <span>Monthly on</span>
                <select value={rec.monthlyMode} onChange={(e) => setRec({ monthlyMode: e.target.value as "day" | "nth" })}>
                  <option value="day">The same day of the month</option>
                  <option value="nth">The same weekday position (e.g. 2nd {DAY_NAMES[new Date(`${sch.startDate}T12:00:00Z`).getUTCDay()]})</option>
                </select>
              </label>
            )}
            <p className="fsa-muted fsa-span2">Several services can take place on the same day. Times stay the same local time when the clocks change (daylight saving).</p>
            {editing && scheduleChanged && (
              <fieldset className="fsa-field fsa-span2 fsa-scope">
                <legend>Apply the new schedule to</legend>
                <label>
                  <input type="radio" checked={scope === "series"} onChange={() => setScope("series")} /> The entire series (from today; past occurrences are kept)
                </label>
                <label>
                  <input type="radio" checked={scope === "future"} onChange={() => setScope("future")} /> This and future occurrences, from
                  <input type="date" value={fromDate} min={options.today} onChange={(e) => setFromDate(e.target.value)} />
                </label>
                <p className="fsa-muted">To change one date only, open it in the Weekly Schedule or Calendar.</p>
              </fieldset>
            )}
          </div>
        )}

        {step === 2 && (
          <div className="fsa-grid">
            <div className="fsa-field fsa-span2">
              <span>Participation</span>
              <div className="fsa-choice">
                {(["in_person", "online", "hybrid"] as const).map((p) => (
                  <label key={p} className={f.participation === p ? "is-on" : ""}>
                    <input type="radio" name="participation" checked={f.participation === p} onChange={() => set("participation", p)} /> {PARTICIPATION_LABEL[p]}
                  </label>
                ))}
              </div>
            </div>
            {f.participation !== "online" && (
              <>
                <label className="fsa-field">
                  <span>Place name</span>
                  <input value={f.location.name} placeholder={branch?.name ?? "Main hall"} onChange={(e) => set("location", { ...f.location, name: e.target.value })} />
                </label>
                <label className="fsa-field">
                  <span>Address</span>
                  <input value={f.location.address} placeholder={branch?.address ?? ""} onChange={(e) => set("location", { ...f.location, address: e.target.value })} />
                </label>
              </>
            )}
            {f.participation !== "in_person" && (
              <>
                <label className="fsa-field">
                  <span>Online through</span>
                  <select value={f.online.source} onChange={(e) => set("online", { ...f.online, source: e.target.value as Form["online"]["source"] })}>
                    <option value="none">Not set yet</option>
                    <option value="fockis_live">Fockis Live</option>
                    <option value="meeting">Fockis Meetings</option>
                    <option value="external">Approved external link</option>
                  </select>
                </label>
                {(f.online.source === "fockis_live" || f.online.source === "meeting") && (
                  <label className="fsa-field">
                    <span>Livestream / meeting (optional)</span>
                    <select value={f.online.liveEventId} onChange={(e) => set("online", { ...f.online, liveEventId: e.target.value })}>
                      <option value="">Detect the one that is live at service time</option>
                      {options.liveEvents.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.title}
                          {l.state === "live" ? " (live)" : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {f.online.source === "external" && (
                  <label className="fsa-field fsa-span2">
                    <span>Meeting link (https, without password)</span>
                    <input type="url" value={f.online.url} onChange={(e) => set("online", { ...f.online, url: e.target.value })} />
                    <small className="fsa-muted">Shown on the public page only from 15 minutes before the start until the end. Never put passwords in the link.</small>
                  </label>
                )}
                <p className="fsa-muted fsa-span2">“Live Now” is shown only while the livestream is actually live — never just because the start time has come.</p>
              </>
            )}
          </div>
        )}

        {step === 3 && (
          <div className="fsa-grid">
            <div className="fsa-field fsa-span2">
              <span>Registration</span>
              <div className="fsa-choice">
                {(
                  [
                    ["none", "No registration required"],
                    ["optional", "Registration optional"],
                    ["required", "Registration required"],
                  ] as const
                ).map(([k, l]) => (
                  <label key={k} className={f.registration.mode === k ? "is-on" : ""}>
                    <input type="radio" name="reg" checked={f.registration.mode === k} onChange={() => set("registration", { ...f.registration, mode: k })} /> {l}
                  </label>
                ))}
              </div>
            </div>
            {f.registration.mode !== "none" && (
              <>
                <label className="fsa-check">
                  <input type="checkbox" checked={f.registration.members} onChange={(e) => set("registration", { ...f.registration, members: e.target.checked })} /> Members can register (with their account)
                </label>
                <label className="fsa-check">
                  <input type="checkbox" checked={f.registration.guests} onChange={(e) => set("registration", { ...f.registration, guests: e.target.checked })} /> Guests can register (Plan a Visit, no account)
                </label>
                <label className="fsa-field">
                  <span>Maximum participants</span>
                  <input type="number" min={1} value={f.registration.capacity} placeholder="No limit" onChange={(e) => set("registration", { ...f.registration, capacity: e.target.value })} />
                </label>
                <label className="fsa-field">
                  <span>Registration opens (hours before)</span>
                  <input type="number" min={1} value={f.registration.opensHoursBefore} placeholder="As soon as published" onChange={(e) => set("registration", { ...f.registration, opensHoursBefore: e.target.value })} />
                </label>
                <label className="fsa-field">
                  <span>Registration closes (minutes before)</span>
                  <input type="number" min={0} value={f.registration.closesMinutesBefore} onChange={(e) => set("registration", { ...f.registration, closesMinutesBefore: e.target.value })} />
                </label>
                <p className="fsa-muted fsa-span2">Paid participation, tickets and waiting lists go through Events: create an event for those.</p>
              </>
            )}
          </div>
        )}

        {step === 4 && (
          <div className="fsa-grid">
            <label className="fsa-check fsa-span2">
              <input type="checkbox" checked={f.attendance.enabled} onChange={(e) => set("attendance", { ...f.attendance, enabled: e.target.checked })} /> Track attendance (existing attendance records)
            </label>
            {f.attendance.enabled && (
              <>
                {(
                  [
                    ["members", "Member attendance"],
                    ["visitors", "Visitor attendance (I’m Visiting)"],
                    ["qr", "QR code self check-in"],
                    ["manual", "Manual check-in by authorized staff"],
                    ["online", "Online attendance"],
                    ["lateTracking", "Track late arrivals"],
                  ] as const
                ).map(([k, l]) => (
                  <label key={k} className="fsa-check">
                    <input type="checkbox" checked={f.attendance[k]} onChange={(e) => set("attendance", { ...f.attendance, [k]: e.target.checked })} /> {l}
                  </label>
                ))}
                <label className="fsa-field">
                  <span>Check-in opens (minutes before)</span>
                  <input type="number" min={0} value={f.attendance.opensMinutesBefore} onChange={(e) => set("attendance", { ...f.attendance, opensMinutesBefore: e.target.value })} />
                </label>
                <label className="fsa-field">
                  <span>Check-in closes (minutes after the end)</span>
                  <input type="number" min={0} value={f.attendance.closesMinutesAfter} onChange={(e) => set("attendance", { ...f.attendance, closesMinutesAfter: e.target.value })} />
                </label>
                {f.attendance.lateTracking && (
                  <label className="fsa-field">
                    <span>Grace period (minutes after the start before an arrival is late)</span>
                    <input type="number" min={0} max={240} value={f.attendance.graceMinutes} onChange={(e) => set("attendance", { ...f.attendance, graceMinutes: e.target.value })} />
                  </label>
                )}
                <label className="fsa-field">
                  <span>Members expected (Smart Check-in)</span>
                  <select value={f.attendance.eligible} onChange={(e) => set("attendance", { ...f.attendance, eligible: e.target.value })}>
                    <option value="all">All members</option>
                    <option value="branch" disabled={!f.branchId}>
                      Members of this location
                    </option>
                    <option value="department" disabled={!f.departmentId}>
                      Members of this department / ministry
                    </option>
                    <option value="group">Members of a group</option>
                  </select>
                </label>
                {f.attendance.eligible === "group" && (
                  <label className="fsa-field">
                    <span>Group</span>
                    <select value={f.attendance.groupId} onChange={(e) => set("attendance", { ...f.attendance, groupId: e.target.value })}>
                      <option value="">Choose a group</option>
                      {groups.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </>
            )}
          </div>
        )}

        {step === 5 && (
          <div className="fsa-grid">
            <div className="fsa-field fsa-span2">
              <span>Visibility</span>
              <div className="fsa-choice">
                {(
                  [
                    ["public", "Public"],
                    ["members", "Members only"],
                    ["private", "Private (administration only)"],
                  ] as const
                ).map(([k, l]) => (
                  <label key={k} className={f.publication.visibility === k ? "is-on" : ""}>
                    <input type="radio" name="vis" checked={f.publication.visibility === k} onChange={() => set("publication", { ...f.publication, visibility: k })} /> {l}
                  </label>
                ))}
              </div>
            </div>
            {(
              [
                ["showOnSchedule", "Show on the public schedule"],
                ["showOnCalendar", "Show on the public calendar"],
                ["allowVisitorRegistration", "Allow visitor registration (I’m Visiting / Plan a Visit)"],
                ["allowInvites", "Allow members to invite guests"],
                ["featured", "Feature on the organization homepage"],
              ] as const
            ).map(([k, l]) => (
              <label key={k} className="fsa-check">
                <input type="checkbox" checked={f.publication[k]} onChange={(e) => set("publication", { ...f.publication, [k]: e.target.checked })} /> {l}
              </label>
            ))}
            {options.can.publish && (
              <div className="fsa-field fsa-span2">
                <span>Publication</span>
                <div className="fsa-choice">
                  {(
                    [
                      ["draft", editing ? "Keep the current status" : "Save as draft"],
                      ["now", "Publish immediately"],
                      ["schedule", "Schedule publication"],
                    ] as const
                  )
                    .filter(([k]) => !(editing && k === "schedule"))
                    .map(([k, l]) => (
                      <label key={k} className={f.publish === k ? "is-on" : ""}>
                        <input type="radio" name="pub" checked={f.publish === k} onChange={() => set("publish", k)} /> {l}
                      </label>
                    ))}
                </div>
                {f.publish === "schedule" && <input type="datetime-local" value={f.publishAt} onChange={(e) => set("publishAt", e.target.value)} />}
              </div>
            )}
            {!options.can.publish && <p className="fsa-muted fsa-span2">You can save drafts; someone allowed to publish services will publish it.</p>}
          </div>
        )}

        {step === 6 && (
          <div className="fsa-preview">
            <div className="fsa-preview__card">
              {f.coverUrl ? <img src={f.coverUrl} alt="" /> : <span className="fsa-cover__empty"><Icon aria-hidden="true" /></span>}
              <div>
                <h3>{f.name || "Untitled"}</h3>
                <p>{f.shortDescription}</p>
                <p>
                  <strong>{recText}</strong> · {range(sch.startTime, sch.endTime, options.settings.timeFormat)} ({sch.timeZone})
                </p>
                <p>
                  {PARTICIPATION_LABEL[f.participation]}
                  {f.participation !== "online" && ` · ${f.location.name || branch?.name || "Organization"}`}
                </p>
              </div>
            </div>
            <dl className="fsa-summary">
              <div><dt>Location</dt><dd>{branch?.name ?? "Whole organization"}</dd></div>
              <div><dt>Starts</dt><dd>{sch.startDate}{rec.endDate ? ` · ends ${rec.endDate}` : ""}</dd></div>
              <div><dt>Online</dt><dd>{f.participation === "in_person" ? "—" : f.online.source.replace("_", " ")}</dd></div>
              <div><dt>Registration</dt><dd>{f.registration.mode}{f.registration.capacity ? ` · max ${f.registration.capacity}` : ""}</dd></div>
              <div><dt>Attendance</dt><dd>{yes(f.attendance.enabled)}{f.attendance.enabled ? ` · QR ${yes(f.attendance.qr)} · manual ${yes(f.attendance.manual)}` : ""}</dd></div>
              <div><dt>Visibility</dt><dd>{f.publication.visibility}</dd></div>
              <div><dt>Publication</dt><dd>{f.publish === "now" ? "Publish now" : f.publish === "schedule" ? `Scheduled ${f.publishAt}` : editing ? "Unchanged" : "Draft"}</dd></div>
            </dl>
            <p className="fsa-muted">Drafts and private services never appear on public pages, even in previews.</p>
          </div>
        )}
      </div>

      <footer className="fsa-wizard__foot">
        <button type="button" className="fsa-btn fsa-btn--ghost" disabled={step === 0} onClick={() => setStep((s) => s - 1)}>
          <ChevronLeft aria-hidden="true" /> Back
        </button>
        {step < STEPS.length - 1 ? (
          <button type="button" className="fsa-btn fsa-btn--primary" onClick={next}>
            Next <ChevronRight aria-hidden="true" />
          </button>
        ) : (
          <button type="button" className="fsa-btn fsa-btn--gold" disabled={busy} onClick={() => void save()}>
            {busy ? <Loader2 className="fsa-spin" aria-hidden="true" /> : <Check aria-hidden="true" />} {editing ? "Save changes" : f.publish === "now" ? "Publish" : f.publish === "schedule" ? "Schedule" : "Save draft"}
          </button>
        )}
      </footer>
    </div>
  );
}
