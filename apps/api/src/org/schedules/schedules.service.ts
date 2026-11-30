/**
 * Services & Schedules — administration: services and their recurring
 * schedules, individual occurrences, opening hours, temporary closures,
 * settings, statistics, history and attendance. Every rule is enforced here.
 *
 * Attendance reuses the existing systems: members → church_attendance (one
 * church event per occurrence, created when first needed), visitors → Connect
 * visits, planned visits → organization_visits, invited guests → invitation
 * records. Nothing is copied into a second attendance store.
 */

import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Types } from 'mongoose';

import { buildCsv, buildXlsx } from '../../events/registrations/xlsx-lite';
import { AttendanceService } from '../attendance/services/attendance.service';
import { AttendanceType } from '../enums/attendance-type.enum';
import { EventType } from '../enums/event-type.enum';
import { ChurchPermission } from '../enums/permission.enum';
import { MembershipStatus } from '../enums/membership-status.enum';
import {
  RECURRENCE_TYPES,
  addDays,
  cleanPeriods,
  daysBetween,
  describeRecurrence,
  isHhmm,
  isValidTimeZone,
  isYmd,
  localHhmm,
  localYmd,
  occurrenceInstants,
  registrationOpen,
  serviceStatus,
  weekdayOf,
  zonedLocalToUtc,
  type DayHours,
} from './schedule-time';
import { EXCEPTION_TYPES, HOURS_KINDS, SERVICE_ICONS, typesFor, wordingFor } from './schedules.catalog';
import { type Lean } from './schedules.schemas';
import { HORIZON_DAYS, ScheduleStore, addressOf, iso, settingsDefaults, str, type Scope } from './schedules.store';

const P = ChurchPermission;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^\+?[0-9()\s.-]{6,24}$/;

function bool(v: unknown, d: boolean): boolean {
  return typeof v === 'boolean' ? v : d;
}
function int(v: unknown, d: number | null, min: number, max: number): number | null {
  if (v === null || v === '' || v === undefined) return d;
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : d;
}

@Injectable()
export class SchedulesService implements OnModuleInit, OnModuleDestroy {
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly s: ScheduleStore,
    private readonly attendance: AttendanceService,
    private readonly events: EventEmitter2,
  ) {}

  /* ============================================================ context */

  private async ctx(organizationId: string, userId: string, perm: ChurchPermission) {
    const org = await this.s.organization(organizationId);
    await this.s.require(organizationId, userId, perm);
    const settings = await this.s.settings(org._id);
    const scope = await this.s.scope(org, userId);
    const tz = await this.s.timeZone(org._id, settings);
    return { org, settings, scope, tz };
  }

  private async service(orgId: Types.ObjectId, id: string, scope: Scope): Promise<Lean> {
    const svc = (await this.s.serviceModel.findOne({ _id: this.s.oid(id, 'service'), organizationId: orgId }).lean().exec()) as Lean | null;
    if (!svc) throw new NotFoundException('Service not found.');
    this.s.assertBranch(scope, svc.branchId);
    return svc;
  }

  private async occurrence(orgId: Types.ObjectId, id: string, scope: Scope): Promise<{ occ: Lean; svc: Lean }> {
    const occ = (await this.s.occurrenceModel.findOne({ _id: this.s.oid(id, 'occurrence'), organizationId: orgId }).lean().exec()) as Lean | null;
    if (!occ) throw new NotFoundException('Occurrence not found.');
    const svc = (await this.s.serviceModel.findOne({ _id: occ.serviceId, organizationId: orgId }).lean().exec()) as Lean | null;
    if (!svc) throw new NotFoundException('Service not found.');
    this.s.assertBranch(scope, svc.branchId);
    return { occ, svc };
  }

  /* ============================================================ options */

  async options(organizationId: string, userId: string) {
    const { org, settings, scope, tz } = await this.ctx(organizationId, userId, P.ViewSchedules);
    const branches = (await this.s.branches(org._id)).filter((b) => scope.all || scope.branchIds.includes(String(b._id)));
    const Dept = this.s.model('Department');
    const departments = Dept ? ((await Dept.find({ organizationId: org._id, isArchived: { $ne: true } }).select('name').sort({ name: 1 }).limit(300).lean().exec()) as Lean[]) : [];
    const Membership = this.s.model('Membership');
    const staffRows = Membership
      ? ((await Membership.find({ organizationId: org._id, status: MembershipStatus.Active, role: { $in: ['administrator', 'pastor_director', 'leader', 'staff'] } })
          .select('userId profile.displayName')
          .limit(300)
          .lean()
          .exec()) as Lean[])
      : [];
    const names = await this.userNames(staffRows.filter((r) => !r.profile?.displayName).map((r) => r.userId));
    const Live = this.s.model('LiveEvent');
    const lives = Live
      ? ((await Live.find({ organizationId: org._id, isArchived: { $ne: true }, state: { $in: ['scheduled', 'live'] } }).select('title scheduledStart state visibility').sort({ scheduledStart: 1 }).limit(50).lean().exec()) as Lean[])
      : [];
    const perms = await this.permissionsOf(organizationId, userId);
    return {
      organization: { id: String(org._id), name: org.name, type: org.organizationType ?? '', logoUrl: org.logoUrl ?? null, bannerUrl: org.bannerMediaType === 'video' ? null : org.bannerUrl ?? null },
      wording: wordingFor(org.organizationType),
      types: typesFor(org.organizationType),
      icons: SERVICE_ICONS,
      recurrences: RECURRENCE_TYPES,
      hoursKinds: HOURS_KINDS,
      exceptionTypes: EXCEPTION_TYPES,
      timeZone: tz,
      today: localYmd(new Date(), tz),
      settings,
      branches: branches.map((b) => ({ id: String(b._id), name: String(b.name ?? ''), main: Boolean(b.isMainLocation), timeZone: String(b.timezone ?? '') || tz, address: addressOf(b) })),
      departments: departments.map((d) => ({ id: String(d._id), name: String(d.name ?? '') })),
      staff: staffRows.map((r) => ({ id: String(r._id), name: String(r.profile?.displayName || names.get(String(r.userId)) || 'Member') })),
      liveEvents: lives.map((l) => ({ id: String(l._id), title: String(l.title ?? ''), startsAt: iso(l.scheduledStart), state: l.state, visibility: l.visibility })),
      scopeAll: scope.all,
      can: perms,
    };
  }

  private async permissionsOf(organizationId: string, userId: string) {
    const list: [string, ChurchPermission][] = [
      ['view', P.ViewSchedules],
      ['create', P.CreateServices],
      ['edit', P.EditServices],
      ['publish', P.PublishServices],
      ['recurring', P.ManageRecurringSchedules],
      ['hours', P.ManageOpeningHours],
      ['closures', P.ManageTemporaryClosures],
      ['registrations', P.ManageServiceRegistrations],
      ['attendance', P.ManageAttendance],
      ['history', P.ViewServiceHistory],
      ['export', P.ExportScheduleReports],
      ['settings', P.ManageScheduleSettings],
    ];
    const out: Record<string, boolean> = {};
    for (const [k, p] of list) out[k] = await this.s.can(organizationId, userId, p);
    return out;
  }

  private async userNames(userIds: unknown[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    const ids = userIds.filter((x) => x && Types.ObjectId.isValid(String(x)));
    const User = this.s.model('User');
    if (!ids.length || !User) return out;
    for (const u of (await User.find({ _id: { $in: ids } }).select('firstName lastName username').lean().exec()) as Lean[]) {
      out.set(String(u._id), [u.firstName, u.lastName].filter(Boolean).join(' ') || String(u.username ?? ''));
    }
    return out;
  }

  /* ======================================================= validation */

  /** Validates and normalizes a service from the wizard. `prev` = current document when editing. */
  private async clean(org: Lean, scope: Scope, tz: string, body: Lean, prev: Lean | null): Promise<Lean> {
    const orgId = org._id as Types.ObjectId;
    const name = str(body?.name ?? prev?.name, 120);
    if (!name) throw new BadRequestException('Enter the service name.');
    const types = typesFor(org.organizationType);
    const type = str(body?.type ?? prev?.type, 60) || 'other';
    const typeLabel = str(body?.typeLabel ?? prev?.typeLabel, 60) || types.find((t) => t.key === type)?.label || '';
    const icon = (SERVICE_ICONS as readonly string[]).includes(String(body?.icon)) ? String(body.icon) : prev?.icon || types.find((t) => t.key === type)?.icon || 'calendar';

    // Location (branch) — must belong to the organization and to the person's scope.
    const branchRaw = body?.branchId !== undefined ? body.branchId : prev?.branchId;
    let branchId: Types.ObjectId | null = null;
    let branch: Lean | null = null;
    if (branchRaw) {
      branchId = this.s.oid(branchRaw, 'location');
      branch = (await this.s.model('Branch')?.findOne({ _id: branchId, organizationId: orgId }).select('name timezone address').lean().exec()) as Lean | null;
      if (!branch) throw new BadRequestException('That location was not found.');
    }
    this.s.assertBranch(scope, branchId);

    let departmentId: Types.ObjectId | null = null;
    const deptRaw = body?.departmentId !== undefined ? body.departmentId : prev?.departmentId;
    if (deptRaw) {
      departmentId = this.s.oid(deptRaw, 'department');
      const ok = await this.s.model('Department')?.exists({ _id: departmentId, organizationId: orgId });
      if (!ok) throw new BadRequestException('That department or ministry was not found.');
    }
    let responsibleMembershipId: Types.ObjectId | null = null;
    const respRaw = body?.responsibleMembershipId !== undefined ? body.responsibleMembershipId : prev?.responsibleMembershipId;
    if (respRaw) {
      responsibleMembershipId = this.s.oid(respRaw, 'staff member');
      const ok = await this.s.model('Membership')?.exists({ _id: responsibleMembershipId, organizationId: orgId, status: MembershipStatus.Active });
      if (!ok) throw new BadRequestException('That staff member was not found.');
    }
    const contactEmail = str(body?.contactEmail ?? prev?.contactEmail, 160).toLowerCase();
    if (contactEmail && !EMAIL_RE.test(contactEmail)) throw new BadRequestException('Enter a valid contact email.');
    const contactPhone = str(body?.contactPhone ?? prev?.contactPhone, 30);
    if (contactPhone && !PHONE_RE.test(contactPhone)) throw new BadRequestException('Enter a valid contact phone number.');
    const coverRaw = body?.coverUrl !== undefined ? body.coverUrl : prev?.coverUrl;
    const coverUrl = coverRaw === prev?.coverUrl && prev ? String(prev.coverUrl ?? '') : this.s.ownImage(String(orgId), coverRaw);

    // Schedule
    const sch = { ...(prev?.schedule ?? {}), ...(body?.schedule ?? {}) };
    const rec = { ...(prev?.schedule?.recurrence ?? {}), ...(body?.schedule?.recurrence ?? {}) };
    if (!isYmd(sch.startDate)) throw new BadRequestException('Choose the start date.');
    if (!isHhmm(sch.startTime) || !isHhmm(sch.endTime)) throw new BadRequestException('Enter the start and end times (HH:mm).');
    if (sch.startTime === sch.endTime) throw new BadRequestException('The end time must be different from the start time.');
    const timeZone = str(sch.timeZone, 60) || String(branch?.timezone ?? '') || tz;
    if (!isValidTimeZone(timeZone)) throw new BadRequestException('Choose a valid time zone.');
    const rtype = (RECURRENCE_TYPES as readonly string[]).includes(rec.type) ? rec.type : 'weekly';
    const weekdays = Array.isArray(rec.weekdays) ? [...new Set(rec.weekdays.map(Number).filter((d: number) => Number.isInteger(d) && d >= 0 && d <= 6))].sort() : [];
    if (rtype === 'weekdays' && !weekdays.length) throw new BadRequestException('Choose at least one day of the week.');
    const endDate = rec.endDate ? String(rec.endDate) : null;
    if (endDate && (!isYmd(endDate) || endDate < sch.startDate)) throw new BadRequestException('The recurrence end date must be on or after the start date.');
    const recurrence = {
      type: rtype,
      interval: int(rec.interval, 1, 1, 52) as number,
      unit: ['day', 'week', 'month'].includes(rec.unit) ? rec.unit : 'week',
      weekdays: rtype === 'once' || rtype === 'daily' || rtype === 'yearly' ? [] : weekdays,
      monthlyMode: rec.monthlyMode === 'nth' ? 'nth' : 'day',
      endDate,
    };

    // Participation
    const participation = ['in_person', 'online', 'hybrid'].includes(body?.participation) ? body.participation : prev?.participation || 'in_person';
    const loc = { ...(prev?.location ?? {}), ...(body?.location ?? {}) };
    const location = { name: str(loc.name, 120) || String(branch?.name ?? ''), address: str(loc.address, 300) || addressOf(branch) };
    const on = { ...(prev?.online ?? {}), ...(body?.online ?? {}) };
    const source = participation === 'in_person' ? 'none' : ['none', 'fockis_live', 'meeting', 'external'].includes(on.source) ? on.source : 'none';
    let liveEventId: Types.ObjectId | null = null;
    if ((source === 'fockis_live' || source === 'meeting') && on.liveEventId) {
      liveEventId = this.s.oid(on.liveEventId, 'livestream');
      const ok = await this.s.model('LiveEvent')?.exists({ _id: liveEventId, organizationId: orgId });
      if (!ok) throw new BadRequestException('That livestream was not found.');
    }
    let url = '';
    if (source === 'external') {
      url = str(on.url, 500);
      let u: URL | null = null;
      try {
        u = new URL(url);
      } catch {
        u = null;
      }
      if (!u || u.protocol !== 'https:' || u.username || u.password) throw new BadRequestException('Use a secure (https) meeting link without credentials in it.');
      // Never keep passwords / tokens that some links carry.
      for (const k of [...u.searchParams.keys()]) if (/^(pwd|password|pass|token|key|secret)$/i.test(k)) throw new BadRequestException('Remove the password from the meeting link; share it with participants another way.');
      url = u.toString();
    }
    const online = { source, liveEventId, url, label: str(on.label, 60) };

    // Registration — reuses capacity rules; paid participation goes through Events.
    const rg = { ...(prev?.registration ?? {}), ...(body?.registration ?? {}) };
    const registration = {
      mode: ['none', 'optional', 'required'].includes(rg.mode) ? rg.mode : 'none',
      guests: bool(rg.guests, true),
      members: bool(rg.members, true),
      capacity: int(rg.capacity, null, 1, 100000),
      opensHoursBefore: int(rg.opensHoursBefore, null, 1, 24 * 90),
      closesMinutesBefore: int(rg.closesMinutesBefore, 0, 0, 7 * 24 * 60) ?? 0,
    };
    if (registration.mode !== 'none' && !registration.guests && !registration.members) throw new BadRequestException('Allow guests, members, or both to register.');

    const at = { ...(prev?.attendance ?? {}), ...(body?.attendance ?? {}) };
    const attendance = {
      enabled: bool(at.enabled, true),
      members: bool(at.members, true),
      visitors: bool(at.visitors, true),
      qr: bool(at.qr, true),
      manual: bool(at.manual, true),
      online: bool(at.online, participation !== 'in_person'),
      opensMinutesBefore: int(at.opensMinutesBefore, 30, 0, 600) as number,
      closesMinutesAfter: int(at.closesMinutesAfter, 60, 0, 1440) as number,
      lateTracking: bool(at.lateTracking, false),
      graceMinutes: int(at.graceMinutes, 0, 0, 240) as number,
      eligible: ['all', 'branch', 'department', 'group'].includes(at.eligible) ? at.eligible : 'all',
      groupId: null as Types.ObjectId | null,
    };
    if (attendance.eligible === 'group') {
      attendance.groupId = this.s.oid(at.groupId, 'group');
      if (!(await this.s.model('ChurchGroup')?.exists({ _id: attendance.groupId, organizationId: orgId }))) throw new BadRequestException('That group was not found.');
    }
    if (attendance.eligible === 'department' && !departmentId) throw new BadRequestException('Choose the department or ministry whose members are expected.');
    if (attendance.eligible === 'branch' && !branchId) throw new BadRequestException('Choose the location whose members are expected.');

    const pb = { ...(prev?.publication ?? {}), ...(body?.publication ?? {}) };
    const publication = {
      ...(prev?.publication ?? {}),
      visibility: ['public', 'members', 'private'].includes(pb.visibility) ? pb.visibility : 'public',
      showOnSchedule: bool(pb.showOnSchedule, true),
      showOnCalendar: bool(pb.showOnCalendar, true),
      allowVisitorRegistration: bool(pb.allowVisitorRegistration, true),
      allowInvites: bool(pb.allowInvites, true),
      featured: bool(pb.featured, false),
    };

    return {
      name,
      type,
      typeLabel,
      icon,
      shortDescription: str(body?.shortDescription ?? prev?.shortDescription, 200),
      description: str(body?.description ?? prev?.description, 4000),
      coverUrl,
      branchId,
      departmentId,
      responsibleMembershipId,
      contactEmail,
      contactPhone,
      adminNote: str(body?.adminNote ?? prev?.adminNote, 1000),
      schedule: { startDate: sch.startDate, startTime: sch.startTime, endTime: sch.endTime, timeZone, recurrence },
      participation,
      location,
      online,
      registration,
      attendance,
      publication,
    };
  }

  private scheduleChanged(a: Lean, b: Lean): boolean {
    return JSON.stringify(a.schedule) !== JSON.stringify(b.schedule) || String(a.branchId ?? '') !== String(b.branchId ?? '');
  }

  /* ============================================================ services */

  async listServices(organizationId: string, userId: string, q: Lean) {
    const { org, scope, tz } = await this.ctx(organizationId, userId, P.ViewSchedules);
    await this.s.ensureHorizon(org._id, tz);
    const filter: Lean = { organizationId: org._id, ...this.s.branchFilter(scope) };
    const status = str(q?.status, 20);
    if (status === 'all') {
      /* everything, archived included */
    } else if (['draft', 'scheduled', 'published', 'paused', 'archived'].includes(status)) filter['publication.status'] = status;
    else filter['publication.status'] = { $ne: 'archived' };
    if (q?.branch && Types.ObjectId.isValid(String(q.branch))) filter.branchId = new Types.ObjectId(String(q.branch));
    if (q?.department && Types.ObjectId.isValid(String(q.department))) filter.departmentId = new Types.ObjectId(String(q.department));
    if (q?.type) filter.type = str(q.type, 60);
    if (q?.participation && ['in_person', 'online', 'hybrid'].includes(q.participation)) filter.participation = q.participation;
    const text = str(q?.q, 80);
    if (text) filter.name = { $regex: text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
    const rows = (await this.s.serviceModel.find(filter).sort({ 'schedule.startTime': 1, name: 1 }).limit(500).lean().exec()) as Lean[];
    const now = new Date();
    const nexts = rows.length
      ? ((await this.s.occurrenceModel
          .aggregate([
            { $match: { serviceId: { $in: rows.map((r) => r._id) }, endsAt: { $gt: now }, status: { $ne: 'cancelled' } } },
            { $sort: { startsAt: 1 } },
            { $group: { _id: '$serviceId', id: { $first: '$_id' }, startsAt: { $first: '$startsAt' }, endsAt: { $first: '$endsAt' }, status: { $first: '$status' } } },
          ])
          .exec()) as Lean[])
      : [];
    const nextBy = new Map(nexts.map((n) => [String(n._id), n]));
    const branchNames = new Map((await this.s.branches(org._id)).map((b) => [String(b._id), String(b.name ?? '')]));
    return {
      timeZone: tz,
      items: rows.map((r) => {
        const n = nextBy.get(String(r._id));
        return {
          ...this.serviceOut(r, branchNames),
          next: n ? { id: String(n.id), startsAt: iso(n.startsAt), endsAt: iso(n.endsAt), status: n.status } : null,
        };
      }),
    };
  }

  private serviceOut(r: Lean, branchNames?: Map<string, string>) {
    return {
      id: String(r._id),
      name: r.name,
      type: r.type,
      typeLabel: r.typeLabel || '',
      icon: r.icon || 'calendar',
      shortDescription: r.shortDescription || '',
      branchId: r.branchId ? String(r.branchId) : null,
      branchName: r.branchId ? branchNames?.get(String(r.branchId)) ?? '' : '',
      departmentId: r.departmentId ? String(r.departmentId) : null,
      schedule: r.schedule,
      recurrenceText: describeRecurrence({ ...r.schedule.recurrence, type: r.schedule.recurrence?.type ?? 'weekly' }, r.schedule.startDate),
      participation: r.participation,
      location: r.location,
      status: r.publication?.status ?? 'draft',
      visibility: r.publication?.visibility ?? 'public',
      featured: Boolean(r.publication?.featured),
      publishAt: iso(r.publication?.publishAt),
      registrationMode: r.registration?.mode ?? 'none',
      updatedAt: iso(r.updatedAt),
    };
  }

  async getService(organizationId: string, userId: string, id: string) {
    const { org, scope } = await this.ctx(organizationId, userId, P.ViewSchedules);
    const r = await this.service(org._id, id, scope);
    const branchNames = new Map((await this.s.branches(org._id)).map((b) => [String(b._id), String(b.name ?? '')]));
    return {
      ...this.serviceOut(r, branchNames),
      description: r.description,
      coverUrl: r.coverUrl || '',
      responsibleMembershipId: r.responsibleMembershipId ? String(r.responsibleMembershipId) : null,
      contactEmail: r.contactEmail,
      contactPhone: r.contactPhone,
      adminNote: r.adminNote,
      online: { ...r.online, liveEventId: r.online?.liveEventId ? String(r.online.liveEventId) : null },
      registration: r.registration,
      attendance: r.attendance,
      publication: { ...r.publication, publishAt: iso(r.publication?.publishAt), publishedAt: iso(r.publication?.publishedAt) },
    };
  }

  async createService(organizationId: string, userId: string, body: Lean) {
    const { org, scope, tz, settings } = await this.ctx(organizationId, userId, P.CreateServices);
    const doc = await this.clean(org, scope, tz, body, null);
    const pub = await this.publicationFor(organizationId, userId, body?.publish, body?.publishAt);
    const _id = new Types.ObjectId();
    const created = await this.s.serviceModel.create({
      _id,
      organizationId: org._id,
      seriesId: _id,
      ...doc,
      publication: { ...doc.publication, ...pub },
      createdBy: this.s.optOid(userId),
      updatedBy: this.s.optOid(userId),
    });
    const lean = created.toObject();
    const today = localYmd(new Date(), lean.schedule.timeZone);
    await this.s.ensureOccurrences(lean, addDays(today, -1), addDays(today, HORIZON_DAYS));
    await this.s.audit(org._id, userId, { action: 'schedules.service_created', targetType: 'service', targetId: String(_id), targetLabel: doc.name, after: { status: pub.status } });
    if (pub.status === 'published') await this.announcePublished(org, lean, settings);
    return this.getService(organizationId, userId, String(_id));
  }

  /** draft | now | schedule → publication fields (publishing needs its own permission). */
  private async publicationFor(organizationId: string, userId: string, mode: unknown, at: unknown): Promise<Lean> {
    if (mode !== 'now' && mode !== 'schedule') return { status: 'draft', publishAt: null };
    await this.s.require(organizationId, userId, P.PublishServices);
    if (mode === 'now') return { status: 'published', publishAt: null, publishedAt: new Date(), pausedAt: null };
    const when = at ? new Date(String(at)) : null;
    if (!when || Number.isNaN(when.getTime()) || when.getTime() <= Date.now()) throw new BadRequestException('Choose a publication date in the future.');
    return { status: 'scheduled', publishAt: when };
  }

  /**
   * Edit a service. scope "series" (default) changes the whole series from
   * today; "future" splits it at `fromDate`: past occurrences keep the old
   * rules, the new rules apply from that date on.
   */
  async updateService(organizationId: string, userId: string, id: string, body: Lean) {
    const { org, scope, tz } = await this.ctx(organizationId, userId, P.EditServices);
    const prev = await this.service(org._id, id, scope);
    if (prev.publication?.status === 'archived') throw new BadRequestException('Restore the service before editing it.');
    const next = await this.clean(org, scope, tz, body, prev);
    const changed = this.scheduleChanged(prev, next);
    if (changed) await this.s.require(organizationId, userId, P.ManageRecurringSchedules);
    const today = localYmd(new Date(), next.schedule.timeZone);

    if (changed && body?.scope === 'future') {
      const fromDate = String(body?.fromDate ?? '');
      if (!isYmd(fromDate) || fromDate <= prev.schedule.startDate) throw new BadRequestException('Choose the first date the new schedule applies to (after the series start).');
      if (fromDate < today) throw new BadRequestException('Changes can only apply from today on; past occurrences are kept as they were.');
      // Old series ends the day before.
      await this.s.serviceModel.updateOne({ _id: prev._id }, { $set: { 'schedule.recurrence.endDate': addDays(fromDate, -1), updatedBy: this.s.optOid(userId) } }).exec();
      const newId = new Types.ObjectId();
      const startDate = next.schedule.startDate > fromDate ? next.schedule.startDate : fromDate;
      const created = await this.s.serviceModel.create({
        _id: newId,
        organizationId: org._id,
        seriesId: prev.seriesId ?? prev._id,
        ...next,
        schedule: { ...next.schedule, startDate },
        publication: { ...prev.publication, ...next.publication },
        createdBy: this.s.optOid(userId),
        updatedBy: this.s.optOid(userId),
      });
      const fresh = created.toObject();
      // Future occurrences of the old series: move the ones people already use, drop the others.
      const old = (await this.s.occurrenceModel.find({ serviceId: prev._id, date: { $gte: fromDate } }).lean().exec()) as Lean[];
      const newDates = new Set(this.s.datesOf(fresh, fromDate, addDays(fromDate, HORIZON_DAYS + 7)));
      for (const o of old) {
        if (await this.s.hasActivity(o)) {
          if (newDates.has(String(o.date))) {
            const { startsAt, endsAt } = occurrenceInstants(String(o.date), fresh.schedule.startTime, fresh.schedule.endTime, fresh.schedule.timeZone);
            await this.s.occurrenceModel.updateOne({ _id: o._id }, { $set: { serviceId: newId, startsAt, endsAt, timeZone: fresh.schedule.timeZone, ...this.s.snapshot(fresh) } }).exec().catch(() => undefined);
          } else {
            await this.s.occurrenceModel.updateOne({ _id: o._id }, { $set: { status: 'cancelled', cancelReason: 'The schedule changed.' } }).exec();
          }
        } else {
          await this.s.occurrenceModel.deleteOne({ _id: o._id }).exec();
        }
      }
      await this.s.ensureOccurrences(fresh, fromDate, addDays(today, HORIZON_DAYS));
      await this.s.audit(org._id, userId, { action: 'schedules.series_split', targetType: 'service', targetId: String(newId), targetLabel: next.name, details: `New schedule from ${fromDate}` });
      return this.getService(organizationId, userId, String(newId));
    }

    await this.s.serviceModel.updateOne({ _id: prev._id }, { $set: { ...next, updatedBy: this.s.optOid(userId) } }).exec();
    const saved = (await this.s.serviceModel.findById(prev._id).lean().exec()) as Lean;
    if (changed) await this.s.resyncFuture(saved, today);
    else {
      // Name / place changes show on future occurrences that were not edited one by one.
      await this.s.occurrenceModel
        .updateMany({ serviceId: prev._id, startsAt: { $gt: new Date() }, overridden: false }, { $set: { ...this.s.snapshot(saved), liveEventId: saved.online?.liveEventId ?? null } })
        .exec();
    }
    await this.s.audit(org._id, userId, { action: changed ? 'schedules.series_changed' : 'schedules.service_updated', targetType: 'service', targetId: String(prev._id), targetLabel: next.name });
    if (changed) await this.notifyFutureRegistrants(org, saved, 'The schedule of this service changed. Please check the new time.');
    return this.getService(organizationId, userId, String(prev._id));
  }

  async duplicate(organizationId: string, userId: string, id: string) {
    const { org, scope } = await this.ctx(organizationId, userId, P.CreateServices);
    const prev = await this.service(org._id, id, scope);
    const _id = new Types.ObjectId();
    const { _id: _old, createdAt: _c, updatedAt: _u, generatedThrough: _g, seriesId: _s, ...rest } = prev;
    void _old;
    void _c;
    void _u;
    void _g;
    void _s;
    await this.s.serviceModel.create({
      ...rest,
      _id,
      seriesId: _id,
      name: `${prev.name} (copy)`.slice(0, 120),
      publication: { ...prev.publication, status: 'draft', publishAt: null, publishedAt: null, pausedAt: null, featured: false },
      archivedAt: null,
      generatedThrough: '',
      createdBy: this.s.optOid(userId),
      updatedBy: this.s.optOid(userId),
    });
    const fresh = (await this.s.serviceModel.findById(_id).lean().exec()) as Lean;
    const today = localYmd(new Date(), fresh.schedule.timeZone);
    await this.s.ensureOccurrences(fresh, addDays(today, -1), addDays(today, HORIZON_DAYS));
    await this.s.audit(org._id, userId, { action: 'schedules.service_duplicated', targetType: 'service', targetId: String(_id), targetLabel: fresh.name });
    return this.getService(organizationId, userId, String(_id));
  }

  /** publish | unpublish | pause | resume | archive | restore. Unpublishing never deletes anything. */
  async serviceAction(organizationId: string, userId: string, id: string, action: string) {
    const perm = ['archive', 'restore'].includes(action) ? P.EditServices : P.PublishServices;
    const { org, scope, settings } = await this.ctx(organizationId, userId, perm);
    const svc = await this.service(org._id, id, scope);
    const st = String(svc.publication?.status ?? 'draft');
    const set: Lean = {};
    switch (action) {
      case 'publish':
        if (st === 'archived') throw new BadRequestException('Restore the service first.');
        Object.assign(set, { 'publication.status': 'published', 'publication.publishedAt': new Date(), 'publication.publishAt': null, 'publication.pausedAt': null });
        break;
      case 'unpublish':
        Object.assign(set, { 'publication.status': 'draft', 'publication.publishAt': null });
        break;
      case 'pause':
        if (st !== 'published') throw new BadRequestException('Only a published service can be paused.');
        Object.assign(set, { 'publication.status': 'paused', 'publication.pausedAt': new Date() });
        break;
      case 'resume':
        if (st !== 'paused') throw new BadRequestException('This service is not paused.');
        Object.assign(set, { 'publication.status': 'published', 'publication.pausedAt': null });
        break;
      case 'archive':
        Object.assign(set, { 'publication.status': 'archived', archivedAt: new Date() });
        break;
      case 'restore':
        if (st !== 'archived') throw new BadRequestException('This service is not archived.');
        Object.assign(set, { 'publication.status': 'draft', archivedAt: null, generatedThrough: '' });
        break;
      default:
        throw new BadRequestException('Unknown action.');
    }
    await this.s.serviceModel.updateOne({ _id: svc._id }, { $set: { ...set, updatedBy: this.s.optOid(userId) } }).exec();
    await this.s.audit(org._id, userId, { action: `schedules.service_${action}`, targetType: 'service', targetId: String(svc._id), targetLabel: svc.name, before: { status: st }, after: { status: set['publication.status'] } });
    const fresh = (await this.s.serviceModel.findById(svc._id).lean().exec()) as Lean;
    if (action === 'publish' && st !== 'published') await this.announcePublished(org, fresh, settings);
    if (action === 'restore') {
      const today = localYmd(new Date(), fresh.schedule.timeZone);
      await this.s.ensureOccurrences(fresh, addDays(today, -1), addDays(today, HORIZON_DAYS));
    }
    return this.getService(organizationId, userId, String(svc._id));
  }

  private async announcePublished(org: Lean, svc: Lean, settings: Lean) {
    if (!settings.notifyOnPublish || svc.publication?.visibility === 'private') return;
    const ids = await this.s.memberUserIds(org._id);
    await this.s.notify(ids, {
      title: `New: ${svc.name}`,
      message: `${org.name} published ${svc.name} — ${describeRecurrence(this.s.recurrenceOf(svc), svc.schedule.startDate)}, ${svc.schedule.startTime}.`,
      link: `/organizations/${String(org._id)}/services/${String(svc._id)}`,
      entityId: String(org._id),
      entityType: 'organization_service',
    });
  }

  /* ========================================================= occurrences */

  /** Occurrences in a range, with live counts. Generates missing ones (idempotent). */
  async occurrences(organizationId: string, userId: string, q: Lean) {
    const { org, scope, tz } = await this.ctx(organizationId, userId, P.ViewSchedules);
    const today = localYmd(new Date(), tz);
    const from = isYmd(q?.from) ? String(q.from) : today;
    let to = isYmd(q?.to) ? String(q.to) : addDays(from, 30);
    if (to < from) throw new BadRequestException('The end of the range is before its start.');
    if (daysBetween(from, to) > 400) to = addDays(from, 400);
    const svcFilter: Lean = { organizationId: org._id, ...this.s.branchFilter(scope) };
    if (q?.service && Types.ObjectId.isValid(String(q.service))) svcFilter._id = new Types.ObjectId(String(q.service));
    if (q?.branch && Types.ObjectId.isValid(String(q.branch))) svcFilter.branchId = new Types.ObjectId(String(q.branch));
    if (q?.department && Types.ObjectId.isValid(String(q.department))) svcFilter.departmentId = new Types.ObjectId(String(q.department));
    if (q?.type) svcFilter.type = str(q.type, 60);
    if (q?.participation && ['in_person', 'online', 'hybrid'].includes(q.participation)) svcFilter.participation = q.participation;
    if (q?.publication && ['draft', 'scheduled', 'published', 'paused', 'archived'].includes(q.publication)) svcFilter['publication.status'] = q.publication;
    else svcFilter['publication.status'] = { $ne: 'archived' };
    const services = (await this.s.serviceModel.find(svcFilter).lean().exec()) as Lean[];
    // Never invent history before a service existed.
    for (const svc of services) {
      const created = svc.createdAt ? localYmd(new Date(svc.createdAt), svc.schedule.timeZone) : from;
      const f = from < created ? created : from;
      if (f <= to && (to > String(svc.generatedThrough ?? '') || f < today)) await this.s.ensureOccurrences(svc, f, to);
    }
    const svcById = new Map(services.map((x) => [String(x._id), x]));
    const startUtc = zonedLocalToUtc(from, '00:00', tz);
    const endUtc = zonedLocalToUtc(addDays(to, 1), '00:00', tz);
    const occFilter: Lean = { organizationId: org._id, serviceId: { $in: services.map((x) => x._id) }, startsAt: { $gte: startUtc, $lt: endUtc } };
    const rows = (await this.s.occurrenceModel.find(occFilter).sort({ startsAt: 1 }).limit(3000).lean().exec()) as Lean[];
    const counts = await this.countsFor(org._id, rows);
    const settings = await this.s.settings(org._id);
    const now = new Date();
    let items = rows.map((o) => this.occOut(o, svcById.get(String(o.serviceId)), counts.get(String(o._id)), now, settings));
    if (q?.status) items = items.filter((x) => x.state === q.status || x.status === q.status);
    return { timeZone: tz, from, to, items };
  }

  private occOut(o: Lean, svc: Lean | undefined, c: Counts | undefined, now: Date, settings: Lean) {
    const status = serviceStatus(now, o, svc ? { ...svc.registration, full: false } : null, { starting: settings.startingSoonMinutes, ending: settings.endingSoonMinutes });
    return {
      id: String(o._id),
      serviceId: String(o.serviceId),
      date: o.date,
      name: o.name || svc?.name || '',
      icon: svc?.icon || 'calendar',
      type: svc?.type ?? '',
      startsAt: iso(o.startsAt),
      endsAt: iso(o.endsAt),
      timeZone: o.timeZone,
      localStart: localHhmm(new Date(o.startsAt), o.timeZone),
      localEnd: localHhmm(new Date(o.endsAt), o.timeZone),
      localDate: localYmd(new Date(o.startsAt), o.timeZone),
      branchId: o.branchId ? String(o.branchId) : null,
      participation: o.participation,
      locationName: o.locationName,
      status: o.status,
      state: status.state,
      minutes: status.minutes,
      overridden: Boolean(o.overridden),
      publicNote: o.publicNote || '',
      cancelReason: o.cancelReason || '',
      publication: svc?.publication?.status ?? 'draft',
      counts: c ?? emptyCounts(),
    };
  }

  /** Registrations, invited guests and attendance per occurrence, from the existing records. */
  private async countsFor(orgId: Types.ObjectId, occs: Lean[]): Promise<Map<string, Counts>> {
    const out = new Map<string, Counts>();
    if (!occs.length) return out;
    for (const o of occs) out.set(String(o._id), emptyCounts());
    const ids = occs.map((o) => o._id);
    const byEvent = new Map(occs.filter((o) => o.churchEventId).map((o) => [String(o.churchEventId), o]));
    const ChurchEvent = this.s.model('ChurchEvent');
    const Attendance = this.s.model('AttendanceEntry');
    const Visit = this.s.model('VisitorVisit');
    const Planned = this.s.model('OrganizationVisit');
    const Invitation = this.s.model('Invitation');

    if (byEvent.size && ChurchEvent) {
      const evs = (await ChurchEvent.find({ _id: { $in: [...byEvent.keys()].map((x) => new Types.ObjectId(x)) } }).select('rsvps').lean().exec()) as Lean[];
      for (const e of evs) {
        const o = byEvent.get(String(e._id));
        if (!o) continue;
        out.get(String(o._id))!.memberRegistrations = (e.rsvps ?? []).filter((r: Lean) => r.status === 'going').length;
      }
    }
    if (byEvent.size && Attendance) {
      const rows = (await Attendance.aggregate([
        { $match: { organizationId: orgId, eventId: { $in: [...byEvent.keys()].map((x) => new Types.ObjectId(x)) }, kind: 'check_in' } },
        { $group: { _id: { e: '$eventId', t: '$attendanceType' }, n: { $sum: 1 }, at: { $push: '$occurredAt' } } },
      ]).exec()) as Lean[];
      for (const r of rows) {
        const o = byEvent.get(String(r._id.e));
        if (!o) continue;
        const c = out.get(String(o._id))!;
        if (r._id.t === 'online') c.onlineMembers += r.n;
        else c.membersPresent += r.n;
        const lateCut = new Date(o.startsAt).getTime() + 60000;
        c.late += (r.at as Date[]).filter((d) => new Date(d).getTime() >= lateCut).length;
      }
    }
    let visitIdsByOcc = new Map<string, Types.ObjectId[]>();
    if (Visit) {
      const rows = (await Visit.find({ organizationId: orgId, serviceOccurrenceId: { $in: ids } }).select('_id serviceOccurrenceId guests').lean().exec()) as Lean[];
      for (const v of rows) {
        const c = out.get(String(v.serviceOccurrenceId));
        if (!c) continue;
        c.visitorsPresent += 1;
        const list = visitIdsByOcc.get(String(v.serviceOccurrenceId)) ?? [];
        list.push(v._id);
        visitIdsByOcc.set(String(v.serviceOccurrenceId), list);
      }
    }
    if (Planned) {
      const rows = (await Planned.find({ organizationId: orgId, serviceOccurrenceId: { $in: ids }, status: { $nin: ['cancelled'] } }).select('serviceOccurrenceId adults children').lean().exec()) as Lean[];
      for (const v of rows) {
        const c = out.get(String(v.serviceOccurrenceId));
        if (c) c.guestRegistrations += Number(v.adults ?? 1) + Number(v.children ?? 0);
      }
    }
    const allVisitIds = [...visitIdsByOcc.values()].flat();
    if (Invitation && allVisitIds.length) {
      const rows = (await Invitation.find({ organizationId: orgId, visitIds: { $in: allVisitIds }, revokedAt: null }).select('visitIds attendedAt').lean().exec()) as Lean[];
      for (const [occId, vids] of visitIdsByOcc) {
        const set = new Set(vids.map(String));
        const c = out.get(occId)!;
        for (const inv of rows) {
          if ((inv.visitIds ?? []).some((v: unknown) => set.has(String(v)))) {
            c.invitedGuests += 1;
            if (inv.attendedAt) c.invitedPresent += 1;
          }
        }
      }
    }
    visitIdsByOcc = new Map();
    for (const c of out.values()) {
      c.registrations = c.memberRegistrations + c.guestRegistrations;
      c.attendance = c.membersPresent + c.onlineMembers + c.visitorsPresent;
    }
    return out;
  }

  async occurrenceDetail(organizationId: string, userId: string, id: string) {
    const { org, scope, settings } = await this.ctx(organizationId, userId, P.ViewSchedules);
    const { occ, svc } = await this.occurrence(org._id, id, scope);
    const counts = (await this.countsFor(org._id, [occ])).get(String(occ._id));
    const canPrivate = await this.s.can(organizationId, userId, P.ManageServiceRegistrations);
    const canAttendance = await this.s.can(organizationId, userId, P.ViewAttendance);
    const members: Lean[] = [];
    const registrations: Lean[] = [];
    if (occ.churchEventId) {
      const ev = (await this.s.model('ChurchEvent')?.findById(occ.churchEventId).select('rsvps').lean().exec()) as Lean | null;
      const going = (ev?.rsvps ?? []).filter((r: Lean) => r.status === 'going');
      const att = canAttendance
        ? ((await this.s.model('AttendanceEntry')?.find({ eventId: occ.churchEventId, kind: 'check_in' }).select('memberId attendanceType occurredAt recordedById').lean().exec()) as Lean[] | undefined) ?? []
        : [];
      const memberIds = [...going.map((g: Lean) => g.memberId), ...att.map((a) => a.memberId)];
      const names = await this.memberNames(org._id, memberIds);
      if (canPrivate) for (const g of going) registrations.push({ kind: 'member', name: names.get(String(g.memberId)) ?? 'Member', at: iso(g.respondedAt), people: 1 });
      for (const a of att) members.push({ memberId: String(a.memberId), name: names.get(String(a.memberId)) ?? 'Member', type: a.attendanceType, at: iso(a.occurredAt), late: new Date(a.occurredAt).getTime() >= new Date(occ.startsAt).getTime() + 60000, manual: Boolean(a.recordedById) });
    }
    const planned = canPrivate
      ? (((await this.s.model('OrganizationVisit')?.find({ organizationId: org._id, serviceOccurrenceId: occ._id }).select('firstName lastName adults children status createdAt').sort({ createdAt: 1 }).limit(500).lean().exec()) as Lean[] | undefined) ?? [])
      : [];
    for (const p of planned) registrations.push({ kind: 'guest', name: `${p.firstName ?? ''} ${p.lastName ?? ''}`.trim(), at: iso(p.createdAt), people: Number(p.adults ?? 1) + Number(p.children ?? 0), status: p.status });
    const visits = canAttendance
      ? (((await this.s.model('VisitorVisit')?.find({ organizationId: org._id, serviceOccurrenceId: occ._id }).select('_id visitorId submittedAt firstTime guests reference').lean().exec()) as Lean[] | undefined) ?? [])
      : [];
    const visitorNames = new Map<string, string>();
    if (visits.length) {
      const V = this.s.model('Visitor');
      const rows = V ? ((await V.find({ _id: { $in: visits.map((v) => v.visitorId) } }).select('firstName lastName').lean().exec()) as Lean[]) : [];
      rows.forEach((r) => visitorNames.set(String(r._id), `${r.firstName ?? ''} ${r.lastName ?? ''}`.trim()));
    }
    return {
      occurrence: this.occOut(occ, svc, counts, new Date(), settings),
      service: { id: String(svc._id), name: svc.name, registration: svc.registration, attendance: svc.attendance, participation: svc.participation },
      registrations,
      members,
      visitors: visits.map((v) => ({ visitId: String(v._id), name: visitorNames.get(String(v.visitorId)) || 'Visitor', at: iso(v.submittedAt), firstTime: v.firstTime, guests: v.guests ?? 0, reference: v.reference })),
      checkInPath: `/organizations/${String(org._id)}/services/check-in/${String(occ._id)}`,
    };
  }

  private async memberNames(orgId: Types.ObjectId, ids: unknown[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    const valid = [...new Set(ids.map(String))].filter((x) => Types.ObjectId.isValid(x)).map((x) => new Types.ObjectId(x));
    const Membership = this.s.model('Membership');
    if (!valid.length || !Membership) return out;
    const rows = (await Membership.find({ _id: { $in: valid }, organizationId: orgId }).select('userId profile.displayName').lean().exec()) as Lean[];
    const users = await this.userNames(rows.filter((r) => !r.profile?.displayName).map((r) => r.userId));
    for (const r of rows) out.set(String(r._id), String(r.profile?.displayName || users.get(String(r.userId)) || 'Member'));
    return out;
  }

  /**
   * "This occurrence only": cancel, reschedule / move, postpone, restore, or
   * change its public note. Past occurrences cannot be changed.
   */
  async editOccurrence(organizationId: string, userId: string, id: string, body: Lean) {
    const { org, scope } = await this.ctx(organizationId, userId, P.ManageRecurringSchedules);
    const { occ, svc } = await this.occurrence(org._id, id, scope);
    const action = str(body?.action, 20);
    if (new Date(occ.endsAt).getTime() < Date.now() && action !== 'note' && action !== 'recording') throw new BadRequestException('Completed occurrences are kept as history and cannot be changed.');
    const set: Lean = { overridden: true };
    let notice = '';
    switch (action) {
      case 'cancel':
        Object.assign(set, { status: 'cancelled', cancelReason: str(body?.reason, 300), publicNote: str(body?.publicNote, 300) });
        notice = `${svc.name} on ${occ.date} is cancelled.${set.cancelReason ? ` ${set.cancelReason}` : ''}`;
        break;
      case 'postpone':
        Object.assign(set, { status: 'postponed', publicNote: str(body?.publicNote, 300) });
        notice = `${svc.name} on ${occ.date} is postponed. A new date will be shared.`;
        break;
      case 'reschedule': {
        const date = String(body?.date ?? '');
        const start = String(body?.startTime ?? '');
        const end = String(body?.endTime ?? '');
        if (!isYmd(date) || !isHhmm(start) || !isHhmm(end) || start === end) throw new BadRequestException('Choose the new date, start and end times.');
        const { startsAt, endsAt } = occurrenceInstants(date, start, end, occ.timeZone);
        if (startsAt.getTime() < Date.now()) throw new BadRequestException('Choose a time in the future.');
        Object.assign(set, { status: 'rescheduled', startsAt, endsAt, originalStartsAt: occ.originalStartsAt ?? occ.startsAt, publicNote: str(body?.publicNote, 300) });
        notice = `${svc.name} moved to ${date} at ${start}.`;
        break;
      }
      case 'restore': {
        const { startsAt, endsAt } = occurrenceInstants(String(occ.date), svc.schedule.startTime, svc.schedule.endTime, occ.timeZone);
        Object.assign(set, { status: 'scheduled', startsAt, endsAt, originalStartsAt: null, cancelReason: '', publicNote: '', overridden: false });
        notice = `${svc.name} on ${occ.date} takes place as planned.`;
        break;
      }
      case 'note':
        Object.assign(set, { publicNote: str(body?.publicNote, 300) });
        delete set.overridden;
        break;
      case 'recording': {
        const url = str(body?.recordingUrl, 500);
        if (url) {
          let u: URL | null = null;
          try {
            u = new URL(url);
          } catch {
            u = null;
          }
          if (!u || u.protocol !== 'https:') throw new BadRequestException('Use a secure (https) recording link.');
        }
        Object.assign(set, { recordingUrl: url });
        delete set.overridden;
        break;
      }
      default:
        throw new BadRequestException('Unknown action.');
    }
    await this.s.occurrenceModel.updateOne({ _id: occ._id }, { $set: set }).exec();
    if (occ.churchEventId && set.startsAt) await this.s.model('ChurchEvent')?.updateOne({ _id: occ.churchEventId }, { $set: { startsAt: set.startsAt, endsAt: set.endsAt } }).exec();
    await this.s.audit(org._id, userId, { action: `schedules.occurrence_${action}`, targetType: 'service_occurrence', targetId: String(occ._id), targetLabel: `${svc.name} · ${occ.date}`, before: { status: occ.status, startsAt: iso(occ.startsAt) }, after: { status: set.status ?? occ.status, startsAt: iso(set.startsAt ?? occ.startsAt) } });
    if (notice) await this.notifyRegistrants(org, { ...occ, ...set }, svc, notice);
    const settings = await this.s.settings(org._id);
    const fresh = (await this.s.occurrenceModel.findById(occ._id).lean().exec()) as Lean;
    return this.occOut(fresh, svc, (await this.countsFor(org._id, [fresh])).get(String(fresh._id)), new Date(), settings);
  }

  /** Tell registered members and planned visitors about a change (in-app + transactional email). */
  private async notifyRegistrants(org: Lean, occ: Lean, svc: Lean, message: string) {
    const settings = await this.s.settings(org._id);
    if (!settings.notifyOnChange) return;
    const userIds: string[] = [];
    if (occ.churchEventId) {
      const ev = (await this.s.model('ChurchEvent')?.findById(occ.churchEventId).select('rsvps').lean().exec()) as Lean | null;
      const mids = (ev?.rsvps ?? []).filter((r: Lean) => r.status === 'going').map((r: Lean) => r.memberId);
      if (mids.length) {
        const rows = (await this.s.model('Membership')?.find({ _id: { $in: mids } }).select('userId').lean().exec()) as Lean[] | undefined;
        (rows ?? []).forEach((r) => userIds.push(String(r.userId)));
      }
    }
    const planned = ((await this.s.model('OrganizationVisit')?.find({ organizationId: org._id, serviceOccurrenceId: occ._id, status: { $nin: ['cancelled'] } }).select('userId email firstName').lean().exec()) as Lean[] | undefined) ?? [];
    for (const p of planned) {
      if (p.userId) userIds.push(String(p.userId));
      else if (p.email) this.s.email(String(p.email), `${svc.name} — update from ${org.name}`, [`Hello ${p.firstName ?? ''},`, '', message, '', `You receive this message because you registered for ${svc.name}.`]);
    }
    await this.s.notify(userIds, { title: `${svc.name}: schedule update`, message, link: `/organizations/${String(org._id)}/services/${String(svc._id)}`, entityId: String(org._id), entityType: 'organization_service' });
  }

  private async notifyFutureRegistrants(org: Lean, svc: Lean, message: string) {
    const rows = (await this.s.occurrenceModel.find({ serviceId: svc._id, startsAt: { $gt: new Date() } }).limit(60).lean().exec()) as Lean[];
    for (const o of rows) if (await this.s.hasActivity(o)) await this.notifyRegistrants(org, o, svc, message);
  }

  /* ========================================================= attendance */

  /** The existing church event the existing attendance records attach to (created once, race-safe). */
  async ensureChurchEvent(org: Lean, occ: Lean, svc: Lean): Promise<Types.ObjectId> {
    if (occ.churchEventId) return occ.churchEventId as Types.ObjectId;
    const ChurchEvent = this.s.model('ChurchEvent');
    if (!ChurchEvent) throw new BadRequestException('Attendance is not available.');
    const faith = wordingFor(org.organizationType).category === 'faith';
    const ev = await ChurchEvent.create({
      organizationId: org._id,
      branchId: occ.branchId ?? null,
      title: occ.name || svc.name,
      eventType: faith && ['worship', 'youth', 'fellowship'].includes(svc.type) ? EventType.ChurchService : svc.type === 'bible_study' ? EventType.BibleStudy : EventType.Meeting,
      startsAt: occ.startsAt,
      endsAt: occ.endsAt,
      departmentId: svc.departmentId ?? null,
      description: svc.shortDescription || null,
      location: occ.locationName || null,
      isOnline: occ.participation !== 'in_person',
      capacity: svc.registration?.capacity ?? null,
      requiresRsvp: svc.registration?.mode === 'required',
      rsvps: [],
    });
    const claimed = await this.s.occurrenceModel.findOneAndUpdate({ _id: occ._id, churchEventId: null }, { $set: { churchEventId: ev._id } }, { new: true }).lean().exec();
    if (!claimed) {
      await ChurchEvent.deleteOne({ _id: ev._id }).exec();
      const cur = (await this.s.occurrenceModel.findById(occ._id).select('churchEventId').lean().exec()) as Lean;
      return cur.churchEventId as Types.ObjectId;
    }
    return ev._id as Types.ObjectId;
  }

  /** Staff check-in of a member (manual). Duplicates are impossible (existing unique index). */
  async recordMember(organizationId: string, userId: string, id: string, body: Lean) {
    const { org, scope } = await this.ctx(organizationId, userId, P.ManageAttendance);
    const { occ, svc } = await this.occurrence(org._id, id, scope);
    if (!svc.attendance?.enabled || !svc.attendance?.members) throw new BadRequestException('Member attendance is turned off for this service.');
    if (!svc.attendance?.manual) throw new BadRequestException('Manual check-in is turned off for this service.');
    if (new Date(occ.startsAt).getTime() - Date.now() > 24 * 3600_000) throw new BadRequestException('Attendance can be recorded from the day of the occurrence.');
    const eventId = await this.ensureChurchEvent(org, occ, svc);
    const type = body?.type === 'online' ? AttendanceType.Online : AttendanceType.InPerson;
    if (type === AttendanceType.Online && !svc.attendance?.online) throw new BadRequestException('Online attendance is turned off for this service.');
    const ids: string[] = (Array.isArray(body?.memberIds) ? body.memberIds : [body?.memberId]).map(String).filter((x: string) => Types.ObjectId.isValid(x)).slice(0, 200);
    if (!ids.length) throw new BadRequestException('Choose the member(s) to check in.');
    let recorded = 0;
    for (const memberId of ids) {
      await this.attendance.recordAttendance(organizationId, { eventId: String(eventId), memberId, attendanceType: type } as any, userId);
      recorded++;
    }
    await this.s.audit(org._id, userId, { action: 'schedules.attendance_recorded', targetType: 'service_occurrence', targetId: String(occ._id), targetLabel: `${svc.name} · ${occ.date}`, details: `${recorded} member(s)` });
    return { recorded };
  }

  /** Staff confirm that a visitor who said "I'm visiting" attended → verified invitation attendance. */
  async verifyVisitor(organizationId: string, userId: string, id: string, visitId: string) {
    const { org, scope } = await this.ctx(organizationId, userId, P.ManageAttendance);
    const { occ } = await this.occurrence(org._id, id, scope);
    const v = (await this.s.model('VisitorVisit')?.findOne({ _id: this.s.oid(visitId, 'visit'), organizationId: org._id, serviceOccurrenceId: occ._id }).select('_id').lean().exec()) as Lean | null;
    if (!v) throw new NotFoundException('Visit not found for this occurrence.');
    this.events.emit('invitations.visit.checked_in', { organizationId: String(org._id), visitId: String(v._id), at: new Date().toISOString(), staffId: userId, online: occ.participation === 'online' });
    await this.s.audit(org._id, userId, { action: 'schedules.visitor_verified', targetType: 'visit', targetId: String(v._id) });
    return { verified: true };
  }

  /** A member checks themselves in (QR code at the door, or online). */
  async selfCheckIn(organizationId: string, userId: string, id: string, body: Lean) {
    const org = await this.s.organization(organizationId);
    const occ = (await this.s.occurrenceModel.findOne({ _id: this.s.oid(id, 'occurrence'), organizationId: org._id }).lean().exec()) as Lean | null;
    if (!occ) throw new NotFoundException('Occurrence not found.');
    const svc = (await this.s.serviceModel.findOne({ _id: occ.serviceId, organizationId: org._id }).lean().exec()) as Lean | null;
    if (!svc || !['published', 'paused'].includes(svc.publication?.status)) throw new NotFoundException('Occurrence not found.');
    if (['cancelled', 'postponed'].includes(occ.status)) throw new BadRequestException('This occurrence was cancelled.');
    const online = body?.type === 'online';
    if (!svc.attendance?.enabled || !svc.attendance?.members || (online ? !svc.attendance?.online : !svc.attendance?.qr)) throw new BadRequestException('Self check-in is not available for this service.');
    const now = Date.now();
    const opens = new Date(occ.startsAt).getTime() - (svc.attendance.opensMinutesBefore ?? 30) * 60000;
    const closes = new Date(occ.endsAt).getTime() + (svc.attendance.closesMinutesAfter ?? 60) * 60000;
    if (now < opens) throw new BadRequestException('Check-in is not open yet.');
    if (now > closes) throw new BadRequestException('Check-in is closed.');
    const Membership = this.s.model('Membership');
    const m = Membership ? ((await Membership.findOne({ organizationId: org._id, userId: this.s.oid(userId, 'user'), status: MembershipStatus.Active }).select('_id').lean().exec()) as Lean | null) : null;
    if (!m) throw new ForbiddenException('Only members can check in here. Visitors can use “I’m Visiting”.');
    const eventId = await this.ensureChurchEvent(org, occ, svc);
    const Attendance = this.s.model('AttendanceEntry');
    if (!Attendance) throw new BadRequestException('Attendance is not available.');
    const existing = await Attendance.findOne({ eventId, memberId: m._id, kind: 'check_in' }).select('_id').lean().exec();
    if (!existing) {
      await Attendance.create({ organizationId: org._id, eventId, memberId: m._id, kind: 'check_in', attendanceType: online ? AttendanceType.Online : AttendanceType.InPerson, occurredAt: new Date() }).catch((e: any) => {
        if (e?.code !== 11000) throw e;
      });
    }
    return { checkedIn: true, already: Boolean(existing), service: svc.name, late: svc.attendance?.lateTracking ? now > new Date(occ.startsAt).getTime() + 60000 : false };
  }

  /** A member registers for an occurrence (existing church event RSVP). */
  async register(organizationId: string, userId: string, id: string, cancel = false) {
    const org = await this.s.organization(organizationId);
    const occ = (await this.s.occurrenceModel.findOne({ _id: this.s.oid(id, 'occurrence'), organizationId: org._id }).lean().exec()) as Lean | null;
    if (!occ) throw new NotFoundException('Occurrence not found.');
    const svc = (await this.s.serviceModel.findOne({ _id: occ.serviceId, organizationId: org._id }).lean().exec()) as Lean | null;
    if (!svc || svc.publication?.status !== 'published' || svc.publication?.visibility === 'private') throw new NotFoundException('Occurrence not found.');
    const Membership = this.s.model('Membership');
    const m = Membership ? ((await Membership.findOne({ organizationId: org._id, userId: this.s.oid(userId, 'user'), status: MembershipStatus.Active }).select('_id').lean().exec()) as Lean | null) : null;
    if (!m) throw new ForbiddenException('Members register here; guests can use “Plan a Visit”.');
    if (svc.registration?.mode === 'none' || !svc.registration?.members) throw new BadRequestException('Registration is not open to members for this service.');
    const ChurchEvent = this.s.model('ChurchEvent')!;
    if (cancel) {
      if (occ.churchEventId) await ChurchEvent.updateOne({ _id: occ.churchEventId }, { $pull: { rsvps: { memberId: m._id } } }).exec();
      return { registered: false };
    }
    const now = new Date();
    const rule = svc.registration;
    if (!registrationOpen(now, occ, rule)) throw new BadRequestException('Registration is not open for this occurrence.');
    const eventId = await this.ensureChurchEvent(org, occ, svc);
    if (rule.capacity) {
      const c = (await this.countsFor(org._id, [{ ...occ, churchEventId: eventId }])).get(String(occ._id))!;
      if (c.registrations >= rule.capacity) throw new ConflictException('This occurrence is full.');
    }
    const res = await ChurchEvent.updateOne({ _id: eventId, 'rsvps.memberId': { $ne: m._id } }, { $push: { rsvps: { memberId: m._id, status: 'going', respondedAt: now } } }).exec();
    if (res.modifiedCount) {
      await this.s.notify([userId], {
        title: 'Registration confirmed',
        message: `You are registered for ${svc.name} on ${occ.date} at ${localHhmm(new Date(occ.startsAt), occ.timeZone)}.`,
        link: `/organizations/${String(org._id)}/services/${String(svc._id)}?date=${occ.date}`,
        entityId: String(org._id),
        entityType: 'organization_service',
      });
    }
    return { registered: true, already: !res.modifiedCount };
  }

  /* ======================================================= opening hours */

  async getHours(organizationId: string, userId: string, q: Lean) {
    const { org, scope, tz, settings } = await this.ctx(organizationId, userId, P.ViewSchedules);
    const filter: Lean = { organizationId: org._id };
    if (q?.branch && Types.ObjectId.isValid(String(q.branch))) {
      this.s.assertBranch(scope, q.branch);
      filter.branchId = new Types.ObjectId(String(q.branch));
    } else if (!scope.all) filter.branchId = { $in: scope.branchIds.map((x) => new Types.ObjectId(x)) };
    const rows = (await this.s.hoursModel.find(filter).sort({ branchId: 1, kind: 1, seasonFrom: 1 }).lean().exec()) as Lean[];
    const exFilter: Lean = { organizationId: org._id, cancelledAt: null, endsAt: { $gt: new Date(Date.now() - 30 * 86400_000) } };
    if (!scope.all) exFilter.branchId = { $in: [null, ...scope.branchIds.map((x) => new Types.ObjectId(x))] };
    const exceptions = (await this.s.exceptionModel.find(exFilter).sort({ startsAt: 1 }).limit(200).lean().exec()) as Lean[];
    return {
      timeZone: tz,
      primaryKind: settings.primaryHoursKind,
      hours: rows.map((r) => ({ id: String(r._id), branchId: r.branchId ? String(r.branchId) : null, kind: r.kind, label: r.label, seasonFrom: r.seasonFrom, seasonTo: r.seasonTo, published: r.published, days: r.days, updatedAt: iso(r.updatedAt) })),
      exceptions: exceptions.map((e) => this.exceptionOut(e)),
    };
  }

  private exceptionOut(e: Lean) {
    return {
      id: String(e._id),
      branchId: e.branchId ? String(e.branchId) : null,
      type: e.type,
      closed: e.closed,
      periods: e.periods ?? [],
      startsAt: iso(e.startsAt),
      endsAt: iso(e.endsAt),
      title: e.title,
      publicNote: e.publicNote,
      announce: e.announce,
      active: new Date(e.startsAt).getTime() <= Date.now() && new Date(e.endsAt).getTime() > Date.now(),
    };
  }

  async saveHours(organizationId: string, userId: string, body: Lean) {
    const { org, scope } = await this.ctx(organizationId, userId, P.ManageOpeningHours);
    const branchId = body?.branchId ? this.s.oid(body.branchId, 'location') : null;
    if (branchId && !(await this.s.model('Branch')?.exists({ _id: branchId, organizationId: org._id }))) throw new BadRequestException('That location was not found.');
    this.s.assertBranch(scope, branchId);
    const kind = /^[a-z_]{2,30}$/.test(String(body?.kind ?? '')) ? String(body.kind) : 'visiting';
    const seasonFrom = /^\d{2}-\d{2}$/.test(String(body?.seasonFrom ?? '')) ? String(body.seasonFrom) : '';
    const seasonTo = seasonFrom && /^\d{2}-\d{2}$/.test(String(body?.seasonTo ?? '')) ? String(body.seasonTo) : '';
    if (seasonFrom && !seasonTo) throw new BadRequestException('Choose when the seasonal schedule ends.');
    const days: DayHours[] = [];
    for (let d = 0; d < 7; d++) {
      const raw = (Array.isArray(body?.days) ? body.days : []).find((x: Lean) => Number(x?.day) === d) ?? {};
      const mode = ['open', 'closed', '24h', 'appointment'].includes(raw.mode) ? raw.mode : 'closed';
      const periods = mode === 'open' || mode === 'appointment' ? cleanPeriods(raw.periods) : [];
      if (mode === 'open' && !periods.length) throw new BadRequestException(`Add opening hours for ${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d]}, or mark it closed.`);
      const sorted = periods.slice().sort((a, b) => a.open.localeCompare(b.open));
      for (let i = 1; i < sorted.length; i++) if (sorted[i].open < sorted[i - 1].close && sorted[i - 1].close > sorted[i - 1].open) throw new BadRequestException('Opening periods of the same day overlap.');
      days.push({ day: d, mode, periods: sorted });
    }
    const filter = { organizationId: org._id, branchId, kind, seasonFrom };
    const before = (await this.s.hoursModel.findOne(filter).lean().exec()) as Lean | null;
    await this.s.hoursModel
      .updateOne(filter, { $set: { label: str(body?.label, 60), seasonTo, published: body?.published !== false, days, updatedBy: this.s.optOid(userId) } }, { upsert: true })
      .exec();
    await this.s.audit(org._id, userId, { action: 'schedules.hours_saved', targetType: 'opening_hours', targetLabel: `${kind}${seasonFrom ? ` ${seasonFrom}–${seasonTo}` : ''}`, before: before ? { days: before.days } : null, after: { days } });
    return this.getHours(organizationId, userId, { branch: branchId ? String(branchId) : undefined });
  }

  async deleteHours(organizationId: string, userId: string, id: string) {
    const { org, scope } = await this.ctx(organizationId, userId, P.ManageOpeningHours);
    const h = (await this.s.hoursModel.findOne({ _id: this.s.oid(id, 'hours'), organizationId: org._id }).lean().exec()) as Lean | null;
    if (!h) throw new NotFoundException('Opening hours not found.');
    this.s.assertBranch(scope, h.branchId);
    await this.s.hoursModel.deleteOne({ _id: h._id }).exec();
    await this.s.audit(org._id, userId, { action: 'schedules.hours_deleted', targetType: 'opening_hours', targetId: String(h._id), before: { kind: h.kind, days: h.days } });
    return { deleted: true };
  }

  async createException(organizationId: string, userId: string, body: Lean) {
    const { org, scope, tz } = await this.ctx(organizationId, userId, P.ManageTemporaryClosures);
    const branchId = body?.branchId ? this.s.oid(body.branchId, 'location') : null;
    if (branchId && !(await this.s.model('Branch')?.exists({ _id: branchId, organizationId: org._id }))) throw new BadRequestException('That location was not found.');
    this.s.assertBranch(scope, branchId);
    const type = (EXCEPTION_TYPES as readonly string[]).includes(body?.type) ? body.type : 'holiday';
    const closed = type !== 'special_hours';
    const zone = branchId ? await this.s.timeZone(org._id, undefined, branchId) : tz;
    const startsAt = body?.startDate && isYmd(body.startDate) ? zonedLocalToUtc(body.startDate, isHhmm(body?.startTime) ? body.startTime : '00:00', zone) : null;
    const endsAt = body?.endDate && isYmd(body.endDate) ? zonedLocalToUtc(isHhmm(body?.endTime) ? body.endDate : addDays(body.endDate, 1), isHhmm(body?.endTime) ? body.endTime : '00:00', zone) : null;
    if (!startsAt || !endsAt || endsAt <= startsAt) throw new BadRequestException('Choose when it starts and ends.');
    if (endsAt.getTime() < Date.now()) throw new BadRequestException('This period is already over.');
    if (daysBetween(localYmd(startsAt, zone), localYmd(endsAt, zone)) > 366) throw new BadRequestException('A closure or special period can last one year at most.');
    const periods = closed ? [] : cleanPeriods(body?.periods);
    if (!closed && !periods.length) throw new BadRequestException('Add the special opening hours.');
    const title = str(body?.title, 120);
    if (!title) throw new BadRequestException('Give it a short title (for example “Christmas Day”).');
    const doc = await this.s.exceptionModel.create({
      organizationId: org._id,
      branchId,
      type,
      closed,
      periods,
      startsAt,
      endsAt,
      title,
      publicNote: str(body?.publicNote, 500),
      announce: body?.announce === true,
      createdBy: this.s.optOid(userId),
    });
    await this.s.audit(org._id, userId, { action: closed ? 'schedules.closure_created' : 'schedules.special_hours_created', targetType: 'hours_exception', targetId: String(doc._id), targetLabel: title, after: { startsAt: iso(startsAt), endsAt: iso(endsAt) } });
    if (doc.announce) {
      await this.s.notify(await this.s.memberUserIds(org._id), {
        title: closed ? `${org.name}: temporarily closed` : `${org.name}: special opening hours`,
        message: `${title}${doc.publicNote ? ` — ${doc.publicNote}` : ''}`,
        link: `/organizations/${String(org._id)}/schedule`,
        entityId: String(org._id),
        entityType: 'organization_hours',
      });
    }
    return this.exceptionOut(doc.toObject());
  }

  /** Ends a closure now (normal hours come back) or removes a future one. Never deletes other records. */
  async cancelException(organizationId: string, userId: string, id: string) {
    const { org, scope } = await this.ctx(organizationId, userId, P.ManageTemporaryClosures);
    const e = (await this.s.exceptionModel.findOne({ _id: this.s.oid(id, 'closure'), organizationId: org._id }).lean().exec()) as Lean | null;
    if (!e) throw new NotFoundException('Not found.');
    this.s.assertBranch(scope, e.branchId);
    const now = new Date();
    if (new Date(e.startsAt) <= now) await this.s.exceptionModel.updateOne({ _id: e._id }, { $set: { endsAt: now } }).exec();
    else await this.s.exceptionModel.updateOne({ _id: e._id }, { $set: { cancelledAt: now } }).exec();
    await this.s.audit(org._id, userId, { action: 'schedules.exception_ended', targetType: 'hours_exception', targetId: String(e._id), targetLabel: e.title });
    return { ended: true };
  }

  /* ============================================================ settings */

  async getSettings(organizationId: string, userId: string) {
    const { org, tz } = await this.ctx(organizationId, userId, P.ViewSchedules);
    const s = await this.s.settings(org._id);
    return { ...s, effectiveTimeZone: tz, canEdit: await this.s.can(organizationId, userId, P.ManageScheduleSettings) };
  }

  async updateSettings(organizationId: string, userId: string, body: Lean) {
    const { org } = await this.ctx(organizationId, userId, P.ManageScheduleSettings);
    const before = await this.s.settings(org._id);
    if (body?.timeZone && !isValidTimeZone(String(body.timeZone))) throw new BadRequestException('Choose a valid time zone.');
    const sec = body?.section ?? {};
    const featured = Array.isArray(sec.featuredServiceIds) ? sec.featuredServiceIds.map(String).filter((x: string) => Types.ObjectId.isValid(x)).slice(0, 12) : before.section.featuredServiceIds;
    if (featured.length) {
      const n = await this.s.serviceModel.countDocuments({ organizationId: org._id, _id: { $in: featured.map((x: string) => new Types.ObjectId(x)) } }).exec();
      if (n !== featured.length) throw new BadRequestException('A featured service was not found.');
    }
    const backgroundUrl = sec.backgroundUrl !== undefined && sec.backgroundUrl !== before.section.backgroundUrl ? this.s.ownImage(String(org._id), sec.backgroundUrl) : before.section.backgroundUrl;
    const merged = settingsDefaults({ ...before, ...body, section: { ...before.section, ...sec, featuredServiceIds: featured, backgroundUrl } });
    await this.s.settingsModel
      .updateOne(
        { organizationId: org._id, branchId: null },
        { $set: { ...merged, section: { ...merged.section, featuredServiceIds: merged.section.featuredServiceIds.map((x: string) => new Types.ObjectId(x)) }, updatedBy: this.s.optOid(userId) } },
        { upsert: true },
      )
      .exec();
    const changed = Object.keys(merged).filter((k) => JSON.stringify(merged[k]) !== JSON.stringify(before[k]));
    await this.s.audit(org._id, userId, { action: 'schedules.settings_updated', targetType: 'schedule_settings', details: changed.join(', ') });
    return this.getSettings(organizationId, userId);
  }

  /* ========================================================== statistics */

  async overview(organizationId: string, userId: string, q: Lean) {
    const { org, scope, tz, settings } = await this.ctx(organizationId, userId, P.ViewSchedules);
    await this.s.ensureHorizon(org._id, tz);
    const today = localYmd(new Date(), tz);
    const svcFilter: Lean = { organizationId: org._id, ...this.s.branchFilter(scope) };
    if (q?.branch && Types.ObjectId.isValid(String(q.branch))) svcFilter.branchId = new Types.ObjectId(String(q.branch));
    if (q?.department && Types.ObjectId.isValid(String(q.department))) svcFilter.departmentId = new Types.ObjectId(String(q.department));
    if (q?.service && Types.ObjectId.isValid(String(q.service))) svcFilter._id = new Types.ObjectId(String(q.service));
    const services = (await this.s.serviceModel.find(svcFilter).select('publication participation registration').lean().exec()) as Lean[];
    const ids = services.map((x) => x._id);
    const byStatus = (st: string) => services.filter((x) => x.publication?.status === st).length;
    const now = new Date();
    const in30 = zonedLocalToUtc(addDays(today, 31), '00:00', tz);
    const upcoming = (await this.s.occurrenceModel
      .find({ serviceId: { $in: ids }, startsAt: { $gte: now, $lt: in30 }, status: { $nin: ['cancelled', 'postponed'] } })
      .lean()
      .exec()) as Lean[];
    const upcomingPublished = upcoming.filter((o) => services.find((x) => String(x._id) === String(o.serviceId))?.publication?.status === 'published');
    const upCounts = await this.countsFor(org._id, upcomingPublished);
    // Period for attendance statistics (defaults: this calendar year).
    const year = /^\d{4}$/.test(String(q?.year ?? '')) ? String(q.year) : '';
    const from = isYmd(q?.from) ? String(q.from) : year ? `${year}-01-01` : `${today.slice(0, 4)}-01-01`;
    const to = isYmd(q?.to) ? String(q.to) : year ? `${year}-12-31` : today;
    const past = (await this.s.occurrenceModel
      .find({ serviceId: { $in: ids }, startsAt: { $gte: zonedLocalToUtc(from, '00:00', tz), $lt: zonedLocalToUtc(addDays(to, 1), '00:00', tz) }, endsAt: { $lte: now } })
      .lean()
      .exec()) as Lean[];
    const pastCounts = await this.countsFor(org._id, past);
    const completed = past.filter((o) => !['cancelled', 'postponed'].includes(o.status));
    const withAttendance = completed.filter((o) => (pastCounts.get(String(o._id))?.attendance ?? 0) > 0);
    const totalAttendance = withAttendance.reduce((a, o) => a + (pastCounts.get(String(o._id))?.attendance ?? 0), 0);
    const sum = (k: keyof Counts, list: Lean[], m: Map<string, Counts>) => list.reduce((a, o) => a + Number(m.get(String(o._id))?.[k] ?? 0), 0);
    return {
      timeZone: tz,
      period: { from, to },
      stats: {
        activeServices: byStatus('published'),
        upcomingOccurrences: upcomingPublished.length,
        upcomingRegistrations: sum('registrations', upcomingPublished, upCounts),
        averageAttendance: withAttendance.length ? Math.round(totalAttendance / withAttendance.length) : null,
        averageOver: withAttendance.length,
        published: byStatus('published'),
        drafts: byStatus('draft'),
        scheduled: byStatus('scheduled'),
        paused: byStatus('paused'),
        private: services.filter((x) => x.publication?.visibility === 'private' && x.publication?.status !== 'archived').length,
        cancelledOccurrences: past.filter((o) => o.status === 'cancelled').length + upcoming.filter((o) => o.status === 'cancelled').length,
        completedOccurrences: completed.length,
        totalVisitors: sum('visitorsPresent', completed, pastCounts),
        onlineParticipation: sum('onlineMembers', completed, pastCounts),
        invitedGuests: sum('invitedGuests', completed, pastCounts),
      },
      publicPath: `/organizations/${String(org._id)}/schedule`,
      settings: { publicSchedule: settings.publicSchedule, enabled: settings.enabled },
    };
  }

  /* ============================================================= history */

  async history(organizationId: string, userId: string, q: Lean) {
    const { org, scope, tz } = await this.ctx(organizationId, userId, P.ViewServiceHistory);
    const today = localYmd(new Date(), tz);
    const year = /^\d{4}$/.test(String(q?.year ?? '')) ? String(q.year) : today.slice(0, 4);
    const month = /^(0[1-9]|1[0-2])$/.test(String(q?.month ?? '')) ? String(q.month) : '';
    const from = isYmd(q?.from) ? String(q.from) : month ? `${year}-${month}-01` : `${year}-01-01`;
    const to = isYmd(q?.to) ? String(q.to) : month ? addDays(`${month === '12' ? Number(year) + 1 : year}-${month === '12' ? '01' : String(Number(month) + 1).padStart(2, '0')}-01`, -1) : `${year}-12-31`;
    const svcFilter: Lean = { organizationId: org._id, ...this.s.branchFilter(scope) };
    for (const [k, f] of [['branch', 'branchId'], ['department', 'departmentId'], ['service', '_id']] as const) {
      if (q?.[k] && Types.ObjectId.isValid(String(q[k]))) svcFilter[f] = new Types.ObjectId(String(q[k]));
    }
    if (q?.type) svcFilter.type = str(q.type, 60);
    const services = (await this.s.serviceModel.find(svcFilter).select('name type icon branchId participation').lean().exec()) as Lean[];
    const occFilter: Lean = {
      serviceId: { $in: services.map((x) => x._id) },
      startsAt: { $gte: zonedLocalToUtc(from, '00:00', tz), $lt: zonedLocalToUtc(addDays(to, 1), '00:00', tz) },
      $or: [{ endsAt: { $lte: new Date() } }, { status: { $in: ['cancelled', 'rescheduled', 'postponed'] } }],
    };
    if (q?.participation && ['in_person', 'online', 'hybrid'].includes(q.participation)) occFilter.participation = q.participation;
    const rows = (await this.s.occurrenceModel.find(occFilter).sort({ startsAt: -1 }).limit(5000).lean().exec()) as Lean[];
    const counts = await this.countsFor(org._id, rows);
    const items = rows.map((o) => {
      const c = counts.get(String(o._id)) ?? emptyCounts();
      return {
        id: String(o._id),
        serviceId: String(o.serviceId),
        date: localYmd(new Date(o.startsAt), o.timeZone),
        time: `${localHhmm(new Date(o.startsAt), o.timeZone)}–${localHhmm(new Date(o.endsAt), o.timeZone)}`,
        name: o.name,
        participation: o.participation,
        status: o.status === 'scheduled' ? 'completed' : o.status,
        ...c,
      };
    });
    const done = items.filter((i) => i.status === 'completed' || i.status === 'rescheduled');
    const totals = {
      completed: items.filter((i) => i.status === 'completed').length,
      cancelled: items.filter((i) => i.status === 'cancelled').length,
      rescheduled: items.filter((i) => i.status === 'rescheduled').length,
      attendance: done.reduce((a, i) => a + i.attendance, 0),
      members: done.reduce((a, i) => a + i.membersPresent, 0),
      visitors: done.reduce((a, i) => a + i.visitorsPresent, 0),
      invited: done.reduce((a, i) => a + i.invitedPresent, 0),
      online: done.reduce((a, i) => a + i.onlineMembers, 0),
      registrations: done.reduce((a, i) => a + i.registrations, 0),
      average: 0,
    };
    const counted = done.filter((i) => i.attendance > 0);
    totals.average = counted.length ? Math.round(totals.attendance / counted.length) : 0;
    // Year-by-year comparison (all years that have occurrences).
    const yearly = (await this.s.occurrenceModel
      .aggregate([
        { $match: { serviceId: { $in: services.map((x) => x._id) }, endsAt: { $lte: new Date() } } },
        { $group: { _id: { $year: { date: '$startsAt', timezone: tz } }, occurrences: { $sum: 1 }, cancelled: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] } } } },
        { $sort: { _id: -1 } },
        { $limit: 20 },
      ])
      .exec()) as Lean[];
    return { timeZone: tz, from, to, totals, items, years: yearly.map((y) => ({ year: y._id, occurrences: y.occurrences, cancelled: y.cancelled })) };
  }

  async exportHistory(organizationId: string, userId: string, q: Lean) {
    await this.s.require(organizationId, userId, P.ExportScheduleReports);
    const data = await this.history(organizationId, userId, q);
    const org = await this.s.organization(organizationId);
    const header = ['Date', 'Time', 'Service', 'Participation', 'Status', 'Registrations', 'Members present', 'Online', 'Visitors', 'Invited guests present', 'Total attendance'];
    const rows = data.items.map((i) => [i.date, i.time, i.name, i.participation, i.status, i.registrations, i.membersPresent, i.onlineMembers, i.visitorsPresent, i.invitedPresent, i.attendance]);
    const slug = String(org.name ?? 'organization').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'organization';
    const format = ['xlsx', 'pdf'].includes(q?.format) ? q.format : 'csv';
    const name = `${slug}-service-history-${data.from}-to-${data.to}.${format}`;
    await this.s.audit(org._id, userId, { action: 'schedules.history_exported', targetType: 'service_history', targetLabel: name, details: `${rows.length} rows` });
    if (format === 'xlsx') return { filename: name, contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', body: buildXlsx('Service history', header, rows as any) };
    if (format === 'pdf') return { filename: name, contentType: 'application/pdf', body: await historyPdf(String(org.name ?? ''), data, header, rows) };
    return { filename: name, contentType: 'text/csv; charset=utf-8', body: buildCsv(header, rows as any) };
  }

  /* ============================================================ reminders */

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => {
      void this.publishDue().catch(() => undefined);
      void this.sendReminders().catch(() => undefined);
    }, 5 * 60000);
    this.timer.unref?.();
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Scheduled publications whose time has come. */
  async publishDue(now = new Date()): Promise<number> {
    const due = (await this.s.serviceModel.find({ 'publication.status': 'scheduled', 'publication.publishAt': { $lte: now } }).limit(200).lean().exec()) as Lean[];
    let n = 0;
    for (const svc of due) {
      const r = await this.s.serviceModel.updateOne({ _id: svc._id, 'publication.status': 'scheduled' }, { $set: { 'publication.status': 'published', 'publication.publishedAt': now } }).exec();
      if (!r.modifiedCount) continue;
      n++;
      const org = (await this.s.model('Organization')?.findById(svc.organizationId).select('name').lean().exec()) as Lean | null;
      if (org) await this.announcePublished(org, svc, await this.s.settings(svc.organizationId));
    }
    return n;
  }

  /** "Starting soon" reminders to people registered (once per occurrence). */
  async sendReminders(now = new Date()): Promise<number> {
    const soon = new Date(now.getTime() + 48 * 3600_000);
    const rows = (await this.s.occurrenceModel
      .find({ startsAt: { $gt: now, $lt: soon }, reminderSentAt: null, status: { $in: ['scheduled', 'rescheduled'] } })
      .limit(200)
      .lean()
      .exec()) as Lean[];
    let sent = 0;
    for (const o of rows) {
      const settings = await this.s.settings(o.organizationId);
      if (!settings.reminders || new Date(o.startsAt).getTime() - now.getTime() > settings.reminderMinutes * 60000) continue;
      if (!(await this.s.hasActivity(o))) continue;
      const claimed = await this.s.occurrenceModel.updateOne({ _id: o._id, reminderSentAt: null }, { $set: { reminderSentAt: now } }).exec();
      if (!claimed.modifiedCount) continue;
      const svc = (await this.s.serviceModel.findById(o.serviceId).lean().exec()) as Lean | null;
      const org = (await this.s.model('Organization')?.findById(o.organizationId).select('name').lean().exec()) as Lean | null;
      if (!svc || !org || svc.publication?.status !== 'published') continue;
      await this.notifyRegistrants({ ...org, _id: o.organizationId }, o, svc, `${svc.name} starts at ${localHhmm(new Date(o.startsAt), o.timeZone)} (${o.timeZone}).`);
      sent++;
    }
    return sent;
  }

  /* ============================================================ helpers */

  /** Weekly view: opening hours + occurrences of a week, per day. */
  async week(organizationId: string, userId: string, q: Lean) {
    const { tz, settings } = await this.ctx(organizationId, userId, P.ViewSchedules);
    const today = localYmd(new Date(), tz);
    const anchor = isYmd(q?.date) ? String(q.date) : today;
    const start = addDays(anchor, -((weekdayOf(anchor) - settings.weekStart + 7) % 7));
    const occ = await this.occurrences(organizationId, userId, { ...q, from: start, to: addDays(start, 6) });
    const hours = await this.getHours(organizationId, userId, { branch: q?.branch });
    return { timeZone: tz, start, end: addDays(start, 6), today, items: occ.items, hours: hours.hours, exceptions: hours.exceptions };
  }
}

/* ---------------------------------------------------------------- helpers */

export interface Counts {
  registrations: number;
  memberRegistrations: number;
  guestRegistrations: number;
  invitedGuests: number;
  invitedPresent: number;
  membersPresent: number;
  onlineMembers: number;
  visitorsPresent: number;
  late: number;
  attendance: number;
}
export function emptyCounts(): Counts {
  return { registrations: 0, memberRegistrations: 0, guestRegistrations: 0, invitedGuests: 0, invitedPresent: 0, membersPresent: 0, onlineMembers: 0, visitorsPresent: 0, late: 0, attendance: 0 };
}


async function historyPdf(orgName: string, data: Lean, header: string[], rows: unknown[][]): Promise<Buffer> {
  const PDFDocument = (await import('pdfkit')).default as any;
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36 });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
  doc.fontSize(16).text(`${orgName} — Service history`, { continued: false });
  doc.fontSize(10).fillColor('#555').text(`${data.from} to ${data.to} · ${data.timeZone}`);
  const t = data.totals;
  doc.moveDown(0.5).fillColor('#000').text(`Completed: ${t.completed}   Cancelled: ${t.cancelled}   Rescheduled: ${t.rescheduled}   Total attendance: ${t.attendance}   Average: ${t.average}   Visitors: ${t.visitors}   Online: ${t.online}`);
  doc.moveDown();
  const widths = [62, 62, 150, 62, 62, 55, 55, 45, 50, 60, 55];
  const drawRow = (cells: unknown[], bold = false) => {
    const y = doc.y;
    let x = doc.page.margins.left;
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8);
    cells.forEach((c, i) => {
      doc.text(String(c ?? ''), x, y, { width: widths[i] - 4, height: 22, ellipsis: true });
      x += widths[i];
    });
    doc.y = y + 16;
    if (doc.y > doc.page.height - 50) doc.addPage();
  };
  drawRow(header, true);
  for (const r of rows) drawRow(r);
  doc.end();
  return done;
}
