/**
 * schedule-time.ts — the rules of Services & Schedules, with no database.
 *
 *  - Which local dates a recurring service occurs on (DST-safe: a 9:00 AM
 *    service stays at 9:00 AM local time when the clocks change).
 *  - The organization's opening status right now (opening hours, overnight
 *    periods, 24 hours, appointment only, temporary closures, special hours).
 *  - The status of one service occurrence (independent from opening hours).
 *
 * Time zone arithmetic reuses the existing helpers of ministry attendance.
 */

import { addDays, daysBetween, isHhmm, isYmd, isValidTimeZone, localHhmm, localYmd, weekdayOf, zonedLocalToUtc } from '../ministry-attendance/attendance-time';

export { addDays, daysBetween, isHhmm, isYmd, isValidTimeZone, localHhmm, localYmd, weekdayOf, zonedLocalToUtc };

/* =============================================================== recurrence */

export const RECURRENCE_TYPES = ['once', 'daily', 'weekly', 'biweekly', 'monthly', 'yearly', 'weekdays', 'custom'] as const;
export type RecurrenceType = (typeof RECURRENCE_TYPES)[number];

export interface Recurrence {
  type: RecurrenceType;
  /** custom: every N units. */
  interval?: number;
  unit?: 'day' | 'week' | 'month';
  /** 0 = Sunday … 6 = Saturday (weekly, biweekly, weekdays, custom weeks). */
  weekdays?: number[];
  /** monthly: same day of the month, or the same weekday position (2nd Tuesday; 5 = last). */
  monthlyMode?: 'day' | 'nth';
  endDate?: string | null;
}

/** Position of a weekday in its month: 1..5 (5 = fifth). */
export function weekPos(ymd: string): number {
  return Math.ceil(Number(ymd.slice(8, 10)) / 7);
}
/** Is this the last such weekday of its month? */
export function isLastWeekday(ymd: string): boolean {
  return addDays(ymd, 7).slice(5, 7) !== ymd.slice(5, 7);
}
/** The monthly "nth" rule of a start date: 1..4, or 5 meaning "last". */
export function nthOfMonth(ymd: string): number {
  const p = weekPos(ymd);
  return p >= 5 ? 5 : p;
}
function monthIndex(ymd: string): number {
  return Number(ymd.slice(0, 4)) * 12 + Number(ymd.slice(5, 7)) - 1;
}
function weekStart(ymd: string): string {
  return addDays(ymd, -weekdayOf(ymd));
}

/** Does a series that starts on `start` occur on `ymd`? */
export function occursOn(r: Recurrence, start: string, ymd: string): boolean {
  if (ymd < start) return false;
  if (r.endDate && ymd > r.endDate) return false;
  const days = r.weekdays && r.weekdays.length ? r.weekdays : [weekdayOf(start)];
  switch (r.type) {
    case 'once':
      return ymd === start;
    case 'daily':
      return true;
    case 'weekly':
    case 'weekdays':
      return days.includes(weekdayOf(ymd));
    case 'biweekly':
      return days.includes(weekdayOf(ymd)) && (daysBetween(weekStart(start), weekStart(ymd)) / 7) % 2 === 0;
    case 'monthly':
      return monthlyMatch(r, start, ymd, 1);
    case 'yearly':
      return ymd.slice(5) === start.slice(5);
    case 'custom': {
      const n = Math.max(1, Math.min(52, Math.floor(r.interval ?? 1)));
      if (r.unit === 'week') return days.includes(weekdayOf(ymd)) && (daysBetween(weekStart(start), weekStart(ymd)) / 7) % n === 0;
      if (r.unit === 'month') return monthlyMatch(r, start, ymd, n);
      return daysBetween(start, ymd) % n === 0;
    }
    default:
      return false;
  }
}

function monthlyMatch(r: Recurrence, start: string, ymd: string, every: number): boolean {
  if ((monthIndex(ymd) - monthIndex(start)) % every !== 0) return false;
  if (r.monthlyMode === 'nth') {
    if (weekdayOf(ymd) !== weekdayOf(start)) return false;
    const rule = nthOfMonth(start);
    return rule === 5 ? isLastWeekday(ymd) : weekPos(ymd) === rule;
  }
  return ymd.slice(8, 10) === start.slice(8, 10);
}

/** Local dates (inclusive) between from and to. At most 800 days are scanned. */
export function datesBetween(r: Recurrence, start: string, from: string, to: string): string[] {
  const out: string[] = [];
  const first = from < start ? start : from;
  const last = r.endDate && r.endDate < to ? r.endDate : to;
  const span = Math.min(daysBetween(first, last), 800);
  for (let i = 0; i <= span; i++) {
    const d = addDays(first, i);
    if (occursOn(r, start, d)) out.push(d);
  }
  return out;
}

/** UTC start and end of an occurrence. End at or before start = continues past midnight. */
export function occurrenceInstants(ymd: string, startTime: string, endTime: string, tz: string): { startsAt: Date; endsAt: Date; overnight: boolean } {
  const startsAt = zonedLocalToUtc(ymd, startTime, tz);
  const overnight = endTime <= startTime;
  const endsAt = zonedLocalToUtc(overnight ? addDays(ymd, 1) : ymd, endTime, tz);
  return { startsAt, endsAt, overnight };
}

/** Plain-language recurrence ("Every Sunday", "Every 2 weeks on Tue, Thu"…). */
export function describeRecurrence(r: Recurrence, start: string): string {
  const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const short = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const days = (r.weekdays && r.weekdays.length ? r.weekdays : [weekdayOf(start)]).slice().sort();
  const list = days.length === 1 ? names[days[0]] : days.map((d) => short[d]).join(', ');
  const ord = ['', '1st', '2nd', '3rd', '4th', 'last'];
  const dom = Number(start.slice(8, 10));
  const monthly = r.monthlyMode === 'nth' ? `${ord[nthOfMonth(start)]} ${names[weekdayOf(start)]}` : `day ${dom}`;
  switch (r.type) {
    case 'once':
      return 'One time';
    case 'daily':
      return 'Every day';
    case 'weekly':
    case 'weekdays':
      return days.length === 7 ? 'Every day' : `Every ${list}`;
    case 'biweekly':
      return `Every other ${list}`;
    case 'monthly':
      return `Monthly on the ${monthly}`;
    case 'yearly':
      return 'Every year';
    case 'custom': {
      const n = Math.max(1, Math.floor(r.interval ?? 1));
      if (r.unit === 'week') return `Every ${n} weeks on ${list}`;
      if (r.unit === 'month') return `Every ${n} months on the ${monthly}`;
      return `Every ${n} days`;
    }
    default:
      return '';
  }
}

/* ============================================================ opening hours */

export type DayMode = 'open' | 'closed' | '24h' | 'appointment';
export interface Period {
  open: string;
  close: string;
}
export interface DayHours {
  day: number;
  mode: DayMode;
  periods: Period[];
}
export interface HoursException {
  closed: boolean;
  startsAt: Date;
  endsAt: Date;
  /** special hours: the periods that apply on each local day the exception covers. */
  periods?: Period[];
  title?: string;
  publicNote?: string;
}

interface Interval {
  start: number;
  end: number;
  allDay: boolean;
}

/** Effective intervals (UTC ms) from `fromYmd` for `days` days. */
export function openIntervals(week: DayHours[], tz: string, fromYmd: string, days: number, exceptions: HoursException[]): Interval[] {
  const byDay = new Map(week.map((d) => [d.day, d]));
  const special = exceptions.filter((e) => !e.closed);
  const closures = exceptions.filter((e) => e.closed);
  let list: Interval[] = [];
  for (let i = 0; i < days; i++) {
    const ymd = addDays(fromYmd, i);
    const dayStart = zonedLocalToUtc(ymd, '00:00', tz).getTime();
    const dayEnd = zonedLocalToUtc(addDays(ymd, 1), '00:00', tz).getTime();
    const sp = special.find((e) => e.startsAt.getTime() < dayEnd && e.endsAt.getTime() > dayStart);
    const d = byDay.get(weekdayOf(ymd));
    if (sp) {
      for (const p of sp.periods ?? []) list.push(periodInterval(ymd, p, tz));
      continue;
    }
    if (!d) continue;
    if (d.mode === '24h') list.push({ start: dayStart, end: dayEnd, allDay: true });
    else if (d.mode === 'open') for (const p of d.periods) list.push(periodInterval(ymd, p, tz));
  }
  // Closures cut the intervals they overlap.
  for (const c of closures) {
    const cs = c.startsAt.getTime();
    const ce = c.endsAt.getTime();
    const next: Interval[] = [];
    for (const iv of list) {
      if (iv.end <= cs || iv.start >= ce) next.push(iv);
      else {
        if (iv.start < cs) next.push({ ...iv, end: cs, allDay: false });
        if (iv.end > ce) next.push({ ...iv, start: ce, allDay: false });
      }
    }
    list = next;
  }
  list.sort((a, b) => a.start - b.start);
  // Merge touching / overlapping periods (an overnight period meeting the next day's opening).
  const merged: Interval[] = [];
  for (const iv of list) {
    const last = merged[merged.length - 1];
    if (last && iv.start <= last.end) {
      last.end = Math.max(last.end, iv.end);
      last.allDay = last.allDay && iv.allDay;
    } else merged.push({ ...iv });
  }
  return merged;
}

function periodInterval(ymd: string, p: Period, tz: string): Interval {
  const start = zonedLocalToUtc(ymd, p.open, tz).getTime();
  const end = zonedLocalToUtc(p.close <= p.open ? addDays(ymd, 1) : ymd, p.close, tz).getTime();
  return { start, end, allDay: false };
}

export const OPENING_STATES = ['open', 'closed', 'opening_soon', 'closing_soon', 'open_24h', 'appointment', 'temporarily_closed', 'unavailable'] as const;
export type OpeningState = (typeof OPENING_STATES)[number];

export interface OpeningStatus {
  state: OpeningState;
  /** When the current open period ends (open, closing soon). */
  closesAt: string | null;
  /** Next opening (closed, opening soon, temporarily closed). */
  opensAt: string | null;
  /** Minutes until closesAt / opensAt (soon states). */
  minutes: number | null;
  /** The closure that is in effect (temporarily closed). */
  closure: { title: string; note: string; until: string } | null;
  /** Today's hours as local periods ("08:00"–"17:00"), or a mode. */
  today: { mode: DayMode | 'special' | 'closure' | 'none'; periods: Period[] };
}

/**
 * Status at `now`. `week` empty / never configured → "unavailable" (never a
 * false "Closed"). Thresholds in minutes.
 */
export function openingStatus(now: Date, tz: string, week: DayHours[] | null, exceptions: HoursException[], soon = { opening: 30, closing: 30 }): OpeningStatus {
  const configured = Boolean(week && week.some((d) => d.mode !== 'closed' || d.periods.length));
  const ymd = localYmd(now, tz);
  const t = now.getTime();
  const active = exceptions.filter((e) => e.startsAt.getTime() <= t && e.endsAt.getTime() > t);
  const closure = active.find((e) => e.closed) ?? null;
  const todayInfo = todayHours(week ?? [], ymd, tz, exceptions);
  const base = { closesAt: null, opensAt: null, minutes: null, closure: null, today: todayInfo };
  if (!configured && !exceptions.some((e) => !e.closed)) {
    return closure ? { ...base, state: 'temporarily_closed', closure: closureInfo(closure, null) } : { ...base, state: 'unavailable' };
  }
  const ivs = openIntervals(week ?? [], tz, addDays(ymd, -1), 16, exceptions);
  const cur = ivs.find((iv) => iv.start <= t && iv.end > t);
  if (cur) {
    const closesAt = new Date(cur.end);
    const mins = Math.ceil((cur.end - t) / 60000);
    if (cur.end - t >= 24 * 3600_000 || (cur.allDay && mins > soon.closing)) {
      return { ...base, state: 'open_24h', closesAt: closesAt.toISOString(), minutes: mins };
    }
    return { ...base, state: mins <= soon.closing ? 'closing_soon' : 'open', closesAt: closesAt.toISOString(), minutes: mins };
  }
  const next = ivs.find((iv) => iv.start > t) ?? null;
  const opensAt = next ? new Date(next.start).toISOString() : null;
  const minsToOpen = next ? Math.ceil((next.start - t) / 60000) : null;
  if (closure) return { ...base, state: 'temporarily_closed', opensAt, minutes: minsToOpen, closure: closureInfo(closure, opensAt) };
  if (todayInfo.mode === 'appointment') return { ...base, state: 'appointment', opensAt, minutes: minsToOpen };
  if (minsToOpen !== null && minsToOpen <= soon.opening) return { ...base, state: 'opening_soon', opensAt, minutes: minsToOpen };
  return { ...base, state: 'closed', opensAt, minutes: minsToOpen };
}

function closureInfo(c: HoursException, reopens: string | null) {
  return { title: c.title ?? '', note: c.publicNote ?? '', until: reopens ?? c.endsAt.toISOString() };
}

function todayHours(week: DayHours[], ymd: string, tz: string, exceptions: HoursException[]): OpeningStatus['today'] {
  const dayStart = zonedLocalToUtc(ymd, '00:00', tz).getTime();
  const dayEnd = zonedLocalToUtc(addDays(ymd, 1), '00:00', tz).getTime();
  const fullClosure = exceptions.find((e) => e.closed && e.startsAt.getTime() <= dayStart && e.endsAt.getTime() >= dayEnd);
  if (fullClosure) return { mode: 'closure', periods: [] };
  const sp = exceptions.find((e) => !e.closed && e.startsAt.getTime() < dayEnd && e.endsAt.getTime() > dayStart);
  if (sp) return { mode: 'special', periods: sp.periods ?? [] };
  const d = week.find((x) => x.day === weekdayOf(ymd));
  if (!d) return { mode: 'none', periods: [] };
  return { mode: d.mode, periods: d.mode === 'open' || d.mode === 'appointment' ? d.periods : [] };
}

/* =========================================================== service status */

export const SERVICE_STATES = [
  'upcoming',
  'starting_soon',
  'registration_open',
  'registration_closed',
  'in_progress',
  'ending_soon',
  'completed',
  'cancelled',
  'rescheduled',
  'postponed',
] as const;
export type ServiceState = (typeof SERVICE_STATES)[number];

/** Anything with a start, an end and a status (database rows included). */
export interface OccurrenceLike {
  startsAt?: Date | string | null;
  endsAt?: Date | string | null;
  status?: string | null;
  [k: string]: unknown;
}
const ms = (d: unknown) => new Date(d as string).getTime();
export interface RegistrationRule {
  mode: 'none' | 'optional' | 'required';
  /** Hours before start the registration opens (null = as soon as published). */
  opensHoursBefore?: number | null;
  /** Minutes before start the registration closes (0 = at start). */
  closesMinutesBefore?: number | null;
  full?: boolean;
}

export interface ServiceStatus {
  state: ServiceState;
  minutes: number | null;
}

export function serviceStatus(now: Date, occ: OccurrenceLike, reg: RegistrationRule | null, soon = { starting: 30, ending: 15 }): ServiceStatus {
  const st = String(occ.status ?? 'scheduled');
  if (st === 'cancelled' || st === 'postponed') return { state: st, minutes: null };
  const t = now.getTime();
  const s = ms(occ.startsAt);
  const e = ms(occ.endsAt);
  if (t >= e) return { state: 'completed', minutes: null };
  if (t >= s) {
    const left = Math.ceil((e - t) / 60000);
    return { state: left <= soon.ending ? 'ending_soon' : 'in_progress', minutes: left };
  }
  const until = Math.ceil((s - t) / 60000);
  if (until <= soon.starting) return { state: 'starting_soon', minutes: until };
  if (st === 'rescheduled') return { state: 'rescheduled', minutes: until };
  if (reg && reg.mode !== 'none') {
    const opens = reg.opensHoursBefore ? s - reg.opensHoursBefore * 3600_000 : -Infinity;
    const closes = s - Math.max(0, reg.closesMinutesBefore ?? 0) * 60000;
    if (t >= opens && t < closes && !reg.full) return { state: 'registration_open', minutes: until };
    if (t >= closes || reg.full) return { state: 'registration_closed', minutes: until };
  }
  return { state: 'upcoming', minutes: until };
}

/** Can people register for this occurrence right now? (server rule) */
export function registrationOpen(now: Date, occ: OccurrenceLike, reg: RegistrationRule): boolean {
  if (reg.mode === 'none') return false;
  if (['cancelled', 'postponed'].includes(String(occ.status ?? ''))) return false;
  const t = now.getTime();
  const s = ms(occ.startsAt);
  const opens = reg.opensHoursBefore ? s - reg.opensHoursBefore * 3600_000 : -Infinity;
  const closes = s - Math.max(0, reg.closesMinutesBefore ?? 0) * 60000;
  return t >= opens && t < closes;
}

/* ============================================================ validation */

export function cleanPeriods(raw: unknown, max = 6): Period[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, max)
    .map((p: any) => ({ open: String(p?.open ?? ''), close: String(p?.close ?? '') }))
    .filter((p) => isHhmm(p.open) && isHhmm(p.close) && p.open !== p.close);
}
