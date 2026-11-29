/**
 * Invitations & Recognition — rules that decide counts and rankings.
 */

// Keep the test independent of the rest of the organization module.
jest.mock('../admin-center/admin-center.service', () => ({ AdminCenterService: class {} }));
jest.mock('../members/services/members.service', () => ({ MembersService: class {} }));
jest.mock('../../notifications/notifications.service', () => ({ NotificationsService: class {} }));

import {
  DEFAULT_RULES,
  guestKeyOf,
  isBurst,
  newCode,
  newToken,
  nextOccurrence,
  normalizeCode,
  percentChange,
  previousPeriod,
  rankInviters,
  scheduledStatus,
  templatesFor,
  CODE_RE,
  TOKEN_RE,
  type RankRecord,
} from './invitations.logic';
import { rulesSummary, zonedToUtc } from './invite-campaigns.service';
import { stageOf } from './invitations.service';

const d = (s: string) => new Date(s);
const rec = (inviterId: string, extra: Partial<RankRecord> = {}): RankRecord => ({ inviterId, acceptedAt: d('2026-03-02'), registeredAt: d('2026-03-02'), attendance: [], flags: [], ...extra });
const att = (at: string, method: 'event_checkin' | 'staff' = 'event_checkin', online = false) => ({ at: d(at), method, online });

describe('ranking', () => {
  it('counts a verified guest once, however often they come (default rules)', () => {
    const s = rankInviters([rec('a', { attendance: [att('2026-03-03'), att('2026-03-10'), att('2026-03-17')] })], DEFAULT_RULES);
    expect(s[0]).toMatchObject({ inviterId: 'a', score: 1, verifiedGuests: 1, attendances: 1 });
  });

  it('counts each visit when repeat visits count', () => {
    const s = rankInviters([rec('a', { attendance: [att('2026-03-03'), att('2026-03-10')] })], { ...DEFAULT_RULES, metric: 'attendances', repeatVisitsCount: true });
    expect(s[0].score).toBe(2);
  });

  it('opening or registering without verified attendance scores nothing on the default measure', () => {
    const s = rankInviters([rec('a')], DEFAULT_RULES);
    expect(s[0]).toMatchObject({ score: 0, accepted: 1, registrations: 1, eligible: false });
  });

  it('excludes online attendance unless allowed, and staff confirmations when not accepted', () => {
    const r = [rec('a', { attendance: [att('2026-03-03', 'event_checkin', true)] }), rec('b', { attendance: [att('2026-03-03', 'staff')] })];
    expect(rankInviters(r, DEFAULT_RULES).find((x) => x.inviterId === 'a')!.score).toBe(0);
    expect(rankInviters(r, { ...DEFAULT_RULES, onlineQualifies: true }).find((x) => x.inviterId === 'a')!.score).toBe(1);
    expect(rankInviters(r, { ...DEFAULT_RULES, manualConfirmation: false }).find((x) => x.inviterId === 'b')!.score).toBe(0);
  });

  it('ignores records with unresolved flags, revoked or archived', () => {
    const r = [
      rec('a', { attendance: [att('2026-03-03')], flags: [{ kind: 'self_referral', resolved: false }] }),
      rec('a', { attendance: [att('2026-03-04')], revoked: true }),
      rec('a', { attendance: [att('2026-03-05')], archived: true }),
      rec('a', { attendance: [att('2026-03-06')], flags: [{ kind: 'burst', resolved: true }] }),
      rec('a', { attendance: [att('2026-03-07')], flags: [{ kind: 'burst', resolved: true, excluded: true }] }),
    ];
    const s = rankInviters(r, DEFAULT_RULES);
    expect(s[0]).toMatchObject({ score: 1, excludedRecords: 4 });
  });

  it('existing members count only when the campaign allows it', () => {
    const r = [rec('a', { attendance: [att('2026-03-03')], flags: [{ kind: 'existing_member', resolved: false }] })];
    expect(rankInviters(r, DEFAULT_RULES)[0].score).toBe(0);
    expect(rankInviters(r, { ...DEFAULT_RULES, membersCountAsGuests: true })[0].score).toBe(1);
  });

  it('only counts attendance inside the campaign window', () => {
    const r = [rec('a', { attendance: [att('2026-02-01')] }), rec('a', { attendance: [att('2026-03-05')] })];
    const s = rankInviters(r, DEFAULT_RULES, { from: d('2026-03-01'), to: d('2026-04-01') });
    expect(s[0].score).toBe(1);
  });

  it('breaks ties by who reached the score first, or shares the rank', () => {
    const r = [rec('late', { attendance: [att('2026-03-09')] }), rec('early', { attendance: [att('2026-03-02')] }), rec('third')];
    const s = rankInviters(r, DEFAULT_RULES);
    expect(s.map((x) => [x.inviterId, x.rank])).toEqual([
      ['early', 1],
      ['late', 2],
      ['third', 3],
    ]);
    const shared = rankInviters(r, { ...DEFAULT_RULES, tieBreak: 'shared' });
    expect(shared.filter((x) => x.score === 1).map((x) => x.rank)).toEqual([1, 1]);
  });

  it('applies the minimum and the participant list', () => {
    const r = [rec('a', { attendance: [att('2026-03-02')] }), rec('b', { attendance: [att('2026-03-02')] }), rec('b', { attendance: [att('2026-03-03')] })];
    const s = rankInviters(r, { ...DEFAULT_RULES, minimum: 2 });
    expect(s.find((x) => x.inviterId === 'a')!.eligible).toBe(false);
    expect(s.find((x) => x.inviterId === 'b')!.eligible).toBe(true);
    expect(rankInviters(r, DEFAULT_RULES, undefined, new Set(['a'])).map((x) => x.inviterId)).toEqual(['a']);
  });
});

describe('period comparison', () => {
  it('gives no percentage when there is nothing to compare with', () => {
    expect(percentChange(10, 0)).toBeNull();
    expect(percentChange(10, NaN)).toBeNull();
    expect(percentChange(15, 10)).toBe(50);
    expect(percentChange(5, 10)).toBe(-50);
  });
  it('uses an equally long previous period', () => {
    const p = previousPeriod(d('2026-03-01'), d('2026-03-31'));
    expect(p.from.toISOString().slice(0, 10)).toBe('2026-01-30');
    expect(p.to.toISOString().slice(0, 10)).toBe('2026-03-01');
  });
});

describe('schedule', () => {
  const s = d('2026-12-01T00:00:00Z');
  const e = d('2026-12-31T23:59:00Z');
  it('moves scheduled and active campaigns by date only', () => {
    expect(scheduledStatus('scheduled', s, e, d('2026-11-30'))).toBe('scheduled');
    expect(scheduledStatus('scheduled', s, e, d('2026-12-05'))).toBe('active');
    expect(scheduledStatus('active', s, e, d('2027-01-01'))).toBe('completed');
    expect(scheduledStatus('paused', s, e, d('2027-01-01'))).toBe('paused');
    expect(scheduledStatus('draft', s, e, d('2026-12-05'))).toBe('draft');
  });
  it('creates the next occurrence of a recurring campaign until its end', () => {
    expect(nextOccurrence(s, e, 'monthly', null)!.startAt.toISOString().slice(0, 10)).toBe('2027-01-01');
    expect(nextOccurrence(s, e, 'yearly', d('2027-06-01'))).toBeNull();
    expect(nextOccurrence(s, e, 'none', null)).toBeNull();
  });
  it('converts a local date and time in the campaign time zone', () => {
    expect(zonedToUtc('2026-12-01', '09:00', 'America/New_York').toISOString()).toBe('2026-12-01T14:00:00.000Z');
    expect(zonedToUtc('2026-07-01', '09:00', 'America/New_York').toISOString()).toBe('2026-07-01T13:00:00.000Z');
    expect(zonedToUtc('2026-12-01', '09:00', 'UTC').toISOString()).toBe('2026-12-01T09:00:00.000Z');
  });
});

describe('tokens, codes and guests', () => {
  it('makes URL-safe tokens and typeable codes', () => {
    for (let i = 0; i < 50; i++) {
      expect(newToken()).toMatch(TOKEN_RE);
      expect(newCode()).toMatch(CODE_RE);
    }
    expect(normalizeCode(' k7m2-qx9p ')).toBe('K7M2QX9P');
  });
  it('recognises the same guest by email first, never by name', () => {
    expect(guestKeyOf({ email: ' Ana@Example.com ', visitorId: 'v1' })).toBe(guestKeyOf({ email: 'ana@example.com' }));
    expect(guestKeyOf({ visitorId: 'v1' })).toBe('v:v1');
    expect(guestKeyOf({})).toBe('');
  });
  it('flags bursts from one network', () => {
    const now = d('2026-03-02T12:00:00Z');
    const ts = (n: number) => Array.from({ length: n }, (_, i) => new Date(now.getTime() - i * 60_000));
    expect(isBurst(ts(4), now)).toBe(false);
    expect(isBurst(ts(5), now)).toBe(true);
  });
  it('derives the lifecycle stage', () => {
    expect(stageOf({ sentAt: 1 })).toBe('sent');
    expect(stageOf({ sentAt: 1, acceptedAt: 1, registeredAt: 1, attendedAt: 1 })).toBe('attended');
    expect(stageOf({ acceptedAt: 1, membershipApprovedAt: 1 })).toBe('membership_approved');
    expect(stageOf({ acceptedAt: 1, revokedAt: 1 })).toBe('revoked');
    expect(stageOf({ sentAt: 1, declinedAt: 1 })).toBe('declined');
  });
});

describe('templates', () => {
  const types = ['church', 'school', 'business', 'nonprofit', 'sports_club', 'arts_center', 'clinic', 'youth_organization', 'club', 'civic_association', 'tech_community', 'social_club', 'environmental', 'something_else'];
  it('every category has templates plus a custom one', () => {
    for (const t of types) {
      const list = templatesFor(t);
      expect(list.length).toBeGreaterThanOrEqual(3);
      expect(list[list.length - 1].key).toBe('custom');
    }
  });
  it('keeps religious wording to faith organizations', () => {
    for (const t of types.filter((x) => x !== 'church')) {
      const text = JSON.stringify(templatesFor(t));
      expect(text).not.toMatch(/worship|sunday|church|prayer|bible|ministry/i);
    }
    expect(templatesFor('church').map((t) => t.name)).toContain('Bring a Friend Sunday');
  });
  it('explains the rules in plain language', () => {
    const lines = rulesSummary({ goal: { metric: 'verified_guests', target: 800, minimum: 2 } });
    expect(lines.join(' ')).toMatch(/verified unique guests/);
    expect(lines.join(' ')).toMatch(/Opening a link never counts/);
    expect(lines.join(' ')).toMatch(/800/);
  });
});
