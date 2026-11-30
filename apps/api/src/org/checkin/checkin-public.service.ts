/**
 * Smart Check-in — public side: presentation screens (reusable link, no
 * sign-in, no permissions), the shared QR code, member identification
 * (signed-in account, emailed code, trusted device), presence submission and
 * the member's own attendance ("My Attendance").
 *
 * The screen token only lets a screen show the session; it grants nothing
 * else. The QR code only carries a signed, rotating session token. Every
 * submission is validated again on the server, with server time.
 */

import { BadRequestException, ForbiddenException, GoneException, Injectable, NotFoundException } from '@nestjs/common';
import { randomInt } from 'crypto';
import { Types } from 'mongoose';

import { ChurchPermission } from '../enums/permission.enum';
import { iso, str } from '../schedules/schedules.store';
import { addDays, localYmd } from '../schedules/schedule-time';
import {
  distanceMeters,
  isOpen,
  randomToken,
  readCheckinPass,
  readMemberPass,
  sha,
  signCheckinPass,
  signMemberPass,
  signQr,
  verifyQr,
} from './checkin.logic';
import { CheckinRealtime } from './checkin.realtime';
import { type Lean } from './checkin.schemas';
import { CheckinStore, type Session } from './checkin.store';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const TOKEN_RE = /^[A-Za-z0-9_-]{40,60}$/;

export interface Client {
  userId: string | null;
  deviceToken?: string | null;
  clientId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
}

@Injectable()
export class CheckinPublicService {
  /** Per session: which members each browser checked in (one phone checking in several people is flagged). */
  private byClient = new Map<string, Map<string, Set<string>>>();
  /** Per session + connection: recent submissions (bursts are flagged, never blocked). */
  private bursts = new Map<string, number[]>();

  constructor(
    private readonly c: CheckinStore,
    private readonly live: CheckinRealtime,
  ) {}

  /* ============================================================ screens */

  async displayByToken(token: string): Promise<Lean> {
    if (!TOKEN_RE.test(String(token ?? ''))) throw new NotFoundException('This screen link is not valid.');
    const d = (await this.c.displayModel.findOne({ tokenHash: sha(token) }).lean().exec()) as Lean | null;
    if (!d || d.status === 'revoked') throw new NotFoundException('This screen link is no longer valid. Ask an administrator for a new one.');
    return d;
  }

  /** What a presentation screen shows now. */
  async displayState(token: string, client: Client, orgParam?: string) {
    const d = await this.displayByToken(token);
    if (orgParam && Types.ObjectId.isValid(orgParam) && String(d.organizationId) !== orgParam) throw new NotFoundException('This screen link is not valid.');
    const now = new Date();
    const org = await this.c.s.organization(String(d.organizationId));
    const settings = await this.c.settings(org._id);

    // Last seen (at most every 30 seconds).
    await this.c.displayModel
      .updateOne(
        { _id: d._id, $or: [{ lastSeenAt: null }, { lastSeenAt: { $lt: new Date(now.getTime() - 30000) } }] },
        { $set: { lastSeenAt: now, lastUserAgent: str(client.userAgent, 200), offlineNotifiedAt: null } },
      )
      .exec();

    const branch = d.branchId ? ((await this.c.s.model('Branch')?.findOne({ _id: d.branchId, organizationId: org._id }).select('name address').lean().exec()) as Lean | null) : null;
    const base = {
      serverTime: now.toISOString(),
      display: { id: String(d._id), name: d.name, location: d.location || '', version: Number(d.version ?? 1), status: d.status },
      organization: {
        id: String(org._id),
        name: org.name,
        logoUrl: org.logoUrl ?? null,
        coverUrl: org.bannerMediaType === 'video' ? null : (org.bannerUrl ?? null),
        location: branch?.name ?? '',
      },
      settings: this.c.displaySettingsOf(d, settings),
    };
    if (d.status === 'disabled' || !settings.enabled) return { ...base, state: 'disabled', session: null, next: [], qr: null };

    await this.c.ensureSessions(org._id);
    const { current, next } = await this.c.displaySession(d, settings, now);
    const nextOut = next.map((x) => this.c.sessionOut(x));
    if (!current) return { ...base, state: 'no_session', session: null, next: nextOut, qr: null };
    const session = this.c.sessionOut(current);
    if (!base.organization.location && session.locationName) base.organization.location = session.locationName;
    const showQr = isOpen(current.win.state) && session.qr && (session.members || session.visitors);
    let qr: Lean | null = null;
    if (showQr) {
      const signed = signQr(String(current.occ._id), now.getTime(), settings.qrRotationSeconds);
      // A code never outlives the closing time.
      const expiresAt = new Date(Math.min(signed.expiresAt.getTime(), current.win.closesAt.getTime()));
      qr = { path: `/check-in/${signed.token}`, expiresAt: expiresAt.toISOString(), rotateSeconds: settings.qrRotationSeconds };
    }
    const counts = await this.counts(current);
    return { ...base, state: current.win.state, session, next: nextOut, qr, counts };
  }

  /** Present members + visitors (numbers only — never names on a public screen). */
  private async counts(s: Session) {
    const entries = s.occ.churchEventId ? await this.c.attendanceModel().countDocuments({ eventId: s.occ.churchEventId, kind: 'check_in', flagged: { $ne: true } }) : 0;
    const Visit = this.c.s.model('VisitorVisit');
    const visitors = Visit ? await Visit.countDocuments({ organizationId: s.occ.organizationId, serviceOccurrenceId: s.occ._id }) : 0;
    return { members: Number(entries), visitors: Number(visitors) };
  }

  /* ============================================================== scan */

  private async fromPass(pass: unknown, now = new Date()) {
    const p = readCheckinPass(pass, now.getTime());
    if (!p || !Types.ObjectId.isValid(p.o)) throw new GoneException('This check-in has expired. Scan the QR code again.');
    const occ = (await this.c.occurrences.findById(p.o).select('organizationId').lean().exec()) as Lean | null;
    if (!occ) throw new NotFoundException('Session not found.');
    const org = await this.c.s.organization(String(occ.organizationId));
    const settings = await this.c.settings(org._id);
    const s = await this.c.session(org._id, p.o, settings, now);
    return { org, settings, s };
  }

  /** A QR code was scanned: validate it and say who is checking in. */
  async scan(qrToken: string, client: Client) {
    const now = new Date();
    // The rotation interval is per organization; the token says which session it is for.
    const probe = verifyQr(qrToken, now.getTime(), 600);
    if ('error' in probe) {
      if (probe.error === 'invalid') return { status: 'invalid' as const };
    }
    const occId = 'occurrenceId' in probe ? probe.occurrenceId : rawOccurrence(qrToken);
    const occ = occId ? ((await this.c.occurrences.findById(occId).select('organizationId').lean().exec()) as Lean | null) : null;
    if (!occ) return { status: 'invalid' as const };
    const org = await this.c.s.organization(String(occ.organizationId));
    const settings = await this.c.settings(org._id);
    const v = verifyQr(qrToken, now.getTime(), settings.qrRotationSeconds);
    if ('error' in v) return { status: v.error, organization: this.orgOut(org) };
    const s = await this.c.session(org._id, v.occurrenceId, settings, now);
    return this.landing(org, settings, s, client, now);
  }

  /** After signing in (the QR code has rotated meanwhile): continue with the pass. */
  async resume(pass: unknown, client: Client) {
    const { org, settings, s } = await this.fromPass(pass);
    return this.landing(org, settings, s, client, new Date(), String(pass));
  }

  private orgOut(org: Lean) {
    return { id: String(org._id), name: org.name, logoUrl: org.logoUrl ?? null };
  }

  private async landing(org: Lean, settings: Lean, s: Session, client: Client, now: Date, existingPass?: string) {
    const session = this.c.sessionOut(s);
    const out: Lean = { organization: this.orgOut(org), session };
    if (!settings.enabled) return { ...out, status: 'closed' };
    if (s.win.state === 'cancelled') return { ...out, status: 'cancelled' };
    if (s.win.state === 'upcoming') return { ...out, status: 'upcoming' };
    if (s.win.state === 'closed') return { ...out, status: 'closed' };
    // The pass lasts a few minutes but never beyond the closing time.
    const minutes = Math.max(2, Math.min(settings.passMinutes, Math.floor((s.win.closesAt.getTime() - now.getTime()) / 60000) + 1));
    const pass = existingPass ?? signCheckinPass(String(s.occ._id), minutes, now.getTime());
    const visitorPath = session.visitors
      ? `/organizations/${String(org._id)}/connect?${new URLSearchParams({ occurrence: String(s.occ._id), source: 'qr' }).toString()}`
      : null;
    const who = await this.identify(org, client, null);
    let member: Lean | null = null;
    if (who) {
      const entry = s.occ.churchEventId ? ((await this.c.attendanceModel().findOne({ eventId: s.occ.churchEventId, memberId: who.m._id, kind: 'check_in' }).select('occurredAt lateMinutes flagged').lean().exec()) as Lean | null) : null;
      member = {
        firstName: await this.c.firstName(who.m.userId, who.m),
        via: who.via,
        eligible: this.c.isEligible(who.m, s.svc),
        alreadyCheckedIn: Boolean(entry),
        checkedInAt: iso(entry?.occurredAt),
        pendingReview: Boolean(entry?.flagged),
      };
    }
    return {
      ...out,
      status: 'open',
      pass,
      passExpiresAt: new Date(Math.min(now.getTime() + minutes * 60000, s.win.closesAt.getTime())).toISOString(),
      membersAllowed: session.members,
      visitorPath,
      signedIn: Boolean(client.userId),
      member,
      emailCode: settings.emailVerification,
      locationRequested: settings.verification === 'location' && settings.location.lat !== null,
    };
  }

  /**
   * Who is checking in: the signed-in account, then a member pass from an
   * emailed code, then a trusted device. Always an active member of this
   * organization — never someone found by a typed name, email or number.
   */
  private async identify(org: Lean, client: Client, memberPass: unknown): Promise<{ m: Lean; via: 'account' | 'code' | 'device'; deviceId?: Types.ObjectId } | null> {
    if (client.userId) {
      const m = await this.c.activeMembership(org._id, client.userId);
      if (m) return { m, via: 'account' };
    }
    const mp = readMemberPass(memberPass);
    if (mp && mp.g === String(org._id)) {
      const m = await this.c.activeMembership(org._id, mp.u);
      if (m) return { m, via: 'code' };
    }
    const dt = String(client.deviceToken ?? '');
    if (TOKEN_RE.test(dt)) {
      const dev = (await this.c.deviceModel.findOne({ tokenHash: sha(dt), organizationId: org._id, revokedAt: null, expiresAt: { $gt: new Date() } }).lean().exec()) as Lean | null;
      if (dev) {
        const m = await this.c.activeMembership(org._id, String(dev.userId));
        if (m && String(m._id) === String(dev.membershipId)) return { m, via: 'device', deviceId: dev._id };
      }
    }
    return null;
  }

  /* ========================================================= email code */

  /**
   * Sends a 6-digit code to the email of a member account. The answer is
   * always the same, so nobody learns whether an address belongs to a member.
   */
  async requestCode(body: Lean) {
    const { org, settings, s } = await this.fromPass(body?.pass);
    if (!settings.emailVerification) throw new BadRequestException('Sign in with your Fockis account to check in.');
    if (!isOpen(s.win.state)) throw new BadRequestException('Attendance is closed for this session.');
    const email = str(body?.email, 200).toLowerCase();
    if (!EMAIL_RE.test(email)) throw new BadRequestException('Enter a valid email address.');
    const emailHash = sha(`${String(org._id)}:${email}`);
    const recent = await this.c.otpModel.countDocuments({ organizationId: org._id, emailHash, createdAt: { $gt: new Date(Date.now() - 10 * 60000) } });
    const generic = { sent: true, message: 'If this email belongs to a member of this organization, a code was sent to it.' };
    if (Number(recent) >= 3) return generic;
    const User = this.c.s.model('User');
    const u = User ? ((await User.findOne({ email }).select('_id firstName').lean().exec()) as Lean | null) : null;
    const m = u ? await this.c.activeMembership(org._id, String(u._id)) : null;
    if (!u || !m) return generic;
    const code = String(randomInt(100000, 1000000));
    await this.c.otpModel.create({ organizationId: org._id, emailHash, codeHash: sha(`${emailHash}:${code}`), attempts: 0, usedAt: null, expiresAt: new Date(Date.now() + 10 * 60000) });
    this.c.s.email(email, `${org.name}: your check-in code`, [
      `Your code to check in to ${s.occ.name || s.svc.name} is ${code}.`,
      'It expires in 10 minutes. If you did not ask for it, ignore this email.',
    ]);
    return generic;
  }

  async verifyCode(body: Lean, client: Client) {
    const { org, settings } = await this.fromPass(body?.pass);
    const email = str(body?.email, 200).toLowerCase();
    const code = str(body?.code, 12).replace(/\s+/g, '');
    if (!EMAIL_RE.test(email) || !/^\d{6}$/.test(code)) throw new BadRequestException('Enter the 6-digit code from the email.');
    const emailHash = sha(`${String(org._id)}:${email}`);
    const otp = (await this.c.otpModel.findOne({ organizationId: org._id, emailHash, usedAt: null, expiresAt: { $gt: new Date() } }).sort({ createdAt: -1 }).lean().exec()) as Lean | null;
    if (!otp || Number(otp.attempts) >= 5) throw new BadRequestException('This code is not valid any more. Ask for a new one.');
    if (otp.codeHash !== sha(`${emailHash}:${code}`)) {
      await this.c.otpModel.updateOne({ _id: otp._id }, { $inc: { attempts: 1 } }).exec();
      throw new BadRequestException('That code is not correct.');
    }
    const used = await this.c.otpModel.updateOne({ _id: otp._id, usedAt: null }, { $set: { usedAt: new Date() } }).exec();
    if (!used.modifiedCount) throw new BadRequestException('This code was already used.');
    const User = this.c.s.model('User');
    const u = User ? ((await User.findOne({ email }).select('_id').lean().exec()) as Lean | null) : null;
    const m = u ? await this.c.activeMembership(org._id, String(u._id)) : null;
    if (!u || !m) throw new BadRequestException('This code is not valid any more. Ask for a new one.');
    const out: Lean = { memberPass: signMemberPass(String(u._id), String(org._id)), firstName: await this.c.firstName(u._id, m) };
    if (body?.trust === true) {
      const token = randomToken(32);
      await this.c.deviceModel.create({
        organizationId: org._id,
        userId: u._id,
        membershipId: m._id,
        tokenHash: sha(token),
        label: deviceLabel(client.userAgent),
        lastUsedAt: new Date(),
        revokedAt: null,
        expiresAt: new Date(Date.now() + settings.trustedDeviceDays * 86400000),
      });
      out.deviceToken = token;
    }
    return out;
  }

  /* ============================================================ submit */

  /**
   * "Submit Presence". Checks, in order: (1) the pass, (2) the session
   * belongs to the organization, (3) attendance is open now (server time),
   * (4) member attendance is on, (5) who it is, (6) an active membership,
   * (7) eligibility, (8) not already checked in, (9) lateness, (10) the
   * organization's verification policy.
   */
  async submit(body: Lean, client: Client) {
    const now = new Date();
    const { org, settings, s } = await this.fromPass(body?.pass, now); // 1, 2
    if (!settings.enabled || !isOpen(s.win.state)) throw new BadRequestException(s.win.state === 'upcoming' ? 'Attendance is not open yet.' : 'Attendance is closed for this session.'); // 3
    if (s.svc.attendance?.enabled === false || s.svc.attendance?.members === false || s.svc.attendance?.qr === false) throw new BadRequestException('Member check-in is not available for this session.'); // 4
    const who = await this.identify(org, client, body?.memberPass); // 5, 6
    if (!who) throw new ForbiddenException('Sign in or confirm your email to check in as a member.');
    if (!this.c.isEligible(who.m, s.svc)) throw new ForbiddenException('This session is for another group of members. Ask a staff member if you think this is a mistake.'); // 7
    const flags = this.policy(settings, s, who, body, client, now); // 10 (decided before recording)
    const r = await this.c.recordPresence(org, s, who.m._id, { arrival: now, method: 'qr', displayId: body?.displayId, flagged: flags.length > 0, flagReason: flags.join(' · ') }); // 8, 9
    if (who.deviceId) await this.c.deviceModel.updateOne({ _id: who.deviceId }, { $set: { lastUsedAt: now } }).exec();
    if (!r.already) await this.after(org, settings, s, who.m, r, flags);
    return this.result(s, r, await this.c.firstName(who.m.userId, who.m));
  }

  private result(s: Session, r: { already: boolean; entry: Lean; late: boolean; lateMinutes: number }, firstName: string) {
    return {
      status: r.already ? 'already' : r.entry.flagged ? 'pending_review' : 'recorded',
      firstName,
      arrival: iso(r.entry.occurredAt),
      late: Boolean(s.svc.attendance?.lateTracking) && r.late,
      lateMinutes: s.svc.attendance?.lateTracking ? r.lateMinutes : 0,
      session: { name: String(s.occ.name || s.svc.name), date: String(s.occ.date), timeZone: String(s.occ.timeZone) },
    };
  }

  /** Reasons to have an administrator review a submission (it is still recorded). */
  private policy(settings: Lean, s: Session, who: { m: Lean; via: string }, body: Lean, client: Client, now: Date): string[] {
    const flags: string[] = [];
    if (settings.verification === 'approval') flags.push('Approval required');
    if (settings.verification === 'trusted_device' && who.via === 'code') flags.push('Not signed in or on a trusted device');
    if (settings.verification === 'location' && settings.location.lat !== null && s.occ.participation !== 'online') {
      const lat = Number(body?.location?.lat);
      const lng = Number(body?.location?.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) flags.push('Location not shared');
      else if (distanceMeters({ lat, lng }, settings.location) > settings.location.radiusMeters + Math.min(500, Math.max(0, Number(body?.location?.accuracy) || 0))) flags.push('Outside the check-in area');
    }
    const occKey = String(s.occ._id);
    const cid = String(client.clientId ?? '');
    if (/^[A-Za-z0-9_-]{16,64}$/.test(cid)) {
      const per = this.byClient.get(occKey) ?? new Map<string, Set<string>>();
      const set = per.get(sha(cid)) ?? new Set<string>();
      set.add(String(who.m._id));
      per.set(sha(cid), set);
      this.byClient.set(occKey, per);
      if (set.size > 1) flags.push('Several members checked in from one phone');
    }
    if (client.ip) {
      const k = `${occKey}:${sha(client.ip)}`;
      const list = (this.bursts.get(k) ?? []).filter((t) => now.getTime() - t < 120000);
      list.push(now.getTime());
      this.bursts.set(k, list);
      if (list.length > settings.burstLimit * 4) flags.push('Unusual number of check-ins from one connection');
    }
    this.prune();
    return flags;
  }

  private prune() {
    if (this.bursts.size > 5000) this.bursts.clear();
    if (this.byClient.size > 500) this.byClient.clear();
  }

  /** Notifications, screen update. */
  private async after(org: Lean, settings: Lean, s: Session, m: Lean, r: { entry: Lean; late: boolean; lateMinutes: number }, flags: string[]) {
    const name = String(s.occ.name || s.svc.name);
    const link = `/organizations/${String(org._id)}/my-attendance`;
    if (settings.notify.memberConfirmation) {
      await this.c.s.notify([String(m.userId)], {
        title: flags.length ? 'Check-in waiting for review' : 'Presence recorded',
        message: flags.length ? `Your check-in to ${name} will be confirmed by an administrator.` : `You checked in to ${name}${s.svc.attendance?.lateTracking && r.late ? ` (${r.lateMinutes} min late)` : ''}.`,
        link,
        entityId: String(s.occ._id),
        entityType: 'service_occurrence',
      });
    }
    const adminLink = `/organizations/${String(org._id)}/admin/smart-check-in/live?session=${String(s.occ._id)}`;
    if (flags.length && settings.notify.suspicious) {
      await this.c.s.notify(await this.c.staffWith(org, ChurchPermission.ManageAttendanceCorrections), {
        title: 'Check-in to review',
        message: `A check-in to ${name} needs review: ${flags.join(', ')}.`,
        link: `/organizations/${String(org._id)}/admin/smart-check-in/corrections`,
        entityId: String(r.entry._id),
        entityType: 'attendance_entry',
      });
    }
    if (settings.notify.lateToStaff && s.svc.attendance?.lateTracking && r.late) {
      const who = (await this.c.memberNames(org._id, [m._id])).get(String(m._id))?.name ?? 'A member';
      await this.c.s.notify(await this.c.staffWith(org, ChurchPermission.ViewAttendance), {
        title: 'Late arrival',
        message: `${who} checked in to ${name} ${r.lateMinutes} min late.`,
        link: adminLink,
        entityId: String(s.occ._id),
        entityType: 'service_occurrence',
      });
    }
    const displays = await this.c.displaysFor(org._id, s.occ, s.svc);
    this.live.publish(displays.map((d) => d._id), { type: 'changed' });
  }

  /* ======================================================= My Attendance */

  async mine(organizationId: string, userId: string) {
    const org = await this.c.s.organization(organizationId);
    const m = await this.c.activeMembership(org._id, userId);
    if (!m) throw new ForbiddenException('My Attendance is for members of this organization.');
    const settings = await this.c.settings(org._id);
    const tz = await this.c.s.timeZone(org._id);
    await this.c.ensureSessions(org._id);
    const now = new Date();
    const Attendance = this.c.attendanceModel();
    const entries = (await Attendance.find({ organizationId: org._id, memberId: m._id }).sort({ occurredAt: -1 }).limit(300).lean().exec()) as Lean[];
    const occByEvent = new Map<string, Lean>();
    const evIds = [...new Set(entries.map((e) => String(e.eventId)))].map((x) => new Types.ObjectId(x));
    if (evIds.length) {
      const occs = (await this.c.occurrences.find({ organizationId: org._id, churchEventId: { $in: evIds } }).select('name date startsAt endsAt timeZone churchEventId serviceId').lean().exec()) as Lean[];
      occs.forEach((o) => occByEvent.set(String(o.churchEventId), o));
    }
    const ChurchEvent = this.c.s.model('ChurchEvent');
    const otherEvents = ChurchEvent && evIds.length ? ((await ChurchEvent.find({ _id: { $in: evIds.filter((x) => !occByEvent.has(String(x))) } }).select('title startsAt').lean().exec()) as Lean[]) : [];
    const evById = new Map(otherEvents.map((e) => [String(e._id), e]));
    const lateSvc = new Map<string, boolean>();
    const svcIds = [...new Set([...occByEvent.values()].map((o) => String(o.serviceId)))].map((x) => new Types.ObjectId(x));
    if (svcIds.length) ((await this.c.services.find({ _id: { $in: svcIds } }).select('attendance.lateTracking').lean().exec()) as Lean[]).forEach((x) => lateSvc.set(String(x._id), Boolean(x.attendance?.lateTracking)));

    const history = entries.map((e) => {
      const o = occByEvent.get(String(e.eventId));
      const ev = evById.get(String(e.eventId));
      const tracksLate = o ? lateSvc.get(String(o.serviceId)) : false;
      return {
        id: String(e._id),
        occurrenceId: o ? String(o._id) : null,
        name: String(o?.name || ev?.title || 'Event'),
        date: o ? String(o.date) : ev?.startsAt ? localYmd(new Date(ev.startsAt), tz) : '',
        startsAt: iso(o?.startsAt ?? ev?.startsAt),
        status: e.kind === 'absence_report' ? (e.excused === false ? 'absent' : 'excused') : e.flagged ? 'pending_review' : tracksLate && Number(e.lateMinutes) > 0 ? 'late' : 'present',
        arrival: e.kind === 'check_in' ? iso(e.occurredAt) : null,
        lateMinutes: tracksLate ? Number(e.lateMinutes ?? 0) : 0,
        method: e.method ?? (e.recordedById ? 'manual' : 'self_service'),
        type: e.attendanceType ?? null,
      };
    });

    // Sessions the member is expected at: this week and the next one.
    const services = ((await this.c.services.find({ ...this.c.checkinServiceFilter(org._id), 'publication.visibility': { $ne: 'private' } }).limit(200).lean().exec()) as Lean[]).filter((x) => x.attendance?.members !== false && this.c.isEligible(m, x));
    const byId = new Map(services.map((x) => [String(x._id), x]));
    const today = localYmd(now, tz);
    const occs = services.length
      ? ((await this.c.occurrences
          .find({ organizationId: org._id, serviceId: { $in: services.map((x) => x._id) }, date: { $gte: addDays(today, -30), $lte: addDays(today, 14) } })
          .sort({ startsAt: 1 })
          .limit(300)
          .lean()
          .exec()) as Lean[])
      : [];
    const mineEv = new Set(entries.filter((e) => e.kind === 'check_in').map((e) => String(e.eventId)));
    const sessions = occs.map((occ) => ({ occ, svc: byId.get(String(occ.serviceId))!, win: this.c.windowOf(occ, byId.get(String(occ.serviceId))!, settings, now) }));
    const upcoming = sessions.filter((x) => x.win.state === 'upcoming').slice(0, 10).map((x) => this.c.sessionOut(x, tz));
    const entryByEv = new Map(entries.map((e) => [`${String(e.eventId)}:${e.kind}`, e]));
    // Sessions of the last 30 days the member was expected at (to ask for a correction).
    const recent = sessions
      .filter((x) => x.win.state !== 'cancelled' && new Date(x.occ.startsAt).getTime() <= now.getTime())
      .reverse()
      .slice(0, 40)
      .map((x) => {
        const ev = x.occ.churchEventId ? String(x.occ.churchEventId) : '';
        const ci = ev ? entryByEv.get(`${ev}:check_in`) : null;
        const ab = ev ? entryByEv.get(`${ev}:absence_report`) : null;
        const tracksLate = Boolean(x.svc.attendance?.lateTracking);
        const status = ci ? (ci.flagged ? 'pending_review' : tracksLate && Number(ci.lateMinutes) > 0 ? 'late' : 'present') : ab ? (ab.excused === false ? 'absent' : 'excused') : x.win.state === 'closed' ? 'absent' : 'not_yet';
        return { occurrenceId: String(x.occ._id), name: String(x.occ.name || x.svc.name), date: String(x.occ.date), startsAt: iso(x.occ.startsAt), status };
      });
    const openNow = sessions
      .filter((x) => isOpen(x.win.state))
      .map((x) => ({ ...this.c.sessionOut(x, tz), checkedIn: Boolean(x.occ.churchEventId && mineEv.has(String(x.occ.churchEventId))), selfService: settings.selfService && (x.svc.attendance?.online !== false || x.svc.attendance?.qr !== false) }));

    const corrections = ((await this.c.correctionModel.find({ organizationId: org._id, membershipId: m._id }).sort({ createdAt: -1 }).limit(50).lean().exec()) as Lean[]).map((x) => ({
      id: String(x._id),
      occurrenceId: String(x.occurrenceId),
      requested: x.requested,
      arrivalTime: x.arrivalTime,
      note: x.note,
      status: x.status,
      reviewNote: x.reviewNote,
      createdAt: iso(x.createdAt),
      reviewedAt: iso(x.reviewedAt),
    }));
    const corrOcc = corrections.length ? ((await this.c.occurrences.find({ _id: { $in: corrections.map((x) => new Types.ObjectId(x.occurrenceId)) } }).select('name date').lean().exec()) as Lean[]) : [];
    const corrName = new Map(corrOcc.map((o) => [String(o._id), `${o.name} · ${o.date}`]));
    const devices = ((await this.c.deviceModel.find({ organizationId: org._id, membershipId: m._id, revokedAt: null, expiresAt: { $gt: now } }).sort({ lastUsedAt: -1 }).limit(20).lean().exec()) as Lean[]).map((d) => ({
      id: String(d._id),
      label: d.label || 'Device',
      lastUsedAt: iso(d.lastUsedAt),
      expiresAt: iso(d.expiresAt),
    }));
    const present = history.filter((h) => h.status === 'present' || h.status === 'late').length;
    const late = history.filter((h) => h.status === 'late').length;
    const excused = history.filter((h) => h.status === 'excused').length;
    const absent = history.filter((h) => h.status === 'absent').length;
    return {
      organization: { id: String(org._id), name: org.name, logoUrl: org.logoUrl ?? null },
      timeZone: tz,
      member: { firstName: await this.c.firstName(m.userId, m) },
      stats: { present, late, excused, absent },
      history,
      upcoming,
      openNow,
      recent,
      corrections: corrections.map((x) => ({ ...x, session: corrName.get(x.occurrenceId) ?? '' })),
      devices,
      selfService: settings.selfService,
    };
  }

  /** "Submit Presence" from My Attendance (when the organization allows it). */
  async selfSubmit(organizationId: string, userId: string, body: Lean, client: Client) {
    const now = new Date();
    const org = await this.c.s.organization(organizationId);
    const settings = await this.c.settings(org._id);
    if (!settings.enabled || !settings.selfService) throw new ForbiddenException('Scan the QR code at the entrance to check in.');
    const s = await this.c.session(org._id, body?.occurrenceId, settings, now);
    if (!isOpen(s.win.state)) throw new BadRequestException('Attendance is closed for this session.');
    if (s.svc.attendance?.enabled === false || s.svc.attendance?.members === false) throw new BadRequestException('Member check-in is not available for this session.');
    const online = body?.type === 'online';
    if (online && s.svc.attendance?.online === false) throw new BadRequestException('Online attendance is not available for this session.');
    if (!online && s.svc.attendance?.qr === false) throw new BadRequestException('Self check-in is not available for this session.');
    const m = await this.c.activeMembership(org._id, userId);
    if (!m) throw new ForbiddenException('Only members can check in here.');
    if (!this.c.isEligible(m, s.svc)) throw new ForbiddenException('This session is for another group of members.');
    const flags = online ? (settings.verification === 'approval' ? ['Approval required'] : []) : this.policy(settings, s, { m, via: 'account' }, body, client, now);
    const r = await this.c.recordPresence(org, s, m._id, { arrival: now, method: online ? 'online' : 'self_service', flagged: flags.length > 0, flagReason: flags.join(' · '), online });
    if (!r.already) await this.after(org, settings, s, m, r, flags);
    return this.result(s, r, await this.c.firstName(m.userId, m));
  }

  /** A member asks for an attendance correction. */
  async requestCorrection(organizationId: string, userId: string, body: Lean) {
    const org = await this.c.s.organization(organizationId);
    const m = await this.c.activeMembership(org._id, userId);
    if (!m) throw new ForbiddenException('Only members can ask for a correction.');
    const settings = await this.c.settings(org._id);
    const s = await this.c.session(org._id, body?.occurrenceId, settings);
    if (new Date(s.occ.startsAt).getTime() > Date.now()) throw new BadRequestException('You can ask for a correction once the session has started.');
    if (Date.now() - new Date(s.occ.startsAt).getTime() > 60 * 86400000) throw new BadRequestException('Corrections can be requested up to 60 days after a session.');
    const requested = ['present', 'late', 'excused'].includes(body?.requested) ? body.requested : null;
    if (!requested) throw new BadRequestException('Choose what should be corrected.');
    const arrivalTime = str(body?.arrivalTime, 5);
    if (arrivalTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(arrivalTime)) throw new BadRequestException('Use the time format HH:MM.');
    const note = str(body?.note, 500);
    if (note.length < 3) throw new BadRequestException('Explain briefly what happened.');
    const pending = await this.c.correctionModel.exists({ organizationId: org._id, membershipId: m._id, occurrenceId: s.occ._id, status: 'pending' });
    if (pending) throw new BadRequestException('You already have a pending request for this session.');
    const doc = await this.c.correctionModel.create({ organizationId: org._id, occurrenceId: s.occ._id, membershipId: m._id, userId: m.userId, requested, arrivalTime, note, status: 'pending', reviewNote: '', reviewedBy: null, reviewedAt: null });
    await this.c.s.audit(org._id, userId, { action: 'checkin.correction_requested', targetType: 'service_occurrence', targetId: String(s.occ._id), targetLabel: `${s.occ.name} · ${s.occ.date}`, details: requested });
    if (settings.notify.corrections) {
      await this.c.s.notify(await this.c.staffWith(org, ChurchPermission.ManageAttendanceCorrections), {
        title: 'Attendance correction requested',
        message: `A member asked to be marked ${requested} for ${s.occ.name} (${s.occ.date}).`,
        link: `/organizations/${String(org._id)}/admin/smart-check-in/corrections`,
        entityId: String((doc as any)._id),
        entityType: 'attendance_correction',
      });
    }
    return { id: String((doc as any)._id), status: 'pending' };
  }

  async cancelCorrection(organizationId: string, userId: string, id: string) {
    const org = await this.c.s.organization(organizationId);
    const m = await this.c.activeMembership(org._id, userId);
    if (!m) throw new ForbiddenException('Only members can do this.');
    const r = await this.c.correctionModel.updateOne({ _id: this.c.s.oid(id, 'request'), organizationId: org._id, membershipId: m._id, status: 'pending' }, { $set: { status: 'cancelled' } }).exec();
    if (!r.modifiedCount) throw new NotFoundException('Request not found.');
    return { cancelled: true };
  }

  async revokeDevice(organizationId: string, userId: string, id: string) {
    const org = await this.c.s.organization(organizationId);
    const m = await this.c.activeMembership(org._id, userId);
    if (!m) throw new ForbiddenException('Only members can do this.');
    const r = await this.c.deviceModel.updateOne({ _id: this.c.s.oid(id, 'device'), organizationId: org._id, membershipId: m._id, revokedAt: null }, { $set: { revokedAt: new Date() } }).exec();
    if (!r.modifiedCount) throw new NotFoundException('Device not found.');
    return { revoked: true };
  }
}

/** Occurrence id inside an (expired) QR token — used only to find the organization's rotation setting. */
function rawOccurrence(token: string): string | null {
  try {
    const raw = Buffer.from(String(token), 'base64url');
    return raw.length === 24 ? raw.subarray(0, 12).toString('hex') : null;
  } catch {
    return null;
  }
}

function deviceLabel(ua: unknown): string {
  const s = String(ua ?? '');
  const os = /iPhone|iPad/.test(s) ? 'iPhone / iPad' : /Android/.test(s) ? 'Android' : /Windows/.test(s) ? 'Windows' : /Mac OS/.test(s) ? 'Mac' : /Linux/.test(s) ? 'Linux' : 'Device';
  const br = /Edg\//.test(s) ? 'Edge' : /Chrome\//.test(s) ? 'Chrome' : /Firefox\//.test(s) ? 'Firefox' : /Safari\//.test(s) ? 'Safari' : '';
  return [os, br].filter(Boolean).join(' · ').slice(0, 120);
}
