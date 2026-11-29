/**
 * invitations.logic.ts — Invitations & Recognition: shared vocabulary and the
 * pure rules (ranking, eligibility, period comparison, schedule status,
 * campaign templates). No database access here, so every rule is unit-tested.
 */

import { createHash, randomBytes } from 'crypto';
import { categoryOf, type ConnectCategory } from '../connect/connect-templates';

/* ----------------------------------------------------------------- lists */

export const CAMPAIGN_STATUSES = ['draft', 'scheduled', 'active', 'paused', 'completed', 'cancelled', 'archived'] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

export const CAMPAIGN_TYPES = ['general', 'event', 'service', 'program', 'membership', 'outreach', 'custom'] as const;
export type CampaignType = (typeof CAMPAIGN_TYPES)[number];

export const TARGET_TYPES = ['public_page', 'event', 'service', 'program', 'membership', 'visitor_form', 'custom'] as const;
export type TargetType = (typeof TARGET_TYPES)[number];

/** What a campaign ranks on. verified_guests is the recommended default. */
export const METRICS = ['verified_guests', 'accepted', 'registrations', 'first_time', 'returning', 'invitations', 'attendances'] as const;
export type Metric = (typeof METRICS)[number];

export const TIE_BREAKS = ['earliest', 'accepted', 'registrations', 'shared'] as const;
export type TieBreak = (typeof TIE_BREAKS)[number];

export const REWARD_KINDS = [
  'digital_distinction',
  'badge',
  'certificate',
  'trophy',
  'medal',
  'gift_card',
  'physical_prize',
  'ticket_discount',
  'membership_benefit',
  'custom',
  'none',
] as const;
export type RewardKind = (typeof REWARD_KINDS)[number];

export const REWARD_STATUSES = ['draft', 'available', 'cancelled'] as const;
export const AWARD_STATUSES = ['pending_review', 'awarded', 'claimed', 'distributed', 'cancelled'] as const;
export type AwardStatus = (typeof AWARD_STATUSES)[number];

/** Lifecycle of one invited guest, in order. Declined / expired / revoked end it. */
export const STAGES = ['sent', 'accepted', 'registered', 'attended', 'membership_requested', 'membership_approved'] as const;
export type Stage = (typeof STAGES)[number] | 'created' | 'opened' | 'declined' | 'expired' | 'revoked';

export const ATTENDANCE_METHODS = ['event_checkin', 'staff', 'visitor_checkin'] as const;
export type AttendanceMethod = (typeof ATTENDANCE_METHODS)[number];

export const FLAG_KINDS = ['self_referral', 'existing_member', 'burst', 'duplicate_contact'] as const;
export type FlagKind = (typeof FLAG_KINDS)[number];

/* ----------------------------------------------------------------- tokens */

/** Link token: 128 random bits, URL-safe (22 characters). */
export function newToken(): string {
  return randomBytes(16).toString('base64url');
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I
/** Short invitation code a guest can type (8 characters, ~40 bits). */
export function newCode(): string {
  const bytes = randomBytes(8);
  let out = '';
  for (let i = 0; i < 8; i++) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return out;
}

export const TOKEN_RE = /^[A-Za-z0-9_-]{16,64}$/;
export const CODE_RE = /^[A-HJ-NP-Z2-9]{8}$/;

export function normalizeCode(raw: unknown): string {
  return String(raw ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 12);
}

export function sha(s: string): string {
  return createHash('sha256').update(s).digest('hex');
}

/** Stable key for "the same guest": email when known, else visitor, else account. */
export function guestKeyOf(g: { email?: string | null; visitorId?: string | null; userId?: string | null }): string {
  const email = String(g.email ?? '').trim().toLowerCase();
  if (email) return `e:${sha(email)}`;
  if (g.visitorId) return `v:${g.visitorId}`;
  if (g.userId) return `u:${g.userId}`;
  return '';
}

/* --------------------------------------------------------------- schedule */

/**
 * Where a campaign's dates put it. Only scheduled / active campaigns move on
 * their own; paused, cancelled, archived and draft stay where they are.
 */
export function scheduledStatus(status: CampaignStatus, startAt: Date | null, endAt: Date | null, now: Date): CampaignStatus {
  if (status !== 'scheduled' && status !== 'active') return status;
  if (endAt && now >= endAt) return 'completed';
  if (startAt && now < startAt) return 'scheduled';
  return 'active';
}

export function daysRemaining(endAt: Date | null, now: Date): number | null {
  if (!endAt) return null;
  const ms = endAt.getTime() - now.getTime();
  return ms <= 0 ? 0 : Math.ceil(ms / 86_400_000);
}

/** Next occurrence of a recurring campaign (same length), or null when past "until". */
export function nextOccurrence(
  startAt: Date,
  endAt: Date,
  freq: 'none' | 'weekly' | 'monthly' | 'yearly',
  until: Date | null,
): { startAt: Date; endAt: Date } | null {
  if (freq === 'none') return null;
  const shift = (d: Date) => {
    const n = new Date(d);
    if (freq === 'weekly') n.setUTCDate(n.getUTCDate() + 7);
    else if (freq === 'monthly') n.setUTCMonth(n.getUTCMonth() + 1);
    else n.setUTCFullYear(n.getUTCFullYear() + 1);
    return n;
  };
  const s = shift(startAt);
  const e = shift(endAt);
  if (until && s > until) return null;
  return { startAt: s, endAt: e };
}

/* ------------------------------------------------------- period comparison */

/** Change in percent, or null when there is nothing to compare with. */
export function percentChange(current: number, previous: number): number | null {
  if (!Number.isFinite(previous) || previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

/** The equally long period just before [from, to). */
export function previousPeriod(from: Date, to: Date): { from: Date; to: Date } {
  const len = to.getTime() - from.getTime();
  return { from: new Date(from.getTime() - len), to: new Date(from.getTime()) };
}

/* ---------------------------------------------------------------- ranking */

export interface RankRules {
  metric: Metric;
  tieBreak: TieBreak;
  minimum: number;
  repeatVisitsCount: boolean;
  membersCountAsGuests: boolean;
  onlineQualifies: boolean;
  manualConfirmation: boolean;
}

export const DEFAULT_RULES: RankRules = {
  metric: 'verified_guests',
  tieBreak: 'earliest',
  minimum: 1,
  repeatVisitsCount: false,
  membersCountAsGuests: false,
  onlineQualifies: false,
  manualConfirmation: true,
};

export interface RankAttendance {
  at: Date;
  method: AttendanceMethod;
  online: boolean;
}

export interface RankRecord {
  inviterId: string;
  sentAt?: Date | null;
  acceptedAt?: Date | null;
  registeredAt?: Date | null;
  firstTime?: boolean | null;
  attendance: RankAttendance[];
  /** Unresolved review flags exclude the record until a reviewer clears them. */
  flags: { kind: FlagKind; resolved: boolean; excluded?: boolean }[];
  revoked?: boolean;
  archived?: boolean;
}

export interface Standing {
  inviterId: string;
  rank: number;
  score: number;
  verifiedGuests: number;
  accepted: number;
  registrations: number;
  invitations: number;
  attendances: number;
  firstTime: number;
  returning: number;
  /** When the final score was reached (tie-break "earliest"). */
  reachedAt: string | null;
  eligible: boolean;
  excludedRecords: number;
}

/** Whether a record counts at all under these rules (and window). */
export function recordCounts(r: RankRecord, rules: RankRules): boolean {
  if (r.revoked || r.archived) return false;
  for (const f of r.flags) {
    if (f.excluded) return false;
    if (f.resolved) continue;
    if (f.kind === 'existing_member' && rules.membersCountAsGuests) continue;
    return false;
  }
  return true;
}

/** Attendance entries that qualify under the rules and inside the window. */
export function qualifyingAttendance(r: RankRecord, rules: RankRules, window?: { from: Date | null; to: Date | null }): RankAttendance[] {
  return r.attendance
    .filter((a) => rules.onlineQualifies || !a.online)
    .filter((a) => rules.manualConfirmation || a.method !== 'staff')
    .filter((a) => (!window?.from || a.at >= window.from) && (!window?.to || a.at < window.to))
    .sort((a, b) => a.at.getTime() - b.at.getTime());
}

/** Rank inviters. Pure: same input, same order. */
export function rankInviters(records: RankRecord[], rules: RankRules, window?: { from: Date | null; to: Date | null }, eligibleIds?: Set<string>): Standing[] {
  const by = new Map<string, Standing & { events: number[] }>();
  const get = (id: string) => {
    let s = by.get(id);
    if (!s) {
      s = { inviterId: id, rank: 0, score: 0, verifiedGuests: 0, accepted: 0, registrations: 0, invitations: 0, attendances: 0, firstTime: 0, returning: 0, reachedAt: null, eligible: false, excludedRecords: 0, events: [] };
      by.set(id, s);
    }
    return s;
  };
  const inWin = (d?: Date | null) => !!d && (!window?.from || d >= window.from) && (!window?.to || d < window.to);

  for (const r of records) {
    if (eligibleIds && !eligibleIds.has(r.inviterId)) continue;
    const s = get(r.inviterId);
    if (!recordCounts(r, rules)) {
      s.excludedRecords++;
      continue;
    }
    if (inWin(r.sentAt)) s.invitations++;
    if (inWin(r.acceptedAt)) s.accepted++;
    if (inWin(r.registeredAt)) s.registrations++;
    const att = qualifyingAttendance(r, rules, window);
    if (att.length) {
      s.verifiedGuests++;
      s.attendances += rules.repeatVisitsCount ? att.length : 1;
      if (r.firstTime === true) s.firstTime++;
      if (r.firstTime === false) s.returning++;
    }
    // Moments that raised the chosen metric (for "who got there first").
    const m = rules.metric;
    if (m === 'verified_guests' && att.length) s.events.push(att[0].at.getTime());
    if (m === 'attendances') (rules.repeatVisitsCount ? att : att.slice(0, 1)).forEach((a) => s.events.push(a.at.getTime()));
    if (m === 'first_time' && att.length && r.firstTime === true) s.events.push(att[0].at.getTime());
    if (m === 'returning' && att.length && r.firstTime === false) s.events.push(att[0].at.getTime());
    if (m === 'accepted' && inWin(r.acceptedAt)) s.events.push((r.acceptedAt as Date).getTime());
    if (m === 'registrations' && inWin(r.registeredAt)) s.events.push((r.registeredAt as Date).getTime());
    if (m === 'invitations' && inWin(r.sentAt)) s.events.push((r.sentAt as Date).getTime());
  }

  const metricOf = (s: Standing): number =>
    ({
      verified_guests: s.verifiedGuests,
      accepted: s.accepted,
      registrations: s.registrations,
      first_time: s.firstTime,
      returning: s.returning,
      invitations: s.invitations,
      attendances: s.attendances,
    })[rules.metric];

  const list = [...by.values()].map((s) => {
    const score = metricOf(s);
    const sorted = s.events.sort((a, b) => a - b);
    const reached = score > 0 && sorted.length ? sorted[Math.min(sorted.length, score) - 1] : null;
    const { events: _e, ...rest } = s;
    void _e;
    return { ...rest, score, reachedAt: reached ? new Date(reached).toISOString() : null, eligible: score >= Math.max(1, rules.minimum) };
  });

  const cmp = (a: Standing, b: Standing): number => {
    if (b.score !== a.score) return b.score - a.score;
    if (rules.tieBreak === 'accepted' && b.accepted !== a.accepted) return b.accepted - a.accepted;
    if (rules.tieBreak === 'registrations' && b.registrations !== a.registrations) return b.registrations - a.registrations;
    if (rules.tieBreak === 'earliest') {
      const ta = a.reachedAt ? Date.parse(a.reachedAt) : Infinity;
      const tb = b.reachedAt ? Date.parse(b.reachedAt) : Infinity;
      if (ta !== tb) return ta - tb;
    }
    return a.inviterId.localeCompare(b.inviterId); // stable, not a ranking reason
  };
  list.sort(cmp);

  // Shared ranks only when nothing (under the chosen rule) separates two people.
  let rank = 0;
  list.forEach((s, i) => {
    const prev = list[i - 1];
    const tied =
      prev &&
      prev.score === s.score &&
      (rules.tieBreak === 'shared' ||
        (rules.tieBreak === 'accepted' && prev.accepted === s.accepted) ||
        (rules.tieBreak === 'registrations' && prev.registrations === s.registrations) ||
        (rules.tieBreak === 'earliest' && prev.reachedAt === s.reachedAt));
    rank = tied ? rank : i + 1;
    s.rank = rank;
  });
  return list.filter((s) => s.score > 0 || s.accepted > 0 || s.registrations > 0 || s.invitations > 0 || s.excludedRecords > 0);
}

/* -------------------------------------------------------- burst detection */

/** Flag when one inviter gets >= limit registrations from the same network within the window. */
export function isBurst(timestamps: Date[], now: Date, limit = 5, windowMs = 24 * 3600_000): boolean {
  return timestamps.filter((t) => now.getTime() - t.getTime() < windowMs).length >= limit;
}

/* -------------------------------------------------------------- templates */

export interface CampaignTemplate {
  key: string;
  name: string;
  description: string;
  type: CampaignType;
  target: TargetType;
  metric: Metric;
  days: number;
  goal: number;
  rules: string;
}

const T = (key: string, name: string, description: string, type: CampaignType, target: TargetType, days: number, goal: number, metric: Metric = 'verified_guests'): CampaignTemplate => ({
  key,
  name,
  description,
  type,
  target,
  metric,
  days,
  goal,
  rules:
    metric === 'verified_guests'
      ? 'A guest counts once when their attendance is confirmed (ticket check-in or a staff confirmation). Opening a link does not count. Inviting yourself or existing members does not count.'
      : 'Only guests who respond through your personal invitation link or code count. Duplicate registrations count once.',
});

const TEMPLATES: Record<ConnectCategory, CampaignTemplate[]> = {
  faith: [
    T('bring_a_friend', 'Bring a Friend Sunday', 'Invite someone to join us for a special time of worship, community and fellowship.', 'service', 'visitor_form', 30, 100),
    T('youth_invite', 'Youth Invitation Campaign', 'Invite young people to discover our youth gatherings.', 'program', 'visitor_form', 60, 50),
    T('community_outreach', 'Community Outreach', 'Welcome neighbours to an outreach day and connect them with our community.', 'outreach', 'public_page', 30, 80),
    T('special_service', 'Special Worship Service', 'Invite friends and family to a special service.', 'service', 'visitor_form', 14, 60),
    T('annual_conference', 'Annual Conference', 'Invite guests to register for our annual conference.', 'event', 'event', 60, 150, 'registrations'),
  ],
  education: [
    T('open_house', 'Campus Open House', 'Invite prospective students and families to visit the campus.', 'event', 'event', 30, 120),
    T('ambassadors', 'Student Ambassador Campaign', 'Students invite friends to discover our programs.', 'program', 'visitor_form', 90, 100),
    T('seminar', 'Academic Seminar', 'Invite guests to an academic seminar.', 'event', 'event', 21, 80, 'registrations'),
    T('program_discovery', 'Program Discovery', 'Help people discover the program that fits them.', 'program', 'visitor_form', 45, 60),
  ],
  business: [
    T('customer_referral', 'Customer Referral Campaign', 'Members refer people who would benefit from what we offer.', 'general', 'visitor_form', 60, 100, 'accepted'),
    T('networking', 'Networking Event', 'Invite professionals to a networking event.', 'event', 'event', 30, 80),
    T('open_house', 'Business Open House', 'Invite guests to visit and meet the team.', 'event', 'event', 21, 60),
    T('workshop', 'Professional Workshop', 'Invite colleagues to a professional workshop.', 'event', 'event', 30, 50, 'registrations'),
  ],
  nonprofit: [
    T('outreach_challenge', 'Community Outreach Challenge', 'Bring new people to our community activities.', 'outreach', 'visitor_form', 30, 100),
    T('volunteers', 'Volunteer Recruitment', 'Invite people who want to volunteer with us.', 'general', 'visitor_form', 60, 50, 'registrations'),
    T('fundraising_event', 'Fundraising Event Invitation', 'Invite supporters to a fundraising event.', 'event', 'event', 30, 120),
    T('awareness', 'Community Awareness Campaign', 'Introduce our mission to people around us.', 'outreach', 'public_page', 45, 200, 'accepted'),
  ],
  sports: [
    T('new_player', 'Bring a New Player', 'Invite someone to try a session with the club.', 'program', 'visitor_form', 30, 40),
    T('open_day', 'Club Open Day', 'Invite guests to our open day.', 'event', 'event', 21, 80),
    T('tournament', 'Tournament Invitation', 'Invite teams and spectators to the tournament.', 'event', 'event', 30, 100, 'registrations'),
    T('training', 'Training Program Invitation', 'Invite people to join a training program.', 'program', 'visitor_form', 45, 40),
  ],
  arts: [
    T('showcase', 'Showcase Invitation', 'Invite guests to a performance or exhibition.', 'event', 'event', 21, 100),
    T('new_members', 'Bring a Creative Friend', 'Invite someone to discover our workshops.', 'program', 'visitor_form', 45, 40),
  ],
  health: [
    T('wellness_day', 'Wellness Day Invitation', 'Invite people to a community wellness day.', 'event', 'event', 21, 80),
    T('support_group', 'Support Group Outreach', 'Help people find our support programs.', 'program', 'visitor_form', 60, 30, 'registrations'),
  ],
  youth: [
    T('bring_a_friend', 'Bring a Friend', 'Invite a friend to an activity.', 'program', 'visitor_form', 30, 40),
    T('family_day', 'Family Open Day', 'Invite families to discover our activities.', 'event', 'event', 21, 60),
  ],
  clubs: [
    T('member_get_member', 'Bring a Guest', 'Invite someone to a club meeting.', 'general', 'visitor_form', 30, 40),
    T('open_meeting', 'Open Meeting', 'Invite guests to an open meeting.', 'event', 'event', 21, 50),
  ],
  civic: [
    T('town_hall', 'Town Hall Invitation', 'Invite neighbours to a public meeting.', 'event', 'event', 21, 100),
    T('get_involved', 'Get Involved Campaign', 'Invite people to take part in local initiatives.', 'outreach', 'visitor_form', 45, 60),
  ],
  technology: [
    T('meetup', 'Meetup Invitation', 'Invite people to a meetup or hackathon.', 'event', 'event', 21, 80, 'registrations'),
    T('newcomers', 'Bring a Newcomer', 'Invite someone new to our community.', 'general', 'visitor_form', 45, 40),
  ],
  social: [
    T('community_gathering', 'Community Gathering', 'Invite people to a community gathering.', 'event', 'event', 21, 80),
    T('welcome_campaign', 'Welcome Campaign', 'Help newcomers find a place in our community.', 'outreach', 'visitor_form', 45, 60),
  ],
  environment: [
    T('cleanup', 'Clean-up Day Invitation', 'Invite volunteers to a clean-up day.', 'event', 'event', 21, 80),
    T('awareness', 'Awareness Campaign', 'Introduce our mission to new people.', 'outreach', 'public_page', 45, 150, 'accepted'),
  ],
  other: [
    T('general_invite', 'Invitation Campaign', 'Invite people to discover our organization.', 'general', 'visitor_form', 30, 60),
    T('event_invite', 'Event Invitation', 'Invite guests to an upcoming event.', 'event', 'event', 21, 60),
  ],
};

/** Templates for an organization type; every category has some, plus a blank one. */
export function templatesFor(organizationType: string | null | undefined): CampaignTemplate[] {
  const cat = categoryOf(organizationType);
  const list = TEMPLATES[cat] ?? TEMPLATES.other;
  return [...list, T('custom', 'Custom campaign', '', 'custom', 'public_page', 30, 50)];
}

/** Default distinction names (no religious wording; organizations rename them). */
export const DEFAULT_DISTINCTIONS = [
  { name: 'Community Ambassador', description: 'Top inviter of the campaign', kind: 'digital_distinction' as RewardKind, position: 1 },
  { name: 'Outstanding Inviter', description: 'Significant impact in inviting guests', kind: 'digital_distinction' as RewardKind, position: 2 },
  { name: 'Community Builder', description: 'Consistent effort in bringing new people', kind: 'digital_distinction' as RewardKind, position: 3 },
];

/* ------------------------------------------------- member invitation purposes */

export interface Purpose {
  key: string;
  label: string;
  target: TargetType;
  /** Destination the member must choose (if any). */
  needs: 'none' | 'event' | 'online_event' | 'service' | 'program' | 'campaign';
  message: string;
}

const P = (key: string, label: string, target: TargetType, needs: Purpose['needs'], message: string): Purpose => ({ key, label, target, needs, message });

/** Invitation purposes a member can choose, worded for the organization's category. */
export function purposesFor(organizationType: string | null | undefined, orgName: string): Purpose[] {
  const cat = categoryOf(organizationType);
  const n = orgName || 'our organization';
  const common = {
    online: P('online', 'Invite to an online meeting', 'event', 'online_event', `Hello! I'd love for you to join an online meeting with ${n}. You can take part from anywhere.`),
    membership: P('membership', 'Invite to become a member', 'membership', 'none', `Hello! I've really valued being part of ${n}, and I think you would too. You're welcome to request membership whenever you're ready.`),
    campaign: P('campaign', 'Invite through a campaign', 'visitor_form', 'campaign', `Hello! ${n} is running a special invitation campaign and I'd love for you to come.`),
  };
  const byCat: Partial<Record<ConnectCategory, Purpose[]>> = {
    faith: [
      P('visit', 'Invite to visit our church', 'visitor_form', 'none', `Hello! I would love to invite you to visit ${n}. You are welcome to come and discover our community.`),
      P('service', 'Invite to a worship service', 'service', 'service', `Hello! I would love to invite you to join us for worship at ${n}. You are welcome to come and discover our community.`),
      P('study', 'Invite to Bible study', 'program', 'program', `Hello! Would you like to join our Bible study at ${n}? It's a friendly group and everyone is welcome.`),
      P('youth', 'Invite to a youth service', 'program', 'program', `Hello! Our youth gathering at ${n} is a great place to meet people. I'd love for you to come.`),
      P('event', 'Invite to a church event', 'event', 'event', `Hello! I'd love to invite you to an upcoming event at ${n}.`),
    ],
    education: [
      P('visit', 'Invite to a campus tour', 'visitor_form', 'none', `Hello! I'd love to show you around ${n}. Come and visit the campus.`),
      P('event', 'Invite to an open house or school event', 'event', 'event', `Hello! ${n} has an upcoming event and I think you'd enjoy it.`),
      P('seminar', 'Invite to an academic seminar', 'event', 'event', `Hello! You're invited to an academic seminar at ${n}.`),
      P('program', 'Invite to discover a program', 'program', 'program', `Hello! I think you'd be interested in a program at ${n}.`),
    ],
    business: [
      P('visit', 'Invite to visit us', 'visitor_form', 'none', `Hello! I'd like to invite you to visit ${n} and meet the team.`),
      P('event', 'Invite to a networking event or workshop', 'event', 'event', `Hello! ${n} is hosting an event I think you'd find valuable.`),
      P('program', 'Invite to a program', 'program', 'program', `Hello! I'd like to invite you to a program at ${n}.`),
    ],
    nonprofit: [
      P('visit', 'Invite to discover our work', 'visitor_form', 'none', `Hello! I'd love for you to discover the work of ${n}.`),
      P('event', 'Invite to a community or fundraising event', 'event', 'event', `Hello! ${n} has an upcoming community event and I'd love for you to join.`),
      P('volunteer', 'Invite to a volunteer program', 'program', 'program', `Hello! ${n} is looking for volunteers and I thought of you.`),
    ],
    sports: [
      P('training', 'Invite to a training session', 'program', 'program', `Hello! Come and try a training session with ${n}!`),
      P('event', 'Invite to a tournament or club event', 'event', 'event', `Hello! ${n} has an upcoming event — come and join us.`),
      P('visit', 'Invite to visit the club', 'visitor_form', 'none', `Hello! Come and visit ${n} — everyone is welcome.`),
    ],
  };
  const general = [
    P('visit', `Invite to visit ${n}`.slice(0, 80), 'visitor_form', 'none', `Hello! I'd love to invite you to visit ${n}. You're welcome to come and see what we do.`),
    P('event', 'Invite to an event', 'event', 'event', `Hello! ${n} has an upcoming event and I'd love for you to come.`),
    P('program', 'Invite to a program or activity', 'program', 'program', `Hello! I think you'd enjoy a program at ${n}.`),
  ];
  return [...(byCat[cat] ?? general), common.online, common.membership, common.campaign];
}

/* ------------------------------------------------------ public invitation page */

export interface ExpectItem {
  title: string;
  description: string;
  /** Icon key the page knows (music, book, users, coffee, baby, car, map, cap, help, handshake, presentation, chat, monitor, heart, hands, dumbbell, smile, info, trophy). */
  icon: string;
  visible: boolean;
}

const X = (title: string, icon: string, description = '', visible = true): ExpectItem => ({ title, description, icon, visible });

/** Category defaults for "What to expect" (organizations edit them in Settings). */
export function defaultExpectations(organizationType: string | null | undefined): ExpectItem[] {
  const cat = categoryOf(organizationType);
  const by: Partial<Record<ConnectCategory, ExpectItem[]>> = {
    faith: [X('Uplifting Worship', 'music'), X('Practical Message', 'book'), X('Friendly People', 'users'), X('Fellowship After Service', 'coffee'), X("Children's Programs", 'baby', '', false), X('Parking Information', 'car', '', false)],
    education: [X('Campus Tour', 'map'), X('Meet Instructors', 'cap'), X('Program Information', 'book'), X('Admissions Assistance', 'help')],
    business: [X('Networking', 'handshake'), X('Presentations', 'presentation'), X('Professional Discussions', 'chat'), X('Product Demonstrations', 'monitor')],
    nonprofit: [X('Meet the Team', 'users'), X('Our Mission', 'heart'), X('Ways to Help', 'hands'), X('Refreshments', 'coffee')],
    sports: [X('Friendly Coaches', 'users'), X('Try a Session', 'dumbbell'), X('Meet the Club', 'trophy'), X('Facilities Tour', 'map')],
  };
  return by[cat] ?? [X('A Warm Welcome', 'smile'), X('Meet People', 'users'), X('Learn About Us', 'info'), X('Refreshments', 'coffee')];
}

export const EXPECT_ICONS = ['music', 'book', 'users', 'coffee', 'baby', 'car', 'map', 'cap', 'help', 'handshake', 'presentation', 'chat', 'monitor', 'heart', 'hands', 'dumbbell', 'smile', 'info', 'trophy'];

/** Which wording the page uses for the main actions (translated on the page). */
export function actionKeys(organizationType: string | null | undefined, target: TargetType, event?: { required: boolean; paid: boolean; online: boolean; rsvp: boolean } | null) {
  const cat = categoryOf(organizationType);
  let accept = 'accept';
  if (target === 'event' && event) accept = event.online && !event.required ? 'join_online' : event.paid ? 'reserve' : event.required ? 'register_event' : 'rsvp';
  else if (target === 'service') accept = 'register_service';
  else if (target === 'visitor_form' && cat === 'education') accept = 'campus_tour';
  else if (target === 'program') accept = 'join_program';
  const membership = cat === 'faith' ? 'become_member' : cat === 'clubs' || cat === 'sports' ? 'join_club' : cat === 'nonprofit' || cat === 'social' || cat === 'environment' || cat === 'civic' ? 'join_community' : 'apply_membership';
  return { accept, membership, category: cat };
}

/** Quick registration fields an organization can switch (names are always asked). */
export const QUICK_FIELDS = ['email', 'phone', 'guests', 'attendance', 'message'] as const;
export const QUICK_DEFAULTS: Record<string, 'required' | 'optional' | 'hidden'> = { email: 'optional', phone: 'optional', guests: 'hidden', attendance: 'optional', message: 'hidden' };
