/**
 * Smart Check-in rules with no database: attendance windows and display
 * states, rotating QR tokens, short-lived check-in passes, member identity
 * passes, trusted-device tokens, lateness, and display settings.
 */

import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';

/* ---------------------------------------------------------------- secrets */

/** Without a configured secret, a random per-process one is used (codes then stop working after a restart). */
const PROCESS_SECRET = randomBytes(32).toString('hex');
function secret(): string {
  return process.env.CHECKIN_SECRET || process.env.JWT_SECRET || PROCESS_SECRET;
}
function mac(data: Buffer | string, len = 32): Buffer {
  return createHmac('sha256', secret()).update(data).digest().subarray(0, len);
}
export function sha(s: string): string {
  return createHash('sha256').update(s).digest('hex');
}
/**
 * Reusable screen link token, derived from the screen id and a random nonce
 * with the server secret. Only its SHA-256 is stored; administrators can
 * copy the link again at any time; regenerating changes the nonce.
 */
export function displayToken(displayId: string, nonce: string): string {
  return mac(`display:${displayId}:${nonce}`, 32).toString('base64url');
}
export function randomToken(bytes = 24): string {
  return randomBytes(bytes).toString('base64url');
}
function safeEq(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && timingSafeEqual(a, b);
}

/* ----------------------------------------------------------- attendance window */

export interface WindowInput {
  startsAt: Date;
  endsAt: Date;
  status?: string | null;
  opensMinutesBefore: number;
  closesMinutesAfter: number;
  override?: 'open' | 'closed' | null;
  overrideAt?: Date | null;
}

export type SessionState = 'upcoming' | 'open' | 'closing_soon' | 'closed' | 'cancelled';

export interface WindowInfo {
  opensAt: Date;
  closesAt: Date;
  state: SessionState;
  /** Minutes until the window opens (upcoming) or closes (open / closing soon). */
  minutes: number | null;
}

/**
 * When attendance is open for one occurrence. A manual "open" starts the
 * window now (it never extends the closing time); a manual "closed" ends it.
 */
export function attendanceWindow(now: Date, w: WindowInput, closingSoonMinutes = 10): WindowInfo {
  let opensAt = new Date(w.startsAt.getTime() - Math.max(0, w.opensMinutesBefore) * 60000);
  const closesAt = new Date(w.endsAt.getTime() + Math.max(0, w.closesMinutesAfter) * 60000);
  const t = now.getTime();
  if (w.status === 'cancelled' || w.status === 'postponed') return { opensAt, closesAt, state: 'cancelled', minutes: null };
  if (w.override === 'closed') return { opensAt, closesAt, state: 'closed', minutes: null };
  if (w.override === 'open' && w.overrideAt && w.overrideAt.getTime() < opensAt.getTime()) opensAt = new Date(Math.min(w.overrideAt.getTime(), opensAt.getTime()));
  if (t < opensAt.getTime()) return { opensAt, closesAt, state: 'upcoming', minutes: Math.ceil((opensAt.getTime() - t) / 60000) };
  if (t >= closesAt.getTime()) return { opensAt, closesAt, state: 'closed', minutes: null };
  const left = Math.ceil((closesAt.getTime() - t) / 60000);
  return { opensAt, closesAt, state: left <= closingSoonMinutes ? 'closing_soon' : 'open', minutes: left };
}

export const isOpen = (s: SessionState) => s === 'open' || s === 'closing_soon';

/* ------------------------------------------------------------- lateness */

/**
 * Same rule as ministry attendance, at whole-minute precision: arrival in a
 * later minute than start + grace is late by the minutes elapsed since the
 * start (9:00 start, 0 grace, 9:01 arrival → 1 minute late).
 */
export function lateness(arrival: Date, start: Date, graceMinutes = 0): { late: boolean; lateMinutes: number } {
  const a = Math.floor(arrival.getTime() / 60000);
  const s = Math.floor(start.getTime() / 60000);
  const g = Math.max(0, Math.floor(graceMinutes));
  if (a - s <= g) return { late: false, lateMinutes: 0 };
  return { late: true, lateMinutes: a - s };
}

/* --------------------------------------------------------------- QR token */

/**
 * Rotating QR token: occurrence id (12 bytes) + rotation window (4 bytes) +
 * 8-byte HMAC → 32 characters. No personal data, no credentials. Valid for
 * the current and previous window so a code shown just before a rotation
 * still works.
 */
export function signQr(occurrenceId: string, now: number, rotateSeconds: number): { token: string; expiresAt: Date; window: number } {
  const step = Math.max(15, rotateSeconds) * 1000;
  const window = Math.floor(now / step);
  const body = Buffer.alloc(16);
  Buffer.from(occurrenceId, 'hex').copy(body, 0, 0, 12);
  body.writeUInt32BE(window >>> 0, 12);
  const token = Buffer.concat([body, mac(Buffer.concat([Buffer.from('qr'), body]), 8)]).toString('base64url');
  return { token, expiresAt: new Date((window + 1) * step), window };
}

export function verifyQr(token: string, now: number, rotateSeconds: number): { occurrenceId: string } | { error: 'invalid' | 'expired' } {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{30,40}$/.test(token)) return { error: 'invalid' };
  const raw = Buffer.from(token, 'base64url');
  if (raw.length !== 24) return { error: 'invalid' };
  const body = raw.subarray(0, 16);
  if (!safeEq(raw.subarray(16), mac(Buffer.concat([Buffer.from('qr'), body]), 8))) return { error: 'invalid' };
  const step = Math.max(15, rotateSeconds) * 1000;
  const current = Math.floor(now / step);
  const w = body.readUInt32BE(12);
  if (w !== current && w !== current - 1) return { error: 'expired' };
  return { occurrenceId: body.subarray(0, 12).toString('hex') };
}

/* ------------------------------------------------------- generic signed passes */

function signPass(kind: string, payload: Record<string, unknown>, ttlMs: number, now = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ ...payload, k: kind, e: now + ttlMs })).toString('base64url');
  return `${body}.${mac(`${kind}.${body}`, 16).toString('base64url')}`;
}
function readPass<T>(kind: string, token: unknown, now = Date.now()): T | null {
  if (typeof token !== 'string' || token.length > 600) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const sigBuf = Buffer.from(sig, 'base64url');
  if (sigBuf.toString('base64url') !== sig) return null; // one spelling only
  if (!safeEq(sigBuf, mac(`${kind}.${body}`, 16))) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (p.k !== kind || typeof p.e !== 'number' || p.e < now) return null;
    return p as T;
  } catch {
    return null;
  }
}

/** After a valid scan: time to finish the check-in (it never bypasses the closing time). */
export function signCheckinPass(occurrenceId: string, minutes: number, now = Date.now()) {
  return signPass('pass', { o: occurrenceId }, Math.max(2, minutes) * 60000, now);
}
export function readCheckinPass(token: unknown, now = Date.now()): { o: string } | null {
  return readPass<{ o: string }>('pass', token, now);
}

/** Proof that a member verified their identity by email code for this check-in. */
export function signMemberPass(userId: string, organizationId: string, now = Date.now()) {
  return signPass('member', { u: userId, g: organizationId }, 30 * 60000, now);
}
export function readMemberPass(token: unknown, now = Date.now()): { u: string; g: string } | null {
  return readPass<{ u: string; g: string }>('member', token, now);
}

/* --------------------------------------------------------- display settings */

export const DISPLAY_MODES = ['standard', 'long_distance', 'maximum'] as const;
export type DisplayMode = (typeof DISPLAY_MODES)[number];
export const MODE_QR: Record<DisplayMode, number> = { standard: 40, long_distance: 70, maximum: 90 };

export interface DisplaySettings {
  mode: DisplayMode;
  /** QR size, % of the available screen height (25–90). */
  qrSize: number;
  qrPosition: 'left' | 'center' | 'right';
  qrPadding: number;
  qrLogo: boolean;
  nameSize: number;
  titleSize: number;
  textSize: number;
  scale: number;
  showBackground: boolean;
  backgroundOpacity: number;
  backgroundUrl: string;
  imagePosition: 'center' | 'top' | 'bottom' | 'left' | 'right';
  gradient: boolean;
  showLocation: boolean;
  primaryColor: string;
  secondaryColor: string;
  backgroundColor: string;
  textColor: string;
  welcome: string;
  instructions: string;
  footer: string;
  dateFormat: 'long' | 'short' | 'numeric';
  timeFormat: '12' | '24';
  language: 'en' | 'fr' | 'ht' | 'es';
}

export const DEFAULT_DISPLAY: DisplaySettings = {
  mode: 'standard',
  qrSize: 40,
  qrPosition: 'left',
  qrPadding: 4,
  qrLogo: false,
  nameSize: 100,
  titleSize: 100,
  textSize: 100,
  scale: 100,
  showBackground: true,
  backgroundOpacity: 100,
  backgroundUrl: '',
  imagePosition: 'center',
  gradient: true,
  showLocation: true,
  primaryColor: '#0b2a6b',
  secondaryColor: '#f5b70f',
  backgroundColor: '#0b1f4d',
  textColor: '#ffffff',
  welcome: '',
  instructions: '',
  footer: '',
  dateFormat: 'long',
  timeFormat: '12',
  language: 'en',
};

const HEX = /^#[0-9a-fA-F]{6}$/;
const num = (v: unknown, d: number, min: number, max: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : d;
};
const pick = <T extends string>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);
const text = (v: unknown, max: number, d: string) => (typeof v === 'string' ? v.trim().slice(0, max) : d);

/** Merge a partial update into display settings, keeping everything valid. */
export function cleanDisplay(prev: Partial<DisplaySettings> | null | undefined, patch: Record<string, unknown>, isOwnImage: (url: string) => string): DisplaySettings {
  const p = { ...DEFAULT_DISPLAY, ...(prev ?? {}) } as DisplaySettings;
  const mode = pick(patch.mode, DISPLAY_MODES, p.mode);
  const modeChanged = patch.mode !== undefined && patch.mode !== p.mode;
  return {
    mode,
    // Switching mode applies its default QR size unless a size is given too.
    qrSize: num(patch.qrSize ?? (modeChanged ? MODE_QR[mode] : p.qrSize), p.qrSize, 25, 90),
    qrPosition: pick(patch.qrPosition, ['left', 'center', 'right'] as const, p.qrPosition),
    qrPadding: num(patch.qrPadding ?? p.qrPadding, 4, 4, 12),
    qrLogo: typeof patch.qrLogo === 'boolean' ? patch.qrLogo : p.qrLogo,
    nameSize: num(patch.nameSize ?? p.nameSize, 100, 50, 200),
    titleSize: num(patch.titleSize ?? p.titleSize, 100, 50, 200),
    textSize: num(patch.textSize ?? p.textSize, 100, 50, 200),
    scale: num(patch.scale ?? p.scale, 100, 50, 150),
    showBackground: typeof patch.showBackground === 'boolean' ? patch.showBackground : modeChanged ? mode === 'standard' : p.showBackground,
    backgroundOpacity: num(patch.backgroundOpacity ?? p.backgroundOpacity, 100, 0, 100),
    backgroundUrl: patch.backgroundUrl !== undefined && patch.backgroundUrl !== p.backgroundUrl ? isOwnImage(String(patch.backgroundUrl ?? '')) : p.backgroundUrl,
    imagePosition: pick(patch.imagePosition, ['center', 'top', 'bottom', 'left', 'right'] as const, p.imagePosition),
    gradient: typeof patch.gradient === 'boolean' ? patch.gradient : p.gradient,
    showLocation: typeof patch.showLocation === 'boolean' ? patch.showLocation : p.showLocation,
    primaryColor: HEX.test(String(patch.primaryColor)) ? String(patch.primaryColor) : p.primaryColor,
    secondaryColor: HEX.test(String(patch.secondaryColor)) ? String(patch.secondaryColor) : p.secondaryColor,
    backgroundColor: HEX.test(String(patch.backgroundColor)) ? String(patch.backgroundColor) : p.backgroundColor,
    textColor: HEX.test(String(patch.textColor)) ? String(patch.textColor) : p.textColor,
    welcome: text(patch.welcome, 120, p.welcome),
    instructions: text(patch.instructions, 200, p.instructions),
    footer: text(patch.footer, 120, p.footer),
    dateFormat: pick(patch.dateFormat, ['long', 'short', 'numeric'] as const, p.dateFormat),
    timeFormat: pick(patch.timeFormat, ['12', '24'] as const, p.timeFormat),
    language: pick(patch.language, ['en', 'fr', 'ht', 'es'] as const, p.language),
  };
}

/** WCAG relative luminance contrast ratio between two hex colors. */
export function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

/** Great-circle distance in meters (optional location check, with consent). */
export function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371000;
  const toR = (d: number) => (d * Math.PI) / 180;
  const dLat = toR(b.lat - a.lat);
  const dLng = toR(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toR(a.lat)) * Math.cos(toR(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
