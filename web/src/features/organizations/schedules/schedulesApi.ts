/**
 * Services & Schedules — API client and types. Admin calls go through the
 * signed-in organization API; public calls work without an account.
 */

import { churchGet, churchPatch, churchPost, churchRequest, churchUpload, getAuthToken } from "../api/organizationApi";
import { downloadInvitationExport } from "../invitations/invitationsApi";

const guest = () => !getAuthToken();
const org = (id: string) => `/organizations/${encodeURIComponent(id)}`;
const base = (id: string) => `${org(id)}/schedules`;
const pub = (id: string) => `${org(id)}/schedule`;
type Query = Record<string, string | number | boolean | undefined | null>;

export type Participation = "in_person" | "online" | "hybrid";
export type PubStatus = "draft" | "scheduled" | "published" | "paused" | "archived";
export type Visibility = "public" | "members" | "private";
export type RecurrenceType = "once" | "daily" | "weekly" | "biweekly" | "monthly" | "yearly" | "weekdays" | "custom";
export type ServiceState =
  | "upcoming"
  | "starting_soon"
  | "registration_open"
  | "registration_closed"
  | "in_progress"
  | "ending_soon"
  | "completed"
  | "cancelled"
  | "rescheduled"
  | "postponed";
export type OpeningState = "open" | "closed" | "opening_soon" | "closing_soon" | "open_24h" | "appointment" | "temporarily_closed" | "unavailable" | "hidden";
export type DayMode = "open" | "closed" | "24h" | "appointment";

export interface Period {
  open: string;
  close: string;
}
export interface DayHours {
  day: number;
  mode: DayMode;
  periods: Period[];
}
export interface Recurrence {
  type: RecurrenceType;
  interval: number;
  unit: "day" | "week" | "month";
  weekdays: number[];
  monthlyMode: "day" | "nth";
  endDate: string | null;
}
export interface Wording {
  category: string;
  singular: string;
  plural: string;
  sectionTitle: string;
  hoursTitle: string;
}

export interface ScheduleSettings {
  enabled: boolean;
  timeZone: string;
  timeFormat: "12" | "24";
  weekStart: 0 | 1;
  defaultDuration: number;
  defaultRecurrence: string;
  defaultVisibility: Visibility;
  openingSoonMinutes: number;
  closingSoonMinutes: number;
  startingSoonMinutes: number;
  endingSoonMinutes: number;
  publicStatus: boolean;
  publicSchedule: boolean;
  publicCalendar: boolean;
  countdowns: boolean;
  guestRegistration: boolean;
  memberInvitations: boolean;
  checkInOpensMinutes: number;
  checkInClosesMinutes: number;
  lateAfterMinutes: number;
  notifyOnPublish: boolean;
  notifyOnChange: boolean;
  reminders: boolean;
  reminderMinutes: number;
  retentionYears: number;
  primaryHoursKind: string;
  section: {
    show: boolean;
    title: string;
    layout: "expanded" | "compact" | "hero" | "weekly" | "calendar" | "cards" | "today" | "sidebar";
    showHours: boolean;
    showStatus: boolean;
    showToday: boolean;
    featuredServiceIds: string[];
    upcomingCount: number;
    accent: string;
    backgroundUrl: string;
    order: number;
  };
  effectiveTimeZone?: string;
  canEdit?: boolean;
}

export interface Options {
  organization: { id: string; name: string; type: string; logoUrl: string | null; bannerUrl: string | null };
  wording: Wording;
  types: { key: string; label: string; icon: string }[];
  icons: string[];
  recurrences: RecurrenceType[];
  hoursKinds: { key: string; label: string }[];
  exceptionTypes: string[];
  timeZone: string;
  today: string;
  settings: ScheduleSettings;
  branches: { id: string; name: string; main: boolean; timeZone: string; address: string }[];
  departments: { id: string; name: string }[];
  staff: { id: string; name: string }[];
  liveEvents: { id: string; title: string; startsAt: string | null; state: string; visibility: string }[];
  scopeAll: boolean;
  can: Record<"view" | "create" | "edit" | "publish" | "recurring" | "hours" | "closures" | "registrations" | "attendance" | "history" | "export" | "settings", boolean>;
}

export interface ServiceSummary {
  id: string;
  name: string;
  type: string;
  typeLabel: string;
  icon: string;
  shortDescription: string;
  branchId: string | null;
  branchName: string;
  departmentId: string | null;
  schedule: { startDate: string; startTime: string; endTime: string; timeZone: string; recurrence: Recurrence };
  recurrenceText: string;
  participation: Participation;
  location: { name: string; address: string };
  status: PubStatus;
  visibility: Visibility;
  featured: boolean;
  publishAt: string | null;
  registrationMode: "none" | "optional" | "required";
  updatedAt: string | null;
  next?: { id: string; startsAt: string; endsAt: string; status: string } | null;
}

export interface ServiceDetail extends ServiceSummary {
  description: string;
  coverUrl: string;
  responsibleMembershipId: string | null;
  contactEmail: string;
  contactPhone: string;
  adminNote: string;
  online: { source: "none" | "fockis_live" | "meeting" | "external"; liveEventId: string | null; url: string; label: string };
  registration: { mode: "none" | "optional" | "required"; guests: boolean; members: boolean; capacity: number | null; opensHoursBefore: number | null; closesMinutesBefore: number };
  attendance: {
    enabled: boolean;
    members: boolean;
    visitors: boolean;
    qr: boolean;
    manual: boolean;
    online: boolean;
    opensMinutesBefore: number;
    closesMinutesAfter: number;
    lateTracking: boolean;
    /** Smart Check-in (older services: defaults apply). */
    graceMinutes?: number;
    eligible?: "all" | "branch" | "department" | "group";
    groupId?: string | null;
  };
  publication: { status: PubStatus; publishAt: string | null; publishedAt: string | null; visibility: Visibility; showOnSchedule: boolean; showOnCalendar: boolean; allowVisitorRegistration: boolean; allowInvites: boolean; featured: boolean };
}

export interface Counts {
  registrations: number;
  memberRegistrations: number;
  guestRegistrations: number;
  invitedGuests: number;
  invitedPresent: number;
  membersPresent: number;
  onlineMembers: number;
  visitorsPresent: number;
  late: number;
  attendance: number;
}

export interface Occurrence {
  id: string;
  serviceId: string;
  date: string;
  name: string;
  icon: string;
  type: string;
  startsAt: string;
  endsAt: string;
  timeZone: string;
  localStart: string;
  localEnd: string;
  localDate: string;
  branchId: string | null;
  participation: Participation;
  locationName: string;
  status: "scheduled" | "cancelled" | "rescheduled" | "postponed";
  state: ServiceState;
  minutes: number | null;
  overridden: boolean;
  publicNote: string;
  cancelReason: string;
  publication: PubStatus;
  counts: Counts;
}

export interface OccurrenceDetail {
  occurrence: Occurrence;
  service: { id: string; name: string; registration: ServiceDetail["registration"]; attendance: ServiceDetail["attendance"]; participation: Participation };
  registrations: { kind: "member" | "guest"; name: string; at: string | null; people: number; status?: string }[];
  members: { memberId: string; name: string; type: string; at: string | null; late: boolean; manual: boolean }[];
  visitors: { visitId: string; name: string; at: string | null; firstTime: boolean | null; guests: number; reference: string }[];
  checkInPath: string;
}

export interface Overview {
  timeZone: string;
  period: { from: string; to: string };
  stats: {
    activeServices: number;
    upcomingOccurrences: number;
    upcomingRegistrations: number;
    averageAttendance: number | null;
    averageOver: number;
    published: number;
    drafts: number;
    scheduled: number;
    paused: number;
    private: number;
    cancelledOccurrences: number;
    completedOccurrences: number;
    totalVisitors: number;
    onlineParticipation: number;
    invitedGuests: number;
  };
  publicPath: string;
  settings: { publicSchedule: boolean; enabled: boolean };
}

export interface HoursDoc {
  id: string;
  branchId: string | null;
  kind: string;
  label: string;
  seasonFrom: string;
  seasonTo: string;
  published: boolean;
  days: DayHours[];
  updatedAt: string | null;
}
export interface HoursException {
  id: string;
  branchId: string | null;
  type: string;
  closed: boolean;
  periods: Period[];
  startsAt: string;
  endsAt: string;
  title: string;
  publicNote: string;
  announce: boolean;
  active: boolean;
}
export interface HoursPayload {
  timeZone: string;
  primaryKind: string;
  hours: HoursDoc[];
  exceptions: HoursException[];
}

export interface HistoryRow extends Counts {
  id: string;
  serviceId: string;
  date: string;
  time: string;
  name: string;
  participation: Participation;
  status: string;
}
export interface History {
  timeZone: string;
  from: string;
  to: string;
  totals: { completed: number; cancelled: number; rescheduled: number; attendance: number; members: number; visitors: number; invited: number; online: number; registrations: number; average: number };
  items: HistoryRow[];
  years: { year: number; occurrences: number; cancelled: number }[];
}

/* ------------------------------------------------------------- public */

export interface PublicOccurrence {
  id: string;
  serviceId: string;
  name: string;
  icon: string;
  date: string;
  weekday: number;
  startsAt: string;
  endsAt: string;
  localStart: string;
  localEnd: string;
  timeZone: string;
  participation: Participation;
  location: string;
  branchId: string | null;
  state: ServiceState;
  minutes: number | null;
  publicNote: string;
  rescheduledFrom: string | null;
  liveNow: boolean;
  watchPath: string | null;
  joinUrl: string | null;
  joinPath: string | null;
  recordingUrl: string | null;
}

export interface PublicOpening {
  state: OpeningState;
  closesAt: string | null;
  opensAt: string | null;
  minutes: number | null;
  closure: { title: string; note: string; until: string } | null;
  today: { mode: DayMode | "special" | "closure" | "none"; periods: Period[] };
  label: string;
  kind: string;
  week: DayHours[];
  notices: { id: string; title: string; note: string; closed: boolean; type: string; startsAt: string; endsAt: string; periods: Period[]; active: boolean }[];
}

export interface PublicSchedule {
  enabled: boolean;
  serverTime: string;
  timeZone: string;
  today: string;
  wording: Wording;
  settings: {
    timeFormat: "12" | "24";
    weekStart: 0 | 1;
    countdowns: boolean;
    publicCalendar: boolean;
    publicStatus: boolean;
    publicSchedule: boolean;
    guestRegistration: boolean;
    section: ScheduleSettings["section"];
  };
  branch: { id: string; name: string; primary: boolean; address: string } | null;
  branches: { id: string; name: string; primary: boolean }[];
  opening: PublicOpening | null;
  otherHours: { kind: string; label: string; days: DayHours[]; branchId: string | null }[];
  services: {
    id: string;
    name: string;
    type: string;
    icon: string;
    shortDescription: string;
    recurrence: string;
    days: number[];
    startTime: string;
    endTime: string;
    timeZone: string;
    participation: Participation;
    location: string;
    branch: string;
    featured: boolean;
    next: PublicOccurrence | null;
  }[];
  upcoming: PublicOccurrence[];
  todayItems: PublicOccurrence[];
  nextService: PublicOccurrence | null;
  inProgress: PublicOccurrence[];
  paths: { schedule: string; service: string };
}

export interface PublicServicePage {
  serverTime: string;
  organization: { id: string; name: string; logoUrl: string | null; type: string };
  wording: Wording;
  service: {
    id: string;
    name: string;
    type: string;
    icon: string;
    shortDescription: string;
    description: string;
    coverUrl: string | null;
    recurrence: string;
    startTime: string;
    endTime: string;
    timeZone: string;
    participation: Participation;
    location: string;
    address: string;
    branch: string;
    contact: { email: string; phone: string };
    registration: { mode: string; capacity: number | null; remaining: number | null; open: boolean; guests: boolean; members: boolean; state: ServiceState | null };
    visibility: Visibility;
  };
  occurrence: PublicOccurrence | null;
  upcoming: PublicOccurrence[];
  actions: {
    registerMember: boolean;
    registered: boolean;
    registerGuest: string | null;
    planVisit: string | null;
    imVisiting: string | null;
    invite: string | null;
    directions: string | null;
    watchLive: string | null;
    joinOnline: string | null;
    calendar: boolean;
  };
}

export interface Choice {
  id: string;
  serviceId: string;
  name: string;
  date: string;
  time: string;
  endTime: string;
  startsAt: string;
  branchId: string | null;
  label: string;
  registrationRequired: boolean;
}

export const schedulesApi = {
  options: (o: string, s?: AbortSignal) => churchGet<Options>(`${base(o)}/options`, undefined, s),
  overview: (o: string, q: Query, s?: AbortSignal) => churchGet<Overview>(`${base(o)}/overview`, q, s),
  services: (o: string, q: Query, s?: AbortSignal) => churchGet<{ timeZone: string; items: ServiceSummary[] }>(`${base(o)}/services`, q, s),
  service: (o: string, id: string, s?: AbortSignal) => churchGet<ServiceDetail>(`${base(o)}/services/${encodeURIComponent(id)}`, undefined, s),
  create: (o: string, body: Record<string, unknown>) => churchPost<ServiceDetail>(`${base(o)}/services`, body),
  update: (o: string, id: string, body: Record<string, unknown>) => churchPatch<ServiceDetail>(`${base(o)}/services/${encodeURIComponent(id)}`, body),
  duplicate: (o: string, id: string) => churchPost<ServiceDetail>(`${base(o)}/services/${encodeURIComponent(id)}/duplicate`, {}),
  action: (o: string, id: string, action: "publish" | "unpublish" | "pause" | "resume" | "archive" | "restore") => churchPost<ServiceDetail>(`${base(o)}/services/${encodeURIComponent(id)}/${action}`, {}),
  occurrences: (o: string, q: Query, s?: AbortSignal) => churchGet<{ timeZone: string; from: string; to: string; items: Occurrence[] }>(`${base(o)}/occurrences`, q, s),
  week: (o: string, q: Query, s?: AbortSignal) =>
    churchGet<{ timeZone: string; start: string; end: string; today: string; items: Occurrence[]; hours: HoursDoc[]; exceptions: HoursException[] }>(`${base(o)}/week`, q, s),
  occurrence: (o: string, id: string, s?: AbortSignal) => churchGet<OccurrenceDetail>(`${base(o)}/occurrences/${encodeURIComponent(id)}`, undefined, s),
  editOccurrence: (o: string, id: string, body: Record<string, unknown>) => churchPatch<Occurrence>(`${base(o)}/occurrences/${encodeURIComponent(id)}`, body),
  recordMembers: (o: string, id: string, memberIds: string[], type: "in_person" | "online") => churchPost<{ recorded: number }>(`${base(o)}/occurrences/${encodeURIComponent(id)}/attendance`, { memberIds, type }),
  verifyVisitor: (o: string, id: string, visitId: string) => churchPost<{ verified: boolean }>(`${base(o)}/occurrences/${encodeURIComponent(id)}/visits/${encodeURIComponent(visitId)}/verify`, {}),
  register: (o: string, id: string, cancel = false) => churchPost<{ registered: boolean; already?: boolean }>(`${base(o)}/occurrences/${encodeURIComponent(id)}/register`, { cancel }),
  checkIn: (o: string, id: string, type: "in_person" | "online" = "in_person") =>
    churchPost<{ checkedIn: boolean; already: boolean; service: string; late: boolean }>(`${base(o)}/occurrences/${encodeURIComponent(id)}/check-in`, { type }),
  hours: (o: string, q: Query, s?: AbortSignal) => churchGet<HoursPayload>(`${base(o)}/hours`, q, s),
  saveHours: (o: string, body: Record<string, unknown>) => churchPost<HoursPayload>(`${base(o)}/hours`, body),
  deleteHours: (o: string, id: string) => churchRequest<{ deleted: boolean }>(`${base(o)}/hours/${encodeURIComponent(id)}`, { method: "DELETE" }),
  createException: (o: string, body: Record<string, unknown>) => churchPost<HoursException>(`${base(o)}/exceptions`, body),
  endException: (o: string, id: string) => churchPost<{ ended: boolean }>(`${base(o)}/exceptions/${encodeURIComponent(id)}/end`, {}),
  settings: (o: string, s?: AbortSignal) => churchGet<ScheduleSettings>(`${base(o)}/settings`, undefined, s),
  saveSettings: (o: string, body: Partial<ScheduleSettings>) => churchPatch<ScheduleSettings>(`${base(o)}/settings`, body),
  history: (o: string, q: Query, s?: AbortSignal) => churchGet<History>(`${base(o)}/history`, q, s),
  exportHistory: (o: string, q: Query) => downloadInvitationExport(o, q as never, `${base(o)}/history/export`),
  upload: (o: string, file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return churchUpload<{ fileUrl: string }>(`${base(o)}/upload`, fd);
  },

  /* public */
  publicSchedule: (o: string, q: Query = {}, s?: AbortSignal) => churchRequest<PublicSchedule>(pub(o), { query: q, signal: s, anonymous: guest() }),
  publicCalendar: (o: string, q: Query, s?: AbortSignal) =>
    churchRequest<{ enabled: boolean; serverTime: string; timeZone: string; from: string; to: string; items: PublicOccurrence[] }>(`${pub(o)}/calendar`, { query: q, signal: s, anonymous: guest() }),
  publicService: (o: string, id: string, q: Query = {}, s?: AbortSignal) => churchRequest<PublicServicePage>(`${pub(o)}/services/${encodeURIComponent(id)}`, { query: q, signal: s, anonymous: guest() }),
  choices: (o: string, q: Query, s?: AbortSignal) => churchRequest<Choice[]>(`${pub(o)}/choices`, { query: q, signal: s, anonymous: guest() }),
};
