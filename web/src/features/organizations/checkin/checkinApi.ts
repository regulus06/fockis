/**
 * Smart Check-in — API client and types. Admin calls use the signed-in
 * organization API; screens and the QR check-in page work without an
 * account (a signed-in member is recognized automatically).
 */

import { CHURCH_API_BASE, churchGet, churchPatch, churchPost, churchRequest, churchUpload, getAuthToken } from "../api/organizationApi";
import { downloadInvitationExport } from "../invitations/invitationsApi";

const org = (id: string) => `/organizations/${encodeURIComponent(id)}`;
const base = (id: string) => `${org(id)}/checkin`;
const anon = () => !getAuthToken();
type Query = Record<string, string | number | boolean | undefined | null>;

export type SessionState = "upcoming" | "open" | "closing_soon" | "closed" | "cancelled";
export type ScreenState = SessionState | "no_session" | "disabled";
export type DisplayMode = "standard" | "long_distance" | "maximum";
export type Lang = "en" | "fr" | "ht" | "es";

export interface DisplaySettings {
  mode: DisplayMode;
  qrSize: number;
  qrPosition: "left" | "center" | "right";
  qrPadding: number;
  qrLogo: boolean;
  nameSize: number;
  titleSize: number;
  textSize: number;
  scale: number;
  showBackground: boolean;
  backgroundOpacity: number;
  backgroundUrl: string;
  imagePosition: "center" | "top" | "bottom" | "left" | "right";
  gradient: boolean;
  showLocation: boolean;
  primaryColor: string;
  secondaryColor: string;
  backgroundColor: string;
  textColor: string;
  welcome: string;
  instructions: string;
  footer: string;
  dateFormat: "long" | "short" | "numeric";
  timeFormat: "12" | "24";
  language: Lang;
}

export const MODE_QR: Record<DisplayMode, number> = { standard: 40, long_distance: 70, maximum: 90 };

export interface Session {
  id: string;
  serviceId: string;
  name: string;
  date: string;
  today: boolean;
  startsAt: string;
  endsAt: string;
  timeZone: string;
  status: string;
  state: SessionState;
  opensAt: string;
  closesAt: string;
  minutes: number | null;
  override: "open" | "closed" | null;
  participation: string;
  locationName: string;
  branchId: string | null;
  members: boolean;
  visitors: boolean;
  qr: boolean;
  lateTracking: boolean;
  graceMinutes: number;
  eligible: string;
  cancelReason: string;
}

export interface SessionStats {
  expected: number;
  present: number;
  onTime: number;
  late: number;
  pendingReview: number;
  excused: number;
  absent: number;
  notYet: number;
  visitors: number;
  visitorGuests: number;
  firstTimeVisitors: number;
  returningVisitors: number;
  total: number;
  rate: number | null;
}

export interface ScreenStateData {
  serverTime: string;
  display: { id: string; name: string; location: string; version: number; status: string };
  organization: { id: string; name: string; logoUrl: string | null; coverUrl: string | null; location: string };
  settings: DisplaySettings;
  state: ScreenState;
  session: Session | null;
  next: Session[];
  qr: { path: string; expiresAt: string; rotateSeconds: number } | null;
  counts?: { members: number; visitors: number };
}

export interface Display {
  id: string;
  name: string;
  location: string;
  branchId: string | null;
  departmentId: string | null;
  serviceId: string | null;
  occurrenceId: string | null;
  status: "active" | "disabled" | "revoked";
  online: boolean;
  lastSeenAt: string | null;
  device: string;
  version: number;
  settings: DisplaySettings;
  path: string | null;
  updatedAt: string | null;
}

export interface CheckinSettings {
  enabled: boolean;
  qrRotationSeconds: number;
  passMinutes: number;
  closingSoonMinutes: number;
  verification: "standard" | "trusted_device" | "approval" | "location";
  location: { lat: number | null; lng: number | null; radiusMeters: number };
  trustedDeviceDays: number;
  selfService: boolean;
  emailVerification: boolean;
  burstLimit: number;
  notify: Record<"memberConfirmation" | "lateToStaff" | "corrections" | "suspicious" | "displayOffline" | "attendanceOpen" | "attendanceClosing", boolean>;
  defaultDisplay: DisplaySettings;
}

export interface Overview {
  timeZone: string;
  today: string;
  enabled: boolean;
  sessions: (Session & { stats: SessionStats })[];
  upcoming: Session[];
  totals: { present: number; late: number; visitors: number; firstTime: number };
  displays: { total: number; online: number; disabled: number };
  pendingCorrections: number;
  flagged: number;
}

export interface LiveData {
  timeZone: string;
  serverTime: string;
  session: Session;
  stats: SessionStats;
  activeDisplays: number;
  activity: { kind: string; name: string; at: string | null; lateMinutes?: number; method?: string; flagReason?: string }[];
  visitorKioskPath: string | null;
}

export type MemberStatus = "present" | "late" | "absent" | "excused" | "not_yet" | "pending_review";
export interface MemberRow {
  membershipId: string;
  name: string;
  expected: boolean;
  status: MemberStatus;
  arrival: string | null;
  arrivalLocal: string;
  lateMinutes: number;
  method: string | null;
  note: string;
  flagReason: string;
  entryId: string | null;
}

export interface Correction {
  id: string;
  member: string;
  session: string;
  occurrenceId: string;
  requested: "present" | "late" | "excused";
  arrivalTime: string;
  note: string;
  status: string;
  reviewNote: string;
  createdAt: string | null;
  reviewedAt: string | null;
}
export interface Flagged {
  entryId: string;
  member: string;
  session: string;
  arrival: string | null;
  arrivalLocal: string;
  reason: string;
  method: string;
}

export interface ReportBucket {
  key: string;
  sessions: number;
  present: number;
  late: number;
  excused: number;
  absent: number;
  visitors: number;
  firstTimeVisitors: number;
  expected: number;
  rate: number | null;
}
export interface Report {
  timeZone: string;
  from: string;
  to: string;
  period: "day" | "week" | "month" | "year";
  totals: { sessions: number; cancelled: number; present: number; late: number; excused: number; absent: number; visitors: number; firstTimeVisitors: number; returningVisitors: number; average: number; rate: number | null };
  trend: ReportBucket[];
  sessions: (Session & { stats: SessionStats })[];
  lateMembers: { membershipId: string; name: string; times: number; averageMinutes: number }[];
}

export interface ScanResult {
  status: "open" | "invalid" | "expired" | "upcoming" | "closed" | "cancelled";
  organization?: { id: string; name: string; logoUrl: string | null };
  session?: Session;
  pass?: string;
  passExpiresAt?: string;
  membersAllowed?: boolean;
  visitorPath?: string | null;
  signedIn?: boolean;
  member?: { firstName: string; via: string; eligible: boolean; alreadyCheckedIn: boolean; checkedInAt: string | null; pendingReview: boolean } | null;
  emailCode?: boolean;
  locationRequested?: boolean;
}

export interface SubmitResult {
  status: "recorded" | "already" | "pending_review";
  firstName: string;
  arrival: string | null;
  late: boolean;
  lateMinutes: number;
  session: { name: string; date: string; timeZone: string };
}

export interface MyAttendance {
  organization: { id: string; name: string; logoUrl: string | null };
  timeZone: string;
  member: { firstName: string };
  stats: { present: number; late: number; excused: number; absent: number };
  history: { id: string; occurrenceId: string | null; name: string; date: string; startsAt: string | null; status: string; arrival: string | null; lateMinutes: number; method: string; type: string | null }[];
  upcoming: Session[];
  openNow: (Session & { checkedIn: boolean; selfService: boolean })[];
  recent: { occurrenceId: string; name: string; date: string; startsAt: string | null; status: string }[];
  corrections: (Omit<Correction, "member"> & { session: string })[];
  devices: { id: string; label: string; lastUsedAt: string | null; expiresAt: string | null }[];
  selfService: boolean;
}

/* -------------------------------------------------- browser identifiers */

const DEVICE_KEY = "fockis.checkin.device";
const CLIENT_KEY = "fockis.checkin.client";
function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
/** Trusted-device token (only for this organization's check-ins; revocable in My Attendance). */
export function deviceToken(orgId: string): string | null {
  try {
    const all = JSON.parse(storage()?.getItem(DEVICE_KEY) ?? "{}") as Record<string, string>;
    return all[orgId] ?? null;
  } catch {
    return null;
  }
}
export function rememberDevice(orgId: string, token: string) {
  try {
    const all = JSON.parse(storage()?.getItem(DEVICE_KEY) ?? "{}") as Record<string, string>;
    all[orgId] = token;
    storage()?.setItem(DEVICE_KEY, JSON.stringify(all));
  } catch {
    /* private mode */
  }
}
/** Random anonymous id of this browser (used only to spot one phone checking in many people). */
export function clientId(): string {
  try {
    let id = storage()?.getItem(CLIENT_KEY) ?? "";
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(id)) {
      const b = new Uint8Array(18);
      crypto.getRandomValues(b);
      id = btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      storage()?.setItem(CLIENT_KEY, id);
    }
    return id;
  } catch {
    return "";
  }
}

/* ------------------------------------------------------------------ calls */

export const checkinApi = {
  /* public screen + QR */
  screen: (token: string, orgId: string, signal?: AbortSignal) => churchRequest<ScreenStateData>(`/checkin/displays/${encodeURIComponent(token)}`, { query: { org: orgId }, signal, anonymous: true }),
  streamUrl: (token: string) => `${CHURCH_API_BASE}/checkin/displays/${encodeURIComponent(token)}/stream`,
  scan: (qr: string, deviceTok: string | null) => churchRequest<ScanResult>(`/checkin/scan`, { method: "POST", body: { qr, deviceToken: deviceTok, clientId: clientId() }, anonymous: anon() }),
  resume: (pass: string, deviceTok: string | null) => churchRequest<ScanResult>(`/checkin/resume`, { method: "POST", body: { pass, deviceToken: deviceTok, clientId: clientId() }, anonymous: anon() }),
  requestCode: (pass: string, email: string) => churchRequest<{ sent: boolean; message: string }>(`/checkin/code`, { method: "POST", body: { pass, email }, anonymous: true }),
  verifyCode: (pass: string, email: string, code: string, trust: boolean) =>
    churchRequest<{ memberPass: string; firstName: string; deviceToken?: string }>(`/checkin/verify`, { method: "POST", body: { pass, email, code, trust }, anonymous: true }),
  submit: (body: { pass: string; memberPass?: string; deviceToken?: string | null; location?: { lat: number; lng: number; accuracy: number } | null }) =>
    churchRequest<SubmitResult>(`/checkin/submit`, { method: "POST", body: { ...body, clientId: clientId() }, anonymous: anon() }),

  /* member */
  mine: (o: string, signal?: AbortSignal) => churchGet<MyAttendance>(`${base(o)}/me`, undefined, signal),
  selfSubmit: (o: string, body: { occurrenceId: string; type?: "online" | "in_person"; location?: { lat: number; lng: number; accuracy: number } | null }) => churchPost<SubmitResult>(`${base(o)}/me/submit`, { ...body, clientId: clientId() }),
  requestCorrection: (o: string, body: { occurrenceId: string; requested: string; arrivalTime?: string; note: string }) => churchPost<{ id: string }>(`${base(o)}/me/corrections`, body),
  cancelCorrection: (o: string, id: string) => churchRequest<{ cancelled: boolean }>(`${base(o)}/me/corrections/${id}`, { method: "DELETE" }),
  revokeDevice: (o: string, id: string) => churchRequest<{ revoked: boolean }>(`${base(o)}/me/devices/${id}`, { method: "DELETE" }),

  /* admin */
  permissions: (o: string, signal?: AbortSignal) => churchGet<Record<string, boolean>>(`${base(o)}/permissions`, undefined, signal),
  overview: (o: string, signal?: AbortSignal) => churchGet<Overview>(`${base(o)}/overview`, undefined, signal),
  sessions: (o: string, q: Query, signal?: AbortSignal) => churchGet<{ timeZone: string; from: string; to: string; items: (Session & { stats: SessionStats })[] }>(`${base(o)}/sessions`, q, signal),
  control: (o: string, id: string, action: "open" | "close" | "auto") => churchPost<Session>(`${base(o)}/sessions/${id}/control`, { action }),
  live: (o: string, id: string, signal?: AbortSignal) => churchGet<LiveData>(`${base(o)}/sessions/${id}/live`, undefined, signal),
  members: (o: string, id: string, q: Query, signal?: AbortSignal) => churchGet<{ session: Session; items: MemberRow[] }>(`${base(o)}/sessions/${id}/members`, q, signal),
  visitors: (o: string, id: string, signal?: AbortSignal) =>
    churchGet<{ session: Session; kioskPath: string; items: { visitId: string; visitorId: string; name: string; at: string | null; firstTime: boolean; guests: number; reference: string; source: string }[] }>(`${base(o)}/sessions/${id}/visitors`, undefined, signal),
  manual: (o: string, id: string, body: { memberIds: string[]; status: string; arrivalTime?: string; note?: string; reason: string }) => churchPost<{ changed: number }>(`${base(o)}/sessions/${id}/manual`, body),
  searchMembers: (o: string, q: string, signal?: AbortSignal) => churchGet<{ items: { membershipId: string; name: string }[] }>(`${base(o)}/member-search`, { q }, signal),
  memberHistory: (o: string, id: string, q: Query, signal?: AbortSignal) =>
    churchGet<{ name: string; from: string; to: string; totals: Record<string, number>; items: { occurrenceId: string; name: string; date: string; status: string; arrivalLocal: string; lateMinutes: number; method: string | null }[] }>(`${base(o)}/members/${id}/history`, q, signal),
  corrections: (o: string, status: string, signal?: AbortSignal) => churchGet<{ timeZone: string; items: Correction[]; flagged: Flagged[] }>(`${base(o)}/corrections`, { status }, signal),
  reviewCorrection: (o: string, id: string, decision: "approve" | "reject", note: string) => churchPost<{ status: string }>(`${base(o)}/corrections/${id}/review`, { decision, note }),
  reviewFlagged: (o: string, id: string, decision: "approve" | "reject") => churchPost<{ status: string }>(`${base(o)}/flagged/${id}/review`, { decision }),
  displays: (o: string, signal?: AbortSignal) => churchGet<{ items: Display[]; defaults: DisplaySettings }>(`${base(o)}/displays`, undefined, signal),
  createDisplay: (o: string, body: Partial<Display> & { settings?: Partial<DisplaySettings> }) => churchPost<Display>(`${base(o)}/displays`, body),
  updateDisplay: (o: string, id: string, body: Partial<Omit<Display, "settings">> & { settings?: Partial<DisplaySettings> }) => churchPatch<Display>(`${base(o)}/displays/${id}`, body),
  displayAction: (o: string, id: string, action: "refresh" | "regenerate" | "disable" | "enable" | "revoke") => churchPost<Display>(`${base(o)}/displays/${id}/${action}`, {}),
  applySettings: (o: string, displayIds: string[], settings: Partial<DisplaySettings>) => churchPost<{ updated: number }>(`${base(o)}/displays/apply`, { displayIds, settings }),
  reports: (o: string, q: Query, signal?: AbortSignal) => churchGet<Report>(`${base(o)}/reports`, q, signal),
  exportReport: (o: string, q: Record<string, string | number | undefined>) => downloadInvitationExport(o, q, `${base(o)}/reports/export`),
  settings: (o: string, signal?: AbortSignal) => churchGet<CheckinSettings>(`${base(o)}/settings`, undefined, signal),
  saveSettings: (o: string, body: Partial<CheckinSettings> & { defaultDisplay?: Partial<DisplaySettings> }) => churchPatch<CheckinSettings>(`${base(o)}/settings`, body),
  upload: (o: string, file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return churchUpload<{ fileUrl: string }>(`${base(o)}/upload`, fd);
  },
};
