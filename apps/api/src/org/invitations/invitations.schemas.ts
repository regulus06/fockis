/**
 * Invitations & Recognition — collections (all new; nothing existing changes).
 *
 *   organization_invite_settings      one per organization
 *   organization_invite_campaigns     campaigns (history kept; archived, never deleted)
 *   organization_invite_links         personal / campaign invitation links (token + short code)
 *   organization_invite_opens         one row per link per visitor-network per day (opens ≠ invitations)
 *   organization_invitations          one record per invited guest per campaign (timestamped history)
 *   organization_invite_rewards       rewards & distinctions an organization defines
 *   organization_invite_awards        a reward given to a member (certificate number, verification)
 *   organization_invite_member_prefs  a member's own choices (name on leaderboards, notifications)
 *
 * Guests are referenced (visitor profile, event registration, account), not
 * copied. Guest email is kept only to recognise the same guest and is never
 * selected unless the reader may see private information.
 */

import { Schema, Types } from 'mongoose';
import { AWARD_STATUSES, CAMPAIGN_STATUSES, CAMPAIGN_TYPES, METRICS, REWARD_KINDS, REWARD_STATUSES, TARGET_TYPES, TIE_BREAKS } from './invitations.logic';

const OID = Schema.Types.ObjectId;

export const INVITE_MODELS = {
  settings: 'InviteSettings',
  campaign: 'InviteCampaign',
  link: 'InviteLink',
  open: 'InviteOpen',
  invitation: 'Invitation',
  reward: 'InviteReward',
  award: 'InviteAward',
  prefs: 'InviteMemberPrefs',
  otp: 'InviteOtp',
} as const;

/* -------------------------------------------------------------- settings */

export const InviteSettingsSchema = new Schema(
  {
    organizationId: { type: OID, required: true, unique: true },
    enabled: { type: Boolean, default: true },
    campaignsEnabled: { type: Boolean, default: true },
    memberLinksEnabled: { type: Boolean, default: true },
    qrEnabled: { type: Boolean, default: true },
    leaderboardEnabled: { type: Boolean, default: true },
    /** Members may see the leaderboard (admins always can). */
    leaderboardVisibleToMembers: { type: Boolean, default: false },
    leaderboardSize: { type: Number, default: 10, min: 3, max: 100 },
    anonymousLeaderboard: { type: Boolean, default: false },
    rewardsEnabled: { type: Boolean, default: true },
    publicRecognition: { type: Boolean, default: false },
    /** Personal (email) invitations expire after N days without a response. 0 = never. */
    invitationExpiryDays: { type: Number, default: 30, min: 0, max: 365 },
    defaultMetric: { type: String, enum: METRICS, default: 'verified_guests' },
    /** Staff confirmations count as verified attendance (event check-ins always do). */
    acceptStaffConfirmation: { type: Boolean, default: true },
    notifyInviterOnRegistration: { type: Boolean, default: true },
    notifyInviterOnAttendance: { type: Boolean, default: true },
    notifyMembersOnPublish: { type: Boolean, default: false },
    notifyAdminsCampaignEnding: { type: Boolean, default: true },
    /** Years to keep guest-level records; aggregates are always kept. 0 = keep. */
    retentionYears: { type: Number, default: 0, min: 0, max: 50 },
    certificateSignatureName: { type: String, default: '', maxlength: 80 },
    certificateSignatureTitle: { type: String, default: '', maxlength: 80 },
    certificateAccent: { type: String, default: '', maxlength: 7 },
    currency: { type: String, default: '', maxlength: 3 },
    requireRewardApproval: { type: Boolean, default: true },
    /** Members see their guests' first name and last initial (otherwise "Guest" + a short reference). */
    showGuestNamesToInviters: { type: Boolean, default: true },
    /** Public invitation page: "What to expect" (null = category defaults). */
    whatToExpect: { type: [Object], default: null },
    /** Public invitation page: quick registration field modes (email, phone, guests, attendance, message). */
    quickFields: { type: Object, default: {} },
    updatedBy: { type: OID, default: null },
  },
  { timestamps: true, collection: 'organization_invite_settings' },
);

/* -------------------------------------------------------------- campaign */

const HistorySchema = new Schema({ at: { type: Date, required: true }, by: { type: OID, default: null }, action: { type: String, required: true }, note: { type: String, default: '', maxlength: 500 } }, { _id: false });

export const InviteCampaignSchema = new Schema(
  {
    organizationId: { type: OID, required: true, index: true },
    name: { type: String, required: true, maxlength: 120 },
    description: { type: String, default: '', maxlength: 1000 },
    coverUrl: { type: String, default: '' },
    templateKey: { type: String, default: '' },
    type: { type: String, enum: CAMPAIGN_TYPES, default: 'general' },
    branchId: { type: OID, default: null },
    departmentId: { type: OID, default: null },
    /** members: participants see it; public: also listed on the invite page; private: admins only. */
    visibility: { type: String, enum: ['members', 'public', 'private'], default: 'members' },
    status: { type: String, enum: CAMPAIGN_STATUSES, default: 'draft', index: true },
    startAt: { type: Date, default: null },
    endAt: { type: Date, default: null },
    timeZone: { type: String, default: 'UTC' },
    recurrence: {
      freq: { type: String, enum: ['none', 'weekly', 'monthly', 'yearly'], default: 'none' },
      until: { type: Date, default: null },
    },
    /** The recurring campaign this one was created from. */
    seriesId: { type: OID, default: null },
    participants: {
      mode: { type: String, enum: ['all', 'selected'], default: 'all' },
      membershipIds: { type: [OID], default: [] },
      branchIds: { type: [OID], default: [] },
      departmentIds: { type: [OID], default: [] },
      groupIds: { type: [OID], default: [] },
      roles: { type: [String], default: [] },
      voluntary: { type: Boolean, default: true },
      /** Members who joined voluntarily. */
      joinedIds: { type: [OID], default: [] },
    },
    target: {
      type: { type: String, enum: TARGET_TYPES, default: 'visitor_form' },
      eventId: { type: OID, default: null },
      branchId: { type: OID, default: null },
      service: { type: String, default: '', maxlength: 120 },
      departmentId: { type: OID, default: null },
      url: { type: String, default: '', maxlength: 500 },
    },
    goal: {
      metric: { type: String, enum: METRICS, default: 'verified_guests' },
      target: { type: Number, default: 0, min: 0, max: 1_000_000 },
      individualGoal: { type: Number, default: 0, min: 0, max: 100_000 },
      minimum: { type: Number, default: 1, min: 0, max: 100_000 },
      tieBreak: { type: String, enum: TIE_BREAKS, default: 'earliest' },
      repeatVisitsCount: { type: Boolean, default: false },
      membersCountAsGuests: { type: Boolean, default: false },
      onlineQualifies: { type: Boolean, default: false },
      manualConfirmation: { type: Boolean, default: true },
    },
    rules: { type: String, default: '', maxlength: 2000 },
    /** Positions / milestones → reward. */
    prizes: {
      type: [
        new Schema(
          {
            kind: { type: String, enum: ['position', 'milestone', 'participation'], required: true },
            position: { type: Number, default: 0 },
            milestone: { type: Number, default: 0 },
            label: { type: String, default: '', maxlength: 80 },
            rewardId: { type: OID, default: null },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    /** Provisional results are computed live; final results are frozen here. */
    results: {
      finalizedAt: { type: Date, default: null },
      finalizedBy: { type: OID, default: null },
      standings: { type: [Object], default: [] },
      totals: { type: Object, default: null },
      notes: { type: String, default: '', maxlength: 2000 },
      corrections: { type: [Object], default: [] },
    },
    endingNotifiedAt: { type: Date, default: null },
    /** "membershipId:milestone" already announced to the member (milestone notifications). */
    milestoneNotices: { type: [String], default: [] },
    publishedAt: { type: Date, default: null },
    createdBy: { type: OID, default: null },
    updatedBy: { type: OID, default: null },
    history: { type: [HistorySchema], default: [] },
  },
  { timestamps: true, collection: 'organization_invite_campaigns' },
);
InviteCampaignSchema.index({ organizationId: 1, status: 1, startAt: -1 });
InviteCampaignSchema.index({ status: 1, startAt: 1, endAt: 1 });

/* ------------------------------------------------------------------ link */

export const InviteLinkSchema = new Schema(
  {
    organizationId: { type: OID, required: true, index: true },
    token: { type: String, required: true, unique: true },
    code: { type: String, required: true },
    /** member: someone's personal link · campaign / organization: shared link (no inviter). */
    kind: { type: String, enum: ['member', 'campaign', 'organization'], required: true },
    membershipId: { type: OID, default: null },
    userId: { type: OID, default: null },
    campaignId: { type: OID, default: null },
    target: {
      type: { type: String, enum: TARGET_TYPES, default: 'visitor_form' },
      eventId: { type: OID, default: null },
      branchId: { type: OID, default: null },
      service: { type: String, default: '' },
      departmentId: { type: OID, default: null },
      url: { type: String, default: '' },
    },
    label: { type: String, default: '', maxlength: 120 },
    opens: { type: Number, default: 0 },
    lastOpenedAt: { type: Date, default: null },
    /** Shares the member started (WhatsApp, SMS, email app…). Not confirmed deliveries. */
    shares: { type: Object, default: {} },
    /** Anonymous "no thank you" from people opening a shared link (never tied to anyone). */
    declines: { type: Number, default: 0 },
    declineReasons: { type: [Object], default: [] },
    lastSharedAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null },
    revokedBy: { type: OID, default: null },
    replacedBy: { type: OID, default: null },
    createdBy: { type: OID, default: null },
  },
  { timestamps: true, collection: 'organization_invite_links' },
);
InviteLinkSchema.index({ organizationId: 1, code: 1 }, { unique: true });
InviteLinkSchema.index({ organizationId: 1, membershipId: 1, campaignId: 1, revokedAt: 1 });

/* ------------------------------------------------------------------ opens */

export const InviteOpenSchema = new Schema(
  {
    organizationId: { type: OID, required: true },
    linkId: { type: OID, required: true },
    day: { type: String, required: true },
    /** HMAC of the network address — never the address itself. */
    who: { type: String, required: true },
    at: { type: Date, required: true },
  },
  { collection: 'organization_invite_opens' },
);
InviteOpenSchema.index({ linkId: 1, day: 1, who: 1 }, { unique: true });
InviteOpenSchema.index({ organizationId: 1, at: 1 });

/* ------------------------------------------------------------ invitation */

const AttendanceSchema = new Schema(
  {
    at: { type: Date, required: true },
    /** Unique per qualifying attendance (e.g. "reg:<id>", "visit:<id>", "staff:<yyyy-mm-dd>"). */
    key: { type: String, required: true },
    method: { type: String, enum: ['event_checkin', 'staff', 'visitor_checkin'], required: true },
    online: { type: Boolean, default: false },
    by: { type: OID, default: null },
    note: { type: String, default: '', maxlength: 300 },
  },
  { _id: false },
);

const FlagSchema = new Schema(
  {
    kind: { type: String, enum: ['self_referral', 'existing_member', 'burst', 'duplicate_contact'], required: true },
    at: { type: Date, required: true },
    resolved: { type: Boolean, default: false },
    /** Reviewer decided the record must not count. */
    excluded: { type: Boolean, default: false },
    by: { type: OID, default: null },
    note: { type: String, default: '', maxlength: 300 },
  },
  { _id: false },
);

export const InvitationSchema = new Schema(
  {
    organizationId: { type: OID, required: true },
    reference: { type: String, required: true },
    /** Campaign or "none" (part of the duplicate key). */
    campaignKey: { type: String, required: true },
    campaignId: { type: OID, default: null },
    linkId: { type: OID, default: null },
    inviterMembershipId: { type: OID, default: null },
    inviterUserId: { type: OID, default: null },
    purpose: { type: String, enum: TARGET_TYPES, default: 'visitor_form' },
    eventId: { type: OID, default: null },
    branchId: { type: OID, default: null },
    service: { type: String, default: '' },
    source: { type: String, enum: ['link', 'qr', 'code', 'email', 'staff'], default: 'link' },
    /** Same guest = same key (hashed email, visitor or account). */
    guestKey: { type: String, required: true },
    guestName: { type: String, default: '', maxlength: 160 },
    /** What the inviting member typed for their guest (shown back to that member only). */
    inviterLabel: { type: String, default: '', maxlength: 120 },
    /** The member's personal note, shown on the guest's invitation page. */
    note: { type: String, default: '', maxlength: 500 },
    /** What the guest told us when accepting / registering (quick registration). */
    rsvp: { type: Object, default: null },
    declineReason: { type: String, default: '', maxlength: 300 },
    guestEmail: { type: String, default: '', select: false },
    visitorId: { type: OID, default: null },
    guestUserId: { type: OID, default: null },
    registrationIds: { type: [OID], default: [] },
    visitIds: { type: [OID], default: [] },
    firstTime: { type: Boolean, default: null },
    stage: { type: String, default: 'accepted', index: true },
    /** Invitation prepared by a member before any response (no guest identity yet). */
    createdByMember: { type: Boolean, default: false },
    /** Personal (email) invitation: one-time token so the guest can decline. */
    recipientTokenHash: { type: String, default: null },
    sentAt: { type: Date, default: null },
    openedAt: { type: Date, default: null },
    acceptedAt: { type: Date, default: null },
    registeredAt: { type: Date, default: null },
    attendedAt: { type: Date, default: null },
    membershipRequestedAt: { type: Date, default: null },
    membershipApprovedAt: { type: Date, default: null },
    declinedAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
    expiredAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null },
    archivedAt: { type: Date, default: null },
    lastActivityAt: { type: Date, default: null },
    attendance: { type: [AttendanceSchema], default: [] },
    flags: { type: [FlagSchema], default: [] },
    /** HMAC of the registering network (burst detection only). */
    networkKey: { type: String, default: '', select: false },
    history: { type: [HistorySchema], default: [] },
  },
  { timestamps: true, collection: 'organization_invitations' },
);
InvitationSchema.index({ organizationId: 1, campaignKey: 1, guestKey: 1 }, { unique: true });
InvitationSchema.index({ organizationId: 1, reference: 1 }, { unique: true });
InvitationSchema.index({ organizationId: 1, inviterMembershipId: 1, createdAt: -1 });
InvitationSchema.index({ organizationId: 1, campaignId: 1, stage: 1 });
InvitationSchema.index({ organizationId: 1, lastActivityAt: -1 });
InvitationSchema.index({ registrationIds: 1 });
InvitationSchema.index({ recipientTokenHash: 1 }, { sparse: true });

/* ---------------------------------------------------------------- reward */

export const InviteRewardSchema = new Schema(
  {
    organizationId: { type: OID, required: true, index: true },
    name: { type: String, required: true, maxlength: 80 },
    description: { type: String, default: '', maxlength: 500 },
    kind: { type: String, enum: REWARD_KINDS, default: 'digital_distinction' },
    imageUrl: { type: String, default: '' },
    design: { color: { type: String, default: '' }, icon: { type: String, default: 'award' }, tier: { type: String, enum: ['gold', 'silver', 'bronze', 'blue', 'none'], default: 'none' } },
    eligibility: { type: String, default: '', maxlength: 500 },
    campaignId: { type: OID, default: null },
    position: { type: Number, default: 0 },
    /** Optional value in minor units (cents). Creating a reward never moves money. */
    valueMinor: { type: Number, default: 0, min: 0 },
    currency: { type: String, default: '' },
    quantity: { type: Number, default: 0, min: 0 },
    expiresAt: { type: Date, default: null },
    instructions: { type: String, default: '', maxlength: 1000 },
    certificate: { type: Boolean, default: true },
    status: { type: String, enum: REWARD_STATUSES, default: 'available' },
    createdBy: { type: OID, default: null },
    updatedBy: { type: OID, default: null },
  },
  { timestamps: true, collection: 'organization_invite_rewards' },
);

/* ----------------------------------------------------------------- award */

export const InviteAwardSchema = new Schema(
  {
    organizationId: { type: OID, required: true, index: true },
    rewardId: { type: OID, default: null },
    campaignId: { type: OID, default: null },
    membershipId: { type: OID, required: true },
    userId: { type: OID, default: null },
    title: { type: String, required: true, maxlength: 120 },
    description: { type: String, default: '', maxlength: 500 },
    kind: { type: String, enum: REWARD_KINDS, default: 'digital_distinction' },
    position: { type: Number, default: 0 },
    score: { type: Number, default: 0 },
    status: { type: String, enum: AWARD_STATUSES, default: 'pending_review' },
    certificateNumber: { type: String, required: true },
    verifyToken: { type: String, required: true },
    /** Shown on the member's organization profile only with their consent. */
    showOnProfile: { type: Boolean, default: false },
    awardedAt: { type: Date, default: null },
    awardedBy: { type: OID, default: null },
    claimedAt: { type: Date, default: null },
    distributedAt: { type: Date, default: null },
    distributedBy: { type: OID, default: null },
    cancelledAt: { type: Date, default: null },
    history: { type: [HistorySchema], default: [] },
  },
  { timestamps: true, collection: 'organization_invite_awards' },
);
InviteAwardSchema.index({ certificateNumber: 1 }, { unique: true });
InviteAwardSchema.index({ verifyToken: 1 }, { unique: true });
InviteAwardSchema.index({ organizationId: 1, campaignId: 1, membershipId: 1, rewardId: 1 }, { unique: true });

/* ----------------------------------------------------------- member prefs */

export const InviteMemberPrefsSchema = new Schema(
  {
    organizationId: { type: OID, required: true },
    membershipId: { type: OID, required: true },
    hideName: { type: Boolean, default: false },
    /** Guest activity, milestones, distinctions and rewards. */
    notify: { type: Boolean, default: true },
    /** New campaigns, campaigns ending, final results. */
    notifyCampaigns: { type: Boolean, default: true },
  },
  { timestamps: true, collection: 'organization_invite_member_prefs' },
);
InviteMemberPrefsSchema.index({ organizationId: 1, membershipId: 1 }, { unique: true });

/* ------------------------------------------------- returning visitor codes */

export const InviteOtpSchema = new Schema(
  {
    organizationId: { type: OID, required: true },
    emailHash: { type: String, required: true },
    codeHash: { type: String, required: true },
    attempts: { type: Number, default: 0 },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'organization_invite_otps' },
);
InviteOtpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
InviteOtpSchema.index({ organizationId: 1, emailHash: 1, createdAt: -1 });

export type Lean = Record<string, any>;
export const asOid = (v: unknown): Types.ObjectId | null => (v && Types.ObjectId.isValid(String(v)) ? new Types.ObjectId(String(v)) : null);
