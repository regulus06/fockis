/**
 * InviteRewardsService — rewards & distinctions an organization defines, the
 * awards given to members (pending review → awarded → claimed → distributed),
 * certificate data and public certificate verification.
 *
 * Creating a reward or an award never charges anyone or moves money: a value
 * is informational; distribution is recorded by an authorized person.
 */

import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';

import { ChurchPermission } from '../enums/permission.enum';
import { DEFAULT_DISTINCTIONS, REWARD_KINDS } from './invitations.logic';
import { type Lean } from './invitations.schemas';
import { InviteCampaignsService } from './invite-campaigns.service';
import { InviteStore, iso, siteOrigin, str } from './invitations.store';

const COLOR = /^#[0-9a-f]{6}$/i;

@Injectable()
export class InviteRewardsService {
  constructor(
    private readonly s: InviteStore,
    private readonly campaigns: InviteCampaignsService,
  ) {}

  /* ================================================================ rewards */

  private rewardOut(r: Lean, awarded = 0) {
    return {
      id: String(r._id),
      name: r.name,
      description: r.description || '',
      kind: r.kind,
      imageUrl: r.imageUrl || null,
      design: { color: r.design?.color || '', icon: r.design?.icon || 'award', tier: r.design?.tier || 'none' },
      eligibility: r.eligibility || '',
      campaignId: r.campaignId ? String(r.campaignId) : null,
      position: r.position || 0,
      value: r.valueMinor ? { amountMinor: r.valueMinor, currency: r.currency || '' } : null,
      quantity: r.quantity || 0,
      remaining: r.quantity ? Math.max(0, r.quantity - awarded) : null,
      awarded,
      expiresAt: iso(r.expiresAt),
      instructions: r.instructions || '',
      certificate: r.certificate !== false,
      status: r.status,
      createdAt: iso(r.createdAt),
    };
  }

  async listRewards(organizationId: string, userId: string, q: Lean) {
    await this.s.require(organizationId, userId, ChurchPermission.ViewInvitations);
    const org = await this.s.organization(organizationId);
    const filter: Lean = { organizationId: org._id };
    if (['draft', 'available', 'cancelled'].includes(String(q.status))) filter.status = q.status;
    if (q.campaignId && Types.ObjectId.isValid(String(q.campaignId))) filter.campaignId = new Types.ObjectId(String(q.campaignId));
    const rows = (await this.s.rewardModel.find(filter).sort({ status: 1, position: 1, name: 1 }).limit(300).lean().exec()) as Lean[];
    const counts = new Map<string, number>();
    for (const a of (await this.s.awardModel.aggregate([{ $match: { organizationId: org._id, status: { $ne: 'cancelled' } } }, { $group: { _id: '$rewardId', n: { $sum: 1 } } }]).exec()) as Lean[]) counts.set(String(a._id), a.n);
    return {
      items: rows.map((r) => this.rewardOut(r, counts.get(String(r._id)) ?? 0)),
      suggestions: rows.length ? [] : DEFAULT_DISTINCTIONS,
      canManage: await this.s.can(organizationId, userId, ChurchPermission.ManageRewards),
      canApprove: await this.s.can(organizationId, userId, ChurchPermission.ApproveRewards),
    };
  }

  private async cleanReward(org: Lean, body: Lean, current: Lean | null): Promise<Lean> {
    const out: Lean = {};
    const has = (k: string) => body && Object.prototype.hasOwnProperty.call(body, k);
    if (has('name') || !current) {
      out.name = str(body?.name, 80);
      if (!out.name) throw new BadRequestException('Give the reward a name.');
    }
    if (has('description')) out.description = str(body.description, 500);
    if (has('kind')) out.kind = (REWARD_KINDS as readonly string[]).includes(body.kind) ? body.kind : 'digital_distinction';
    if (has('imageUrl')) out.imageUrl = this.s.ownImage(String(org._id), body.imageUrl);
    if (has('design')) {
      const d = body.design ?? {};
      out.design = {
        color: COLOR.test(String(d.color ?? '')) ? String(d.color) : '',
        icon: ['award', 'trophy', 'medal', 'star', 'heart', 'users', 'crown', 'gift'].includes(d.icon) ? d.icon : 'award',
        tier: ['gold', 'silver', 'bronze', 'blue', 'none'].includes(d.tier) ? d.tier : 'none',
      };
    }
    if (has('eligibility')) out.eligibility = str(body.eligibility, 500);
    if (has('campaignId')) {
      out.campaignId = null;
      if (body.campaignId) {
        const c = await this.s.campaignModel.exists({ _id: this.s.oid(body.campaignId, 'campaign'), organizationId: org._id });
        if (!c) throw new BadRequestException('Choose a campaign of this organization.');
        out.campaignId = new Types.ObjectId(String(body.campaignId));
      }
    }
    if (has('position')) out.position = Math.max(0, Math.min(100, Math.floor(Number(body.position) || 0)));
    if (has('value')) {
      const amount = Math.round(Number(body.value?.amount ?? 0) * 100);
      if (!Number.isFinite(amount) || amount < 0 || amount > 100_000_000) throw new BadRequestException('Enter a valid value.');
      const currency = String(body.value?.currency ?? '').toUpperCase();
      if (amount > 0 && !/^[A-Z]{3}$/.test(currency)) throw new BadRequestException('Choose the currency.');
      out.valueMinor = amount;
      out.currency = amount > 0 ? currency : '';
    }
    if (has('quantity')) out.quantity = Math.max(0, Math.min(100_000, Math.floor(Number(body.quantity) || 0)));
    if (has('expiresAt')) out.expiresAt = /^\d{4}-\d{2}-\d{2}$/.test(String(body.expiresAt ?? '')) ? new Date(`${body.expiresAt}T23:59:59Z`) : null;
    if (has('instructions')) out.instructions = str(body.instructions, 1000);
    if (has('certificate')) out.certificate = body.certificate !== false;
    if (has('status')) out.status = ['draft', 'available', 'cancelled'].includes(body.status) ? body.status : 'available';
    return out;
  }

  async createReward(organizationId: string, userId: string, body: Lean) {
    await this.s.require(organizationId, userId, ChurchPermission.ManageRewards);
    const org = await this.s.organization(organizationId);
    await this.s.requireEnabled(org._id, 'rewardsEnabled');
    const data = await this.cleanReward(org, body, null);
    const doc = await this.s.rewardModel.create({ ...data, organizationId: org._id, createdBy: new Types.ObjectId(userId), updatedBy: new Types.ObjectId(userId) });
    await this.s.audit(org._id, userId, { action: 'reward.created', targetType: 'invite_reward', targetId: String(doc._id), targetLabel: data.name });
    return this.rewardOut(doc.toObject());
  }

  async updateReward(organizationId: string, userId: string, id: string, body: Lean) {
    await this.s.require(organizationId, userId, ChurchPermission.ManageRewards);
    const org = await this.s.organization(organizationId);
    const r = (await this.s.rewardModel.findOne({ _id: this.s.oid(id, 'reward'), organizationId: org._id }).lean().exec()) as Lean | null;
    if (!r) throw new NotFoundException('Reward not found.');
    const data = await this.cleanReward(org, body, r);
    await this.s.rewardModel.updateOne({ _id: r._id }, { $set: { ...data, updatedBy: new Types.ObjectId(userId) } }).exec();
    await this.s.audit(org._id, userId, { action: 'reward.updated', targetType: 'invite_reward', targetId: String(r._id), targetLabel: r.name, details: Object.keys(data).join(', ') });
    return this.rewardOut({ ...r, ...data });
  }

  /* ================================================================= awards */

  private async awardsOut(orgId: Types.ObjectId, rows: Lean[]) {
    const names = await this.s.memberCards(orgId, rows.map((a) => a.membershipId));
    const cIds = [...new Set(rows.map((a) => String(a.campaignId ?? '')).filter(Boolean))].map((x) => new Types.ObjectId(x));
    const campaigns = new Map<string, string>();
    if (cIds.length) for (const c of (await this.s.campaignModel.find({ _id: { $in: cIds } }).select('name').lean().exec()) as Lean[]) campaigns.set(String(c._id), c.name);
    return rows.map((a) => ({
      id: String(a._id),
      title: a.title,
      description: a.description || '',
      kind: a.kind,
      position: a.position || 0,
      score: a.score || 0,
      status: a.status,
      member: { id: String(a.membershipId), name: names.get(String(a.membershipId))?.name ?? 'Member', avatarUrl: names.get(String(a.membershipId))?.avatarUrl ?? null },
      campaign: a.campaignId ? { id: String(a.campaignId), name: campaigns.get(String(a.campaignId)) ?? 'Campaign' } : null,
      rewardId: a.rewardId ? String(a.rewardId) : null,
      certificateNumber: a.certificateNumber,
      verifyUrl: `${siteOrigin()}/certificates/verify/${a.verifyToken}`,
      showOnProfile: Boolean(a.showOnProfile),
      awardedAt: iso(a.awardedAt),
      claimedAt: iso(a.claimedAt),
      distributedAt: iso(a.distributedAt),
      cancelledAt: iso(a.cancelledAt),
      createdAt: iso(a.createdAt),
    }));
  }

  async listAwards(organizationId: string, userId: string, q: Lean) {
    await this.s.require(organizationId, userId, ChurchPermission.ViewInvitations);
    const org = await this.s.organization(organizationId);
    const filter: Lean = { organizationId: org._id };
    if (['pending_review', 'awarded', 'claimed', 'distributed', 'cancelled'].includes(String(q.status))) filter.status = q.status;
    if (q.campaignId && Types.ObjectId.isValid(String(q.campaignId))) filter.campaignId = new Types.ObjectId(String(q.campaignId));
    if (/^\d{4}$/.test(String(q.year ?? ''))) {
      const y = Number(q.year);
      filter.createdAt = { $gte: new Date(Date.UTC(y, 0, 1)), $lt: new Date(Date.UTC(y + 1, 0, 1)) };
    }
    const rows = (await this.s.awardModel.find(filter).sort({ createdAt: -1 }).limit(300).lean().exec()) as Lean[];
    return { items: await this.awardsOut(org._id, rows) };
  }

  /** Give a reward directly (e.g. volunteer recognition), outside a campaign's automatic prizes. */
  async grant(organizationId: string, userId: string, body: Lean) {
    await this.s.require(organizationId, userId, ChurchPermission.ApproveRewards);
    const org = await this.s.organization(organizationId);
    await this.s.requireEnabled(org._id, 'rewardsEnabled');
    const reward = (await this.s.rewardModel.findOne({ _id: this.s.oid(body?.rewardId, 'reward'), organizationId: org._id, status: 'available' }).lean().exec()) as Lean | null;
    if (!reward) throw new BadRequestException('Choose an available reward.');
    if (reward.expiresAt && reward.expiresAt < new Date()) throw new BadRequestException('This reward has expired.');
    if (reward.quantity) {
      const used = await this.s.awardModel.countDocuments({ rewardId: reward._id, status: { $ne: 'cancelled' } });
      if (used >= reward.quantity) throw new BadRequestException('No more of this reward is available.');
    }
    const Membership = this.s.model('Membership');
    const m = Membership ? ((await Membership.findOne({ _id: this.s.oid(body?.membershipId, 'member'), organizationId: org._id }).select('_id').lean().exec()) as Lean | null) : null;
    if (!m) throw new BadRequestException('Choose a member of this organization.');
    let campaign: Lean | null = null;
    if (body?.campaignId) {
      campaign = (await this.s.campaignModel.findOne({ _id: this.s.oid(body.campaignId, 'campaign'), organizationId: org._id }).lean().exec()) as Lean | null;
      if (!campaign) throw new BadRequestException('Choose a campaign of this organization.');
    }
    const id = await this.campaigns.createAward(org, campaign, reward, { inviterId: String(m._id) }, { label: str(body?.title, 120) }, 'awarded', userId);
    if (!id) throw new BadRequestException('This member already has this reward for this campaign.');
    await this.s.audit(org._id, userId, { action: 'award.granted', targetType: 'invite_award', targetId: id, targetLabel: reward.name });
    const doc = (await this.s.awardModel.findById(id).lean().exec()) as Lean;
    return (await this.awardsOut(org._id, [doc]))[0];
  }

  async setAwardStatus(organizationId: string, userId: string, id: string, body: Lean) {
    await this.s.require(organizationId, userId, ChurchPermission.ApproveRewards);
    const org = await this.s.organization(organizationId);
    const a = (await this.s.awardModel.findOne({ _id: this.s.oid(id, 'award'), organizationId: org._id }).lean().exec()) as Lean | null;
    if (!a) throw new NotFoundException('Award not found.');
    const to = String(body?.status ?? '');
    const allowed: Record<string, string[]> = { pending_review: ['awarded', 'cancelled'], awarded: ['claimed', 'distributed', 'cancelled'], claimed: ['distributed', 'cancelled'], distributed: [], cancelled: [] };
    if (!allowed[a.status]?.includes(to)) throw new BadRequestException(`An award that is ${a.status.replace('_', ' ')} cannot become ${to.replace('_', ' ')}.`);
    const note = str(body?.note, 300);
    if (to === 'cancelled' && !note) throw new BadRequestException('Give a reason for cancelling.');
    const now = new Date();
    const set: Lean = { status: to };
    if (to === 'awarded') Object.assign(set, { awardedAt: now, awardedBy: new Types.ObjectId(userId) });
    if (to === 'claimed') set.claimedAt = now;
    if (to === 'distributed') Object.assign(set, { distributedAt: now, distributedBy: new Types.ObjectId(userId) });
    if (to === 'cancelled') set.cancelledAt = now;
    const res = await this.s.awardModel.updateOne({ _id: a._id, status: a.status }, { $set: set, $push: { history: { at: now, by: new Types.ObjectId(userId), action: to, note } } }).exec();
    if (!res.modifiedCount) throw new BadRequestException('This award changed meanwhile. Reload and try again.');
    await this.s.audit(org._id, userId, { action: `award.${to}`, targetType: 'invite_award', targetId: String(a._id), targetLabel: a.title, before: { status: a.status }, after: { status: to }, details: note });
    if (to === 'awarded' && a.userId && (await this.s.wantsNotifications(org._id, a.membershipId))) {
      await this.s.notify([String(a.userId)], {
        title: 'Your reward was approved',
        message: `${org.name} awarded you "${a.title}". Your certificate is available in My Invitations.`,
        link: `/organizations/${String(org._id)}/my-invitations/rewards`,
        entityId: String(a._id),
        entityType: 'invite_award',
      });
    }
    const doc = (await this.s.awardModel.findById(a._id).lean().exec()) as Lean;
    return (await this.awardsOut(org._id, [doc]))[0];
  }

  /* ============================================================ certificates */

  private async certificateOf(a: Lean) {
    const org = await this.s.organization(String(a.organizationId));
    const settings = await this.s.settings(org._id);
    const names = await this.s.memberCards(org._id, [a.membershipId]);
    const campaign = a.campaignId ? ((await this.s.campaignModel.findById(a.campaignId).select('name').lean().exec()) as Lean | null) : null;
    return {
      certificateNumber: a.certificateNumber,
      memberName: names.get(String(a.membershipId))?.name ?? 'Member',
      title: a.title,
      description: a.description || '',
      campaign: campaign?.name ?? null,
      organization: { name: org.name, logoUrl: org.logoUrl ?? null },
      awardedAt: iso(a.awardedAt ?? a.createdAt),
      signatureName: settings.certificateSignatureName,
      signatureTitle: settings.certificateSignatureTitle,
      accent: settings.certificateAccent || '',
      verifyUrl: `${siteOrigin()}/certificates/verify/${a.verifyToken}`,
      status: a.status,
    };
  }

  /** Certificate for staff, or for the member it belongs to. */
  async certificate(organizationId: string, userId: string, id: string) {
    const org = await this.s.organization(organizationId);
    const a = (await this.s.awardModel.findOne({ _id: this.s.oid(id, 'award'), organizationId: org._id }).lean().exec()) as Lean | null;
    if (!a) throw new NotFoundException('Award not found.');
    const mine = a.userId && String(a.userId) === userId;
    if (!mine) await this.s.require(organizationId, userId, ChurchPermission.ViewInvitations);
    if (!['awarded', 'claimed', 'distributed'].includes(a.status)) throw new ForbiddenException('The certificate is available once the award is approved.');
    return this.certificateOf(a);
  }

  /** Public: is this certificate genuine? Shows only what is printed on it. */
  async verify(token: string) {
    if (!/^[A-Za-z0-9_-]{20,40}$/.test(token)) throw new NotFoundException('Certificate not found.');
    const a = (await this.s.awardModel.findOne({ verifyToken: token }).lean().exec()) as Lean | null;
    if (!a || a.status === 'pending_review') throw new NotFoundException('Certificate not found.');
    const c = await this.certificateOf(a);
    return { valid: a.status !== 'cancelled', ...c, signatureName: undefined, signatureTitle: undefined };
  }

  /* ================================================================= member */

  async myAwards(organizationId: string, userId: string) {
    const org = await this.s.organization(organizationId);
    const m = await this.s.activeMembership(org._id, userId);
    const rows = (await this.s.awardModel.find({ organizationId: org._id, membershipId: m._id, status: { $in: ['awarded', 'claimed', 'distributed'] } }).sort({ createdAt: -1 }).lean().exec()) as Lean[];
    return { items: await this.awardsOut(org._id, rows) };
  }

  async updateMyAward(organizationId: string, userId: string, id: string, body: Lean) {
    const org = await this.s.organization(organizationId);
    const m = await this.s.activeMembership(org._id, userId);
    const a = (await this.s.awardModel.findOne({ _id: this.s.oid(id, 'award'), organizationId: org._id, membershipId: m._id }).lean().exec()) as Lean | null;
    if (!a) throw new NotFoundException('Award not found.');
    const set: Lean = {};
    if (typeof body?.showOnProfile === 'boolean') set.showOnProfile = body.showOnProfile;
    if (body?.claim === true) {
      if (a.status !== 'awarded') throw new BadRequestException('This reward cannot be claimed.');
      set.status = 'claimed';
      set.claimedAt = new Date();
    }
    if (!Object.keys(set).length) return (await this.awardsOut(org._id, [a]))[0];
    await this.s.awardModel.updateOne({ _id: a._id }, { $set: set, $push: { history: { at: new Date(), by: new Types.ObjectId(userId), action: set.status ? 'claimed' : 'profile_visibility' } } }).exec();
    const doc = (await this.s.awardModel.findById(a._id).lean().exec()) as Lean;
    return (await this.awardsOut(org._id, [doc]))[0];
  }

  /** Distinctions a member chose to show on their organization profile. */
  async publicDistinctions(organizationId: string, membershipId: string) {
    const org = await this.s.organization(organizationId);
    const settings = await this.s.settings(org._id);
    if (!settings.enabled || !settings.publicRecognition) return { items: [] };
    const rows = (await this.s.awardModel
      .find({ organizationId: org._id, membershipId: this.s.oid(membershipId, 'member'), showOnProfile: true, status: { $in: ['awarded', 'claimed', 'distributed'] } })
      .select('title kind awardedAt campaignId')
      .sort({ awardedAt: -1 })
      .limit(20)
      .lean()
      .exec()) as Lean[];
    return { items: rows.map((a) => ({ title: a.title, kind: a.kind, awardedAt: iso(a.awardedAt) })) };
  }
}
