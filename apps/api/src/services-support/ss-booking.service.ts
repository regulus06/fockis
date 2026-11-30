/**
 * SsBookingService — appointments of Services & Support.
 *
 *  - Availability settings, date overrides and closures set by administrators.
 *  - Public calendar, time slots and the availability indicator.
 *  - Atomic reservations: one counter per slot and per day, incremented only
 *    while below capacity (the unique _id makes concurrent first bookings
 *    collide), so two customers can never take the same single-capacity slot.
 *  - Short holds while a customer finishes the form, released when they expire.
 *  - Deactivating dates or hours never cancels existing appointments silently:
 *    the administrator chooses to keep, reschedule or cancel them.
 */

import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { randomBytes } from "crypto";
import { Model, Types } from "mongoose";

import { actorId, hasPermission, isSuperAdmin, type Actor } from "../reports/utils/actor";
import {
  APPOINTMENT_METHODS,
  BOOKING_ACTIVE,
  CLOSURE_LABEL,
  CLOSURE_MODES,
  DEFAULT_SETTINGS,
  METHOD_LABEL,
  REFUSAL_TEXT,
  addDays,
  capacityOf,
  cleanDayPeriods,
  cleanSettings,
  closureActive,
  dayKey,
  dayPeriods,
  daySlots,
  dayState,
  fromMin,
  indicator,
  isHhmm,
  isYmd,
  localYmd,
  refusal,
  slotKey,
  toMin,
  zonedLocalToUtc,
  type AvailSettings,
  type Counts,
  type DayOverride,
  type Period,
} from "./ss-availability";
import { SS } from "./ss.constants";
import { SS_MODELS, oid, type Lean } from "./ss.schemas";
import { SsStore, fullName, sha } from "./ss.store";

const str = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const ACTIVE = [...BOOKING_ACTIVE] as string[];
const HOLDS_PER_IP = 3;
export const ON_EXISTING = ["keep", "reschedule", "cancel"] as const;
type OnExisting = (typeof ON_EXISTING)[number];

/** "Thu, Dec 10, 2026, 10:00 AM EST" in the team's time zone. */
export function whenText(d: Date | string, tz: string) {
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" }).format(new Date(d));
}

@Injectable()
export class SsBookingService implements OnModuleInit, OnModuleDestroy {
  private timer: ReturnType<typeof setInterval> | null = null;
  constructor(private readonly s: SsStore) {}

  onModuleInit() {
    if (process.env.NODE_ENV === "test") return;
    // Expired holds and appointment reminders (each step is claimed atomically).
    this.timer = setInterval(() => void this.tick().catch(() => undefined), 60_000);
    this.timer.unref?.();
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private get settingsM(): Model<any> {
    return this.s.model(SS_MODELS.availability)!;
  }
  private get daysM(): Model<any> {
    return this.s.model(SS_MODELS.availabilityDay)!;
  }
  get bookings(): Model<any> {
    return this.s.model(SS_MODELS.booking)!;
  }
  private get countersM(): Model<any> {
    return this.s.model(SS_MODELS.slotCounter)!;
  }

  /* ============================================================== access */

  private manager(a: Actor | null) {
    if (!a || !(isSuperAdmin(a) || hasPermission(a, SS.AVAILABILITY))) throw new ForbiddenException("You do not have permission to manage availability.");
    return actorId(a);
  }
  private coordinator(a: Actor | null) {
    if (!a || !(isSuperAdmin(a) || hasPermission(a, SS.APPOINTMENTS) || hasPermission(a, SS.AVAILABILITY))) throw new ForbiddenException("You do not have permission to manage appointments.");
    return actorId(a);
  }
  private viewer(a: Actor | null) {
    if (!a || !(isSuperAdmin(a) || hasPermission(a, SS.VIEW))) throw new ForbiddenException("You do not have permission to view appointments.");
    return actorId(a);
  }

  /* ============================================================ settings */

  async settings(): Promise<AvailSettings> {
    const row = (await this.settingsM.findOne({ _id: "main" }).lean().exec()) as Lean | null;
    if (!row) return { ...DEFAULT_SETTINGS, closure: { ...DEFAULT_SETTINGS.closure } };
    const out: Lean = { ...DEFAULT_SETTINGS };
    for (const k of Object.keys(DEFAULT_SETTINGS)) if (row[k] !== undefined && row[k] !== null) out[k] = row[k];
    out.closure = { mode: row.closure?.mode ?? "", message: row.closure?.message ?? "", reopenAt: row.closure?.reopenAt ?? null, since: row.closure?.since ?? null };
    return out as AvailSettings;
  }

  async adminSettings(a: Actor | null) {
    this.viewer(a);
    const s = await this.settings();
    return { settings: s, methods: APPOINTMENT_METHODS.map((m) => ({ value: m, label: METHOD_LABEL[m] })), canManage: isSuperAdmin(a) || hasPermission(a, SS.AVAILABILITY), canCoordinate: isSuperAdmin(a) || hasPermission(a, SS.APPOINTMENTS) || hasPermission(a, SS.AVAILABILITY) };
  }

  async saveSettings(a: Actor | null, body: Lean) {
    const me = this.manager(a);
    const current = await this.settings();
    let next: AvailSettings;
    try {
      next = cleanSettings(body, current);
    } catch (e: any) {
      throw new BadRequestException(e?.message ?? "These settings are not valid.");
    }
    // Only the Super Admin switches between recurring weekly availability and manually selected dates.
    if (next.mode !== current.mode && !isSuperAdmin(a)) throw new ForbiddenException("Only the Super Admin can switch the availability mode.");
    const { closure: _c, ...rest } = next;
    await this.settingsM.updateOne({ _id: "main" }, { $set: { ...rest, updatedById: oid(me) } }, { upsert: true }).exec();
    await this.s.broadcast("availability");
    return this.adminSettings(a);
  }

  /** Pause bookings, vacation, holiday, temporary or emergency closure — existing appointments stay. */
  async setClosure(a: Actor | null, body: Lean) {
    const me = this.manager(a);
    const mode = String(body?.mode ?? "");
    if (!(CLOSURE_MODES as readonly string[]).includes(mode)) throw new BadRequestException("Choose a closure type.");
    const reopen = body?.reopenAt ? new Date(body.reopenAt) : null;
    if (reopen && (Number.isNaN(reopen.getTime()) || reopen.getTime() <= Date.now())) throw new BadRequestException("The reopening date must be in the future.");
    const closure = mode ? { mode, message: str(body?.message, 500), reopenAt: reopen, since: new Date(), byId: oid(me) } : { mode: "", message: "", reopenAt: null, since: null, byId: oid(me) };
    await this.settingsM.updateOne({ _id: "main" }, { $set: { closure, updatedById: oid(me) } }, { upsert: true }).exec();
    await this.s.broadcast("availability");
    return this.adminSettings(a);
  }

  /* ============================================================== reading */

  async overrides(from: string, to: string): Promise<Map<string, DayOverride>> {
    const rows = (await this.daysM.find({ date: { $gte: from, $lte: to } }).lean().exec()) as Lean[];
    return new Map(rows.map((r) => [r.date, { date: r.date, state: r.state ?? "", custom: Boolean(r.custom), periods: r.periods ?? [], blocked: r.blocked ?? [], disabledSlots: r.disabledSlots ?? [], capacity: r.capacity ?? null, note: r.note ?? "" }]));
  }

  /** Active bookings in a date range, counted per slot and per day. */
  async counts(from: string, to: string, now = new Date()): Promise<Counts & { rows: Lean[] }> {
    const rows = (await this.bookings.find({ date: { $gte: from, $lte: to }, status: { $in: ACTIVE } }).lean().exec()) as Lean[];
    const live = rows.filter((b) => b.status !== "hold" || (b.holdExpiresAt && new Date(b.holdExpiresAt).getTime() > now.getTime()));
    const slot = new Map<string, number>();
    const day = new Map<string, number>();
    for (const b of live) {
      slot.set(b.slotKey, (slot.get(b.slotKey) ?? 0) + 1);
      day.set(dayKey(b.date), (day.get(dayKey(b.date)) ?? 0) + 1);
    }
    return { slot, day, rows: live };
  }

  /** First bookable slot within the booking window. */
  async nextAvailable(s: AvailSettings, now = new Date()) {
    if (!s.enabled || closureActive(s, now)) return null;
    const today = localYmd(now, s.timeZone);
    const last = addDays(today, s.maxAdvanceDays);
    const [days, counts] = await Promise.all([this.overrides(today, last), this.counts(today, last, now)]);
    for (let ymd = today; ymd <= last; ymd = addDays(ymd, 1)) {
      const d = days.get(ymd);
      for (const x of daySlots(s, d, ymd)) {
        if (refusal(s, d, ymd, x.time, now, counts) === null) return { date: ymd, time: x.time, startsAt: zonedLocalToUtc(ymd, x.time, s.timeZone).toISOString() };
      }
    }
    return null;
  }

  /* =============================================================== public */

  async publicStatus(now = new Date()) {
    await this.releaseExpired(now);
    const s = await this.settings();
    const today = localYmd(now, s.timeZone);
    const [days, counts, next] = await Promise.all([this.overrides(today, today), this.counts(today, today, now), this.nextAvailable(s, now)]);
    return {
      ...indicator(s, days, now, counts, next),
      enabled: s.enabled,
      methods: s.methods.map((m) => ({ value: m, label: METHOD_LABEL[m] ?? m })),
      slotMinutes: s.slotMinutes,
      maxAdvanceDays: s.maxAdvanceDays,
      cancelHours: s.cancelHours,
      rescheduleHours: s.rescheduleHours,
      autoConfirm: s.autoConfirm,
    };
  }

  /** Month view (YYYY-MM). Customers only see availability, never other bookings. */
  async calendar(month: unknown, now = new Date()) {
    const s = await this.settings();
    const m = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(month ?? "")) ? String(month) : localYmd(now, s.timeZone).slice(0, 7);
    const first = `${m}-01`;
    const last = addDays(`${addDays(first, 32).slice(0, 7)}-01`, -1);
    const [days, counts] = await Promise.all([this.overrides(first, last), this.counts(first, last, now)]);
    const out: Lean[] = [];
    for (let ymd = first; ymd <= last; ymd = addDays(ymd, 1)) {
      const st = dayState(s, days.get(ymd), ymd, now, counts);
      // A blocked date looks the same as any other unavailable date to customers.
      out.push({ date: ymd, state: st.state === "blocked" ? "unavailable" : st.state, free: st.free });
    }
    return { month: m, timeZone: s.timeZone, today: localYmd(now, s.timeZone), enabled: s.enabled && !closureActive(s, now), days: out };
  }

  async slots(date: unknown, now = new Date()) {
    if (!isYmd(date)) throw new BadRequestException("Choose a date.");
    await this.releaseExpired(now);
    const s = await this.settings();
    const [days, counts] = await Promise.all([this.overrides(date, date), this.counts(date, date, now)]);
    const d = days.get(date);
    const items = daySlots(s, d, date)
      .filter((x) => !x.disabled)
      .map((x) => ({ time: x.time, end: x.end, startsAt: zonedLocalToUtc(date, x.time, s.timeZone).toISOString(), available: refusal(s, d, date, x.time, now, counts) === null }));
    return { date, timeZone: s.timeZone, slotMinutes: s.slotMinutes, items };
  }

  /* ============================================================ counters */

  private async take(key: string, cap: number): Promise<boolean> {
    try {
      const row = await this.countersM.findOneAndUpdate({ _id: key, count: { $lt: cap } }, { $inc: { count: 1 } }, { upsert: true, new: true }).lean().exec();
      return Boolean(row);
    } catch (e: any) {
      if (e?.code === 11000) return false;
      throw e;
    }
  }
  private async give(key: string) {
    await this.countersM.updateOne({ _id: key, count: { $gt: 0 } }, { $inc: { count: -1 } }).exec();
  }

  /**
   * Rules first (fresh settings, overrides and counts), then the atomic
   * counters. Throws a clear message when the slot cannot be taken.
   */
  private async reserve(ymd: string, time: string, now: Date, ignoreOwn = 0): Promise<{ s: AvailSettings; d: DayOverride | undefined; end: string }> {
    const s = await this.settings();
    const [days, counts] = await Promise.all([this.overrides(ymd, ymd), this.counts(ymd, ymd, now)]);
    const d = days.get(ymd);
    const why = refusal(s, d, ymd, time, now, counts, ignoreOwn);
    if (why) throw new ConflictException(REFUSAL_TEXT[why]);
    if (!(await this.take(slotKey(ymd, time), capacityOf(s, d)))) throw new ConflictException(REFUSAL_TEXT.full);
    if (!(await this.take(dayKey(ymd), s.maxPerDay > 0 ? s.maxPerDay : 1_000_000))) {
      await this.give(slotKey(ymd, time));
      throw new ConflictException(REFUSAL_TEXT.day_full);
    }
    return { s, d, end: fromMin(toMin(time) + s.slotMinutes) };
  }

  /** Gives back the counters of a booking once (the `counted` flag is cleared atomically). */
  private async release(b: Lean) {
    const r = await this.bookings.updateOne({ _id: b._id, counted: true }, { $set: { counted: false } }).exec();
    if (r.modifiedCount) {
      await this.give(b.slotKey);
      await this.give(dayKey(b.date));
    }
  }

  async releaseExpired(now = new Date()) {
    const rows = (await this.bookings.find({ status: "hold", holdExpiresAt: { $lte: now } }).limit(200).lean().exec()) as Lean[];
    for (const b of rows) {
      const r = await this.bookings.updateOne({ _id: b._id, status: "hold" }, { $set: { status: "expired", holdHash: null } }).exec();
      if (r.modifiedCount) await this.release(b);
    }
    return rows.length;
  }

  /* ================================================================= holds */

  /** Reserves a slot for a few minutes while the customer finishes the form. */
  async hold(body: Lean, ip: string | null, userId: string | null, now = new Date()) {
    const date = String(body?.date ?? "");
    const time = String(body?.time ?? "");
    if (!isYmd(date) || !isHhmm(time)) throw new BadRequestException("Choose a date and a time.");
    await this.releaseExpired(now);
    const s0 = await this.settings();
    const method = String(body?.method ?? "");
    if (!s0.methods.includes(method)) throw new BadRequestException("Choose how you would like to meet.");
    const ipHash = ip ? sha(`ss-hold:${ip}`) : "";
    if (ipHash && (await this.bookings.countDocuments({ ipHash, status: "hold", holdExpiresAt: { $gt: now } })) >= HOLDS_PER_IP) {
      throw new BadRequestException("Too many times are being held from this connection. Finish your request or wait a few minutes.");
    }
    // A new choice replaces the previous hold of the same browser.
    if (body?.replaceToken) await this.releaseHold(body.replaceToken);
    const { s, end } = await this.reserve(date, time, now);
    const token = randomBytes(24).toString("base64url");
    const expiresAt = new Date(now.getTime() + s.holdMinutes * 60000);
    await this.bookings.create({
      slotKey: slotKey(date, time),
      date,
      time,
      endTime: end,
      startsAt: zonedLocalToUtc(date, time, s.timeZone),
      endsAt: zonedLocalToUtc(date, end, s.timeZone),
      timeZone: s.timeZone,
      method,
      status: "hold",
      counted: true,
      holdExpiresAt: expiresAt,
      holdHash: sha(`hold:${token}`),
      ipHash,
      requesterUserId: oid(userId),
      history: [{ action: "held", at: now }],
    });
    return { holdToken: token, expiresAt: expiresAt.toISOString(), date, time, endTime: end, timeZone: s.timeZone, method, methodLabel: METHOD_LABEL[method] ?? method, when: whenText(zonedLocalToUtc(date, time, s.timeZone), s.timeZone) };
  }

  async releaseHold(token: unknown) {
    if (typeof token !== "string" || token.length > 80) return { released: false };
    const b = (await this.bookings.findOne({ holdHash: sha(`hold:${token}`), status: "hold" }).lean().exec()) as Lean | null;
    if (!b) return { released: false };
    const r = await this.bookings.updateOne({ _id: b._id, status: "hold" }, { $set: { status: "expired", holdHash: null } }).exec();
    if (r.modifiedCount) await this.release(b);
    return { released: Boolean(r.modifiedCount) };
  }

  /**
   * Checks a hold right before the request is saved: it must exist, be
   * unexpired, and its date and time must still be allowed by the current
   * rules (an administrator may have deactivated the date meanwhile).
   */
  async checkHold(token: unknown, now = new Date()): Promise<Lean> {
    const gone = new ConflictException("The time you chose is no longer held. Choose a time again.");
    if (typeof token !== "string" || token.length > 80) throw gone;
    const b = (await this.bookings.findOne({ holdHash: sha(`hold:${token}`), status: "hold" }).lean().exec()) as Lean | null;
    if (!b || !b.holdExpiresAt || new Date(b.holdExpiresAt).getTime() <= now.getTime()) throw gone;
    const s = await this.settings();
    const [days, counts] = await Promise.all([this.overrides(b.date, b.date), this.counts(b.date, b.date, now)]);
    const why = refusal(s, days.get(b.date), b.date, b.time, now, counts, 1);
    if (why) {
      await this.releaseHold(token);
      throw new ConflictException(`${REFUSAL_TEXT[why]} Choose another time.`);
    }
    return b;
  }

  /** Turns a hold into the appointment of a saved request (confirmed only when the settings say so). */
  async attachHold(token: string, c: Lean, now = new Date()) {
    const s = await this.settings();
    const status = s.autoConfirm ? "confirmed" : "pending";
    const b = (await this.bookings
      .findOneAndUpdate(
        { holdHash: sha(`hold:${token}`), status: "hold" },
        {
          $set: { status, holdHash: null, holdExpiresAt: null, caseId: c._id, reference: c.reference, title: c.title ?? "", customer: { name: fullName(c.contact), email: c.contact?.email ?? "" }, requesterUserId: c.requesterUserId ?? null, location: s.location },
          $push: { history: { action: status, note: s.autoConfirm ? "Confirmed automatically" : "Waiting for confirmation", at: now } },
        },
        { new: true },
      )
      .lean()
      .exec()) as Lean | null;
    if (!b) throw new ConflictException("The time you chose is no longer held. Choose a time again.");
    await this.linkCase(c, b, s);
    await this.alertBooked(c, b, s, "booked");
    if (status === "confirmed") await this.tellCustomer(b, "confirmed");
    return b;
  }

  private async linkCase(c: Lean, b: Lean, s: AvailSettings) {
    const set: Lean = { bookingId: b._id, lastActivityAt: new Date(), staffUnread: true };
    if (c.kind === "consultation") {
      set["consultation.preferredDate"] = b.date;
      set["consultation.preferredTime"] = b.time;
      set["consultation.timeZone"] = b.timeZone;
      set["consultation.durationMinutes"] = s.slotMinutes;
      set["consultation.startsAt"] = b.status === "confirmed" ? b.startsAt : null;
    }
    await this.s.cases.updateOne({ _id: c._id }, { $set: set }).exec();
    // A consultation's status follows its appointment (the change is recorded in the history).
    if (c.kind === "consultation") {
      const to = b.status === "confirmed" && ["requested", "rescheduled"].includes(c.status) ? "confirmed" : b.status === "pending" && c.status === "confirmed" ? "rescheduled" : "";
      if (to) {
        await this.s.cases
          .updateOne({ _id: c._id, status: c.status }, { $set: { status: to }, $push: { history: { from: c.status, to, byId: null, byName: "Appointments", publicNote: to === "confirmed" ? `Appointment confirmed: ${whenText(b.startsAt, b.timeZone)}` : "New time requested", privateReason: "", at: new Date() } } })
          .exec();
      }
    }
  }

  /* ================================================================ admin */

  async adminMonth(a: Actor | null, month: unknown, now = new Date()) {
    this.viewer(a);
    await this.releaseExpired(now);
    const s = await this.settings();
    const m = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(month ?? "")) ? String(month) : localYmd(now, s.timeZone).slice(0, 7);
    const first = `${m}-01`;
    const last = addDays(`${addDays(first, 32).slice(0, 7)}-01`, -1);
    const [days, counts] = await Promise.all([this.overrides(first, last), this.counts(first, last, now)]);
    const out: Lean[] = [];
    for (let ymd = first; ymd <= last; ymd = addDays(ymd, 1)) {
      const d = days.get(ymd);
      const st = dayState(s, d, ymd, now, counts);
      out.push({
        date: ymd,
        state: st.state,
        free: st.free,
        total: st.total,
        booked: counts.day.get(dayKey(ymd)) ?? 0,
        override: d ? { state: d.state, custom: d.custom, periods: d.periods, blocked: d.blocked, disabledSlots: d.disabledSlots, capacity: d.capacity } : null,
      });
    }
    return { month: m, timeZone: s.timeZone, today: localYmd(now, s.timeZone), mode: s.mode, enabled: s.enabled, closure: s.closure, days: out };
  }

  async adminDay(a: Actor | null, date: unknown, now = new Date()) {
    this.viewer(a);
    if (!isYmd(date)) throw new BadRequestException("Choose a date.");
    const s = await this.settings();
    const [days, counts] = await Promise.all([this.overrides(date, date), this.counts(date, date, now)]);
    const d = days.get(date);
    const st = dayState(s, d, date, now, counts);
    const names = await this.s.names(counts.rows.map((b) => b.staffId).filter(Boolean));
    return {
      date,
      timeZone: s.timeZone,
      state: st.state,
      open: d?.state !== "closed" && (s.mode === "weekly" || d?.state === "open"),
      override: d ?? null,
      periods: d?.custom ? d.periods : null,
      capacity: capacityOf(s, d),
      slots: daySlots(s, d, date).map((x) => ({ ...x, booked: counts.slot.get(slotKey(date, x.time)) ?? 0, available: refusal(s, d, date, x.time, now, counts) === null })),
      bookings: counts.rows.filter((b) => b.status !== "hold").map((b) => this.adminView(b, s, names)),
    };
  }

  adminView(b: Lean, s: { timeZone: string }, names: Map<string, string> = new Map()) {
    return {
      id: String(b._id),
      date: b.date,
      time: b.time,
      endTime: b.endTime,
      timeZone: b.timeZone,
      when: whenText(b.startsAt, b.timeZone || s.timeZone),
      startsAt: b.startsAt,
      method: b.method,
      methodLabel: METHOD_LABEL[b.method] ?? b.method,
      status: b.status,
      caseId: b.caseId ? String(b.caseId) : null,
      reference: b.reference,
      title: b.title,
      customer: b.customer?.name || "Customer",
      staffId: b.staffId ? String(b.staffId) : null,
      staffName: b.staffId ? names.get(String(b.staffId)) ?? "" : "",
      location: b.location,
      needsReschedule: Boolean(b.needsReschedule),
      cancelReason: b.cancelReason ?? "",
      history: (b.history ?? []).map((h: Lean) => ({ action: h.action, byName: h.byName, note: h.note, at: h.at })),
    };
  }

  /**
   * Date actions on one or more dates (or a range):
   * activate, deactivate, custom (hours), restore, block / unblock (hours),
   * disable_slots / enable_slots, add_slot, capacity.
   *
   * When existing appointments would fall outside the new availability and no
   * choice was made, nothing changes and the affected appointments are returned.
   */
  async changeDays(a: Actor | null, body: Lean, now = new Date()) {
    const me = this.manager(a);
    const s = await this.settings();
    const dates = this.dateList(body);
    const action = String(body?.action ?? "");
    const current = await this.overrides(dates[0], dates[dates.length - 1]);
    const next = new Map<string, DayOverride | null>();
    let periods: Period[] = [];
    let ranges: Period[] = [];
    try {
      if (action === "custom") periods = cleanDayPeriods(body?.periods);
      if (action === "block" || action === "unblock") ranges = cleanDayPeriods(body?.ranges ?? [{ open: body?.open, close: body?.close }]);
    } catch (e: any) {
      throw new BadRequestException(e?.message ?? "These hours are not valid.");
    }
    if (action === "custom" && !periods.length) throw new BadRequestException("Enter at least one working period.");
    if ((action === "block" || action === "unblock") && !ranges.length) throw new BadRequestException("Enter the hours to block.");
    const times = (Array.isArray(body?.times) ? body.times : [body?.time]).filter(isHhmm).slice(0, 48) as string[];
    if (["disable_slots", "enable_slots", "add_slot"].includes(action) && !times.length) throw new BadRequestException("Choose a time slot.");
    for (const date of dates) {
      const d: DayOverride = current.get(date) ?? { date, state: "", custom: false, periods: [], blocked: [], disabledSlots: [], capacity: null };
      const n: DayOverride = { ...d, periods: [...d.periods], blocked: [...d.blocked], disabledSlots: [...d.disabledSlots] };
      if (action === "activate") n.state = s.mode === "manual" ? "open" : "";
      else if (action === "deactivate") n.state = "closed";
      else if (action === "custom") {
        n.custom = true;
        n.periods = periods;
        if (n.state === "closed" || s.mode === "manual") n.state = "open";
      } else if (action === "restore") {
        n.custom = false;
        n.periods = [];
        n.blocked = [];
        n.disabledSlots = [];
        n.capacity = null;
      } else if (action === "block") n.blocked = mergeRanges([...n.blocked, ...ranges]);
      else if (action === "unblock") n.blocked = n.blocked.filter((b) => !ranges.some((r) => r.open === b.open && r.close === b.close));
      else if (action === "disable_slots") n.disabledSlots = [...new Set([...n.disabledSlots, ...times])];
      else if (action === "enable_slots") n.disabledSlots = n.disabledSlots.filter((t) => !times.includes(t));
      else if (action === "add_slot") {
        const base = n.custom ? n.periods : dayPeriods(s, { ...n, state: n.state === "closed" ? "" : n.state }, date);
        const added = times.map((t) => ({ open: t, close: fromMin(Math.min(toMin(t) + s.slotMinutes, 24 * 60 - 1)) }));
        try {
          n.periods = cleanDayPeriods(mergeRanges([...base, ...added]), 24);
        } catch {
          throw new BadRequestException("That slot overlaps the existing hours.");
        }
        n.custom = true;
        n.disabledSlots = n.disabledSlots.filter((t) => !times.includes(t));
        if (n.state === "closed" || s.mode === "manual") n.state = "open";
      } else if (action === "capacity") {
        const cap = Math.round(Number(body?.capacity));
        n.capacity = body?.capacity === null || body?.capacity === "" ? null : Number.isFinite(cap) && cap >= 1 && cap <= 100 ? cap : (() => { throw new BadRequestException("Capacity must be between 1 and 100."); })();
      } else throw new BadRequestException("Unknown date action.");
      next.set(date, isDefault(n) ? null : n);
    }
    return this.apply(me, a, s, next, body?.onExisting, str(body?.reason, 300), now);
  }

  /** Copies the overrides of one week (Sunday to Saturday) to other weeks. */
  async copyWeek(a: Actor | null, body: Lean, now = new Date()) {
    const me = this.manager(a);
    const s = await this.settings();
    if (!isYmd(body?.from)) throw new BadRequestException("Choose the week to copy.");
    const start = weekStart(body.from);
    const targets = [...new Set<string>((Array.isArray(body?.to) ? body.to : []).filter(isYmd).map(weekStart))].filter((w) => w !== start).slice(0, 12);
    if (!targets.length) throw new BadRequestException("Choose at least one other week.");
    const src = await this.overrides(start, addDays(start, 6));
    const next = new Map<string, DayOverride | null>();
    for (const w of targets) {
      for (let i = 0; i < 7; i++) {
        const from = src.get(addDays(start, i));
        const date = addDays(w, i);
        next.set(date, from ? { ...from, date } : null);
      }
    }
    return this.apply(me, a, s, next, body?.onExisting, "Copied from the week of " + start, now);
  }

  private dateList(body: Lean): string[] {
    let dates: string[] = (Array.isArray(body?.dates) ? body.dates : body?.date ? [body.date] : []).filter(isYmd);
    if (isYmd(body?.from) && isYmd(body?.to)) {
      if (body.to < body.from) throw new BadRequestException("The end date must be after the start date.");
      for (let d = body.from; d <= body.to && dates.length <= 370; d = addDays(d, 1)) dates.push(d);
    }
    dates = [...new Set(dates)].sort();
    if (!dates.length) throw new BadRequestException("Choose at least one date.");
    if (dates.length > 366) throw new BadRequestException("Choose at most one year of dates at a time.");
    return dates;
  }

  /** Applies date overrides after checking the existing appointments they would affect. */
  private async apply(me: string, a: Actor | null, s: AvailSettings, next: Map<string, DayOverride | null>, onExistingRaw: unknown, reason: string, now: Date) {
    const dates = [...next.keys()].sort();
    const active = (await this.bookings.find({ date: { $in: dates }, status: { $in: ["pending", "confirmed"] } }).lean().exec()) as Lean[];
    const affected = active.filter((b) => {
      const d = next.get(b.date) ?? undefined;
      if (d?.state === "closed") return true;
      if (s.mode === "manual" && d?.state !== "open") return true;
      const slot = daySlots(s, d, b.date).find((x) => x.time === b.time);
      return !slot || slot.disabled;
    });
    const onExisting = (ON_EXISTING as readonly string[]).includes(String(onExistingRaw)) ? (onExistingRaw as OnExisting) : null;
    if (affected.length && !onExisting) {
      const names = await this.s.names(affected.map((b) => b.staffId).filter(Boolean));
      return { applied: false, needsDecision: true, affected: affected.map((b) => this.adminView(b, s, names)) };
    }
    for (const [date, d] of next) {
      if (!d) await this.daysM.deleteOne({ date }).exec();
      else await this.daysM.updateOne({ date }, { $set: { state: d.state, custom: d.custom, periods: d.periods, blocked: d.blocked, disabledSlots: d.disabledSlots, capacity: d.capacity, byId: oid(me) } }, { upsert: true }).exec();
    }
    // Holds on changed dates are simply re-checked when the customer submits.
    const byName = (await this.s.names([me])).get(me) ?? "Fockis team";
    for (const b of affected) {
      if (onExisting === "keep") {
        await this.bookings.updateOne({ _id: b._id }, { $push: { history: { action: "kept", byId: oid(me), byName, note: "Date availability changed; appointment kept.", at: now } } }).exec();
      } else if (onExisting === "reschedule") {
        await this.bookings.updateOne({ _id: b._id }, { $set: { needsReschedule: true }, $push: { history: { action: "needs_reschedule", byId: oid(me), byName, note: reason, at: now } } }).exec();
        await this.tellCustomer(b, "reschedule", reason);
      } else if (onExisting === "cancel") {
        await this.cancelBooking(b, { byId: me, byName, reason: reason || "The date is no longer available.", by: "staff" }, now);
      }
    }
    if (affected.length) {
      await this.s
        .alertTeam({ _id: null } as Lean, { title: "Appointments affected by an availability change", message: `${affected.length} appointment(s) — ${onExisting === "keep" ? "kept" : onExisting === "reschedule" ? "customers asked to choose a new time" : "cancelled and customers notified"}.`, priority: "medium", perms: [SS.APPOINTMENTS], type: "services_support.availability_change", group: `availability:${now.getTime()}` })
        .catch(() => undefined);
    }
    await this.s.broadcast("availability");
    return { applied: true, needsDecision: false, affected: affected.length, onExisting };
  }

  /* ============================================================ bookings */

  async list(a: Actor | null, q: Lean, now = new Date()) {
    this.viewer(a);
    await this.releaseExpired(now);
    const s = await this.settings();
    const today = localYmd(now, s.timeZone);
    const filter: Lean = { status: { $ne: "hold" } };
    const from = isYmd(q?.from) ? q.from : q?.scope === "past" ? addDays(today, -90) : today;
    const to = isYmd(q?.to) ? q.to : q?.scope === "past" ? addDays(today, -1) : addDays(today, 120);
    filter.date = { $gte: from, $lte: to };
    if (q?.status && (["pending", "confirmed", "cancelled", "completed", "no_show"] as string[]).includes(q.status)) filter.status = q.status;
    if (q?.flagged === "1") filter.needsReschedule = true;
    if (q?.mine === "1") filter.staffId = oid(actorId(a));
    const rows = ((await this.bookings.find(filter).limit(500).lean().exec()) as Lean[]).sort((x, y) => new Date(x.startsAt).getTime() - new Date(y.startsAt).getTime());
    const names = await this.s.names(rows.map((b) => b.staffId).filter(Boolean));
    const all = (await this.bookings.find({ status: { $in: ["pending", "confirmed"] }, date: { $gte: today } }).select("date status needsReschedule").lean().exec()) as Lean[];
    return {
      timeZone: s.timeZone,
      stats: { today: all.filter((b) => b.date === today).length, upcoming: all.length, pending: all.filter((b) => b.status === "pending").length, flagged: all.filter((b) => b.needsReschedule).length },
      items: rows.map((b) => this.adminView(b, s, names)),
    };
  }

  private async booking(id: string): Promise<Lean> {
    const _id = oid(id);
    const b = _id ? ((await this.bookings.findOne({ _id }).lean().exec()) as Lean | null) : null;
    if (!b || b.status === "hold" || b.status === "expired") throw new NotFoundException("Appointment not found.");
    return b;
  }

  async action(a: Actor | null, id: string, action: string, body: Lean, now = new Date()) {
    const me = this.coordinator(a);
    const b = await this.booking(id);
    const byName = (await this.s.names([me])).get(me) ?? "Fockis team";
    const s = await this.settings();
    const live = ["pending", "confirmed"].includes(b.status);
    if (action === "confirm") {
      if (b.status !== "pending") throw new BadRequestException("Only a pending appointment can be confirmed.");
      await this.bookings.updateOne({ _id: b._id, status: "pending" }, { $set: { status: "confirmed", needsReschedule: false }, $push: { history: { action: "confirmed", byId: oid(me), byName, at: now } } }).exec();
      const fresh = await this.booking(id);
      if (b.caseId) await this.syncCase(fresh, s);
      await this.tellCustomer(fresh, "confirmed");
    } else if (action === "cancel") {
      if (!live) throw new BadRequestException("This appointment is not active.");
      const reason = str(body?.reason, 300);
      if (reason.length < 3) throw new BadRequestException("Give the customer a reason for the cancellation.");
      await this.cancelBooking(b, { byId: me, byName, reason, by: "staff" }, now);
    } else if (action === "complete" || action === "no_show") {
      if (!live) throw new BadRequestException("This appointment is not active.");
      if (new Date(b.startsAt).getTime() > now.getTime()) throw new BadRequestException("The appointment has not started yet.");
      await this.bookings.updateOne({ _id: b._id }, { $set: { status: action === "complete" ? "completed" : "no_show" }, $push: { history: { action, byId: oid(me), byName, at: now } } }).exec();
      await this.release(b);
    } else if (action === "reschedule") {
      if (!live) throw new BadRequestException("This appointment is not active.");
      await this.moveBooking(b, body, { byId: me, byName, by: "staff" }, now);
    } else if (action === "assign") {
      const staffId = body?.staffId ? oid(body.staffId) : null;
      if (body?.staffId && !staffId) throw new BadRequestException("Choose a team member.");
      if (staffId) {
        const allowed = await this.s.staffWith(SS.VIEW);
        if (!allowed.includes(String(staffId))) throw new BadRequestException("That person is not on the Services & Support team.");
      }
      await this.bookings.updateOne({ _id: b._id }, { $set: { staffId }, $push: { history: { action: "assigned", byId: oid(me), byName, note: staffId ? (await this.s.names([staffId])).get(String(staffId)) ?? "" : "Unassigned", at: now } } }).exec();
      if (staffId && String(staffId) !== me) await this.s.notify([staffId], { title: "Appointment assigned to you", message: `${b.reference || "Appointment"} — ${whenText(b.startsAt, b.timeZone)}`, link: "/admin/services-support/appointments", entityId: String(b._id), entityType: "fockis_service_booking" });
    } else if (action === "details") {
      const set: Lean = {};
      if (body?.method !== undefined) {
        if (!(APPOINTMENT_METHODS as readonly string[]).includes(body.method)) throw new BadRequestException("Choose a meeting method.");
        set.method = body.method;
      }
      if (body?.location !== undefined) set.location = str(body.location, 300);
      await this.bookings.updateOne({ _id: b._id }, { $set: set, $push: { history: { action: "updated", byId: oid(me), byName, at: now } } }).exec();
    } else throw new BadRequestException("Unknown appointment action.");
    const names = await this.s.names([me]);
    return this.adminView(await this.bookingAny(id), s, names);
  }

  private async bookingAny(id: string) {
    return (await this.bookings.findOne({ _id: oid(id) }).lean().exec()) as Lean;
  }

  /** Staff schedule an appointment for a request (same rules and counters as customers). */
  async bookForCase(a: Actor | null, caseId: string, body: Lean, now = new Date()) {
    const me = this.coordinator(a);
    const _id = oid(caseId);
    const c = _id ? ((await this.s.cases.findOne({ _id }).lean().exec()) as Lean | null) : null;
    if (!c || c.status === "draft") throw new NotFoundException("Request not found.");
    const date = String(body?.date ?? "");
    const time = String(body?.time ?? "");
    if (!isYmd(date) || !isHhmm(time)) throw new BadRequestException("Choose a date and a time.");
    const method = String(body?.method ?? "");
    if (!(APPOINTMENT_METHODS as readonly string[]).includes(method)) throw new BadRequestException("Choose a meeting method.");
    const existing = c.bookingId ? ((await this.bookings.findOne({ _id: c.bookingId, status: { $in: ["pending", "confirmed"] } }).lean().exec()) as Lean | null) : null;
    const byName = (await this.s.names([me])).get(me) ?? "Fockis team";
    if (existing) {
      await this.moveBooking(existing, { date, time, method }, { byId: me, byName, by: "staff" }, now);
      return this.adminView(await this.bookingAny(String(existing._id)), await this.settings());
    }
    const { s, end } = await this.reserve(date, time, now);
    const status = body?.confirm === false ? "pending" : "confirmed";
    const row = await this.bookings.create({
      slotKey: slotKey(date, time),
      date,
      time,
      endTime: end,
      startsAt: zonedLocalToUtc(date, time, s.timeZone),
      endsAt: zonedLocalToUtc(date, end, s.timeZone),
      timeZone: s.timeZone,
      method,
      status,
      counted: true,
      caseId: c._id,
      reference: c.reference,
      title: c.title ?? "",
      customer: { name: fullName(c.contact), email: c.contact?.email ?? "" },
      requesterUserId: c.requesterUserId ?? null,
      staffId: oid(body?.staffId) ?? c.assignedTo ?? null,
      location: str(body?.location, 300) || s.location,
      history: [{ action: status, byId: oid(me), byName, note: "Scheduled by the Fockis team", at: now }],
    });
    const b = (await this.bookings.findOne({ _id: row._id }).lean().exec()) as Lean;
    await this.linkCase(c, b, s);
    await this.s.cases.updateOne({ _id: c._id }, { $push: { history: { from: c.status, to: c.status, byId: oid(me), byName, publicNote: `Appointment scheduled: ${whenText(b.startsAt, b.timeZone)}`, privateReason: "", at: now } } }).exec();
    if (status === "confirmed") await this.tellCustomer(b, "confirmed");
    return this.adminView(b, s);
  }

  /** Reserve the new time first, then give back the old one: the customer never ends up with nothing. */
  private async moveBooking(b: Lean, body: Lean, who: { byId: string | null; byName: string; by: "staff" | "customer" }, now: Date) {
    const date = String(body?.date ?? "");
    const time = String(body?.time ?? "");
    if (!isYmd(date) || !isHhmm(time)) throw new BadRequestException("Choose a new date and time.");
    if (date === b.date && time === b.time) throw new BadRequestException("Choose a different time.");
    const { s, end } = await this.reserve(date, time, now);
    const method = body?.method && (APPOINTMENT_METHODS as readonly string[]).includes(body.method) ? body.method : b.method;
    const old = { date: b.date, time: b.time, slotKey: b.slotKey };
    // Customers' moves go back to pending when confirmation is manual.
    const status = who.by === "customer" && !s.autoConfirm ? "pending" : b.status === "pending" && who.by === "staff" ? "confirmed" : b.status;
    const r = await this.bookings
      .updateOne(
        { _id: b._id, status: { $in: ["pending", "confirmed"] }, counted: true },
        {
          $set: { slotKey: slotKey(date, time), date, time, endTime: end, startsAt: zonedLocalToUtc(date, time, s.timeZone), endsAt: zonedLocalToUtc(date, end, s.timeZone), timeZone: s.timeZone, method, status, needsReschedule: false, remindersSent: [] },
          $push: { history: { action: "rescheduled", byId: oid(who.byId), byName: who.byName, note: `From ${old.date} ${old.time}`, at: now } },
        },
      )
      .exec();
    if (!r.modifiedCount) {
      await this.give(slotKey(date, time));
      await this.give(dayKey(date));
      throw new ConflictException("This appointment changed in the meantime. Refresh and try again.");
    }
    await this.give(old.slotKey);
    await this.give(dayKey(old.date));
    const fresh = (await this.bookings.findOne({ _id: b._id }).lean().exec()) as Lean;
    await this.syncCase(fresh, s);
    if (who.by === "staff") await this.tellCustomer(fresh, "rescheduled");
    else await this.alertBooked({ _id: fresh.caseId, reference: fresh.reference, assignedTo: fresh.staffId } as Lean, fresh, s, "rescheduled");
  }

  private async cancelBooking(b: Lean, who: { byId: string | null; byName: string; reason: string; by: "staff" | "customer" }, now: Date) {
    const r = await this.bookings
      .updateOne(
        { _id: b._id, status: { $in: ["pending", "confirmed"] } },
        { $set: { status: "cancelled", cancelReason: who.reason, needsReschedule: false }, $push: { history: { action: "cancelled", byId: oid(who.byId), byName: who.byName, note: who.reason, at: now } } },
      )
      .exec();
    if (!r.modifiedCount) return;
    await this.release(b);
    if (b.caseId) await this.s.cases.updateOne({ _id: b.caseId }, { $set: { "consultation.startsAt": null, lastActivityAt: now } }).exec();
    if (who.by === "staff") await this.tellCustomer({ ...b, status: "cancelled" }, "cancelled", who.reason);
    else await this.alertBooked({ _id: b.caseId, reference: b.reference, assignedTo: b.staffId } as Lean, b, await this.settings(), "cancelled");
  }

  private async syncCase(b: Lean, s: AvailSettings) {
    if (!b.caseId) return;
    const c = (await this.s.cases.findOne({ _id: b.caseId }).lean().exec()) as Lean | null;
    if (c) await this.linkCase(c, b, s);
  }

  /* ============================================================ customers */

  /** What the customer sees: no staff names, internal notes or other bookings. */
  async customerView(c: Lean, now = new Date()) {
    if (!c.bookingId) return null;
    const b = (await this.bookings.findOne({ _id: c.bookingId }).lean().exec()) as Lean | null;
    if (!b || ["hold", "expired"].includes(b.status)) return null;
    const s = await this.settings();
    const left = new Date(b.startsAt).getTime() - now.getTime();
    const live = ["pending", "confirmed"].includes(b.status);
    return {
      id: String(b._id),
      date: b.date,
      time: b.time,
      endTime: b.endTime,
      timeZone: b.timeZone,
      when: whenText(b.startsAt, b.timeZone),
      startsAt: b.startsAt,
      method: b.method,
      methodLabel: METHOD_LABEL[b.method] ?? b.method,
      status: b.status,
      statusLabel: b.status === "pending" ? "Waiting for confirmation" : b.status === "confirmed" ? "Confirmed" : b.status === "cancelled" ? "Cancelled" : b.status === "completed" ? "Completed" : "Missed",
      // Contact details appear only once the appointment is confirmed.
      location: b.status === "confirmed" && ["in_person", "organization_visit", "business_visit"].includes(b.method) ? b.location || s.location : "",
      phone: b.status === "confirmed" && b.method === "phone" ? s.phone : "",
      instructions: b.status === "confirmed" ? s.instructions : "",
      needsReschedule: Boolean(b.needsReschedule),
      cancelReason: b.status === "cancelled" ? b.cancelReason : "",
      canCancel: live && left >= s.cancelHours * 3600000,
      canReschedule: live && (left >= s.rescheduleHours * 3600000 || Boolean(b.needsReschedule)),
      cancelHours: s.cancelHours,
      rescheduleHours: s.rescheduleHours,
    };
  }

  async customerAction(c: Lean, action: string, body: Lean, now = new Date()) {
    const view = await this.customerView(c, now);
    if (!view) throw new BadRequestException("This request has no appointment.");
    const b = await this.booking(view.id);
    const name = fullName(c.contact) || "Customer";
    if (action === "cancel_appointment") {
      if (!view.canCancel) throw new BadRequestException(`Appointments can be cancelled online up to ${view.cancelHours} hours before. Write to the team instead.`);
      await this.cancelBooking(b, { byId: null, byName: name, reason: str(body?.reason, 300) || "Cancelled by the customer", by: "customer" }, now);
    } else if (action === "reschedule_appointment") {
      if (!view.canReschedule) throw new BadRequestException(`Appointments can be changed online up to ${view.rescheduleHours} hours before. Write to the team instead.`);
      await this.moveBooking(b, body, { byId: null, byName: name, by: "customer" }, now);
    } else throw new BadRequestException("Unknown action.");
    return this.customerView((await this.s.cases.findOne({ _id: c._id }).lean().exec()) as Lean, now);
  }

  /** A customer books a time for an existing request (for example after "Request more information"). */
  async customerBook(c: Lean, holdToken: string, now = new Date()) {
    if (c.bookingId) {
      const cur = (await this.bookings.findOne({ _id: c.bookingId, status: { $in: ["pending", "confirmed"] } }).lean().exec()) as Lean | null;
      if (cur) throw new BadRequestException("This request already has an appointment. Change it instead.");
    }
    await this.checkHold(holdToken, now);
    await this.attachHold(holdToken, c, now);
    return this.customerView((await this.s.cases.findOne({ _id: c._id }).lean().exec()) as Lean, now);
  }

  /* ========================================================= notifications */

  private async alertBooked(c: Lean, b: Lean, s: AvailSettings, what: "booked" | "rescheduled" | "cancelled") {
    const when = whenText(b.startsAt, b.timeZone || s.timeZone);
    const title = what === "booked" ? `New appointment ${b.reference}` : what === "rescheduled" ? `Appointment rescheduled ${b.reference}` : `Appointment cancelled ${b.reference}`;
    const message = `${METHOD_LABEL[b.method] ?? b.method} — ${when}`;
    await this.s
      .alertTeam(c, { title, message, priority: what === "cancelled" ? "medium" : "low", perms: [SS.APPOINTMENTS], type: `services_support.appointment_${what}`, group: `fockis_service_booking:${String(b._id)}:${what}` })
      .catch(() => undefined);
    // The team member in charge of the appointment hears about it directly too.
    if (b.staffId) await this.s.notify([b.staffId], { title, message, link: "/admin/services-support/appointments", entityId: String(b._id), entityType: "fockis_service_booking" });
  }

  private async tellCustomer(b: Lean, what: "confirmed" | "rescheduled" | "cancelled" | "reschedule" | "reminder", note = "", tag = "") {
    const c = b.caseId ? ((await this.s.cases.findOne({ _id: b.caseId }).lean().exec()) as Lean | null) : null;
    if (!c) return;
    const when = whenText(b.startsAt, b.timeZone);
    const method = METHOD_LABEL[b.method] ?? b.method;
    const lines: Record<string, string[]> = {
      confirmed: [`Your appointment for ${c.reference} is confirmed.`, `${method} — ${when}.`],
      rescheduled: [`Your appointment for ${c.reference} was moved by the Fockis team.`, `New time: ${method} — ${when}.`],
      cancelled: [`Your appointment for ${c.reference} (${when}) was cancelled.`, ...(note ? [`Reason: ${note}`] : []), "You can choose a new time from your request page."],
      reschedule: [`We need to change your appointment for ${c.reference} (${when}).`, ...(note ? [note] : []), "Please choose a new time from your request page. Your appointment stays in place until then."],
      reminder: [`Reminder: your appointment for ${c.reference} is coming up.`, `${method} — ${when}.`],
    };
    const titles: Record<string, string> = { confirmed: "Appointment confirmed", rescheduled: "Appointment changed", cancelled: "Appointment cancelled", reschedule: "Please choose a new appointment time", reminder: "Appointment reminder" };
    if (c.requesterUserId) await this.s.notify([c.requesterUserId], { title: titles[what], message: lines[what].join(" "), link: `/support/my-requests/${String(c._id)}`, entityId: String(c._id) });
    if (c.contact?.email && c.consent?.contact !== false && !c.internal) {
      await this.s.email(c, `appointment_${what}`, c.contact.email, `${titles[what]} — ${c.reference}`, [`Dear ${fullName(c.contact) || "customer"},`, ...lines[what], "Fockis LLC"], { label: "View My Request", url: this.s.trackLink(c) }, `appointment:${what}:${String(b._id)}:${sha(when + note).slice(0, 12)}${tag ? `:${tag}` : ""}`);
    }
  }

  /** Configured reminders (for example 24 hours and 1 hour before), sent once each. */
  async reminders(now = new Date()) {
    const s = await this.settings();
    if (!s.reminders.length) return 0;
    const horizon = new Date(now.getTime() + Math.max(...s.reminders) * 60000);
    const rows = (await this.bookings.find({ status: "confirmed", startsAt: { $gt: now, $lte: horizon } }).limit(200).lean().exec()) as Lean[];
    let sent = 0;
    for (const b of rows) {
      const left = (new Date(b.startsAt).getTime() - now.getTime()) / 60000;
      // The smallest window that applies (one message, not two at once).
      const due = s.reminders.filter((r) => left <= r && !(b.remindersSent ?? []).includes(r)).sort((x, y) => x - y)[0];
      if (due === undefined) continue;
      const covered = s.reminders.filter((r) => r >= due);
      const claimed = await this.bookings.updateOne({ _id: b._id, remindersSent: { $ne: due } }, { $addToSet: { remindersSent: { $each: covered } } }).exec();
      if (!claimed.modifiedCount) continue;
      await this.tellCustomer(b, "reminder", "", String(due));
      sent++;
    }
    return sent;
  }

  async tick(now = new Date()) {
    await this.releaseExpired(now);
    await this.reminders(now);
  }
}

function isDefault(d: DayOverride) {
  return !d.state && !d.custom && !d.blocked.length && !d.disabledSlots.length && d.capacity == null;
}

function mergeRanges(list: Period[]): Period[] {
  const sorted = [...list].sort((a, b) => toMin(a.open) - toMin(b.open));
  const out: Period[] = [];
  for (const p of sorted) {
    const last = out[out.length - 1];
    if (last && toMin(p.open) <= toMin(last.close)) last.close = fromMin(Math.max(toMin(last.close), toMin(p.close)));
    else out.push({ ...p });
  }
  return out;
}

function weekStart(ymd: string) {
  return addDays(ymd, -new Date(`${ymd}T00:00:00Z`).getUTCDay());
}

export { CLOSURE_LABEL };
