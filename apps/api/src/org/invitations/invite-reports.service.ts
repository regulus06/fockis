/**
 * InviteReportsService — overview statistics (with honest period comparison),
 * the activity chart, leaderboards, annual reports, exports, and the member's
 * own "My Invitations" view. Everything is computed from stored records in the
 * organization's time zone; nothing is estimated.
 */

import { BadRequestException, Injectable } from '@nestjs/common';
import { Types } from 'mongoose';

import { buildCsv, buildXlsx } from '../../events/registrations/xlsx-lite';
import { ChurchPermission } from '../enums/permission.enum';
import { DEFAULT_RULES, EXPECT_ICONS, QUICK_DEFAULTS, QUICK_FIELDS, defaultExpectations, percentChange, previousPeriod, rankInviters, type RankRules } from './invitations.logic';
import { type Lean } from './invitations.schemas';
import { InvitationsService } from './invitations.service';
import { InviteCampaignsService } from './invite-campaigns.service';
import { InviteStore, iso, str } from './invitations.store';

const DAY = 86_400_000;
const FIELDS = {
  invitationsSent: 'sentAt',
  accepted: 'acceptedAt',
  registrations: 'registeredAt',
  guestsAttended: 'attendedAt',
  membershipRequests: 'membershipRequestedAt',
  becameMembers: 'membershipApprovedAt',
} as const;
type Field = keyof typeof FIELDS;

@Injectable()
export class InviteReportsService {
  constructor(
    private readonly s: InviteStore,
    private readonly invitations: InvitationsService,
    private readonly campaigns: InviteCampaignsService,
  ) {}

  /* ================================================================ filters */

  /** Records filter from the global filters (no date — dates apply per measure). */
  private async baseFilter(orgId: Types.ObjectId, q: Lean): Promise<Lean> {
    const f: Lean = { organizationId: orgId, revokedAt: null };
    const id = (k: string) => (q[k] && Types.ObjectId.isValid(String(q[k])) ? new Types.ObjectId(String(q[k])) : null);
    if (id('branchId')) f.branchId = id('branchId');
    if (id('eventId')) f.eventId = id('eventId');
    if (typeof q.service === 'string' && q.service.trim()) f.service = q.service.trim().slice(0, 120);
    if (id('memberId')) f.inviterMembershipId = id('memberId');
    if (id('campaignId')) f.campaignId = id('campaignId');
    if (id('departmentId')) {
      const ids = (await this.s.campaignModel.find({ organizationId: orgId, departmentId: id('departmentId') }).select('_id').lean().exec()) as Lean[];
      f.campaignId = f.campaignId ? (ids.some((c) => String(c._id) === String(f.campaignId)) ? f.campaignId : null) : { $in: ids.map((c) => c._id) };
      if (f.campaignId === null) f.campaignId = new Types.ObjectId(); // no match
    }
    return f;
  }

  /** The reporting period and the equivalent previous one. */
  private period(q: Lean): { from: Date; to: Date; prev: { from: Date; to: Date }; label: string } {
    const now = new Date();
    const D = /^\d{4}-\d{2}-\d{2}$/;
    if (D.test(String(q.from ?? '')) && D.test(String(q.to ?? ''))) {
      const from = new Date(`${q.from}T00:00:00Z`);
      const to = new Date(new Date(`${q.to}T00:00:00Z`).getTime() + DAY);
      if (to <= from) throw new BadRequestException('The end date must be after the start date.');
      if (to.getTime() - from.getTime() > 3 * 366 * DAY) throw new BadRequestException('Choose a period of at most three years.');
      return { from, to, prev: previousPeriod(from, to), label: 'previous period' };
    }
    const y = /^\d{4}$/.test(String(q.year ?? '')) ? Number(q.year) : now.getUTCFullYear();
    const from = new Date(Date.UTC(y, 0, 1));
    const end = new Date(Date.UTC(y + 1, 0, 1));
    const to = end > now ? new Date(Math.max(from.getTime() + DAY, now.getTime())) : end;
    // Same span of the previous year.
    const prevFrom = new Date(Date.UTC(y - 1, 0, 1));
    const prevTo = new Date(prevFrom.getTime() + (to.getTime() - from.getTime()));
    return { from, to, prev: { from: prevFrom, to: prevTo }, label: end > now ? `same period of ${y - 1}` : String(y - 1) };
  }

  private async countIn(base: Lean, field: string, from: Date, to: Date): Promise<number> {
    return this.s.invitationModel.countDocuments({ ...base, [field]: { $gte: from, $lt: to } });
  }

  /* =============================================================== overview */

  async overview(organizationId: string, userId: string, q: Lean) {
    await this.s.require(organizationId, userId, ChurchPermission.ViewInvitations);
    const org = await this.s.organization(organizationId);
    const settings = await this.s.settings(org._id);
    const base = await this.baseFilter(org._id, q);
    const p = this.period(q);
    // Is there any data before this period at all? (otherwise no comparison)
    const firstRecord = (await this.s.invitationModel.findOne({ organizationId: org._id }).sort({ createdAt: 1 }).select('createdAt').lean().exec()) as Lean | null;
    const comparable = Boolean(firstRecord && new Date(firstRecord.createdAt) < p.prev.to);

    const cards: Record<string, { value: number; previous: number | null; change: number | null }> = {};
    for (const [key, field] of Object.entries(FIELDS)) {
      const value = await this.countIn(base, field, p.from, p.to);
      const previous = comparable ? await this.countIn(base, field, p.prev.from, p.prev.to) : null;
      cards[key] = { value, previous, change: previous === null ? null : percentChange(value, previous) };
    }
    const uniqueGuests = (await this.s.invitationModel.distinct('guestKey', { ...base, acceptedAt: { $gte: p.from, $lt: p.to } })).length;
    const linkFilter: Lean = { organizationId: org._id, at: { $gte: p.from, $lt: p.to } };
    if (base.campaignId && base.campaignId instanceof Types.ObjectId) {
      linkFilter.linkId = { $in: ((await this.s.linkModel.find({ campaignId: base.campaignId }).select('_id').lean().exec()) as Lean[]).map((l) => l._id) };
    }
    const linkOpens = await this.s.openModel.countDocuments(linkFilter);
    const flagged = await this.s.invitationModel.countDocuments({ ...base, flags: { $elemMatch: { resolved: false } } });

    const recentRows = (await this.s.invitationModel.find({ ...base, archivedAt: null }).sort({ lastActivityAt: -1 }).limit(8).lean().exec()) as Lean[];
    const showGuests = (await this.s.can(organizationId, userId, ChurchPermission.ViewPrivateMemberInfo)) || (await this.s.can(organizationId, userId, ChurchPermission.ViewMembers));
    const recent = await this.invitations.recordsOut(org._id, recentRows, showGuests);

    const current = (await this.s.campaignModel.find({ organizationId: org._id, status: { $in: ['scheduled', 'active', 'paused'] } }).sort({ endAt: 1 }).limit(20).lean().exec()) as Lean[];
    const banner = await Promise.all(current.filter((c) => ['active', 'scheduled', 'paused'].includes(this.campaigns.statusOf(c))).map((c) => this.campaigns.out(c)));

    const rewardRows = (await this.s.rewardModel.find({ organizationId: org._id, status: 'available' }).sort({ position: 1, createdAt: -1 }).limit(3).lean().exec()) as Lean[];
    const campaignNames = new Map<string, string>();
    for (const c of (await this.s.campaignModel.find({ _id: { $in: rewardRows.map((r) => r.campaignId).filter(Boolean) } }).select('name').lean().exec()) as Lean[]) campaignNames.set(String(c._id), c.name);

    return {
      period: { from: iso(p.from), to: iso(p.to), comparedWith: comparable ? { from: iso(p.prev.from), to: iso(p.prev.to), label: p.label } : null },
      timeZone: await this.s.timeZone(org._id),
      settings: { enabled: settings.enabled, campaignsEnabled: settings.campaignsEnabled, memberLinksEnabled: settings.memberLinksEnabled, qrEnabled: settings.qrEnabled, leaderboardEnabled: settings.leaderboardEnabled, rewardsEnabled: settings.rewardsEnabled },
      cards,
      extra: { uniqueGuests, linkOpens, flagged },
      campaigns: banner,
      recent,
      showGuests,
      rewards: rewardRows.map((r) => ({ id: String(r._id), name: r.name, description: r.description || '', kind: r.kind, tier: r.design?.tier || 'none', imageUrl: r.imageUrl || null, eligibility: r.eligibility || '', campaign: r.campaignId ? (campaignNames.get(String(r.campaignId)) ?? null) : null })),
      can: {
        manageInvitations: await this.s.can(organizationId, userId, ChurchPermission.ManageInvitations),
        manageCampaigns: await this.s.can(organizationId, userId, ChurchPermission.ManageCampaigns),
        manageRewards: await this.s.can(organizationId, userId, ChurchPermission.ManageRewards),
        approveRewards: await this.s.can(organizationId, userId, ChurchPermission.ApproveRewards),
        export: await this.s.can(organizationId, userId, ChurchPermission.ExportInvitations),
        settings: await this.s.can(organizationId, userId, ChurchPermission.ManageInvitationSettings),
      },
    };
  }

  /* ================================================================== chart */

  async chart(organizationId: string, userId: string, q: Lean) {
    await this.s.require(organizationId, userId, ChurchPermission.ViewInvitations);
    const org = await this.s.organization(organizationId);
    const tz = await this.s.timeZone(org._id);
    const base = await this.baseFilter(org._id, q);
    const p = this.period(q);
    const unit = ['day', 'week', 'month', 'year'].includes(String(q.unit)) ? String(q.unit) : 'month';
    const span = p.to.getTime() - p.from.getTime();
    if (unit === 'day' && span > 400 * DAY) throw new BadRequestException('Choose a shorter period for a daily view.');
    const fmt = unit === 'year' ? '%Y' : unit === 'month' ? '%Y-%m' : '%Y-%m-%d';
    const series: Record<string, Record<string, number>> = {};
    for (const [key, field] of Object.entries(FIELDS)) {
      const rows = (await this.s.invitationModel
        .aggregate([
          { $match: { ...base, [field]: { $gte: p.from, $lt: p.to } } },
          { $group: { _id: { $dateToString: { format: fmt, date: { $dateTrunc: { date: `$${field}`, unit, timezone: tz, startOfWeek: 'monday' } }, timezone: tz } }, n: { $sum: 1 } } },
        ])
        .exec()) as Lean[];
      series[key] = Object.fromEntries(rows.map((r) => [String(r._id), r.n]));
    }
    // Every bucket in the period, including empty ones.
    const buckets: string[] = [];
    const seen = new Set<string>();
    const step = unit === 'day' || unit === 'week' ? DAY : 27 * DAY;
    for (let t = p.from.getTime(); t < p.to.getTime(); t += step) {
      const d = new Date(t);
      const local = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
      let k = unit === 'year' ? local.slice(0, 4) : unit === 'month' ? local.slice(0, 7) : local;
      if (unit === 'week') {
        const dd = new Date(`${local}T00:00:00Z`);
        const dow = (dd.getUTCDay() + 6) % 7;
        k = new Date(dd.getTime() - dow * DAY).toISOString().slice(0, 10);
      }
      if (!seen.has(k)) {
        seen.add(k);
        buckets.push(k);
      }
    }
    for (const s of Object.values(series)) for (const k of Object.keys(s)) if (!seen.has(k)) (seen.add(k), buckets.push(k));
    buckets.sort();
    return {
      unit,
      timeZone: tz,
      buckets,
      series: Object.fromEntries(Object.keys(FIELDS).map((k) => [k, buckets.map((b) => series[k][b] ?? 0)])),
    };
  }

  /** Totals per campaign or per location for the period. */
  async compare(organizationId: string, userId: string, q: Lean) {
    await this.s.require(organizationId, userId, ChurchPermission.ViewInvitations);
    const org = await this.s.organization(organizationId);
    const base = await this.baseFilter(org._id, q);
    const p = this.period(q);
    const by = q.by === 'branch' ? 'branchId' : 'campaignId';
    const groups: Record<string, Lean> = {};
    for (const [key, field] of Object.entries(FIELDS)) {
      const rows = (await this.s.invitationModel.aggregate([{ $match: { ...base, [field]: { $gte: p.from, $lt: p.to } } }, { $group: { _id: `$${by}`, n: { $sum: 1 } } }]).exec()) as Lean[];
      for (const r of rows) {
        const k = r._id ? String(r._id) : 'none';
        groups[k] = groups[k] ?? { id: k };
        groups[k][key] = r.n;
      }
    }
    const ids = Object.keys(groups).filter((k) => k !== 'none' && Types.ObjectId.isValid(k)).map((k) => new Types.ObjectId(k));
    const names = new Map<string, string>();
    const M = by === 'branchId' ? this.s.model('Branch') : this.s.campaignModel;
    if (ids.length && M) for (const r of (await M.find({ _id: { $in: ids } }).select('name').lean().exec()) as Lean[]) names.set(String(r._id), r.name);
    return {
      by: q.by === 'branch' ? 'branch' : 'campaign',
      items: Object.values(groups).map((g) => ({
        id: g.id,
        name: g.id === 'none' ? (by === 'branchId' ? 'No location' : 'No campaign') : (names.get(g.id) ?? '—'),
        ...Object.fromEntries(Object.keys(FIELDS).map((k) => [k, g[k] ?? 0])),
      })),
    };
  }

  /* ============================================================ leaderboard */

  async leaderboard(organizationId: string, userId: string, q: Lean) {
    await this.s.require(organizationId, userId, ChurchPermission.ViewInvitations);
    const org = await this.s.organization(organizationId);
    const settings = await this.s.settings(org._id);
    if (q.campaignId) return { kind: 'campaign', leaderboardEnabled: settings.leaderboardEnabled, ...(await this.campaigns.results(organizationId, userId, String(q.campaignId))) };
    const p = this.period(q);
    const rules: RankRules = { ...DEFAULT_RULES, metric: settings.defaultMetric, manualConfirmation: settings.acceptStaffConfirmation };
    const rows = (await this.s.invitationModel
      .find({ organizationId: org._id, inviterMembershipId: { $ne: null } })
      .select('inviterMembershipId sentAt acceptedAt registeredAt firstTime attendance flags revokedAt archivedAt')
      .lean()
      .exec()) as Lean[];
    const standings = rankInviters(
      rows.map((r) => ({
        inviterId: String(r.inviterMembershipId),
        sentAt: r.sentAt,
        acceptedAt: r.acceptedAt,
        registeredAt: r.registeredAt,
        firstTime: r.firstTime,
        attendance: (r.attendance ?? []).map((a: Lean) => ({ at: new Date(a.at), method: a.method, online: Boolean(a.online) })),
        flags: (r.flags ?? []).map((f: Lean) => ({ kind: f.kind, resolved: Boolean(f.resolved), excluded: Boolean(f.excluded) })),
        revoked: Boolean(r.revokedAt),
        archived: Boolean(r.archivedAt),
      })),
      rules,
      { from: p.from, to: p.to },
    );
    const names = await this.s.memberCards(org._id, standings.map((s) => s.inviterId));
    return {
      kind: 'period',
      leaderboardEnabled: settings.leaderboardEnabled,
      period: { from: iso(p.from), to: iso(p.to) },
      metric: rules.metric,
      standings: standings.map((s) => ({ ...s, member: { id: s.inviterId, name: names.get(s.inviterId)?.name ?? 'Member', avatarUrl: names.get(s.inviterId)?.avatarUrl ?? null, hideName: names.get(s.inviterId)?.hideName ?? false } })),
    };
  }

  /* ================================================================= annual */

  async annual(organizationId: string, userId: string, yearRaw: unknown) {
    await this.s.require(organizationId, userId, ChurchPermission.ViewInvitations);
    const org = await this.s.organization(organizationId);
    const year = /^\d{4}$/.test(String(yearRaw ?? '')) ? Number(yearRaw) : new Date().getUTCFullYear();
    const yearTotals = async (y: number) => {
      const from = new Date(Date.UTC(y, 0, 1));
      const to = new Date(Date.UTC(y + 1, 0, 1));
      const base = { organizationId: org._id, revokedAt: null };
      const t: Lean = {};
      for (const [key, field] of Object.entries(FIELDS)) t[key] = await this.countIn(base, field, from, to);
      t.uniqueGuests = (await this.s.invitationModel.distinct('guestKey', { ...base, acceptedAt: { $gte: from, $lt: to } })).length;
      t.firstTimeGuests = await this.s.invitationModel.countDocuments({ ...base, attendedAt: { $gte: from, $lt: to }, firstTime: true });
      t.completedCampaigns = await this.s.campaignModel.countDocuments({ organizationId: org._id, status: { $in: ['completed', 'archived'] }, endAt: { $gte: from, $lt: to } });
      t.campaignWinners = (await this.s.awardModel.distinct('membershipId', { organizationId: org._id, position: { $gt: 0 }, status: { $ne: 'cancelled' }, createdAt: { $gte: from, $lt: to } })).length;
      t.awardedDistinctions = await this.s.awardModel.countDocuments({ organizationId: org._id, status: { $in: ['awarded', 'claimed', 'distributed'] }, awardedAt: { $gte: from, $lt: to } });
      t.distributedRewards = await this.s.awardModel.countDocuments({ organizationId: org._id, distributedAt: { $gte: from, $lt: to } });
      return t;
    };
    const current = await yearTotals(year);
    const previous = await yearTotals(year - 1);
    const hasPrevious = Object.values(previous).some((v) => Number(v) > 0);
    const change = Object.fromEntries(Object.keys(current).map((k) => [k, hasPrevious ? percentChange(Number(current[k]), Number(previous[k])) : null]));
    const chart = await this.chart(organizationId, userId, { year: String(year), unit: 'month' });
    const campaigns = (await this.s.campaignModel
      .find({ organizationId: org._id, $or: [{ startAt: { $gte: new Date(Date.UTC(year, 0, 1)), $lt: new Date(Date.UTC(year + 1, 0, 1)) } }, { endAt: { $gte: new Date(Date.UTC(year, 0, 1)), $lt: new Date(Date.UTC(year + 1, 0, 1)) } }] })
      .sort({ startAt: 1 })
      .lean()
      .exec()) as Lean[];
    const top = await this.leaderboard(organizationId, userId, { year: String(year) });
    const years = new Set<number>([year]);
    const first = (await this.s.invitationModel.findOne({ organizationId: org._id }).sort({ createdAt: 1 }).select('createdAt').lean().exec()) as Lean | null;
    if (first) for (let y = new Date(first.createdAt).getUTCFullYear(); y <= new Date().getUTCFullYear(); y++) years.add(y);
    return {
      year,
      years: [...years].sort((a, b) => b - a),
      totals: current,
      previous: hasPrevious ? previous : null,
      change,
      chart,
      campaigns: await Promise.all(campaigns.map((c) => this.campaigns.out(c))),
      topInviters: (top.standings ?? []).slice(0, 10),
    };
  }

  /* ================================================================= export */

  async export(organizationId: string, userId: string, q: Lean): Promise<{ filename: string; contentType: string; body: Buffer | string }> {
    await this.s.require(organizationId, userId, ChurchPermission.ExportInvitations);
    const org = await this.s.organization(organizationId);
    const format = q.format === 'xlsx' ? 'xlsx' : 'csv';
    const slug = String(org.name ?? 'organization').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'organization';
    let header: string[];
    let rows: (string | number | null)[][];
    let name: string;
    if (q.type === 'annual') {
      const a = await this.annual(organizationId, userId, q.year);
      name = `invitations-${a.year}`;
      header = ['Measure', String(a.year), String(a.year - 1), 'Change %'];
      const labels: Record<string, string> = {
        invitationsSent: 'Confirmed invitations sent',
        uniqueGuests: 'Unique invited guests',
        accepted: 'Accepted invitations',
        registrations: 'Guest registrations',
        guestsAttended: 'Verified guest attendance',
        firstTimeGuests: 'First-time visitors',
        membershipRequests: 'Membership requests',
        becameMembers: 'Approved memberships',
        completedCampaigns: 'Completed campaigns',
        campaignWinners: 'Campaign winners',
        awardedDistinctions: 'Awarded distinctions',
        distributedRewards: 'Distributed rewards',
      };
      rows = Object.entries(labels).map(([k, label]) => [label, Number(a.totals[k] ?? 0), a.previous ? Number(a.previous[k] ?? 0) : null, a.change[k] ?? null]);
      rows.push([]);
      rows.push(['Month', 'Invitations sent', 'Accepted', 'Registrations', 'Verified attendance', 'Membership requests', 'Approved']);
      a.chart.buckets.forEach((b: string, i: number) => rows.push([b, a.chart.series.invitationsSent[i], a.chart.series.accepted[i], a.chart.series.registrations[i], a.chart.series.guestsAttended[i], a.chart.series.membershipRequests[i], a.chart.series.becameMembers[i]]));
    } else {
      await this.s.require(organizationId, userId, ChurchPermission.ViewInvitations);
      const showGuests = (await this.s.can(organizationId, userId, ChurchPermission.ViewPrivateMemberInfo)) || (await this.s.can(organizationId, userId, ChurchPermission.ViewMembers));
      const filter = this.invitations.recordFilter(org._id, q, showGuests);
      const list = (await this.s.invitationModel.find(filter).sort({ createdAt: -1 }).limit(20000).lean().exec()) as Lean[];
      const out = await this.invitations.recordsOut(org._id, list, showGuests);
      name = 'invitation-records';
      header = ['Invitation ID', 'Guest', 'Invited by', 'Campaign', 'Purpose', 'Event', 'Location', 'Service', 'Source', 'Status', 'Sent', 'Accepted', 'Registered', 'Attendance verified', 'Membership requested', 'Membership approved', 'Last activity', 'Needs review'];
      const d = (v: string | null) => (v ? v.slice(0, 10) : '');
      rows = out.map((r) => [
        r.reference,
        r.guestName ?? '(hidden)',
        r.inviter?.name ?? '',
        r.campaign?.name ?? '',
        r.purpose,
        r.event?.title ?? '',
        r.branch?.name ?? '',
        r.service,
        r.source,
        r.stage,
        d(r.sentAt),
        d(r.acceptedAt),
        d(r.registeredAt),
        d(r.attendedAt),
        d(r.membershipRequestedAt),
        d(r.membershipApprovedAt),
        d(r.lastActivityAt),
        r.flags.some((f) => !f.resolved) ? 'yes' : '',
      ]);
    }
    await this.s.audit(org._id, userId, { action: 'invitations.exported', targetType: 'invitations', targetLabel: `${name}.${format}`, details: `${rows.length} rows` });
    const filename = `${slug}-${name}.${format}`;
    return format === 'xlsx'
      ? { filename, contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', body: buildXlsx('Invitations', header, rows as any) }
      : { filename, contentType: 'text/csv; charset=utf-8', body: buildCsv(header, rows as any) };
  }

  /* =============================================================== settings */

  async getSettings(organizationId: string, userId: string) {
    await this.s.require(organizationId, userId, ChurchPermission.ViewInvitations);
    const org = await this.s.organization(organizationId);
    const settings = await this.s.settings(org._id);
    return {
      ...settings,
      whatToExpect: settings.whatToExpect ?? defaultExpectations(org.organizationType),
      whatToExpectCustom: Array.isArray(settings.whatToExpect),
      quickFields: { ...QUICK_DEFAULTS, ...(settings.quickFields ?? {}) },
      currency: settings.currency || (await this.s.orgCurrency(org._id)),
      canEdit: await this.s.can(organizationId, userId, ChurchPermission.ManageInvitationSettings),
    };
  }

  async updateSettings(organizationId: string, userId: string, body: Lean) {
    await this.s.require(organizationId, userId, ChurchPermission.ManageInvitationSettings);
    const org = await this.s.organization(organizationId);
    const before = await this.s.settings(org._id);
    const set: Lean = {};
    const bools = ['enabled', 'campaignsEnabled', 'memberLinksEnabled', 'qrEnabled', 'leaderboardEnabled', 'leaderboardVisibleToMembers', 'anonymousLeaderboard', 'rewardsEnabled', 'publicRecognition', 'acceptStaffConfirmation', 'notifyInviterOnRegistration', 'notifyInviterOnAttendance', 'notifyMembersOnPublish', 'notifyAdminsCampaignEnding', 'requireRewardApproval', 'showGuestNamesToInviters'];
    for (const k of bools) if (typeof body?.[k] === 'boolean') set[k] = body[k];
    const num = (k: string, min: number, max: number) => {
      if (body?.[k] === undefined) return;
      const n = Math.floor(Number(body[k]));
      if (!Number.isFinite(n) || n < min || n > max) throw new BadRequestException(`${k} must be between ${min} and ${max}.`);
      set[k] = n;
    };
    num('leaderboardSize', 3, 100);
    num('invitationExpiryDays', 0, 365);
    num('retentionYears', 0, 50);
    if (body?.defaultMetric !== undefined) set.defaultMetric = ['verified_guests', 'accepted', 'registrations', 'first_time', 'returning', 'invitations', 'attendances'].includes(body.defaultMetric) ? body.defaultMetric : 'verified_guests';
    if (body?.certificateSignatureName !== undefined) set.certificateSignatureName = str(body.certificateSignatureName, 80);
    if (body?.certificateSignatureTitle !== undefined) set.certificateSignatureTitle = str(body.certificateSignatureTitle, 80);
    if (body?.certificateAccent !== undefined) {
      const c = str(body.certificateAccent, 7);
      if (c && !/^#[0-9a-f]{6}$/i.test(c)) throw new BadRequestException('Certificate color must look like #D4AF37.');
      set.certificateAccent = c;
    }
    if (body?.currency !== undefined) {
      const c = str(body.currency, 3).toUpperCase();
      if (c && !/^[A-Z]{3}$/.test(c)) throw new BadRequestException('Choose a valid currency.');
      set.currency = c;
    }
    if (body?.whatToExpect !== undefined) {
      if (body.whatToExpect === null) set.whatToExpect = null;
      else {
        if (!Array.isArray(body.whatToExpect) || body.whatToExpect.length > 12) throw new BadRequestException('Up to 12 “What to expect” items.');
        set.whatToExpect = body.whatToExpect.map((x: Lean) => {
          const title = str(x?.title, 60);
          if (!title) throw new BadRequestException('Each “What to expect” item needs a title.');
          return { title, description: str(x?.description, 200), icon: EXPECT_ICONS.includes(String(x?.icon)) ? String(x.icon) : 'info', visible: x?.visible !== false };
        });
      }
    }
    if (body?.quickFields && typeof body.quickFields === 'object') {
      const q: Lean = {};
      for (const f of QUICK_FIELDS) {
        const v = String(body.quickFields[f] ?? '');
        if (['required', 'optional', 'hidden'].includes(v)) q[f] = v;
      }
      set.quickFields = q;
    }
    set.updatedBy = new Types.ObjectId(userId);
    await this.s.settingsModel.updateOne({ organizationId: org._id }, { $set: set, $setOnInsert: { organizationId: org._id } }, { upsert: true }).exec();
    const after = await this.s.settings(org._id);
    const changed = Object.keys(after).filter((k) => JSON.stringify(after[k]) !== JSON.stringify(before[k]));
    if (changed.length) {
      await this.s.audit(org._id, userId, {
        action: 'invitations.settings_updated',
        targetType: 'invitation_settings',
        before: Object.fromEntries(changed.map((k) => [k, before[k]])),
        after: Object.fromEntries(changed.map((k) => [k, after[k]])),
      });
    }
    return this.getSettings(organizationId, userId);
  }
}
