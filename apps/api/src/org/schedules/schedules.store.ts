/**
 * ScheduleStore — what the Services & Schedules services share: collections,
 * organization lookups, permissions (the existing ChurchPermission system,
 * with branch scope), settings, time zones, occurrence generation, audit and
 * notifications.
 */

import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, Types } from 'mongoose';

import { NotificationsService } from '../../notifications/notifications.service';
import { RegistrationMailer, escapeHtml } from '../../events/registrations/registration-mailer';
import { AdminCenterService } from '../admin-center/admin-center.service';
import { ChurchPermission } from '../enums/permission.enum';
import { MembershipStatus } from '../enums/membership-status.enum';
import { MembersService } from '../members/services/members.service';
import { addDays, datesBetween, isValidTimeZone, localYmd, occurrenceInstants, type Recurrence } from './schedule-time';
import { SCHEDULE_MODELS, type Lean } from './schedules.schemas';

export const HORIZON_DAYS = 120;

export function str(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}
export function addressOf(b: Lean | null | undefined): string {
  const a = b?.address ?? {};
  return [a.line1, a.line2, a.city, a.state, a.postalCode, a.country].filter(Boolean).join(', ');
}

export const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : d ? new Date(String(d)).toISOString() : null);

/** Settings with defaults (no document needed). */
export function settingsDefaults(s: Lean | null): Lean {
  const n = (v: unknown, d: number, min: number, max: number) => {
    const x = Number(v);
    return Number.isFinite(x) ? Math.max(min, Math.min(max, Math.round(x))) : d;
  };
  const sec = s?.section ?? {};
  return {
    enabled: s?.enabled !== false,
    timeZone: String(s?.timeZone ?? ''),
    timeFormat: s?.timeFormat === '24' ? '24' : '12',
    weekStart: s?.weekStart === 1 ? 1 : 0,
    defaultDuration: n(s?.defaultDuration, 90, 5, 1440),
    defaultRecurrence: String(s?.defaultRecurrence || 'weekly'),
    defaultVisibility: ['public', 'members', 'private'].includes(s?.defaultVisibility) ? s!.defaultVisibility : 'public',
    openingSoonMinutes: n(s?.openingSoonMinutes, 30, 0, 240),
    closingSoonMinutes: n(s?.closingSoonMinutes, 30, 0, 240),
    startingSoonMinutes: n(s?.startingSoonMinutes, 30, 0, 240),
    endingSoonMinutes: n(s?.endingSoonMinutes, 15, 0, 240),
    publicStatus: s?.publicStatus !== false,
    publicSchedule: s?.publicSchedule !== false,
    publicCalendar: s?.publicCalendar !== false,
    countdowns: s?.countdowns !== false,
    guestRegistration: s?.guestRegistration !== false,
    memberInvitations: s?.memberInvitations !== false,
    checkInOpensMinutes: n(s?.checkInOpensMinutes, 30, 0, 600),
    checkInClosesMinutes: n(s?.checkInClosesMinutes, 60, 0, 1440),
    lateAfterMinutes: n(s?.lateAfterMinutes, 0, 0, 240),
    notifyOnPublish: s?.notifyOnPublish === true,
    notifyOnChange: s?.notifyOnChange !== false,
    reminders: s?.reminders !== false,
    reminderMinutes: n(s?.reminderMinutes, 60, 10, 2880),
    retentionYears: n(s?.retentionYears, 0, 0, 100),
    primaryHoursKind: String(s?.primaryHoursKind || 'visiting'),
    section: {
      show: sec.show !== false,
      title: String(sec.title ?? ''),
      layout: ['expanded', 'compact', 'hero', 'weekly', 'calendar', 'cards', 'today', 'sidebar'].includes(sec.layout) ? sec.layout : 'expanded',
      showHours: sec.showHours !== false,
      showStatus: sec.showStatus !== false,
      showToday: sec.showToday !== false,
      featuredServiceIds: Array.isArray(sec.featuredServiceIds) ? sec.featuredServiceIds.map(String) : [],
      upcomingCount: n(sec.upcomingCount, 4, 1, 20),
      accent: /^#[0-9a-fA-F]{6}$/.test(String(sec.accent ?? '')) ? sec.accent : '',
      backgroundUrl: String(sec.backgroundUrl ?? ''),
      order: n(sec.order, 0, -50, 50),
    },
  };
}

export interface Scope {
  all: boolean;
  branchIds: string[];
  owner: boolean;
}

@Injectable()
export class ScheduleStore {
  readonly logger = new Logger('Schedules');

  constructor(
    @InjectModel(SCHEDULE_MODELS.settings) readonly settingsModel: Model<any>,
    @InjectModel(SCHEDULE_MODELS.service) readonly serviceModel: Model<any>,
    @InjectModel(SCHEDULE_MODELS.occurrence) readonly occurrenceModel: Model<any>,
    @InjectModel(SCHEDULE_MODELS.hours) readonly hoursModel: Model<any>,
    @InjectModel(SCHEDULE_MODELS.exception) readonly exceptionModel: Model<any>,
    @InjectConnection() readonly connection: Connection,
    readonly members: MembersService,
    readonly notifications: NotificationsService,
    readonly adminCenter: AdminCenterService,
    @Optional() readonly mailer?: RegistrationMailer,
  ) {}

  /* ------------------------------------------------------------ basics */

  oid(id: unknown, what: string): Types.ObjectId {
    if (!id || !Types.ObjectId.isValid(String(id))) throw new BadRequestException(`Invalid ${what}.`);
    return new Types.ObjectId(String(id));
  }
  optOid(id: unknown): Types.ObjectId | null {
    return id && Types.ObjectId.isValid(String(id)) ? new Types.ObjectId(String(id)) : null;
  }
  model(name: string): Model<any> | null {
    return (this.connection.models[name] as Model<any>) ?? null;
  }

  async organization(organizationId: string): Promise<Lean> {
    const Org = this.model('Organization');
    if (!Org) throw new NotFoundException('Organization not found.');
    const org = (await Org.findById(this.oid(organizationId, 'organization ID'))
      .select('name organizationType status logoUrl bannerUrl bannerMediaType createdByUserId')
      .lean()
      .exec()) as Lean | null;
    if (!org) throw new NotFoundException('Organization not found.');
    return org;
  }

  async settings(orgId: Types.ObjectId): Promise<Lean> {
    return settingsDefaults((await this.settingsModel.findOne({ organizationId: orgId, branchId: null }).lean().exec()) as Lean | null);
  }

  async branches(orgId: Types.ObjectId): Promise<Lean[]> {
    const Branch = this.model('Branch');
    if (!Branch) return [];
    return (await Branch.find({ organizationId: orgId }).select('name isMainLocation timezone address').sort({ isMainLocation: -1, name: 1 }).limit(200).lean().exec()) as Lean[];
  }

  /** Organization time zone: schedule settings → organization preferences → main location → UTC. */
  async timeZone(orgId: Types.ObjectId, settings?: Lean, branchId?: Types.ObjectId | null): Promise<string> {
    const s = settings ?? (await this.settings(orgId));
    if (branchId) {
      const b = (await this.model('Branch')?.findOne({ _id: branchId, organizationId: orgId }).select('timezone').lean().exec()) as Lean | null;
      if (b?.timezone && isValidTimeZone(String(b.timezone))) return String(b.timezone);
    }
    if (s.timeZone && isValidTimeZone(s.timeZone)) return s.timeZone;
    const prefs = (await this.model('OrganizationPreferences')?.findOne({ organizationId: orgId }).select('timeZone').lean().exec()) as Lean | null;
    if (prefs?.timeZone && isValidTimeZone(String(prefs.timeZone))) return String(prefs.timeZone);
    const main = (await this.branches(orgId)).find((b) => b.timezone && isValidTimeZone(String(b.timezone)));
    return main ? String(main.timezone) : 'UTC';
  }

  /* -------------------------------------------------------- permissions */

  async can(organizationId: string, userId: string, p: ChurchPermission): Promise<boolean> {
    return this.members.hasPermission(organizationId, userId, p).catch(() => false);
  }
  async require(organizationId: string, userId: string, p: ChurchPermission): Promise<void> {
    await this.members.requirePermission(organizationId, userId, p);
  }

  /**
   * Which locations the person may manage. The owner and people who manage
   * locations manage every location; an administrator attached to one
   * location manages that location only.
   */
  async scope(org: Lean, userId: string): Promise<Scope> {
    if (String(org.createdByUserId ?? '') === userId) return { all: true, branchIds: [], owner: true };
    const Membership = this.model('Membership');
    const m = Membership && Types.ObjectId.isValid(userId)
      ? ((await Membership.findOne({ organizationId: org._id, userId: new Types.ObjectId(userId), status: MembershipStatus.Active }).select('branchId permissions').lean().exec()) as Lean | null)
      : null;
    if (!m) return { all: false, branchIds: [], owner: false };
    const perms: string[] = Array.isArray(m.permissions) ? m.permissions.map(String) : [];
    if (perms.includes(ChurchPermission.ManageBranches) || !m.branchId) return { all: true, branchIds: [], owner: false };
    return { all: false, branchIds: [String(m.branchId)], owner: false };
  }

  /** Throws when the location is outside the person's scope (null = organization-wide). */
  assertBranch(scope: Scope, branchId: unknown) {
    if (scope.all) return;
    if (!branchId || !scope.branchIds.includes(String(branchId))) {
      throw new ForbiddenException('You can only manage the schedule of your own location.');
    }
  }
  branchFilter(scope: Scope): Lean {
    return scope.all ? {} : { branchId: { $in: scope.branchIds.map((x) => new Types.ObjectId(x)) } };
  }

  /* ------------------------------------------------------ occurrences */

  recurrenceOf(svc: Lean): Recurrence {
    const r = svc.schedule?.recurrence ?? {};
    return { type: r.type ?? 'weekly', interval: r.interval, unit: r.unit, weekdays: r.weekdays ?? [], monthlyMode: r.monthlyMode, endDate: r.endDate || null };
  }

  /** Local dates of a service between two dates (never before its first date). */
  datesOf(svc: Lean, from: string, to: string): string[] {
    return datesBetween(this.recurrenceOf(svc), String(svc.schedule.startDate), from, to);
  }

  snapshot(svc: Lean) {
    return { name: String(svc.name), participation: String(svc.participation ?? 'in_person'), locationName: String(svc.location?.name ?? '') };
  }

  /**
   * Creates the occurrences of a service between two dates. Idempotent: the
   * unique (service, date) index and $setOnInsert make repeated calls no-ops.
   */
  async ensureOccurrences(svc: Lean, from: string, to: string): Promise<number> {
    if (svc.publication?.status === 'archived') return 0;
    const tz = String(svc.schedule.timeZone);
    const dates = this.datesOf(svc, from, to);
    if (!dates.length) return 0;
    const ops = dates.map((date) => {
      const { startsAt, endsAt } = occurrenceInstants(date, svc.schedule.startTime, svc.schedule.endTime, tz);
      return {
        updateOne: {
          filter: { serviceId: svc._id, date },
          update: {
            $setOnInsert: {
              organizationId: svc.organizationId,
              serviceId: svc._id,
              date,
              branchId: svc.branchId ?? null,
              startsAt,
              endsAt,
              timeZone: tz,
              status: 'scheduled',
              overridden: false,
              originalStartsAt: null,
              publicNote: '',
              cancelReason: '',
              churchEventId: null,
              recordingUrl: '',
              reminderSentAt: null,
              liveEventId: svc.online?.liveEventId ?? null,
              ...this.snapshot(svc),
            },
          },
          upsert: true,
        },
      };
    });
    const res = await this.occurrenceModel.bulkWrite(ops, { ordered: false }).catch((e: any) => {
      if (e?.code === 11000 || e?.writeErrors) return e.result ?? null; // concurrent generation: already there
      throw e;
    });
    if (to > String(svc.generatedThrough ?? '')) {
      await this.serviceModel.updateOne({ _id: svc._id, $or: [{ generatedThrough: { $lt: to } }, { generatedThrough: '' }] }, { $set: { generatedThrough: to } }).exec();
    }
    return Number(res?.upsertedCount ?? res?.nUpserted ?? 0);
  }

  /** Occurrences for the next HORIZON_DAYS days exist for every active service of an organization. */
  async ensureHorizon(orgId: Types.ObjectId, tz: string, extra?: Lean): Promise<void> {
    const today = localYmd(new Date(), tz);
    const to = addDays(today, HORIZON_DAYS);
    const need = (await this.serviceModel
      .find({ organizationId: orgId, 'publication.status': { $ne: 'archived' }, $or: [{ generatedThrough: { $lt: addDays(today, HORIZON_DAYS - 7) } }, { generatedThrough: '' }], ...(extra ?? {}) })
      .limit(200)
      .lean()
      .exec()) as Lean[];
    for (const svc of need) await this.ensureOccurrences(svc, addDays(today, -1), to);
  }

  /** Has anything happened on this occurrence (attendance, registrations, visits)? */
  async hasActivity(occ: Lean): Promise<boolean> {
    if (occ.churchEventId) return true;
    const Visit = this.model('VisitorVisit');
    const Planned = this.model('OrganizationVisit');
    const [a, b] = await Promise.all([
      Visit ? Visit.countDocuments({ serviceOccurrenceId: occ._id }) : 0,
      Planned ? Planned.countDocuments({ serviceOccurrenceId: occ._id }) : 0,
    ]);
    return a + b > 0;
  }

  /**
   * After a series change: future occurrences that were not edited one by one
   * follow the new times; dates that no longer belong to the series are
   * removed, or cancelled when people already registered / attended.
   */
  async resyncFuture(svc: Lean, fromDate: string): Promise<void> {
    const tz = String(svc.schedule.timeZone);
    const now = new Date();
    const to = addDays(fromDate, HORIZON_DAYS + 7);
    const keep = new Set(this.datesOf(svc, fromDate, to));
    const rows = (await this.occurrenceModel.find({ serviceId: svc._id, date: { $gte: fromDate }, overridden: false, startsAt: { $gt: now } }).lean().exec()) as Lean[];
    for (const o of rows) {
      if (keep.has(String(o.date))) {
        const { startsAt, endsAt } = occurrenceInstants(String(o.date), svc.schedule.startTime, svc.schedule.endTime, tz);
        await this.occurrenceModel
          .updateOne({ _id: o._id }, { $set: { startsAt, endsAt, timeZone: tz, branchId: svc.branchId ?? null, liveEventId: svc.online?.liveEventId ?? null, ...this.snapshot(svc) } })
          .exec();
      } else if (await this.hasActivity(o)) {
        await this.occurrenceModel.updateOne({ _id: o._id }, { $set: { status: 'cancelled', cancelReason: 'The schedule changed.' } }).exec();
      } else {
        await this.occurrenceModel.deleteOne({ _id: o._id }).exec();
      }
    }
    await this.serviceModel.updateOne({ _id: svc._id }, { $set: { generatedThrough: '' } }).exec();
    await this.ensureOccurrences(svc, fromDate, to);
  }

  /* ------------------------------------------------- audit / notifications */

  audit(orgId: Types.ObjectId | string, actorId: string | null, entry: { action: string; targetType: string; targetId?: string; targetLabel?: string; before?: Lean | null; after?: Lean | null; details?: string }) {
    return this.adminCenter.audit(String(orgId), actorId, { ...entry, category: 'organization' });
  }

  async notify(recipientUserIds: string[], n: { title: string; message: string; link: string; entityId: string; entityType: string }) {
    for (const recipientId of [...new Set(recipientUserIds)].filter((x) => Types.ObjectId.isValid(x))) {
      await this.notifications.create({ recipientId, type: 'SYSTEM', ...n } as any).catch((e: unknown) => this.logger.warn(`Notification not sent: ${String(e)}`));
    }
  }

  email(to: string, subject: string, lines: string[]) {
    if (!to || !this.mailer) return;
    void this.mailer.send({ to, subject, text: lines.join('\n'), html: `<p>${lines.filter(Boolean).map(escapeHtml).join('</p><p>')}</p>` }).catch(() => false);
  }

  /** Active members' user IDs (for "new service published"). */
  async memberUserIds(orgId: Types.ObjectId, limit = 2000): Promise<string[]> {
    const Membership = this.model('Membership');
    if (!Membership) return [];
    const rows = (await Membership.find({ organizationId: orgId, status: MembershipStatus.Active }).select('userId').limit(limit).lean().exec()) as Lean[];
    return rows.map((r) => String(r.userId)).filter(Boolean);
  }

  /** Validate an uploaded image belongs to this organization. */
  ownImage(orgId: string, raw: unknown): string {
    const s = str(raw, 300);
    if (!s) return '';
    const prefix = `/uploads/organization-media/${orgId}/`;
    if (!s.startsWith(prefix) || !/^[a-f0-9]{24}-[0-9]+-[a-f0-9]{8}\.(jpg|jpeg|png|webp|gif)$/.test(s.slice(prefix.length))) {
      throw new BadRequestException('Use an image uploaded to this organization.');
    }
    return s;
  }
}
