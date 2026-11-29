/**
 * Member "My Invitations": privacy of guest labels, purposes by category,
 * personal invitations, own-records-only, honest comparisons, reward claims.
 */

jest.mock('../admin-center/admin-center.service', () => ({ AdminCenterService: class {} }));
jest.mock('../members/services/members.service', () => ({ MembersService: class {} }));
jest.mock('../../notifications/notifications.service', () => ({ NotificationsService: class {} }));

import { Types } from 'mongoose';
import { fakeModel } from './invitations.fake';
import { purposesFor } from './invitations.logic';
import { InvitationsService } from './invitations.service';
import { InviteMemberService, guestLabel, rewardStatus } from './invite-member.service';

const orgId = new Types.ObjectId();
const me = { _id: new Types.ObjectId(), userId: new Types.ObjectId() };
const other = { _id: new Types.ObjectId(), userId: new Types.ObjectId() };

function setup(settings: Record<string, unknown> = {}) {
  const links = fakeModel([['token']]);
  const invitations = fakeModel([
    ['organizationId', 'campaignKey', 'guestKey'],
    ['organizationId', 'reference'],
  ]);
  const awards = fakeModel();
  const rewards = fakeModel();
  const store: any = {
    logger: { warn: () => undefined },
    linkModel: links,
    invitationModel: invitations,
    campaignModel: fakeModel(),
    prefsModel: fakeModel(),
    settingsModel: fakeModel(),
    awardModel: awards,
    rewardModel: rewards,
    model: () => null,
    oid: (v: unknown) => new Types.ObjectId(String(v)),
    settings: async () => ({ enabled: true, memberLinksEnabled: true, campaignsEnabled: true, rewardsEnabled: true, showGuestNamesToInviters: true, notifyInviterOnRegistration: false, ...settings }),
    organization: async () => ({ _id: orgId, name: 'Grace Church', organizationType: 'church', status: 'active' }),
    activeMembership: async () => me,
    wantsNotifications: async () => false,
    notify: async () => undefined,
    staffUserIds: async () => [],
    network: () => '',
    memberCards: async () => new Map(),
    firstName: (n: string) => n.split(' ')[0] || 'A member',
  };
  const inv = new InvitationsService(store);
  const campaigns: any = { isParticipant: async () => true, statusOf: (c: any) => c.status, standings: async () => [] };
  const svc = new InviteMemberService(store, inv, campaigns);
  return { svc, inv, links, invitations, awards, rewards };
}

describe('guest labels shown to the inviting member', () => {
  it('uses what the member typed, else first name + initial, else a short reference', () => {
    expect(guestLabel({ inviterLabel: 'Aunt Rose', guestName: 'Rose Pierre' }, true).label).toBe('Aunt Rose');
    expect(guestLabel({ guestName: 'Charles Wright' }, true)).toEqual({ label: 'Charles W.', initials: 'CW' });
    expect(guestLabel({ guestName: 'Charles Wright', reference: 'INV-ABC1234' }, false).label).toBe('Guest 1234');
    expect(guestLabel({ guestName: 'Anonymized guest', reference: 'INV-ABC1234' }, true).label).toBe('Guest 1234');
  });
});

describe('reward statuses for members', () => {
  const future = new Date(Date.now() + 86_400_000);
  const past = new Date(Date.now() - 86_400_000);
  it('maps award states without implying anything was paid', () => {
    expect(rewardStatus({ status: 'pending_review', kind: 'gift_card' }, null)).toBe('pending_approval');
    expect(rewardStatus({ status: 'awarded', kind: 'digital_distinction' }, null)).toBe('awarded');
    expect(rewardStatus({ status: 'awarded', kind: 'physical_prize' }, { expiresAt: future })).toBe('available_to_claim');
    expect(rewardStatus({ status: 'awarded', kind: 'physical_prize' }, { expiresAt: past })).toBe('expired');
    expect(rewardStatus({ status: 'distributed', kind: 'gift_card' }, null)).toBe('distributed');
  });
});

describe('invitation purposes by category', () => {
  it('uses faith wording only for faith organizations, and always offers membership, campaigns and online', () => {
    const church = purposesFor('church', 'Grace Church').map((p) => p.label);
    expect(church).toContain('Invite to Bible study');
    for (const t of ['business', 'school', 'sports_club', 'nonprofit', 'something']) {
      const list = purposesFor(t, 'Acme');
      expect(JSON.stringify(list)).not.toMatch(/worship|church|bible|sunday/i);
      expect(list.map((p) => p.key)).toEqual(expect.arrayContaining(['membership', 'campaign', 'online']));
    }
  });
});

describe('personal invitations', () => {
  it('a link without guest details creates no record', async () => {
    const { svc, invitations } = setup();
    const out = await svc.createInvitation(String(orgId), String(me.userId), { purpose: 'visit' });
    expect(out.personal).toBe(false);
    expect(out.url).toMatch(/\/invite\/[A-Za-z0-9_-]{22}$/);
    expect(invitations.rows).toHaveLength(0);
  });

  it('a named guest gets a "created" invitation that becomes their record when they register', async () => {
    const { svc, inv, invitations, links } = setup();
    const out = await svc.createInvitation(String(orgId), String(me.userId), { purpose: 'visit', firstName: 'Charles', lastName: 'Wright', message: 'Come Sunday!' });
    expect(out.personal).toBe(true);
    const r = new URL(out.url).searchParams.get('r') as string;
    expect(r).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(invitations.rows).toHaveLength(1);
    expect(invitations.rows[0]).toMatchObject({ stage: 'created', inviterLabel: 'Charles Wright', note: 'Come Sunday!' });
    expect(invitations.rows[0].guestKey).toMatch(/^p:/);

    await inv.attribute({ organizationId: String(orgId), token: links.rows[0].token, recipient: r, purpose: 'visitor_form', guest: { email: 'cw@example.com', name: 'Charles Wright' }, registered: true });
    expect(invitations.rows).toHaveLength(1);
    expect(invitations.rows[0].guestKey).toMatch(/^e:/);
    expect(invitations.rows[0].stage).toBe('registered');
    expect(invitations.rows[0].inviterLabel).toBe('Charles Wright');
  });

  it('rejects purposes that do not exist for the organization', async () => {
    const { svc } = setup();
    await expect(svc.createInvitation(String(orgId), String(me.userId), { purpose: 'hack' })).rejects.toThrow(/Choose what/);
  });

  it('respects the organization turning member links off', async () => {
    const { svc } = setup({ memberLinksEnabled: false });
    await expect(svc.createInvitation(String(orgId), String(me.userId), { purpose: 'visit' })).rejects.toThrow(/turned off/);
  });
});

describe('own records only', () => {
  it('lists only the member’s invitations, without contact details', async () => {
    const { svc, invitations } = setup();
    const base = { organizationId: orgId, campaignKey: 'none', stage: 'registered', registeredAt: new Date(), acceptedAt: new Date(), guestEmail: 'secret@example.com', flags: [], archivedAt: null };
    invitations.rows.push({ ...base, _id: new Types.ObjectId(), reference: 'INV-AAAA111', guestKey: 'e:1', inviterMembershipId: me._id, guestName: 'Emily Parker', createdAt: new Date() });
    invitations.rows.push({ ...base, _id: new Types.ObjectId(), reference: 'INV-BBBB222', guestKey: 'e:2', inviterMembershipId: other._id, guestName: 'Daniel Moore', createdAt: new Date() });
    const out = await svc.guests(String(orgId), String(me.userId), {});
    expect(out.items.map((i) => i.guest)).toEqual(['Emily P.']);
    expect(JSON.stringify(out)).not.toMatch(/secret@example.com|Daniel/);
  });

  it('shows no percentage when there is no earlier activity', async () => {
    const { svc, invitations } = setup();
    invitations.rows.push({ _id: new Types.ObjectId(), organizationId: orgId, inviterMembershipId: me._id, reference: 'INV-C', guestKey: 'e:3', campaignKey: 'none', acceptedAt: new Date(), sentAt: new Date(), createdAt: new Date(), flags: [], archivedAt: null, revokedAt: null });
    const s = await svc.stats(String(orgId), String(me.userId), { period: 'month' });
    expect(s.cards.accepted.value).toBe(1);
    expect(s.cards.accepted.change).toBeNull();
    expect(s.period.comparedWith).toBeNull();
  });
});

describe('claiming rewards', () => {
  it('only claimable, unexpired, own awards', async () => {
    const { svc, awards, rewards } = setup();
    const prize = { _id: new Types.ObjectId(), kind: 'physical_prize', expiresAt: null };
    const digital = { _id: new Types.ObjectId(), kind: 'digital_distinction' };
    rewards.rows.push(prize, digital);
    const mine = { _id: new Types.ObjectId(), organizationId: orgId, membershipId: me._id, rewardId: prize._id, kind: 'physical_prize', status: 'awarded', title: 'Trophy' };
    const badge = { _id: new Types.ObjectId(), organizationId: orgId, membershipId: me._id, rewardId: digital._id, kind: 'digital_distinction', status: 'awarded', title: 'Badge' };
    const theirs = { _id: new Types.ObjectId(), organizationId: orgId, membershipId: other._id, rewardId: prize._id, kind: 'physical_prize', status: 'awarded', title: 'Trophy' };
    awards.rows.push(mine, badge, theirs);
    await expect(svc.claim(String(orgId), String(me.userId), String(badge._id))).rejects.toThrow(/cannot be claimed/);
    await expect(svc.claim(String(orgId), String(me.userId), String(theirs._id))).rejects.toThrow(/not found/);
    await expect(svc.claim(String(orgId), String(me.userId), String(mine._id))).resolves.toEqual({ claimed: true });
    expect(awards.rows[0].status).toBe('claimed');
  });
});
