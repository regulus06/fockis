/**
 * Public invitation page: what guests see, accept / quick registration,
 * decline, and returning-visitor codes.
 */

jest.mock('../admin-center/admin-center.service', () => ({ AdminCenterService: class {} }));
jest.mock('../members/services/members.service', () => ({ MembersService: class {} }));
jest.mock('../../notifications/notifications.service', () => ({ NotificationsService: class {} }));

import { Types } from 'mongoose';
import { issueFormToken } from '../connect/connect.service';
import { fakeModel } from './invitations.fake';
import { InvitationsService } from './invitations.service';
import { PublicInvitationService, checkVerified } from './invite-public.service';

const orgId = new Types.ObjectId();
const memberId = new Types.ObjectId();
const userId = new Types.ObjectId();
const token = 'tok_abcdefghijklmnopqrs';

function setup(opts: { orgType?: string; hideName?: boolean; event?: Record<string, unknown> | null } = {}) {
  const models: Record<string, any> = {
    Organization: fakeModel(),
    Visitor: fakeModel(),
    VisitorVisit: fakeModel(),
    Event: fakeModel(),
    Branch: fakeModel(),
    User: fakeModel(),
    Membership: fakeModel(),
  };
  models.Organization.rows.push({
    _id: orgId,
    name: 'Acme Club',
    organizationType: opts.orgType ?? 'business',
    status: 'active',
    logoUrl: '/logo.png',
    bannerUrl: '/cover.jpg',
    tagline: 'Together',
    description: 'We meet every week.',
    contact: { phone: '+1 555 0100', email: 'hello@acme.org', website: 'https://acme.org' },
    createdByUserId: new Types.ObjectId(),
  });
  models.Branch.rows.push({ _id: new Types.ObjectId(), organizationId: orgId, name: 'Main', isMainLocation: true, address: { line1: '1 Main St', city: 'Springfield', state: 'IL', country: 'US' }, serviceTimes: ['Sunday 10:00'] });
  models.Membership.rows.push({ _id: memberId, organizationId: orgId, userId, status: 'active', profile: { displayName: 'James Wilson', avatarUrl: '/james.jpg' } });
  models.User.rows.push({ _id: userId, email: 'james@example.com' });
  const eventId = new Types.ObjectId();
  if (opts.event !== null && opts.event) models.Event.rows.push({ _id: eventId, organizationId: orgId, title: 'Open Day', visibility: 'public', startDate: new Date(Date.now() + 5 * 86_400_000), endDate: new Date(Date.now() + 5 * 86_400_000 + 3_600_000), ...opts.event });
  const links = fakeModel([['token']]);
  const invitations = fakeModel([
    ['organizationId', 'campaignKey', 'guestKey'],
    ['organizationId', 'reference'],
  ]);
  const opens = fakeModel([['linkId', 'day', 'who']]);
  const mails: { to: string; text: string }[] = [];
  const notified: string[] = [];
  const store: any = {
    logger: { warn: () => undefined },
    linkModel: links,
    invitationModel: invitations,
    openModel: opens,
    campaignModel: fakeModel(),
    prefsModel: fakeModel(),
    settingsModel: fakeModel(),
    model: (n: string) => models[n] ?? null,
    settings: async () => ({ enabled: true, memberLinksEnabled: true, notifyInviterOnRegistration: true, showGuestNamesToInviters: true, whatToExpect: null, quickFields: {} }),
    organization: async () => models.Organization.rows[0],
    wantsNotifications: async () => true,
    notify: async (ids: string[], n: { title: string }) => void notified.push(n.title),
    staffUserIds: async () => ['admin'],
    network: (ip?: string) => (ip ? `h-${ip}` : ''),
    memberCards: async () => new Map([[String(memberId), { name: 'James Wilson', avatarUrl: '/james.jpg', hideName: Boolean(opts.hideName) }]]),
    firstName: (n: string) => String(n).split(' ')[0] || 'A member',
  };
  const mailer: any = { send: async (m: { to: string; text: string }) => (mails.push(m), true) };
  const inv = new InvitationsService(store, mailer);
  const otp = fakeModel();
  const svc = new PublicInvitationService(store, inv, otp, mailer);
  links.rows.push({
    _id: new Types.ObjectId(),
    organizationId: orgId,
    token,
    code: 'K7M2QX9P',
    kind: 'member',
    membershipId: memberId,
    userId,
    campaignId: null,
    target: opts.event ? { type: 'event', eventId } : { type: 'visitor_form' },
    revokedAt: null,
    expiresAt: null,
  });
  return { svc, models, links, invitations, opens, mails, notified, otp };
}

const form = () => issueFormToken(String(orgId), Date.now() - 10_000);

describe('what the guest sees', () => {
  it('shows the inviter with name and photo, the organization branding and contact, and no IDs of people', async () => {
    const { svc } = setup();
    const p = await svc.page(token, undefined);
    expect(p.inviter).toEqual({ name: 'James Wilson', photoUrl: '/james.jpg' });
    expect(p.organization).toMatchObject({ name: 'Acme Club', coverUrl: '/cover.jpg', tagline: 'Together' });
    expect(p.contact).toMatchObject({ phone: '+1 555 0100', email: 'hello@acme.org', address: '1 Main St, Springfield IL, US' });
    expect(p.contact.directions).toMatch(/^https:\/\/www\.google\.com\/maps\/search/);
    expect(p.destination).toMatchObject({ type: 'visit', hours: ['Sunday 10:00'] });
    expect(JSON.stringify(p)).not.toContain(String(memberId));
    expect(JSON.stringify(p)).not.toContain('james@example.com');
  });

  it('respects a member who hides their name (first name, no photo)', async () => {
    const { svc } = setup({ hideName: true });
    expect((await svc.page(token, undefined)).inviter).toEqual({ name: 'James', photoUrl: null });
  });

  it('adapts wording and "what to expect" to the category', async () => {
    const biz = await setup({ orgType: 'business' }).svc.page(token, undefined);
    expect(JSON.stringify(biz.whatToExpect)).not.toMatch(/worship|church|sermon/i);
    expect(biz.actions.membershipKey).toBe('apply_membership');
    const church = await setup({ orgType: 'church' }).svc.page(token, undefined);
    expect(church.whatToExpect.map((x: any) => x.title)).toContain('Uplifting Worship');
    expect(church.actions.membershipKey).toBe('become_member');
  });

  it('uses the real event: paid registration goes through the event system, cancelled events say so', async () => {
    const paid = await setup({ event: { registration: { mode: 'required', ticketTypes: [{ price: 25 }], currency: 'USD' } } }).svc.page(token, undefined);
    expect(paid.destination).toMatchObject({ type: 'event', title: 'Open Day', state: 'open' });
    expect(paid.destination.registration).toMatchObject({ required: true, paid: true, minPrice: 25 });
    expect(paid.actions).toMatchObject({ acceptKey: 'reserve', quickRegistration: false });
    const cancelled = await setup({ event: { isCancelled: true } }).svc.page(token, undefined);
    expect(cancelled.destination.state).toBe('cancelled');
  });

  it('gives no clue about unknown or revoked tokens beyond "not valid / no longer active"', async () => {
    const { svc, links } = setup();
    await expect(svc.page('tok_unknownunknownunkn', undefined)).rejects.toThrow(/not valid/);
    links.rows[0].revokedAt = new Date();
    await expect(svc.page(token, undefined)).rejects.toThrow(/no longer active/);
  });
});

describe('accept / quick registration', () => {
  const body = (extra: Record<string, unknown> = {}) => ({ formToken: form(), firstName: 'Charles', lastName: 'Wright', email: 'cw@example.com', mode: 'register', ...extra });

  it('creates a visitor profile and a registered invitation — never a visit', async () => {
    const { svc, models, invitations, mails, notified } = setup();
    const out = await svc.respond(token, body({ consent: false }), { ip: '1.2.3.4' });
    expect(out).toMatchObject({ status: 'registered', alreadyResponded: false });
    expect(models.Visitor.rows).toHaveLength(1);
    expect(models.Visitor.rows[0]).toMatchObject({ firstName: 'Charles', email: 'cw@example.com', contactConsent: false });
    expect(models.VisitorVisit.rows).toHaveLength(0);
    expect(invitations.rows).toHaveLength(1);
    expect(invitations.rows[0]).toMatchObject({ stage: 'registered' });
    expect(invitations.rows[0].rsvp).toMatchObject({ mode: 'register', consent: false });
    expect(invitations.rows[0].attendance ?? []).toHaveLength(0);
    expect(mails.map((m) => m.to)).toEqual(['cw@example.com']);
    expect(notified).toContain('A guest registered from an invitation');
  });

  it('is idempotent: sending twice keeps one profile and one record', async () => {
    const { svc, models, invitations } = setup();
    await svc.respond(token, body(), {});
    const again = await svc.respond(token, body(), {});
    expect(again.alreadyResponded).toBe(true);
    expect(models.Visitor.rows).toHaveLength(1);
    expect(invitations.rows).toHaveLength(1);
  });

  it('blocks bots and stale pages, and requires names', async () => {
    const { svc } = setup();
    await expect(svc.respond(token, body({ website: 'spam' }), {})).rejects.toThrow(/could not be sent/);
    await expect(svc.respond(token, body({ formToken: 'x.y' }), {})).rejects.toThrow(/expired/);
    await expect(svc.respond(token, body({ lastName: '' }), {})).rejects.toThrow(/first and last name/);
  });

  it('never bypasses event registration, pricing or cancellations', async () => {
    await expect(setup({ event: { registration: { mode: 'required', ticketTypes: [{ price: 0 }] } } }).svc.respond(token, body(), {})).rejects.toThrow(/needs a registration/);
    await expect(setup({ event: { isCancelled: true } }).svc.respond(token, body(), {})).rejects.toThrow(/cancelled/);
  });
});

describe('decline', () => {
  it('a shared link records an anonymous "no thank you" once per network per day and keeps working', async () => {
    const { svc, links } = setup();
    await svc.decline(token, { reason: 'Busy that day' }, '9.9.9.9');
    await svc.decline(token, {}, '9.9.9.9');
    expect(links.rows[0].declines).toBe(1);
    expect(links.rows[0].declineReasons).toHaveLength(1);
    expect(links.rows[0].revokedAt).toBeNull();
    await expect(svc.page(token, undefined)).resolves.toBeTruthy();
  });
});

describe('returning visitors', () => {
  it('answers the same for unknown emails and only sends a code to known ones', async () => {
    const { svc, models, mails, otp } = setup();
    const unknown = await svc.verifyStart(token, { email: 'nobody@example.com' });
    expect(mails).toHaveLength(0);
    models.Visitor.rows.push({ _id: new Types.ObjectId(), organizationId: orgId, email: 'cw@example.com', firstName: 'Charles', lastName: 'Wright', phone: '+1 555' });
    const known = await svc.verifyStart(token, { email: 'cw@example.com' });
    expect(known).toEqual(unknown);
    expect(mails).toHaveLength(1);
    const code = /code is (\d{6})/.exec(mails[0].text)![1];
    await expect(svc.verifyConfirm(token, { email: 'cw@example.com', code: code === '000000' ? '111111' : '000000' })).rejects.toThrow(/not valid/);
    const ok = await svc.verifyConfirm(token, { email: 'cw@example.com', code });
    expect(ok).toMatchObject({ firstName: 'Charles', lastName: 'Wright', phone: '+1 555' });
    expect(checkVerified(ok.verified, String(orgId), 'cw@example.com')).toBe(true);
    expect(otp.rows[0].usedAt).toBeInstanceOf(Date);
    await expect(svc.verifyConfirm(token, { email: 'cw@example.com', code })).rejects.toThrow(/not valid/);
  });
});
