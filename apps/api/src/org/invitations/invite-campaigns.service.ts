/**
 * InviteCampaignsService — campaigns: create / edit / duplicate / publish /
 * pause / resume / end / cancel / archive, automatic start and end by date,
 * recurring campaigns, participants, live standings and winner approval.
 * Finalized results are frozen; later corrections are appended, never silent.
 */

import { BadRequestException, ForbiddenException, Injectable, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { Types } from 'mongoose';

import { ChurchPermission } from '../enums/permission.enum';
import { MemberRole } from '../enums/member-role.enum';
import { MembershipStatus } from '../enums/membership-status.enum';
import {
  CAMPAIGN_TYPES,
  DEFAULT_RULES,
  METRICS,
  TIE_BREAKS,
  daysRemaining,
  nextOccurrence,
  qualifyingAttendance,
  rankInviters,
  recordCounts,
  scheduledStatus,
  templatesFor,
  type CampaignStatus,
  type RankRecord,
  type RankRules,
  type Standing,
} from './invitations.logic';
import { type Lean } from './invitations.schemas';
import { InvitationsService } from './invitations.service';
import { InviteStore, iso, str } from './invitations.store';

const DAY = 86_400_000;

/** Local date + time in an IANA zone → UTC instant. */
export function zonedToUtc(date: string, time: string, timeZone: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequestException('Enter a valid date.');
  const t = /^\d{2}:\d{2}$/.test(time) ? time : '00:00';
  const guess = new Date(`${date}T${t}:00Z`);
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(guess);
  const get = (k: string) => Number(parts.find((p) => p.type === k)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'), get('second'));
  const offset = asUtc - guess.getTime();
  return new Date(guess.getTime() - offset);
}

export function rulesOf(c: Lean): RankRules {
  const g = c?.goal ?? {};
  return {
    metric: (METRICS as readonly string[]).includes(g.metric) ? g.metric : DEFAULT_RULES.metric,
    tieBreak: (TIE_BREAKS as readonly string[]).includes(g.tieBreak) ? g.tieBreak : DEFAULT_RULES.tieBreak,
    minimum: Number.isFinite(g.minimum) ? Number(g.minimum) : 1,
    repeatVisitsCount: g.repeatVisitsCount === true,
    membersCountAsGuests: g.membersCountAsGuests === true,
    onlineQualifies: g.onlineQualifies === true,
    manualConfirmation: g.manualConfirmation !== false,
  };
}

const METRIC_LABEL: Record<string, string> = {
  verified_guests: 'verified unique guests (attendance confirmed)',
  accepted: 'accepted invitations',
  registrations: 'completed guest registrations',
  first_time: 'verified first-time guests',
  returning: 'verified returning guests',
  invitations: 'personal invitations sent by email',
  attendances: 'verified attendances',
};

/** Plain-language rules shown to members before they take part. */
export function rulesSummary(c: Lean): string[] {
  const r = rulesOf(c);
  const out = [`Ranking: number of ${METRIC_LABEL[r.metric]}.`];
  if (c?.goal?.target) out.push(`Campaign goal: ${c.goal.target} ${METRIC_LABEL[r.metric]}.`);
  if (c?.goal?.individualGoal) out.push(`Personal goal: ${c.goal.individualGoal}.`);
  if (r.minimum > 1) out.push(`At least ${r.minimum} to qualify for recognition.`);
  out.push('Only guests who respond through your personal link or code count. Opening a link never counts.');
  out.push(r.membersCountAsGuests ? 'Existing members can count as guests.' : 'Existing members and yourself do not count as guests.');
  out.push(r.repeatVisitsCount ? 'Each verified visit counts.' : 'Each guest counts once, however often they come.');
  out.push(r.onlineQualifies ? 'Online attendance counts.' : 'Only in-person attendance counts.');
  if (!r.manualConfirmation) out.push('Only ticket check-ins count (not staff confirmations).');
  out.push(
    r.tieBreak === 'earliest'
      ? 'Ties: whoever reached the score first ranks higher.'
      : r.tieBreak === 'shared'
        ? 'Ties share the same position.'
        : `Ties: more ${r.tieBreak === 'accepted' ? 'accepted invitations' : 'registrations'} ranks higher.`,
  );
  out.push('Results are reviewed by the organization before winners are confirmed. Participation is voluntary.');
  return out;
}

@Injectable()
export class InviteCampaignsService implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  private busy = false;
  private lastMilestoneCheck = 0;

  constructor(
    private readonly s: InviteStore,
    private readonly invitations: InvitationsService,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.sweep().catch((e) => this.s.logger.warn(`Campaign sweep failed: ${String(e)}`)), 60_000);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /* ================================================================ options */

  /** What the wizard needs: this organization's own locations, programs, groups, events, roles, templates. */
  async options(organizationId: string, userId: string) {
    await this.s.require(organizationId, userId, ChurchPermission.ViewInvitations);
    const org = await this.s.organization(organizationId);
    const m = (n: string) => this.s.model(n);
    const [branches, departments, groups, events] = await Promise.all([
      m('Branch')?.find({ organizationId: org._id }).select('name serviceTimes').sort({ isMainLocation: -1, name: 1 }).limit(100).lean().exec() ?? [],
      m('Department')?.find({ organizationId: org._id }).select('name').sort({ name: 1 }).limit(200).lean().exec() ?? [],
      m('ChurchGroup')?.find({ organizationId: org._id }).select('name').sort({ name: 1 }).limit(200).lean().exec() ?? [],
      m('Event')
        ?.find({ organizationId: org._id, isArchived: { $ne: true }, endDate: { $gte: new Date(Date.now() - 30 * DAY) } })
        .select('title startDate')
        .sort({ startDate: 1 })
        .limit(100)
        .lean()
        .exec() ?? [],
    ]);
    return {
      timeZone: await this.s.timeZone(org._id),
      currency: (await this.s.settings(org._id)).currency || (await this.s.orgCurrency(org._id)),
      templates: templatesFor(org.organizationType),
      branches: (branches as Lean[]).map((b) => ({ id: String(b._id), name: b.name, services: (b.serviceTimes ?? []).map(String).filter(Boolean) })),
      departments: (departments as Lean[]).map((d) => ({ id: String(d._id), name: d.name })),
      groups: (groups as Lean[]).map((g) => ({ id: String(g._id), name: g.name })),
      events: (events as Lean[]).map((e) => ({ id: String(e._id), title: e.title, startDate: iso(e.startDate) })),
      roles: Object.values(MemberRole),
      rewards: ((await this.s.rewardModel.find({ organizationId: org._id, status: 'available' }).select('name kind').sort({ name: 1 }).lean().exec()) as Lean[]).map((r) => ({ id: String(r._id), name: r.name, kind: r.kind })),
      canManage: await this.s.can(organizationId, userId, ChurchPermission.ManageCampaigns),
      canApprove: await this.s.can(organizationId, userId, ChurchPermission.ApproveRewards),
    };
  }

  async searchMembers(organizationId: string, userId: string, q: string) {
    await this.s.require(organizationId, userId, ChurchPermission.ViewInvitations);
    const org = await this.s.organization(organizationId);
    const Membership = this.s.model('Membership');
    if (!Membership) return { items: [] };
    const term = str(q, 60);
    const filter: Lean = { organizationId: org._id, status: MembershipStatus.Active };
    if (term) filter['profile.displayName'] = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const rows = (await Membership.find(filter).select('profile.displayName profile.avatarUrl role').sort({ 'profile.displayName': 1 }).limit(20).lean().exec()) as Lean[];
    return { items: rows.map((r) => ({ id: String(r._id), name: r.profile?.displayName || 'Member', avatarUrl: r.profile?.avatarUrl ?? null, role: r.role })) };
  }

  /* ================================================================== clean */

  private async inOrg(orgId: Types.ObjectId, model: string, ids: unknown, max = 500): Promise<Types.ObjectId[]> {
    const list = (Array.isArray(ids) ? ids : []).map(String).filter((x) => Types.ObjectId.isValid(x)).slice(0, max);
    const M = this.s.model(model);
    if (!list.length || !M) return [];
    const rows = (await M.find({ _id: { $in: list.map((x) => new Types.ObjectId(x)) }, organizationId: orgId }).select('_id').lean().exec()) as Lean[];
    return rows.map((r) => r._id);
  }

  private async clean(org: Lean, body: Lean, current: Lean | null): Promise<Lean> {
    const orgId = org._id as Types.ObjectId;
    const out: Lean = {};
    const has = (k: string) => body && Object.prototype.hasOwnProperty.call(body, k);
    if (has('name') || !current) {
      out.name = str(body?.name, 120);
      if (!out.name) throw new BadRequestException('Give the campaign a name.');
    }
    if (has('description')) out.description = str(body.description, 1000);
    if (has('coverUrl')) out.coverUrl = this.s.ownImage(String(orgId), body.coverUrl);
    if (has('templateKey')) out.templateKey = str(body.templateKey, 40);
    if (has('type')) out.type = (CAMPAIGN_TYPES as readonly string[]).includes(body.type) ? body.type : 'general';
    if (has('visibility')) out.visibility = ['members', 'public', 'private'].includes(body.visibility) ? body.visibility : 'members';
    if (has('branchId')) out.branchId = body.branchId ? ((await this.inOrg(orgId, 'Branch', [body.branchId]))[0] ?? null) : null;
    if (has('departmentId')) out.departmentId = body.departmentId ? ((await this.inOrg(orgId, 'Department', [body.departmentId]))[0] ?? null) : null;
    if (has('branchId') && body.branchId && !out.branchId) throw new BadRequestException('That location is not part of this organization.');
    if (has('departmentId') && body.departmentId && !out.departmentId) throw new BadRequestException('That program is not part of this organization.');

    // Schedule: local date + time in the campaign's time zone.
    if (has('schedule')) {
      const sch = body.schedule ?? {};
      let tz = str(sch.timeZone, 60) || (await this.s.timeZone(orgId));
      try {
        new Intl.DateTimeFormat('en', { timeZone: tz });
      } catch {
        tz = 'UTC';
      }
      out.timeZone = tz;
      out.startAt = sch.startDate ? zonedToUtc(sch.startDate, sch.startTime, tz) : null;
      out.endAt = sch.endDate ? zonedToUtc(sch.endDate, sch.endTime || '23:59', tz) : null;
      if (out.startAt && out.endAt && out.endAt <= out.startAt) throw new BadRequestException('The campaign must end after it starts.');
      const freq = ['none', 'weekly', 'monthly', 'yearly'].includes(sch.recurrence) ? sch.recurrence : 'none';
      out.recurrence = { freq, until: freq !== 'none' && /^\d{4}-\d{2}-\d{2}$/.test(String(sch.until ?? '')) ? zonedToUtc(sch.until, '23:59', tz) : null };
    }

    if (has('participants')) {
      const p = body.participants ?? {};
      out.participants = {
        mode: p.mode === 'selected' ? 'selected' : 'all',
        membershipIds: await this.inOrg(orgId, 'Membership', p.membershipIds, 2000),
        branchIds: await this.inOrg(orgId, 'Branch', p.branchIds),
        departmentIds: await this.inOrg(orgId, 'Department', p.departmentIds),
        groupIds: await this.inOrg(orgId, 'ChurchGroup', p.groupIds),
        roles: (Array.isArray(p.roles) ? p.roles : []).filter((r: unknown) => (Object.values(MemberRole) as string[]).includes(String(r))),
        voluntary: p.voluntary !== false,
        joinedIds: current?.participants?.joinedIds ?? [],
      };
      const o = out.participants;
      if (o.mode === 'selected' && !o.voluntary && !o.membershipIds.length && !o.branchIds.length && !o.departmentIds.length && !o.groupIds.length && !o.roles.length) {
        throw new BadRequestException('Choose who takes part, or allow members to join.');
      }
    }

    if (has('target')) out.target = await this.invitations.cleanTarget(orgId, body.target, 'visitor_form');

    if (has('goal')) {
      const g = body.goal ?? {};
      const n = (v: unknown, max: number) => Math.max(0, Math.min(max, Math.floor(Number(v) || 0)));
      out.goal = {
        metric: (METRICS as readonly string[]).includes(g.metric) ? g.metric : 'verified_guests',
        target: n(g.target, 1_000_000),
        individualGoal: n(g.individualGoal, 100_000),
        minimum: Math.max(1, n(g.minimum, 100_000)),
        tieBreak: (TIE_BREAKS as readonly string[]).includes(g.tieBreak) ? g.tieBreak : 'earliest',
        repeatVisitsCount: g.repeatVisitsCount === true,
        membersCountAsGuests: g.membersCountAsGuests === true,
        onlineQualifies: g.onlineQualifies === true,
        manualConfirmation: g.manualConfirmation !== false,
      };
    }
    if (has('rules')) out.rules = str(body.rules, 2000);

    if (has('prizes')) {
      const list = (Array.isArray(body.prizes) ? body.prizes : []).slice(0, 20);
      const rewardIds = await this.inOrg(orgId, 'InviteReward', list.map((p: Lean) => p?.rewardId).filter(Boolean));
      const okReward = new Set(rewardIds.map(String));
      out.prizes = list.map((p: Lean) => {
        const kind = ['position', 'milestone', 'participation'].includes(p?.kind) ? p.kind : 'position';
        const rewardId = p?.rewardId && okReward.has(String(p.rewardId)) ? new Types.ObjectId(String(p.rewardId)) : null;
        if (p?.rewardId && !rewardId) throw new BadRequestException('Choose rewards of this organization.');
        return {
          kind,
          position: kind === 'position' ? Math.max(1, Math.min(100, Math.floor(Number(p.position) || 1))) : 0,
          milestone: kind === 'milestone' ? Math.max(1, Math.floor(Number(p.milestone) || 1)) : 0,
          label: str(p?.label, 80),
          rewardId,
        };
      });
    }
    return out;
  }

  /* =================================================================== read */

  private async load(orgId: Types.ObjectId, id: string): Promise<Lean> {
    const c = (await this.s.campaignModel.findOne({ _id: this.s.oid(id, 'campaign'), organizationId: orgId }).lean().exec()) as Lean | null;
    if (!c) throw new NotFoundException('Campaign not found.');
    return c;
  }

  /** Effective status now (scheduled/active move by date even between sweeps). */
  statusOf(c: Lean, now = new Date()): CampaignStatus {
    return scheduledStatus(c.status, c.startAt, c.endAt, now);
  }

  /** Members who take part (null = every active member). */
  async eligibleIds(c: Lean): Promise<Set<string> | null> {
    const p = c.participants ?? {};
    if (p.mode !== 'selected') return null;
    const ids = new Set<string>([...(p.membershipIds ?? []), ...(p.joinedIds ?? [])].map(String));
    const or: Lean[] = [];
    if (p.branchIds?.length) or.push({ branchId: { $in: p.branchIds } });
    if (p.departmentIds?.length) or.push({ departmentIds: { $in: p.departmentIds } });
    if (p.groupIds?.length) or.push({ groupIds: { $in: p.groupIds } });
    if (p.roles?.length) or.push({ role: { $in: p.roles } });
    const Membership = this.s.model('Membership');
    if (or.length && Membership) {
      const rows = (await Membership.find({ organizationId: c.organizationId, status: MembershipStatus.Active, $or: or }).select('_id').limit(20000).lean().exec()) as Lean[];
      rows.forEach((r) => ids.add(String(r._id)));
    }
    return ids;
  }

  async isParticipant(c: Lean, membershipId: string): Promise<boolean> {
    const ids = await this.eligibleIds(c);
    return ids === null || ids.has(membershipId);
  }

  private async rankRecords(c: Lean): Promise<RankRecord[]> {
    const rows = (await this.s.invitationModel
      .find({ organizationId: c.organizationId, campaignId: c._id, inviterMembershipId: { $ne: null } })
      .select('inviterMembershipId sentAt acceptedAt registeredAt firstTime attendance flags revokedAt archivedAt')
      .lean()
      .exec()) as Lean[];
    return rows.map((r) => ({
      inviterId: String(r.inviterMembershipId),
      sentAt: r.sentAt,
      acceptedAt: r.acceptedAt,
      registeredAt: r.registeredAt,
      firstTime: r.firstTime,
      attendance: (r.attendance ?? []).map((a: Lean) => ({ at: new Date(a.at), method: a.method, online: Boolean(a.online) })),
      flags: (r.flags ?? []).map((f: Lean) => ({ kind: f.kind, resolved: Boolean(f.resolved), excluded: Boolean(f.excluded) })),
      revoked: Boolean(r.revokedAt),
      archived: Boolean(r.archivedAt),
    }));
  }

  /** Live standings (or the frozen ones once finalized). */
  async standings(c: Lean): Promise<Standing[]> {
    if (c.results?.finalizedAt) return (c.results.standings ?? []) as Standing[];
    const eligible = await this.eligibleIds(c);
    return rankInviters(await this.rankRecords(c), rulesOf(c), { from: c.startAt ?? null, to: c.endAt ?? null }, eligible ?? undefined);
  }

  /** Totals for the banner / results: everyone, including guests from shared links. */
  async totals(c: Lean) {
    const rules = rulesOf(c);
    const rows = (await this.s.invitationModel
      .find({ organizationId: c.organizationId, campaignId: c._id })
      .select('sentAt acceptedAt registeredAt attendance flags revokedAt archivedAt firstTime membershipRequestedAt membershipApprovedAt')
      .lean()
      .exec()) as Lean[];
    const window = { from: c.startAt ?? null, to: c.endAt ?? null };
    let verified = 0;
    let attendances = 0;
    let flagged = 0;
    for (const r of rows) {
      const rr: RankRecord = {
        inviterId: '',
        attendance: (r.attendance ?? []).map((a: Lean) => ({ at: new Date(a.at), method: a.method, online: Boolean(a.online) })),
        flags: (r.flags ?? []).map((f: Lean) => ({ kind: f.kind, resolved: Boolean(f.resolved), excluded: Boolean(f.excluded) })),
        revoked: Boolean(r.revokedAt),
        archived: Boolean(r.archivedAt),
      };
      if ((r.flags ?? []).some((f: Lean) => !f.resolved)) flagged++;
      if (!recordCounts(rr, rules)) continue;
      const att = qualifyingAttendance(rr, rules, window);
      if (att.length) verified++;
      attendances += rules.repeatVisitsCount ? att.length : att.length ? 1 : 0;
    }
    const links = (await this.s.linkModel.distinct('membershipId', { campaignId: c._id, membershipId: { $ne: null } })) as Types.ObjectId[];
    const participants = new Set([...links.map(String), ...(c.participants?.joinedIds ?? []).map(String)]);
    const progressValue =
      rules.metric === 'verified_guests' ? verified : rules.metric === 'attendances' ? attendances : rules.metric === 'accepted' ? rows.filter((r) => r.acceptedAt && !r.revokedAt).length : rules.metric === 'registrations' ? rows.filter((r) => r.registeredAt && !r.revokedAt).length : rules.metric === 'invitations' ? rows.filter((r) => r.sentAt).length : verified;
    const target = Number(c.goal?.target ?? 0);
    return {
      invitationsSent: rows.filter((r) => r.sentAt).length,
      accepted: rows.filter((r) => r.acceptedAt && !r.revokedAt).length,
      registrations: rows.filter((r) => r.registeredAt && !r.revokedAt).length,
      verifiedGuests: verified,
      attendances,
      membershipRequests: rows.filter((r) => r.membershipRequestedAt).length,
      becameMembers: rows.filter((r) => r.membershipApprovedAt).length,
      flagged,
      participants: participants.size,
      progress: { metric: rules.metric, value: progressValue, target, percent: target > 0 ? Math.round((progressValue / target) * 1000) / 10 : null },
    };
  }

  async out(c: Lean, full = false) {
    const now = new Date();
    const status = this.statusOf(c, now);
    const base = {
      id: String(c._id),
      name: c.name,
      description: c.description || '',
      coverUrl: c.coverUrl || null,
      type: c.type,
      templateKey: c.templateKey || '',
      status,
      visibility: c.visibility,
      branchId: c.branchId ? String(c.branchId) : null,
      departmentId: c.departmentId ? String(c.departmentId) : null,
      startAt: iso(c.startAt),
      endAt: iso(c.endAt),
      timeZone: c.timeZone || 'UTC',
      daysRemaining: status === 'active' || status === 'scheduled' || status === 'paused' ? daysRemaining(c.endAt, now) : null,
      recurrence: { freq: c.recurrence?.freq ?? 'none', until: iso(c.recurrence?.until) },
      goal: { ...rulesOf(c), target: Number(c.goal?.target ?? 0), individualGoal: Number(c.goal?.individualGoal ?? 0) },
      finalizedAt: iso(c.results?.finalizedAt),
      publishedAt: iso(c.publishedAt),
      createdAt: iso(c.createdAt),
      totals: await this.totals(c),
    };
    if (!full) return base;
    const names = await this.s.memberCards(c.organizationId, [...(c.participants?.membershipIds ?? []), ...(c.participants?.joinedIds ?? [])]);
    const rewards = new Map<string, string>();
    const rIds = (c.prizes ?? []).map((p: Lean) => p.rewardId).filter(Boolean);
    if (rIds.length) for (const r of (await this.s.rewardModel.find({ _id: { $in: rIds } }).select('name').lean().exec()) as Lean[]) rewards.set(String(r._id), r.name);
    return {
      ...base,
      participants: {
        mode: c.participants?.mode ?? 'all',
        members: (c.participants?.membershipIds ?? []).map((id: unknown) => ({ id: String(id), name: names.get(String(id))?.name ?? 'Member' })),
        branchIds: (c.participants?.branchIds ?? []).map(String),
        departmentIds: (c.participants?.departmentIds ?? []).map(String),
        groupIds: (c.participants?.groupIds ?? []).map(String),
        roles: c.participants?.roles ?? [],
        voluntary: c.participants?.voluntary !== false,
        joinedCount: (c.participants?.joinedIds ?? []).length,
      },
      target: {
        type: c.target?.type ?? 'visitor_form',
        eventId: c.target?.eventId ? String(c.target.eventId) : null,
        branchId: c.target?.branchId ? String(c.target.branchId) : null,
        service: c.target?.service ?? '',
        departmentId: c.target?.departmentId ? String(c.target.departmentId) : null,
        url: c.target?.url ?? '',
      },
      rules: c.rules || '',
      rulesSummary: rulesSummary(c),
      prizes: (c.prizes ?? []).map((p: Lean) => ({ kind: p.kind, position: p.position, milestone: p.milestone, label: p.label, rewardId: p.rewardId ? String(p.rewardId) : null, rewardName: p.rewardId ? (rewards.get(String(p.rewardId)) ?? '') : '' })),
      results: { finalizedAt: iso(c.results?.finalizedAt), notes: c.results?.notes ?? '', corrections: c.results?.corrections ?? [] },
      history: (c.history ?? []).slice(-50).map((h: Lean) => ({ at: iso(h.at), action: h.action, note: h.note || '' })),
    };
  }

  async list(organizationId: string, userId: string, q: Lean) {
    await this.s.require(organizationId, userId, ChurchPermission.ViewInvitations);
    const org = await this.s.organization(organizationId);
    const filter: Lean = { organizationId: org._id };
    const st = String(q.status ?? '');
    if (st === 'current') filter.status = { $in: ['scheduled', 'active', 'paused'] };
    else if (['draft', 'scheduled', 'active', 'paused', 'completed', 'cancelled', 'archived'].includes(st)) filter.status = st;
    else filter.status = { $ne: 'archived' };
    if (/^\d{4}$/.test(String(q.year ?? ''))) {
      const y = Number(q.year);
      filter.$or = [{ startAt: { $gte: new Date(Date.UTC(y, 0, 1)), $lt: new Date(Date.UTC(y + 1, 0, 1)) } }, { startAt: null, createdAt: { $gte: new Date(Date.UTC(y, 0, 1)), $lt: new Date(Date.UTC(y + 1, 0, 1)) } }];
    }
    const search = str(q.search, 60);
    if (search) filter.name = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const rows = (await this.s.campaignModel.find(filter).sort({ startAt: -1, createdAt: -1 }).limit(200).lean().exec()) as Lean[];
    // Statuses recomputed by date: "scheduled"/"active" filters use the effective status.
    const items = await Promise.all(rows.map((c) => this.out(c)));
    return { items: st === 'active' || st === 'scheduled' ? items.filter((i) => i.status === st) : items };
  }

  async get(organizationId: string, userId: string, id: string) {
    await this.s.require(organizationId, userId, ChurchPermission.ViewInvitations);
    const org = await this.s.organization(organizationId);
    return this.out(await this.load(org._id, id), true);
  }

  /* ================================================================== write */

  private async touch(id: Types.ObjectId, set: Lean, by: string, action: string, note = '') {
    await this.s.campaignModel.updateOne({ _id: id }, { $set: { ...set, updatedBy: new Types.ObjectId(by) }, $push: { history: { at: new Date(), by: new Types.ObjectId(by), action, note } } }).exec();
  }

  async create(organizationId: string, userId: string, body: Lean) {
    await this.s.require(organizationId, userId, ChurchPermission.ManageCampaigns);
    const org = await this.s.organization(organizationId);
    await this.s.requireEnabled(org._id, 'campaignsEnabled');
    const data = await this.clean(org, { ...body, schedule: body?.schedule ?? {}, participants: body?.participants ?? {}, target: body?.target ?? { type: 'visitor_form' }, goal: body?.goal ?? {} }, null);
    const doc = await this.s.campaignModel.create({
      ...data,
      organizationId: org._id,
      status: 'draft',
      createdBy: new Types.ObjectId(userId),
      updatedBy: new Types.ObjectId(userId),
      history: [{ at: new Date(), by: new Types.ObjectId(userId), action: 'created' }],
    });
    await this.s.audit(org._id, userId, { action: 'campaign.created', targetType: 'invite_campaign', targetId: String(doc._id), targetLabel: data.name });
    if (body?.publish === true) return this.publish(organizationId, userId, String(doc._id));
    return this.out(doc.toObject(), true);
  }

  async update(organizationId: string, userId: string, id: string, body: Lean) {
    await this.s.require(organizationId, userId, ChurchPermission.ManageCampaigns);
    const org = await this.s.organization(organizationId);
    const c = await this.load(org._id, id);
    const status = this.statusOf(c);
    if (['completed', 'cancelled', 'archived'].includes(status)) throw new BadRequestException('Finished campaigns keep their history and cannot be edited. Duplicate it instead.');
    const data = await this.clean(org, body, c);
    if (status === 'active' && data.goal && (data.goal.metric !== c.goal?.metric)) throw new BadRequestException('The ranking measure cannot change while the campaign is running.');
    if (data.startAt !== undefined && c.status !== 'draft') {
      // A published campaign keeps its status in line with the new dates.
      data.status = c.status === 'paused' ? 'paused' : scheduledStatus('scheduled', data.startAt, data.endAt ?? c.endAt, new Date());
      if (data.status === 'completed') throw new BadRequestException('The end date must be in the future.');
    }
    await this.touch(c._id, data, userId, 'edited');
    await this.s.audit(org._id, userId, { action: 'campaign.updated', targetType: 'invite_campaign', targetId: String(c._id), targetLabel: c.name, details: Object.keys(data).join(', ') });
    return this.get(organizationId, userId, id);
  }

  async duplicate(organizationId: string, userId: string, id: string) {
    await this.s.require(organizationId, userId, ChurchPermission.ManageCampaigns);
    const org = await this.s.organization(organizationId);
    const c = await this.load(org._id, id);
    const copy = { ...c };
    for (const k of ['_id', 'createdAt', 'updatedAt', '__v', 'results', 'publishedAt', 'history', 'endingNotifiedAt', 'seriesId']) delete copy[k];
    const doc = await this.s.campaignModel.create({
      ...copy,
      name: `Copy of ${c.name}`.slice(0, 120),
      status: 'draft',
      startAt: null,
      endAt: null,
      participants: { ...(c.participants ?? {}), joinedIds: [] },
      createdBy: new Types.ObjectId(userId),
      history: [{ at: new Date(), by: new Types.ObjectId(userId), action: 'created', note: `Duplicated from ${c.name}` }],
    });
    await this.s.audit(org._id, userId, { action: 'campaign.duplicated', targetType: 'invite_campaign', targetId: String(doc._id), targetLabel: doc.name });
    return this.out(doc.toObject(), true);
  }

  async publish(organizationId: string, userId: string, id: string) {
    await this.s.require(organizationId, userId, ChurchPermission.ManageCampaigns);
    const org = await this.s.organization(organizationId);
    const settings = await this.s.requireEnabled(org._id, 'campaignsEnabled');
    const c = await this.load(org._id, id);
    if (c.status !== 'draft') throw new BadRequestException('Only drafts can be published.');
    if (!c.startAt || !c.endAt) throw new BadRequestException('Set the start and end dates before publishing.');
    const now = new Date();
    if (c.endAt <= now) throw new BadRequestException('The end date has passed.');
    const status = scheduledStatus('scheduled', c.startAt, c.endAt, now);
    await this.touch(c._id, { status, publishedAt: now }, userId, 'published');
    await this.s.audit(org._id, userId, { action: 'campaign.published', targetType: 'invite_campaign', targetId: String(c._id), targetLabel: c.name });
    if (settings.notifyMembersOnPublish && c.visibility !== 'private') await this.tellParticipants({ ...c, status }, `New campaign: ${c.name}`, `${org.name} started "${c.name}". Your personal invitation link is ready.`);
    return this.get(organizationId, userId, id);
  }

  private async tellParticipants(c: Lean, title: string, message: string) {
    const Membership = this.s.model('Membership');
    if (!Membership) return;
    const ids = await this.eligibleIds(c);
    const filter: Lean = { organizationId: c.organizationId, status: MembershipStatus.Active };
    if (ids) filter._id = { $in: [...ids].map((x) => new Types.ObjectId(x)) };
    const rows = (await Membership.find(filter).select('_id userId').limit(5000).lean().exec()) as Lean[];
    const optedOut = new Set(((await this.s.prefsModel.find({ organizationId: c.organizationId, notifyCampaigns: false }).select('membershipId').lean().exec()) as Lean[]).map((p) => String(p.membershipId)));
    await this.s.notify(
      rows.filter((r) => !optedOut.has(String(r._id))).map((r) => String(r.userId)),
      { title, message, link: `/organizations/${String(c.organizationId)}/my-invitations`, entityId: String(c._id), entityType: 'invite_campaign' },
    );
  }

  async transition(organizationId: string, userId: string, id: string, action: 'pause' | 'resume' | 'end' | 'cancel' | 'archive', body: Lean) {
    await this.s.require(organizationId, userId, ChurchPermission.ManageCampaigns);
    const org = await this.s.organization(organizationId);
    const c = await this.load(org._id, id);
    const status = this.statusOf(c);
    const now = new Date();
    const reason = str(body?.reason, 300);
    let set: Lean;
    switch (action) {
      case 'pause':
        if (status !== 'active' && status !== 'scheduled') throw new BadRequestException('Only scheduled or active campaigns can be paused.');
        set = { status: 'paused' };
        break;
      case 'resume':
        if (status !== 'paused') throw new BadRequestException('Only paused campaigns can be resumed.');
        set = { status: scheduledStatus('scheduled', c.startAt, c.endAt, now) };
        if (set.status === 'completed') throw new BadRequestException('The end date has passed. End the campaign instead.');
        break;
      case 'end':
        if (!['active', 'paused', 'scheduled'].includes(status)) throw new BadRequestException('This campaign is not running.');
        set = { status: 'completed', endAt: c.endAt && c.endAt < now ? c.endAt : now };
        break;
      case 'cancel':
        if (!['draft', 'scheduled', 'active', 'paused'].includes(status)) throw new BadRequestException('This campaign cannot be cancelled.');
        if (!reason) throw new BadRequestException('Give a reason for cancelling.');
        set = { status: 'cancelled' };
        break;
      case 'archive':
        if (!['completed', 'cancelled'].includes(status)) throw new BadRequestException('Only completed or cancelled campaigns can be archived.');
        set = { status: 'archived' };
        break;
    }
    await this.touch(c._id, set, userId, action, reason);
    await this.s.audit(org._id, userId, { action: `campaign.${action}`, targetType: 'invite_campaign', targetId: String(c._id), targetLabel: c.name, before: { status }, after: { status: set.status }, details: reason });
    return this.get(organizationId, userId, id);
  }

  /* =============================================================== results */

  /** Standings with names (admins). Hidden names stay visible to admins but are marked. */
  async results(organizationId: string, userId: string, id: string) {
    await this.s.require(organizationId, userId, ChurchPermission.ViewInvitations);
    const org = await this.s.organization(organizationId);
    const c = await this.load(org._id, id);
    const list = await this.standings(c);
    const names = await this.s.memberCards(org._id, list.map((s) => s.inviterId));
    const awards = (await this.s.awardModel.find({ organizationId: org._id, campaignId: c._id }).select('membershipId title status').lean().exec()) as Lean[];
    const flagged = await this.s.invitationModel.countDocuments({ organizationId: org._id, campaignId: c._id, flags: { $elemMatch: { resolved: false } } });
    return {
      campaign: await this.out(c, true),
      final: Boolean(c.results?.finalizedAt),
      flaggedRecords: flagged,
      standings: list.map((s) => ({
        ...s,
        member: { id: s.inviterId, name: names.get(s.inviterId)?.name ?? 'Member', avatarUrl: names.get(s.inviterId)?.avatarUrl ?? null, hideName: names.get(s.inviterId)?.hideName ?? false },
        awards: awards.filter((a) => String(a.membershipId) === s.inviterId).map((a) => ({ title: a.title, status: a.status })),
      })),
    };
  }

  /** Approve winners: freeze the standings and create the awards configured for positions / milestones. */
  async finalize(organizationId: string, userId: string, id: string, body: Lean) {
    await this.s.require(organizationId, userId, ChurchPermission.ApproveRewards);
    const org = await this.s.organization(organizationId);
    const settings = await this.s.settings(org._id);
    const c = await this.load(org._id, id);
    if (this.statusOf(c) !== 'completed') throw new BadRequestException('End the campaign before approving winners.');
    if (c.results?.finalizedAt) throw new BadRequestException('Winners were already approved.');
    const flagged = await this.s.invitationModel.countDocuments({ organizationId: org._id, campaignId: c._id, flags: { $elemMatch: { resolved: false } } });
    if (flagged > 0 && body?.confirmFlagged !== true) throw new BadRequestException(`${flagged} record(s) still need review. Review them, or confirm to finalize without them.`);
    const standings = await this.standings(c);
    const totals = await this.totals(c);
    const now = new Date();
    const res = await this.s.campaignModel
      .updateOne(
        { _id: c._id, 'results.finalizedAt': null },
        {
          $set: { 'results.finalizedAt': now, 'results.finalizedBy': new Types.ObjectId(userId), 'results.standings': standings, 'results.totals': totals, 'results.notes': str(body?.notes, 2000) },
          $push: { history: { at: now, by: new Types.ObjectId(userId), action: 'winners_approved' } },
        },
      )
      .exec();
    if (!res.modifiedCount) throw new BadRequestException('Winners were already approved.');

    // Awards from the campaign's prizes.
    const created: string[] = [];
    if (settings.rewardsEnabled) {
      const rewardIds = (c.prizes ?? []).map((p: Lean) => p.rewardId).filter(Boolean);
      const rewards = new Map<string, Lean>();
      if (rewardIds.length) for (const r of (await this.s.rewardModel.find({ _id: { $in: rewardIds }, organizationId: org._id }).lean().exec()) as Lean[]) rewards.set(String(r._id), r);
      for (const p of (c.prizes ?? []) as Lean[]) {
        const reward = p.rewardId ? rewards.get(String(p.rewardId)) : null;
        if (!reward || reward.status !== 'available' || reward.kind === 'none') continue;
        const winners = standings.filter((s) =>
          s.eligible && (p.kind === 'position' ? s.rank === p.position : p.kind === 'milestone' ? s.score >= p.milestone : s.score >= Math.max(1, rulesOf(c).minimum)),
        );
        for (const w of winners) {
          const id2 = await this.createAward(org, c, reward, w, p, settings.requireRewardApproval ? 'pending_review' : 'awarded', userId);
          if (id2) created.push(id2);
        }
      }
    }
    // Everyone who took part learns the results are final (their own result is on their page).
    const Membership = this.s.model('Membership');
    if (Membership && standings.length) {
      const ms = (await Membership.find({ _id: { $in: standings.map((x) => new Types.ObjectId(x.inviterId)) } }).select('_id userId').lean().exec()) as Lean[];
      const out = new Set(((await this.s.prefsModel.find({ organizationId: org._id, notifyCampaigns: false }).select('membershipId').lean().exec()) as Lean[]).map((p) => String(p.membershipId)));
      await this.s.notify(
        ms.filter((x) => !out.has(String(x._id))).map((x) => String(x.userId)),
        { title: 'Campaign results are final', message: `The results of "${c.name}" are final.`, link: `/organizations/${String(org._id)}/my-invitations/campaigns`, entityId: String(c._id), entityType: 'invite_campaign' },
      );
    }
    await this.s.audit(org._id, userId, { action: 'campaign.winners_approved', targetType: 'invite_campaign', targetId: String(c._id), targetLabel: c.name, details: `${standings.length} ranked, ${created.length} award(s)` });
    return this.results(organizationId, userId, id);
  }

  async createAward(org: Lean, c: Lean | null, reward: Lean, w: { inviterId: string; rank?: number; score?: number }, p: Lean | null, status: 'pending_review' | 'awarded', userId: string): Promise<string | null> {
    const Membership = this.s.model('Membership');
    const m = Membership ? ((await Membership.findById(w.inviterId).select('userId').lean().exec()) as Lean | null) : null;
    const now = new Date();
    const year = now.getUTCFullYear();
    for (let i = 0; i < 4; i++) {
      try {
        const doc = await this.s.awardModel.create({
          organizationId: org._id,
          rewardId: reward._id,
          campaignId: c?._id ?? null,
          membershipId: new Types.ObjectId(w.inviterId),
          userId: m?.userId ?? null,
          title: p?.label || reward.name,
          description: reward.description || '',
          kind: reward.kind,
          position: w.rank ?? 0,
          score: w.score ?? 0,
          status,
          certificateNumber: `FK-${year}-${randomBytes(4).toString('hex').toUpperCase()}`,
          verifyToken: randomBytes(18).toString('base64url'),
          awardedAt: status === 'awarded' ? now : null,
          awardedBy: status === 'awarded' ? new Types.ObjectId(userId) : null,
          history: [{ at: now, by: new Types.ObjectId(userId), action: status }],
        });
        if (status === 'awarded' && m?.userId && (await this.s.wantsNotifications(org._id, w.inviterId))) {
          await this.s.notify([String(m.userId)], {
            title: 'You received a distinction',
            message: `${org.name} awarded you "${p?.label || reward.name}"${c ? ` for ${c.name}` : ''}.`,
            link: `/organizations/${String(org._id)}/my-invitations/achievements`,
            entityId: String(doc._id),
            entityType: 'invite_award',
          });
        }
        return String(doc._id);
      } catch (e: any) {
        if (e?.code !== 11000) throw e;
        if (String(e?.message ?? '').includes('organizationId')) return null; // already awarded this reward for this campaign
      }
    }
    return null;
  }

  /** Append a documented correction to final results (rankings are never silently changed). */
  async addCorrection(organizationId: string, userId: string, id: string, body: Lean) {
    await this.s.require(organizationId, userId, ChurchPermission.ApproveRewards);
    const org = await this.s.organization(organizationId);
    const c = await this.load(org._id, id);
    if (!c.results?.finalizedAt) throw new BadRequestException('Corrections are recorded on final results only.');
    const note = str(body?.note, 1000);
    if (!note) throw new BadRequestException('Describe the correction.');
    const entry = { at: new Date().toISOString(), by: userId, note };
    await this.s.campaignModel.updateOne({ _id: c._id }, { $push: { 'results.corrections': entry, history: { at: new Date(), by: new Types.ObjectId(userId), action: 'correction', note } } }).exec();
    await this.s.audit(org._id, userId, { action: 'campaign.results_corrected', targetType: 'invite_campaign', targetId: String(c._id), targetLabel: c.name, details: note });
    return this.results(organizationId, userId, id);
  }

  /* ================================================================== sweep */

  async sweep(now = new Date()): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      // Start / end by date.
      const moving = (await this.s.campaignModel.find({ status: { $in: ['scheduled', 'active'] } }).select('organizationId status startAt endAt name recurrence seriesId').limit(1000).lean().exec()) as Lean[];
      for (const c of moving) {
        const next = scheduledStatus(c.status, c.startAt, c.endAt, now);
        if (next === c.status) continue;
        const res = await this.s.campaignModel.updateOne({ _id: c._id, status: c.status }, { $set: { status: next }, $push: { history: { at: now, action: next === 'active' ? 'started' : 'completed', note: 'automatic' } } }).exec();
        if (!res.modifiedCount) continue;
        if (next === 'completed') await this.onCompleted(c, now);
      }
      // Ending within 24 hours: tell staff once.
      const ending = (await this.s.campaignModel
        .find({ status: 'active', endingNotifiedAt: null, endAt: { $gt: now, $lte: new Date(now.getTime() + DAY) } })
        .select('organizationId name endAt')
        .limit(200)
        .lean()
        .exec()) as Lean[];
      for (const c of ending) {
        const res = await this.s.campaignModel.updateOne({ _id: c._id, endingNotifiedAt: null }, { $set: { endingNotifiedAt: now } }).exec();
        if (!res.modifiedCount) continue;
        const settings = await this.s.settings(c.organizationId);
        if (!settings.notifyAdminsCampaignEnding) continue;
        const org = await this.s.organization(String(c.organizationId));
        await this.tellParticipants({ ...c, ...((await this.s.campaignModel.findById(c._id).select('participants').lean().exec()) as Lean) }, 'Campaign ending soon', `"${c.name}" ends within 24 hours.`);
        await this.s.notify(await this.s.staffUserIds(org), {
          title: 'Campaign ending soon',
          message: `"${c.name}" ends within 24 hours.`,
          link: `/organizations/${String(org._id)}/admin/invitations/campaigns/${String(c._id)}`,
          entityId: String(c._id),
          entityType: 'invite_campaign',
        });
      }
      if (now.getTime() - this.lastMilestoneCheck > 10 * 60_000) {
        this.lastMilestoneCheck = now.getTime();
        await this.milestones(now);
      }
    } finally {
      this.busy = false;
    }
  }

  /** Tell members once when they reach a milestone or their personal goal (actual qualifying activity). */
  async milestones(now = new Date()): Promise<number> {
    const rows = (await this.s.campaignModel
      .find({ status: 'active', $or: [{ 'prizes.kind': 'milestone' }, { 'goal.individualGoal': { $gt: 0 } }] })
      .limit(200)
      .lean()
      .exec()) as Lean[];
    let sent = 0;
    for (const c of rows) {
      if (this.statusOf(c, now) !== 'active') continue;
      const marks = [...new Set([...(c.prizes ?? []).filter((p: Lean) => p.kind === 'milestone').map((p: Lean) => Number(p.milestone)), Number(c.goal?.individualGoal ?? 0)].filter((n) => n > 0))];
      if (!marks.length) continue;
      const done = new Set<string>(c.milestoneNotices ?? []);
      const fresh: string[] = [];
      const standings = await this.standings(c);
      const Membership = this.s.model('Membership');
      for (const st of standings) {
        for (const mk of marks) {
          const key = `${st.inviterId}:${mk}`;
          if (st.score < mk || done.has(key)) continue;
          fresh.push(key);
          const m = Membership ? ((await Membership.findById(st.inviterId).select('userId').lean().exec()) as Lean | null) : null;
          if (m?.userId && (await this.s.wantsNotifications(c.organizationId, st.inviterId))) {
            await this.s.notify([String(m.userId)], {
              title: 'Milestone reached',
              message: `You reached ${mk} in "${c.name}". Thank you for inviting people!`,
              link: `/organizations/${String(c.organizationId)}/my-invitations/achievements`,
              entityId: String(c._id),
              entityType: 'invite_campaign',
            });
            sent++;
          }
        }
      }
      if (fresh.length) await this.s.campaignModel.updateOne({ _id: c._id }, { $addToSet: { milestoneNotices: { $each: fresh } } }).exec();
    }
    return sent;
  }

  private async onCompleted(c: Lean, now: Date) {
    const org = await this.s.organization(String(c.organizationId)).catch(() => null);
    if (!org) return;
    await this.s.notify(await this.s.staffUserIds(org), {
      title: 'Campaign completed',
      message: `"${c.name}" has ended. Review the provisional results and approve the winners.`,
      link: `/organizations/${String(org._id)}/admin/invitations/campaigns/${String(c._id)}`,
      entityId: String(c._id),
      entityType: 'invite_campaign',
    });
    // Recurring: schedule the next occurrence once.
    const occ = c.startAt && c.endAt ? nextOccurrence(new Date(c.startAt), new Date(c.endAt), c.recurrence?.freq ?? 'none', c.recurrence?.until ? new Date(c.recurrence.until) : null) : null;
    if (!occ) return;
    const seriesId = c.seriesId ?? c._id;
    if (await this.s.campaignModel.exists({ seriesId, startAt: occ.startAt })) return;
    const full = (await this.s.campaignModel.findById(c._id).lean().exec()) as Lean;
    const copy = { ...full };
    for (const k of ['_id', 'createdAt', 'updatedAt', '__v', 'results', 'history', 'endingNotifiedAt']) delete copy[k];
    await this.s.campaignModel.create({
      ...copy,
      seriesId,
      startAt: occ.startAt,
      endAt: occ.endAt,
      status: scheduledStatus('scheduled', occ.startAt, occ.endAt, now),
      participants: { ...(full.participants ?? {}), joinedIds: [] },
      history: [{ at: now, action: 'created', note: `Next occurrence of ${c.name}` }],
    });
  }

  /* ================================================================= member */

  async join(organizationId: string, userId: string, id: string) {
    const org = await this.s.organization(organizationId);
    await this.s.requireEnabled(org._id, 'campaignsEnabled');
    const m = await this.s.activeMembership(org._id, userId);
    const c = await this.load(org._id, id);
    const status = this.statusOf(c);
    if (c.visibility === 'private' || !['scheduled', 'active'].includes(status)) throw new ForbiddenException('This campaign is not open.');
    if (c.participants?.voluntary === false && !(await this.isParticipant(c, String(m._id)))) throw new ForbiddenException('This campaign is for selected members.');
    await this.s.campaignModel.updateOne({ _id: c._id }, { $addToSet: { 'participants.joinedIds': m._id } }).exec();
    return { joined: true };
  }
}
