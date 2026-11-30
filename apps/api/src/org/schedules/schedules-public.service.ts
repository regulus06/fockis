/**
 * Public schedule data for every public page template: opening status
 * (computed on the server, in the organization's time zone), opening hours,
 * temporary closures, the published service schedule, upcoming occurrences,
 * today at a glance, the public calendar and service details.
 *
 * Only published services that the viewer may see are returned: drafts,
 * private services, internal notes, attendance, participants and meeting
 * credentials never leave this file.
 */

import { Injectable, NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';

import { MembershipStatus } from '../enums/membership-status.enum';
import {
  addDays,
  daysBetween,
  describeRecurrence,
  isYmd,
  localHhmm,
  localYmd,
  openingStatus,
  registrationOpen,
  serviceStatus,
  weekdayOf,
  zonedLocalToUtc,
  type DayHours,
  type HoursException,
} from './schedule-time';
import { typesFor, wordingFor } from './schedules.catalog';
import { type Lean } from './schedules.schemas';
import { HORIZON_DAYS, ScheduleStore, addressOf, iso, str } from './schedules.store';

interface Viewer {
  userId: string | null;
  member: boolean;
  membershipId: Types.ObjectId | null;
}

@Injectable()
export class PublicScheduleService {
  constructor(private readonly s: ScheduleStore) {}

  /* ------------------------------------------------------------ basics */

  private async viewer(orgId: Types.ObjectId, userId?: string | null): Promise<Viewer> {
    if (!userId || !Types.ObjectId.isValid(userId)) return { userId: null, member: false, membershipId: null };
    const m = (await this.s.model('Membership')?.findOne({ organizationId: orgId, userId: new Types.ObjectId(userId), status: MembershipStatus.Active }).select('_id').lean().exec()) as Lean | null;
    return { userId, member: Boolean(m), membershipId: m?._id ?? null };
  }

  private async org(organizationId: string): Promise<Lean> {
    const org = await this.s.organization(organizationId);
    if (String(org.status ?? 'active') !== 'active') throw new NotFoundException('Organization not found.');
    return org;
  }

  /** Services a viewer may see on public pages. */
  private visibleFilter(orgId: Types.ObjectId, v: Viewer, now: Date): Lean {
    return {
      organizationId: orgId,
      $or: [{ 'publication.status': 'published' }, { 'publication.status': 'scheduled', 'publication.publishAt': { $lte: now } }],
      'publication.visibility': v.member ? { $in: ['public', 'members'] } : 'public',
    };
  }

  /** The location whose status and hours are shown: the chosen one, else the primary one. */
  private pickBranch(branches: Lean[], raw: unknown): Lean | null {
    if (raw && Types.ObjectId.isValid(String(raw))) {
      const b = branches.find((x) => String(x._id) === String(raw));
      if (b) return b;
    }
    return branches.find((b) => b.isMainLocation) ?? (branches.length === 1 ? branches[0] : null);
  }

  /** Opening hours in effect today (seasonal schedules first). */
  private async hoursFor(orgId: Types.ObjectId, branchId: Types.ObjectId | null, kind: string, today: string): Promise<Lean | null> {
    const md = today.slice(5);
    const inSeason = (h: Lean) => !h.seasonFrom || (h.seasonFrom <= h.seasonTo ? md >= h.seasonFrom && md <= h.seasonTo : md >= h.seasonFrom || md <= h.seasonTo);
    for (const b of branchId ? [branchId, null] : [null]) {
      const rows = (await this.s.hoursModel.find({ organizationId: orgId, branchId: b, kind, published: true }).lean().exec()) as Lean[];
      const pick = rows.filter((h) => h.seasonFrom && inSeason(h))[0] ?? rows.find((h) => !h.seasonFrom);
      if (pick) return pick;
    }
    return null;
  }

  private async exceptionsFor(orgId: Types.ObjectId, branchId: Types.ObjectId | null, now: Date): Promise<Lean[]> {
    return (await this.s.exceptionModel
      .find({ organizationId: orgId, cancelledAt: null, branchId: { $in: [null, ...(branchId ? [branchId] : [])] }, endsAt: { $gt: new Date(now.getTime() - 86400_000) } })
      .sort({ startsAt: 1 })
      .limit(100)
      .lean()
      .exec()) as Lean[];
  }

  /** Live / online state of occurrences, from the actual livestream records. */
  private async onlineState(orgId: Types.ObjectId, occs: Lean[], svcById: Map<string, Lean>, v: Viewer, now: Date) {
    const out = new Map<string, { liveNow: boolean; watchPath: string | null; joinUrl: string | null; joinPath: string | null }>();
    const Live = this.s.model('LiveEvent');
    const relevant = occs.filter((o) => o.participation !== 'in_person' && new Date(o.endsAt).getTime() > now.getTime() && new Date(o.startsAt).getTime() - 30 * 60000 < now.getTime());
    let lives: Lean[] = [];
    if (Live && relevant.length) {
      lives = (await Live.find({ organizationId: orgId, state: 'live', isArchived: { $ne: true }, visibility: v.member ? { $in: ['public', 'members'] } : 'public' })
        .select('_id scheduledStart sourceType')
        .lean()
        .exec()) as Lean[];
    }
    const livePath = `/organizations/${String(orgId)}/live`;
    for (const o of relevant) {
      const svc = svcById.get(String(o.serviceId));
      if (!svc) continue;
      const src = svc.online?.source ?? 'none';
      const linked = o.liveEventId ?? svc.online?.liveEventId ?? null;
      const s0 = new Date(o.startsAt).getTime();
      const e0 = new Date(o.endsAt).getTime();
      const live = lives.find((l) => (linked ? String(l._id) === String(linked) : src === 'fockis_live' && new Date(l.scheduledStart).getTime() >= s0 - 2 * 3600_000 && new Date(l.scheduledStart).getTime() <= e0));
      const inWindow = now.getTime() >= s0 - 15 * 60000 && now.getTime() < e0;
      out.set(String(o._id), {
        liveNow: Boolean(live),
        watchPath: live ? livePath : null,
        joinUrl: inWindow && src === 'external' && svc.online?.url ? String(svc.online.url) : null,
        joinPath: inWindow && src === 'meeting' ? livePath : null,
      });
    }
    return out;
  }

  private occPublic(o: Lean, svc: Lean, settings: Lean, now: Date, online?: { liveNow: boolean; watchPath: string | null; joinUrl: string | null; joinPath: string | null }) {
    const st = serviceStatus(now, o, svc.registration?.mode && svc.registration.mode !== 'none' ? svc.registration : null, { starting: settings.startingSoonMinutes, ending: settings.endingSoonMinutes });
    return {
      id: String(o._id),
      serviceId: String(svc._id),
      name: o.name || svc.name,
      icon: svc.icon || 'calendar',
      date: localYmd(new Date(o.startsAt), o.timeZone),
      weekday: weekdayOf(localYmd(new Date(o.startsAt), o.timeZone)),
      startsAt: iso(o.startsAt),
      endsAt: iso(o.endsAt),
      localStart: localHhmm(new Date(o.startsAt), o.timeZone),
      localEnd: localHhmm(new Date(o.endsAt), o.timeZone),
      timeZone: o.timeZone,
      participation: o.participation,
      location: o.participation === 'online' ? '' : o.locationName || svc.location?.name || '',
      branchId: o.branchId ? String(o.branchId) : null,
      state: st.state,
      minutes: st.minutes,
      publicNote: o.publicNote || '',
      rescheduledFrom: o.status === 'rescheduled' && o.originalStartsAt ? iso(o.originalStartsAt) : null,
      liveNow: online?.liveNow ?? false,
      watchPath: online?.watchPath ?? null,
      joinUrl: online?.joinUrl ?? null,
      joinPath: online?.joinPath ?? null,
      recordingUrl: o.recordingUrl || null,
    };
  }

  /* ------------------------------------------------------- main payload */

  /** Everything a public page needs, in one request. */
  async schedule(organizationId: string, viewerUserId: string | null, q: Lean) {
    const org = await this.org(organizationId);
    const settings = await this.s.settings(org._id);
    const wording = wordingFor(org.organizationType);
    const now = new Date();
    if (!settings.enabled) return { enabled: false, serverTime: now.toISOString(), wording };
    const v = await this.viewer(org._id, viewerUserId);
    const branches = await this.s.branches(org._id);
    const branch = this.pickBranch(branches, q?.branch);
    const branchId = (branch?._id as Types.ObjectId) ?? null;
    const tz = await this.s.timeZone(org._id, settings, branchId);
    const today = localYmd(now, tz);

    // Opening status (independent from services).
    let opening: Lean | null = null;
    const hoursList: Lean[] = [];
    if (settings.publicStatus || settings.section.showHours) {
      const primary = await this.hoursFor(org._id, branchId, settings.primaryHoursKind, today);
      const ex = await this.exceptionsFor(org._id, branchId, now);
      const exc: HoursException[] = ex.map((e) => ({ closed: e.closed, startsAt: new Date(e.startsAt), endsAt: new Date(e.endsAt), periods: e.periods ?? [], title: e.title, publicNote: e.publicNote }));
      const st = openingStatus(now, tz, primary ? (primary.days as DayHours[]) : null, exc, { opening: settings.openingSoonMinutes, closing: settings.closingSoonMinutes });
      opening = {
        ...st,
        label: primary?.label || '',
        kind: settings.primaryHoursKind,
        week: primary ? primary.days : [],
        notices: ex
          .filter((e) => new Date(e.endsAt).getTime() > now.getTime() && new Date(e.startsAt).getTime() < now.getTime() + 14 * 86400_000)
          .map((e) => ({ id: String(e._id), title: e.title, note: e.publicNote, closed: e.closed, type: e.type, startsAt: iso(e.startsAt), endsAt: iso(e.endsAt), periods: e.closed ? [] : e.periods, active: new Date(e.startsAt).getTime() <= now.getTime() })),
      };
      if (!settings.publicStatus) {
        opening.state = 'hidden';
      }
      // Other published hours (office, reception…) for this location.
      const others = (await this.s.hoursModel.find({ organizationId: org._id, branchId: { $in: [branchId, null] }, published: true, kind: { $ne: settings.primaryHoursKind } }).lean().exec()) as Lean[];
      for (const h of others) if (!h.seasonFrom) hoursList.push({ kind: h.kind, label: h.label, days: h.days, branchId: h.branchId ? String(h.branchId) : null });
    }

    // Published services.
    const svcFilter: Lean = { ...this.visibleFilter(org._id, v, now), 'publication.showOnSchedule': true };
    if (branchId && q?.branch !== 'all') svcFilter.branchId = { $in: [branchId, null] };
    const services = settings.publicSchedule ? ((await this.s.serviceModel.find(svcFilter).sort({ 'schedule.startTime': 1 }).limit(200).lean().exec()) as Lean[]) : [];
    for (const svc of services) if (String(svc.generatedThrough ?? '') < addDays(today, 30)) await this.s.ensureOccurrences(svc, addDays(today, -1), addDays(today, HORIZON_DAYS));
    const svcById = new Map(services.map((x) => [String(x._id), x]));
    const upcomingRows = services.length
      ? ((await this.s.occurrenceModel
          .find({ serviceId: { $in: services.map((x) => x._id) }, endsAt: { $gt: now }, startsAt: { $lt: zonedLocalToUtc(addDays(today, 60), '00:00', tz) } })
          .sort({ startsAt: 1 })
          .limit(300)
          .lean()
          .exec()) as Lean[])
      : [];
    const online = await this.onlineState(org._id, upcomingRows, svcById, v, now);
    const occ = upcomingRows.map((o) => this.occPublic(o, svcById.get(String(o.serviceId))!, settings, now, online.get(String(o._id))));
    const branchName = new Map(branches.map((b) => [String(b._id), String(b.name ?? '')]));
    const featured = new Set(settings.section.featuredServiceIds);
    const list = services.map((svc) => {
        const next = occ.find((o) => o.serviceId === String(svc._id) && !['cancelled', 'postponed'].includes(o.state)) ?? null;
        const r = svc.schedule.recurrence ?? {};
        const weekly = ['weekly', 'biweekly', 'weekdays'].includes(r.type) || (r.type === 'custom' && r.unit === 'week');
        const days: number[] = r.type === 'daily' ? [0, 1, 2, 3, 4, 5, 6] : weekly ? (r.weekdays?.length ? r.weekdays : [weekdayOf(svc.schedule.startDate)]) : next ? [next.weekday] : [];
        return {
          id: String(svc._id),
          name: svc.name,
          type: svc.typeLabel || typesFor(org.organizationType).find((t) => t.key === svc.type)?.label || '',
          icon: svc.icon || 'calendar',
          shortDescription: svc.shortDescription || '',
          recurrence: describeRecurrence({ ...r, type: r.type ?? 'weekly' }, svc.schedule.startDate),
          days,
          startTime: svc.schedule.startTime,
          endTime: svc.schedule.endTime,
          timeZone: svc.schedule.timeZone,
          participation: svc.participation,
          location: svc.participation === 'online' ? '' : svc.location?.name || '',
          branch: svc.branchId ? branchName.get(String(svc.branchId)) ?? '' : '',
          featured: featured.has(String(svc._id)) || Boolean(svc.publication?.featured),
          next,
        };
      });
    const visibleOcc = occ.filter((o) => svcById.get(o.serviceId)?.publication?.showOnSchedule !== false);
    // Today at a glance also lists today's services that already ended (shown as "Completed"),
    // so a finished morning service doesn't read as "No services scheduled for today".
    const endedToday = services.length
      ? ((await this.s.occurrenceModel
          .find({ serviceId: { $in: services.map((x) => x._id) }, endsAt: { $lte: now }, startsAt: { $gte: zonedLocalToUtc(today, '00:00', tz), $lt: zonedLocalToUtc(addDays(today, 1), '00:00', tz) } })
          .sort({ startsAt: 1 })
          .limit(20)
          .lean()
          .exec()) as Lean[])
      : [];
    const endedOcc = endedToday
      .map((o) => this.occPublic(o, svcById.get(String(o.serviceId))!, settings, now))
      .filter((o) => svcById.get(o.serviceId)?.publication?.showOnSchedule !== false && o.date === today);
    const todays = [...endedOcc, ...visibleOcc.filter((o) => o.date === today)];
    const nextService = visibleOcc.find((o) => !['cancelled', 'postponed', 'completed'].includes(o.state)) ?? null;
    return {
      enabled: true,
      serverTime: now.toISOString(),
      timeZone: tz,
      today,
      wording,
      settings: {
        timeFormat: settings.timeFormat,
        weekStart: settings.weekStart,
        countdowns: settings.countdowns,
        publicCalendar: settings.publicCalendar,
        publicStatus: settings.publicStatus,
        publicSchedule: settings.publicSchedule,
        guestRegistration: settings.guestRegistration,
        section: { ...settings.section, title: settings.section.title || wording.sectionTitle },
      },
      branch: branch ? { id: String(branch._id), name: String(branch.name ?? ''), primary: Boolean(branch.isMainLocation), address: addressOf(branch) } : null,
      branches: branches.map((b) => ({ id: String(b._id), name: String(b.name ?? ''), primary: Boolean(b.isMainLocation) })),
      opening,
      otherHours: hoursList,
      services: list,
      upcoming: visibleOcc.slice(0, Math.max(settings.section.upcomingCount, 8)),
      todayItems: todays,
      nextService,
      inProgress: visibleOcc.filter((o) => o.state === 'in_progress' || o.state === 'ending_soon'),
      paths: {
        schedule: `/organizations/${String(org._id)}/schedule`,
        service: `/organizations/${String(org._id)}/services/`,
      },
    };
  }

  /** Public calendar: occurrences of published services in a range (≤ 400 days). */
  async calendar(organizationId: string, viewerUserId: string | null, q: Lean) {
    const org = await this.org(organizationId);
    const settings = await this.s.settings(org._id);
    if (!settings.enabled || !settings.publicCalendar) return { items: [], enabled: false };
    const v = await this.viewer(org._id, viewerUserId);
    const now = new Date();
    const tz = await this.s.timeZone(org._id, settings);
    const today = localYmd(now, tz);
    const from = isYmd(q?.from) ? String(q.from) : today;
    let to = isYmd(q?.to) ? String(q.to) : addDays(from, 31);
    if (to < from) to = from;
    if (daysBetween(from, to) > 400) to = addDays(from, 400);
    const filter: Lean = { ...this.visibleFilter(org._id, v, now), 'publication.showOnCalendar': true };
    if (q?.branch && Types.ObjectId.isValid(String(q.branch))) filter.branchId = { $in: [new Types.ObjectId(String(q.branch)), null] };
    if (q?.participation && ['in_person', 'online', 'hybrid'].includes(q.participation)) filter.participation = q.participation === 'online' ? { $in: ['online', 'hybrid'] } : q.participation === 'in_person' ? { $in: ['in_person', 'hybrid'] } : 'hybrid';
    const services = (await this.s.serviceModel.find(filter).limit(200).lean().exec()) as Lean[];
    for (const svc of services) {
      const created = svc.createdAt ? localYmd(new Date(svc.createdAt), svc.schedule.timeZone) : today;
      const f = from < created ? created : from;
      if (f <= to && to > String(svc.generatedThrough ?? '')) await this.s.ensureOccurrences(svc, f, to);
    }
    const svcById = new Map(services.map((x) => [String(x._id), x]));
    const rows = (await this.s.occurrenceModel
      .find({ serviceId: { $in: services.map((x) => x._id) }, startsAt: { $gte: zonedLocalToUtc(from, '00:00', tz), $lt: zonedLocalToUtc(addDays(to, 1), '00:00', tz) } })
      .sort({ startsAt: 1 })
      .limit(3000)
      .lean()
      .exec()) as Lean[];
    const online = await this.onlineState(org._id, rows, svcById, v, now);
    return { enabled: true, serverTime: now.toISOString(), timeZone: tz, from, to, items: rows.map((o) => this.occPublic(o, svcById.get(String(o.serviceId))!, settings, now, online.get(String(o._id)))) };
  }

  /** One published service (and one of its occurrences) for its public page. */
  async service(organizationId: string, serviceId: string, viewerUserId: string | null, q: Lean) {
    const org = await this.org(organizationId);
    const settings = await this.s.settings(org._id);
    if (!settings.enabled) throw new NotFoundException('Service not found.');
    const v = await this.viewer(org._id, viewerUserId);
    const now = new Date();
    const svc = (await this.s.serviceModel.findOne({ _id: this.s.oid(serviceId, 'service'), ...this.visibleFilter(org._id, v, now) }).lean().exec()) as Lean | null;
    if (!svc) throw new NotFoundException('Service not found.');
    const today = localYmd(now, svc.schedule.timeZone);
    if (String(svc.generatedThrough ?? '') < addDays(today, 30)) await this.s.ensureOccurrences(svc, addDays(today, -1), addDays(today, HORIZON_DAYS));
    const rows = (await this.s.occurrenceModel.find({ serviceId: svc._id, endsAt: { $gt: now } }).sort({ startsAt: 1 }).limit(12).lean().exec()) as Lean[];
    let current = rows.find((o) => !['cancelled', 'postponed'].includes(o.status)) ?? rows[0] ?? null;
    if (isYmd(q?.date)) {
      const picked = (await this.s.occurrenceModel.findOne({ serviceId: svc._id, date: String(q.date) }).lean().exec()) as Lean | null;
      if (picked) current = picked;
    }
    const svcById = new Map([[String(svc._id), svc]]);
    const online = await this.onlineState(org._id, current ? [current, ...rows] : rows, svcById, v, now);
    const occ = current ? this.occPublic(current, svc, settings, now, online.get(String(current._id))) : null;
    const branch = svc.branchId ? ((await this.s.model('Branch')?.findOne({ _id: svc.branchId }).select('name address').lean().exec()) as Lean | null) : null;
    const address = svc.participation === 'online' ? '' : svc.location?.address || addressOf(branch);

    // Capacity and the viewer's own registration.
    let registered = false;
    let remaining: number | null = null;
    if (current && svc.registration?.mode !== 'none') {
      const t = await this.taken(org._id, current, v.membershipId);
      registered = t.mine;
      if (svc.registration?.capacity) remaining = Math.max(0, svc.registration.capacity - t.taken);
    }
    const regRule = { ...svc.registration, full: remaining === 0 };
    const regOpen = Boolean(current) && registrationOpen(now, current!, svc.registration ?? { mode: 'none' }) && remaining !== 0;
    const base = `/organizations/${String(org._id)}`;
    const notCancelled = current && !['cancelled', 'postponed'].includes(current.status);
    const isToday = occ?.date === localYmd(now, svc.schedule.timeZone);
    const physical = svc.participation !== 'online';
    const actions = {
      registerMember: Boolean(regOpen && svc.registration?.members && v.member),
      registered,
      registerGuest: Boolean(regOpen && svc.registration?.guests && svc.publication?.allowVisitorRegistration && settings.guestRegistration && !v.member) ? `${base}/visit?occurrence=${String(current!._id)}` : null,
      planVisit: Boolean(notCancelled && physical && svc.publication?.allowVisitorRegistration && settings.guestRegistration && svc.registration?.mode !== 'required') ? `${base}/visit?occurrence=${String(current!._id)}` : null,
      imVisiting: Boolean(notCancelled && physical && isToday && svc.publication?.allowVisitorRegistration) ? `${base}/connect?occurrence=${String(current!._id)}` : null,
      invite: Boolean(svc.publication?.allowInvites && settings.memberInvitations && v.member) ? `${base}/my-invitations/invite?service=${String(svc._id)}` : null,
      directions: physical && address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}` : null,
      watchLive: occ?.watchPath ?? null,
      joinOnline: occ?.joinUrl ?? occ?.joinPath ?? null,
      calendar: Boolean(current && notCancelled),
    };
    return {
      serverTime: now.toISOString(),
      organization: { id: String(org._id), name: org.name, logoUrl: org.logoUrl ?? null, type: org.organizationType ?? '' },
      wording: wordingFor(org.organizationType),
      service: {
        id: String(svc._id),
        name: svc.name,
        type: svc.typeLabel || typesFor(org.organizationType).find((t) => t.key === svc.type)?.label || '',
        icon: svc.icon || 'calendar',
        shortDescription: svc.shortDescription || '',
        description: svc.description || '',
        coverUrl: svc.coverUrl || null,
        recurrence: describeRecurrence({ ...svc.schedule.recurrence, type: svc.schedule.recurrence?.type ?? 'weekly' }, svc.schedule.startDate),
        startTime: svc.schedule.startTime,
        endTime: svc.schedule.endTime,
        timeZone: svc.schedule.timeZone,
        participation: svc.participation,
        location: physical ? svc.location?.name || String(branch?.name ?? '') : '',
        address,
        branch: branch ? String(branch.name ?? '') : '',
        contact: { email: svc.contactEmail || '', phone: svc.contactPhone || '' },
        registration: { mode: svc.registration?.mode ?? 'none', capacity: svc.registration?.capacity ?? null, remaining, open: regOpen, guests: Boolean(svc.registration?.guests), members: Boolean(svc.registration?.members), state: occ ? serviceStatus(now, current!, regRule).state : null },
        visibility: svc.publication?.visibility,
      },
      occurrence: occ,
      upcoming: rows.map((o) => this.occPublic(o, svc, settings, now, online.get(String(o._id)))),
      actions,
    };
  }

  /** Places taken on an occurrence (member registrations + planned visits) and whether the viewer registered. */
  async taken(orgId: Types.ObjectId, occ: Lean, membershipId?: Types.ObjectId | null): Promise<{ taken: number; mine: boolean }> {
    let taken = 0;
    let mine = false;
    if (occ.churchEventId) {
      const ev = (await this.s.model('ChurchEvent')?.findById(occ.churchEventId).select('rsvps').lean().exec()) as Lean | null;
      const going = (ev?.rsvps ?? []).filter((r: Lean) => r.status === 'going');
      taken += going.length;
      if (membershipId) mine = going.some((r: Lean) => String(r.memberId) === String(membershipId));
    }
    const planned = ((await this.s.model('OrganizationVisit')?.find({ organizationId: orgId, serviceOccurrenceId: occ._id, status: { $nin: ['cancelled'] } }).select('adults children').lean().exec()) as Lean[] | undefined) ?? [];
    taken += planned.reduce((a, p) => a + Number(p.adults ?? 1) + Number(p.children ?? 0), 0);
    return { taken, mine };
  }

  /**
   * Occurrences people can choose in "I'm Visiting" (today) and "Plan a
   * Visit" (upcoming). Used by Connect and the visit request form.
   */
  async choosable(organizationId: string, viewerUserId: string | null, q: { date?: string; branch?: string; upcoming?: boolean }): Promise<Lean[]> {
    const org = await this.s.organization(organizationId);
    const settings = await this.s.settings(org._id);
    if (!settings.enabled) return [];
    const v = await this.viewer(org._id, viewerUserId);
    const now = new Date();
    const filter: Lean = { ...this.visibleFilter(org._id, v, now), participation: { $in: ['in_person', 'hybrid'] }, 'publication.allowVisitorRegistration': true };
    if (q.branch && Types.ObjectId.isValid(q.branch)) filter.branchId = { $in: [new Types.ObjectId(q.branch), null] };
    const services = (await this.s.serviceModel.find(filter).limit(200).lean().exec()) as Lean[];
    if (!services.length) return [];
    const tz = await this.s.timeZone(org._id, settings);
    const occFilter: Lean = { serviceId: { $in: services.map((x) => x._id) }, status: { $nin: ['cancelled', 'postponed'] } };
    if (q.upcoming) occFilter.startsAt = { $gt: now, $lt: new Date(now.getTime() + 60 * 86400_000) };
    else {
      const day = isYmd(q.date) ? q.date : localYmd(now, tz);
      occFilter.startsAt = { $gte: zonedLocalToUtc(day, '00:00', tz), $lt: zonedLocalToUtc(addDays(day, 1), '00:00', tz) };
    }
    const svcById = new Map(services.map((x) => [String(x._id), x]));
    const rows = (await this.s.occurrenceModel.find(occFilter).sort({ startsAt: 1 }).limit(q.upcoming ? 60 : 30).lean().exec()) as Lean[];
    return rows.map((o) => {
      const svc = svcById.get(String(o.serviceId))!;
      return {
        id: String(o._id),
        serviceId: String(o.serviceId),
        name: o.name || svc.name,
        date: localYmd(new Date(o.startsAt), o.timeZone),
        time: localHhmm(new Date(o.startsAt), o.timeZone),
        endTime: localHhmm(new Date(o.endsAt), o.timeZone),
        startsAt: iso(o.startsAt),
        branchId: o.branchId ? String(o.branchId) : null,
        label: `${o.name || svc.name} · ${localHhmm(new Date(o.startsAt), o.timeZone)}`,
        registrationRequired: svc.registration?.mode === 'required',
      };
    });
  }

  /** Validates an occurrence chosen by a visitor; returns what the visit should record. */
  async resolveChoice(organizationId: string, occurrenceId: unknown, viewerUserId: string | null): Promise<Lean | null> {
    const id = str(occurrenceId, 40);
    if (!id || !Types.ObjectId.isValid(id)) return null;
    const org = await this.s.organization(organizationId);
    const v = await this.viewer(org._id, viewerUserId);
    const occ = (await this.s.occurrenceModel.findOne({ _id: new Types.ObjectId(id), organizationId: org._id, status: { $nin: ['cancelled', 'postponed'] } }).lean().exec()) as Lean | null;
    if (!occ) return null;
    const svc = (await this.s.serviceModel.findOne({ _id: occ.serviceId, ...this.visibleFilter(org._id, v, new Date()), 'publication.allowVisitorRegistration': true }).lean().exec()) as Lean | null;
    if (!svc) return null;
    return {
      _id: occ._id,
      name: occ.name || svc.name,
      date: localYmd(new Date(occ.startsAt), occ.timeZone),
      time: localHhmm(new Date(occ.startsAt), occ.timeZone),
      startsAt: occ.startsAt,
      branchId: occ.branchId ?? null,
      capacity: svc.registration?.capacity ?? null,
      registrationMode: svc.registration?.mode ?? 'none',
      guestsAllowed: svc.registration?.guests !== false,
      registrationOpen: registrationOpen(new Date(), occ, svc.registration ?? { mode: 'none' }),
      remaining: svc.registration?.capacity ? Math.max(0, svc.registration.capacity - (await this.taken(org._id, occ)).taken) : null,
    };
  }
}
