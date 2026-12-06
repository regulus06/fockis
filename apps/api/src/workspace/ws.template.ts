/**
 * ws.template.ts — pure helpers (no database):
 *
 *   renderTemplate   the safe email template engine: {{path}} variables from a
 *                    fixed whitelist and {{#if path}}…{{else}}…{{/if}} sections.
 *                    No code is ever evaluated; values are HTML-escaped; unknown
 *                    or unresolved variables are reported, never printed.
 *   sanitizeHtml     rich-text whitelist (b, i, u, lists, links, alignment)
 *   htmlToText       plain-text alternative
 *   buildIcs         RFC 5545 calendar invitation (stable UID, SEQUENCE)
 *   meetingSummary   deterministic meeting summary
 *   formatInZone / zonedToUtc / nextOccurrence   time-zone & DST-correct dates
 */

import { WS_METHOD_LABEL, type WsMethod } from "./ws.constants";

/* ================================================================ variables */

export const WS_VARIABLES = [
  "contact.firstName",
  "contact.lastName",
  "contact.fullName",
  "contact.email",
  "contact.phone",
  "contact.organization",
  "contact.title",
  "meeting.title",
  "meeting.reason",
  "meeting.date",
  "meeting.time",
  "meeting.location",
  "meeting.method",
  "nextMeeting.title",
  "nextMeeting.date",
  "nextMeeting.time",
  "nextMeeting.duration",
  "nextMeeting.timezone",
  "nextMeeting.location",
  "nextMeeting.method",
  "nextMeeting.link",
  "sender.firstName",
  "sender.fullName",
  "sender.email",
  "sender.organization",
  "sender.signature",
  "task.title",
  "task.dueDate",
  "reminder.title",
  "reminder.date",
  "reminder.time",
] as const;
export type WsVariable = (typeof WS_VARIABLES)[number];
const KNOWN = new Set<string>(WS_VARIABLES);

/** Values rendered as already-safe HTML (built by the server, never by users). */
const HTML_VALUES = new Set(["sender.signature"]);

export type TemplateContext = Partial<Record<WsVariable, string | null | undefined>>;

export interface RenderResult {
  subject: string;
  html: string;
  text: string;
  /** Variables used outside a condition that have no value (sending is blocked). */
  missing: string[];
  /** {{unknown.var}} written in the template. */
  unknown: string[];
}

export function escapeHtml(s: unknown): string {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
}

type Node = { t: "text"; v: string } | { t: "var"; v: string } | { t: "if"; v: string; yes: Node[]; no: Node[] };

/** Parses {{x}}, {{#if x}}, {{else}}, {{/if}}. Anything else in braces is an unknown variable. */
function parse(src: string): Node[] {
  const tokens = String(src ?? "").split(/(\{\{\s*[#/]?[^{}]*?\s*\}\})/g);
  const root: Node[] = [];
  const stack: { node: Extract<Node, { t: "if" }>; inElse: boolean }[] = [];
  const push = (n: Node) => {
    const top = stack[stack.length - 1];
    if (!top) root.push(n);
    else (top.inElse ? top.node.no : top.node.yes).push(n);
  };
  for (const tok of tokens) {
    if (!tok) continue;
    const m = tok.match(/^\{\{\s*(#if\s+|\/if|else)?\s*([^{}]*?)\s*\}\}$/);
    if (!m) {
      push({ t: "text", v: tok });
      continue;
    }
    const [, kw, name] = m;
    if (kw && kw.startsWith("#if")) {
      const node: Extract<Node, { t: "if" }> = { t: "if", v: name.trim(), yes: [], no: [] };
      push(node);
      stack.push({ node, inElse: false });
    } else if (kw === "else") {
      if (stack.length) stack[stack.length - 1].inElse = true;
    } else if (kw === "/if") {
      stack.pop();
    } else {
      push({ t: "var", v: name.trim() });
    }
  }
  return root;
}

function present(v: unknown): boolean {
  return v !== undefined && v !== null && String(v).trim() !== "" && String(v) !== "undefined" && String(v) !== "null";
}

function renderNodes(nodes: Node[], ctx: TemplateContext, html: boolean, out: { missing: Set<string>; unknown: Set<string> }, inIf: boolean): string {
  let s = "";
  for (const n of nodes) {
    if (n.t === "text") s += n.v;
    else if (n.t === "if") {
      if (!KNOWN.has(n.v)) out.unknown.add(n.v);
      const ok = KNOWN.has(n.v) && present(ctx[n.v as WsVariable]);
      s += renderNodes(ok ? n.yes : n.no, ctx, html, out, true);
    } else {
      if (!KNOWN.has(n.v)) {
        out.unknown.add(n.v);
        continue;
      }
      const v = ctx[n.v as WsVariable];
      if (!present(v)) {
        if (!inIf) out.missing.add(n.v);
        continue;
      }
      const raw = String(v);
      if (HTML_VALUES.has(n.v)) s += html ? raw : htmlToText(raw);
      else if (html && n.v.endsWith(".link") && /^https:\/\//i.test(raw)) s += `<a href="${escapeHtml(raw)}">${escapeHtml(raw)}</a>`;
      else s += html ? escapeHtml(raw) : raw;
    }
  }
  return s;
}

/** Fallbacks so greetings never read "Hello ,". */
export function withFallbacks(ctx: TemplateContext, language = "en"): TemplateContext {
  const friend: Record<string, string> = { en: "there", fr: "", ht: "", es: "" };
  const c = { ...ctx };
  if (!present(c["contact.fullName"])) c["contact.fullName"] = [c["contact.firstName"], c["contact.lastName"]].filter(present).join(" ") || undefined;
  if (!present(c["contact.firstName"])) c["contact.firstName"] = c["contact.fullName"] || friend[language] || undefined;
  if (!present(c["sender.signature"]) && present(c["sender.fullName"])) c["sender.signature"] = escapeHtml(c["sender.fullName"]);
  return c;
}

export function renderTemplate(tpl: { subject: string; body: string }, ctx: TemplateContext, language = "en"): RenderResult {
  const full = withFallbacks(ctx, language);
  const out = { missing: new Set<string>(), unknown: new Set<string>() };
  const subject = renderNodes(parse(tpl.subject), full, false, out, false).replace(/[\r\n]+/g, " ").replace(/\s{2,}/g, " ").trim();
  const body = renderNodes(parse(sanitizeHtml(tpl.body)), full, true, out, false);
  const html = tidy(body);
  return { subject, html, text: htmlToText(html), missing: [...out.missing], unknown: [...out.unknown] };
}

/** Remove empty paragraphs left by omitted sections and " ," artefacts. */
function tidy(html: string): string {
  return html
    .replace(/<p>\s*(<br\s*\/?>)?\s*<\/p>/gi, "")
    .replace(/ +([,.!?])/g, "$1")
    .trim();
}

/* ================================================================ sanitizer */

const ALLOWED = new Set(["p", "br", "b", "strong", "i", "em", "u", "ul", "ol", "li", "a", "div", "span", "h3", "h4", "blockquote"]);

/** Whitelist sanitizer for rich text written in the template editor. */
export function sanitizeHtml(input: string): string {
  let s = String(input ?? "");
  // drop dangerous blocks entirely
  s = s.replace(/<(script|style|iframe|object|embed|svg|math|template|noscript)[\s\S]*?<\/\1\s*>/gi, "");
  s = s.replace(/<!--[\s\S]*?-->/g, "");
  return s.replace(/<\/?([a-zA-Z0-9]+)([^>]*)>/g, (full, tagRaw: string, attrs: string) => {
    const tag = tagRaw.toLowerCase();
    if (!ALLOWED.has(tag)) return "";
    const closing = full.startsWith("</");
    if (closing) return `</${tag}>`;
    if (tag === "br") return "<br/>";
    let extra = "";
    if (tag === "a") {
      const href = attrs.match(/href\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i);
      const url = (href?.[2] ?? href?.[3] ?? href?.[4] ?? "").trim();
      if (/^(https?:\/\/|mailto:)/i.test(url) || /^\{\{\s*[a-zA-Z.]+\s*\}\}$/.test(url)) extra = ` href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer"`;
    }
    const align = attrs.match(/text-align\s*:\s*(left|right|center|justify)/i);
    if (align && ["p", "div", "h3", "h4", "li"].includes(tag)) extra += ` style="text-align:${align[1].toLowerCase()}"`;
    return `<${tag}${extra}>`;
  });
}

export function htmlToText(html: string): string {
  return String(html ?? "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h3|h4|blockquote)>/gi, "\n\n")
    .replace(/<li>/gi, "• ")
    .replace(/<\/li>/gi, "\n")
    .replace(/<a [^>]*href="([^"]+)"[^>]*>([^<]*)<\/a>/gi, (_m, href, label) => (label && label !== href ? `${label} (${href})` : href))
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Header-safe single line (subject, display names). */
export function headerSafe(s: unknown, max = 200): string {
  return String(s ?? "").replace(/[\r\n\0]+/g, " ").replace(/\s{2,}/g, " ").trim().slice(0, max);
}

export function validEmail(s: unknown): boolean {
  const v = String(s ?? "").trim();
  return v.length <= 200 && /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[a-z]{2,}$/i.test(v) && !/[\r\n]/.test(v);
}

export const normEmail = (s: unknown) => String(s ?? "").trim().toLowerCase();
/** Digits only, at least 7 (country code kept when present). */
export function normPhone(s: unknown): string {
  const d = String(s ?? "").replace(/\D+/g, "");
  return d.length >= 7 ? d.replace(/^00/, "") : "";
}

/* ================================================================== email */

export function emailLayout(bodyHtml: string, opts: { branding?: boolean; joinUrl?: string | null; joinLabel?: string; footerHtml?: string }): string {
  const head = opts.branding === false ? "" : `<tr><td style="background:#0b2a5b;padding:18px 24px;border-radius:8px 8px 0 0"><span style="font:700 22px Arial,sans-serif;color:#fff">Fockis</span></td></tr>`;
  const join = opts.joinUrl
    ? `<p style="margin:22px 0;text-align:center"><a href="${escapeHtml(opts.joinUrl)}" style="background:#0965cb;color:#fff;padding:12px 22px;border-radius:8px;font:700 15px Arial,sans-serif;text-decoration:none;display:inline-block">${escapeHtml(opts.joinLabel ?? "Join Fockis Meeting")}</a></p>`
    : "";
  return `<!doctype html><html><body style="margin:0;background:#f4f7fb;padding:24px 10px"><table role="presentation" width="100%" style="max-width:620px;margin:0 auto;background:#fff;border:1px solid #dfe6f1;border-radius:8px;border-collapse:separate">${head}<tr><td style="padding:22px 24px;font:15px/1.6 Arial,sans-serif;color:#102044">${bodyHtml}${join}</td></tr><tr><td style="padding:14px 24px;border-top:1px solid #eef2f8;font:12px/1.5 Arial,sans-serif;color:#5b6b86">${opts.footerHtml ?? ""}</td></tr></table></body></html>`;
}

/* ============================================================ calendar (ICS) */

const icsEsc = (s: string) => String(s ?? "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const icsDate = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
function fold(line: string): string {
  const out: string[] = [];
  let l = line;
  while (l.length > 74) {
    out.push(l.slice(0, 74));
    l = " " + l.slice(74);
  }
  out.push(l);
  return out.join("\r\n");
}

export function buildIcs(m: { uid: string; sequence: number; start: Date; durationMin: number; title: string; description?: string; location?: string; url?: string; organizerEmail: string; organizerName: string; attendeeEmail?: string; attendeeName?: string; cancel?: boolean }): string {
  const end = new Date(m.start.getTime() + m.durationMin * 60_000);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Fockis//Personal Workspace//EN",
    "CALSCALE:GREGORIAN",
    `METHOD:${m.cancel ? "CANCEL" : "REQUEST"}`,
    "BEGIN:VEVENT",
    `UID:${m.uid}`,
    `SEQUENCE:${m.sequence}`,
    `DTSTAMP:${icsDate(new Date())}`,
    `DTSTART:${icsDate(m.start)}`,
    `DTEND:${icsDate(end)}`,
    `SUMMARY:${icsEsc(m.title)}`,
    m.description ? `DESCRIPTION:${icsEsc(m.description)}` : "",
    m.location ? `LOCATION:${icsEsc(m.location)}` : "",
    m.url ? `URL:${icsEsc(m.url)}` : "",
    `ORGANIZER;CN=${icsEsc(m.organizerName)}:mailto:${m.organizerEmail}`,
    m.attendeeEmail ? `ATTENDEE;CN=${icsEsc(m.attendeeName ?? m.attendeeEmail)};ROLE=REQ-PARTICIPANT;RSVP=TRUE:mailto:${m.attendeeEmail}` : "",
    `STATUS:${m.cancel ? "CANCELLED" : "CONFIRMED"}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].filter(Boolean);
  return lines.map(fold).join("\r\n") + "\r\n";
}

/* ================================================================ summary */

export function meetingSummary(m: { contactName: string; startsAt: Date; timezone: string; method: string; reason: string; outcome: string; actions: string[]; agreements?: string; notes?: string; followUp: string; nextMeeting?: { startsAt: Date; timezone: string } | null; kind: "record" | "appointment" }, language = "en"): string {
  const when = `${formatInZone(m.startsAt, m.timezone, "date", language)} ${formatInZone(m.startsAt, m.timezone, "time", language)}`;
  const follow: Record<string, string> = {
    yes: m.nextMeeting ? `Next meeting scheduled for ${formatInZone(m.nextMeeting.startsAt, m.nextMeeting.timezone, "date", language)} at ${formatInZone(m.nextMeeting.startsAt, m.nextMeeting.timezone, "time", language)}.` : "Next meeting requested.",
    no: "No further meeting planned.",
    waiting: "Waiting for confirmation of a follow-up meeting.",
    later: "Follow-up to be decided later.",
  };
  const lines = [
    `${m.kind === "appointment" ? "Appointment" : "Meeting"} with ${m.contactName || "—"} on ${when} (${WS_METHOD_LABEL[m.method as WsMethod] ?? m.method}).`,
    m.reason ? `Reason: ${m.reason}.` : "",
    m.outcome ? `Outcome: ${m.outcome}.` : "",
    m.actions.length ? `Actions: ${m.actions.join("; ")}.` : "",
    m.agreements?.trim() ? `Agreements: ${m.agreements.trim()}` : "",
    m.notes?.trim() ? `Notes: ${m.notes.trim()}` : "",
    follow[m.followUp] ?? "",
  ];
  return lines.filter(Boolean).join("\n");
}

/* ============================================================ time & zones */

const LOCALE: Record<string, string> = { en: "en-US", fr: "fr-FR", ht: "fr-HT", es: "es-ES" };

export function validZone(tz: unknown): string {
  const z = String(tz ?? "").trim();
  if (!z) return "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: z });
    return z;
  } catch {
    return "UTC";
  }
}

export function formatInZone(d: Date, tz: string, part: "date" | "time" | "both", language = "en"): string {
  const loc = LOCALE[language] ?? "en-US";
  const zone = validZone(tz);
  if (part === "date") return new Intl.DateTimeFormat(loc, { timeZone: zone, weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(d);
  if (part === "time") return new Intl.DateTimeFormat(loc, { timeZone: zone, hour: "numeric", minute: "2-digit" }).format(d);
  return new Intl.DateTimeFormat(loc, { timeZone: zone, dateStyle: "full", timeStyle: "short" }).format(d);
}

/** Wall-clock parts of a UTC instant in a zone. */
export function zoneParts(d: Date, tz: string) {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: validZone(tz), hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short" });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday);
  return { y: +p.year, m: +p.month, d: +p.day, hh: +p.hour % 24, mm: +p.minute, wd };
}

/** UTC instant for a local wall-clock time (DST-aware; a skipped hour moves forward). */
export function zonedToUtc(y: number, m: number, d: number, hh: number, mm: number, tz: string): Date {
  const zone = validZone(tz);
  let guess = Date.UTC(y, m - 1, d, hh, mm);
  for (let i = 0; i < 3; i++) {
    const p = zoneParts(new Date(guess), zone);
    const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm);
    const diff = asUtc - Date.UTC(y, m - 1, d, hh, mm);
    if (diff === 0) break;
    guess -= diff;
  }
  return new Date(guess);
}

/** "YYYY-MM-DD" + "HH:MM" in a time zone → UTC instant (null when invalid). */
export function localToUtc(dateStr: unknown, timeStr: unknown, tz: string): Date | null {
  const dm = String(dateStr ?? "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const tm = String(timeStr ?? "").match(/^(\d{1,2}):(\d{2})$/);
  if (!dm || !tm) return null;
  const [y, mo, d, hh, mm] = [+dm[1], +dm[2], +dm[3], +tm[1], +tm[2]];
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || hh > 23 || mm > 59) return null;
  return zonedToUtc(y, mo, d, hh, mm, tz);
}

const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

export interface Recurrence {
  freq: "none" | "daily" | "weekly" | "monthly" | "yearly" | "weekdays" | "interval";
  interval?: number;
  weekdays?: number[];
  intervalMinutes?: number | null;
  until?: Date | null;
  count?: number | null;
  localTime?: string;
  dayOfMonth?: number | null;
}

/**
 * Next occurrence after `prev` keeping the same local wall-clock time across
 * DST changes. Monthly on the 29–31st uses the last day of shorter months.
 * Returns null when the rule has ended (until / count).
 */
export function nextOccurrence(prev: Date, r: Recurrence, tz: string, occurrencesSoFar: number): Date | null {
  if (!r || r.freq === "none") return null;
  if (r.count && occurrencesSoFar >= r.count) return null;
  const zone = validZone(tz);
  const step = Math.max(1, Math.floor(r.interval ?? 1));
  let next: Date;
  if (r.freq === "interval") {
    const mins = Math.max(15, Math.floor(r.intervalMinutes ?? 60));
    next = new Date(prev.getTime() + mins * 60_000);
  } else {
    const p = zoneParts(prev, zone);
    const [hh, mm] = /^\d{1,2}:\d{2}$/.test(r.localTime ?? "") ? (r.localTime as string).split(":").map(Number) : [p.hh, p.mm];
    let y = p.y,
      mo = p.m,
      d = p.d;
    const addDays = (n: number) => {
      const t = new Date(Date.UTC(y, mo - 1, d + n));
      y = t.getUTCFullYear();
      mo = t.getUTCMonth() + 1;
      d = t.getUTCDate();
    };
    if (r.freq === "daily") addDays(step);
    else if (r.freq === "weekly") addDays(7 * step);
    else if (r.freq === "weekdays") {
      const days = (r.weekdays ?? []).filter((x) => x >= 0 && x <= 6);
      if (!days.length) return null;
      let wd = p.wd;
      for (let i = 1; i <= 7; i++) {
        addDays(1);
        wd = (wd + 1) % 7;
        if (days.includes(wd)) break;
      }
    } else if (r.freq === "monthly" || r.freq === "yearly") {
      const target = r.dayOfMonth ?? p.d;
      if (r.freq === "monthly") {
        mo += step;
        while (mo > 12) {
          mo -= 12;
          y += 1;
        }
      } else y += step;
      d = Math.min(target, daysIn(y, mo));
    }
    next = zonedToUtc(y, mo, d, hh, mm, zone);
  }
  if (r.until && next.getTime() > new Date(r.until).getTime()) return null;
  return next;
}

/** When to send for the quick choices of the form. */
export function sendTimeFor(when: string, tz: string, custom?: string | null, now = new Date()): Date {
  switch (when) {
    case "15m":
      return new Date(now.getTime() + 15 * 60_000);
    case "30m":
      return new Date(now.getTime() + 30 * 60_000);
    case "1h":
      return new Date(now.getTime() + 60 * 60_000);
    case "tomorrow": {
      const p = zoneParts(new Date(now.getTime() + 86_400_000), tz);
      return zonedToUtc(p.y, p.m, p.d, 9, 0, tz);
    }
    case "custom": {
      const d = custom ? new Date(custom) : null;
      return d && !Number.isNaN(d.getTime()) ? d : now;
    }
    default:
      return now;
  }
}
