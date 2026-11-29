/**
 * Attribution and attendance against an in-memory stand-in for the Mongoose
 * calls the service makes (no database needed).
 */

// Keep the test independent of the rest of the organization module.
jest.mock('../admin-center/admin-center.service', () => ({ AdminCenterService: class {} }));
jest.mock('../members/services/members.service', () => ({ MembersService: class {} }));
jest.mock('../../notifications/notifications.service', () => ({ NotificationsService: class {} }));

import { Types } from 'mongoose';
import { InvitationsService } from './invitations.service';

/* ---------------------------------------------------------- tiny fake store */

type Doc = Record<string, any>;
const get = (o: Doc, path: string): any => path.split('.').reduce((v, k) => (v == null ? undefined : v[k]), o);
const same = (a: any, b: any) => (a instanceof Types.ObjectId || b instanceof Types.ObjectId ? String(a) === String(b) : a instanceof Date && b instanceof Date ? a.getTime() === b.getTime() : a === b);

function matchValue(v: any, cond: any): boolean {
  if (cond && typeof cond === 'object' && !(cond instanceof Types.ObjectId) && !(cond instanceof Date) && !Array.isArray(cond)) {
    return Object.entries(cond).every(([op, c]) => {
      if (op === '$ne') return Array.isArray(v) ? !v.some((x) => same(x, c)) : !same(v ?? null, c);
      if (op === '$in') return (c as any[]).some((x) => (Array.isArray(v) ? v.some((y) => same(y, x)) : same(v, x)));
      if (op === '$gte') return v != null && v >= (c as any);
      if (op === '$lt') return v != null && v < (c as any);
      if (op === '$lte') return v != null && v <= (c as any);
      if (op === '$elemMatch') return Array.isArray(v) && v.some((x) => matches(x, c));
      throw new Error(`op ${op}`);
    });
  }
  if (cond === null) return v == null;
  return Array.isArray(v) ? v.some((x) => same(x, cond)) : same(v, cond);
}

function matches(doc: Doc, filter: Doc): boolean {
  return Object.entries(filter).every(([k, c]) => {
    if (k === '$or') return (c as Doc[]).some((f) => matches(doc, f));
    // array of sub-documents with a dotted path ("attendance.key")
    const [head, ...rest] = k.split('.');
    if (rest.length && Array.isArray(doc[head])) {
      const values = doc[head].map((x: Doc) => get(x, rest.join('.')));
      return matchValue(values, c);
    }
    return matchValue(get(doc, k), c);
  });
}

function clone<T>(v: T): T {
  if (v instanceof Types.ObjectId || v instanceof Date || v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(clone) as T;
  return Object.fromEntries(Object.entries(v as Doc).map(([k, x]) => [k, clone(x)])) as T;
}

function setPath(o: Doc, path: string, v: any) {
  const ks = path.split('.');
  let cur = o;
  ks.slice(0, -1).forEach((k) => (cur = cur[k] ??= {}));
  cur[ks[ks.length - 1]] = v;
}

function applyUpdate(doc: Doc, u: Doc) {
  for (const [k, v] of Object.entries(u.$set ?? {})) setPath(doc, k, v);
  for (const [k, v] of Object.entries(u.$push ?? {})) (doc[k] ??= []).push(v);
  for (const [k, v] of Object.entries(u.$addToSet ?? {})) {
    doc[k] ??= [];
    if (!doc[k].some((x: any) => same(x, v))) doc[k].push(v);
  }
  for (const [k, v] of Object.entries(u.$inc ?? {})) doc[k] = (doc[k] ?? 0) + (v as number);
  for (const [k, v] of Object.entries(u.$pull ?? {})) doc[k] = (doc[k] ?? []).filter((x: Doc) => !matches(x, v as Doc));
}

function query(rows: Doc[]) {
  let out = rows;
  const q: any = {
    select: () => q,
    sort: () => q,
    skip: (n: number) => ((out = out.slice(n)), q),
    limit: (n: number) => ((out = out.slice(0, n)), q),
    lean: () => q,
    exec: async () => out.map((r) => clone(r)),
    then: (res: any, rej: any) => q.exec().then(res, rej),
  };
  return q;
}

function fakeModel(unique: string[][] = []) {
  const rows: Doc[] = [];
  const m: any = {
    rows,
    find: (f: Doc = {}) => query(rows.filter((r) => matches(r, f))),
    findOne: (f: Doc = {}) => {
      const q = query(rows.filter((r) => matches(r, f)).slice(0, 1));
      const exec = q.exec;
      q.exec = async () => (await exec())[0] ?? null;
      return q;
    },
    findById: (id: any) => m.findOne({ _id: id }),
    exists: async (f: Doc) => (rows.some((r) => matches(r, f)) ? { _id: 1 } : null),
    countDocuments: async (f: Doc = {}) => rows.filter((r) => matches(r, f)).length,
    create: async (d: Doc) => {
      const doc = { _id: new Types.ObjectId(), createdAt: new Date(), ...clone(d) };
      for (const keys of unique) {
        if (rows.some((r) => keys.every((k) => same(get(r, k), get(doc, k))))) throw Object.assign(new Error('dup'), { code: 11000 });
      }
      rows.push(doc);
      return { ...doc, toObject: () => clone(doc) };
    },
    updateOne: (f: Doc, u: Doc, opts: Doc = {}) => ({
      exec: async () => {
        const doc = rows.find((r) => matches(r, f));
        if (!doc) {
          if (opts.upsert) {
            const d: Doc = { _id: new Types.ObjectId(), createdAt: new Date() };
            for (const [k, v] of Object.entries(f)) if (typeof v !== 'object' || v instanceof Types.ObjectId) setPath(d, k, v);
            applyUpdate(d, { $set: { ...(u.$setOnInsert ?? {}), ...(u.$set ?? {}) }, $push: u.$push });
            rows.push(d);
            return { modifiedCount: 0, upsertedCount: 1 };
          }
          return { modifiedCount: 0 };
        }
        applyUpdate(doc, u);
        return { modifiedCount: 1 };
      },
    }),
    updateMany: () => ({ exec: async () => ({ modifiedCount: 0 }) }),
  };
  return m;
}

/* ----------------------------------------------------------------- set-up */

const orgId = new Types.ObjectId();
const inviterUser = new Types.ObjectId();
const inviterMembership = new Types.ObjectId();

function setup() {
  const links = fakeModel([['token']]);
  const invitations = fakeModel([
    ['organizationId', 'campaignKey', 'guestKey'],
    ['organizationId', 'reference'],
  ]);
  const campaigns = fakeModel();
  const users = fakeModel();
  const memberships = fakeModel();
  const notified: string[][] = [];
  users.rows.push({ _id: inviterUser, email: 'inviter@example.com' });
  memberships.rows.push({ _id: inviterMembership, organizationId: orgId, userId: inviterUser, status: 'active', profile: { displayName: 'James Wilson' } });
  const store: any = {
    logger: { warn: () => undefined },
    linkModel: links,
    invitationModel: invitations,
    campaignModel: campaigns,
    prefsModel: fakeModel(),
    settingsModel: fakeModel(),
    model: (n: string) => ({ User: users, Membership: memberships })[n] ?? null,
    settings: async () => ({ enabled: true, memberLinksEnabled: true, notifyInviterOnRegistration: true, notifyInviterOnAttendance: true }),
    organization: async () => ({ _id: orgId, name: 'Fockis Community', status: 'active' }),
    wantsNotifications: async () => true,
    notify: async (ids: string[]) => void notified.push(ids),
    network: (ip?: string) => (ip ? `h-${ip}` : ''),
    memberCards: async () => new Map([[String(inviterMembership), { name: 'James Wilson' }]]),
    firstName: (n: string) => n.split(' ')[0],
  };
  const svc = new InvitationsService(store);
  const link = {
    _id: new Types.ObjectId(),
    organizationId: orgId,
    token: 'tok_abcdefghijklmnopqrs',
    code: 'K7M2QX9P',
    kind: 'member',
    membershipId: inviterMembership,
    userId: inviterUser,
    campaignId: null,
    target: { type: 'visitor_form' },
    revokedAt: null,
    expiresAt: null,
  };
  links.rows.push(link);
  return { svc, links, invitations, campaigns, memberships, notified, link };
}

const base = (token: string, email = 'guest@example.com') => ({
  organizationId: String(orgId),
  token,
  purpose: 'visitor_form' as const,
  guest: { email, name: 'Charles Wright', visitorId: String(new Types.ObjectId()) },
  registered: true,
});

/* ------------------------------------------------------------------ tests */

describe('attribution', () => {
  it('records a guest who registers through a member link and tells the inviter (no guest details)', async () => {
    const { svc, invitations, notified, link } = setup();
    const id = await svc.attribute(base(link.token));
    expect(id).toBeTruthy();
    const r = invitations.rows[0];
    expect(String(r.inviterMembershipId)).toBe(String(inviterMembership));
    expect(r.acceptedAt).toBeInstanceOf(Date);
    expect(r.registeredAt).toBeInstanceOf(Date);
    expect(r.stage).toBe('registered');
    expect(r.flags).toEqual([]);
    expect(notified).toEqual([[String(inviterUser)]]);
  });

  it('never creates a second record for the same guest (same email, different case)', async () => {
    const { svc, invitations, link } = setup();
    await svc.attribute(base(link.token, 'guest@example.com'));
    await svc.attribute(base(link.token, 'GUEST@example.com '));
    expect(invitations.rows).toHaveLength(1);
  });

  it('accepts the typed invitation code', async () => {
    const { svc, invitations, link } = setup();
    await svc.attribute({ ...base(''), token: null, code: link.code.toLowerCase() });
    expect(invitations.rows).toHaveLength(1);
    expect(invitations.rows[0].source).toBe('code');
  });

  it('flags self-referrals (inviter email) so they do not count', async () => {
    const { svc, invitations, link } = setup();
    await svc.attribute(base(link.token, 'inviter@example.com'));
    expect(invitations.rows[0].flags.map((f: Doc) => f.kind)).toContain('self_referral');
  });

  it('flags guests who are already members', async () => {
    const { svc, invitations, link, memberships } = setup();
    const guestUser = new Types.ObjectId();
    memberships.rows.push({ _id: new Types.ObjectId(), organizationId: orgId, userId: guestUser, status: 'active' });
    await svc.attribute({ ...base(link.token), guest: { email: 'm@example.com', userId: String(guestUser) } });
    expect(invitations.rows[0].flags.map((f: Doc) => f.kind)).toContain('existing_member');
  });

  it('ignores revoked or expired links', async () => {
    const { svc, invitations, link, links } = setup();
    links.rows[0].revokedAt = new Date();
    expect(await svc.attribute(base(link.token))).toBeNull();
    links.rows[0].revokedAt = null;
    links.rows[0].expiresAt = new Date(Date.now() - 1000);
    expect(await svc.attribute(base(link.token))).toBeNull();
    expect(invitations.rows).toHaveLength(0);
  });

  it('only a running campaign takes new activity', async () => {
    const { svc, invitations, link, links, campaigns } = setup();
    const ended = { _id: new Types.ObjectId(), status: 'active', startAt: new Date('2026-01-01'), endAt: new Date('2026-01-31'), name: 'Old' };
    campaigns.rows.push(ended);
    links.rows[0].campaignId = ended._id;
    await svc.attribute(base(link.token));
    expect(invitations.rows[0].campaignKey).toBe('none');
    const running = { _id: new Types.ObjectId(), status: 'active', startAt: new Date(Date.now() - 86_400_000), endAt: new Date(Date.now() + 86_400_000), name: 'Now' };
    campaigns.rows.push(running);
    links.rows[0].campaignId = running._id;
    await svc.attribute(base(link.token, 'other@example.com'));
    expect(String(invitations.rows[1].campaignId)).toBe(String(running._id));
  });

  it('keeps the first inviter when a guest comes through a second link', async () => {
    const { svc, invitations, link, links } = setup();
    await svc.attribute(base(link.token));
    const other = { ...link, _id: new Types.ObjectId(), token: 'tok_zzzzzzzzzzzzzzzzzzz', code: 'ZZZZZZZZ', membershipId: new Types.ObjectId(), userId: new Types.ObjectId() };
    links.rows.push(other);
    await svc.attribute(base(other.token));
    expect(invitations.rows).toHaveLength(1);
    expect(String(invitations.rows[0].inviterMembershipId)).toBe(String(inviterMembership));
    expect(invitations.rows[0].history.at(-1).note).toMatch(/first invitation kept/);
  });
});

describe('verified attendance', () => {
  it('a ticket check-in verifies attendance once, even when scanned again', async () => {
    const { svc, invitations, link } = setup();
    const regId = String(new Types.ObjectId());
    await svc.attribute({ ...base(link.token), purpose: 'event', registrationId: regId });
    await svc.onEventCheckedIn({ registrationId: regId, at: new Date() });
    await svc.onEventCheckedIn({ registrationId: regId, at: new Date() });
    const r = invitations.rows[0];
    expect(r.attendance).toHaveLength(1);
    expect(r.attendedAt).toBeInstanceOf(Date);
    expect(r.stage).toBe('attended');
  });

  it('opening a link is not attendance', async () => {
    const { svc, invitations, link } = setup();
    await svc.attribute({ ...base(link.token), registered: false });
    expect(invitations.rows[0].attendance ?? []).toHaveLength(0); // schema default in the real model
    expect(invitations.rows[0].stage).toBe('accepted');
  });
});
