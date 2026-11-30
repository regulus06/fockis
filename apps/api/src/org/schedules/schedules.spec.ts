jest.mock('../admin-center/admin-center.service', () => ({ AdminCenterService: class {} }));
jest.mock('../members/services/members.service', () => ({ MembersService: class {} }));
jest.mock('../../notifications/notifications.service', () => ({ NotificationsService: class {} }));
jest.mock('../attendance/services/attendance.service', () => ({ AttendanceService: class {} }));
jest.mock('../../events/registrations/registration-mailer', () => ({ RegistrationMailer: class {}, escapeHtml: (s: string) => s }));

import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';

import { fakeModel } from '../invitations/invitations.fake';
import { PublicScheduleService } from './schedules-public.service';
import { SchedulesService } from './schedules.service';
import { ScheduleStore } from './schedules.store';

/** Rows of a fake model (tests only). */
const rowsOf = (m: unknown): any[] => (m as { rows: any[] }).rows;

const OWNER = new Types.ObjectId().toHexString();
const BRANCH_ADMIN = new Types.ObjectId().toHexString();
const MEMBER = new Types.ObjectId().toHexString();
const STRANGER = new Types.ObjectId().toHexString();

function setup() {
  const orgId = new Types.ObjectId();
  const otherOrgId = new Types.ObjectId();
  const mainBranch = new Types.ObjectId();
  const northBranch = new Types.ObjectId();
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
    LiveEvent: fakeModel(),
    Department: fakeModel(),
    User: fakeModel(),
  };
  models.Organization.rows.push(
    { _id: orgId, name: 'Grace Community', organizationType: 'church', status: 'active', createdByUserId: new Types.ObjectId(OWNER) },
    { _id: otherOrgId, name: 'Other', organizationType: 'school', status: 'active', createdByUserId: new Types.ObjectId() },
  );
  models.Branch.rows.push(
    { _id: mainBranch, organizationId: orgId, name: 'Main Campus', isMainLocation: true, timezone: 'America/New_York', address: { line1: '1 Main St', city: 'Springfield' } },
    { _id: northBranch, organizationId: orgId, name: 'North Campus', isMainLocation: false, timezone: 'America/New_York' },
  );
  models.Membership.rows.push(
    { _id: new Types.ObjectId(), organizationId: orgId, userId: new Types.ObjectId(BRANCH_ADMIN), status: 'active', role: 'administrator', branchId: northBranch, permissions: [] },
    { _id: new Types.ObjectId(), organizationId: orgId, userId: new Types.ObjectId(MEMBER), status: 'active', role: 'member', permissions: [] },
  );
  const perms: Record<string, string[] | 'all'> = { [OWNER]: 'all', [BRANCH_ADMIN]: 'all', [MEMBER]: [] };
  const members = {
    hasPermission: async (_o: string, u: string, p: string) => perms[u] === 'all' || (Array.isArray(perms[u]) && perms[u].includes(p)),
    requirePermission: async (_o: string, u: string, p: string) => {
      if (!(perms[u] === 'all' || (Array.isArray(perms[u]) && (perms[u] as string[]).includes(p)))) throw new ForbiddenException('No permission.');
      return {};
    },
  };
  const notified: any[] = [];
  const audits: any[] = [];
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
  );
  const emitted: any[] = [];
  const recorded: any[] = [];
  const attendance = { recordAttendance: async (_o: string, dto: any) => recorded.push(dto) };
  const svc = new SchedulesService(store, attendance as any, { emit: (n: string, p: any) => emitted.push([n, p]) } as any);
  const pub = new PublicScheduleService(store);
  return { orgId, otherOrgId, mainBranch, northBranch, models, store, svc, pub, notified, audits, emitted, recorded };
}

const base = (over: Record<string, any> = {}) => ({
  name: 'Sunday Worship Service',
  type: 'worship',
  branchId: undefined,
  schedule: { startDate: '2026-11-01', startTime: '09:00', endTime: '11:30', timeZone: 'America/New_York', recurrence: { type: 'weekly', weekdays: [0] } },
  participation: 'in_person',
  ...over,
});

beforeEach(() => {
  jest.useFakeTimers({ now: new Date('2026-12-01T15:00:00Z'), doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
});
afterEach(() => jest.useRealTimers());

describe('services and occurrences', () => {
  it('creates a draft service and its occurrences once (idempotent), keeping 9:00 local time', async () => {
    const t = setup();
    const out = await t.svc.createService(String(t.orgId), OWNER, base());
    expect(out.status).toBe('draft');
    const n1 = rowsOf(t.store.occurrenceModel).length;
    expect(n1).toBeGreaterThan(10);
    const doc = rowsOf(t.store.serviceModel)[0];
    await t.store.ensureOccurrences(doc, '2026-11-30', '2027-03-01');
    await t.store.ensureOccurrences(doc, '2026-11-30', '2027-03-01');
    expect(rowsOf(t.store.occurrenceModel).length).toBe(n1);
    const dates = rowsOf(t.store.occurrenceModel).map((o: any) => o.date);
    expect(new Set(dates).size).toBe(dates.length); // no duplicate (service, date)
    const dec6 = rowsOf(t.store.occurrenceModel).find((o: any) => o.date === '2026-12-06');
    expect(dec6.startsAt.toISOString()).toBe('2026-12-06T14:00:00.000Z');
    // No history is invented before the service existed.
    expect(dates.every((d: string) => d >= '2026-11-30')).toBe(true);
  });

  it('only published, visible services reach public pages; unpublishing deletes nothing', async () => {
    const t = setup();
    const a = await t.svc.createService(String(t.orgId), OWNER, { ...base(), publish: 'now' });
    await t.svc.createService(String(t.orgId), OWNER, base({ name: 'Draft Thing' }));
    await t.svc.createService(String(t.orgId), OWNER, { ...base({ name: 'Leaders Meeting', publication: { visibility: 'private' } }), publish: 'now' });
    await t.svc.createService(String(t.orgId), OWNER, { ...base({ name: 'Members Prayer', publication: { visibility: 'members' } }), publish: 'now' });

    const guest = await t.pub.schedule(String(t.orgId), null, {});
    expect(guest.services!.map((s: any) => s.name)).toEqual(['Sunday Worship Service']);
    const member = await t.pub.schedule(String(t.orgId), MEMBER, {});
    expect(member.services!.map((s: any) => s.name).sort()).toEqual(['Members Prayer', 'Sunday Worship Service']);
    expect(JSON.stringify(guest)).not.toContain('adminNote');

    const before = rowsOf(t.store.occurrenceModel).length;
    await t.svc.serviceAction(String(t.orgId), OWNER, a.id, 'unpublish');
    expect(rowsOf(t.store.occurrenceModel).length).toBe(before);
    expect((await t.pub.schedule(String(t.orgId), null, {})).services).toEqual([]);
    await expect(t.pub.service(String(t.orgId), a.id, null, {})).rejects.toBeInstanceOf(NotFoundException);
  });

  it('members cannot manage schedules; branch administrators only manage their location', async () => {
    const t = setup();
    await expect(t.svc.createService(String(t.orgId), MEMBER, base())).rejects.toBeInstanceOf(ForbiddenException);
    await expect(t.svc.createService(String(t.orgId), BRANCH_ADMIN, base({ branchId: String(t.mainBranch) }))).rejects.toBeInstanceOf(ForbiddenException);
    const ok = await t.svc.createService(String(t.orgId), BRANCH_ADMIN, base({ branchId: String(t.northBranch) }));
    expect(ok.branchId).toBe(String(t.northBranch));
    const mine = await t.svc.listServices(String(t.orgId), BRANCH_ADMIN, {});
    expect(mine.items.length).toBe(1);
  });

  it('prevents cross-organization access', async () => {
    const t = setup();
    const a = await t.svc.createService(String(t.orgId), OWNER, base());
    t.models.Organization.rows[1].createdByUserId = new Types.ObjectId(OWNER);
    await expect(t.svc.getService(String(t.otherOrgId), OWNER, a.id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(t.pub.service(String(t.otherOrgId), a.id, null, {})).rejects.toBeInstanceOf(NotFoundException);
  });

  it('"this and future" keeps past occurrences; "this occurrence only" is preserved by series edits', async () => {
    const t = setup();
    const a = await t.svc.createService(String(t.orgId), OWNER, { ...base(), publish: 'now' });
    // A completed occurrence (history) and an individually moved one.
    const svcDoc = rowsOf(t.store.serviceModel)[0];
    rowsOf(t.store.occurrenceModel).push({ _id: new Types.ObjectId(), organizationId: t.orgId, serviceId: svcDoc._id, date: '2026-11-29', startsAt: new Date('2026-11-29T14:00:00Z'), endsAt: new Date('2026-11-29T16:30:00Z'), timeZone: 'America/New_York', status: 'scheduled', overridden: false, name: 'Sunday Worship Service' });
    const dec13 = rowsOf(t.store.occurrenceModel).find((o: any) => o.date === '2026-12-13');
    await t.svc.editOccurrence(String(t.orgId), OWNER, String(dec13._id), { action: 'reschedule', date: '2026-12-13', startTime: '10:00', endTime: '12:00' });

    // Whole series moves to 10:30 → the edited occurrence keeps 10:00, past stays 9:00.
    await t.svc.updateService(String(t.orgId), OWNER, a.id, { schedule: { startTime: '10:30', endTime: '12:00' } });
    const rows = rowsOf(t.store.occurrenceModel);
    expect(rows.find((o: any) => o.date === '2026-11-29').startsAt.toISOString()).toBe('2026-11-29T14:00:00.000Z');
    expect(rows.find((o: any) => o.date === '2026-12-13').startsAt.toISOString()).toBe('2026-12-13T15:00:00.000Z');
    expect(rows.find((o: any) => o.date === '2026-12-20').startsAt.toISOString()).toBe('2026-12-20T15:30:00.000Z');

    // From Jan 3 on: Saturdays instead → a new series; the old one ends Jan 2.
    const split = await t.svc.updateService(String(t.orgId), OWNER, a.id, { scope: 'future', fromDate: '2027-01-03', schedule: { recurrence: { type: 'weekly', weekdays: [6] } } });
    expect(split.id).not.toBe(a.id);
    expect(rowsOf(t.store.serviceModel)[0].schedule.recurrence.endDate).toBe('2027-01-02');
    expect(rows.some((o: any) => String(o.serviceId) === a.id && o.date > '2027-01-02')).toBe(false);
    expect(rows.some((o: any) => o.serviceId.toString() === split.id && o.date === '2027-01-09')).toBe(true);
    expect(rows.find((o: any) => o.date === '2026-11-29')).toBeTruthy();
  });

  it('cancelling an occurrence notifies registered members', async () => {
    const t = setup();
    const a = await t.svc.createService(String(t.orgId), OWNER, { ...base({ registration: { mode: 'optional' } }), publish: 'now' });
    const occ = rowsOf(t.store.occurrenceModel).find((o: any) => o.date === '2026-12-06');
    await t.svc.register(String(t.orgId), MEMBER, String(occ._id));
    expect(t.models.ChurchEvent.rows.length).toBe(1);
    expect(t.models.ChurchEvent.rows[0].rsvps.length).toBe(1);
    // Registering twice does not count twice.
    await t.svc.register(String(t.orgId), MEMBER, String(occ._id));
    expect(t.models.ChurchEvent.rows[0].rsvps.length).toBe(1);
    t.notified.length = 0;
    await t.svc.editOccurrence(String(t.orgId), OWNER, String(occ._id), { action: 'cancel', reason: 'Snow' });
    expect(t.notified.some((n) => n.recipientId === MEMBER && /cancelled/.test(n.message))).toBe(true);
    const pubSvc = await t.pub.service(String(t.orgId), a.id, null, { date: '2026-12-06' });
    expect(pubSvc.occurrence!.state).toBe('cancelled');
  });

  it('member QR check-in uses the existing attendance records, once per person', async () => {
    const t = setup();
    await t.svc.createService(String(t.orgId), OWNER, { ...base(), publish: 'now' });
    const occ = rowsOf(t.store.occurrenceModel).find((o: any) => o.date === '2026-12-06');
    jest.setSystemTime(new Date('2026-12-06T13:50:00Z'));
    const r1 = await t.svc.selfCheckIn(String(t.orgId), MEMBER, String(occ._id), {});
    const r2 = await t.svc.selfCheckIn(String(t.orgId), MEMBER, String(occ._id), {});
    expect(r1.already).toBe(false);
    expect(r2.already).toBe(true);
    expect(t.models.AttendanceEntry.rows.length).toBe(1);
    expect(String(t.models.AttendanceEntry.rows[0].eventId)).toBe(String(t.models.ChurchEvent.rows[0]._id));
    await expect(t.svc.selfCheckIn(String(t.orgId), STRANGER, String(occ._id), {})).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('opening hours and public status', () => {
  const week = [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, mode: day === 6 ? 'closed' : 'open', periods: day === 6 ? [] : [{ open: '08:00', close: '17:00' }] }));

  it('Hours Not Available until hours are configured; then Open Now; closures override and end', async () => {
    const t = setup();
    expect((await t.pub.schedule(String(t.orgId), null, {})).opening!.state).toBe('unavailable');
    await t.svc.saveHours(String(t.orgId), OWNER, { branchId: String(t.mainBranch), kind: 'visiting', days: week });
    const open = await t.pub.schedule(String(t.orgId), null, {});
    expect(open.opening!.state).toBe('open'); // Tue 10:00 New York
    expect(open.branch!.name).toBe('Main Campus');

    const c = await t.svc.createException(String(t.orgId), OWNER, { type: 'weather', title: 'Snow day', startDate: '2026-12-01', endDate: '2026-12-01', publicNote: 'Stay safe' });
    const closed = await t.pub.schedule(String(t.orgId), null, {});
    expect(closed.opening!.state).toBe('temporarily_closed');
    expect(closed.opening!.notices[0].title).toBe('Snow day');

    await t.svc.cancelException(String(t.orgId), OWNER, c.id);
    expect((await t.pub.schedule(String(t.orgId), null, {})).opening!.state).toBe('open');
  });

  it('service status is independent from opening hours (online service while the building is closed)', async () => {
    const t = setup();
    await t.svc.saveHours(String(t.orgId), OWNER, { kind: 'visiting', days: week });
    await t.svc.createService(String(t.orgId), OWNER, {
      ...base({ name: 'Evening Prayer', participation: 'online', online: { source: 'none' }, schedule: { startDate: '2026-12-01', startTime: '20:00', endTime: '21:00', timeZone: 'America/New_York', recurrence: { type: 'daily' } } }),
      publish: 'now',
    });
    jest.setSystemTime(new Date('2026-12-02T01:30:00Z')); // 20:30 New York
    const s = await t.pub.schedule(String(t.orgId), null, {});
    expect(s.opening!.state).toBe('closed');
    expect(s.inProgress!.map((o: any) => o.name)).toEqual(['Evening Prayer']);
  });

  it('rejects overlapping periods and unknown locations', async () => {
    const t = setup();
    await expect(t.svc.saveHours(String(t.orgId), OWNER, { kind: 'office', days: [{ day: 1, mode: 'open', periods: [{ open: '08:00', close: '12:00' }, { open: '11:00', close: '15:00' }] }] })).rejects.toThrow('overlap');
    await expect(t.svc.saveHours(String(t.orgId), OWNER, { branchId: String(new Types.ObjectId()), kind: 'office', days: [] })).rejects.toThrow('location');
  });
});

describe('visitors', () => {
  it('only published occurrences of this organization can be chosen', async () => {
    const t = setup();
    await t.svc.createService(String(t.orgId), OWNER, { ...base(), publish: 'now' });
    await t.svc.createService(String(t.orgId), OWNER, base({ name: 'Hidden draft' }));
    jest.setSystemTime(new Date('2026-12-06T12:00:00Z'));
    const today = await t.pub.choosable(String(t.orgId), null, {});
    expect(today.map((o) => o.name)).toEqual(['Sunday Worship Service']);
    const draftOcc = rowsOf(t.store.occurrenceModel).find((o: any) => o.name === 'Hidden draft');
    expect(await t.pub.resolveChoice(String(t.orgId), String(draftOcc._id), null)).toBeNull();
    expect(await t.pub.resolveChoice(String(t.otherOrgId), today[0].id, null)).toBeNull();
    expect((await t.pub.resolveChoice(String(t.orgId), today[0].id, null))!.date).toBe('2026-12-06');
  });
});
