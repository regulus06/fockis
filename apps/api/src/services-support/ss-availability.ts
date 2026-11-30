/**
 * ss-availability.ts — the appointment rules of Services & Support, with no
 * database: which dates and time slots can be booked, and the public
 * availability indicator.
 *
 * Times are local to the team's time zone ("2026-12-10" + "10:00") and are
 * converted with the existing DST-safe helpers of ministry attendance, so a
 * 10:00 AM slot stays at 10:00 AM local time when the clocks change.
 */

import { addDays, isHhmm, isValidTimeZone, isYmd, localHhmm, localYmd, weekdayOf, zonedLocalToUtc } from "../org/ministry-attendance/attendance-time";

export interface Period {
  open: string;
  close: string;
}

export const AVAILABILITY_MODES = ["weekly", "manual"] as const;
export const APPOINTMENT_METHODS = ["phone", "video", "in_person", "organization_visit", "business_visit", "remote"] as const;
export const CLOSURE_MODES = ["", "paused", "vacation", "holiday", "temporary", "emergency"] as const;
export const BOOKING_ACTIVE = ["hold", "pending", "confirmed"] as const;
export const BOOKING_STATUSES = ["hold", "pending", "confirmed", "cancelled", "completed", "no_show", "expired"] as const;

export const METHOD_LABEL: Record<string, string> = {
  phone: "Phone call",
  video: "Fockis video meeting",
  in_person: "In-person appointment",
  organization_visit: "Organization visit",
  business_visit: "Business visit",
  remote: "Remote assistance",
};
export const CLOSURE_LABEL: Record<string, string> = {
  paused: "New bookings are paused",
  vacation: "On vacation",
  holiday: "Closed for the holiday",
  temporary: "Temporarily unavailable",
  emergency: "Closed (emergency)",
};

export interface AvailSettings {
  enabled: boolean;
  mode: (typeof AVAILABILITY_MODES)[number];
  timeZone: string;
  weekly: { day: number; periods: Period[] }[];
  /** Manual mode: hours of an activated date whose weekday has none. */
  defaultHours: Period[];
  slotMinutes: number;
  bufferMinutes: number;
  capacity: number;
  /** 0 = no daily limit. */
  maxPerDay: number;
  minNoticeMinutes: number;
  maxAdvanceDays: number;
  holdMinutes: number;
  autoConfirm: boolean;
  methods: string[];
  cancelHours: number;
  rescheduleHours: number;
  reminders: number[];
  location: string;
  phone: string;
  instructions: string;
  closure: { mode: string; message: string; reopenAt: Date | string | null; since?: Date | string | null };
}

export interface DayOverride {
  date: string;
  /** "" follows the mode, "open" = activated, "closed" = deactivated. */
  state: "" | "open" | "closed";
  custom: boolean;
  periods: Period[];
  blocked: Period[];
  disabledSlots: string[];
  capacity: number | null;
  note?: string;
}

export const DEFAULT_SETTINGS: AvailSettings = {
  enabled: false,
  mode: "weekly",
  timeZone: "America/New_York",
  weekly: [1, 2, 3, 4, 5].map((day) => ({ day, periods: [{ open: "09:00", close: "12:00" }, { open: "13:00", close: "17:00" }] })),
  defaultHours: [{ open: "09:00", close: "17:00" }],
  slotMinutes: 60,
  bufferMinutes: 0,
  capacity: 1,
  maxPerDay: 0,
  minNoticeMinutes: 120,
  maxAdvanceDays: 60,
  holdMinutes: 10,
  autoConfirm: false,
  methods: ["phone", "video", "in_person"],
  cancelHours: 24,
  rescheduleHours: 24,
  reminders: [1440, 60],
  location: "",
  phone: "",
  instructions: "",
  closure: { mode: "", message: "", reopenAt: null },
};

export const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
export const fromMin = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const int = (v: unknown, min: number, max: number, dflt: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt;
};

/** Same-day periods only (close after open), sorted, without overlaps. */
export function cleanDayPeriods(raw: unknown, max = 6): Period[] {
  if (!Array.isArray(raw)) return [];
  const list = raw
    .slice(0, max)
    .map((p: any) => ({ open: String(p?.open ?? ""), close: String(p?.close ?? "") }))
    .filter((p) => isHhmm(p.open) && isHhmm(p.close) && toMin(p.close) > toMin(p.open))
    .sort((a, b) => toMin(a.open) - toMin(b.open));
  for (let i = 1; i < list.length; i++) if (toMin(list[i].open) < toMin(list[i - 1].close)) throw new Error("Working periods of the same day cannot overlap.");
  return list;
}

/** Validated settings from an administrator's form (unknown fields ignored). */
export function cleanSettings(raw: any, current: AvailSettings = DEFAULT_SETTINGS): AvailSettings {
  const b = raw ?? {};
  const out: AvailSettings = { ...current, closure: { ...current.closure } };
  if (b.enabled !== undefined) out.enabled = b.enabled === true;
  if (b.mode !== undefined) {
    if (!(AVAILABILITY_MODES as readonly string[]).includes(b.mode)) throw new Error("Choose an availability mode.");
    out.mode = b.mode;
  }
  if (b.timeZone !== undefined) {
    if (!isValidTimeZone(String(b.timeZone))) throw new Error("Choose a valid time zone.");
    out.timeZone = String(b.timeZone);
  }
  if (b.weekly !== undefined) {
    if (!Array.isArray(b.weekly)) throw new Error("Weekly availability is not valid.");
    const days = new Map<number, Period[]>();
    for (const d of b.weekly) {
      const day = Number(d?.day);
      if (!Number.isInteger(day) || day < 0 || day > 6) continue;
      days.set(day, cleanDayPeriods(d?.periods));
    }
    out.weekly = [...days.entries()].filter(([, p]) => p.length).map(([day, periods]) => ({ day, periods })).sort((a, b2) => a.day - b2.day);
  }
  if (b.defaultHours !== undefined) out.defaultHours = cleanDayPeriods(b.defaultHours);
  if (b.slotMinutes !== undefined) out.slotMinutes = int(b.slotMinutes, 10, 480, current.slotMinutes);
  if (b.bufferMinutes !== undefined) out.bufferMinutes = int(b.bufferMinutes, 0, 240, current.bufferMinutes);
  if (b.capacity !== undefined) out.capacity = int(b.capacity, 1, 100, current.capacity);
  if (b.maxPerDay !== undefined) out.maxPerDay = int(b.maxPerDay, 0, 500, current.maxPerDay);
  if (b.minNoticeMinutes !== undefined) out.minNoticeMinutes = int(b.minNoticeMinutes, 0, 60 * 24 * 30, current.minNoticeMinutes);
  if (b.maxAdvanceDays !== undefined) out.maxAdvanceDays = int(b.maxAdvanceDays, 1, 365, current.maxAdvanceDays);
  if (b.holdMinutes !== undefined) out.holdMinutes = int(b.holdMinutes, 2, 30, current.holdMinutes);
  if (b.autoConfirm !== undefined) out.autoConfirm = b.autoConfirm === true;
  if (b.methods !== undefined) {
    const m = (Array.isArray(b.methods) ? b.methods : []).filter((x: string) => (APPOINTMENT_METHODS as readonly string[]).includes(x));
    if (!m.length) throw new Error("Offer at least one appointment method.");
    out.methods = [...new Set<string>(m)];
  }
  if (b.cancelHours !== undefined) out.cancelHours = int(b.cancelHours, 0, 24 * 14, current.cancelHours);
  if (b.rescheduleHours !== undefined) out.rescheduleHours = int(b.rescheduleHours, 0, 24 * 14, current.rescheduleHours);
  if (b.reminders !== undefined) {
    const r = (Array.isArray(b.reminders) ? b.reminders : []).map((x: unknown) => int(x, 5, 60 * 24 * 7, 0)).filter((x: number) => x > 0);
    out.reminders = [...new Set<number>(r)].sort((a, c) => c - a).slice(0, 4);
  }
  for (const k of ["location", "phone", "instructions"] as const) if (b[k] !== undefined) out[k] = String(b[k] ?? "").trim().slice(0, k === "instructions" ? 1000 : 300);
  return out;
}

/* ================================================================ dates */

export function closureActive(s: AvailSettings, now: Date): boolean {
  if (!s.closure?.mode) return false;
  const reopen = s.closure.reopenAt ? new Date(s.closure.reopenAt) : null;
  return !reopen || reopen.getTime() > now.getTime();
}

export function dayIsOpen(s: AvailSettings, d: DayOverride | undefined): boolean {
  if (d?.state === "closed") return false;
  if (s.mode === "manual") return d?.state === "open";
  return true;
}

/** The working periods of a local date, before blocked hours. */
export function dayPeriods(s: AvailSettings, d: DayOverride | undefined, ymd: string): Period[] {
  if (!dayIsOpen(s, d)) return [];
  if (d?.custom) return d.periods ?? [];
  const weekly = s.weekly.find((w) => w.day === weekdayOf(ymd))?.periods ?? [];
  if (weekly.length) return weekly;
  return s.mode === "manual" ? s.defaultHours : [];
}

export interface Slot {
  time: string;
  end: string;
  disabled: boolean;
}

/** All slots of a date (duration + buffer), without the blocked hours. */
export function daySlots(s: AvailSettings, d: DayOverride | undefined, ymd: string): Slot[] {
  const out: Slot[] = [];
  const blocked = d?.blocked ?? [];
  const disabled = new Set(d?.disabledSlots ?? []);
  for (const p of dayPeriods(s, d, ymd)) {
    for (let t = toMin(p.open); t + s.slotMinutes <= toMin(p.close); t += s.slotMinutes + s.bufferMinutes) {
      const end = t + s.slotMinutes;
      if (blocked.some((b) => t < toMin(b.close) && end > toMin(b.open))) continue;
      out.push({ time: fromMin(t), end: fromMin(end), disabled: disabled.has(fromMin(t)) });
    }
  }
  return out;
}

export const slotKey = (ymd: string, time: string) => `${ymd}T${time}`;
export const dayKey = (ymd: string) => `day:${ymd}`;

export interface Counts {
  slot: Map<string, number>;
  day: Map<string, number>;
}

export type Refusal = "closed" | "past" | "notice" | "too_far" | "day_closed" | "no_slot" | "slot_disabled" | "full" | "day_full";

export const REFUSAL_TEXT: Record<Refusal, string> = {
  closed: "Appointments are not available right now.",
  past: "That time has already passed.",
  notice: "That time is too soon. Choose a later time.",
  too_far: "That date is too far ahead. Choose an earlier date.",
  day_closed: "That date is not available.",
  no_slot: "That time is not available on this date.",
  slot_disabled: "That time is not available.",
  full: "That time is fully booked. Choose another time.",
  day_full: "That date is fully booked. Choose another date.",
};

export function capacityOf(s: AvailSettings, d: DayOverride | undefined) {
  return Math.max(1, d?.capacity ?? s.capacity);
}

/** Why a slot cannot be booked now, or null when it can. */
export function refusal(s: AvailSettings, d: DayOverride | undefined, ymd: string, time: string, now: Date, counts: Counts, ignoreOwn = 0): Refusal | null {
  if (!s.enabled || closureActive(s, now)) return "closed";
  if (!isYmd(ymd) || !isHhmm(time)) return "no_slot";
  const starts = zonedLocalToUtc(ymd, time, s.timeZone).getTime();
  if (starts <= now.getTime()) return "past";
  if (starts < now.getTime() + s.minNoticeMinutes * 60000) return "notice";
  if (ymd > addDays(localYmd(now, s.timeZone), s.maxAdvanceDays)) return "too_far";
  if (!dayIsOpen(s, d)) return "day_closed";
  const slot = daySlots(s, d, ymd).find((x) => x.time === time);
  if (!slot) return "no_slot";
  if (slot.disabled) return "slot_disabled";
  if ((counts.slot.get(slotKey(ymd, time)) ?? 0) - ignoreOwn >= capacityOf(s, d)) return "full";
  if (s.maxPerDay > 0 && (counts.day.get(dayKey(ymd)) ?? 0) - ignoreOwn >= s.maxPerDay) return "day_full";
  return null;
}

export type DayState = "past" | "available" | "full" | "blocked" | "unavailable";

/** One calendar cell: blue available, purple fully booked, red blocked, grey unavailable. */
export function dayState(s: AvailSettings, d: DayOverride | undefined, ymd: string, now: Date, counts: Counts): { state: DayState; free: number; total: number } {
  const today = localYmd(now, s.timeZone);
  if (ymd < today) return { state: "past", free: 0, total: 0 };
  if (d?.state === "closed") return { state: "blocked", free: 0, total: 0 };
  const slots = daySlots(s, d, ymd);
  const usable = slots.filter((x) => !x.disabled);
  const free = usable.filter((x) => refusal(s, d, ymd, x.time, now, counts) === null).length;
  if (free) return { state: "available", free, total: usable.length };
  if (!s.enabled || closureActive(s, now) || ymd > addDays(today, s.maxAdvanceDays)) return { state: "unavailable", free: 0, total: usable.length };
  const booked = usable.some((x) => (counts.slot.get(slotKey(ymd, x.time)) ?? 0) > 0) || (s.maxPerDay > 0 && (counts.day.get(dayKey(ymd)) ?? 0) >= s.maxPerDay);
  return { state: booked ? "full" : "unavailable", free: 0, total: usable.length };
}

/* ============================================================ indicator */

export type IndicatorState = "available_now" | "closes_soon" | "opens_soon" | "fully_booked_today" | "by_appointment" | "temporarily_unavailable" | "unavailable";

export interface Indicator {
  state: IndicatorState;
  label: string;
  minutes: number | null;
  message: string;
  reopenAt: string | null;
  next: { date: string; time: string; startsAt: string } | null;
  timeZone: string;
}

const inWords = (m: number) => (m < 60 ? `${m} minute${m === 1 ? "" : "s"}` : `${Math.floor(m / 60)} hour${Math.floor(m / 60) === 1 ? "" : "s"}${m % 60 ? ` ${m % 60} min` : ""}`);

/**
 * The public indicator. `days` holds the overrides of the coming days and
 * `next` the first bookable slot (found by the caller).
 */
export function indicator(s: AvailSettings, days: Map<string, DayOverride>, now: Date, counts: Counts, next: Indicator["next"]): Indicator {
  const base = { minutes: null, message: "", reopenAt: null, next, timeZone: s.timeZone };
  if (!s.enabled) return { ...base, state: "unavailable", label: "Appointments are not available online", next: null };
  if (closureActive(s, now)) {
    const reopen = s.closure.reopenAt ? new Date(s.closure.reopenAt).toISOString() : null;
    return { ...base, state: "temporarily_unavailable", label: CLOSURE_LABEL[s.closure.mode] ?? "Temporarily unavailable", message: s.closure.message ?? "", reopenAt: reopen, next: null };
  }
  const today = localYmd(now, s.timeZone);
  const d = days.get(today);
  const nowMin = toMin(localHhmm(now, s.timeZone));
  const periods = dayPeriods(s, d, today).filter((p) => !(d?.blocked ?? []).some((b) => toMin(b.open) <= nowMin && nowMin < toMin(b.close)));
  const current = periods.find((p) => toMin(p.open) <= nowMin && nowMin < toMin(p.close));
  const todaySlots = daySlots(s, d, today).filter((x) => !x.disabled);
  const todayFree = todaySlots.some((x) => refusal(s, d, today, x.time, now, counts) === null);
  if (current) {
    const left = toMin(current.close) - nowMin;
    if (left <= 60) return { ...base, state: "closes_soon", label: `Closes in ${inWords(left)}`, minutes: left };
    return { ...base, state: "available_now", label: "Available now" };
  }
  const later = periods.find((p) => toMin(p.open) > nowMin);
  if (todaySlots.length && !todayFree && todaySlots.some((x) => zonedLocalToUtc(today, x.time, s.timeZone).getTime() > now.getTime())) {
    return { ...base, state: "fully_booked_today", label: "Fully booked today" };
  }
  if (later) {
    const m = toMin(later.open) - nowMin;
    return { ...base, state: "opens_soon", label: `Opens in ${inWords(m)}`, minutes: m };
  }
  if (!next) return { ...base, state: "unavailable", label: "Currently unavailable" };
  return { ...base, state: "by_appointment", label: "Available by appointment" };
}

export { addDays, isHhmm, isYmd, localYmd, zonedLocalToUtc };
