/**
 * invitationsApi.ts — Invitations & Recognition. Staff routes are checked by
 * the server against the organization's permissions; public routes (the
 * invitation page, certificate verification) need no sign-in.
 */

import { CHURCH_API_BASE, ChurchApiError, ChurchAuthError, buildQuery, churchGet, churchPatch, churchPost, churchRequest, churchUpload, getAuthToken } from "../api/organizationApi";

/** Public calls carry the session when there is one and work without it. */
const guest = () => !getAuthToken();

const org = (id: string) => `/organizations/${encodeURIComponent(id)}`;
const base = (id: string) => `${org(id)}/invitations`;
const mine = (id: string) => `${org(id)}/my-invitations`;
const inv = (token: string) => `/invite/${encodeURIComponent(token)}`;

export type Stage = "created" | "opened" | "sent" | "accepted" | "registered" | "attended" | "membership_requested" | "membership_approved" | "declined" | "expired" | "revoked";
export type CampaignStatus = "draft" | "scheduled" | "active" | "paused" | "completed" | "cancelled" | "archived";
export type TargetType = "public_page" | "event" | "service" | "program" | "membership" | "visitor_form" | "custom";
export type Metric = "verified_guests" | "accepted" | "registrations" | "first_time" | "returning" | "invitations" | "attendances";
export type Query = Record<string, string | number | undefined>;

export const STAGE_LABEL: Record<Stage, string> = {
  created: "Created",
  opened: "Opened",
  sent: "Sent",
  accepted: "Accepted",
  registered: "Registered",
  attended: "Attended",
  membership_requested: "Member request",
  membership_approved: "Became member",
  declined: "Declined",
  expired: "Expired",
  revoked: "Revoked",
};

export const TARGET_LABEL: Record<TargetType, string> = {
  public_page: "Organization page",
  event: "Event",
  service: "Service / gathering",
  program: "Program",
  membership: "Membership request",
  visitor_form: "Visitor registration",
  custom: "Custom destination",
};

export const METRIC_LABEL: Record<Metric, string> = {
  verified_guests: "Verified unique guests",
  accepted: "Accepted invitations",
  registrations: "Guest registrations",
  first_time: "First-time guests",
  returning: "Returning guests",
  invitations: "Invitations sent by email",
  attendances: "Verified attendances",
};

export interface Card {
  value: number;
  previous: number | null;
  change: number | null;
}

export interface Totals {
  invitationsSent: number;
  accepted: number;
  registrations: number;
  verifiedGuests: number;
  attendances: number;
  membershipRequests: number;
  becameMembers: number;
  flagged: number;
  participants: number;
  progress: { metric: Metric; value: number; target: number; percent: number | null };
}

export interface Campaign {
  id: string;
  name: string;
  description: string;
  coverUrl: string | null;
  type: string;
  templateKey: string;
  status: CampaignStatus;
  visibility: "members" | "public" | "private";
  branchId: string | null;
  departmentId: string | null;
  startAt: string | null;
  endAt: string | null;
  timeZone: string;
  daysRemaining: number | null;
  recurrence: { freq: "none" | "weekly" | "monthly" | "yearly"; until: string | null };
  goal: { metric: Metric; tieBreak: string; minimum: number; repeatVisitsCount: boolean; membersCountAsGuests: boolean; onlineQualifies: boolean; manualConfirmation: boolean; target: number; individualGoal: number };
  finalizedAt: string | null;
  publishedAt: string | null;
  createdAt: string | null;
  totals: Totals;
}

export interface CampaignDetail extends Campaign {
  participants: { mode: "all" | "selected"; members: { id: string; name: string }[]; branchIds: string[]; departmentIds: string[]; groupIds: string[]; roles: string[]; voluntary: boolean; joinedCount: number };
  target: { type: TargetType; eventId: string | null; branchId: string | null; service: string; departmentId: string | null; url: string };
  rules: string;
  rulesSummary: string[];
  prizes: { kind: "position" | "milestone" | "participation"; position: number; milestone: number; label: string; rewardId: string | null; rewardName: string }[];
  results: { finalizedAt: string | null; notes: string; corrections: { at: string; note: string }[] };
  history: { at: string; action: string; note: string }[];
}

export interface InvitationRecord {
  id: string;
  reference: string;
  guestName: string | null;
  guestEmail?: string | null;
  inviter: { id: string; name: string } | null;
  campaign: { id: string; name: string } | null;
  purpose: TargetType;
  event: { id: string; title: string } | null;
  branch: { id: string; name: string } | null;
  service: string;
  source: string;
  stage: Stage;
  firstTime: boolean | null;
  sentAt: string | null;
  openedAt: string | null;
  acceptedAt: string | null;
  registeredAt: string | null;
  attendedAt: string | null;
  attendanceCount: number;
  membershipRequestedAt: string | null;
  membershipApprovedAt: string | null;
  declinedAt: string | null;
  expiredAt: string | null;
  revokedAt: string | null;
  archivedAt: string | null;
  lastActivityAt: string | null;
  flags: { kind: string; resolved: boolean; excluded: boolean; note: string }[];
  createdAt: string | null;
}

export interface RecordDetail extends InvitationRecord {
  visitorId: string | null;
  registrationCount: number;
  visitCount: number;
  attendance: { at: string; method: string; online: boolean; by: string | null; note: string }[];
  history: { at: string; action: string; note: string; by: string | null }[];
  final: boolean;
  /** The guest's answer on the public invitation page (not a visit). */
  rsvp?: { mode: "accept" | "register"; attendance: "in_person" | "online"; guests: number; message?: string; consent: boolean; at: string; plannedFor: string | null } | null;
  declineReason?: string;
}

export interface InviteLink {
  id: string;
  token: string;
  code: string;
  url: string;
  path: string;
  kind: "member" | "campaign" | "organization";
  label: string;
  member: { id: string; name: string } | null;
  campaign: { id: string; name: string; status: CampaignStatus } | null;
  target: { type: TargetType; eventId: string | null; branchId: string | null; service: string; url: string };
  opens: number;
  lastOpenedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string | null;
}

export interface Overview {
  period: { from: string; to: string; comparedWith: { from: string; to: string; label: string } | null };
  timeZone: string;
  settings: { enabled: boolean; campaignsEnabled: boolean; memberLinksEnabled: boolean; qrEnabled: boolean; leaderboardEnabled: boolean; rewardsEnabled: boolean };
  cards: Record<"invitationsSent" | "accepted" | "registrations" | "guestsAttended" | "membershipRequests" | "becameMembers", Card>;
  extra: { uniqueGuests: number; linkOpens: number; flagged: number };
  campaigns: Campaign[];
  recent: InvitationRecord[];
  showGuests: boolean;
  rewards: { id: string; name: string; description: string; kind: string; tier: string; imageUrl: string | null; eligibility: string; campaign: string | null }[];
  can: { manageInvitations: boolean; manageCampaigns: boolean; manageRewards: boolean; approveRewards: boolean; export: boolean; settings: boolean };
}

export interface Chart {
  unit: "day" | "week" | "month" | "year";
  timeZone: string;
  buckets: string[];
  series: Record<"invitationsSent" | "accepted" | "registrations" | "guestsAttended" | "membershipRequests" | "becameMembers", number[]>;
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
  reachedAt: string | null;
  eligible: boolean;
  excludedRecords: number;
  member: { id: string; name: string; avatarUrl: string | null; hideName: boolean };
  awards?: { title: string; status: string }[];
}

export interface Results {
  campaign: CampaignDetail;
  final: boolean;
  flaggedRecords: number;
  standings: Standing[];
}

export interface Options {
  timeZone: string;
  currency: string;
  templates: { key: string; name: string; description: string; type: string; target: TargetType; metric: Metric; days: number; goal: number; rules: string }[];
  branches: { id: string; name: string; services: string[] }[];
  departments: { id: string; name: string }[];
  groups: { id: string; name: string }[];
  events: { id: string; title: string; startDate: string | null }[];
  roles: string[];
  rewards: { id: string; name: string; kind: string }[];
  canManage: boolean;
  canApprove: boolean;
}

export interface Reward {
  id: string;
  name: string;
  description: string;
  kind: string;
  imageUrl: string | null;
  design: { color: string; icon: string; tier: "gold" | "silver" | "bronze" | "blue" | "none" };
  eligibility: string;
  campaignId: string | null;
  position: number;
  value: { amountMinor: number; currency: string } | null;
  quantity: number;
  remaining: number | null;
  awarded: number;
  expiresAt: string | null;
  instructions: string;
  certificate: boolean;
  status: "draft" | "available" | "cancelled";
}

export interface Award {
  id: string;
  title: string;
  description: string;
  kind: string;
  position: number;
  score: number;
  status: "pending_review" | "awarded" | "claimed" | "distributed" | "cancelled";
  member: { id: string; name: string; avatarUrl: string | null };
  campaign: { id: string; name: string } | null;
  rewardId: string | null;
  certificateNumber: string;
  verifyUrl: string;
  showOnProfile: boolean;
  awardedAt: string | null;
  claimedAt: string | null;
  distributedAt: string | null;
  createdAt: string | null;
}

export interface Certificate {
  certificateNumber: string;
  memberName: string;
  title: string;
  description: string;
  campaign: string | null;
  organization: { name: string; logoUrl: string | null };
  awardedAt: string | null;
  signatureName?: string;
  signatureTitle?: string;
  accent: string;
  verifyUrl: string;
  status: string;
  valid?: boolean;
}

export interface InviteSettings {
  enabled: boolean;
  campaignsEnabled: boolean;
  memberLinksEnabled: boolean;
  qrEnabled: boolean;
  leaderboardEnabled: boolean;
  leaderboardVisibleToMembers: boolean;
  leaderboardSize: number;
  anonymousLeaderboard: boolean;
  rewardsEnabled: boolean;
  publicRecognition: boolean;
  invitationExpiryDays: number;
  defaultMetric: Metric;
  acceptStaffConfirmation: boolean;
  notifyInviterOnRegistration: boolean;
  notifyInviterOnAttendance: boolean;
  notifyMembersOnPublish: boolean;
  notifyAdminsCampaignEnding: boolean;
  retentionYears: number;
  certificateSignatureName: string;
  certificateSignatureTitle: string;
  certificateAccent: string;
  currency: string;
  requireRewardApproval: boolean;
  showGuestNamesToInviters: boolean;
  whatToExpect: ExpectItem[];
  whatToExpectCustom: boolean;
  quickFields: Record<QuickField, FieldMode>;
  canEdit: boolean;
}

export type FieldMode = "required" | "optional" | "hidden";
export type QuickField = "email" | "phone" | "guests" | "attendance" | "message";
export const QUICK_FIELD_LABEL: Record<QuickField, string> = { email: "Email", phone: "Phone", guests: "People coming with them", attendance: "In person / online", message: "Message" };
export const EXPECT_ICONS = ["music", "book", "users", "coffee", "baby", "car", "map", "cap", "help", "handshake", "presentation", "chat", "monitor", "heart", "hands", "dumbbell", "smile", "info", "trophy"] as const;
export interface ExpectItem {
  title: string;
  description: string;
  icon: (typeof EXPECT_ICONS)[number] | string;
  visible: boolean;
}

export interface Annual {
  year: number;
  years: number[];
  totals: Record<string, number>;
  previous: Record<string, number> | null;
  change: Record<string, number | null>;
  chart: Chart;
  campaigns: Campaign[];
  topInviters: Standing[];
}

export type DestinationState = "open" | "cancelled" | "ended" | "not_open" | "closed" | "full";
export interface PublicDestination {
  type: "event" | "service" | "program" | "membership" | "custom" | "visit" | "unavailable";
  title?: string;
  description?: string;
  coverUrl?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  timeZone?: string | null;
  branch?: string | null;
  location?: string;
  address?: string;
  online?: boolean;
  inPerson?: boolean;
  hours?: string[];
  schedule?: string;
  url?: string;
  host?: string;
  state?: DestinationState;
  eventPath?: string;
  registerPath?: string;
  registration?: { mode: string; required: boolean; paid: boolean; minPrice: number; currency: string; allowGuests: boolean; remaining: number | null; closesAt: string | null; waitlist: boolean };
}

/** The public invitation page (GET /invite/:token). Never carries member IDs or contact details. */
export interface PublicInvitePage {
  organization: { id: string; name: string; logoUrl: string | null; coverUrl: string | null; tagline: string; description: string; mission: string; category: string; type: string | null; path: string };
  inviter: { name: string; photoUrl: string | null } | null;
  code: string;
  campaign: { name: string; description: string; coverUrl: string | null; status: string; startAt: string | null; endAt: string | null } | null;
  personal: { note: string; guestFirstName: string; declined: boolean; responded: boolean } | null;
  purpose: TargetType;
  destination: PublicDestination;
  actions: { acceptKey: string; membershipKey: string; quickRegistration: boolean; visitorForm: boolean; visitorPath: string; membership: boolean; membershipPath: string; external: { url: string; host: string } | null };
  whatToExpect: ExpectItem[];
  explore: { events: string | null; programs: string | null; membership: string | null; about: string };
  contact: { phone: string; email: string; website: string; address: string; directions: string | null };
  quickFields: Record<QuickField, FieldMode>;
  formToken: string;
  viewer: { firstName: string; lastName: string; email: string } | null;
  notice: string;
}

export interface RespondBody {
  mode: "accept" | "register";
  formToken: string;
  website: string;
  r?: string;
  firstName: string;
  lastName: string;
  email?: string;
  phone?: string;
  guests?: number;
  attendance?: "in_person" | "online";
  message?: string;
  consent: boolean;
  verified?: string;
}
export interface RespondResult {
  status: "accepted" | "registered";
  alreadyResponded: boolean;
  reference: string;
  firstName: string;
  destination: { type: PublicDestination["type"]; title?: string; startDate: string | null; endDate: string | null; timeZone: string | null; location: string; address: string; online: boolean };
}

export interface MyInvitations {
  enabled: boolean;
  organization?: { id: string; name: string };
  memberLinksEnabled?: boolean;
  qrEnabled?: boolean;
  campaignsEnabled?: boolean;
  rewardsEnabled?: boolean;
  links?: InviteLink[];
  campaigns?: {
    id: string;
    name: string;
    description: string;
    coverUrl: string | null;
    status: CampaignStatus;
    startAt: string | null;
    endAt: string | null;
    participating: boolean;
    canJoin: boolean;
    rules: string[];
    individualGoal: number;
    metric: Metric;
    me: { rank: number; score: number; verifiedGuests: number; accepted: number; registrations: number } | null;
    participants: number;
    leaderboardVisible: boolean;
  }[];
  totals?: { invitationsSent: number; accepted: number; registrations: number; verifiedGuests: number; becameMembers: number };
  history?: { year: number; invitationsSent: number; accepted: number; registrations: number; verifiedGuests: number; becameMembers: number }[];
  awards?: Award[];
  prefs?: { hideName: boolean; notify: boolean };
}

/* ------------------------------------------------------------- member types */

export interface MemberSummary {
  enabled: boolean;
  organization: { id: string; name: string; logoUrl: string | null; type?: string | null };
  memberLinksEnabled?: boolean;
  qrEnabled?: boolean;
  campaignsEnabled?: boolean;
  rewardsEnabled?: boolean;
  leaderboardVisible?: boolean;
  publicRecognition?: boolean;
  links?: InviteLink[];
  prefs?: { hideName: boolean; notify: boolean; notifyCampaigns: boolean };
}

export interface MemberGuest {
  reference: string;
  guest: string;
  initials: string;
  purpose: TargetType;
  event: string | null;
  service: string | null;
  campaign: string | null;
  stage: Stage;
  invitedAt: string | null;
  registered: boolean;
  registeredAt: string | null;
  attended: boolean;
  attendedAt: string | null;
  membership: "requested" | "approved" | null;
  underReview: boolean;
  lastActivityAt: string | null;
}

export interface MemberStats {
  period: { from: string | null; to: string | null; comparedWith: { from: string; to: string; label: string } | null };
  cards: Record<"invitationsSent" | "accepted" | "registrations" | "guestsAttended" | "membershipRequests" | "becameMembers", Card>;
  linkActivity: { shared: number; opens: number };
  recent: MemberGuest[];
}

export interface Purpose {
  key: string;
  label: string;
  target: TargetType;
  needs: "none" | "event" | "online_event" | "service" | "program" | "campaign";
  message: string;
}

export interface MemberOptions {
  organization: { id: string; name: string; logoUrl: string | null };
  memberLinksEnabled: boolean;
  qrEnabled: boolean;
  emailAvailable: boolean;
  purposes: Purpose[];
  branches: { id: string; name: string; services: string[] }[];
  events: { id: string; title: string; startDate: string | null; online: boolean; location: string }[];
  programs: { id: string; name: string }[];
  campaigns: { id: string; name: string; endAt: string | null; joined: boolean }[];
}

export interface MemberCampaign {
  id: string;
  name: string;
  description: string;
  coverUrl: string | null;
  status: CampaignStatus;
  startAt: string | null;
  endAt: string | null;
  daysRemaining: number | null;
  participating: boolean;
  canJoin: boolean;
  requirements: string;
  rules: string[];
  metric: Metric;
  prizes: { kind: string; position: number; milestone: number; title: string; imageUrl: string | null; tier: string }[];
  progress: { score: number; goal: number; percent: number | null; verifiedGuests: number; accepted: number } | null;
  ranking: { rank: number; of: number } | null;
  final: boolean;
}

export interface MemberLeaderboard {
  campaign: { id: string; name: string; status: CampaignStatus; metric: Metric; rules: string[] };
  final: boolean;
  participants: number;
  items: { rank: number; score: number; verifiedGuests: number; me: boolean; name: string; avatarUrl: string | null; achievements: string[] }[];
}

export interface Achievement {
  key: string;
  awardId?: string;
  name: string;
  description: string;
  imageUrl: string | null;
  tier: string;
  requirement: string;
  progress: { value: number; target: number; rank?: boolean } | null;
  campaign: string | null;
  campaignId?: string;
  awardedAt: string | null;
  status: "locked" | "in_progress" | "pending" | "earned";
  certificate: boolean;
  showOnProfile?: boolean;
}

export interface Milestone {
  name: string;
  requirement: string;
  value: number;
  target: number;
  remaining: number;
  campaign: string;
  campaignId: string;
  metric: Metric;
}

export interface MemberReward {
  id: string;
  name: string;
  kind: string;
  imageUrl: string | null;
  tier: string;
  campaign: string | null;
  awardedAt: string | null;
  eligibility: string;
  status: "pending_approval" | "awarded" | "available_to_claim" | "claimed" | "distributed" | "expired" | "cancelled";
  expiresAt: string | null;
  instructions: string;
  value: { amountMinor: number; currency: string } | null;
  canClaim: boolean;
  certificate: boolean;
  certificateNumber: string | null;
  verifyUrl: string | null;
  showOnProfile: boolean;
  claimedAt: string | null;
  distributedAt: string | null;
}

export interface MemberYear {
  year: number;
  invitationsSent: number;
  accepted: number;
  registrations: number;
  verifiedGuests: number;
  membershipRequests: number;
  approvedMemberships: number;
  campaignsParticipated: number;
  distinctions: number;
  rewardsReceived: number;
}

export const invitationsApi = {
  overview: (o: string, q: Query, s?: AbortSignal) => churchGet<Overview>(`${base(o)}/overview`, q, s),
  chart: (o: string, q: Query, s?: AbortSignal) => churchGet<Chart>(`${base(o)}/chart`, q, s),
  compare: (o: string, q: Query, s?: AbortSignal) => churchGet<{ by: string; items: ({ id: string; name: string } & Record<string, number | string>)[] }>(`${base(o)}/compare`, q, s),
  leaderboard: (o: string, q: Query, s?: AbortSignal) => churchGet<{ kind: "campaign" | "period"; leaderboardEnabled: boolean; standings: Standing[]; final?: boolean; flaggedRecords?: number; campaign?: CampaignDetail; metric?: Metric }>(`${base(o)}/leaderboard`, q, s),
  annual: (o: string, year: string | undefined, s?: AbortSignal) => churchGet<Annual>(`${base(o)}/annual`, { year }, s),
  options: (o: string, s?: AbortSignal) => churchGet<Options>(`${base(o)}/options`, undefined, s),
  members: (o: string, search: string, s?: AbortSignal) => churchGet<{ items: { id: string; name: string; avatarUrl: string | null; role: string }[] }>(`${base(o)}/members`, { search }, s),
  settings: (o: string, s?: AbortSignal) => churchGet<InviteSettings>(`${base(o)}/settings`, undefined, s),
  saveSettings: (o: string, body: Partial<InviteSettings>) => churchPatch<InviteSettings>(`${base(o)}/settings`, body),

  links: (o: string, q: Query, s?: AbortSignal) => churchGet<{ items: InviteLink[]; total: number; page: number; pageSize: number }>(`${base(o)}/links`, q, s),
  createLink: (o: string, body: Record<string, unknown>) => churchPost<InviteLink>(`${base(o)}/links`, body),
  revokeLink: (o: string, id: string, reason: string) => churchPost<{ revoked: boolean }>(`${base(o)}/links/${encodeURIComponent(id)}/revoke`, { reason }),
  regenerateLink: (o: string, id: string, reason: string) => churchPost<InviteLink>(`${base(o)}/links/${encodeURIComponent(id)}/regenerate`, { reason }),

  records: (o: string, q: Query, s?: AbortSignal) => churchGet<{ items: InvitationRecord[]; total: number; page: number; pageSize: number; showGuests: boolean }>(`${base(o)}/records`, q, s),
  record: (o: string, id: string, s?: AbortSignal) => churchGet<RecordDetail>(`${base(o)}/records/${encodeURIComponent(id)}`, undefined, s),
  verify: (o: string, id: string, body: { date: string; online?: boolean; note?: string }) => churchPost<RecordDetail>(`${base(o)}/records/${encodeURIComponent(id)}/attendance`, body),
  unverify: (o: string, id: string, body: { at: string; reason: string }) => churchPost<RecordDetail>(`${base(o)}/records/${encodeURIComponent(id)}/attendance/remove`, body),
  attribution: (o: string, id: string, body: { membershipId: string | null; reason: string }) => churchPost<RecordDetail>(`${base(o)}/records/${encodeURIComponent(id)}/attribution`, body),
  review: (o: string, id: string, body: { kind: string; decision: "count" | "exclude"; note?: string }) => churchPost<RecordDetail>(`${base(o)}/records/${encodeURIComponent(id)}/review`, body),
  revoke: (o: string, id: string, reason: string) => churchPost<RecordDetail>(`${base(o)}/records/${encodeURIComponent(id)}/revoke`, { reason }),
  archive: (o: string, id: string, archive: boolean) => churchPost<RecordDetail>(`${base(o)}/records/${encodeURIComponent(id)}/${archive ? "archive" : "restore"}`, {}),
  send: (o: string, body: { email: string; name?: string; campaignId?: string; message?: string }) => churchPost<{ sent: boolean }>(`${base(o)}/send`, body),

  campaigns: (o: string, q: Query, s?: AbortSignal) => churchGet<{ items: Campaign[] }>(`${base(o)}/campaigns`, q, s),
  campaign: (o: string, id: string, s?: AbortSignal) => churchGet<CampaignDetail>(`${base(o)}/campaigns/${encodeURIComponent(id)}`, undefined, s),
  createCampaign: (o: string, body: Record<string, unknown>) => churchPost<CampaignDetail>(`${base(o)}/campaigns`, body),
  updateCampaign: (o: string, id: string, body: Record<string, unknown>) => churchPatch<CampaignDetail>(`${base(o)}/campaigns/${encodeURIComponent(id)}`, body),
  campaignAction: (o: string, id: string, action: "duplicate" | "publish" | "pause" | "resume" | "end" | "cancel" | "archive", reason?: string) =>
    churchPost<CampaignDetail>(`${base(o)}/campaigns/${encodeURIComponent(id)}/${action}`, reason ? { reason } : {}),
  results: (o: string, id: string, s?: AbortSignal) => churchGet<Results>(`${base(o)}/campaigns/${encodeURIComponent(id)}/results`, undefined, s),
  finalize: (o: string, id: string, body: { notes?: string; confirmFlagged?: boolean }) => churchPost<Results>(`${base(o)}/campaigns/${encodeURIComponent(id)}/finalize`, body),
  correction: (o: string, id: string, note: string) => churchPost<Results>(`${base(o)}/campaigns/${encodeURIComponent(id)}/corrections`, { note }),

  rewards: (o: string, q: Query, s?: AbortSignal) => churchGet<{ items: Reward[]; suggestions: { name: string; description: string; kind: string; position: number }[]; canManage: boolean; canApprove: boolean }>(`${base(o)}/rewards`, q, s),
  createReward: (o: string, body: Record<string, unknown>) => churchPost<Reward>(`${base(o)}/rewards`, body),
  updateReward: (o: string, id: string, body: Record<string, unknown>) => churchPatch<Reward>(`${base(o)}/rewards/${encodeURIComponent(id)}`, body),
  awards: (o: string, q: Query, s?: AbortSignal) => churchGet<{ items: Award[] }>(`${base(o)}/awards`, q, s),
  grant: (o: string, body: { rewardId: string; membershipId: string; campaignId?: string; title?: string }) => churchPost<Award>(`${base(o)}/awards`, body),
  awardStatus: (o: string, id: string, status: string, note?: string) => churchPost<Award>(`${base(o)}/awards/${encodeURIComponent(id)}/status`, { status, note }),
  certificate: (o: string, id: string, s?: AbortSignal) => churchGet<Certificate>(`${base(o)}/awards/${encodeURIComponent(id)}/certificate`, undefined, s),
  upload: (o: string, file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return churchUpload<{ fileUrl: string }>(`${base(o)}/upload`, fd);
  },

  /* member */
  my: (o: string, s?: AbortSignal) => churchGet<MyInvitations>(mine(o), undefined, s),
  memberSummary: (o: string, s?: AbortSignal) => churchGet<MemberSummary>(mine(o), undefined, s),
  memberStats: (o: string, q: Query, s?: AbortSignal) => churchGet<MemberStats>(`${mine(o)}/stats`, q, s),
  memberOptions: (o: string, s?: AbortSignal) => churchGet<MemberOptions>(`${mine(o)}/options`, undefined, s),
  memberGuests: (o: string, q: Query, s?: AbortSignal) => churchGet<{ items: MemberGuest[]; total: number; page: number; pageSize: number }>(`${mine(o)}/guests`, q, s),
  memberCreate: (o: string, body: Record<string, unknown>) => churchPost<{ sent: boolean; link: InviteLink; url: string; personal: boolean; guest?: string | null }>(`${mine(o)}/invitations`, body),
  memberShared: (o: string, linkId: string, channel: string) => churchPost<{ ok: boolean }>(`${mine(o)}/links/${encodeURIComponent(linkId)}/shared`, { channel }),
  memberCampaigns: (o: string, s?: AbortSignal) => churchGet<{ items: MemberCampaign[]; leaderboardVisible: boolean }>(`${mine(o)}/campaigns`, undefined, s),
  memberLeaderboard: (o: string, id: string, s?: AbortSignal) => churchGet<MemberLeaderboard>(`${mine(o)}/campaigns/${encodeURIComponent(id)}/leaderboard`, undefined, s),
  memberAchievements: (o: string, s?: AbortSignal) => churchGet<{ items: Achievement[]; nextMilestone: Milestone | null; publicRecognition: boolean }>(`${mine(o)}/achievements`, undefined, s),
  memberRewards: (o: string, s?: AbortSignal) => churchGet<{ items: MemberReward[]; enabled: boolean }>(`${mine(o)}/rewards`, undefined, s),
  memberClaim: (o: string, id: string) => churchPost<{ claimed: boolean }>(`${mine(o)}/awards/${encodeURIComponent(id)}/claim`, {}),
  memberHistory: (o: string, s?: AbortSignal) => churchGet<{ years: MemberYear[] }>(`${mine(o)}/history`, undefined, s),
  memberPrefs: (o: string, body: { hideName?: boolean; notify?: boolean; notifyCampaigns?: boolean }) => churchPatch<{ hideName: boolean; notify: boolean; notifyCampaigns: boolean }>(`${mine(o)}/prefs`, body),
  myLink: (o: string, body: { campaignId?: string; target?: Record<string, unknown> }) => churchPost<InviteLink>(`${mine(o)}/links`, body),
  myRegenerate: (o: string, id: string) => churchPost<InviteLink>(`${mine(o)}/links/${encodeURIComponent(id)}/regenerate`, {}),
  mySend: (o: string, body: { email: string; name?: string; campaignId?: string; message?: string }) => churchPost<{ sent: boolean }>(`${mine(o)}/send`, body),
  myJoin: (o: string, id: string) => churchPost<{ joined: boolean }>(`${mine(o)}/campaigns/${encodeURIComponent(id)}/join`, {}),
  myLeaderboard: (o: string, id: string, s?: AbortSignal) => churchGet<{ items: { rank: number; score: number; me: boolean; name: string; avatarUrl: string | null }[] }>(`${mine(o)}/campaigns/${encodeURIComponent(id)}/leaderboard`, undefined, s),
  myPrefs: (o: string, body: { hideName?: boolean; notify?: boolean }) => churchPatch<{ hideName: boolean; notify: boolean }>(`${mine(o)}/prefs`, body),
  myAward: (o: string, id: string, body: { showOnProfile?: boolean; claim?: boolean }) => churchPatch<Award>(`${mine(o)}/awards/${encodeURIComponent(id)}`, body),
  myCertificate: (o: string, id: string, s?: AbortSignal) => churchGet<Certificate>(`${mine(o)}/awards/${encodeURIComponent(id)}/certificate`, undefined, s),
  claim: (o: string, body: { token?: string; code?: string; r?: string }) => churchPost<{ attributed: boolean }>(`${mine(o)}/claim`, body),

  /* public */
  page: (token: string, r?: string, s?: AbortSignal) => churchRequest<PublicInvitePage>(inv(token), { query: { r }, signal: s, anonymous: guest() }),
  open: (token: string, r?: string) => churchRequest<{ ok: boolean }>(`${inv(token)}/open`, { method: "POST", body: r ? { r } : {}, anonymous: guest() }),
  respond: (token: string, body: RespondBody) => churchRequest<RespondResult>(`${inv(token)}/respond`, { method: "POST", body, anonymous: guest() }),
  decline: (token: string, body: { r?: string; reason?: string }) => churchRequest<{ declined: boolean }>(`${inv(token)}/decline`, { method: "POST", body, anonymous: true }),
  verifyStart: (token: string, email: string) => churchRequest<{ sent: boolean; message: string }>(`${inv(token)}/verify`, { method: "POST", body: { email }, anonymous: true }),
  verifyConfirm: (token: string, email: string, code: string) =>
    churchRequest<{ firstName: string; lastName: string; email: string; phone: string; verified: string }>(`${inv(token)}/verify/confirm`, { method: "POST", body: { email, code }, anonymous: true }),
  verifyCertificate: (token: string, s?: AbortSignal) => churchRequest<Certificate>(`/invite-certificates/${encodeURIComponent(token)}`, { signal: s, anonymous: guest() }),
};

/** Download an export (CSV / Excel) with the session token. */
export async function downloadInvitationExport(organizationId: string, q: Query, path?: string): Promise<void> {
  const token = getAuthToken();
  if (!token) throw new ChurchAuthError("Your Fockis session is missing. Please sign in again.");
  const res = await fetch(`${CHURCH_API_BASE}${path ?? `${base(organizationId)}/export`}${buildQuery(q)}`, { headers: { Authorization: `Bearer ${token}` }, credentials: "include" });
  if (!res.ok) {
    let message = "The report could not be exported.";
    try {
      const body = (await res.json()) as { message?: string | string[] };
      if (body?.message) message = Array.isArray(body.message) ? body.message.join(" ") : body.message;
    } catch {
      /* not JSON */
    }
    if (res.status === 401) throw new ChurchAuthError(message);
    throw new ChurchApiError(message, res.status);
  }
  const filename = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "invitations.csv";
  const href = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(href), 1000);
}

/** The member's own yearly summaries (CSV). */
export function downloadMySummary(organizationId: string) {
  return downloadInvitationExport(organizationId, {}, `${mine(organizationId)}/export`);
}

/* ------------------------------------------------ invitation in this browser */

const KEY = "fockis.invite";

/** Remember the invitation the guest opened (this tab only), so registration keeps the attribution. */
export function rememberInvite(organizationId: string, token: string, r?: string) {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify({ organizationId, token, r: r && /^[A-Za-z0-9_-]{16,64}$/.test(r) ? r : undefined, at: Date.now() }));
  } catch {
    /* storage unavailable */
  }
}

/** The invitation for this organization, if the guest came through one in the last 6 hours. */
export function currentInvite(organizationId?: string | null): string | null {
  try {
    const v = JSON.parse(window.sessionStorage.getItem(KEY) ?? "null") as { organizationId: string; token: string; at: number } | null;
    if (!v || Date.now() - v.at > 6 * 3600_000) return null;
    if (organizationId && v.organizationId !== organizationId) return null;
    return /^[A-Za-z0-9_-]{16,64}$/.test(v.token) ? v.token : null;
  } catch {
    return null;
  }
}

/** Any remembered invitation (for pages that don't know the organization yet, e.g. events). */
export function anyInvite(): { organizationId: string; token: string; r?: string } | null {
  try {
    const v = JSON.parse(window.sessionStorage.getItem(KEY) ?? "null") as { organizationId: string; token: string; r?: string; at: number } | null;
    if (!v || Date.now() - v.at > 6 * 3600_000) return null;
    return { organizationId: v.organizationId, token: v.token, r: v.r };
  } catch {
    return null;
  }
}

export function forgetInvite() {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    /* storage unavailable */
  }
}

/** The personal-invitation token (?r=) remembered with the invitation, for this organization. */
export function currentInviteRecipient(organizationId?: string | null): string | undefined {
  const v = anyInvite();
  if (!v || (organizationId && v.organizationId !== organizationId)) return undefined;
  return v.r;
}
