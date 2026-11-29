/** Date formatting and "Add to Calendar" for the public invitation page. */

function valid(d?: string | null): Date | null {
  if (!d) return null;
  const x = new Date(d);
  return Number.isNaN(x.getTime()) ? null : x;
}

function safeZone(tz?: string | null): string | undefined {
  if (!tz) return undefined;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return undefined;
  }
}

export function formatDay(d: string | null | undefined, tz: string | null | undefined, locale: string): string {
  const x = valid(d);
  return x ? x.toLocaleDateString(locale, { weekday: "long", month: "short", day: "numeric", year: "numeric", timeZone: safeZone(tz) }) : "";
}

export function formatTimeRange(start: string | null | undefined, end: string | null | undefined, tz: string | null | undefined, locale: string): string {
  const s = valid(start);
  if (!s) return "";
  const zone = safeZone(tz);
  const opt: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit", timeZone: zone };
  const e = valid(end);
  const sameDay = e && formatDay(start, tz, locale) === formatDay(end, tz, locale);
  if (!e) return s.toLocaleTimeString(locale, opt);
  if (sameDay) return `${s.toLocaleTimeString(locale, opt)} – ${e.toLocaleTimeString(locale, opt)}`;
  return `${s.toLocaleTimeString(locale, opt)} – ${e.toLocaleString(locale, { ...opt, month: "short", day: "numeric" })}`;
}

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const esc = (v: string) => v.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/[,;]/g, (m) => `\\${m}`);

export interface CalendarItem {
  title: string;
  start: string | null;
  end: string | null;
  location: string;
  details: string;
  reference: string;
}

function range(item: CalendarItem): [Date, Date] | null {
  const s = valid(item.start);
  if (!s) return null;
  return [s, valid(item.end) ?? new Date(s.getTime() + 90 * 60_000)];
}

export function canAddToCalendar(item: CalendarItem): boolean {
  return Boolean(range(item));
}

export function googleCalendarUrl(item: CalendarItem): string | null {
  const r = range(item);
  if (!r) return null;
  const q = new URLSearchParams({ action: "TEMPLATE", text: item.title, dates: `${stamp(r[0])}/${stamp(r[1])}`, details: item.details, location: item.location });
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
}

/** Download an .ics file (works with Apple Calendar, Outlook and most phones). */
export function downloadIcs(item: CalendarItem): void {
  const r = range(item);
  if (!r) return;
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Fockis//Invitations//EN",
    "BEGIN:VEVENT",
    `UID:${item.reference || stamp(r[0])}@fockis`,
    `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(r[0])}`,
    `DTEND:${stamp(r[1])}`,
    `SUMMARY:${esc(item.title)}`,
    item.location ? `LOCATION:${esc(item.location)}` : "",
    item.details ? `DESCRIPTION:${esc(item.details)}` : "",
    "END:VEVENT",
    "END:VCALENDAR",
  ]
    .filter(Boolean)
    .join("\r\n");
  const href = URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = href;
  a.download = `${item.title.replace(/[^\w-]+/g, "-").slice(0, 60) || "invitation"}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(href), 1000);
}
