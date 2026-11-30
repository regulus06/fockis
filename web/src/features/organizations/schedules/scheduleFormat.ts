/**
 * Formatting shared by the admin screens and every public template: times in
 * the organization's time zone (never the visitor's), plain-language status
 * lines, and a clock synchronized with the server.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import type { DayHours, OpeningState, Participation, Period, PublicOpening, ServiceState } from "./schedulesApi";

export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "14:30" → "2:30 PM" (12-hour) or "14:30". */
export function clock(hhmm: string, format: "12" | "24" = "12"): string {
  if (!/^\d{2}:\d{2}$/.test(hhmm)) return hhmm;
  if (format === "24") return hhmm;
  const [h, m] = hhmm.split(":").map(Number);
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}

export function range(a: string, b: string, format: "12" | "24" = "12"): string {
  return `${clock(a, format)} – ${clock(b, format)}`;
}

function zoneOk(tz: string): string | undefined {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return undefined;
  }
}

/** Instant → "2:30 PM" in the given zone. */
export function timeIn(iso: string | null | undefined, tz: string, format: "12" | "24" = "12"): string {
  if (!iso) return "";
  return new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: format === "12", timeZone: zoneOk(tz) });
}

/** Instant → "Sun, Dec 7, 2026" in the given zone. */
export function dateIn(iso: string | null | undefined, tz: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric", year: "numeric" }): string {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("en-US", { ...opts, timeZone: zoneOk(tz) });
}

/** "YYYY-MM-DD" → "Sun, Dec 7, 2026" (calendar date, no zone shift). */
export function ymdLabel(ymd: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric", year: "numeric" }): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ymd;
  return new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { ...opts, timeZone: "UTC" });
}

export function addDays(ymd: string, n: number): string {
  return new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
}
export function weekdayOf(ymd: string): number {
  return new Date(`${ymd}T00:00:00Z`).getUTCDay();
}

/** Local calendar date of an instant in a zone. */
export function ymdIn(date: Date, tz: string): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: zoneOk(tz), year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
  return p.slice(0, 10);
}

export function periodsText(periods: Period[], format: "12" | "24" = "12"): string {
  return periods.map((p) => range(p.open, p.close, format)).join(" and ");
}

export function dayText(d: DayHours | undefined, format: "12" | "24" = "12"): string {
  if (!d || d.mode === "closed") return "Closed";
  if (d.mode === "24h") return "Open 24 hours";
  if (d.mode === "appointment") return d.periods.length ? `By appointment · ${periodsText(d.periods, format)}` : "By appointment only";
  return periodsText(d.periods, format) || "Closed";
}

export function duration(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined) return "";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h < 24) return m ? `${h} h ${m} min` : `${h} hour${h === 1 ? "" : "s"}`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? "" : "s"}`;
}

/** Minutes from `now` until an instant (rounded up). */
export function minutesUntil(iso: string | null | undefined, now: number): number | null {
  if (!iso) return null;
  return Math.max(0, Math.ceil((new Date(iso).getTime() - now) / 60000));
}

/** "tomorrow at 8:00 AM" / "Monday at 8:00 AM" / "Dec 24 at 9:00 AM" (organization zone). */
export function whenText(iso: string | null | undefined, tz: string, now: number, format: "12" | "24" = "12"): string {
  if (!iso) return "";
  const today = ymdIn(new Date(now), tz);
  const day = ymdIn(new Date(iso), tz);
  const t = timeIn(iso, tz, format);
  if (day === today) return `today at ${t}`;
  if (day === addDays(today, 1)) return `tomorrow at ${t}`;
  const diff = (Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000;
  if (diff > 0 && diff < 7) return `${DAY_NAMES[weekdayOf(day)]} at ${t}`;
  return `${dateIn(iso, tz, { month: "short", day: "numeric" })} at ${t}`;
}

export const OPENING_LABEL: Record<OpeningState, string> = {
  open: "Open Now",
  closed: "Closed",
  opening_soon: "Opening Soon",
  closing_soon: "Closing Soon",
  open_24h: "Open 24 Hours",
  appointment: "By Appointment Only",
  temporarily_closed: "Temporarily Closed",
  unavailable: "Hours Not Available",
  hidden: "",
};

/**
 * Status line recomputed every tick from the server's answer: the server
 * decides the state; the client only counts minutes down between refreshes.
 */
export function openingLine(o: PublicOpening, tz: string, now: number, format: "12" | "24" = "12", countdowns = true): { state: OpeningState; label: string; detail: string } {
  let state = o.state;
  const closesIn = minutesUntil(o.closesAt, now);
  const opensIn = minutesUntil(o.opensAt, now);
  // Crossing a boundary between two refreshes: show the soon-state, the next refresh confirms.
  if ((state === "open" || state === "closing_soon") && closesIn !== null && closesIn <= 0) state = "closed";
  let detail = "";
  switch (state) {
    case "open":
      detail = o.closesAt ? `Closes at ${timeIn(o.closesAt, tz, format)}` : "";
      break;
    case "closing_soon":
      detail = countdowns && closesIn !== null ? `Closes in ${duration(closesIn)}` : `Closes at ${timeIn(o.closesAt, tz, format)}`;
      break;
    case "opening_soon":
      detail = countdowns && opensIn !== null ? `Opens in ${duration(opensIn)}` : `Opens at ${timeIn(o.opensAt, tz, format)}`;
      break;
    case "closed":
      detail = o.opensAt ? `Opens ${whenText(o.opensAt, tz, now, format)}` : "";
      break;
    case "temporarily_closed":
      detail = o.opensAt ? `Reopens ${whenText(o.opensAt, tz, now, format).replace(/ at .*/, "")}` : o.closure?.until ? `Until ${dateIn(o.closure.until, tz, { month: "short", day: "numeric" })}` : "";
      break;
    case "appointment":
      detail = "Contact us to book a time";
      break;
    default:
      detail = "";
  }
  return { state, label: OPENING_LABEL[state], detail };
}

export const SERVICE_LABEL: Record<ServiceState, string> = {
  upcoming: "Upcoming",
  starting_soon: "Starting Soon",
  registration_open: "Registration Open",
  registration_closed: "Registration Closed",
  in_progress: "In Progress",
  ending_soon: "Ending Soon",
  completed: "Completed",
  cancelled: "Cancelled",
  rescheduled: "Rescheduled",
  postponed: "Postponed",
};

export function serviceLine(o: { state: ServiceState; startsAt: string; endsAt: string; timeZone: string; rescheduledFrom?: string | null }, now: number, format: "12" | "24" = "12", countdowns = true): string {
  const toStart = minutesUntil(o.startsAt, now);
  const toEnd = minutesUntil(o.endsAt, now);
  switch (o.state) {
    case "starting_soon":
      return countdowns && toStart !== null ? `Starts in ${duration(toStart)}` : `Starts at ${timeIn(o.startsAt, o.timeZone, format)}`;
    case "in_progress":
      return `In Progress · Ends at ${timeIn(o.endsAt, o.timeZone, format)}`;
    case "ending_soon":
      return countdowns && toEnd !== null ? `Ending Soon · ${duration(toEnd)} remaining` : "Ending Soon";
    case "cancelled":
      return ymdIn(new Date(o.startsAt), o.timeZone) === ymdIn(new Date(now), o.timeZone) ? "Cancelled for today" : "Cancelled";
    case "rescheduled":
      return `Rescheduled to ${whenText(o.startsAt, o.timeZone, now, format)}`;
    case "postponed":
      return "Postponed";
    case "completed":
      return "Completed";
    default:
      return `Next ${whenText(o.startsAt, o.timeZone, now, format)}`;
  }
}

export const PARTICIPATION_LABEL: Record<Participation, string> = { in_person: "In Person", online: "Online", hybrid: "Hybrid" };

/**
 * Server-synchronized clock: `now` advances every `tickMs` from the server
 * time of the last response (device clocks can be wrong).
 */
export function useServerClock(serverTime: string | null | undefined, tickMs = 15000): number {
  const offset = useRef(0);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (serverTime) offset.current = new Date(serverTime).getTime() - Date.now();
    setNow(Date.now() + offset.current);
  }, [serverTime]);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now() + offset.current), tickMs);
    return () => window.clearInterval(t);
  }, [tickMs]);
  return now;
}

/** Loads data, refreshes it on an interval and when the tab becomes visible again. */
export function useRefreshing<T>(load: (signal: AbortSignal) => Promise<T>, deps: unknown[], everyMs = 60000) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((x) => x + 1), []);
  useEffect(() => {
    const c = new AbortController();
    setLoading(true);
    load(c.signal)
      .then((d) => {
        if (!c.signal.aborted) {
          setData(d);
          setError(null);
        }
      })
      .catch((e) => !c.signal.aborted && setError(e))
      .finally(() => !c.signal.aborted && setLoading(false));
    return () => c.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  useEffect(() => {
    if (!everyMs) return;
    const t = window.setInterval(refresh, everyMs);
    const onVis = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.clearInterval(t);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [everyMs, refresh]);
  return { data, error, loading, refresh };
}
