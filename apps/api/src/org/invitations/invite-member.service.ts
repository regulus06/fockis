/**
 * InviteMemberService — the member portal's "My Invitations". Every query is
 * limited to the signed-in member's own active membership in this
 * organization; nothing here can change campaigns, rules, scores, attendance
 * or awards. Guests are shown by a privacy-safe label only.
 */

import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { Types } from 'mongoose';

import { buildCsv } from '../../events/registrations/xlsx-lite';
import { guestKeyOf, newToken, percentChange, purposesFor, scheduledStatus, sha, daysRemaining, type Purpose } from './invitations.logic';
import { type Lean } from './invitations.schemas';
import { InvitationsService } from './invitations.service';
import { InviteCampaignsService, rulesOf, rulesSummary } from './invite-campaigns.service';
import { InviteStore, iso, siteOrigin, str } from './invitations.store';

const DAY = 86_400_000;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;
const SHARE_CHANNELS = ['copy', 'native', 'whatsapp', 'sms', 'email', 'facebook', 'messenger', 'qr_png', 'qr_print'];
const CLAIMABLE = ['trophy', 'medal', 'gift_card', 'physical_prize', 'ticket_discount', 'membership_benefit', 'custom'];

/** What a member may see about a guest they invited. */
export function guestLabel(r: Lean, showNames: boolean): { label: string; initials: string } {
  const own = String(r.inviterLabel ?? '').trim();
  let label = own;
  if (!label && showNames && r.guestName && r.guestName !== 'Anonymized guest') {
    const parts = String(r.guestName).trim().split(/\s+/);
    label = parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1].charAt(0).toUpperCase()}.` : parts[0];
  }
  if (!label) label = `Guest ${String(r.reference ?? '').slice(-4)}`;
  const initials = label
    .split(/\s+/)
    .map((w) => w.charAt(0))
    .join('')
    .replace(/[^A-Za-z0-9]/g, '')
    .slice(0, 2)
    .toUpperCase() || 'G';
  return { label, initials };
}

/** Member-facing reward status (adds "available to claim" and "expired"). */
export function rewardStatus(a: Lean, reward: Lean | null, now = new Date()): string {
  if (a.status === 'pending_review') return 'pending_approval';
  if (a.status === 'cancelled') return 'cancelled';
  if (a.status === 'distributed') return 'distributed';
  if (a.status === 'claimed') return 'claimed';
  if (reward?.expiresAt && new Date(reward.expiresAt) < now) return 'expired';
  return CLAIMABLE.includes(String(a.kind)) ? 'available_to_claim' : 'awarded';
}

@Injectable()
export class InviteMemberService {
  constructor(
    private readonly s: InviteStore,
    private readonly invitations: InvitationsService,
    private readonly campaigns: InviteCampaignsService,
  ) {}

  /* ================================================================ context */

  private async ctx(organizationId: string, userId: string) {
    const org = await this.s.organization(organizationId);
    const settings = await this.s.settings(org._id);
    if (!settings.enabled) throw new ForbiddenException('Invitations are turned off for this organization.');
    const m = await this.s.activeMembership(org._id, userId);
    return { org, settings, m };
  }

  /** Period from the member's filter: month, year (or a given year), all, custom. */
  private period(q: Lean): { from: Date | null; to: Date | null; prev: { from: Date; to: Date } | null; label: string } {
    const now = new Date();
    const D = /^\d{4}-\d{2}-\d{2}$/;
    const p = String(q.period ?? 'month');
    if (p === 'custom' && D.test(String(q.from ?? '')) && D.test(String(q.to ?? ''))) {
      const from = new Date(`${q.from}T00:00:00Z`);
      const to = new Date(new Date(`${q.to}T00:00:00Z`).getTime() + DAY);
      if (to <= from) throw new BadRequestException('The end date must be after the start date.');
      const len = to.getTime() - from.getTime();
      return { from, to, prev: { from: new Date(from.getTime() - len), to: from }, label: 'previous period' };
    }
    if (p === 'all') return { from: null, to: null, prev: null, label: '' };
    if (p === 'year' || /^\d{4}$/.test(String(q.year ?? ''))) {
      const y = /^\d{4}$/.test(String(q.year ?? '')) ? Number(q.year) : now.getUTCFullYear();
      const from = new Date(Date.UTC(y, 0, 1));
      const end = new Date(Date.UTC(y + 1, 0, 1));
      const to = end > now ? now : end;
      const pf = new Date(Date.UTC(y - 1, 0, 1));
      return { from, to: end > now ? new Date(now.getTime() + 1) : end, prev: { from: pf, to: new Date(pf.getTime() + (to.getTime() - from.getTime())) }, label: end > now ? `same period of ${y - 1}` : String(y - 1) };
    }
    // Current month vs the same days of last month.
    const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const pf = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    const len = now.getTime() - from.getTime();
    return { from, to: new Date(now.getTime() + 1), prev: { from: pf, to: new Date(Math.min(pf.getTime() + len + 1, from.getTime())) }, label: 'last month' };
  }

  private mine(orgId: Types.ObjectId, mId: Types.ObjectId, q: Lean): Lean {
    const f: Lean = { organizationId: orgId, inviterMembershipId: mId, archivedAt: null };
    const id = (k: string) => (q[k] && Types.ObjectId.isValid(String(q[k])) ? new Types.ObjectId(String(q[k])) : null);
    if (id('campaignId')) f.campaignId = id('campaignId');
    if (id('eventId')) f.eventId = id('eventId');
    if (typeof q.service === 'string' && q.service.trim()) f.service = q.service.trim().slice(0, 120);
    return f;
  }

  /* ============================================================= summary */

  /** Header data: organization, feature switches, links, preferences, all-time totals. */
  async summary(organizationId: string, userId: string) {
    const org = await this.s.organization(organizationId);
    const settings = await this.s.settings(org._id);
    if (!settings.enabled) return { enabled: false, organization: { id: String(org._id), name: org.name, logoUrl: org.logoUrl ?? null } };
    const m = await this.s.activeMembership(org._id, userId);
    const links = (await this.s.linkModel.find({ organizationId: org._id, kind: 'member', membershipId: m._id, revokedAt: null }).sort({ createdAt: -1 }).limit(50).lean().exec()) as Lean[];
    const prefs = (await this.s.prefsModel.findOne({ organizationId: org._id, membershipId: m._id }).lean().exec()) as Lean | null;
    return {
      enabled: true,
      organization: { id: String(org._id), name: org.name, logoUrl: org.logoUrl ?? null, type: org.organizationType ?? null },
      memberLinksEnabled: settings.memberLinksEnabled,
      qrEnabled: settings.qrEnabled,
      campaignsEnabled: settings.campaignsEnabled,
      rewardsEnabled: settings.rewardsEnabled,
      leaderboardVisible: settings.leaderboardEnabled && settings.leaderboardVisibleToMembers,
      publicRecognition: settings.publicRecognition,
      links: await this.invitations.linksOut(org._id, links),
      prefs: { hideName: Boolean(prefs?.hideName), notify: prefs?.notify !== false, notifyCampaigns: prefs?.notifyCampaigns !== false },
    };
  }

  /* ============================================================== stats */

  async stats(organizationId: string, userId: string, q: Lean) {
    const { org, settings, m } = await this.ctx(organizationId, userId);
    const base = this.mine(org._id, m._id, q);
    const p = this.period(q);
    const fields: Record<string, string> = {
      invitationsSent: 'sentAt',
      accepted: 'acceptedAt',
      registrations: 'registeredAt',
      guestsAttended: 'attendedAt',
      membershipRequests: 'membershipRequestedAt',
      becameMembers: 'membershipApprovedAt',
    };
    const count = (field: string, from: Date | null, to: Date | null) =>
      this.s.invitationModel.countDocuments({ ...base, revokedAt: null, [field]: from && to ? { $gte: from, $lt: to } : { $ne: null } });
    const first = (await this.s.invitationModel.findOne({ organizationId: org._id, inviterMembershipId: m._id }).sort({ createdAt: 1 }).select('createdAt').lean().exec()) as Lean | null;
    const comparable = Boolean(p.prev && first && new Date(first.createdAt) < p.prev.to);
    const cards: Record<string, { value: number; previous: number | null; change: number | null }> = {};
    for (const [k, f] of Object.entries(fields)) {
      const value = await count(f, p.from, p.to);
      const previous = comparable && p.prev ? await count(f, p.prev.from, p.prev.to) : null;
      cards[k] = { value, previous, change: previous === null ? null : percentChange(value, previous) };
    }
    const shares = (await this.s.linkModel.find({ organizationId: org._id, membershipId: m._id }).select('shares opens').lean().exec()) as Lean[];
    const shared = shares.reduce((n, l) => n + Object.values((l.shares ?? {}) as Record<string, number>).reduce((a, b) => a + (Number(b) || 0), 0), 0);
    const opens = shares.reduce((n, l) => n + (Number(l.opens) || 0), 0);
    const recentRows = (await this.s.invitationModel.find({ ...base }).sort({ lastActivityAt: -1, createdAt: -1 }).limit(6).lean().exec()) as Lean[];
    return {
      period: { from: iso(p.from), to: iso(p.to), comparedWith: comparable && p.prev ? { from: iso(p.prev.from), to: iso(p.prev.to), label: p.label } : null },
      cards,
      linkActivity: { shared, opens },
      recent: await this.guestsOut(org._id, recentRows, settings.showGuestNamesToInviters),
    };
  }

  /* ================================================================ guests */

  async guestsOut(orgId: Types.ObjectId, rows: Lean[], showNames: boolean) {
    const eIds = [...new Set(rows.map((r) => String(r.eventId ?? '')).filter(Boolean))].map((x) => new Types.ObjectId(x));
    const cIds = [...new Set(rows.map((r) => String(r.campaignId ?? '')).filter(Boolean))].map((x) => new Types.ObjectId(x));
    const events = new Map<string, string>();
    const campaigns = new Map<string, string>();
    const Event = this.s.model('Event');
    if (eIds.length && Event) for (const e of (await Event.find({ _id: { $in: eIds } }).select('title').lean().exec()) as Lean[]) events.set(String(e._id), e.title);
    if (cIds.length) for (const c of (await this.s.campaignModel.find({ _id: { $in: cIds } }).select('name').lean().exec()) as Lean[]) campaigns.set(String(c._id), c.name);
    return rows.map((r) => {
      const g = guestLabel(r, showNames);
      return {
        reference: r.reference,
        guest: g.label,
        initials: g.initials,
        purpose: r.purpose,
        event: r.eventId ? (events.get(String(r.eventId)) ?? 'Event') : null,
        service: r.service || null,
        campaign: r.campaignId ? (campaigns.get(String(r.campaignId)) ?? 'Campaign') : null,
        stage: r.stage,
        invitedAt: iso(r.sentAt ?? r.createdAt),
        registered: Boolean(r.registeredAt),
        registeredAt: iso(r.registeredAt),
        attended: Boolean(r.attendedAt),
        attendedAt: iso(r.attendedAt),
        membership: r.membershipApprovedAt ? 'approved' : r.membershipRequestedAt ? 'requested' : null,
        // Only "under review" — never why (flags may concern the member themselves).
        underReview: (r.flags ?? []).some((f: Lean) => !f.resolved),
        lastActivityAt: iso(r.lastActivityAt ?? r.updatedAt ?? r.createdAt),
      };
    });
  }

  async guests(organizationId: string, userId: string, q: Lean) {
    const { org, settings, m } = await this.ctx(organizationId, userId);
    const f = this.mine(org._id, m._id, q);
    const stages = ['created', 'opened', 'sent', 'accepted', 'registered', 'attended', 'membership_requested', 'membership_approved', 'declined', 'expired', 'revoked'];
    if (stages.includes(String(q.status))) f.stage = q.status;
    if (q.attendance === 'yes') f.attendedAt = { $ne: null };
    if (q.attendance === 'no') f.attendedAt = null;
    const D = /^\d{4}-\d{2}-\d{2}$/;
    if (/^\d{4}$/.test(String(q.year ?? ''))) {
      const y = Number(q.year);
      const mo = /^(1[0-2]|[1-9])$/.test(String(q.month ?? '')) ? Number(q.month) - 1 : null;
      f.createdAt = mo === null ? { $gte: new Date(Date.UTC(y, 0, 1)), $lt: new Date(Date.UTC(y + 1, 0, 1)) } : { $gte: new Date(Date.UTC(y, mo, 1)), $lt: new Date(Date.UTC(y, mo + 1, 1)) };
    } else if (D.test(String(q.from ?? '')) || D.test(String(q.to ?? ''))) {
      f.createdAt = {
        ...(D.test(String(q.from ?? '')) ? { $gte: new Date(`${q.from}T00:00:00Z`) } : {}),
        ...(D.test(String(q.to ?? '')) ? { $lt: new Date(new Date(`${q.to}T00:00:00Z`).getTime() + DAY) } : {}),
      };
    }
    const search = str(q.search, 60);
    if (search) {
      const rx = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      // Only what the member can already see: their own label for the guest, or the reference.
      f.$or = [{ reference: rx }, { inviterLabel: rx }];
    }
    const page = Math.max(1, Number(q.page) || 1);
    const pageSize = Math.min(50, Math.max(1, Number(q.pageSize) || 15));
    const [rows, total] = await Promise.all([
      this.s.invitationModel.find(f).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean().exec() as Promise<Lean[]>,
      this.s.invitationModel.countDocuments(f),
    ]);
    return { items: await this.guestsOut(org._id, rows, settings.showGuestNamesToInviters), total, page, pageSize };
  }

  /* =============================================================== options */

  /** Purposes and the organization's own destinations a member may invite to. */
  async options(organizationId: string, userId: string) {
    const { org, settings, m } = await this.ctx(organizationId, userId);
    const now = new Date();
    const Branch = this.s.model('Branch');
    const Event = this.s.model('Event');
    const Dept = this.s.model('Department');
    const Prefs = this.s.model('OrganizationPreferences');
    const [branches, events, programs, prefs] = await Promise.all([
      Branch ? (Branch.find({ organizationId: org._id }).select('name serviceTimes').sort({ isMainLocation: -1, name: 1 }).limit(100).lean().exec() as Promise<Lean[]>) : Promise.resolve([] as Lean[]),
      Event
        ? (Event.find({
            organizationId: org._id,
            visibility: 'public',
            isArchived: { $ne: true },
            isDraft: { $ne: true },
            isCancelled: { $ne: true },
            endDate: { $gte: now },
            $or: [{ publishAt: null }, { publishAt: { $exists: false } }, { publishAt: { $lte: now } }],
          })
            .select('title startDate isOnline locationName')
            .sort({ startDate: 1 })
            .limit(100)
            .lean()
            .exec() as Promise<Lean[]>)
        : Promise.resolve([] as Lean[]),
      Dept ? (Dept.find({ organizationId: org._id }).select('name').sort({ name: 1 }).limit(200).lean().exec() as Promise<Lean[]>) : Promise.resolve([] as Lean[]),
      Prefs ? (Prefs.findOne({ organizationId: org._id }).select('allowMembershipRequests').lean().exec() as Promise<Lean | null>) : Promise.resolve(null),
    ]);
    const campaigns = await this.openCampaigns(org, m);
    const membershipOpen = (prefs as Lean | null)?.allowMembershipRequests !== false;
    const purposes = purposesFor(org.organizationType, org.name).filter((p) => {
      if (p.needs === 'event') return events.length > 0;
      if (p.needs === 'online_event') return events.some((e) => e.isOnline);
      if (p.needs === 'service') return branches.some((b) => (b.serviceTimes ?? []).length > 0);
      if (p.needs === 'program') return programs.length > 0;
      if (p.needs === 'campaign') return settings.campaignsEnabled && campaigns.length > 0;
      if (p.target === 'membership') return membershipOpen;
      return true;
    });
    return {
      organization: { id: String(org._id), name: org.name, logoUrl: org.logoUrl ?? null },
      memberLinksEnabled: settings.memberLinksEnabled,
      qrEnabled: settings.qrEnabled,
      emailAvailable: true,
      purposes,
      branches: branches.map((b) => ({ id: String(b._id), name: b.name, services: (b.serviceTimes ?? []).map(String).filter(Boolean) })),
      events: events.map((e) => ({ id: String(e._id), title: e.title, startDate: iso(e.startDate), online: Boolean(e.isOnline), location: e.isOnline ? 'Online' : e.locationName || '' })),
      programs: programs.map((d) => ({ id: String(d._id), name: d.name })),
      campaigns: campaigns.map((c) => ({ id: String(c._id), name: c.name, endAt: iso(c.endAt), joined: c.__joined })),
    };
  }

  /** Scheduled / active campaigns this member may take part in (eligible, or open to volunteers). */
  private async openCampaigns(org: Lean, m: Lean): Promise<Lean[]> {
    const now = new Date();
    const rows = (await this.s.campaignModel.find({ organizationId: org._id, status: { $in: ['scheduled', 'active'] }, visibility: { $ne: 'private' } }).sort({ endAt: 1 }).limit(50).lean().exec()) as Lean[];
    const out: Lean[] = [];
    for (const c of rows) {
      if (!['scheduled', 'active'].includes(scheduledStatus(c.status, c.startAt, c.endAt, now))) continue;
      const joined = (c.participants?.joinedIds ?? []).some((x: unknown) => String(x) === String(m._id));
      const eligible = joined || (await this.campaigns.isParticipant(c, String(m._id)));
      if (eligible || c.participants?.voluntary !== false) out.push({ ...c, __joined: eligible });
    }
    return out;
  }

  /* ============================================================ invitations */

  /** Create a personal invitation: a link for the chosen purpose, optionally for a named guest (and emailed). */
  async createInvitation(organizationId: string, userId: string, body: Lean) {
    const { org, settings, m } = await this.ctx(organizationId, userId);
    if (!settings.memberLinksEnabled) throw new ForbiddenException('Member invitation links are turned off for this organization.');
    const purpose: Purpose | undefined = purposesFor(org.organizationType, org.name).find((p) => p.key === body?.purpose);
    if (!purpose) throw new BadRequestException('Choose what you are inviting them to.');

    // Destination: only this organization's own, guest-accessible records.
    let campaign: Lean | null = null;
    let target: Lean | null = null;
    if (purpose.needs === 'campaign' || body?.campaignId) {
      const open = await this.openCampaigns(org, m);
      campaign = open.find((c) => String(c._id) === String(body?.campaignId)) ?? null;
      if (!campaign) throw new BadRequestException('Choose a campaign that is open to you.');
      if (!campaign.__joined) {
        await this.s.campaignModel.updateOne({ _id: campaign._id }, { $addToSet: { 'participants.joinedIds': m._id } }).exec();
      }
    }
    if (purpose.needs !== 'campaign') {
      const raw: Lean = { type: purpose.target };
      if (purpose.needs === 'event' || purpose.needs === 'online_event') {
        const Event = this.s.model('Event');
        const e = Event
          ? ((await Event.findOne({ _id: this.s.oid(body?.eventId, 'event'), organizationId: org._id, visibility: 'public', isCancelled: { $ne: true }, isArchived: { $ne: true }, endDate: { $gte: new Date() } })
              .select('_id isOnline')
              .lean()
              .exec()) as Lean | null)
          : null;
        if (!e || (purpose.needs === 'online_event' && !e.isOnline)) throw new BadRequestException('Choose an upcoming public event of this organization.');
        raw.eventId = e._id;
      }
      if (body?.branchId) raw.branchId = body.branchId;
      if (purpose.needs === 'service') {
        if (!str(body?.service, 120)) throw new BadRequestException('Choose the service.');
        raw.service = str(body.service, 120);
      }
      if (purpose.needs === 'program' && body?.departmentId) raw.departmentId = body.departmentId;
      target = await this.invitations.cleanTarget(org._id, raw, purpose.target);
    }

    const firstName = str(body?.firstName, 60);
    const lastName = str(body?.lastName, 60);
    const email = str(body?.email, 254).toLowerCase();
    const note = str(body?.message, 500);
    const name = [firstName, lastName].filter(Boolean).join(' ');
    if (email && !EMAIL_RE.test(email)) throw new BadRequestException('Enter a valid email address, or leave it empty.');

    // Email it (a confirmed delivery counts as "sent").
    if (body?.send === true) {
      if (!email) throw new BadRequestException('Enter their email address to send the invitation.');
      await this.invitations.sendEmail(organizationId, userId, { email, name, message: note, campaignId: campaign ? String(campaign._id) : undefined }, { target });
      const link = await this.invitations.memberLinkFor(org._id, m, campaign, target, userId);
      return { sent: true, link: (await this.invitations.linksOut(org._id, [link]))[0], url: this.invitations.linkUrl(link.token), personal: false };
    }

    const link = await this.invitations.memberLinkFor(org._id, m, campaign, target, userId);
    const linkOut = (await this.invitations.linksOut(org._id, [link]))[0];
    if (!name && !email) return { sent: false, link: linkOut, url: this.invitations.linkUrl(link.token), personal: false };

    // A named guest: a personal invitation ("created") with its own one-time token.
    const now = new Date();
    const today = await this.s.invitationModel.countDocuments({ organizationId: org._id, inviterMembershipId: m._id, createdByMember: true, createdAt: { $gte: new Date(now.getTime() - DAY) } });
    if (today >= 50) throw new BadRequestException('You can prepare up to 50 personal invitations a day.');
    const recipient = newToken();
    const runningCampaign = campaign && scheduledStatus(campaign.status, campaign.startAt, campaign.endAt, now) === 'active' ? campaign : null;
    const campaignKey = runningCampaign ? String(runningCampaign._id) : 'none';
    const guestKey = email ? guestKeyOf({ email }) : `p:${randomBytes(9).toString('base64url')}`;
    if (email) {
      const existing = (await this.s.invitationModel.findOne({ organizationId: org._id, campaignKey, guestKey }).select('acceptedAt inviterMembershipId').lean().exec()) as Lean | null;
      if (existing?.acceptedAt) throw new ConflictException('This person has already responded to an invitation.');
      if (existing && existing.inviterMembershipId && String(existing.inviterMembershipId) !== String(m._id)) throw new ConflictException('Someone else has already invited this person.');
    }
    await this.s.invitationModel
      .updateOne(
        { organizationId: org._id, campaignKey, guestKey },
        {
          $set: { recipientTokenHash: sha(recipient), inviterLabel: name, note, linkId: link._id, lastActivityAt: now },
          $setOnInsert: {
            organizationId: org._id,
            reference: 'INV-' + randomBytes(5).toString('base64url').replace(/[-_]/g, 'X').toUpperCase().slice(0, 7),
            campaignKey,
            campaignId: runningCampaign?._id ?? null,
            inviterMembershipId: m._id,
            inviterUserId: m.userId ?? null,
            purpose: (target ?? campaign?.target)?.type ?? 'visitor_form',
            eventId: (target ?? campaign?.target)?.eventId ?? null,
            branchId: (target ?? campaign?.target)?.branchId ?? null,
            service: (target ?? campaign?.target)?.service ?? '',
            source: 'link',
            guestKey,
            guestEmail: email,
            stage: 'created',
            createdByMember: true,
          },
          $push: { history: { at: now, by: new Types.ObjectId(userId), action: 'created', note: 'Personal invitation prepared by the member' } },
        },
        { upsert: true },
      )
      .exec();
    return { sent: false, link: linkOut, url: `${this.invitations.linkUrl(link.token)}?r=${recipient}`, personal: true, guest: name || null };
  }

  /** The member's general link (or a campaign link). */
  async link(organizationId: string, userId: string, body: Lean) {
    const { org, settings, m } = await this.ctx(organizationId, userId);
    if (!settings.memberLinksEnabled) throw new ForbiddenException('Member invitation links are turned off for this organization.');
    let campaign: Lean | null = null;
    if (body?.campaignId) {
      campaign = (await this.openCampaigns(org, m)).find((c) => String(c._id) === String(body.campaignId)) ?? null;
      if (!campaign) throw new BadRequestException('Choose a campaign that is open to you.');
      if (!campaign.__joined) await this.s.campaignModel.updateOne({ _id: campaign._id }, { $addToSet: { 'participants.joinedIds': m._id } }).exec();
    }
    const link = await this.invitations.memberLinkFor(org._id, m, campaign, null, userId);
    return (await this.invitations.linksOut(org._id, [link]))[0];
  }

  /** The member started a share (WhatsApp, SMS, copy…). Counted apart from confirmed invitations. */
  async shared(organizationId: string, userId: string, linkId: string, body: Lean) {
    const { org, m } = await this.ctx(organizationId, userId);
    const channel = SHARE_CHANNELS.includes(String(body?.channel)) ? String(body.channel) : '';
    if (!channel) throw new BadRequestException('Unknown sharing channel.');
    const res = await this.s.linkModel.updateOne({ _id: this.s.oid(linkId, 'link'), organizationId: org._id, membershipId: m._id, revokedAt: null }, { $inc: { [`shares.${channel}`]: 1 }, $set: { lastSharedAt: new Date() } }).exec();
    if (!res.modifiedCount) throw new NotFoundException('Link not found.');
    return { ok: true };
  }

  /* ============================================================= campaigns */

  async campaignCards(organizationId: string, userId: string) {
    const { org, settings, m } = await this.ctx(organizationId, userId);
    if (!settings.campaignsEnabled) return { items: [], leaderboardVisible: false };
    const now = new Date();
    const rows = (await this.s.campaignModel
      .find({ organizationId: org._id, status: { $in: ['scheduled', 'active', 'paused', 'completed', 'archived'] }, visibility: { $ne: 'private' } })
      .sort({ endAt: -1 })
      .limit(60)
      .lean()
      .exec()) as Lean[];
    const rewardIds = rows.flatMap((c) => (c.prizes ?? []).map((p: Lean) => p.rewardId).filter(Boolean));
    const rewards = new Map<string, Lean>();
    if (rewardIds.length) for (const r of (await this.s.rewardModel.find({ _id: { $in: rewardIds } }).select('name imageUrl kind design').lean().exec()) as Lean[]) rewards.set(String(r._id), r);
    const lbVisible = settings.leaderboardEnabled && settings.leaderboardVisibleToMembers;
    const items: Lean[] = [];
    for (const c of rows) {
      const status = this.campaigns.statusOf(c, now);
      const joined = (c.participants?.joinedIds ?? []).some((x: unknown) => String(x) === String(m._id));
      const eligible = joined || (await this.campaigns.isParticipant(c, String(m._id)));
      // Finished campaigns only for those who took part.
      if (['completed', 'archived'].includes(status) && !eligible) continue;
      const standings = eligible ? await this.campaigns.standings(c) : [];
      const me = standings.find((x) => x.inviterId === String(m._id)) ?? null;
      const goal = Number(c.goal?.individualGoal ?? 0);
      const p = c.participants ?? {};
      items.push({
        id: String(c._id),
        name: c.name,
        description: c.description || '',
        coverUrl: c.coverUrl || null,
        status,
        startAt: iso(c.startAt),
        endAt: iso(c.endAt),
        daysRemaining: ['active', 'scheduled', 'paused'].includes(status) ? daysRemaining(c.endAt, now) : null,
        participating: eligible,
        canJoin: !eligible && p.voluntary !== false && ['scheduled', 'active'].includes(status),
        requirements: p.mode === 'all' ? 'Open to all active members.' : p.voluntary !== false ? 'For selected members; others may join voluntarily.' : 'For selected members only.',
        rules: rulesSummary(c),
        metric: rulesOf(c).metric,
        prizes: (c.prizes ?? []).map((pr: Lean) => {
          const r = pr.rewardId ? rewards.get(String(pr.rewardId)) : null;
          return {
            kind: pr.kind,
            position: pr.position,
            milestone: pr.milestone,
            title: pr.label || r?.name || '',
            imageUrl: r?.imageUrl || null,
            tier: r?.design?.tier || (pr.kind === 'position' ? (['gold', 'silver', 'bronze'][pr.position - 1] ?? 'none') : 'none'),
          };
        }),
        progress: eligible ? { score: me?.score ?? 0, goal, percent: goal > 0 ? Math.min(100, Math.round(((me?.score ?? 0) / goal) * 1000) / 10) : null, verifiedGuests: me?.verifiedGuests ?? 0, accepted: me?.accepted ?? 0 } : null,
        ranking: eligible && lbVisible && me ? { rank: me.rank, of: standings.length } : null,
        final: Boolean(c.results?.finalizedAt),
      });
    }
    const order: Record<string, number> = { active: 0, scheduled: 1, paused: 2, completed: 3, archived: 4 };
    items.sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9));
    return { items, leaderboardVisible: lbVisible };
  }

  async join(organizationId: string, userId: string, campaignId: string) {
    return this.campaigns.join(organizationId, userId, campaignId);
  }

  /** Member-visible leaderboard: names follow each member's choice and the organization's settings. */
  async leaderboard(organizationId: string, userId: string, campaignId: string) {
    const { org, settings, m } = await this.ctx(organizationId, userId);
    if (!settings.leaderboardEnabled || !settings.leaderboardVisibleToMembers) throw new ForbiddenException('The leaderboard is not shared with members.');
    const c = (await this.s.campaignModel.findOne({ _id: this.s.oid(campaignId, 'campaign'), organizationId: org._id, visibility: { $ne: 'private' }, status: { $ne: 'draft' } }).lean().exec()) as Lean | null;
    if (!c) throw new NotFoundException('Campaign not found.');
    const all = await this.campaigns.standings(c);
    const top = all.slice(0, settings.leaderboardSize);
    const mine = all.find((x) => x.inviterId === String(m._id)) ?? null;
    const shown = mine && !top.includes(mine) ? [...top, mine] : top;
    const names = await this.s.memberCards(org._id, shown.map((x) => x.inviterId));
    const awards = (await this.s.awardModel.find({ organizationId: org._id, campaignId: c._id, status: { $in: ['awarded', 'claimed', 'distributed'] } }).select('membershipId title').lean().exec()) as Lean[];
    return {
      campaign: { id: String(c._id), name: c.name, status: this.campaigns.statusOf(c), metric: rulesOf(c).metric, rules: rulesSummary(c) },
      final: Boolean(c.results?.finalizedAt),
      participants: all.length,
      items: shown.map((x) => {
        const card = names.get(x.inviterId);
        const me = x.inviterId === String(m._id);
        const hidden = !me && (settings.anonymousLeaderboard || card?.hideName);
        return {
          rank: x.rank,
          score: x.score,
          verifiedGuests: x.verifiedGuests,
          me,
          name: hidden ? 'Member' : (card?.name ?? 'Member'),
          avatarUrl: hidden ? null : (card?.avatarUrl ?? null),
          achievements: hidden ? [] : awards.filter((a) => String(a.membershipId) === x.inviterId).map((a) => a.title),
        };
      }),
    };
  }

  /* ========================================================== achievements */

  async achievements(organizationId: string, userId: string) {
    const { org, settings, m } = await this.ctx(organizationId, userId);
    const awards = (await this.s.awardModel.find({ organizationId: org._id, membershipId: m._id, status: { $ne: 'cancelled' } }).sort({ createdAt: -1 }).lean().exec()) as Lean[];
    const rewardIds = new Set(awards.map((a) => String(a.rewardId ?? '')));
    const campaignsActive = settings.campaignsEnabled ? (await this.campaignCards(organizationId, userId)).items.filter((c) => c.participating && ['active', 'scheduled', 'paused'].includes(c.status)) : [];
    const cNames = new Map<string, string>();
    const cIds = awards.map((a) => a.campaignId).filter(Boolean);
    if (cIds.length) for (const c of (await this.s.campaignModel.find({ _id: { $in: cIds } }).select('name').lean().exec()) as Lean[]) cNames.set(String(c._id), c.name);
    const rewardDocs = new Map<string, Lean>();
    const allRewards = (await this.s.rewardModel.find({ organizationId: org._id, status: { $ne: 'cancelled' } }).lean().exec()) as Lean[];
    allRewards.forEach((r) => rewardDocs.set(String(r._id), r));

    const items: Lean[] = [];
    // Earned or waiting for approval.
    for (const a of awards) {
      const r = a.rewardId ? rewardDocs.get(String(a.rewardId)) : null;
      items.push({
        key: `award:${String(a._id)}`,
        awardId: String(a._id),
        name: a.title,
        description: a.description || r?.description || '',
        imageUrl: r?.imageUrl || null,
        tier: r?.design?.tier || (a.position ? (['gold', 'silver', 'bronze'][a.position - 1] ?? 'none') : 'none'),
        requirement: r?.eligibility || (a.position ? `Finish in position ${a.position}` : ''),
        progress: null,
        campaign: a.campaignId ? (cNames.get(String(a.campaignId)) ?? null) : null,
        awardedAt: iso(a.awardedAt),
        status: a.status === 'pending_review' ? 'pending' : 'earned',
        certificate: a.status !== 'pending_review' && r?.certificate !== false,
        showOnProfile: Boolean(a.showOnProfile),
      });
    }
    // In progress: the prizes of campaigns the member takes part in.
    const ms: Lean[] = [];
    for (const c of campaignsActive) {
      const score = c.progress?.score ?? 0;
      for (const p of c.prizes as Lean[]) {
        if (!p.title) continue;
        const target = p.kind === 'milestone' ? p.milestone : p.kind === 'participation' ? 1 : 0;
        const already = items.some((i) => i.status !== 'locked' && i.name === p.title && i.campaign === c.name);
        if (already) continue;
        const item: Lean = {
          key: `prize:${c.id}:${p.kind}:${p.position}:${p.milestone}`,
          name: p.title,
          description: '',
          imageUrl: p.imageUrl,
          tier: p.tier,
          requirement: p.kind === 'position' ? `Finish in position ${p.position} of “${c.name}”` : p.kind === 'milestone' ? `${p.milestone} ${c.metric === 'verified_guests' ? 'verified guests' : 'qualifying guests'} in “${c.name}”` : `Qualify in “${c.name}”`,
          progress: target ? { value: Math.min(score, target), target } : c.ranking ? { value: c.ranking.rank, target: p.position, rank: true } : null,
          campaign: c.name,
          campaignId: c.id,
          awardedAt: null,
          status: score > 0 ? 'in_progress' : 'locked',
          certificate: false,
        };
        items.push(item);
        if (target && score < target) ms.push({ name: p.title, requirement: item.requirement, value: score, target, remaining: target - score, campaign: c.name, campaignId: c.id, metric: c.metric });
      }
      if (c.progress?.goal && score < c.progress.goal) {
        ms.push({ name: `Personal goal — ${c.name}`, requirement: `${c.progress.goal} ${c.metric === 'verified_guests' ? 'verified guests' : 'qualifying guests'}`, value: score, target: c.progress.goal, remaining: c.progress.goal - score, campaign: c.name, campaignId: c.id, metric: c.metric });
      }
    }
    // Other distinctions the organization offers (not yet earned).
    for (const r of allRewards) {
      if (r.status !== 'available' || rewardIds.has(String(r._id)) || r.kind === 'none') continue;
      if (items.some((i) => i.name === r.name)) continue;
      items.push({ key: `reward:${String(r._id)}`, name: r.name, description: r.description || '', imageUrl: r.imageUrl || null, tier: r.design?.tier || 'none', requirement: r.eligibility || '', progress: null, campaign: null, awardedAt: null, status: 'locked', certificate: false });
    }
    ms.sort((a, b) => a.remaining - b.remaining || a.target - b.target);
    return { items, nextMilestone: ms[0] ?? null, publicRecognition: settings.publicRecognition };
  }

  /* ================================================================ rewards */

  async rewards(organizationId: string, userId: string) {
    const { org, settings, m } = await this.ctx(organizationId, userId);
    if (!settings.rewardsEnabled) return { items: [], enabled: false };
    const awards = (await this.s.awardModel.find({ organizationId: org._id, membershipId: m._id }).sort({ createdAt: -1 }).lean().exec()) as Lean[];
    const rIds = awards.map((a) => a.rewardId).filter(Boolean);
    const rewards = new Map<string, Lean>();
    if (rIds.length) for (const r of (await this.s.rewardModel.find({ _id: { $in: rIds } }).lean().exec()) as Lean[]) rewards.set(String(r._id), r);
    const cIds = awards.map((a) => a.campaignId).filter(Boolean);
    const names = new Map<string, string>();
    if (cIds.length) for (const c of (await this.s.campaignModel.find({ _id: { $in: cIds } }).select('name').lean().exec()) as Lean[]) names.set(String(c._id), c.name);
    return {
      enabled: true,
      items: awards.map((a) => {
        const r = a.rewardId ? (rewards.get(String(a.rewardId)) ?? null) : null;
        const status = rewardStatus(a, r);
        return {
          id: String(a._id),
          name: a.title,
          kind: a.kind,
          imageUrl: r?.imageUrl || null,
          tier: r?.design?.tier || 'none',
          campaign: a.campaignId ? (names.get(String(a.campaignId)) ?? null) : null,
          awardedAt: iso(a.awardedAt),
          eligibility: r?.eligibility || '',
          status,
          expiresAt: iso(r?.expiresAt),
          instructions: status === 'pending_approval' || status === 'cancelled' ? '' : r?.instructions || '',
          value: r?.valueMinor ? { amountMinor: r.valueMinor, currency: r.currency || '' } : null,
          canClaim: status === 'available_to_claim',
          certificate: ['awarded', 'available_to_claim', 'claimed', 'distributed'].includes(status) && r?.certificate !== false,
          certificateNumber: ['pending_approval', 'cancelled'].includes(status) ? null : a.certificateNumber,
          verifyUrl: ['pending_approval', 'cancelled'].includes(status) ? null : `${siteOrigin()}/certificates/verify/${a.verifyToken}`,
          showOnProfile: Boolean(a.showOnProfile),
          claimedAt: iso(a.claimedAt),
          distributedAt: iso(a.distributedAt),
        };
      }),
    };
  }

  /** Claim an awarded reward (only claimable kinds, not expired). Money is never moved here. */
  async claim(organizationId: string, userId: string, awardId: string) {
    const { org, m } = await this.ctx(organizationId, userId);
    const a = (await this.s.awardModel.findOne({ _id: this.s.oid(awardId, 'award'), organizationId: org._id, membershipId: m._id }).lean().exec()) as Lean | null;
    if (!a) throw new NotFoundException('Reward not found.');
    const r = a.rewardId ? ((await this.s.rewardModel.findById(a.rewardId).lean().exec()) as Lean | null) : null;
    if (rewardStatus(a, r) !== 'available_to_claim') throw new BadRequestException('This reward cannot be claimed.');
    const now = new Date();
    const res = await this.s.awardModel.updateOne({ _id: a._id, status: 'awarded' }, { $set: { status: 'claimed', claimedAt: now }, $push: { history: { at: now, by: new Types.ObjectId(userId), action: 'claimed' } } }).exec();
    if (!res.modifiedCount) throw new BadRequestException('This reward was already claimed.');
    await this.s.notify(await this.s.staffUserIds(org), {
      title: 'Reward claimed',
      message: `A member claimed "${a.title}". Record the distribution when it is handed over.`,
      link: `/organizations/${String(org._id)}/admin/invitations/rewards`,
      entityId: String(a._id),
      entityType: 'invite_award',
    });
    return { claimed: true };
  }

  /* ================================================================ history */

  async history(organizationId: string, userId: string) {
    const { org, m } = await this.ctx(organizationId, userId);
    const recs = (await this.s.invitationModel
      .find({ organizationId: org._id, inviterMembershipId: m._id, archivedAt: null })
      .select('createdAt sentAt acceptedAt registeredAt attendedAt membershipRequestedAt membershipApprovedAt campaignId revokedAt')
      .lean()
      .exec()) as Lean[];
    const awards = (await this.s.awardModel.find({ organizationId: org._id, membershipId: m._id, status: { $ne: 'cancelled' } }).select('awardedAt claimedAt distributedAt status kind').lean().exec()) as Lean[];
    const joined = (await this.s.campaignModel.find({ organizationId: org._id, 'participants.joinedIds': m._id }).select('startAt createdAt').lean().exec()) as Lean[];
    const years = new Map<number, Lean>();
    const y = (d: unknown) => (d ? new Date(d as string).getUTCFullYear() : null);
    const get = (yr: number | null) => {
      if (yr === null) yr = new Date().getUTCFullYear();
      let t = years.get(yr);
      if (!t) {
        t = { year: yr, invitationsSent: 0, accepted: 0, registrations: 0, verifiedGuests: 0, membershipRequests: 0, approvedMemberships: 0, campaigns: new Set<string>(), distinctions: 0, rewardsReceived: 0 };
        years.set(yr, t);
      }
      return t;
    };
    for (const r of recs) {
      if (r.revokedAt) continue;
      const add = (d: unknown, k: string) => {
        const yr = y(d);
        if (yr) get(yr)[k]++;
      };
      add(r.sentAt, 'invitationsSent');
      add(r.acceptedAt, 'accepted');
      add(r.registeredAt, 'registrations');
      add(r.attendedAt, 'verifiedGuests');
      add(r.membershipRequestedAt, 'membershipRequests');
      add(r.membershipApprovedAt, 'approvedMemberships');
      if (r.campaignId) get(y(r.acceptedAt ?? r.createdAt)).campaigns.add(String(r.campaignId));
    }
    for (const c of joined) get(y(c.startAt ?? c.createdAt)).campaigns.add(String(c._id));
    for (const a of awards) {
      if (a.awardedAt && a.status !== 'pending_review') get(y(a.awardedAt)).distinctions++;
      const received = a.distributedAt ?? a.claimedAt;
      if (received) get(y(received)).rewardsReceived++;
    }
    return {
      years: [...years.values()]
        .sort((a, b) => b.year - a.year)
        .map((t) => ({ ...t, campaigns: undefined, campaignsParticipated: (t.campaigns as Set<string>).size })),
    };
  }

  /** The member's own yearly summaries (never a guest list). */
  async export(organizationId: string, userId: string) {
    const { org } = await this.ctx(organizationId, userId);
    const h = await this.history(organizationId, userId);
    const header = ['Year', 'Confirmed invitations sent', 'Accepted invitations', 'Guest registrations', 'Verified guests attended', 'Membership requests', 'Approved memberships', 'Campaigns participated in', 'Distinctions earned', 'Rewards received'];
    const rows = h.years.map((t: Lean) => [t.year, t.invitationsSent, t.accepted, t.registrations, t.verifiedGuests, t.membershipRequests, t.approvedMemberships, t.campaignsParticipated, t.distinctions, t.rewardsReceived]);
    const slug = String(org.name ?? 'organization').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'organization';
    return { filename: `${slug}-my-invitations.csv`, contentType: 'text/csv; charset=utf-8', body: buildCsv(header, rows as any) };
  }

  /* ================================================================= prefs */

  async prefs(organizationId: string, userId: string, body: Lean) {
    const { org, m } = await this.ctx(organizationId, userId);
    const set: Lean = {};
    for (const k of ['hideName', 'notify', 'notifyCampaigns']) if (typeof body?.[k] === 'boolean') set[k] = body[k];
    await this.s.prefsModel.updateOne({ organizationId: org._id, membershipId: m._id }, { $set: set, $setOnInsert: { organizationId: org._id, membershipId: m._id } }, { upsert: true }).exec();
    const p = (await this.s.prefsModel.findOne({ organizationId: org._id, membershipId: m._id }).lean().exec()) as Lean;
    return { hideName: Boolean(p.hideName), notify: p.notify !== false, notifyCampaigns: p.notifyCampaigns !== false };
  }
}
