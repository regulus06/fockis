/**
 * InviteStore — what every Invitations & Recognition service shares: the
 * collections, organization lookups, permission checks (the existing
 * ChurchPermission system), member names, settings, audit and notifications.
 */

import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { createHmac } from 'crypto';
import { Connection, Model, Types } from 'mongoose';

import { NotificationsService } from '../../notifications/notifications.service';
import { AdminCenterService } from '../admin-center/admin-center.service';
import { ChurchPermission } from '../enums/permission.enum';
import { MembershipStatus } from '../enums/membership-status.enum';
import { MembersService } from '../members/services/members.service';
import { INVITE_MODELS, type Lean } from './invitations.schemas';

export const ADMIN_ROLES = ['administrator', 'pastor_director'];

const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : d ? new Date(String(d)).toISOString() : null);
export { iso };

export function siteOrigin(): string {
  return String(process.env.WEB_APP_URL || process.env.FRONTEND_URL || process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/+$/, '');
}

export function str(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

/** Settings with defaults (no document needed). */
export function settingsDefaults(s: Lean | null): Lean {
  return {
    enabled: s?.enabled !== false,
    campaignsEnabled: s?.campaignsEnabled !== false,
    memberLinksEnabled: s?.memberLinksEnabled !== false,
    qrEnabled: s?.qrEnabled !== false,
    leaderboardEnabled: s?.leaderboardEnabled !== false,
    leaderboardVisibleToMembers: s?.leaderboardVisibleToMembers === true,
    leaderboardSize: Number(s?.leaderboardSize ?? 10) || 10,
    anonymousLeaderboard: s?.anonymousLeaderboard === true,
    rewardsEnabled: s?.rewardsEnabled !== false,
    publicRecognition: s?.publicRecognition === true,
    invitationExpiryDays: Number(s?.invitationExpiryDays ?? 30),
    defaultMetric: s?.defaultMetric || 'verified_guests',
    acceptStaffConfirmation: s?.acceptStaffConfirmation !== false,
    notifyInviterOnRegistration: s?.notifyInviterOnRegistration !== false,
    notifyInviterOnAttendance: s?.notifyInviterOnAttendance !== false,
    notifyMembersOnPublish: s?.notifyMembersOnPublish === true,
    notifyAdminsCampaignEnding: s?.notifyAdminsCampaignEnding !== false,
    retentionYears: Number(s?.retentionYears ?? 0),
    certificateSignatureName: s?.certificateSignatureName ?? '',
    certificateSignatureTitle: s?.certificateSignatureTitle ?? '',
    certificateAccent: s?.certificateAccent ?? '',
    currency: s?.currency ?? '',
    requireRewardApproval: s?.requireRewardApproval !== false,
    showGuestNamesToInviters: s?.showGuestNamesToInviters !== false,
    whatToExpect: Array.isArray(s?.whatToExpect) ? s.whatToExpect : null,
    quickFields: s?.quickFields && typeof s.quickFields === 'object' ? s.quickFields : {},
  };
}

@Injectable()
export class InviteStore {
  readonly logger = new Logger('Invitations');

  constructor(
    @InjectModel(INVITE_MODELS.settings) readonly settingsModel: Model<any>,
    @InjectModel(INVITE_MODELS.campaign) readonly campaignModel: Model<any>,
    @InjectModel(INVITE_MODELS.link) readonly linkModel: Model<any>,
    @InjectModel(INVITE_MODELS.open) readonly openModel: Model<any>,
    @InjectModel(INVITE_MODELS.invitation) readonly invitationModel: Model<any>,
    @InjectModel(INVITE_MODELS.reward) readonly rewardModel: Model<any>,
    @InjectModel(INVITE_MODELS.award) readonly awardModel: Model<any>,
    @InjectModel(INVITE_MODELS.prefs) readonly prefsModel: Model<any>,
    @InjectConnection() readonly connection: Connection,
    readonly members: MembersService,
    readonly notifications: NotificationsService,
    readonly adminCenter: AdminCenterService,
  ) {}

  /* ------------------------------------------------------------ basics */

  oid(id: unknown, what: string): Types.ObjectId {
    if (!id || !Types.ObjectId.isValid(String(id))) throw new BadRequestException(`Invalid ${what}.`);
    return new Types.ObjectId(String(id));
  }

  model(name: string): Model<any> | null {
    return (this.connection.models[name] as Model<any>) ?? null;
  }

  async organization(organizationId: string): Promise<Lean> {
    const Org = this.model('Organization');
    if (!Org) throw new NotFoundException('Organization not found.');
    const org = (await Org.findById(this.oid(organizationId, 'organization ID'))
      .select('name organizationType status logoUrl bannerUrl createdByUserId')
      .lean()
      .exec()) as Lean | null;
    if (!org) throw new NotFoundException('Organization not found.');
    return org;
  }

  async timeZone(orgId: Types.ObjectId): Promise<string> {
    const Prefs = this.model('OrganizationPreferences');
    const p = Prefs ? ((await Prefs.findOne({ organizationId: orgId }).select('timeZone currency').lean().exec()) as Lean | null) : null;
    const z = String(p?.timeZone ?? '');
    try {
      if (z) new Intl.DateTimeFormat('en', { timeZone: z });
      return z || 'UTC';
    } catch {
      return 'UTC';
    }
  }

  async orgCurrency(orgId: Types.ObjectId): Promise<string> {
    const Prefs = this.model('OrganizationPreferences');
    const p = Prefs ? ((await Prefs.findOne({ organizationId: orgId }).select('currency').lean().exec()) as Lean | null) : null;
    return /^[A-Z]{3}$/.test(String(p?.currency ?? '')) ? String(p?.currency) : 'USD';
  }

  async settings(orgId: Types.ObjectId): Promise<Lean> {
    return settingsDefaults((await this.settingsModel.findOne({ organizationId: orgId }).lean().exec()) as Lean | null);
  }

  /** HMAC of a network address (never stored in clear). */
  network(ip: string | undefined): string {
    if (!ip) return '';
    const secret = process.env.INVITE_HASH_SECRET || process.env.JWT_SECRET || 'fockis-invitations';
    return createHmac('sha256', secret).update(ip).digest('hex').slice(0, 32);
  }

  /* -------------------------------------------------------- permissions */

  async can(organizationId: string, userId: string, p: ChurchPermission): Promise<boolean> {
    return this.members.hasPermission(organizationId, userId, p).catch(() => false);
  }

  async require(organizationId: string, userId: string, p: ChurchPermission): Promise<void> {
    await this.members.requirePermission(organizationId, userId, p);
  }

  async requireEnabled(orgId: Types.ObjectId, key?: string): Promise<Lean> {
    const s = await this.settings(orgId);
    if (!s.enabled) throw new ForbiddenException('Invitations & Recognition is turned off for this organization.');
    if (key && !s[key]) throw new ForbiddenException('This part of Invitations & Recognition is turned off in Settings.');
    return s;
  }

  /** The caller's active membership (members' own features). */
  async activeMembership(orgId: Types.ObjectId, userId: string): Promise<Lean> {
    const Membership = this.model('Membership');
    if (!Membership || !Types.ObjectId.isValid(userId)) throw new ForbiddenException('Members only.');
    const m = (await Membership.findOne({ organizationId: orgId, userId: new Types.ObjectId(userId), status: MembershipStatus.Active })
      .select('_id userId role branchId departmentIds groupIds profile.displayName profile.avatarUrl')
      .lean()
      .exec()) as Lean | null;
    if (!m) {
      const org = await this.organization(String(orgId));
      if (String(org.createdByUserId ?? '') === userId) {
        const owner = await this.members.ensureOwnerMembership(String(orgId));
        return (owner as any).toObject ? (owner as any).toObject() : (owner as Lean);
      }
      throw new ForbiddenException('Only active members can use invitations.');
    }
    return m;
  }

  /* -------------------------------------------------------------- names */

  async memberCards(orgId: Types.ObjectId, membershipIds: (Types.ObjectId | string | null | undefined)[]): Promise<Map<string, { id: string; name: string; avatarUrl: string | null; userId: string; hideName: boolean }>> {
    const ids = [...new Set(membershipIds.filter(Boolean).map(String))].filter((x) => Types.ObjectId.isValid(x)).map((x) => new Types.ObjectId(x));
    const out = new Map<string, { id: string; name: string; avatarUrl: string | null; userId: string; hideName: boolean }>();
    const Membership = this.model('Membership');
    if (!ids.length || !Membership) return out;
    const rows = (await Membership.find({ _id: { $in: ids }, organizationId: orgId }).select('userId profile.displayName profile.avatarUrl').lean().exec()) as Lean[];
    const prefs = (await this.prefsModel.find({ organizationId: orgId, membershipId: { $in: ids } }).select('membershipId hideName').lean().exec()) as Lean[];
    const hidden = new Set(prefs.filter((p) => p.hideName).map((p) => String(p.membershipId)));
    const missing = rows.filter((r) => !r.profile?.displayName).map((r) => r.userId);
    const users = new Map<string, string>();
    const User = this.model('User');
    if (missing.length && User) {
      for (const u of (await User.find({ _id: { $in: missing } }).select('firstName lastName username').lean().exec()) as Lean[]) {
        users.set(String(u._id), [u.firstName, u.lastName].filter(Boolean).join(' ') || String(u.username ?? ''));
      }
    }
    for (const r of rows) {
      out.set(String(r._id), {
        id: String(r._id),
        name: String(r.profile?.displayName || users.get(String(r.userId)) || 'Member'),
        avatarUrl: r.profile?.avatarUrl ?? null,
        userId: String(r.userId ?? ''),
        hideName: hidden.has(String(r._id)),
      });
    }
    return out;
  }

  /** First name only — what a guest sees about who invited them. */
  firstName(name: string): string {
    return String(name || '').trim().split(/\s+/)[0]?.slice(0, 40) || 'A member';
  }

  /* ------------------------------------------------- audit / notifications */

  audit(orgId: Types.ObjectId | string, actorId: string | null, entry: { action: string; targetType: string; targetId?: string; targetLabel?: string; before?: Lean | null; after?: Lean | null; details?: string }) {
    return this.adminCenter.audit(String(orgId), actorId, { ...entry, category: 'organization' });
  }

  async notify(recipientUserIds: string[], n: { title: string; message: string; link: string; entityId: string; entityType: string }) {
    for (const recipientId of [...new Set(recipientUserIds)].filter((x) => Types.ObjectId.isValid(x))) {
      await this.notifications
        .create({ recipientId, type: 'SYSTEM', ...n } as any)
        .catch((e: unknown) => this.logger.warn(`Notification not sent: ${String(e)}`));
    }
  }

  /** Whether a member wants invitation notifications (default yes). */
  async wantsNotifications(orgId: Types.ObjectId, membershipId: unknown, kind: 'activity' | 'campaigns' = 'activity'): Promise<boolean> {
    if (!membershipId) return false;
    const p = (await this.prefsModel.findOne({ organizationId: orgId, membershipId }).select('notify notifyCampaigns').lean().exec()) as Lean | null;
    return kind === 'campaigns' ? p?.notifyCampaigns !== false : p?.notify !== false;
  }

  /** Staff to tell about invitation activity (owner + admins holding view_invitations). */
  async staffUserIds(org: Lean): Promise<string[]> {
    const Membership = this.model('Membership');
    const ids = new Set<string>();
    if (org.createdByUserId) ids.add(String(org.createdByUserId));
    if (Membership) {
      const rows = (await Membership.find({ organizationId: org._id, status: MembershipStatus.Active, role: { $in: ADMIN_ROLES }, permissions: ChurchPermission.ViewInvitations })
        .select('userId')
        .limit(50)
        .lean()
        .exec()) as Lean[];
      rows.forEach((r) => ids.add(String(r.userId)));
    }
    return [...ids];
  }

  /** Validate an uploaded-image URL belongs to this organization's media folder. */
  ownImage(orgId: string, raw: unknown): string {
    const s = str(raw, 300);
    if (!s) return '';
    const prefix = `/uploads/organization-media/${orgId}/`;
    if (!s.startsWith(prefix) || !/^[a-f0-9]{24}-[0-9]+-[a-f0-9]{8}\.(jpg|png|webp|gif)$/.test(s.slice(prefix.length))) {
      throw new BadRequestException('Use an image uploaded to this organization.');
    }
    return s;
  }
}
