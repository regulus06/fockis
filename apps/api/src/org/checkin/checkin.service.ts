/**
 * Smart Check-in — administration: overview, sessions (open / close),
 * live attendance, member attendance, manual attendance and corrections,
 * check-ins to review, presentation screens (links, remote control,
 * customization), reports and exports, settings, and the timers that send
 * "attendance open / closing soon" and "screen disconnected" notifications.
 *
 * Every rule is enforced here, with the existing ChurchPermission system and
 * the Services & Schedules location scope.
 */

import { BadRequestException, ForbiddenException, Injectable, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Types } from 'mongoose';

import { buildCsv } from '../../events/registrations/xlsx-lite';
import { ChurchPermission } from '../enums/permission.enum';
import { MembershipStatus } from '../enums/membership-status.enum';
import { addDays, daysBetween, isYmd, localHhmm, localYmd, weekdayOf, zonedLocalToUtc } from '../schedules/schedule-time';
import { iso, str, type Scope } from '../schedules/schedules.store';
import { cleanDisplay, contrast, displayToken, isOpen, lateness, randomToken, sha } from './checkin.logic';
import { CheckinRealtime } from './checkin.realtime';
import { type Lean } from './checkin.schemas';
import { CheckinStore, VERIFICATION_MODES, checkinDefaults, type Session } from './checkin.store';

const P = ChurchPermission;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const rx = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

@Injectable()
export class CheckinService implements OnModuleInit, OnModuleDestroy {
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly c: CheckinStore,
    private readonly live: CheckinRealtime,
  ) {}

  /* ============================================================ context */

  private async ctx(organizationId: string, userId: string, perm: ChurchPermission) {
    const org = await this.c.s.organization(organizationId);
    await this.c.s.require(organizationId, userId, perm);
    const settings = await this.c.settings(org._id);
    const scope = await this.c.s.scope(org, userId);
    const tz = await this.c.s.timeZone(org._id);
    return { org, settings, scope, tz };
  }

  private async scopedSession(orgId: Types.ObjectId, id: unknown, settings: Lean, scope: Scope): Promise<Session> {
    const s = await this.c.session(orgId, id, settings);
    this.c.s.assertBranch(scope, s.svc.branchId);
    return s;
  }

  private push(displays: Lean[], command?: 'refresh' | 'reload') {
    this.live.publish(displays.map((d) => d._id), command ? { type: 'command', command } : { type: 'changed' });
  }

  private async pushFor(orgId: Types.ObjectId, s: Session) {
    this.push(await this.c.displaysFor(orgId, s.occ, s.svc));
  }

  /** What the person may do in Smart Check-in (the page shows only what is allowed). */
  async permissions(organizationId: string, userId: string) {
    const list = [P.ViewCheckin, P.ManageCheckinDisplays, P.ControlCheckinDisplays, P.ManageAttendanceCorrections, P.ExportAttendanceReports, P.ManageCheckinSettings, P.ViewAttendance, P.ManageAttendance];
    const out: Record<string, boolean> = {};
    for (const p of list) out[p] = await this.c.s.can(organizationId, userId, p);
    if (!Object.values(out).some(Boolean)) throw new ForbiddenException('You do not have access to Smart Check-in.');
    return out;
  }

  /* ============================================================ counts */

  /** Attendance numbers of sessions (one query per collection). */
  private async stats(orgId: Types.ObjectId, sessions: Session[], withExpected = true) {
    const out = new Map<string, Lean>();
    const evIds = sessions.filter((s) => s.occ.churchEventId).map((s) => s.occ.churchEventId);
    const entries = evIds.length ? ((await this.c.attendanceModel().find({ eventId: { $in: evIds } }).select('eventId memberId kind lateMinutes flagged excused').lean().exec()) as Lean[]) : [];
    const byEv = new Map<string, Lean[]>();
    for (const e of entries) byEv.set(String(e.eventId), [...(byEv.get(String(e.eventId)) ?? []), e]);
    const Visit = this.c.s.model('VisitorVisit');
    const visits = Visit && sessions.length ? ((await Visit.find({ organizationId: orgId, serviceOccurrenceId: { $in: sessions.map((s) => s.occ._id) } }).select('serviceOccurrenceId firstTime guests').lean().exec()) as Lean[]) : [];
    const Membership = this.c.s.model('Membership');
    const expectedCache = new Map<string, number>();
    for (const s of sessions) {
      const rows = s.occ.churchEventId ? (byEv.get(String(s.occ.churchEventId)) ?? []) : [];
      const checkins = rows.filter((r) => r.kind === 'check_in');
      const confirmed = checkins.filter((r) => !r.flagged);
      const tracksLate = Boolean(s.svc.attendance?.lateTracking);
      const late = tracksLate ? confirmed.filter((r) => Number(r.lateMinutes) > 0).length : 0;
      const absences = rows.filter((r) => r.kind === 'absence_report');
      const excused = absences.filter((r) => r.excused !== false).length;
      const absentMarked = absences.filter((r) => r.excused === false).length;
      let expected = 0;
      if (withExpected && Membership && s.svc.attendance?.members !== false) {
        const key = JSON.stringify(this.c.expectedFilter(orgId, s.svc));
        if (!expectedCache.has(key)) expectedCache.set(key, Number(await Membership.countDocuments(this.c.expectedFilter(orgId, s.svc))));
        expected = expectedCache.get(key)!;
      }
      const v = visits.filter((x) => String(x.serviceOccurrenceId) === String(s.occ._id));
      const firstTime = v.filter((x) => x.firstTime).length;
      const closed = s.win.state === 'closed';
      const remaining = Math.max(0, expected - confirmed.length - excused - absentMarked);
      out.set(String(s.occ._id), {
        expected,
        present: confirmed.length,
        onTime: confirmed.length - late,
        late,
        pendingReview: checkins.length - confirmed.length,
        excused,
        absent: absentMarked + (closed ? remaining : 0),
        notYet: closed ? 0 : remaining,
        visitors: v.length,
        visitorGuests: v.reduce((a, x) => a + Number(x.guests ?? 0), 0),
        firstTimeVisitors: firstTime,
        returningVisitors: v.length - firstTime,
        total: confirmed.length + v.length,
        rate: expected ? Math.round((confirmed.length / expected) * 1000) / 10 : null,
      });
    }
    return out;
  }

  private sessionsFrom(occs: Lean[], services: Lean[], settings: Lean): Session[] {
    const byId = new Map(services.map((x) => [String(x._id), x]));
    return occs.filter((o) => byId.has(String(o.serviceId))).map((occ) => ({ occ, svc: byId.get(String(occ.serviceId))!, win: this.c.windowOf(occ, byId.get(String(occ.serviceId))!, settings) }));
  }

  private async sessionsBetween(org: Lean, scope: Scope, settings: Lean, from: string, to: string, q: Lean = {}) {
    const svcFilter: Lean = { ...this.c.checkinServiceFilter(org._id), ...this.c.s.branchFilter(scope) };
    if (q.service && Types.ObjectId.isValid(String(q.service))) svcFilter._id = new Types.ObjectId(String(q.service));
    if (q.branch && Types.ObjectId.isValid(String(q.branch))) svcFilter.branchId = new Types.ObjectId(String(q.branch));
    if (q.department && Types.ObjectId.isValid(String(q.department))) svcFilter.departmentId = new Types.ObjectId(String(q.department));
    if (q.group && Types.ObjectId.isValid(String(q.group))) svcFilter['attendance.groupId'] = new Types.ObjectId(String(q.group));
    if (q.publishedOnly === false) delete svcFilter['publication.status'];
    const services = (await this.c.services.find(svcFilter).limit(300).lean().exec()) as Lean[];
    if (!services.length) return [];
    const occs = (await this.c.occurrences
      .find({ organizationId: org._id, serviceId: { $in: services.map((x) => x._id) }, date: { $gte: from, $lte: to } })
      .sort({ startsAt: 1 })
      .limit(2000)
      .lean()
      .exec()) as Lean[];
    return this.sessionsFrom(occs, services, settings);
  }

  /* ============================================================ overview */

  async overview(organizationId: string, userId: string) {
    const { org, settings, scope, tz } = await this.ctx(organizationId, userId, P.ViewCheckin);
    await this.c.ensureSessions(org._id);
    const today = localYmd(new Date(), tz);
    const sessions = await this.sessionsBetween(org, scope, settings, addDays(today, -1), addDays(today, 7));
    const relevant = sessions.filter((s) => s.occ.date === today || isOpen(s.win.state));
    const st = await this.stats(org._id, relevant);
    const displays = (await this.c.displayModel.find({ organizationId: org._id, status: { $ne: 'revoked' }, ...this.c.s.branchFilter(scope) }).select('lastSeenAt status').lean().exec()) as Lean[];
    const online = displays.filter((d) => this.isOnline(d)).length;
    const pendingCorrections = await this.c.correctionModel.countDocuments({ organizationId: org._id, status: 'pending' });
    const flagged = await this.c.attendanceModel().countDocuments({ organizationId: org._id, kind: 'check_in', flagged: true });
    const totals = [...st.values()].reduce((a, x) => ({ present: a.present + x.present, late: a.late + x.late, visitors: a.visitors + x.visitors, firstTime: a.firstTime + x.firstTimeVisitors }), { present: 0, late: 0, visitors: 0, firstTime: 0 });
    return {
      timeZone: tz,
      today,
      enabled: settings.enabled,
      sessions: relevant.map((s) => ({ ...this.c.sessionOut(s, tz), stats: st.get(String(s.occ._id)) })),
      upcoming: sessions.filter((s) => s.win.state === 'upcoming' && s.occ.date !== today).slice(0, 8).map((s) => this.c.sessionOut(s, tz)),
      totals,
      displays: { total: displays.length, online, disabled: displays.filter((d) => d.status === 'disabled').length },
      pendingCorrections: Number(pendingCorrections),
      flagged: Number(flagged),
    };
  }

  async sessions(organizationId: string, userId: string, q: Lean) {
    const { org, settings, scope, tz } = await this.ctx(organizationId, userId, P.ViewCheckin);
    await this.c.ensureSessions(org._id);
    const today = localYmd(new Date(), tz);
    const from = isYmd(q?.from) ? String(q.from) : today;
    const to = isYmd(q?.to) ? String(q.to) : addDays(from, 6);
    if (to < from || daysBetween(from, to) > 62) throw new BadRequestException('Choose up to two months.');
    const sessions = await this.sessionsBetween(org, scope, settings, from, to, q);
    const st = await this.stats(org._id, sessions);
    return { timeZone: tz, from, to, items: sessions.map((s) => ({ ...this.c.sessionOut(s, tz), stats: st.get(String(s.occ._id)) })) };
  }

  /** Open or close attendance by hand (or go back to the schedule). */
  async control(organizationId: string, userId: string, occurrenceId: string, body: Lean) {
    const { org, settings, scope } = await this.ctx(organizationId, userId, P.ControlCheckinDisplays);
    const s = await this.scopedSession(org._id, occurrenceId, settings, scope);
    const action = String(body?.action ?? '');
    if (!['open', 'close', 'auto'].includes(action)) throw new BadRequestException('Choose open, close or automatic.');
    if (s.win.state === 'cancelled') throw new BadRequestException('This session was cancelled.');
    const now = new Date();
    if (action === 'open' && now >= s.win.closesAt) throw new BadRequestException('The attendance window of this session has ended. Record attendance manually instead.');
    const set = action === 'auto' ? { checkinOverride: null, checkinOverrideAt: null } : { checkinOverride: action === 'open' ? 'open' : 'closed', checkinOverrideAt: now };
    await this.c.occurrences.updateOne({ _id: s.occ._id }, { $set: set }).exec();
    await this.c.s.audit(org._id, userId, { action: `checkin.session_${action}`, targetType: 'service_occurrence', targetId: String(s.occ._id), targetLabel: `${s.occ.name} · ${s.occ.date}`, before: { override: s.occ.checkinOverride ?? null }, after: { override: set.checkinOverride } });
    const fresh = await this.c.session(org._id, s.occ._id, settings);
    await this.pushFor(org._id, fresh);
    if (action === 'open' && settings.notify.attendanceOpen) await this.notifyExpected(org, fresh, 'open');
    return this.c.sessionOut(fresh);
  }

  /* =============================================================== live */

  async liveView(organizationId: string, userId: string, occurrenceId: string) {
    const { org, settings, scope, tz } = await this.ctx(organizationId, userId, P.ViewCheckin);
    const s = await this.scopedSession(org._id, occurrenceId, settings, scope);
    const st = (await this.stats(org._id, [s])).get(String(s.occ._id));
    const canNames = await this.c.s.can(organizationId, userId, P.ViewAttendance);
    const activity: Lean[] = [];
    if (canNames) {
      const entries = s.occ.churchEventId ? ((await this.c.attendanceModel().find({ eventId: s.occ.churchEventId }).sort({ updatedAt: -1 }).limit(40).lean().exec()) as Lean[]) : [];
      const names = await this.c.memberNames(org._id, entries.map((e) => e.memberId));
      for (const e of entries) {
        activity.push({
          kind: e.kind === 'check_in' ? (e.flagged ? 'review' : 'member') : e.excused === false ? 'absent' : 'excused',
          name: names.get(String(e.memberId))?.name ?? 'Member',
          at: iso(e.kind === 'check_in' ? e.occurredAt : e.updatedAt ?? e.createdAt),
          lateMinutes: s.svc.attendance?.lateTracking ? Number(e.lateMinutes ?? 0) : 0,
          method: e.method ?? (e.recordedById ? 'manual' : 'self_service'),
          flagReason: e.flagReason || '',
        });
      }
      const Visit = this.c.s.model('VisitorVisit');
      const visits = Visit ? ((await Visit.find({ organizationId: org._id, serviceOccurrenceId: s.occ._id }).select('visitorId submittedAt firstTime').sort({ submittedAt: -1 }).limit(20).lean().exec()) as Lean[]) : [];
      const V = this.c.s.model('Visitor');
      const vn = V && visits.length ? ((await V.find({ _id: { $in: visits.map((v) => v.visitorId) } }).select('firstName lastName').lean().exec()) as Lean[]) : [];
      const vName = new Map(vn.map((r) => [String(r._id), `${r.firstName ?? ''} ${r.lastName ?? ''}`.trim()]));
      for (const v of visits) activity.push({ kind: v.firstTime ? 'first_visitor' : 'visitor', name: vName.get(String(v.visitorId)) || 'Visitor', at: iso(v.submittedAt) });
      activity.sort((a, b) => String(b.at).localeCompare(String(a.at)));
    }
    const displays = (await this.c.displaysFor(org._id, s.occ, s.svc)) as Lean[];
    const full = (await this.c.displayModel.find({ _id: { $in: displays.map((d) => d._id) } }).select('lastSeenAt status').lean().exec()) as Lean[];
    return {
      timeZone: tz,
      serverTime: new Date().toISOString(),
      session: this.c.sessionOut(s, tz),
      stats: st,
      activeDisplays: full.filter((d) => this.isOnline(d)).length,
      activity: activity.slice(0, 40),
      visitorKioskPath: s.svc.attendance?.visitors !== false ? `/organizations/${String(org._id)}/connect?${new URLSearchParams({ occurrence: String(s.occ._id), source: 'kiosk' }).toString()}` : null,
    };
  }

  /** Members of a session with their status (expected members + anyone who checked in). */
  async members(organizationId: string, userId: string, occurrenceId: string, q: Lean) {
    const { org, settings, scope, tz } = await this.ctx(organizationId, userId, P.ViewAttendance);
    const s = await this.scopedSession(org._id, occurrenceId, settings, scope);
    const Membership = this.c.s.model('Membership');
    if (!Membership) return { items: [] };
    const entries = await this.c.entriesOf(s.occ);
    const filter: Lean = this.c.expectedFilter(org._id, s.svc);
    const search = str(q?.q, 60);
    const expected = (await Membership.find(filter).select('_id').limit(5000).lean().exec()) as Lean[];
    const ids = new Set([...expected.map((m) => String(m._id)), ...entries.map((e) => String(e.memberId))]);
    const names = await this.c.memberNames(org._id, [...ids]);
    const expectedSet = new Set(expected.map((m) => String(m._id)));
    const closed = s.win.state === 'closed';
    const tracksLate = Boolean(s.svc.attendance?.lateTracking);
    let items = [...ids].map((id) => {
      const ci = entries.find((e) => String(e.memberId) === id && e.kind === 'check_in');
      const ab = entries.find((e) => String(e.memberId) === id && e.kind === 'absence_report');
      const status = ci ? (ci.flagged ? 'pending_review' : tracksLate && Number(ci.lateMinutes) > 0 ? 'late' : 'present') : ab ? (ab.excused === false ? 'absent' : 'excused') : closed ? 'absent' : 'not_yet';
      return {
        membershipId: id,
        name: names.get(id)?.name ?? 'Member',
        expected: expectedSet.has(id),
        status,
        arrival: ci ? iso(ci.occurredAt) : null,
        arrivalLocal: ci ? localHhmm(new Date(ci.occurredAt), String(s.occ.timeZone || tz)) : '',
        lateMinutes: ci && tracksLate ? Number(ci.lateMinutes ?? 0) : 0,
        method: ci ? (ci.method ?? (ci.recordedById ? 'manual' : 'self_service')) : null,
        note: (ci ?? ab)?.note ?? '',
        flagReason: ci?.flagReason ?? '',
        entryId: ci ? String(ci._id) : null,
      };
    });
    if (search) items = items.filter((x) => x.name.toLowerCase().includes(search.toLowerCase()));
    if (q?.status && q.status !== 'all') items = items.filter((x) => x.status === q.status);
    items.sort((a, b) => a.name.localeCompare(b.name));
    return { session: this.c.sessionOut(s, tz), items: items.slice(0, 2000) };
  }

  /** Visitors of a session (Connect visits). Private details stay in Connect. */
  async visitors(organizationId: string, userId: string, occurrenceId: string) {
    const { org, settings, scope, tz } = await this.ctx(organizationId, userId, P.ViewAttendance);
    const s = await this.scopedSession(org._id, occurrenceId, settings, scope);
    const Visit = this.c.s.model('VisitorVisit');
    const visits = Visit ? ((await Visit.find({ organizationId: org._id, serviceOccurrenceId: s.occ._id }).select('visitorId submittedAt firstTime guests reference source').sort({ submittedAt: 1 }).limit(1000).lean().exec()) as Lean[]) : [];
    const V = this.c.s.model('Visitor');
    const vn = V && visits.length ? ((await V.find({ _id: { $in: visits.map((v) => v.visitorId) } }).select('firstName lastName').lean().exec()) as Lean[]) : [];
    const vName = new Map(vn.map((r) => [String(r._id), `${r.firstName ?? ''} ${r.lastName ?? ''}`.trim()]));
    return {
      session: this.c.sessionOut(s, tz),
      items: visits.map((v) => ({ visitId: String(v._id), visitorId: String(v.visitorId), name: vName.get(String(v.visitorId)) || 'Visitor', at: iso(v.submittedAt), firstTime: Boolean(v.firstTime), guests: Number(v.guests ?? 0), reference: v.reference ?? '', source: v.source ?? '' })),
      kioskPath: `/organizations/${String(org._id)}/connect?${new URLSearchParams({ occurrence: String(s.occ._id), source: 'kiosk' }).toString()}`,
    };
  }

  async searchMembers(organizationId: string, userId: string, q: Lean) {
    const { org } = await this.ctx(organizationId, userId, P.ManageAttendance);
    const Membership = this.c.s.model('Membership');
    const term = str(q?.q, 60);
    if (!Membership || term.length < 2) return { items: [] };
    const rows = (await Membership.find({ organizationId: org._id, status: MembershipStatus.Active, 'profile.displayName': { $regex: rx(term), $options: 'i' } }).select('_id profile.displayName').limit(20).lean().exec()) as Lean[];
    return { items: rows.map((r) => ({ membershipId: String(r._id), name: String(r.profile?.displayName ?? 'Member') })) };
  }

  /* ============================================================ manual */

  /**
   * Manual attendance: present, late, absent, excused, a corrected arrival
   * time, or clearing a record. A reason is required and every change is in
   * the audit log.
   */
  async manual(organizationId: string, userId: string, occurrenceId: string, body: Lean) {
    const { org, settings, scope, tz } = await this.ctx(organizationId, userId, P.ManageAttendance);
    const s = await this.scopedSession(org._id, occurrenceId, settings, scope);
    if (s.svc.attendance?.manual === false) throw new BadRequestException('Manual attendance is turned off for this service.');
    if (new Date(s.occ.startsAt).getTime() - Date.now() > 24 * 3600_000) throw new BadRequestException('Attendance can be recorded from the day of the session.');
    const status = String(body?.status ?? '');
    if (!['present', 'late', 'absent', 'excused', 'clear'].includes(status)) throw new BadRequestException('Choose present, late, absent, excused or clear.');
    const reason = str(body?.reason, 300);
    if (reason.length < 3) throw new BadRequestException('Give a reason for this change.');
    const note = str(body?.note, 500);
    const zone = String(s.occ.timeZone || tz);
    let arrival: Date | null = null;
    if (body?.arrivalTime) {
      if (!HHMM.test(String(body.arrivalTime))) throw new BadRequestException('Use the time format HH:MM.');
      arrival = zonedLocalToUtc(String(s.occ.date), String(body.arrivalTime), zone);
      if (arrival.getTime() > Date.now() + 60000) throw new BadRequestException('The arrival time cannot be in the future.');
    }
    if (status === 'late' && !arrival) throw new BadRequestException('Enter the arrival time of a late member.');
    const ids: string[] = (Array.isArray(body?.memberIds) ? body.memberIds : [body?.memberId]).map(String).filter((x: string) => Types.ObjectId.isValid(x)).slice(0, 200);
    if (!ids.length) throw new BadRequestException('Choose the member(s).');
    const Membership = this.c.s.model('Membership');
    const valid = Membership ? ((await Membership.find({ _id: { $in: ids.map((x) => new Types.ObjectId(x)) }, organizationId: org._id }).select('_id').lean().exec()) as Lean[]) : [];
    if (valid.length !== ids.length) throw new BadRequestException('Some of these people are not members of this organization.');
    const Attendance = this.c.attendanceModel();
    const eventId = await this.c.eventOf(org, s);
    const names = await this.c.memberNames(org._id, ids);
    let changed = 0;
    for (const id of ids) {
      const memberId = new Types.ObjectId(id);
      const before = (await Attendance.find({ eventId, memberId }).select('kind occurredAt lateMinutes excused').lean().exec()) as Lean[];
      const ci = before.find((e) => e.kind === 'check_in');
      if (status === 'present' || status === 'late') {
        const at = arrival ?? (ci ? new Date(ci.occurredAt) : new Date(Math.min(Date.now(), new Date(s.occ.startsAt).getTime())));
        if (ci) {
          const l = lateness(at, new Date(s.occ.startsAt), Number(s.svc.attendance?.graceMinutes ?? 0));
          await Attendance.updateOne({ _id: ci._id }, { $set: { occurredAt: at, lateMinutes: l.lateMinutes, flagged: false, flagReason: '', ...(note ? { note } : {}), recordedById: new Types.ObjectId(userId) } }).exec();
          await Attendance.deleteOne({ eventId, memberId, kind: 'absence_report' }).exec();
        } else {
          await this.c.recordPresence(org, s, memberId, { arrival: at, method: 'manual', recordedById: userId, note });
        }
      } else if (status === 'absent' || status === 'excused') {
        await Attendance.deleteOne({ eventId, memberId, kind: 'check_in' }).exec();
        await Attendance.updateOne(
          { eventId, memberId, kind: 'absence_report' },
          { $set: { organizationId: org._id, excused: status === 'excused', note: note || null, recordedById: new Types.ObjectId(userId), occurrenceId: s.occ._id, method: 'manual', occurredAt: new Date() }, $setOnInsert: { eventId, memberId, kind: 'absence_report' } },
          { upsert: true },
        ).exec();
      } else {
        await Attendance.deleteMany({ eventId, memberId }).exec();
      }
      changed++;
      await this.c.s.audit(org._id, userId, {
        action: `checkin.attendance_${status}`,
        targetType: 'member_attendance',
        targetId: id,
        targetLabel: `${names.get(id)?.name ?? 'Member'} · ${s.occ.name} · ${s.occ.date}`,
        before: { records: before.map((e) => ({ kind: e.kind, at: iso(e.occurredAt), lateMinutes: e.lateMinutes ?? null, excused: e.excused ?? null })) },
        after: { status, arrival: arrival ? arrival.toISOString() : null },
        details: reason,
      });
    }
    await this.pushFor(org._id, s);
    return { changed };
  }

  /* ======================================================= corrections */

  async corrections(organizationId: string, userId: string, q: Lean) {
    const { org, tz } = await this.ctx(organizationId, userId, P.ManageAttendanceCorrections);
    const status = ['pending', 'approved', 'rejected', 'cancelled'].includes(q?.status) ? q.status : 'pending';
    const rows = (await this.c.correctionModel.find({ organizationId: org._id, status }).sort({ createdAt: -1 }).limit(200).lean().exec()) as Lean[];
    const names = await this.c.memberNames(org._id, rows.map((r) => r.membershipId));
    const occs = rows.length ? ((await this.c.occurrences.find({ _id: { $in: rows.map((r) => r.occurrenceId) } }).select('name date startsAt timeZone').lean().exec()) as Lean[]) : [];
    const occById = new Map(occs.map((o) => [String(o._id), o]));
    const flaggedRows = (await this.c.attendanceModel().find({ organizationId: org._id, kind: 'check_in', flagged: true }).sort({ occurredAt: -1 }).limit(200).lean().exec()) as Lean[];
    const fOccs = flaggedRows.length ? ((await this.c.occurrences.find({ churchEventId: { $in: flaggedRows.map((r) => r.eventId) } }).select('name date timeZone churchEventId').lean().exec()) as Lean[]) : [];
    const fByEv = new Map(fOccs.map((o) => [String(o.churchEventId), o]));
    const fNames = await this.c.memberNames(org._id, flaggedRows.map((r) => r.memberId));
    return {
      timeZone: tz,
      items: rows.map((r) => {
        const o = occById.get(String(r.occurrenceId));
        return { id: String(r._id), member: names.get(String(r.membershipId))?.name ?? 'Member', session: o ? `${o.name} · ${o.date}` : '', occurrenceId: String(r.occurrenceId), requested: r.requested, arrivalTime: r.arrivalTime, note: r.note, status: r.status, reviewNote: r.reviewNote, createdAt: iso(r.createdAt), reviewedAt: iso(r.reviewedAt) };
      }),
      flagged: flaggedRows.map((r) => {
        const o = fByEv.get(String(r.eventId));
        return { entryId: String(r._id), member: fNames.get(String(r.memberId))?.name ?? 'Member', session: o ? `${o.name} · ${o.date}` : '', arrival: iso(r.occurredAt), arrivalLocal: o ? localHhmm(new Date(r.occurredAt), String(o.timeZone || tz)) : '', reason: r.flagReason || '', method: r.method ?? '' };
      }),
    };
  }

  async reviewCorrection(organizationId: string, userId: string, id: string, body: Lean) {
    const { org, settings } = await this.ctx(organizationId, userId, P.ManageAttendanceCorrections);
    const decision = body?.decision === 'approve' ? 'approved' : body?.decision === 'reject' ? 'rejected' : null;
    if (!decision) throw new BadRequestException('Approve or reject the request.');
    const reviewNote = str(body?.note, 500);
    const r = (await this.c.correctionModel.findOne({ _id: this.c.s.oid(id, 'request'), organizationId: org._id }).lean().exec()) as Lean | null;
    if (!r) throw new NotFoundException('Request not found.');
    if (r.status !== 'pending') throw new BadRequestException('This request was already handled.');
    const scope = await this.c.s.scope(org, userId);
    const s = await this.scopedSession(org._id, r.occurrenceId, settings, scope);
    const claimed = await this.c.correctionModel.updateOne({ _id: r._id, status: 'pending' }, { $set: { status: decision, reviewNote, reviewedBy: new Types.ObjectId(userId), reviewedAt: new Date() } }).exec();
    if (!claimed.modifiedCount) throw new BadRequestException('This request was already handled.');
    if (decision === 'approved') {
      const Attendance = this.c.attendanceModel();
      const eventId = await this.c.eventOf(org, s);
      const memberId = r.membershipId as Types.ObjectId;
      if (r.requested === 'excused') {
        await Attendance.deleteOne({ eventId, memberId, kind: 'check_in' }).exec();
        await Attendance.updateOne(
          { eventId, memberId, kind: 'absence_report' },
          { $set: { organizationId: org._id, excused: true, note: r.note, recordedById: new Types.ObjectId(userId), occurrenceId: s.occ._id, method: 'correction', occurredAt: new Date() }, $setOnInsert: { eventId, memberId, kind: 'absence_report' } },
          { upsert: true },
        ).exec();
      } else {
        const at = r.arrivalTime && HHMM.test(r.arrivalTime) ? zonedLocalToUtc(String(s.occ.date), r.arrivalTime, String(s.occ.timeZone)) : new Date(s.occ.startsAt);
        const existing = (await Attendance.findOne({ eventId, memberId, kind: 'check_in' }).lean().exec()) as Lean | null;
        if (existing) {
          const l = lateness(at, new Date(s.occ.startsAt), Number(s.svc.attendance?.graceMinutes ?? 0));
          await Attendance.updateOne({ _id: existing._id }, { $set: { occurredAt: at, lateMinutes: l.lateMinutes, flagged: false, flagReason: '', method: 'correction', recordedById: new Types.ObjectId(userId) } }).exec();
        } else {
          await this.c.recordPresence(org, s, memberId, { arrival: at, method: 'correction', recordedById: userId, note: r.note });
        }
      }
      await this.pushFor(org._id, s);
    }
    await this.c.s.audit(org._id, userId, { action: `checkin.correction_${decision}`, targetType: 'attendance_correction', targetId: String(r._id), targetLabel: `${s.occ.name} · ${s.occ.date}`, details: `${r.requested}${reviewNote ? ` — ${reviewNote}` : ''}` });
    if (settings.notify.corrections) {
      await this.c.s.notify([String(r.userId)], {
        title: decision === 'approved' ? 'Attendance correction approved' : 'Attendance correction declined',
        message: `${s.occ.name} (${s.occ.date})${reviewNote ? `: ${reviewNote}` : ''}`,
        link: `/organizations/${String(org._id)}/my-attendance`,
        entityId: String(r._id),
        entityType: 'attendance_correction',
      });
    }
    return { status: decision };
  }

  /** A check-in held for review: confirm it or remove it. */
  async reviewFlagged(organizationId: string, userId: string, entryId: string, body: Lean) {
    const { org } = await this.ctx(organizationId, userId, P.ManageAttendanceCorrections);
    const Attendance = this.c.attendanceModel();
    const e = (await Attendance.findOne({ _id: this.c.s.oid(entryId, 'check-in'), organizationId: org._id, kind: 'check_in', flagged: true }).lean().exec()) as Lean | null;
    if (!e) throw new NotFoundException('Check-in not found.');
    const approve = body?.decision === 'approve';
    if (!approve && body?.decision !== 'reject') throw new BadRequestException('Confirm or remove the check-in.');
    const occ = (await this.c.occurrences.findOne({ churchEventId: e.eventId, organizationId: org._id }).lean().exec()) as Lean | null;
    if (occ) {
      const svc = (await this.c.services.findById(occ.serviceId).select('branchId').lean().exec()) as Lean | null;
      this.c.s.assertBranch(await this.c.s.scope(org, userId), svc?.branchId);
    }
    if (approve) await Attendance.updateOne({ _id: e._id }, { $set: { flagged: false } }).exec();
    else await Attendance.deleteOne({ _id: e._id }).exec();
    const names = await this.c.memberNames(org._id, [e.memberId]);
    await this.c.s.audit(org._id, userId, { action: approve ? 'checkin.review_confirmed' : 'checkin.review_removed', targetType: 'member_attendance', targetId: String(e.memberId), targetLabel: `${names.get(String(e.memberId))?.name ?? 'Member'}${occ ? ` · ${occ.name} · ${occ.date}` : ''}`, details: e.flagReason || '' });
    const uid = names.get(String(e.memberId))?.userId;
    if (uid)
      await this.c.s.notify([uid], {
        title: approve ? 'Check-in confirmed' : 'Check-in not confirmed',
        message: approve ? `Your check-in${occ ? ` to ${occ.name}` : ''} was confirmed.` : `Your check-in${occ ? ` to ${occ.name}` : ''} was not confirmed. You can ask for a correction in My Attendance.`,
        link: `/organizations/${String(org._id)}/my-attendance`,
        entityId: String(e._id),
        entityType: 'attendance_entry',
      });
    if (occ) {
      const svc = (await this.c.services.findById(occ.serviceId).lean().exec()) as Lean | null;
      this.push(await this.c.displaysFor(org._id, occ, svc));
    }
    return { status: approve ? 'confirmed' : 'removed' };
  }

  /* ============================================================ displays */

  private isOnline(d: Lean): boolean {
    return this.live.connected(String(d._id)) > 0 || (d.lastSeenAt && Date.now() - new Date(d.lastSeenAt).getTime() < 90_000);
  }

  private displayOut(d: Lean, orgId: string, settings: Lean) {
    const token = displayToken(String(d._id), String(d.tokenNonce));
    return {
      id: String(d._id),
      name: d.name,
      location: d.location ?? '',
      branchId: d.branchId ? String(d.branchId) : null,
      departmentId: d.departmentId ? String(d.departmentId) : null,
      serviceId: d.serviceId ? String(d.serviceId) : null,
      occurrenceId: d.occurrenceId ? String(d.occurrenceId) : null,
      status: d.status,
      online: d.status === 'active' && this.isOnline(d),
      lastSeenAt: iso(d.lastSeenAt),
      device: d.lastUserAgent ?? '',
      version: Number(d.version ?? 1),
      settings: this.c.displaySettingsOf(d, settings),
      path: d.status === 'revoked' ? null : `/organizations/${orgId}/smart-check-in/display/${token}`,
      updatedAt: iso(d.updatedAt),
    };
  }

  private async display(orgId: Types.ObjectId, id: string, scope: Scope): Promise<Lean> {
    const d = (await this.c.displayModel.findOne({ _id: this.c.s.oid(id, 'screen'), organizationId: orgId }).lean().exec()) as Lean | null;
    if (!d) throw new NotFoundException('Screen not found.');
    if (d.branchId) this.c.s.assertBranch(scope, d.branchId);
    else if (!scope.all) throw new ForbiddenException('Only organization-wide administrators can manage this screen.');
    return d;
  }

  async displays(organizationId: string, userId: string) {
    const { org, settings, scope } = await this.ctx(organizationId, userId, P.ViewCheckin);
    const rows = (await this.c.displayModel.find({ organizationId: org._id, status: { $ne: 'revoked' }, ...this.c.s.branchFilter(scope) }).sort({ createdAt: 1 }).limit(200).lean().exec()) as Lean[];
    const canLinks = await this.c.s.can(organizationId, userId, P.ManageCheckinDisplays);
    return {
      items: rows.map((d) => {
        const o = this.displayOut(d, String(org._id), settings);
        return canLinks ? o : { ...o, path: null };
      }),
      defaults: settings.defaultDisplay,
    };
  }

  /** Where a screen is assigned; everything is checked against this organization. */
  private async assignment(org: Lean, scope: Scope, body: Lean, prev: Lean | null) {
    const pickId = async (key: string, model: string, label: string) => {
      const raw = body?.[key] !== undefined ? body[key] : prev?.[key];
      if (!raw) return null;
      const id = this.c.s.oid(raw, label);
      const ok = await this.c.s.model(model)?.exists({ _id: id, organizationId: org._id });
      if (!ok) throw new BadRequestException(`That ${label} was not found.`);
      return id;
    };
    const branchId = await pickId('branchId', 'Branch', 'location');
    if (branchId) this.c.s.assertBranch(scope, branchId);
    else if (!scope.all) throw new ForbiddenException('Choose your location for this screen.');
    const departmentId = await pickId('departmentId', 'Department', 'department');
    let serviceId: Types.ObjectId | null = null;
    const sRaw = body?.serviceId !== undefined ? body.serviceId : prev?.serviceId;
    if (sRaw) {
      serviceId = this.c.s.oid(sRaw, 'service');
      const svc = (await this.c.services.findOne({ _id: serviceId, organizationId: org._id }).select('branchId').lean().exec()) as Lean | null;
      if (!svc) throw new BadRequestException('That service was not found.');
      this.c.s.assertBranch(scope, svc.branchId);
    }
    let occurrenceId: Types.ObjectId | null = null;
    const oRaw = body?.occurrenceId !== undefined ? body.occurrenceId : prev?.occurrenceId;
    if (oRaw) {
      occurrenceId = this.c.s.oid(oRaw, 'session');
      const occ = (await this.c.occurrences.findOne({ _id: occurrenceId, organizationId: org._id }).select('serviceId').lean().exec()) as Lean | null;
      if (!occ) throw new BadRequestException('That session was not found.');
    }
    return { branchId, departmentId, serviceId, occurrenceId };
  }

  async createDisplay(organizationId: string, userId: string, body: Lean) {
    const { org, settings, scope } = await this.ctx(organizationId, userId, P.ManageCheckinDisplays);
    const name = str(body?.name, 80);
    if (name.length < 2) throw new BadRequestException('Name the screen (for example “Main entrance TV”).');
    const count = await this.c.displayModel.countDocuments({ organizationId: org._id, status: { $ne: 'revoked' } });
    if (Number(count) >= 100) throw new BadRequestException('An organization can have up to 100 screens.');
    const a = await this.assignment(org, scope, body, null);
    const s = cleanDisplay(settings.defaultDisplay, body?.settings ?? {}, (u) => this.c.s.ownImage(String(org._id), u));
    const id = new Types.ObjectId();
    const nonce = randomToken(16);
    const d = await this.c.displayModel.create({ _id: id, organizationId: org._id, name, location: str(body?.location, 120), ...a, settings: s, status: 'active', version: 1, lastSeenAt: null, offlineNotifiedAt: null, tokenHash: sha(displayToken(String(id), nonce)), tokenNonce: nonce, createdBy: new Types.ObjectId(userId), updatedBy: new Types.ObjectId(userId) });
    await this.c.s.audit(org._id, userId, { action: 'checkin.display_created', targetType: 'checkin_display', targetId: String(id), targetLabel: name });
    return this.displayOut((d as any).toObject?.() ?? d, String(org._id), settings);
  }

  async updateDisplay(organizationId: string, userId: string, id: string, body: Lean) {
    const assigning = ['name', 'location', 'branchId', 'departmentId', 'serviceId'].some((k) => body?.[k] !== undefined);
    const { org, settings, scope } = await this.ctx(organizationId, userId, assigning ? P.ManageCheckinDisplays : P.ControlCheckinDisplays);
    const d = await this.display(org._id, id, scope);
    if (d.status === 'revoked') throw new BadRequestException('This screen was revoked.');
    const set: Lean = { updatedBy: new Types.ObjectId(userId) };
    if (body?.name !== undefined) {
      const name = str(body.name, 80);
      if (name.length < 2) throw new BadRequestException('Name the screen.');
      set.name = name;
    }
    if (body?.location !== undefined) set.location = str(body.location, 120);
    if (assigning || body?.occurrenceId !== undefined) Object.assign(set, await this.assignment(org, scope, body, d));
    if (body?.settings) set.settings = cleanDisplay(this.c.displaySettingsOf(d, settings), body.settings, (u) => this.c.s.ownImage(String(org._id), u));
    const updated = (await this.c.displayModel.findOneAndUpdate({ _id: d._id }, { $set: set, $inc: { version: 1 } }, { new: true }).lean().exec()) as Lean;
    await this.c.s.audit(org._id, userId, { action: body?.settings && !assigning ? 'checkin.display_controlled' : 'checkin.display_updated', targetType: 'checkin_display', targetId: String(d._id), targetLabel: String(updated.name), details: Object.keys(body?.settings ?? {}).concat(Object.keys(set).filter((k) => !['settings', 'updatedBy'].includes(k))).join(', ').slice(0, 300) });
    this.push([d]);
    return this.displayOut(updated, String(org._id), settings);
  }

  /** Same settings on several screens at once. */
  async applySettings(organizationId: string, userId: string, body: Lean) {
    const { org, settings, scope } = await this.ctx(organizationId, userId, P.ControlCheckinDisplays);
    const ids: string[] = (Array.isArray(body?.displayIds) ? body.displayIds : []).map(String).filter((x: string) => Types.ObjectId.isValid(x)).slice(0, 100);
    if (!ids.length) throw new BadRequestException('Choose the screens.');
    const patch = body?.settings ?? {};
    let n = 0;
    for (const id of ids) {
      const d = await this.display(org._id, id, scope);
      if (d.status === 'revoked') continue;
      const next = cleanDisplay(this.c.displaySettingsOf(d, settings), patch, (u) => this.c.s.ownImage(String(org._id), u));
      await this.c.displayModel.updateOne({ _id: d._id }, { $set: { settings: next, updatedBy: new Types.ObjectId(userId) }, $inc: { version: 1 } }).exec();
      this.push([d]);
      n++;
    }
    await this.c.s.audit(org._id, userId, { action: 'checkin.display_settings_applied', targetType: 'checkin_display', details: `${n} screen(s): ${Object.keys(patch).join(', ').slice(0, 200)}` });
    return { updated: n };
  }

  async displayAction(organizationId: string, userId: string, id: string, action: string) {
    const perm = action === 'refresh' ? P.ControlCheckinDisplays : P.ManageCheckinDisplays;
    const { org, settings, scope } = await this.ctx(organizationId, userId, perm);
    const d = await this.display(org._id, id, scope);
    if (d.status === 'revoked') throw new BadRequestException('This screen was revoked.');
    let set: Lean = {};
    switch (action) {
      case 'refresh':
        this.push([d], 'refresh');
        return this.displayOut(d, String(org._id), settings);
      case 'regenerate': {
        const nonce = randomToken(16);
        set = { tokenNonce: nonce, tokenHash: sha(displayToken(String(d._id), nonce)) };
        break;
      }
      case 'disable':
        set = { status: 'disabled' };
        break;
      case 'enable':
        set = { status: 'active' };
        break;
      case 'revoke':
        set = { status: 'revoked', tokenHash: `revoked:${String(d._id)}:${randomToken(8)}` };
        break;
      default:
        throw new BadRequestException('Unknown action.');
    }
    const updated = (await this.c.displayModel.findOneAndUpdate({ _id: d._id }, { $set: { ...set, updatedBy: new Types.ObjectId(userId) }, $inc: { version: 1 } }, { new: true }).lean().exec()) as Lean;
    await this.c.s.audit(org._id, userId, { action: `checkin.display_${action}`, targetType: 'checkin_display', targetId: String(d._id), targetLabel: String(d.name) });
    // A regenerated or revoked link: the screen reloads and finds out its link stopped working.
    this.push([d], action === 'regenerate' || action === 'revoke' ? 'reload' : undefined);
    return this.displayOut(updated, String(org._id), settings);
  }

  /* ============================================================ reports */

  private bucket(date: string, period: string): string {
    if (period === 'year') return date.slice(0, 4);
    if (period === 'month') return date.slice(0, 7);
    if (period === 'week') return addDays(date, -((weekdayOf(date) + 6) % 7)); // Monday
    return date;
  }

  async reports(organizationId: string, userId: string, q: Lean) {
    const { org, settings, scope, tz } = await this.ctx(organizationId, userId, P.ViewAttendance);
    const today = localYmd(new Date(), tz);
    const to = isYmd(q?.to) ? String(q.to) : today;
    const from = isYmd(q?.from) ? String(q.from) : addDays(to, -29);
    if (to < from || daysBetween(from, to) > 366 * 3) throw new BadRequestException('Choose up to three years.');
    const period = ['day', 'week', 'month', 'year'].includes(q?.period) ? q.period : daysBetween(from, to) > 120 ? 'month' : daysBetween(from, to) > 31 ? 'week' : 'day';
    const sessions = (await this.sessionsBetween(org, scope, settings, from, to, { ...q, publishedOnly: false })).filter((s) => s.occ.startsAt <= new Date() || isOpen(s.win.state));
    const st = await this.stats(org._id, sessions);
    const rows = sessions.map((s) => ({ ...this.c.sessionOut(s, tz), stats: st.get(String(s.occ._id))! }));
    const buckets = new Map<string, Lean>();
    for (const r of rows) {
      if (r.status === 'cancelled') continue;
      const k = this.bucket(r.date, period);
      const b = buckets.get(k) ?? { key: k, sessions: 0, present: 0, late: 0, excused: 0, absent: 0, visitors: 0, firstTimeVisitors: 0, expected: 0 };
      b.sessions++;
      for (const f of ['present', 'late', 'excused', 'absent', 'visitors', 'firstTimeVisitors', 'expected']) b[f] += Number(r.stats[f] ?? 0);
      buckets.set(k, b);
    }
    const trend: Lean[] = [...buckets.values()].sort((a, b) => a.key.localeCompare(b.key)).map((b) => ({ ...b, rate: b.expected ? Math.round((b.present / b.expected) * 1000) / 10 : null }));
    const done = rows.filter((r) => r.status !== 'cancelled');
    const sum = (f: string) => done.reduce((a, r) => a + Number(r.stats[f] ?? 0), 0);
    const expected = sum('expected');

    // Late arrivals per member (services that track lateness).
    const evIds = sessions.filter((s) => s.occ.churchEventId && s.svc.attendance?.lateTracking).map((s) => s.occ.churchEventId);
    const lateRows = evIds.length ? ((await this.c.attendanceModel().aggregate([{ $match: { eventId: { $in: evIds }, kind: 'check_in', flagged: { $ne: true }, lateMinutes: { $gt: 0 } } }, { $group: { _id: '$memberId', times: { $sum: 1 }, minutes: { $sum: '$lateMinutes' } } }, { $sort: { times: -1 } }, { $limit: 50 }]).exec()) as Lean[]) : [];
    const lateNames = await this.c.memberNames(org._id, lateRows.map((r) => r._id));
    return {
      timeZone: tz,
      from,
      to,
      period,
      totals: {
        sessions: done.length,
        cancelled: rows.length - done.length,
        present: sum('present'),
        late: sum('late'),
        excused: sum('excused'),
        absent: sum('absent'),
        visitors: sum('visitors'),
        firstTimeVisitors: sum('firstTimeVisitors'),
        returningVisitors: sum('returningVisitors'),
        average: done.length ? Math.round((sum('present') / done.length) * 10) / 10 : 0,
        rate: expected ? Math.round((sum('present') / expected) * 1000) / 10 : null,
      },
      trend,
      sessions: rows,
      lateMembers: lateRows.map((r) => ({ membershipId: String(r._id), name: lateNames.get(String(r._id))?.name ?? 'Member', times: r.times, averageMinutes: Math.round(r.minutes / Math.max(1, r.times)) })),
    };
  }

  /** One member's attendance history. */
  async memberHistory(organizationId: string, userId: string, membershipId: string, q: Lean) {
    const { org, settings, scope, tz } = await this.ctx(organizationId, userId, P.ViewAttendance);
    const mid = this.c.s.oid(membershipId, 'member');
    const names = await this.c.memberNames(org._id, [mid]);
    if (!names.has(String(mid))) throw new NotFoundException('Member not found.');
    const today = localYmd(new Date(), tz);
    const to = isYmd(q?.to) ? String(q.to) : today;
    const from = isYmd(q?.from) ? String(q.from) : addDays(to, -89);
    const sessions = (await this.sessionsBetween(org, scope, settings, from, to, { publishedOnly: false })).filter((s) => s.occ.status !== 'cancelled' && new Date(s.occ.startsAt) <= new Date());
    const evIds = sessions.filter((s) => s.occ.churchEventId).map((s) => s.occ.churchEventId);
    const entries = evIds.length ? ((await this.c.attendanceModel().find({ eventId: { $in: evIds }, memberId: mid }).lean().exec()) as Lean[]) : [];
    const Membership = this.c.s.model('Membership');
    const m = Membership ? ((await Membership.findById(mid).select('branchId departmentIds groupIds').lean().exec()) as Lean | null) : null;
    const items = sessions
      .filter((s) => (m ? this.c.isEligible(m, s.svc) : true) || entries.some((e) => String(e.eventId) === String(s.occ.churchEventId)))
      .map((s) => {
        const ci = entries.find((e) => String(e.eventId) === String(s.occ.churchEventId) && e.kind === 'check_in');
        const ab = entries.find((e) => String(e.eventId) === String(s.occ.churchEventId) && e.kind === 'absence_report');
        const tracksLate = Boolean(s.svc.attendance?.lateTracking);
        const status = ci ? (ci.flagged ? 'pending_review' : tracksLate && Number(ci.lateMinutes) > 0 ? 'late' : 'present') : ab ? (ab.excused === false ? 'absent' : 'excused') : s.win.state === 'closed' ? 'absent' : 'not_yet';
        return { occurrenceId: String(s.occ._id), name: s.occ.name, date: s.occ.date, status, arrivalLocal: ci ? localHhmm(new Date(ci.occurredAt), String(s.occ.timeZone || tz)) : '', lateMinutes: ci && tracksLate ? Number(ci.lateMinutes ?? 0) : 0, method: ci?.method ?? null };
      })
      .reverse();
    const count = (st: string) => items.filter((i) => i.status === st).length;
    return { name: names.get(String(mid))!.name, from, to, items, totals: { present: count('present') + count('late'), late: count('late'), excused: count('excused'), absent: count('absent'), sessions: items.length } };
  }

  async exportReport(organizationId: string, userId: string, q: Lean) {
    await this.c.s.require(organizationId, userId, P.ExportAttendanceReports);
    const data = await this.reports(organizationId, userId, q);
    const org = await this.c.s.organization(organizationId);
    const kind = ['sessions', 'trend', 'late'].includes(q?.kind) ? q.kind : 'sessions';
    let header: string[];
    let rows: (string | number | null)[][];
    if (kind === 'trend') {
      header = ['Period', 'Sessions', 'Present', 'Late', 'Excused', 'Absent', 'Visitors', 'First-time visitors', 'Attendance rate %'];
      rows = data.trend.map((b) => [b.key, b.sessions, b.present, b.late, b.excused, b.absent, b.visitors, b.firstTimeVisitors, b.rate]);
    } else if (kind === 'late') {
      header = ['Member', 'Late arrivals', 'Average minutes late'];
      rows = data.lateMembers.map((m) => [m.name, m.times, m.averageMinutes]);
    } else {
      header = ['Date', 'Session', 'Status', 'Expected', 'Present', 'On time', 'Late', 'Excused', 'Absent', 'Visitors', 'First-time visitors', 'Total', 'Rate %'];
      rows = data.sessions.map((r) => [r.date, r.name, r.status, r.stats.expected, r.stats.present, r.stats.onTime, r.stats.late, r.stats.excused, r.stats.absent, r.stats.visitors, r.stats.firstTimeVisitors, r.stats.total, r.stats.rate]);
    }
    const slug = String(org.name ?? 'organization').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'organization';
    const format = q?.format === 'pdf' ? 'pdf' : 'csv';
    const filename = `${slug}-attendance-${kind}-${data.from}-to-${data.to}.${format}`;
    await this.c.s.audit(org._id, userId, { action: 'checkin.report_exported', targetType: 'attendance_report', targetLabel: filename, details: `${rows.length} rows` });
    if (format === 'pdf') return { filename, contentType: 'application/pdf', body: await reportPdf(String(org.name ?? ''), data, header, rows) };
    return { filename, contentType: 'text/csv; charset=utf-8', body: buildCsv(header, rows as any) };
  }

  /* ============================================================ settings */

  async getSettings(organizationId: string, userId: string) {
    const { settings } = await this.ctx(organizationId, userId, P.ViewCheckin);
    return settings;
  }

  async updateSettings(organizationId: string, userId: string, body: Lean) {
    const { org, settings } = await this.ctx(organizationId, userId, P.ManageCheckinSettings);
    const b = body ?? {};
    const next: Lean = { ...settings, ...b, notify: { ...settings.notify, ...(b.notify ?? {}) }, location: { ...settings.location, ...(b.location ?? {}) } };
    if (b.verification !== undefined && !(VERIFICATION_MODES as readonly string[]).includes(b.verification)) throw new BadRequestException('Unknown verification mode.');
    const lat = next.location.lat === '' || next.location.lat === null ? null : Number(next.location.lat);
    const lng = next.location.lng === '' || next.location.lng === null ? null : Number(next.location.lng);
    if ((lat !== null && (!Number.isFinite(lat) || lat < -90 || lat > 90)) || (lng !== null && (!Number.isFinite(lng) || lng < -180 || lng > 180)) || (lat === null) !== (lng === null)) throw new BadRequestException('Enter a valid latitude and longitude for the check-in area.');
    if (next.verification === 'location' && lat === null) throw new BadRequestException('Set the check-in area (latitude and longitude) to use location verification.');
    next.location = { ...next.location, lat, lng };
    for (const k of Object.keys(next.notify)) next.notify[k] = Boolean(next.notify[k]);
    for (const k of ['enabled', 'selfService', 'emailVerification']) next[k] = Boolean(next[k]);
    next.defaultDisplay = cleanDisplay(settings.defaultDisplay, b.defaultDisplay ?? {}, (u) => this.c.s.ownImage(String(org._id), u));
    const clean = checkinDefaults(next);
    clean.location = { ...clean.location, lat, lng };
    const before = settings;
    await this.c.settingsModel.updateOne({ organizationId: org._id }, { $set: { ...clean, updatedBy: new Types.ObjectId(userId) } }, { upsert: true }).exec();
    const changed = Object.keys(clean).filter((k) => JSON.stringify(clean[k]) !== JSON.stringify(before[k]));
    await this.c.s.audit(org._id, userId, { action: 'checkin.settings_updated', targetType: 'checkin_settings', details: changed.join(', ') });
    if (changed.some((k) => ['enabled', 'defaultDisplay', 'qrRotationSeconds', 'closingSoonMinutes'].includes(k))) {
      this.push((await this.c.displayModel.find({ organizationId: org._id, status: { $ne: 'revoked' } }).select('_id').lean().exec()) as Lean[]);
    }
    return this.c.settings(org._id);
  }

  /** Colors with poor contrast (shown as a warning in the studio). */
  contrastWarnings(s: Lean): string[] {
    const w: string[] = [];
    if (contrast(s.textColor, s.backgroundColor) < 4.5) w.push('text');
    if (contrast(s.secondaryColor, s.primaryColor) < 3) w.push('accent');
    return w;
  }

  /* ============================================================ timers */

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => {
      void this.tick().catch(() => undefined);
    }, 60_000);
    this.timer.unref?.();
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async tick(now = new Date()) {
    await this.offlineScreens(now);
    await this.windowNotifications(now);
  }

  /** "Screen disconnected" once per outage (a screen that was seen in the last day, not for 3 minutes). */
  async offlineScreens(now = new Date()): Promise<number> {
    const rows = (await this.c.displayModel
      .find({ status: 'active', offlineNotifiedAt: null, lastSeenAt: { $lt: new Date(now.getTime() - 3 * 60000), $gt: new Date(now.getTime() - 86400000) } })
      .limit(200)
      .lean()
      .exec()) as Lean[];
    let n = 0;
    for (const d of rows) {
      if (this.live.connected(String(d._id)) > 0) continue;
      const claimed = await this.c.displayModel.updateOne({ _id: d._id, offlineNotifiedAt: null }, { $set: { offlineNotifiedAt: now } }).exec();
      if (!claimed.modifiedCount) continue;
      const settings = await this.c.settings(d.organizationId);
      if (!settings.notify.displayOffline) continue;
      const org = (await this.c.s.model('Organization')?.findById(d.organizationId).select('name createdByUserId').lean().exec()) as Lean | null;
      if (!org) continue;
      await this.c.s.notify(await this.c.staffWith(org, P.ManageCheckinDisplays), {
        title: 'Check-in screen disconnected',
        message: `“${d.name}” has not been connected since ${localHhmm(new Date(d.lastSeenAt), await this.c.s.timeZone(org._id))}.`,
        link: `/organizations/${String(org._id)}/admin/smart-check-in/displays`,
        entityId: String(d._id),
        entityType: 'checkin_display',
      });
      n++;
    }
    return n;
  }

  /** "Attendance is open" / "closing soon" to expected members (once per session, when turned on). */
  async windowNotifications(now = new Date()): Promise<number> {
    const rows = (await this.c.occurrences
      .find({ startsAt: { $gt: new Date(now.getTime() - 36 * 3600_000), $lt: new Date(now.getTime() + 12 * 3600_000) }, status: { $in: ['scheduled', 'rescheduled'] }, $or: [{ checkinOpenNotifiedAt: null }, { checkinClosingNotifiedAt: null }] })
      .limit(300)
      .lean()
      .exec()) as Lean[];
    let n = 0;
    for (const occ of rows) {
      const svc = (await this.c.services.findById(occ.serviceId).lean().exec()) as Lean | null;
      if (!svc || svc.publication?.status !== 'published' || svc.attendance?.enabled === false || svc.attendance?.members === false) {
        await this.c.occurrences.updateOne({ _id: occ._id }, { $set: { checkinOpenNotifiedAt: now, checkinClosingNotifiedAt: now } }).exec();
        continue;
      }
      const settings = await this.c.settings(occ.organizationId);
      const s: Session = { occ, svc, win: this.c.windowOf(occ, svc, settings, now) };
      if (s.win.state === 'upcoming') continue;
      const org = (await this.c.s.model('Organization')?.findById(occ.organizationId).select('name createdByUserId').lean().exec()) as Lean | null;
      if (!org) continue;
      if (!occ.checkinOpenNotifiedAt) {
        const claimed = await this.c.occurrences.updateOne({ _id: occ._id, checkinOpenNotifiedAt: null }, { $set: { checkinOpenNotifiedAt: now } }).exec();
        if (claimed.modifiedCount && s.win.state === 'open' && settings.notify.attendanceOpen) n += await this.notifyExpected(org, s, 'open');
      }
      if (!occ.checkinClosingNotifiedAt && (s.win.state === 'closing_soon' || s.win.state === 'closed' || s.win.state === 'cancelled')) {
        const claimed = await this.c.occurrences.updateOne({ _id: occ._id, checkinClosingNotifiedAt: null }, { $set: { checkinClosingNotifiedAt: now } }).exec();
        if (claimed.modifiedCount && s.win.state === 'closing_soon' && settings.notify.attendanceClosing) n += await this.notifyExpected(org, s, 'closing');
      }
    }
    return n;
  }

  private async notifyExpected(org: Lean, s: Session, kind: 'open' | 'closing'): Promise<number> {
    const Membership = this.c.s.model('Membership');
    if (!Membership) return 0;
    const members = (await Membership.find(this.c.expectedFilter(org._id, s.svc)).select('_id userId').limit(2000).lean().exec()) as Lean[];
    let targets = members;
    if (kind === 'closing') {
      const done = new Set((await this.c.entriesOf(s.occ)).map((e) => String(e.memberId)));
      targets = members.filter((m) => !done.has(String(m._id)));
    }
    const name = String(s.occ.name || s.svc.name);
    await this.c.s.notify(
      targets.map((m) => String(m.userId)),
      kind === 'open'
        ? { title: 'Attendance is open', message: `You can check in to ${name} now.`, link: `/organizations/${String(org._id)}/my-attendance`, entityId: String(s.occ._id), entityType: 'service_occurrence' }
        : { title: 'Attendance closes soon', message: `Check-in to ${name} closes in ${s.win.minutes ?? ''} min.`, link: `/organizations/${String(org._id)}/my-attendance`, entityId: String(s.occ._id), entityType: 'service_occurrence' },
    );
    return targets.length;
  }
}

async function reportPdf(orgName: string, data: Lean, header: string[], rows: unknown[][]): Promise<Buffer> {
  const PDFDocument = (await import('pdfkit')).default as any;
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36 });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
  doc.fontSize(16).text(`${orgName} — Attendance report`);
  doc.fontSize(10).fillColor('#555').text(`${data.from} to ${data.to} · ${data.timeZone}`);
  const t = data.totals;
  doc.moveDown(0.5).fillColor('#000').text(`Sessions: ${t.sessions}   Present: ${t.present}   Late: ${t.late}   Excused: ${t.excused}   Absent: ${t.absent}   Visitors: ${t.visitors} (first time: ${t.firstTimeVisitors})   Average: ${t.average}   Rate: ${t.rate ?? '—'}%`);
  doc.moveDown();
  const usable = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const first = Math.min(200, usable * 0.28);
  const w = (i: number) => (header.length === 1 ? usable : i === (header[0] === 'Date' ? 1 : 0) ? first : (usable - first) / (header.length - 1));
  const drawRow = (cells: unknown[], bold = false) => {
    const y = doc.y;
    let x = doc.page.margins.left;
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8);
    cells.forEach((c, i) => {
      doc.text(c === null || c === undefined ? '—' : String(c), x, y, { width: w(i) - 4, height: 22, ellipsis: true });
      x += w(i);
    });
    doc.y = y + 16;
    if (doc.y > doc.page.height - 50) doc.addPage();
  };
  drawRow(header, true);
  for (const r of rows) drawRow(r);
  doc.end();
  return done;
}
