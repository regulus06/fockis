/**
 * InvitationsService — invitation links (personal, campaign, organization),
 * the public /invite page, attribution of guests coming from Fockis Connect,
 * event registrations and membership requests, the invitation records staff
 * work with, personal email invitations and the background sweep.
 *
 * Counting rules:
 *  - Opening a link only adds to the link's open count (one per network per day).
 *  - One record per guest per campaign (unique index) — duplicates update it.
 *  - Attendance is verified only by an event ticket check-in or a staff
 *    confirmation; each qualifying attendance has a unique key.
 *  - The first attribution wins; staff can correct it with a reason (audited).
 */

import { BadRequestException, ConflictException, ForbiddenException, GoneException, Injectable, NotFoundException, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { randomBytes } from 'crypto';
import { Types } from 'mongoose';

import { RegistrationMailer, escapeHtml } from '../../events/registrations/registration-mailer';
import { ChurchPermission } from '../enums/permission.enum';
import { MembershipStatus } from '../enums/membership-status.enum';
import { CODE_RE, TARGET_TYPES, TOKEN_RE, guestKeyOf, isBurst, newCode, newToken, normalizeCode, scheduledStatus, sha, type TargetType } from './invitations.logic';
import { type Lean } from './invitations.schemas';
import { InviteStore, iso, siteOrigin, str } from './invitations.store';

const DAY = 86_400_000;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;
const SWEEP_MS = 60_000;

export interface AttributionInput {
  organizationId: string;
  token?: string | null;
  code?: string | null;
  /** One-time token of a personal invitation a member prepared (?r= on the link). */
  recipient?: string | null;
  purpose: TargetType;
  source?: 'link' | 'qr' | 'code' | 'email' | 'staff';
  guest: { email?: string | null; name?: string | null; userId?: string | null; visitorId?: string | null };
  visitId?: string | null;
  registrationId?: string | null;
  eventId?: string | null;
  branchId?: string | null;
  service?: string | null;
  firstTime?: boolean | null;
  network?: string;
  /** A registration (form / ticket) was completed. */
  registered: boolean;
}

export function stageOf(r: Lean): string {
  if (r.revokedAt) return 'revoked';
  if (r.membershipApprovedAt) return 'membership_approved';
  if (r.membershipRequestedAt) return 'membership_requested';
  if (r.attendedAt) return 'attended';
  if (r.registeredAt) return 'registered';
  if (r.acceptedAt) return 'accepted';
  if (r.declinedAt) return 'declined';
  if (r.expiredAt) return 'expired';
  if (r.openedAt) return 'opened';
  if (r.sentAt) return 'sent';
  return 'created';
}

@Injectable()
export class InvitationsService implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  private sweeping = false;

  constructor(
    private readonly s: InviteStore,
    @Optional() private readonly mailer?: RegistrationMailer,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.sweep().catch((e) => this.s.logger.warn(`Invitation sweep failed: ${String(e)}`)), SWEEP_MS);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /* ================================================================ targets */

  /** Check a target against this organization's own records. */
  async cleanTarget(orgId: Types.ObjectId, raw: Lean | null | undefined, fallback: TargetType = 'visitor_form'): Promise<Lean> {
    const t = raw && typeof raw === 'object' ? raw : {};
    const type = (TARGET_TYPES as readonly string[]).includes(String(t.type)) ? (t.type as TargetType) : fallback;
    const out: Lean = { type, eventId: null, branchId: null, service: '', departmentId: null, url: '' };
    if (t.branchId) {
      const Branch = this.s.model('Branch');
      const b = Branch ? await Branch.findOne({ _id: this.s.oid(t.branchId, 'location'), organizationId: orgId }).select('_id').lean().exec() : null;
      if (!b) throw new BadRequestException('That location is not part of this organization.');
      out.branchId = (b as Lean)._id;
    }
    out.service = str(t.service, 120);
    if (type === 'event') {
      const Event = this.s.model('Event');
      const e = Event ? ((await Event.findOne({ _id: this.s.oid(t.eventId, 'event'), organizationId: orgId }).select('_id isArchived').lean().exec()) as Lean | null) : null;
      if (!e || e.isArchived) throw new BadRequestException('Choose an event of this organization.');
      out.eventId = e._id;
    }
    if (type === 'program') {
      const Dept = this.s.model('Department');
      if (t.departmentId) {
        const d = Dept ? await Dept.findOne({ _id: this.s.oid(t.departmentId, 'program'), organizationId: orgId }).select('_id').lean().exec() : null;
        if (!d) throw new BadRequestException('Choose a program or ministry of this organization.');
        out.departmentId = (d as Lean)._id;
      }
    }
    if (type === 'custom') {
      const url = str(t.url, 500);
      let ok = false;
      try {
        const u = new URL(url);
        ok = u.protocol === 'https:' && !u.username && !u.password;
      } catch {
        ok = false;
      }
      if (!ok) throw new BadRequestException('A custom destination must be a full https:// address.');
      out.url = url;
    }
    return out;
  }

  /** Where a guest goes after the invitation page. Internal paths are built here, never taken from the client. */
  destination(orgId: string, target: Lean): { path: string; external: boolean; label: string } {
    const base = `/organizations/${encodeURIComponent(orgId)}`;
    const q = new URLSearchParams({ source: 'link' });
    if (target?.branchId) q.set('branch', String(target.branchId));
    if (target?.service) q.set('service', String(target.service));
    switch (target?.type as TargetType) {
      case 'event':
        return { path: `/events/${encodeURIComponent(String(target.eventId))}`, external: false, label: 'See the event and register' };
      case 'membership':
        return { path: `${base}/join`, external: false, label: 'Request membership' };
      case 'public_page':
        return { path: base, external: false, label: 'Visit our page' };
      case 'custom':
        return { path: String(target.url), external: true, label: 'Continue' };
      case 'service':
      case 'program':
      case 'visitor_form':
      default:
        return { path: `${base}/connect?${q.toString()}`, external: false, label: "Tell us you're coming" };
    }
  }

  /* ================================================================== links */

  linkUrl(token: string): string {
    return `${siteOrigin()}/invite/${token}`;
  }

  private linkOut(l: Lean, names: Map<string, { name: string }>, campaigns: Map<string, Lean>) {
    const c = l.campaignId ? campaigns.get(String(l.campaignId)) : null;
    return {
      id: String(l._id),
      token: l.token,
      code: l.code,
      url: this.linkUrl(l.token),
      path: `/invite/${l.token}`,
      kind: l.kind,
      label: l.label || '',
      member: l.membershipId ? { id: String(l.membershipId), name: names.get(String(l.membershipId))?.name ?? 'Member' } : null,
      campaign: c ? { id: String(c._id), name: c.name, status: c.status } : null,
      target: { type: l.target?.type ?? 'visitor_form', eventId: l.target?.eventId ? String(l.target.eventId) : null, branchId: l.target?.branchId ? String(l.target.branchId) : null, service: l.target?.service ?? '', url: l.target?.url ?? '' },
      opens: l.opens ?? 0,
      declines: l.declines ?? 0,
      lastOpenedAt: iso(l.lastOpenedAt),
      expiresAt: iso(l.expiresAt),
      revokedAt: iso(l.revokedAt),
      createdAt: iso(l.createdAt),
    };
  }

  async linksOut(orgId: Types.ObjectId, rows: Lean[]) {
    const names = await this.s.memberCards(orgId, rows.map((r) => r.membershipId));
    const cIds = [...new Set(rows.map((r) => String(r.campaignId ?? '')).filter(Boolean))].map((x) => new Types.ObjectId(x));
    const campaigns = new Map<string, Lean>();
    if (cIds.length) for (const c of (await this.s.campaignModel.find({ _id: { $in: cIds } }).select('name status').lean().exec()) as Lean[]) campaigns.set(String(c._id), c);
    return rows.map((r) => this.linkOut(r, names, campaigns));
  }

  private async insertLink(doc: Lean): Promise<Lean> {
    for (let i = 0; i < 5; i++) {
      try {
        return (await this.s.linkModel.create({ ...doc, token: newToken(), code: newCode() })).toObject();
      } catch (e: any) {
        if (e?.code !== 11000) throw e;
      }
    }
    throw new ConflictException('Please try again.');
  }

  /** Campaign usable for new links: not draft/cancelled/archived/completed. */
  private async linkableCampaign(orgId: Types.ObjectId, campaignId: unknown): Promise<Lean | null> {
    if (!campaignId) return null;
    const c = (await this.s.campaignModel.findOne({ _id: this.s.oid(campaignId, 'campaign'), organizationId: orgId }).lean().exec()) as Lean | null;
    if (!c) throw new NotFoundException('Campaign not found.');
    if (!['scheduled', 'active', 'paused'].includes(c.status)) throw new BadRequestException('Links can only be created for scheduled, active or paused campaigns.');
    return c;
  }

  /** Get (or create) a member's active link for a campaign / target. Idempotent. */
  async memberLinkFor(orgId: Types.ObjectId, membership: Lean, campaign: Lean | null, target: Lean | null, createdBy: string | null): Promise<Lean> {
    const t = target ?? campaign?.target ?? { type: 'visitor_form' };
    const filter: Lean = { organizationId: orgId, kind: 'member', membershipId: membership._id, campaignId: campaign?._id ?? null, revokedAt: null, 'target.type': t.type };
    if (t.eventId) filter['target.eventId'] = t.eventId;
    const existing = (await this.s.linkModel.findOne(filter).lean().exec()) as Lean | null;
    if (existing && (!existing.expiresAt || existing.expiresAt > new Date())) return existing;
    return this.insertLink({
      organizationId: orgId,
      kind: 'member',
      membershipId: membership._id,
      userId: membership.userId ?? null,
      campaignId: campaign?._id ?? null,
      target: t,
      createdBy: createdBy && Types.ObjectId.isValid(createdBy) ? new Types.ObjectId(createdBy) : null,
    });
  }

  /** Staff: create a personal link for a member, or a shared campaign / organization link. */
  async createLink(organizationId: string, userId: string, body: Lean) {
    await this.s.require(organizationId, userId, ChurchPermission.ManageInvitations);
    const org = await this.s.organization(organizationId);
    const settings = await this.s.requireEnabled(org._id);
    const kind = ['member', 'campaign', 'organization'].includes(body?.kind) ? body.kind : 'member';
    const campaign = await this.linkableCampaign(org._id, body?.campaignId);
    if (kind === 'campaign' && !campaign) throw new BadRequestException('Choose a campaign.');
    const target = body?.target ? await this.cleanTarget(org._id, body.target, campaign?.target?.type ?? 'visitor_form') : null;
    let link: Lean;
    if (kind === 'member') {
      if (!settings.memberLinksEnabled) throw new ForbiddenException('Member invitation links are turned off in Settings.');
      const Membership = this.s.model('Membership');
      const m = Membership ? ((await Membership.findOne({ _id: this.s.oid(body?.membershipId, 'member'), organizationId: org._id, status: MembershipStatus.Active }).select('_id userId').lean().exec()) as Lean | null) : null;
      if (!m) throw new BadRequestException('Choose an active member.');
      link = await this.memberLinkFor(org._id, m, campaign, target, userId);
    } else {
      const days = Math.max(0, Math.min(365, Number(body?.expiresInDays) || 0));
      link = await this.insertLink({
        organizationId: org._id,
        kind,
        campaignId: campaign?._id ?? null,
        target: target ?? campaign?.target ?? { type: 'visitor_form' },
        label: str(body?.label, 120),
        expiresAt: days ? new Date(Date.now() + days * DAY) : null,
        createdBy: new Types.ObjectId(userId),
      });
    }
    await this.s.audit(org._id, userId, { action: 'invitation_link.created', targetType: 'invitation_link', targetId: String(link._id), targetLabel: `${kind} link ${link.code}` });
    return (await this.linksOut(org._id, [link]))[0];
  }

  async listLinks(organizationId: string, userId: string, q: Lean) {
    await this.s.require(organizationId, userId, ChurchPermission.ViewInvitations);
    const org = await this.s.organization(organizationId);
    const filter: Lean = { organizationId: org._id };
    if (q.membershipId && Types.ObjectId.isValid(String(q.membershipId))) filter.membershipId = new Types.ObjectId(String(q.membershipId));
    if (q.campaignId && Types.ObjectId.isValid(String(q.campaignId))) filter.campaignId = new Types.ObjectId(String(q.campaignId));
    if (['member', 'campaign', 'organization'].includes(String(q.kind))) filter.kind = q.kind;
    if (q.revoked !== 'yes') filter.revokedAt = null;
    const page = Math.max(1, Number(q.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(q.pageSize) || 25));
    const [rows, total] = await Promise.all([
      this.s.linkModel.find(filter).sort({ createdAt: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean().exec() as Promise<Lean[]>,
      this.s.linkModel.countDocuments(filter),
    ]);
    return { items: await this.linksOut(org._id, rows), total, page, pageSize };
  }

  async revokeLink(organizationId: string, userId: string, linkId: string, body: Lean, regenerate = false) {
    const org = await this.s.organization(organizationId);
    const link = (await this.s.linkModel.findOne({ _id: this.s.oid(linkId, 'link'), organizationId: org._id }).lean().exec()) as Lean | null;
    if (!link) throw new NotFoundException('Link not found.');
    const own = link.userId && String(link.userId) === userId;
    if (!own) await this.s.require(organizationId, userId, ChurchPermission.ManageInvitations);
    if (link.revokedAt) throw new BadRequestException('This link is already revoked.');
    let replacement: Lean | null = null;
    if (regenerate) {
      replacement = await this.insertLink({
        organizationId: org._id,
        kind: link.kind,
        membershipId: link.membershipId,
        userId: link.userId,
        campaignId: link.campaignId,
        target: link.target,
        label: link.label,
        expiresAt: link.expiresAt,
        createdBy: new Types.ObjectId(userId),
      });
    }
    await this.s.linkModel.updateOne({ _id: link._id, revokedAt: null }, { $set: { revokedAt: new Date(), revokedBy: new Types.ObjectId(userId), replacedBy: replacement?._id ?? null } }).exec();
    await this.s.audit(org._id, userId, {
      action: regenerate ? 'invitation_link.regenerated' : 'invitation_link.revoked',
      targetType: 'invitation_link',
      targetId: String(link._id),
      targetLabel: `Link ${link.code}`,
      details: str(body?.reason, 300),
    });
    return replacement ? (await this.linksOut(org._id, [replacement]))[0] : { revoked: true };
  }

  /* ============================================================ public page */

  private async activeLink(token: string): Promise<Lean> {
    if (!TOKEN_RE.test(token)) throw new NotFoundException('This invitation link is not valid.');
    const link = (await this.s.linkModel.findOne({ token }).lean().exec()) as Lean | null;
    if (!link) throw new NotFoundException('This invitation link is not valid.');
    if (link.revokedAt) throw new GoneException('This invitation link is no longer active.');
    if (link.expiresAt && link.expiresAt <= new Date()) throw new GoneException('This invitation link has expired.');
    return link;
  }

  /** What the guest sees: organization, who invited them (first name), campaign, where to go. No private data, no IDs of people. */
  async resolve(token: string, recipientToken?: string) {
    const link = await this.activeLink(token);
    const org = await this.s.organization(String(link.organizationId));
    const settings = await this.s.settings(org._id);
    if (!settings.enabled || String(org.status ?? 'active') !== 'active') throw new GoneException('Invitations are not available for this organization right now.');
    if (link.kind === 'member' && !settings.memberLinksEnabled) throw new GoneException('Member invitations are turned off for this organization.');
    let inviter: string | null = null;
    if (link.membershipId) inviter = this.s.firstName((await this.s.memberCards(org._id, [link.membershipId])).get(String(link.membershipId))?.name ?? '');
    let campaign: Lean | null = null;
    if (link.campaignId) {
      const c = (await this.s.campaignModel.findById(link.campaignId).select('name description coverUrl rules status startAt endAt visibility').lean().exec()) as Lean | null;
      if (c && c.visibility !== 'private' && !['draft', 'cancelled', 'archived'].includes(c.status)) {
        campaign = { name: c.name, description: c.description, coverUrl: c.coverUrl || null, status: scheduledStatus(c.status, c.startAt, c.endAt, new Date()), startAt: iso(c.startAt), endAt: iso(c.endAt) };
      }
    }
    let declined = false;
    let personalNote = '';
    let guestFirstName = '';
    if (recipientToken && TOKEN_RE.test(recipientToken)) {
      const r = (await this.s.invitationModel.findOne({ recipientTokenHash: sha(recipientToken), linkId: link._id }).select('declinedAt note inviterLabel').lean().exec()) as Lean | null;
      declined = Boolean(r?.declinedAt);
      personalNote = r?.note ?? '';
      guestFirstName = this.s.firstName(r?.inviterLabel ?? '') === 'A member' ? '' : this.s.firstName(r?.inviterLabel ?? '');
    }
    let event: Lean | null = null;
    if (link.target?.type === 'event' && link.target?.eventId) {
      const Event = this.s.model('Event');
      const e = Event ? ((await Event.findById(link.target.eventId).select('title startDate endDate timeZone locationName isOnline coverImageUrl isCancelled visibility').lean().exec()) as Lean | null) : null;
      if (e && e.visibility !== 'private') event = { title: e.title, startDate: iso(e.startDate), endDate: iso(e.endDate), timeZone: e.timeZone || null, location: e.isOnline ? 'Online' : e.locationName || '', coverUrl: e.coverImageUrl || null, cancelled: Boolean(e.isCancelled) };
    }
    return {
      organization: { id: String(org._id), name: org.name, logoUrl: org.logoUrl ?? null },
      inviter,
      code: link.code,
      campaign,
      purpose: link.target?.type ?? 'visitor_form',
      destination: this.destination(String(org._id), link.target ?? {}),
      notice: inviter
        ? `If you register, ${org.name} will know that ${inviter} invited you. ${inviter} sees ${settings.showGuestNamesToInviters ? 'your first name, ' : ''}whether you registered and attended — never your contact details or answers.`
        : `If you register, ${org.name} will know you came through this invitation.`,
      personalNote,
      guestFirstName,
      event,
      service: link.target?.service || null,
      declined,
      canDecline: Boolean(recipientToken),
    };
  }

  /** Count an open: once per link per network per day. Never counts as an invitation or attendance. */
  async open(token: string, ip: string | undefined, recipientToken?: string) {
    const link = await this.activeLink(token);
    const now = new Date();
    const who = this.s.network(ip) || 'unknown';
    try {
      await this.s.openModel.create({ organizationId: link.organizationId, linkId: link._id, day: now.toISOString().slice(0, 10), who, at: now });
      await this.s.linkModel.updateOne({ _id: link._id }, { $inc: { opens: 1 }, $set: { lastOpenedAt: now } }).exec();
    } catch (e: any) {
      if (e?.code !== 11000) throw e;
    }
    if (recipientToken && TOKEN_RE.test(recipientToken)) {
      await this.s.invitationModel.updateOne({ recipientTokenHash: sha(recipientToken), linkId: link._id, openedAt: null }, { $set: { openedAt: now, lastActivityAt: now }, $push: { history: { at: now, action: 'opened' } } }).exec();
    }
    return { ok: true };
  }

  async decline(token: string, recipientToken: string) {
    const link = await this.activeLink(token);
    if (!TOKEN_RE.test(String(recipientToken ?? ''))) throw new BadRequestException('This invitation cannot be declined from here.');
    const now = new Date();
    const res = await this.s.invitationModel
      .updateOne(
        { recipientTokenHash: sha(recipientToken), linkId: link._id, acceptedAt: null, declinedAt: null },
        { $set: { declinedAt: now, stage: 'declined', lastActivityAt: now }, $push: { history: { at: now, action: 'declined' } } },
      )
      .exec();
    return { declined: res.modifiedCount > 0 };
  }

  /* ============================================================ attribution */

  private async findLink(orgId: Types.ObjectId, token?: string | null, code?: string | null): Promise<{ link: Lean; via: 'link' | 'code' } | null> {
    const now = new Date();
    const ok = (l: Lean | null) => l && !l.revokedAt && (!l.expiresAt || l.expiresAt > now);
    if (token && TOKEN_RE.test(token)) {
      const l = (await this.s.linkModel.findOne({ token, organizationId: orgId }).lean().exec()) as Lean | null;
      if (ok(l)) return { link: l as Lean, via: 'link' };
    }
    const c = normalizeCode(code);
    if (c && CODE_RE.test(c)) {
      const l = (await this.s.linkModel.findOne({ code: c, organizationId: orgId }).lean().exec()) as Lean | null;
      if (ok(l)) return { link: l as Lean, via: 'code' };
    }
    return null;
  }

  private async newReference(orgId: Types.ObjectId): Promise<string> {
    for (let i = 0; i < 5; i++) {
      const ref = 'INV-' + randomBytes(5).toString('base64url').replace(/[-_]/g, 'X').toUpperCase().slice(0, 7);
      if (!(await this.s.invitationModel.exists({ organizationId: orgId, reference: ref }))) return ref;
    }
    return 'INV-' + Date.now().toString(36).toUpperCase();
  }

  /** Review flags for a new guest (never blocks the guest; only affects counting). */
  private async flagsFor(org: Lean, link: Lean, guest: AttributionInput['guest'], network: string, now: Date): Promise<Lean[]> {
    const flags: Lean[] = [];
    const User = this.s.model('User');
    const Membership = this.s.model('Membership');
    const email = String(guest.email ?? '').toLowerCase();
    // Self-referral: same account, or the inviter's own email.
    if (link.userId) {
      let self = guest.userId && String(guest.userId) === String(link.userId);
      if (!self && email && User) {
        const u = (await User.findById(link.userId).select('email').lean().exec()) as Lean | null;
        self = Boolean(u && String(u.email ?? '').toLowerCase() === email);
      }
      if (self) flags.push({ kind: 'self_referral', at: now });
    }
    // Already a member of this organization.
    if (Membership) {
      let uid: string | null = guest.userId ?? null;
      if (!uid && email && User) uid = String(((await User.findOne({ email }).select('_id').lean().exec()) as Lean | null)?._id ?? '') || null;
      if (uid && Types.ObjectId.isValid(uid)) {
        const m = await Membership.exists({ organizationId: org._id, userId: new Types.ObjectId(uid), status: MembershipStatus.Active });
        if (m) flags.push({ kind: 'existing_member', at: now });
      }
    }
    // Many guests for one inviter from one network in a day.
    if (network && link.membershipId) {
      const recent = (await this.s.invitationModel
        .find({ organizationId: org._id, inviterMembershipId: link.membershipId, networkKey: network, createdAt: { $gte: new Date(now.getTime() - DAY) } })
        .select('createdAt')
        .limit(20)
        .lean()
        .exec()) as Lean[];
      if (isBurst([...recent.map((r) => r.createdAt as Date), now], now)) flags.push({ kind: 'burst', at: now });
    }
    return flags;
  }

  /** Attribute a guest's response to an invitation. Idempotent; returns the record id or null. */
  async attribute(input: AttributionInput): Promise<string | null> {
    if (!Types.ObjectId.isValid(input.organizationId)) return null;
    const orgId = new Types.ObjectId(input.organizationId);
    const settings = await this.s.settings(orgId);
    if (!settings.enabled) return null;
    const found = await this.findLink(orgId, input.token, input.code);
    if (!found) return null;
    const { link } = found;
    if (link.kind === 'member' && !settings.memberLinksEnabled) return null;
    const org = await this.s.organization(input.organizationId);
    const guestKey = guestKeyOf(input.guest);
    if (!guestKey) return null;
    const now = new Date();

    // Only a running campaign takes new qualifying activity.
    let campaign: Lean | null = null;
    if (link.campaignId) {
      const c = (await this.s.campaignModel.findById(link.campaignId).select('status startAt endAt name').lean().exec()) as Lean | null;
      if (c && scheduledStatus(c.status, c.startAt, c.endAt, now) === 'active') campaign = c;
    }
    const campaignKey = campaign ? String(campaign._id) : 'none';
    const source = input.source ?? (found.via === 'code' ? 'code' : 'link');
    const network = input.network ?? '';

    // A personal invitation the member prepared for this guest becomes the guest's record.
    if (input.recipient && TOKEN_RE.test(input.recipient)) {
      const ph = (await this.s.invitationModel
        .findOne({ organizationId: orgId, linkId: link._id, recipientTokenHash: sha(input.recipient), acceptedAt: null, campaignKey })
        .lean()
        .exec()) as Lean | null;
      if (ph && ph.guestKey !== guestKey) {
        const real = await this.s.invitationModel.exists({ organizationId: orgId, campaignKey, guestKey });
        if (!real) {
          await this.s.invitationModel.updateOne({ _id: ph._id, acceptedAt: null }, { $set: { guestKey } }).exec().catch(() => undefined);
        } else {
          await this.s.invitationModel
            .updateOne({ _id: ph._id }, { $set: { archivedAt: now }, $push: { history: { at: now, action: 'merged', note: 'The guest already had an invitation record; activity is kept there.' } } })
            .exec();
        }
      }
    }

    let record = (await this.s.invitationModel.findOne({ organizationId: orgId, campaignKey, guestKey }).lean().exec()) as Lean | null;
    // Something new to tell the inviter (first response, or first registration).
    let news = !record || !record.acceptedAt || (input.registered && !record.registeredAt);
    if (!record) {
      const flags = await this.flagsFor(org, link, input.guest, network, now);
      try {
        record = (
          await this.s.invitationModel.create({
            organizationId: orgId,
            reference: await this.newReference(orgId),
            campaignKey,
            campaignId: campaign?._id ?? null,
            linkId: link._id,
            inviterMembershipId: link.membershipId ?? null,
            inviterUserId: link.userId ?? null,
            purpose: input.purpose,
            eventId: input.eventId && Types.ObjectId.isValid(input.eventId) ? new Types.ObjectId(input.eventId) : (link.target?.eventId ?? null),
            branchId: input.branchId && Types.ObjectId.isValid(input.branchId) ? new Types.ObjectId(input.branchId) : (link.target?.branchId ?? null),
            service: str(input.service, 120) || link.target?.service || '',
            source,
            guestKey,
            guestName: str(input.guest.name, 160),
            guestEmail: String(input.guest.email ?? '').trim().toLowerCase().slice(0, 254),
            visitorId: input.guest.visitorId && Types.ObjectId.isValid(input.guest.visitorId) ? new Types.ObjectId(input.guest.visitorId) : null,
            guestUserId: input.guest.userId && Types.ObjectId.isValid(input.guest.userId) ? new Types.ObjectId(input.guest.userId) : null,
            firstTime: typeof input.firstTime === 'boolean' ? input.firstTime : null,
            acceptedAt: now,
            registeredAt: input.registered ? now : null,
            lastActivityAt: now,
            flags,
            networkKey: network,
            history: [{ at: now, action: input.registered ? 'registered' : 'accepted', note: `${input.purpose} via ${source}` }],
          })
        ).toObject();
      } catch (e: any) {
        if (e?.code !== 11000) throw e;
        record = (await this.s.invitationModel.findOne({ organizationId: orgId, campaignKey, guestKey }).lean().exec()) as Lean | null;
        if (!record) return null;
        news = false;
      }
    } else {
      // Existing record (sent by email, or a returning guest): fill what's new. First attribution wins.
      const set: Lean = { lastActivityAt: now };
      if (!record.acceptedAt) set.acceptedAt = now;
      if (input.registered && !record.registeredAt) set.registeredAt = now;
      if (!record.visitorId && input.guest.visitorId && Types.ObjectId.isValid(input.guest.visitorId)) set.visitorId = new Types.ObjectId(input.guest.visitorId);
      if (!record.guestUserId && input.guest.userId && Types.ObjectId.isValid(input.guest.userId)) set.guestUserId = new Types.ObjectId(input.guest.userId);
      if (record.firstTime == null && typeof input.firstTime === 'boolean') set.firstTime = input.firstTime;
      if (!record.guestName && input.guest.name) set.guestName = str(input.guest.name, 160);
      if (!record.inviterMembershipId && link.membershipId) {
        set.inviterMembershipId = link.membershipId;
        set.inviterUserId = link.userId ?? null;
        set.linkId = link._id;
      }
      const other = record.linkId && String(record.linkId) !== String(link._id) && record.inviterMembershipId && String(record.inviterMembershipId) !== String(link.membershipId ?? '');
      await this.s.invitationModel
        .updateOne(
          { _id: record._id },
          {
            $set: set,
            $push: { history: { at: now, action: input.registered ? 'registered' : 'accepted', note: other ? `Also came through another member's link (${link.code}); first invitation kept.` : `${input.purpose} via ${source}` } },
          },
        )
        .exec();
    }

    if (!record) return null;
    const add: Lean = {};
    if (input.visitId && Types.ObjectId.isValid(input.visitId)) add.visitIds = new Types.ObjectId(input.visitId);
    if (input.registrationId && Types.ObjectId.isValid(input.registrationId)) add.registrationIds = new Types.ObjectId(input.registrationId);
    if (Object.keys(add).length) await this.s.invitationModel.updateOne({ _id: record._id }, { $addToSet: add }).exec();
    await this.restage(record._id);

    // Tell the inviter (no guest details).
    if (news && record.inviterMembershipId && settings.notifyInviterOnRegistration && (await this.s.wantsNotifications(orgId, record.inviterMembershipId)) && record.inviterUserId) {
      await this.s.notify([String(record.inviterUserId)], {
        title: input.registered ? 'A guest you invited registered' : 'Your invitation was accepted',
        message: `Someone you invited ${input.registered ? 'registered' : 'accepted your invitation'}${campaign ? ` (${campaign.name})` : ''} with ${org.name}.`,
        link: `/organizations/${String(orgId)}/my-invitations/guests`,
        entityId: String(orgId),
        entityType: 'organization_invitation',
      });
    }
    void this.reconcileMembership(orgId, [record._id]).catch(() => undefined);
    return String(record._id);
  }

  private async restage(id: Types.ObjectId) {
    const r = (await this.s.invitationModel.findById(id).lean().exec()) as Lean | null;
    if (r) await this.s.invitationModel.updateOne({ _id: id }, { $set: { stage: stageOf(r) } }).exec();
  }

  /** Record a verified attendance (unique key → never counted twice). */
  async addAttendance(recordId: Types.ObjectId, a: { at: Date; key: string; method: 'event_checkin' | 'staff' | 'visitor_checkin'; online?: boolean; by?: string | null; note?: string }): Promise<boolean> {
    const res = await this.s.invitationModel
      .updateOne(
        { _id: recordId, revokedAt: null, 'attendance.key': { $ne: a.key } },
        {
          $push: {
            attendance: { at: a.at, key: a.key, method: a.method, online: Boolean(a.online), by: a.by && Types.ObjectId.isValid(a.by) ? new Types.ObjectId(a.by) : null, note: str(a.note, 300) },
            history: { at: new Date(), by: a.by && Types.ObjectId.isValid(a.by) ? new Types.ObjectId(a.by) : null, action: 'attendance_verified', note: a.method },
          },
          $set: { lastActivityAt: new Date() },
        },
      )
      .exec();
    if (res.modifiedCount) {
      await this.s.invitationModel.updateOne({ _id: recordId, attendedAt: null }, { $set: { attendedAt: a.at } }).exec();
      await this.restage(recordId);
    }
    return res.modifiedCount > 0;
  }

  /* --------------------------------------------------- integration events */

  @OnEvent('invitations.connect.registered', { async: true, suppressErrors: true })
  async onConnect(p: Lean) {
    await this.attribute({
      organizationId: String(p.organizationId),
      token: p.invite,
      code: p.inviteCode,
      recipient: p.inviteRecipient,
      purpose: p.service ? 'service' : 'visitor_form',
      source: p.source === 'qr' ? 'qr' : undefined,
      guest: { email: p.email, name: p.name, userId: p.userId, visitorId: p.visitorId },
      visitId: p.visitId,
      branchId: p.branchId,
      service: p.service,
      firstTime: p.firstTime,
      network: this.s.network(p.ip),
      registered: true,
    }).catch((e) => this.s.logger.warn(`Connect attribution failed: ${String(e)}`));
  }

  @OnEvent('invitations.event.registered', { async: true, suppressErrors: true })
  async onEventRegistered(p: Lean) {
    if (!p.organizationId) return;
    await this.attribute({
      organizationId: String(p.organizationId),
      token: p.invite,
      recipient: p.inviteRecipient,
      purpose: 'event',
      guest: { email: p.email, name: p.name, userId: p.userId },
      registrationId: p.registrationId,
      eventId: p.eventId,
      registered: true,
    }).catch((e) => this.s.logger.warn(`Event attribution failed: ${String(e)}`));
  }

  @OnEvent('invitations.event.checked_in', { async: true, suppressErrors: true })
  async onEventCheckedIn(p: Lean) {
    if (!p.registrationId || !Types.ObjectId.isValid(String(p.registrationId))) return;
    const regId = new Types.ObjectId(String(p.registrationId));
    const rows = (await this.s.invitationModel.find({ registrationIds: regId, revokedAt: null }).select('_id organizationId inviterMembershipId inviterUserId campaignId').lean().exec()) as Lean[];
    for (const r of rows) {
      const added = await this.addAttendance(r._id, { at: p.at ? new Date(p.at) : new Date(), key: `reg:${String(regId)}`, method: 'event_checkin', online: Boolean(p.online), by: p.staffId ?? null });
      if (added) await this.tellInviterAttended(r);
    }
  }

  /** Services & Schedules: staff confirmed a visitor attended a service occurrence. */
  @OnEvent('invitations.visit.checked_in', { async: true, suppressErrors: true })
  async onVisitCheckedIn(p: Lean) {
    if (!p.visitId || !Types.ObjectId.isValid(String(p.visitId)) || !p.organizationId || !Types.ObjectId.isValid(String(p.organizationId))) return;
    const visitId = new Types.ObjectId(String(p.visitId));
    const rows = (await this.s.invitationModel
      .find({ organizationId: new Types.ObjectId(String(p.organizationId)), visitIds: visitId, revokedAt: null })
      .select('_id organizationId inviterMembershipId inviterUserId campaignId')
      .lean()
      .exec()) as Lean[];
    for (const r of rows) {
      const added = await this.addAttendance(r._id, { at: p.at ? new Date(p.at) : new Date(), key: `visit:${String(visitId)}`, method: 'staff', online: Boolean(p.online), by: p.staffId ?? null, note: 'Confirmed in Services & Schedules' });
      if (added) await this.tellInviterAttended(r);
    }
  }

  private async tellInviterAttended(r: Lean) {
    const settings = await this.s.settings(r.organizationId);
    if (!settings.notifyInviterOnAttendance || !r.inviterUserId || !(await this.s.wantsNotifications(r.organizationId, r.inviterMembershipId))) return;
    await this.s.notify([String(r.inviterUserId)], {
      title: 'Your guest attended',
      message: 'A guest you invited was confirmed as attending. Thank you for inviting them!',
      link: `/organizations/${String(r.organizationId)}/my-invitations/guests`,
      entityId: String(r.organizationId),
      entityType: 'organization_invitation',
    });
  }

  /** A signed-in person who came through an invitation (e.g. the membership request page). */
  async claim(organizationId: string, userId: string, body: Lean) {
    const User = this.s.model('User');
    const u = User ? ((await User.findById(this.s.oid(userId, 'user')).select('email firstName lastName').lean().exec()) as Lean | null) : null;
    if (!u) throw new ForbiddenException('Please sign in.');
    const id = await this.attribute({
      organizationId,
      token: str(body?.token, 64),
      code: str(body?.code, 12),
      recipient: str(body?.r, 64),
      purpose: 'membership',
      guest: { email: u.email, name: [u.firstName, u.lastName].filter(Boolean).join(' '), userId },
      registered: false,
    });
    return { attributed: Boolean(id) };
  }

  /* ========================================================= membership link */

  /** Membership requests / approvals of invited guests (derived from the existing membership records). */
  async reconcileMembership(orgId?: Types.ObjectId, ids?: Types.ObjectId[]): Promise<number> {
    const Membership = this.s.model('Membership');
    const User = this.s.model('User');
    if (!Membership) return 0;
    const filter: Lean = { membershipApprovedAt: null, revokedAt: null, acceptedAt: { $ne: null } };
    if (orgId) filter.organizationId = orgId;
    if (ids?.length) filter._id = { $in: ids };
    const rows = (await this.s.invitationModel.find(filter).select('+guestEmail organizationId guestUserId acceptedAt sentAt createdAt membershipRequestedAt').sort({ lastActivityAt: -1 }).limit(500).lean().exec()) as Lean[];
    let changed = 0;
    const emailUsers = new Map<string, string>();
    const emails = [...new Set(rows.filter((r) => !r.guestUserId && r.guestEmail).map((r) => String(r.guestEmail)))];
    if (emails.length && User) for (const u of (await User.find({ email: { $in: emails } }).select('_id email').lean().exec()) as Lean[]) emailUsers.set(String(u.email).toLowerCase(), String(u._id));
    for (const r of rows) {
      const uid = r.guestUserId ? String(r.guestUserId) : emailUsers.get(String(r.guestEmail ?? ''));
      if (!uid) continue;
      const m = (await Membership.findOne({ organizationId: r.organizationId, userId: new Types.ObjectId(uid) }).select('status createdAt joinedAt statusChangedAt').lean().exec()) as Lean | null;
      if (!m) continue;
      const start = r.sentAt ?? r.acceptedAt ?? r.createdAt;
      // Only requests made after the invitation are attributed to it.
      if (!m.createdAt || new Date(m.createdAt) < new Date(new Date(start).getTime() - 60_000)) continue;
      const set: Lean = {};
      if (!r.guestUserId) set.guestUserId = new Types.ObjectId(uid);
      if (!r.membershipRequestedAt) set.membershipRequestedAt = m.createdAt;
      if (m.status === MembershipStatus.Active) set.membershipApprovedAt = m.statusChangedAt ?? m.joinedAt ?? new Date();
      if (Object.keys(set).length) {
        await this.s.invitationModel
          .updateOne({ _id: r._id }, { $set: { ...set, lastActivityAt: new Date() }, $push: { history: { at: new Date(), action: set.membershipApprovedAt ? 'membership_approved' : 'membership_requested' } } })
          .exec();
        await this.restage(r._id);
        changed++;
      }
    }
    return changed;
  }

  /* ========================================================= email invitation */

  /** Send one personal invitation email from a member (or a staff member as themselves). */
  async sendEmail(organizationId: string, userId: string, body: Lean, opts: { target?: Lean | null } = {}) {
    const org = await this.s.organization(organizationId);
    const settings = await this.s.requireEnabled(org._id, 'memberLinksEnabled');
    const membership = await this.s.activeMembership(org._id, userId);
    const email = str(body?.email, 254).toLowerCase();
    if (!EMAIL_RE.test(email)) throw new BadRequestException('Enter a valid email address.');
    const name = str(body?.name, 120);
    const note = str(body?.message, 500);
    if (!this.mailer) throw new BadRequestException('Email sending is not available.');

    const User = this.s.model('User');
    const me = User ? ((await User.findById(userId).select('email').lean().exec()) as Lean | null) : null;
    if (me && String(me.email ?? '').toLowerCase() === email) throw new BadRequestException("You can't invite yourself.");

    const now = new Date();
    const sentToday = await this.s.invitationModel.countDocuments({ organizationId: org._id, inviterMembershipId: membership._id, sentAt: { $gte: new Date(now.getTime() - DAY) } });
    if (sentToday >= 20) throw new BadRequestException('You can send up to 20 invitation emails a day.');

    const campaign = body?.campaignId ? await this.linkableCampaign(org._id, body.campaignId) : null;
    const campaignKey = campaign && scheduledStatus(campaign.status, campaign.startAt, campaign.endAt, now) === 'active' ? String(campaign._id) : 'none';
    const guestKey = guestKeyOf({ email });
    const existing = (await this.s.invitationModel.findOne({ organizationId: org._id, campaignKey, guestKey }).select('sentAt acceptedAt').lean().exec()) as Lean | null;
    if (existing?.acceptedAt) throw new ConflictException('This person has already responded to an invitation.');
    if (existing?.sentAt && now.getTime() - new Date(existing.sentAt).getTime() < 7 * DAY) throw new ConflictException('This person was invited less than a week ago.');

    const link = await this.memberLinkFor(org._id, membership, campaign, opts.target ?? null, userId);
    const recipient = newToken();
    const names = await this.s.memberCards(org._id, [membership._id]);
    const inviter = names.get(String(membership._id))?.name ?? 'A member';
    const url = `${this.linkUrl(link.token)}?r=${recipient}`;
    const subject = `${this.s.firstName(inviter)} invited you to ${org.name}`;
    const lines = [
      `Hello${name ? ` ${name}` : ''},`,
      '',
      `${inviter} invited you to ${campaign ? `"${campaign.name}" with ` : ''}${org.name}.`,
      note ? `\n“${note}”\n` : '',
      `See the invitation: ${url}`,
      '',
      `If you register, ${org.name} will know ${this.s.firstName(inviter)} invited you. You don't need a Fockis account.`,
      "If you're not interested, you can decline on the invitation page or simply ignore this email.",
    ];
    const html = `<p>${lines
      .filter((l) => l !== '')
      .map((l) => (l.startsWith('See the invitation:') ? `<a href="${escapeHtml(url)}">See the invitation</a>` : escapeHtml(l)))
      .join('</p><p>')}</p>`;
    const sent = await this.mailer.send({ to: email, subject, text: lines.join('\n'), html });
    if (!sent) throw new BadRequestException('The email could not be sent. Try again later or share your link instead.');

    const expiresAt = settings.invitationExpiryDays > 0 ? new Date(now.getTime() + settings.invitationExpiryDays * DAY) : null;
    const update = {
      $set: { sentAt: now, recipientTokenHash: sha(recipient), expiresAt, expiredAt: null, declinedAt: null, lastActivityAt: now, stage: 'sent', linkId: link._id, ...(name ? { inviterLabel: name } : {}), ...(note ? { note } : {}) },
      $setOnInsert: {
        organizationId: org._id,
        reference: await this.newReference(org._id),
        campaignKey,
        campaignId: campaignKey === 'none' ? null : campaign!._id,
        inviterMembershipId: membership._id,
        inviterUserId: membership.userId ?? null,
        purpose: link.target?.type ?? 'visitor_form',
        createdByMember: true,
        eventId: link.target?.eventId ?? null,
        source: 'email',
        guestKey,
        guestName: name,
        guestEmail: email,
      },
      $push: { history: { at: now, by: new Types.ObjectId(userId), action: 'sent', note: 'email' } },
    };
    await this.s.invitationModel.updateOne({ organizationId: org._id, campaignKey, guestKey }, update, { upsert: true }).exec();
    return { sent: true };
  }

  /* ================================================================ records */

  private async canSeeGuests(organizationId: string, userId: string) {
    return (await this.s.can(organizationId, userId, ChurchPermission.ViewPrivateMemberInfo)) || (await this.s.can(organizationId, userId, ChurchPermission.ViewMembers));
  }

  recordFilter(orgId: Types.ObjectId, q: Lean, allowNames = true): Lean {
    const f: Lean = { organizationId: orgId };
    const id = (k: string) => (q[k] && Types.ObjectId.isValid(String(q[k])) ? new Types.ObjectId(String(q[k])) : null);
    if (id('memberId')) f.inviterMembershipId = id('memberId');
    if (id('campaignId')) f.campaignId = id('campaignId');
    if (q.campaignId === 'none') f.campaignId = null;
    if (id('branchId')) f.branchId = id('branchId');
    if (id('eventId')) f.eventId = id('eventId');
    if (typeof q.service === 'string' && q.service.trim()) f.service = q.service.trim().slice(0, 120);
    const stages = ['created', 'opened', 'sent', 'accepted', 'registered', 'attended', 'membership_requested', 'membership_approved', 'declined', 'expired', 'revoked'];
    if (stages.includes(String(q.status))) f.stage = q.status;
    if (q.status === 'flagged') f.flags = { $elemMatch: { resolved: false } };
    if (q.archived === 'yes') f.archivedAt = { $ne: null };
    else if (q.archived !== 'all') f.archivedAt = null;
    const range = this.range(q);
    if (range) f.createdAt = { $gte: range.from, $lt: range.to };
    const search = str(q.search, 60);
    if (search) {
      const rx = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      f.$or = allowNames ? [{ reference: rx }, { guestName: rx }] : [{ reference: rx }];
    }
    return f;
  }

  /** from/to (yyyy-mm-dd, inclusive) or year → [from, to). */
  range(q: Lean, _tz?: string): { from: Date; to: Date } | null {
    const D = /^\d{4}-\d{2}-\d{2}$/;
    if (/^\d{4}$/.test(String(q.year ?? '')) && !q.from && !q.to) {
      const y = Number(q.year);
      return { from: new Date(Date.UTC(y, 0, 1)), to: new Date(Date.UTC(y + 1, 0, 1)) };
    }
    if (D.test(String(q.from ?? '')) || D.test(String(q.to ?? ''))) {
      const from = D.test(String(q.from ?? '')) ? new Date(`${q.from}T00:00:00Z`) : new Date(0);
      const to = D.test(String(q.to ?? '')) ? new Date(new Date(`${q.to}T00:00:00Z`).getTime() + DAY) : new Date(Date.now() + DAY);
      if (to <= from) throw new BadRequestException('The end date must be after the start date.');
      return { from, to };
    }
    return null;
  }

  async recordsOut(orgId: Types.ObjectId, rows: Lean[], showGuests: boolean, withEmail = false) {
    const names = await this.s.memberCards(orgId, rows.map((r) => r.inviterMembershipId));
    const cIds = [...new Set(rows.map((r) => String(r.campaignId ?? '')).filter(Boolean))].map((x) => new Types.ObjectId(x));
    const eIds = [...new Set(rows.map((r) => String(r.eventId ?? '')).filter(Boolean))].map((x) => new Types.ObjectId(x));
    const bIds = [...new Set(rows.map((r) => String(r.branchId ?? '')).filter(Boolean))].map((x) => new Types.ObjectId(x));
    const campaigns = new Map<string, string>();
    const events = new Map<string, string>();
    const branches = new Map<string, string>();
    if (cIds.length) for (const c of (await this.s.campaignModel.find({ _id: { $in: cIds } }).select('name').lean().exec()) as Lean[]) campaigns.set(String(c._id), c.name);
    const Event = this.s.model('Event');
    if (eIds.length && Event) for (const e of (await Event.find({ _id: { $in: eIds } }).select('title').lean().exec()) as Lean[]) events.set(String(e._id), e.title);
    const Branch = this.s.model('Branch');
    if (bIds.length && Branch) for (const b of (await Branch.find({ _id: { $in: bIds } }).select('name').lean().exec()) as Lean[]) branches.set(String(b._id), b.name);
    return rows.map((r) => ({
      id: String(r._id),
      reference: r.reference,
      guestName: showGuests ? r.guestName || 'Guest' : null,
      ...(withEmail ? { guestEmail: r.guestEmail || null } : {}),
      inviter: r.inviterMembershipId ? { id: String(r.inviterMembershipId), name: names.get(String(r.inviterMembershipId))?.name ?? 'Member' } : null,
      campaign: r.campaignId ? { id: String(r.campaignId), name: campaigns.get(String(r.campaignId)) ?? 'Campaign' } : null,
      purpose: r.purpose,
      event: r.eventId ? { id: String(r.eventId), title: events.get(String(r.eventId)) ?? 'Event' } : null,
      branch: r.branchId ? { id: String(r.branchId), name: branches.get(String(r.branchId)) ?? '' } : null,
      service: r.service || '',
      source: r.source,
      stage: r.stage,
      firstTime: r.firstTime ?? null,
      sentAt: iso(r.sentAt),
      openedAt: iso(r.openedAt),
      acceptedAt: iso(r.acceptedAt),
      registeredAt: iso(r.registeredAt),
      attendedAt: iso(r.attendedAt),
      attendanceCount: (r.attendance ?? []).length,
      membershipRequestedAt: iso(r.membershipRequestedAt),
      membershipApprovedAt: iso(r.membershipApprovedAt),
      declinedAt: iso(r.declinedAt),
      expiredAt: iso(r.expiredAt),
      revokedAt: iso(r.revokedAt),
      archivedAt: iso(r.archivedAt),
      lastActivityAt: iso(r.lastActivityAt ?? r.updatedAt),
      flags: (r.flags ?? []).map((f: Lean) => ({ kind: f.kind, resolved: Boolean(f.resolved), excluded: Boolean(f.excluded), note: f.note || '' })),
      createdAt: iso(r.createdAt),
    }));
  }

  async list(organizationId: string, userId: string, q: Lean) {
    await this.s.require(organizationId, userId, ChurchPermission.ViewInvitations);
    const org = await this.s.organization(organizationId);
    const showGuests = await this.canSeeGuests(organizationId, userId);
    const filter = this.recordFilter(org._id, q, showGuests);
    const page = Math.max(1, Number(q.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(q.pageSize) || 20));
    const [rows, total] = await Promise.all([
      this.s.invitationModel.find(filter).sort({ lastActivityAt: -1, _id: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean().exec() as Promise<Lean[]>,
      this.s.invitationModel.countDocuments(filter),
    ]);
    return { items: await this.recordsOut(org._id, rows, showGuests), total, page, pageSize, showGuests };
  }

  private async record(orgId: Types.ObjectId, id: string, withEmail = false): Promise<Lean> {
    const q = this.s.invitationModel.findOne({ _id: this.s.oid(id, 'invitation'), organizationId: orgId });
    if (withEmail) q.select('+guestEmail');
    const r = (await q.lean().exec()) as Lean | null;
    if (!r) throw new NotFoundException('Invitation not found.');
    return r;
  }

  private async campaignFinal(campaignId: unknown): Promise<boolean> {
    if (!campaignId) return false;
    const c = (await this.s.campaignModel.findById(campaignId).select('results.finalizedAt').lean().exec()) as Lean | null;
    return Boolean(c?.results?.finalizedAt);
  }

  async detail(organizationId: string, userId: string, id: string) {
    await this.s.require(organizationId, userId, ChurchPermission.ViewInvitations);
    const org = await this.s.organization(organizationId);
    const privateOk = await this.s.can(organizationId, userId, ChurchPermission.ViewPrivateMemberInfo);
    const r = await this.record(org._id, id, privateOk);
    const [out] = await this.recordsOut(org._id, [r], await this.canSeeGuests(organizationId, userId), privateOk);
    const actorIds = [...new Set([...(r.history ?? []), ...(r.attendance ?? [])].map((h: Lean) => String(h.by ?? '')).filter((x) => Types.ObjectId.isValid(x)))];
    const actors = new Map<string, string>();
    const User = this.s.model('User');
    if (actorIds.length && User) for (const u of (await User.find({ _id: { $in: actorIds.map((x) => new Types.ObjectId(x)) } }).select('firstName lastName').lean().exec()) as Lean[]) actors.set(String(u._id), [u.firstName, u.lastName].filter(Boolean).join(' '));
    return {
      ...out,
      visitorId: r.visitorId ? String(r.visitorId) : null,
      rsvp: r.rsvp ? { mode: r.rsvp.mode, attendance: r.rsvp.attendance, guests: r.rsvp.guests ?? 0, message: privateOk ? r.rsvp.message || '' : '', consent: Boolean(r.rsvp.consent), at: iso(r.rsvp.at), plannedFor: iso(r.rsvp.plannedFor) } : null,
      declineReason: r.declineReason || '',
      registrationCount: (r.registrationIds ?? []).length,
      visitCount: (r.visitIds ?? []).length,
      attendance: (r.attendance ?? []).map((a: Lean) => ({ at: iso(a.at), method: a.method, online: Boolean(a.online), by: a.by ? (actors.get(String(a.by)) ?? 'Staff') : null, note: a.note || '' })),
      history: (r.history ?? []).map((h: Lean) => ({ at: iso(h.at), action: h.action, note: h.note || '', by: h.by ? (actors.get(String(h.by)) ?? 'Staff') : null })),
      final: await this.campaignFinal(r.campaignId),
    };
  }

  async verifyAttendance(organizationId: string, userId: string, id: string, body: Lean) {
    await this.s.require(organizationId, userId, ChurchPermission.ManageInvitations);
    const org = await this.s.organization(organizationId);
    const settings = await this.s.requireEnabled(org._id);
    if (!settings.acceptStaffConfirmation) throw new ForbiddenException('Staff confirmation of attendance is turned off in Settings.');
    const r = await this.record(org._id, id);
    if (r.revokedAt) throw new BadRequestException('This invitation was revoked.');
    if (!r.acceptedAt) throw new BadRequestException('The guest has not responded to this invitation yet.');
    if (await this.campaignFinal(r.campaignId)) throw new BadRequestException('This campaign’s results are final. Record a correction on the campaign instead.');
    const date = str(body?.date, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequestException('Choose the attendance date.');
    const at = new Date(`${date}T12:00:00Z`);
    if (at.getTime() > Date.now() + DAY) throw new BadRequestException('Attendance cannot be confirmed for a future date.');
    if (at.getTime() < new Date(r.acceptedAt).getTime() - 2 * DAY) throw new BadRequestException('Attendance must be on or after the guest responded.');
    const added = await this.addAttendance(r._id, { at, key: `staff:${date}`, method: 'staff', online: body?.online === true, by: userId, note: str(body?.note, 300) });
    if (!added) throw new ConflictException('Attendance on this date is already recorded.');
    await this.s.audit(org._id, userId, { action: 'invitation.attendance_verified', targetType: 'invitation', targetId: String(r._id), targetLabel: r.reference, details: `${date}${body?.online ? ' (online)' : ''}` });
    const fresh = await this.record(org._id, id);
    await this.tellInviterAttended(fresh);
    return this.detail(organizationId, userId, id);
  }

  async removeAttendance(organizationId: string, userId: string, id: string, body: Lean) {
    await this.s.require(organizationId, userId, ChurchPermission.ManageInvitations);
    const org = await this.s.organization(organizationId);
    const reason = str(body?.reason, 300);
    if (!reason) throw new BadRequestException('Give a reason for the correction.');
    const r = await this.record(org._id, id);
    if (await this.campaignFinal(r.campaignId)) throw new BadRequestException('This campaign’s results are final.');
    const at = str(body?.at, 40);
    const entry = (r.attendance ?? []).find((a: Lean) => iso(a.at) === at);
    if (!entry) throw new NotFoundException('Attendance entry not found.');
    const rest = (r.attendance as Lean[]).filter((a) => a !== entry);
    const first = rest.map((a) => a.at as Date).sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
    await this.s.invitationModel
      .updateOne({ _id: r._id }, { $pull: { attendance: { key: entry.key } }, $set: { attendedAt: first }, $push: { history: { at: new Date(), by: new Types.ObjectId(userId), action: 'attendance_removed', note: reason } } })
      .exec();
    await this.restage(r._id);
    await this.s.audit(org._id, userId, { action: 'invitation.attendance_removed', targetType: 'invitation', targetId: String(r._id), targetLabel: r.reference, before: { key: entry.key }, details: reason });
    return this.detail(organizationId, userId, id);
  }

  async correctAttribution(organizationId: string, userId: string, id: string, body: Lean) {
    await this.s.require(organizationId, userId, ChurchPermission.ManageInvitations);
    const org = await this.s.organization(organizationId);
    const reason = str(body?.reason, 300);
    if (!reason) throw new BadRequestException('Give a reason for the correction.');
    const r = await this.record(org._id, id);
    if (await this.campaignFinal(r.campaignId)) throw new BadRequestException('This campaign’s results are final.');
    let membership: Lean | null = null;
    if (body?.membershipId) {
      const Membership = this.s.model('Membership');
      membership = Membership ? ((await Membership.findOne({ _id: this.s.oid(body.membershipId, 'member'), organizationId: org._id }).select('_id userId').lean().exec()) as Lean | null) : null;
      if (!membership) throw new BadRequestException('Choose a member of this organization.');
    }
    await this.s.invitationModel
      .updateOne(
        { _id: r._id },
        {
          $set: { inviterMembershipId: membership?._id ?? null, inviterUserId: membership?.userId ?? null, lastActivityAt: new Date() },
          $push: { history: { at: new Date(), by: new Types.ObjectId(userId), action: 'attribution_corrected', note: reason } },
        },
      )
      .exec();
    await this.s.audit(org._id, userId, {
      action: 'invitation.attribution_corrected',
      targetType: 'invitation',
      targetId: String(r._id),
      targetLabel: r.reference,
      before: { inviterMembershipId: r.inviterMembershipId ? String(r.inviterMembershipId) : null },
      after: { inviterMembershipId: membership ? String(membership._id) : null },
      details: reason,
    });
    return this.detail(organizationId, userId, id);
  }

  async reviewFlag(organizationId: string, userId: string, id: string, body: Lean) {
    await this.s.require(organizationId, userId, ChurchPermission.ManageCampaigns);
    const org = await this.s.organization(organizationId);
    const r = await this.record(org._id, id);
    if (await this.campaignFinal(r.campaignId)) throw new BadRequestException('This campaign’s results are final.');
    const kind = String(body?.kind ?? '');
    const decision = body?.decision === 'exclude' ? 'exclude' : body?.decision === 'count' ? 'count' : '';
    if (!decision) throw new BadRequestException('Choose whether this record counts.');
    const note = str(body?.note, 300);
    const idx = (r.flags ?? []).findIndex((f: Lean) => f.kind === kind);
    if (idx < 0) throw new NotFoundException('Flag not found.');
    await this.s.invitationModel
      .updateOne(
        { _id: r._id },
        {
          $set: { [`flags.${idx}.resolved`]: true, [`flags.${idx}.excluded`]: decision === 'exclude', [`flags.${idx}.by`]: new Types.ObjectId(userId), [`flags.${idx}.note`]: note },
          $push: { history: { at: new Date(), by: new Types.ObjectId(userId), action: `flag_${decision}`, note: `${kind}${note ? ` — ${note}` : ''}` } },
        },
      )
      .exec();
    await this.s.audit(org._id, userId, { action: 'invitation.flag_reviewed', targetType: 'invitation', targetId: String(r._id), targetLabel: r.reference, details: `${kind}: ${decision}${note ? ` — ${note}` : ''}` });
    return this.detail(organizationId, userId, id);
  }

  async revoke(organizationId: string, userId: string, id: string, body: Lean) {
    await this.s.require(organizationId, userId, ChurchPermission.ManageInvitations);
    const org = await this.s.organization(organizationId);
    const reason = str(body?.reason, 300);
    if (!reason) throw new BadRequestException('Give a reason.');
    const r = await this.record(org._id, id);
    if (r.revokedAt) throw new BadRequestException('Already revoked.');
    if (await this.campaignFinal(r.campaignId)) throw new BadRequestException('This campaign’s results are final.');
    await this.s.invitationModel.updateOne({ _id: r._id }, { $set: { revokedAt: new Date(), stage: 'revoked' }, $push: { history: { at: new Date(), by: new Types.ObjectId(userId), action: 'revoked', note: reason } } }).exec();
    await this.s.audit(org._id, userId, { action: 'invitation.revoked', targetType: 'invitation', targetId: String(r._id), targetLabel: r.reference, details: reason });
    return this.detail(organizationId, userId, id);
  }

  async archive(organizationId: string, userId: string, id: string, archive: boolean) {
    await this.s.require(organizationId, userId, ChurchPermission.ManageInvitations);
    const org = await this.s.organization(organizationId);
    const r = await this.record(org._id, id);
    await this.s.invitationModel
      .updateOne({ _id: r._id }, { $set: { archivedAt: archive ? new Date() : null }, $push: { history: { at: new Date(), by: new Types.ObjectId(userId), action: archive ? 'archived' : 'restored' } } })
      .exec();
    await this.s.audit(org._id, userId, { action: archive ? 'invitation.archived' : 'invitation.restored', targetType: 'invitation', targetId: String(r._id), targetLabel: r.reference });
    return this.detail(organizationId, userId, id);
  }

  /* ================================================================== sweep */

  async sweep(now = new Date()): Promise<void> {
    if (this.sweeping) return;
    this.sweeping = true;
    try {
      await this.s.invitationModel
        .updateMany(
          { stage: 'sent', acceptedAt: null, declinedAt: null, expiredAt: null, expiresAt: { $ne: null, $lte: now } },
          { $set: { expiredAt: now, stage: 'expired' }, $push: { history: { at: now, action: 'expired' } } },
        )
        .exec();
      await this.reconcileMembership();
      await this.applyRetention(now);
    } finally {
      this.sweeping = false;
    }
  }

  /** Remove guest-identifying details from records older than the organization's retention; counts stay. */
  private async applyRetention(now: Date) {
    const orgs = (await this.s.settingsModel.find({ retentionYears: { $gt: 0 } }).select('organizationId retentionYears').limit(200).lean().exec()) as Lean[];
    for (const o of orgs) {
      const before = new Date(now.getTime() - Number(o.retentionYears) * 365 * DAY);
      await this.s.invitationModel
        .updateMany(
          { organizationId: o.organizationId, createdAt: { $lt: before }, guestName: { $ne: 'Anonymized guest' } },
          { $set: { guestName: 'Anonymized guest', guestEmail: '', visitorId: null, guestUserId: null, networkKey: '', recipientTokenHash: null } },
        )
        .exec();
    }
  }
}
