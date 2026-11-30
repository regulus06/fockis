jest.mock('../admin-center/admin-center.service', () => ({ AdminCenterService: class {} }));
jest.mock('../members/services/members.service', () => ({ MembersService: class {} }));
jest.mock('../../notifications/notifications.service', () => ({ NotificationsService: class {} }));
jest.mock('../attendance/services/attendance.service', () => ({ AttendanceService: class {} }));
jest.mock('../../events/registrations/registration-mailer', () => ({ RegistrationMailer: class {}, escapeHtml: (s: string) => s }));

import { BadRequestException, ForbiddenException, GoneException, NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';

import { fakeModel } from '../invitations/invitations.fake';
import { SchedulesService } from '../schedules/schedules.service';
import { ScheduleStore } from '../schedules/schedules.store';
import { CheckinPublicService } from './checkin-public.service';
import { attendanceWindow, cleanDisplay, lateness, readCheckinPass, signCheckinPass, signQr, verifyQr } from './checkin.logic';
import { CheckinRealtime } from './checkin.realtime';
import { CheckinService } from './checkin.service';
import { CheckinStore } from './checkin.store';

const rowsOf = (m: unknown): any[] => (m as { rows: any[] }).rows;
const OWNER = new Types.ObjectId().toHexString();
const MEMBER = new Types.ObjectId().toHexString();
const OTHER_MEMBER = new Types.ObjectId().toHexString();
const OCC_ID = '64b7f0c2a1b2c3d4e5f60718';

/* ================================================================ rules */

describe('lateness (whole minutes, server time)', () => {
  const start = new Date('2026-12-06T14:00:00Z');
  it('9:00 start, no grace: 9:00:59 is on time, 9:01 is 1 minute late', () => {
    expect(lateness(new Date('2026-12-06T14:00:59Z'), start, 0)).toEqual({ late: false, lateMinutes: 0 });
    expect(lateness(new Date('2026-12-06T14:01:00Z'), start, 0)).toEqual({ late: true, lateMinutes: 1 });
  });
  it('grace period: 5 minutes → 9:05 on time, 9:06 counts 6 minutes late (from the start)', () => {
    expect(lateness(new Date('2026-12-06T14:05:30Z'), start, 5).late).toBe(false);
    expect(lateness(new Date('2026-12-06T14:06:00Z'), start, 5)).toEqual({ late: true, lateMinutes: 6 });
  });
});

describe('attendance window and display states', () => {
  const w = { startsAt: new Date('2026-12-06T14:00:00Z'), endsAt: new Date('2026-12-06T16:30:00Z'), opensMinutesBefore: 30, closesMinutesAfter: 60 };
  it('upcoming → open → closing soon → closed', () => {
    expect(attendanceWindow(new Date('2026-12-06T13:00:00Z'), w)).toMatchObject({ state: 'upcoming', minutes: 30 });
    expect(attendanceWindow(new Date('2026-12-06T13:30:00Z'), w).state).toBe('open');
    expect(attendanceWindow(new Date('2026-12-06T17:25:00Z'), w, 10)).toMatchObject({ state: 'closing_soon', minutes: 5 });
    expect(attendanceWindow(new Date('2026-12-06T17:30:00Z'), w).state).toBe('closed');
  });
  it('manual open starts early, manual close ends it, cancelled wins', () => {
    expect(attendanceWindow(new Date('2026-12-06T12:00:00Z'), { ...w, override: 'open', overrideAt: new Date('2026-12-06T11:59:00Z') }).state).toBe('open');
    expect(attendanceWindow(new Date('2026-12-06T14:10:00Z'), { ...w, override: 'closed' }).state).toBe('closed');
    expect(attendanceWindow(new Date('2026-12-06T14:10:00Z'), { ...w, status: 'cancelled' }).state).toBe('cancelled');
  });
});

describe('rotating QR codes and passes', () => {
  const t0 = new Date('2026-12-06T14:00:10Z').getTime();
  it('a code works in its window and the next one only, and cannot be altered', () => {
    const { token } = signQr(OCC_ID, t0, 60);
    expect(token).toHaveLength(32);
    expect(verifyQr(token, t0, 60)).toEqual({ occurrenceId: OCC_ID });
    expect(verifyQr(token, t0 + 60_000, 60)).toEqual({ occurrenceId: OCC_ID });
    expect(verifyQr(token, t0 + 120_000, 60)).toEqual({ error: 'expired' });
    const tampered = (token[0] === 'A' ? 'B' : 'A') + token.slice(1);
    expect(verifyQr(tampered, t0, 60)).toEqual({ error: 'invalid' });
    expect(verifyQr('not-a-token', t0, 60)).toEqual({ error: 'invalid' });
  });
  it('a check-in pass expires', () => {
    const pass = signCheckinPass(OCC_ID, 5, t0);
    expect(readCheckinPass(pass, t0 + 4 * 60000)).toMatchObject({ o: OCC_ID });
    expect(readCheckinPass(pass, t0 + 6 * 60000)).toBeNull();
    for (let i = 0; i < pass.length; i += 7) {
      if (pass[i] === '.') continue;
      const altered = pass.slice(0, i) + (pass[i] === 'A' ? 'B' : 'A') + pass.slice(i + 1);
      expect(readCheckinPass(altered, t0)).toBeNull();
    }
  });
});

describe('display settings', () => {
  it('modes apply their QR size, background is hidden outside standard, values are clamped', () => {
    const ld = cleanDisplay(null, { mode: 'long_distance' }, (u) => u);
    expect(ld).toMatchObject({ mode: 'long_distance', qrSize: 70, showBackground: false });
    expect(cleanDisplay(ld, { mode: 'maximum' }, (u) => u).qrSize).toBe(90);
    expect(cleanDisplay(null, { qrSize: 5 }, (u) => u).qrSize).toBe(25);
    expect(cleanDisplay(null, { qrSize: 300, primaryColor: 'red' }, (u) => u)).toMatchObject({ qrSize: 90, primaryColor: '#0b2a6b' });
  });
});

/* ============================================================ services */

function setup() {
  const orgId = new Types.ObjectId();
  const dept = new Types.ObjectId();
  const models: Record<string, any> = {
    Organization: fakeModel(),
    Branch: fakeModel(),
    Membership: fakeModel(),
    OrganizationPreferences: fakeModel(),
    ChurchEvent: fakeModel(),
    AttendanceEntry: fakeModel([['eventId', 'memberId', 'kind']]),
    VisitorVisit: fakeModel(),
    OrganizationVisit: fakeModel(),
    Invitation: fakeModel(),
    Department: fakeModel(),
    User: fakeModel(),
  };
  models.Organization.rows.push({ _id: orgId, name: 'Grace Community', organizationType: 'church', status: 'active', createdByUserId: new Types.ObjectId(OWNER) });
  models.Department.rows.push({ _id: dept, organizationId: orgId, name: 'Choir' });
  const memberMs = new Types.ObjectId();
  const otherMs = new Types.ObjectId();
  models.Membership.rows.push(
    { _id: memberMs, organizationId: orgId, userId: new Types.ObjectId(MEMBER), status: 'active', role: 'member', permissions: [], departmentIds: [], groupIds: [], profile: { displayName: 'Jean Baptiste' } },
    { _id: otherMs, organizationId: orgId, userId: new Types.ObjectId(OTHER_MEMBER), status: 'active', role: 'member', permissions: [], departmentIds: [dept], groupIds: [], profile: { displayName: 'Marie Claire' } },
  );
  models.User.rows.push({ _id: new Types.ObjectId(MEMBER), firstName: 'Jean', email: 'jean@example.org' }, { _id: new Types.ObjectId(OTHER_MEMBER), firstName: 'Marie', email: 'marie@example.org' });
  const perms: Record<string, 'all' | string[]> = { [OWNER]: 'all', [MEMBER]: [], [OTHER_MEMBER]: [] };
  const allowed = (u: string, p: string) => perms[u] === 'all' || (Array.isArray(perms[u]) && perms[u].includes(p));
  const members = {
    hasPermission: async (_o: string, u: string, p: string) => allowed(u, p),
    requirePermission: async (_o: string, u: string, p: string) => {
      if (!allowed(u, p)) throw new ForbiddenException('No permission.');
      return {};
    },
  };
  const notified: any[] = [];
  const audits: any[] = [];
  const mails: any[] = [];
  const store = new ScheduleStore(
    fakeModel([['organizationId', 'branchId']]),
    fakeModel(),
    fakeModel([['serviceId', 'date']]),
    fakeModel(),
    fakeModel(),
    { models } as any,
    members as any,
    { create: async (n: any) => notified.push(n) } as any,
    { audit: async (_o: string, _a: string, e: any) => audits.push(e) } as any,
    { send: async (m: any) => (mails.push(m), true) } as any,
  );
  const schedules = new SchedulesService(store, {} as any, { emit: () => undefined } as any);
  const c = new CheckinStore(fakeModel(), fakeModel([['tokenHash']]), fakeModel([['tokenHash']]), fakeModel(), fakeModel(), store, schedules);
  const live = new CheckinRealtime();
  const admin = new CheckinService(c, live);
  const pub = new CheckinPublicService(c, live);
  return { orgId, dept, memberMs, otherMs, models, store, schedules, c, admin, pub, live, notified, audits, mails };
}

const service = (over: Record<string, any> = {}) => ({
  name: 'Sunday Worship Service',
  type: 'worship',
  schedule: { startDate: '2026-11-01', startTime: '09:00', endTime: '11:30', timeZone: 'America/New_York', recurrence: { type: 'weekly', weekdays: [0] } },
  participation: 'in_person',
  attendance: { lateTracking: true, graceMinutes: 0 },
  publish: 'now',
  ...over,
});

const tokenOf = (path: string) => path.split('/').pop() as string;
const at = (iso: string) => jest.setSystemTime(new Date(iso));

beforeEach(() => {
  jest.useFakeTimers({ now: new Date('2026-12-06T13:00:00Z'), doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
});
afterEach(() => jest.useRealTimers());

async function withScreen(over: Record<string, any> = {}) {
  const t = setup();
  const created = await t.schedules.createService(String(t.orgId), OWNER, service(over));
  const svcId = (created as any).id ?? String(rowsOf(t.store.serviceModel)[0]._id);
  const d = await t.admin.createDisplay(String(t.orgId), OWNER, { name: 'Main entrance TV', serviceId: svcId });
  return { ...t, svcId, display: d, token: tokenOf(d.path!) };
}

describe('presentation screen', () => {
  it('shows the next session without a QR code before attendance opens, then a QR code (no names) once open', async () => {
    const t = await withScreen();
    const before = await t.pub.displayState(t.token, { userId: null });
    expect(before.state).toBe('upcoming');
    expect(before.qr).toBeNull();
    expect(before.session?.date).toBe('2026-12-06');
    at('2026-12-06T13:40:00Z');
    const open: any = await t.pub.displayState(t.token, { userId: null });
    expect(open.state).toBe('open');
    expect(open.qr.path).toMatch(/^\/check-in\/[A-Za-z0-9_-]{32}$/);
    expect(JSON.stringify(open)).not.toMatch(/Jean|jean@/);
    expect(open.organization.name).toBe('Grace Community');
  });

  it('a regenerated, revoked or disabled screen link stops working', async () => {
    const t = await withScreen();
    const regenerated = await t.admin.displayAction(String(t.orgId), OWNER, t.display.id, 'regenerate');
    await expect(t.pub.displayState(t.token, { userId: null })).rejects.toBeInstanceOf(NotFoundException);
    const fresh = tokenOf(regenerated.path!);
    await t.admin.displayAction(String(t.orgId), OWNER, t.display.id, 'disable');
    expect((await t.pub.displayState(fresh, { userId: null })).state).toBe('disabled');
    await t.admin.displayAction(String(t.orgId), OWNER, t.display.id, 'revoke');
    await expect(t.pub.displayState(fresh, { userId: null })).rejects.toBeInstanceOf(NotFoundException);
  });

  it('remote control changes are validated and bump the version; members cannot manage screens', async () => {
    const t = await withScreen();
    const u = await t.admin.updateDisplay(String(t.orgId), OWNER, t.display.id, { settings: { mode: 'long_distance' } });
    expect(u.settings).toMatchObject({ mode: 'long_distance', qrSize: 70, showBackground: false });
    expect(u.version).toBe(2);
    await expect(t.admin.displays(String(t.orgId), MEMBER)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(t.admin.updateDisplay(String(t.orgId), MEMBER, t.display.id, { settings: { qrSize: 50 } })).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('scan and submit presence', () => {
  async function scanned(t: Awaited<ReturnType<typeof withScreen>>, userId: string | null) {
    at('2026-12-06T14:05:00Z');
    const st: any = await t.pub.displayState(t.token, { userId: null });
    return (await t.pub.scan(tokenOf(st.qr.path), { userId })) as any;
  }

  it('a signed-in member is welcomed by first name and recorded once, 5 minutes late', async () => {
    const t = await withScreen();
    const s = await scanned(t, MEMBER);
    expect(s.status).toBe('open');
    expect(s.member).toMatchObject({ firstName: 'Jean', alreadyCheckedIn: false, eligible: true });
    expect(s.visitorPath).toContain('/connect?occurrence=');
    const r = await t.pub.submit({ pass: s.pass }, { userId: MEMBER });
    expect(r).toMatchObject({ status: 'recorded', firstName: 'Jean', late: true, lateMinutes: 5 });
    const again = await t.pub.submit({ pass: s.pass }, { userId: MEMBER });
    expect(again.status).toBe('already');
    const entries = rowsOf(t.models.AttendanceEntry).filter((e) => e.kind === 'check_in');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ lateMinutes: 5, method: 'qr', flagged: false });
    const st: any = await t.pub.displayState(t.token, { userId: null });
    expect(st.counts.members).toBe(1);
  });

  it('nobody is checked in without identification, and an expired pass is refused', async () => {
    const t = await withScreen();
    const s = await scanned(t, null);
    expect(s.member).toBeNull();
    await expect(t.pub.submit({ pass: s.pass }, { userId: null })).rejects.toBeInstanceOf(ForbiddenException);
    at('2026-12-06T14:40:00Z');
    await expect(t.pub.submit({ pass: s.pass }, { userId: MEMBER })).rejects.toBeInstanceOf(GoneException);
  });

  it('email code: same answer for unknown emails; a valid code identifies the member and can trust the device', async () => {
    const t = await withScreen();
    const s = await scanned(t, null);
    const unknown = await t.pub.requestCode({ pass: s.pass, email: 'nobody@example.org' });
    const known = await t.pub.requestCode({ pass: s.pass, email: 'Jean@Example.org' });
    expect(unknown).toEqual(known);
    expect(t.mails).toHaveLength(1);
    expect(rowsOf(t.c.otpModel)[0].codeHash).not.toMatch(/^\d{6}$/); // only a hash is stored
    const code = /is (\d{6})\./.exec(t.mails[0].text)![1];
    await expect(t.pub.verifyCode({ pass: s.pass, email: 'jean@example.org', code: code === '111111' ? '222222' : '111111' }, { userId: null })).rejects.toBeInstanceOf(BadRequestException);
    const v: any = await t.pub.verifyCode({ pass: s.pass, email: 'jean@example.org', code, trust: true }, { userId: null, userAgent: 'Mozilla/5.0 (iPhone)' });
    expect(v.firstName).toBe('Jean');
    expect(rowsOf(t.c.deviceModel)[0].tokenHash).not.toBe(v.deviceToken);
    await expect(t.pub.verifyCode({ pass: s.pass, email: 'jean@example.org', code }, { userId: null })).rejects.toBeInstanceOf(BadRequestException); // single use
    const r = await t.pub.submit({ pass: s.pass }, { userId: null, deviceToken: v.deviceToken });
    expect(r.status).toBe('recorded');
  });

  it('eligibility: a session for a ministry refuses other members', async () => {
    const t = setup();
    await t.schedules.createService(String(t.orgId), OWNER, service({ departmentId: String(t.dept), attendance: { eligible: 'department' } }));
    const d = await t.admin.createDisplay(String(t.orgId), OWNER, { name: 'Choir room' });
    at('2026-12-06T14:05:00Z');
    const st: any = await t.pub.displayState(tokenOf(d.path!), { userId: null });
    const s: any = await t.pub.scan(tokenOf(st.qr.path), { userId: MEMBER });
    expect(s.member.eligible).toBe(false);
    await expect(t.pub.submit({ pass: s.pass }, { userId: MEMBER })).rejects.toBeInstanceOf(ForbiddenException);
    expect((await t.pub.submit({ pass: s.pass }, { userId: OTHER_MEMBER })).status).toBe('recorded');
  });

  it('approval mode holds check-ins for review; confirming counts them', async () => {
    const t = await withScreen();
    await t.admin.updateSettings(String(t.orgId), OWNER, { verification: 'approval' });
    const s = await scanned(t, MEMBER);
    expect((await t.pub.submit({ pass: s.pass }, { userId: MEMBER })).status).toBe('pending_review');
    const occId = s.session.id;
    let live: any = await t.admin.liveView(String(t.orgId), OWNER, occId);
    expect(live.stats).toMatchObject({ present: 0, pendingReview: 1 });
    const list: any = await t.admin.corrections(String(t.orgId), OWNER, {});
    await t.admin.reviewFlagged(String(t.orgId), OWNER, list.flagged[0].entryId, { decision: 'approve' });
    live = await t.admin.liveView(String(t.orgId), OWNER, occId);
    expect(live.stats).toMatchObject({ present: 1, pendingReview: 0 });
  });
});

describe('manual attendance and corrections', () => {
  it('needs a reason, stores arrival and lateness apart, and audits every change', async () => {
    const t = await withScreen();
    at('2026-12-06T15:00:00Z');
    const occ = rowsOf(t.store.occurrenceModel).find((o) => o.date === '2026-12-06');
    const id = String(occ._id);
    await expect(t.admin.manual(String(t.orgId), OWNER, id, { memberId: String(t.memberMs), status: 'late', arrivalTime: '09:07' })).rejects.toBeInstanceOf(BadRequestException);
    await t.admin.manual(String(t.orgId), OWNER, id, { memberId: String(t.memberMs), status: 'late', arrivalTime: '09:07', reason: 'Signed the paper sheet' });
    const e = rowsOf(t.models.AttendanceEntry).find((x) => x.kind === 'check_in');
    expect(e.occurredAt.toISOString()).toBe('2026-12-06T14:07:00.000Z');
    expect(e.lateMinutes).toBe(7);
    await t.admin.manual(String(t.orgId), OWNER, id, { memberId: String(t.memberMs), status: 'excused', reason: 'Was ill' });
    expect(rowsOf(t.models.AttendanceEntry).map((x) => x.kind)).toEqual(['absence_report']);
    expect(t.audits.filter((a) => a.action.startsWith('checkin.attendance_')).map((a) => a.details)).toEqual(['Signed the paper sheet', 'Was ill']);
    await expect(t.admin.manual(String(t.orgId), MEMBER, id, { memberId: String(t.memberMs), status: 'present', reason: 'x'.repeat(5) })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('a member asks for a correction; approving it records the presence', async () => {
    const t = await withScreen();
    at('2026-12-06T18:00:00Z');
    const occ = rowsOf(t.store.occurrenceModel).find((o) => o.date === '2026-12-06');
    const req = await t.pub.requestCorrection(String(t.orgId), MEMBER, { occurrenceId: String(occ._id), requested: 'present', arrivalTime: '08:55', note: 'My phone battery was dead' });
    await expect(t.pub.requestCorrection(String(t.orgId), MEMBER, { occurrenceId: String(occ._id), requested: 'present', note: 'again please' })).rejects.toBeInstanceOf(BadRequestException);
    await t.admin.reviewCorrection(String(t.orgId), OWNER, req.id, { decision: 'approve' });
    const e = rowsOf(t.models.AttendanceEntry).find((x) => x.kind === 'check_in');
    expect(e).toMatchObject({ method: 'correction', lateMinutes: 0 });
    const mine: any = await t.pub.mine(String(t.orgId), MEMBER);
    expect(mine.history[0]).toMatchObject({ status: 'present', name: 'Sunday Worship Service' });
    expect(mine.corrections[0].status).toBe('approved');
    await expect(t.admin.reviewCorrection(String(t.orgId), OWNER, req.id, { decision: 'reject' })).rejects.toBeInstanceOf(BadRequestException);
  });
});
