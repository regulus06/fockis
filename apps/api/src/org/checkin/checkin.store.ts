/**
 * CheckinStore — what the Smart Check-in services share: collections,
 * settings, which session a screen shows, attendance windows, who is
 * expected, attendance records and staff recipients.
 *
 * Sessions are Services & Schedules occurrences; member attendance is the
 * existing church_attendance collection (one church event per occurrence,
 * unique per member); visitors are Connect visits. Nothing is duplicated.
 */

import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';

import { AttendanceType } from '../enums/attendance-type.enum';
import { ChurchPermission } from '../enums/permission.enum';
import { MembershipStatus } from '../enums/membership-status.enum';
import { ADMIN_ROLES } from '../invitations/invitations.store';
import { SchedulesService } from '../schedules/schedules.service';
import { ScheduleStore, iso } from '../schedules/schedules.store';
import { addDays, localYmd } from '../schedules/schedule-time';
import { DEFAULT_DISPLAY, attendanceWindow, cleanDisplay, isOpen, lateness, type DisplaySettings, type WindowInfo } from './checkin.logic';
import { CHECKIN_MODELS, type Lean } from './checkin.schemas';

export const VERIFICATION_MODES = ['standard', 'trusted_device', 'approval', 'location'] as const;

const n = (v: unknown, d: number, min: number, max: number) => {
  const x = Number(v);
  return Number.isFinite(x) ? Math.max(min, Math.min(max, Math.round(x))) : d;
};

/** Settings with defaults (no document needed). */
export function checkinDefaults(s: Lean | null): Lean {
  const nt = s?.notify ?? {};
  const loc = s?.location ?? {};
  return {
    enabled: s?.enabled !== false,
    qrRotationSeconds: n(s?.qrRotationSeconds, 60, 15, 600),
    passMinutes: n(s?.passMinutes, 15, 2, 60),
    closingSoonMinutes: n(s?.closingSoonMinutes, 10, 1, 120),
    verification: (VERIFICATION_MODES as readonly string[]).includes(s?.verification) ? s!.verification : 'standard',
    location: {
      lat: Number.isFinite(Number(loc.lat)) && loc.lat !== null ? Number(loc.lat) : null,
      lng: Number.isFinite(Number(loc.lng)) && loc.lng !== null ? Number(loc.lng) : null,
      radiusMeters: n(loc.radiusMeters, 300, 25, 5000),
    },
    trustedDeviceDays: n(s?.trustedDeviceDays, 180, 1, 730),
    selfService: s?.selfService !== false,
    emailVerification: s?.emailVerification !== false,
    burstLimit: n(s?.burstLimit, 8, 2, 100),
    notify: {
      memberConfirmation: nt.memberConfirmation !== false,
      lateToStaff: nt.lateToStaff === true,
      corrections: nt.corrections !== false,
      suspicious: nt.suspicious !== false,
      displayOffline: nt.displayOffline !== false,
      attendanceOpen: nt.attendanceOpen === true,
      attendanceClosing: nt.attendanceClosing === true,
    },
    defaultDisplay: cleanDisplay(s?.defaultDisplay ?? DEFAULT_DISPLAY, {}, (u) => u),
  };
}

export interface Session {
  occ: Lean;
  svc: Lean;
  win: WindowInfo;
}

@Injectable()
export class CheckinStore {
  private ensured = new Map<string, number>();

  constructor(
    @InjectModel(CHECKIN_MODELS.settings) readonly settingsModel: Model<any>,
    @InjectModel(CHECKIN_MODELS.display) readonly displayModel: Model<any>,
    @InjectModel(CHECKIN_MODELS.device) readonly deviceModel: Model<any>,
    @InjectModel(CHECKIN_MODELS.otp) readonly otpModel: Model<any>,
    @InjectModel(CHECKIN_MODELS.correction) readonly correctionModel: Model<any>,
    readonly s: ScheduleStore,
    readonly schedules: SchedulesService,
  ) {}

  get occurrences(): Model<any> {
    return this.s.occurrenceModel;
  }
  get services(): Model<any> {
    return this.s.serviceModel;
  }
  attendanceModel(): Model<any> {
    const m = this.s.model('AttendanceEntry');
    if (!m) throw new BadRequestException('Attendance is not available.');
    return m;
  }

  async settings(orgId: Types.ObjectId): Promise<Lean> {
    return checkinDefaults((await this.settingsModel.findOne({ organizationId: orgId }).lean().exec()) as Lean | null);
  }

  /** Occurrences for the coming weeks exist (generation is idempotent; at most every 10 minutes per organization). */
  async ensureSessions(orgId: Types.ObjectId): Promise<void> {
    const k = String(orgId);
    if (Date.now() - (this.ensured.get(k) ?? 0) < 10 * 60000) return;
    this.ensured.set(k, Date.now());
    const tz = await this.s.timeZone(orgId);
    await this.s.ensureHorizon(orgId, tz).catch(() => undefined);
  }

  /* ------------------------------------------------------------ sessions */

  windowOf(occ: Lean, svc: Lean, settings: Lean, now = new Date()): WindowInfo {
    return attendanceWindow(
      now,
      {
        startsAt: new Date(occ.startsAt),
        endsAt: new Date(occ.endsAt),
        status: occ.status,
        opensMinutesBefore: Number(svc.attendance?.opensMinutesBefore ?? 30),
        closesMinutesAfter: Number(svc.attendance?.closesMinutesAfter ?? 60),
        override: occ.checkinOverride === 'open' || occ.checkinOverride === 'closed' ? occ.checkinOverride : null,
        overrideAt: occ.checkinOverrideAt ? new Date(occ.checkinOverrideAt) : null,
      },
      settings.closingSoonMinutes,
    );
  }

  /** A session of this organization with its service (published or paused services only). */
  async session(orgId: Types.ObjectId, occurrenceId: unknown, settings: Lean, now = new Date()): Promise<Session> {
    const occ = (await this.occurrences.findOne({ _id: this.s.oid(occurrenceId, 'session'), organizationId: orgId }).lean().exec()) as Lean | null;
    if (!occ) throw new NotFoundException('Session not found.');
    const svc = (await this.services.findOne({ _id: occ.serviceId, organizationId: orgId }).lean().exec()) as Lean | null;
    if (!svc) throw new NotFoundException('Session not found.');
    return { occ, svc, win: this.windowOf(occ, svc, settings, now) };
  }

  /** Services that use Smart Check-in (attendance on, members or visitors, QR allowed). */
  checkinServiceFilter(orgId: Types.ObjectId): Lean {
    return { organizationId: orgId, 'publication.status': { $in: ['published', 'paused'] }, 'attendance.enabled': { $ne: false } };
  }

  /**
   * Which session a screen shows: a pinned session while it is not over,
   * otherwise the open session of its service / location, otherwise the
   * one that just closed (30 minutes), otherwise the next one.
   */
  async displaySession(display: Lean, settings: Lean, now = new Date()): Promise<{ current: Session | null; next: Session[] }> {
    const orgId = display.organizationId as Types.ObjectId;
    if (display.occurrenceId) {
      const pinned = await this.session(orgId, display.occurrenceId, settings, now).catch(() => null);
      if (pinned && pinned.win.state !== 'closed') return { current: pinned, next: [] };
      if (pinned && now.getTime() - pinned.win.closesAt.getTime() < 30 * 60000 && !display.serviceId) return { current: pinned, next: [] };
    }
    const svcFilter: Lean = this.checkinServiceFilter(orgId);
    if (display.serviceId) svcFilter._id = display.serviceId;
    else {
      if (display.branchId) svcFilter.branchId = display.branchId;
      if (display.departmentId) svcFilter.departmentId = display.departmentId;
    }
    const services = (await this.services.find(svcFilter).limit(200).lean().exec()) as Lean[];
    const usable = services.filter((x) => x.attendance?.qr !== false && (x.attendance?.members !== false || x.attendance?.visitors !== false));
    if (!usable.length) return { current: null, next: [] };
    const byId = new Map(usable.map((x) => [String(x._id), x]));
    const occs = (await this.occurrences
      .find({ organizationId: orgId, serviceId: { $in: usable.map((x) => x._id) }, startsAt: { $gte: new Date(now.getTime() - 2 * 86400000), $lte: new Date(now.getTime() + 21 * 86400000) } })
      .sort({ startsAt: 1 })
      .limit(300)
      .lean()
      .exec()) as Lean[];
    const sessions = occs.map((occ) => {
      const svc = byId.get(String(occ.serviceId))!;
      return { occ, svc, win: this.windowOf(occ, svc, settings, now) };
    });
    const open = sessions.filter((x) => isOpen(x.win.state));
    const upcoming = sessions.filter((x) => x.win.state === 'upcoming' && x.svc.publication?.status === 'published');
    if (open.length) return { current: open[0], next: upcoming.slice(0, 3) };
    const recent = sessions.filter((x) => (x.win.state === 'closed' || x.win.state === 'cancelled') && now.getTime() - x.win.closesAt.getTime() < 30 * 60000);
    if (recent.length && (!upcoming.length || upcoming[0].win.opensAt.getTime() - now.getTime() > 5 * 60000)) {
      return { current: recent[recent.length - 1], next: upcoming.slice(0, 3) };
    }
    const cancelledNext = sessions.find((x) => x.win.state === 'cancelled' && new Date(x.occ.startsAt).getTime() > now.getTime() && (!upcoming.length || new Date(x.occ.startsAt) < new Date(upcoming[0].occ.startsAt)));
    if (cancelledNext && new Date(cancelledNext.occ.startsAt).getTime() - now.getTime() < 6 * 3600_000) return { current: cancelledNext, next: upcoming.slice(0, 3) };
    if (upcoming.length) return { current: upcoming[0], next: upcoming.slice(1, 4) };
    return { current: null, next: [] };
  }

  /** Screens that may be showing this session (to push updates). */
  async displaysFor(orgId: Types.ObjectId, occ?: Lean | null, svc?: Lean | null): Promise<Lean[]> {
    const or: Lean[] = [{ serviceId: null, occurrenceId: null }];
    if (occ) or.push({ occurrenceId: occ._id });
    if (svc) or.push({ serviceId: svc._id });
    return (await this.displayModel.find({ organizationId: orgId, status: { $ne: 'revoked' }, $or: or }).select('_id').lean().exec()) as Lean[];
  }

  /* ---------------------------------------------------------- members */

  /** Membership filter for the people expected at a session. */
  expectedFilter(orgId: Types.ObjectId, svc: Lean): Lean {
    const f: Lean = { organizationId: orgId, status: MembershipStatus.Active };
    const e = svc.attendance?.eligible ?? 'all';
    if (e === 'branch' && svc.branchId) f.branchId = svc.branchId;
    if (e === 'department' && svc.departmentId) f.departmentIds = svc.departmentId;
    if (e === 'group' && svc.attendance?.groupId) f.groupIds = svc.attendance.groupId;
    return f;
  }

  isEligible(m: Lean, svc: Lean): boolean {
    const e = svc.attendance?.eligible ?? 'all';
    if (e === 'branch' && svc.branchId) return String(m.branchId ?? '') === String(svc.branchId);
    if (e === 'department' && svc.departmentId) return (m.departmentIds ?? []).map(String).includes(String(svc.departmentId));
    if (e === 'group' && svc.attendance?.groupId) return (m.groupIds ?? []).map(String).includes(String(svc.attendance.groupId));
    return true;
  }

  async activeMembership(orgId: Types.ObjectId, userId: string): Promise<Lean | null> {
    const Membership = this.s.model('Membership');
    if (!Membership || !Types.ObjectId.isValid(userId)) return null;
    return (await Membership.findOne({ organizationId: orgId, userId: new Types.ObjectId(userId), status: MembershipStatus.Active })
      .select('_id userId branchId departmentIds groupIds profile.displayName')
      .lean()
      .exec()) as Lean | null;
  }

  /** First name only (what a check-in screen may say). */
  async firstName(userId: unknown, m?: Lean | null): Promise<string> {
    const User = this.s.model('User');
    const u = User && Types.ObjectId.isValid(String(userId)) ? ((await User.findById(String(userId)).select('firstName').lean().exec()) as Lean | null) : null;
    const first = String(u?.firstName ?? '').trim() || String(m?.profile?.displayName ?? '').trim().split(/\s+/)[0] || '';
    return first.slice(0, 40);
  }

  async memberNames(orgId: Types.ObjectId, ids: unknown[]): Promise<Map<string, { name: string; userId: string }>> {
    const out = new Map<string, { name: string; userId: string }>();
    const valid = [...new Set(ids.map(String))].filter((x) => Types.ObjectId.isValid(x)).map((x) => new Types.ObjectId(x));
    const Membership = this.s.model('Membership');
    if (!valid.length || !Membership) return out;
    const rows = (await Membership.find({ _id: { $in: valid }, organizationId: orgId }).select('userId profile.displayName').lean().exec()) as Lean[];
    const User = this.s.model('User');
    const missing = rows.filter((r) => !r.profile?.displayName).map((r) => r.userId);
    const users = User && missing.length ? ((await User.find({ _id: { $in: missing } }).select('firstName lastName').lean().exec()) as Lean[]) : [];
    const un = new Map(users.map((u) => [String(u._id), `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim()]));
    for (const r of rows) out.set(String(r._id), { name: String(r.profile?.displayName || un.get(String(r.userId)) || 'Member'), userId: String(r.userId) });
    return out;
  }

  /* ------------------------------------------------------- attendance */

  /** The church event of a session (created when attendance is first recorded). */
  async eventOf(org: Lean, s: Session): Promise<Types.ObjectId> {
    if (s.occ.churchEventId) return s.occ.churchEventId as Types.ObjectId;
    const id = await this.schedules.ensureChurchEvent(org, s.occ, s.svc);
    s.occ.churchEventId = id;
    return id;
  }

  /** Attendance records of a session (check-ins and absence records). */
  async entriesOf(occ: Lean): Promise<Lean[]> {
    if (!occ.churchEventId) return [];
    return (await this.attendanceModel().find({ eventId: occ.churchEventId }).lean().exec()) as Lean[];
  }

  /**
   * Records a member's presence. Server time is authoritative; lateness is
   * stored apart from the arrival time. A presence replaces an absence
   * record of the same session. The unique (event, member, kind) index
   * makes a second check-in impossible, even when two arrive together.
   */
  async recordPresence(
    org: Lean,
    s: Session,
    membershipId: Types.ObjectId,
    o: { arrival: Date; method: string; displayId?: unknown; flagged?: boolean; flagReason?: string; recordedById?: string | null; note?: string; online?: boolean },
  ): Promise<{ already: boolean; entry: Lean; late: boolean; lateMinutes: number }> {
    const Attendance = this.attendanceModel();
    const eventId = await this.eventOf(org, s);
    const existing = (await Attendance.findOne({ eventId, memberId: membershipId, kind: 'check_in' }).lean().exec()) as Lean | null;
    if (existing) return { already: true, entry: existing, late: Number(existing.lateMinutes ?? 0) > 0, lateMinutes: Number(existing.lateMinutes ?? 0) };
    const l = lateness(o.arrival, new Date(s.occ.startsAt), Number(s.svc.attendance?.graceMinutes ?? 0));
    const doc = {
      organizationId: org._id,
      eventId,
      memberId: membershipId,
      kind: 'check_in',
      attendanceType: o.online ? AttendanceType.Online : AttendanceType.InPerson,
      occurredAt: o.arrival,
      occurrenceId: s.occ._id,
      lateMinutes: l.lateMinutes,
      method: o.method,
      displayId: o.displayId && Types.ObjectId.isValid(String(o.displayId)) ? new Types.ObjectId(String(o.displayId)) : null,
      flagged: Boolean(o.flagged),
      flagReason: o.flagged ? String(o.flagReason ?? '').slice(0, 200) : '',
      recordedById: o.recordedById && Types.ObjectId.isValid(o.recordedById) ? new Types.ObjectId(o.recordedById) : null,
      note: o.note ? String(o.note).slice(0, 500) : null,
    };
    try {
      const created = await Attendance.create(doc);
      await Attendance.deleteOne({ eventId, memberId: membershipId, kind: 'absence_report' }).exec();
      return { already: false, entry: (created as any).toObject?.() ?? created, ...l };
    } catch (e: any) {
      if (e?.code !== 11000) throw e;
      const cur = (await Attendance.findOne({ eventId, memberId: membershipId, kind: 'check_in' }).lean().exec()) as Lean;
      return { already: true, entry: cur, late: Number(cur?.lateMinutes ?? 0) > 0, lateMinutes: Number(cur?.lateMinutes ?? 0) };
    }
  }

  /* --------------------------------------------------------- recipients */

  /** Owner + administrators holding a permission (for staff notifications). */
  async staffWith(org: Lean, perm: ChurchPermission): Promise<string[]> {
    const ids = new Set<string>();
    if (org.createdByUserId) ids.add(String(org.createdByUserId));
    const Membership = this.s.model('Membership');
    if (Membership) {
      const rows = (await Membership.find({ organizationId: org._id, status: MembershipStatus.Active, role: { $in: ADMIN_ROLES }, permissions: perm }).select('userId').limit(50).lean().exec()) as Lean[];
      rows.forEach((r) => ids.add(String(r.userId)));
    }
    return [...ids];
  }

  /* --------------------------------------------------------- formatting */

  sessionOut(s: Session, tz?: string) {
    const zone = String(s.occ.timeZone || tz || 'UTC');
    return {
      id: String(s.occ._id),
      serviceId: String(s.svc._id),
      name: String(s.occ.name || s.svc.name),
      date: String(s.occ.date),
      today: s.occ.date === localYmd(new Date(), zone),
      startsAt: iso(s.occ.startsAt),
      endsAt: iso(s.occ.endsAt),
      timeZone: zone,
      status: String(s.occ.status),
      state: s.win.state,
      opensAt: s.win.opensAt.toISOString(),
      closesAt: s.win.closesAt.toISOString(),
      minutes: s.win.minutes,
      override: s.occ.checkinOverride ?? null,
      participation: String(s.occ.participation ?? s.svc.participation ?? 'in_person'),
      locationName: String(s.occ.locationName || s.svc.location?.name || ''),
      branchId: s.occ.branchId ? String(s.occ.branchId) : null,
      members: s.svc.attendance?.members !== false,
      visitors: s.svc.attendance?.visitors !== false,
      qr: s.svc.attendance?.qr !== false,
      lateTracking: Boolean(s.svc.attendance?.lateTracking),
      graceMinutes: Number(s.svc.attendance?.graceMinutes ?? 0),
      eligible: String(s.svc.attendance?.eligible ?? 'all'),
      cancelReason: s.occ.status === 'cancelled' ? String(s.occ.cancelReason ?? '') : '',
    };
  }

  displaySettingsOf(display: Lean, settings: Lean): DisplaySettings {
    return cleanDisplay({ ...settings.defaultDisplay, ...(display.settings ?? {}) }, {}, (u) => u);
  }

  todayRange(tz: string, days = 0): { from: string; to: string } {
    const today = localYmd(new Date(), tz);
    return { from: today, to: addDays(today, days) };
  }
}
