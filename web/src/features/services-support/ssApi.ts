/**
 * Official Fockis Services & Support Center — API client.
 *
 *   /services-support/...        public page, forms, tracking, My Services & Support
 *   /admin/services-support/...  App Admin Center (platform permissions)
 *
 * The existing Help & Support API (/support/...) is separate and unchanged.
 */

import api from "../../api/api";

export type CaseKind = "service_request" | "ticket" | "consultation" | "contact";
export type Cfg = Record<string, any>;

export interface SsService {
  id: string;
  slug: string;
  name: string;
  icon: string;
  imageUrl: string;
  summary: string;
  description: string;
  available: boolean;
  pricing: { mode: "free" | "fixed" | "consultation" | "quote"; amount: number | null; currency: string; note: string };
  customerTypes: string[];
  requiredInfo: string;
  documents: string;
}
export interface SsFaq {
  id: string;
  question: string;
  answer: string;
  slug: string;
}
export interface PageData {
  config: Cfg;
  services: SsService[];
  faqs: SsFaq[];
  version: number;
  publishedAt: string | null;
  preview: boolean;
  canEdit: boolean;
  signedIn: boolean;
}
export interface SearchResult {
  type: "service" | "faq" | "article";
  id: string;
  title: string;
  snippet: string;
  to: string;
  topic?: string;
}
/* ------------------------------------------------------------ appointments */

export interface Availability {
  state: "available_now" | "closes_soon" | "opens_soon" | "fully_booked_today" | "by_appointment" | "temporarily_unavailable" | "unavailable";
  label: string;
  minutes: number | null;
  message: string;
  reopenAt: string | null;
  next: { date: string; time: string; startsAt: string } | null;
  timeZone: string;
  enabled: boolean;
  methods: { value: string; label: string }[];
  slotMinutes: number;
  maxAdvanceDays: number;
  cancelHours: number;
  rescheduleHours: number;
  autoConfirm: boolean;
}
export type DayState = "past" | "available" | "full" | "blocked" | "unavailable";
export interface CalendarMonth {
  month: string;
  timeZone: string;
  today: string;
  enabled: boolean;
  days: { date: string; state: DayState; free: number }[];
}
export interface DaySlots {
  date: string;
  timeZone: string;
  slotMinutes: number;
  items: { time: string; end: string; startsAt: string; available: boolean }[];
}
export interface Hold {
  holdToken: string;
  expiresAt: string;
  date: string;
  time: string;
  endTime: string;
  timeZone: string;
  method: string;
  methodLabel: string;
  when: string;
}
export interface CustomerAppointment {
  id: string;
  date: string;
  time: string;
  endTime: string;
  timeZone: string;
  when: string;
  startsAt: string;
  method: string;
  methodLabel: string;
  status: "pending" | "confirmed" | "cancelled" | "completed" | "no_show";
  statusLabel: string;
  location: string;
  phone: string;
  instructions: string;
  needsReschedule: boolean;
  cancelReason: string;
  canCancel: boolean;
  canReschedule: boolean;
  cancelHours: number;
  rescheduleHours: number;
}
/** The exact wording is kept with every request on the server (with its version). */
export const CONSENTS: { key: "accuracy" | "processing" | "contact" | "terms"; text: string }[] = [
  { key: "accuracy", text: "I confirm that the information provided is accurate to the best of my knowledge." },
  { key: "processing", text: "I authorize Fockis LLC to process the information provided for the purpose of evaluating and fulfilling my service request." },
  { key: "contact", text: "I authorize Fockis LLC to contact me regarding this request." },
  { key: "terms", text: "I acknowledge the Fockis Privacy Policy and applicable Service Terms." },
];

export interface SubmitResult {
  appointment: CustomerAppointment | null;
  appointmentError: string;
  id: string;
  reference: string;
  kind: CaseKind;
  status: string;
  statusLabel: string;
  title: string;
  services: string[];
  createdAt: string;
  name: string;
  duplicate: boolean;
  trackToken: string;
}
export interface FileRef {
  key: string;
  name: string;
  mimeType: string;
  size: number;
}
export interface CustomerCase {
  id: string;
  reference: string;
  provider: string;
  kind: CaseKind;
  status: string;
  statusLabel: string;
  title: string;
  description: string;
  services: string[];
  createdAt: string;
  lastActivityAt: string;
  awaitingCustomer: boolean;
  final: boolean;
  canReopen: boolean;
  canCancel: boolean;
  canConfirm: boolean;
  feedback: { rating: number; comment: string } | null;
  consultation: Cfg | null;
  ticket: Cfg | null;
  attachments: FileRef[];
  messages: { id: string; author: "customer" | "agent" | "system"; name: string; body: string; createdAt: string; attachments: FileRef[] }[];
  history: { status: string; label: string; note: string; at: string }[];
  unread: boolean;
  appointment: CustomerAppointment | null;
}
export interface MineList {
  stats: { total: number; open: number; inProgress: number; awaitingYou: number; completed: number; resolved: number };
  items: { id: string; reference: string; kind: CaseKind; title: string; status: string; statusLabel: string; createdAt: string; lastActivityAt: string; unread: boolean }[];
}

/** Multipart: fields as JSON in "data" plus up to 8 files. */
function form(data: Cfg, files: File[] = []) {
  const fd = new FormData();
  fd.append("data", JSON.stringify(data));
  files.slice(0, 8).forEach((f) => fd.append("files", f));
  return fd;
}
const T = (token: string) => ({ headers: { "x-track-token": token } });

/* ------------------------------------------------------- service catalog */

export interface CatalogCard {
  id: string;
  slug: string;
  name: string;
  icon: string;
  imageUrl: string;
  summary: string;
  category: { id: string; slug: string; name: string } | null;
  state: "published" | "unavailable" | "coming_soon";
  stateLabel: string;
  requestable: boolean;
  featured: boolean;
  popular: boolean;
  pricing: { mode: string; label: string; amount: number | null; currency: string; note: string };
  deliveryMethods: string[];
  countries: string[];
  duration: string;
}
export interface CatalogCategory {
  id: string;
  slug: string;
  name: string;
  description: string;
  icon: string;
  count: number;
}
export interface CatalogData {
  categories: CatalogCategory[];
  uncategorized: number;
  items: CatalogCard[];
  featured: CatalogCard[];
  popular: CatalogCard[];
  filters: { delivery: { value: string; label: string }[]; countries: string[] };
  total: number;
}
export interface ServiceDetail extends CatalogCard {
  description: string;
  included: string[];
  excluded: string[];
  requirements: string;
  documents: string;
  devices: string[];
  deviceLabels: string[];
  deliveryLabels: string[];
  languages: string[];
  customerTypes: string[];
  agreement: string;
  faqs: { question: string; answer: string }[];
  actions: ("request" | "quote" | "book" | "contact")[];
  seo: { title: string; description: string };
  related: CatalogCard[];
  availability: { state: string; label: string } | null;
}
export interface HubData {
  availability: {
    state: string;
    label: string;
    message: string;
    minutes: number | null;
    reopenAt: string | null;
    next: { date: string; time: string; startsAt: string } | null;
    enabled: boolean;
    timeZone: string;
    zone: string;
    schedule: string[];
  } | null;
  categories: CatalogCategory[];
  uncategorized: number;
  popular: CatalogCard[];
  signedIn: boolean;
  mine: {
    open: number;
    awaitingYou: number;
    unread: number;
    upcomingAppointments: number;
    recent: { id: string; reference: string; kind: CaseKind; title: string; status: string; statusLabel: string; unread: boolean }[];
  } | null;
}
export interface AdminCatalog {
  items: Cfg[];
  categories: { id: string; slug: string; name: string; description: string; icon: string; order: number; active: boolean; services: number }[];
  icons: string[];
  options: { states: Opt2[]; pricing: Opt2[]; delivery: Opt2[]; devices: Opt2[]; actions: Opt2[] };
}
type Opt2 = { value: string; label: string };

export const ssApi = {
  catalog: async (q: Record<string, string> = {}) => (await api.get<CatalogData>("/services-support/catalog", { params: q })).data,
  service: async (slug: string) => (await api.get<ServiceDetail>(`/services-support/catalog/${encodeURIComponent(slug)}`)).data,
  hub: async () => (await api.get<HubData>("/services-support/hub")).data,
  page: async (preview = false) => (await api.get<PageData>("/services-support/page", { params: preview ? { preview: 1 } : {} })).data,
  services: async () => (await api.get<SsService[]>("/services-support/services")).data,
  search: async (q: string, category = "all") => (await api.get<{ query: string; results: SearchResult[]; suggestions: string[] }>("/services-support/search", { params: { q, category } })).data,
  entities: async (q: string) => (await api.get<{ items: { type: string; id: string; name: string; kind: string; logoUrl: string | null; to: string; supportTo: string | null }[] }>("/services-support/entities", { params: { q } })).data,
  prefill: async () => (await api.get<{ firstName: string; lastName: string; email: string; phone: string } | null>("/services-support/prefill")).data,
  submit: async (kind: CaseKind, data: Cfg, files: File[], onProgress?: (pct: number) => void) =>
    (
      await api.post<SubmitResult>(`/services-support/submit/${kind}`, form(data, files), {
        headers: { "Content-Type": "multipart/form-data" },
        onUploadProgress: (e: { loaded: number; total?: number }) => onProgress?.(e.total ? Math.round((e.loaded / e.total) * 100) : 0),
      })
    ).data,

  trackRequest: async (reference: string, email: string) => (await api.post<{ sent: boolean; message: string }>("/services-support/track/request", { reference, email })).data,
  trackVerify: async (reference: string, email: string, code: string) => (await api.post<{ token: string }>("/services-support/track/verify", { reference, email, code })).data,
  tracked: async (token: string) => (await api.get<CustomerCase>("/services-support/track/case", T(token))).data,
  trackedReply: async (token: string, body: string, files: File[]) => (await api.post<CustomerCase>("/services-support/track/case/reply", form({ body }, files), { headers: { "Content-Type": "multipart/form-data", "x-track-token": token } })).data,
  trackedAction: async (token: string, action: string, data: Cfg = {}) => (await api.post<CustomerCase>(`/services-support/track/case/${action}`, data, T(token))).data,
  trackedFile: async (token: string, key: string) => (await api.get<{ url: string }>("/services-support/track/case/file", { ...T(token), params: { key } })).data,

  mine: async (q: Cfg = {}) => (await api.get<MineList>("/services-support/mine", { params: q })).data,
  mineOne: async (id: string) => (await api.get<CustomerCase>(`/services-support/mine/${id}`)).data,
  mineReply: async (id: string, body: string, files: File[]) => (await api.post<CustomerCase>(`/services-support/mine/${id}/reply`, form({ body }, files), { headers: { "Content-Type": "multipart/form-data" } })).data,
  mineAction: async (id: string, action: string, data: Cfg = {}) => (await api.post<CustomerCase>(`/services-support/mine/${id}/${action}`, data)).data,
  mineFile: async (id: string, key: string) => (await api.get<{ url: string }>(`/services-support/mine/${id}/file`, { params: { key } })).data,

  availability: async () => (await api.get<Availability>("/services-support/availability")).data,
  calendar: async (month: string) => (await api.get<CalendarMonth>("/services-support/availability/calendar", { params: { month } })).data,
  slots: async (date: string) => (await api.get<DaySlots>("/services-support/availability/slots", { params: { date } })).data,
  hold: async (data: { date: string; time: string; method: string; replaceToken?: string }) => (await api.post<Hold>("/services-support/availability/hold", data)).data,
  releaseHold: async (holdToken: string) => (await api.post<{ released: boolean }>("/services-support/availability/release", { holdToken })).data,
};

/* ------------------------------------------------------------------ admin */

/** Totals of Support & Requests → Demonstration Requests. */
export interface DemoCounts {
  total: number;
  requested: number;
  confirmed: number;
  upcoming: number;
  completed: number;
  cancelled: number;
  followUp: number;
}

export interface CaseRow {
  id: string;
  reference: string;
  kind: CaseKind;
  customer: string;
  email: string;
  organization: string;
  customerType: string;
  what: string;
  title: string;
  source: string;
  country: string;
  priority: string;
  status: string;
  statusLabel: string;
  assignedTo: string | null;
  assignedName: string;
  createdAt: string;
  lastActivityAt: string;
  followUpAt: string | null;
  startsAt: string | null;
  /** Sent from the Organizations Showcase (Request a Demonstration). */
  demo?: boolean;
  staffUnread: boolean;
}

const A = "/admin/services-support";
export const ssAdminApi = {
  me: async () => (await api.get<{ permissions: Record<string, boolean>; helpContent: boolean; superAdmin: boolean; id: string }>(`${A}/me`)).data,
  overview: async (q: Cfg = {}) => (await api.get<Cfg>(`${A}/overview`, { params: q })).data,
  cases: async (q: Cfg) => (await api.get<{ page: number; pageSize: number; total: number; items: CaseRow[]; staff: { id: string; name: string }[]; demoCounts?: DemoCounts }>(`${A}/cases`, { params: q })).data,
  exportCases: async (q: Cfg) => {
    const res = await api.get(`${A}/cases/export`, { params: q, responseType: "blob" });
    const url = URL.createObjectURL(res.data as Blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `fockis-services-support-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  },
  get: async (id: string) => (await api.get<Cfg>(`${A}/cases/${id}`)).data,
  create: async (kind: CaseKind, data: Cfg, files: File[]) => (await api.post<{ id: string; reference: string; status: string }>(`${A}/cases/new/${kind}`, form(data, files), { headers: { "Content-Type": "multipart/form-data" } })).data,
  update: async (id: string, data: Cfg) => (await api.patch<Cfg>(`${A}/cases/${id}`, data)).data,
  bulk: async (data: Cfg) => (await api.post<{ updated: number; skipped: number }>(`${A}/cases/bulk`, data)).data,
  submitDraft: async (id: string) => (await api.post(`${A}/cases/${id}/submit`, {})).data,
  reply: async (id: string, body: string, files: File[], askInfo: boolean) => (await api.post<Cfg>(`${A}/cases/${id}/replies`, form({ body, askInfo }, files), { headers: { "Content-Type": "multipart/form-data" } })).data,
  note: async (id: string, body: string) => (await api.post<Cfg>(`${A}/cases/${id}/notes`, { body })).data,
  addFiles: async (id: string, files: File[], visibleToCustomer: boolean) => (await api.post<Cfg>(`${A}/cases/${id}/files`, form({ visibleToCustomer }, files), { headers: { "Content-Type": "multipart/form-data" } })).data,
  file: async (id: string, key: string) => (await api.get<{ url: string }>(`${A}/cases/${id}/file`, { params: { key } })).data,
  customers: async (q: Cfg) => (await api.get<{ items: Cfg[] }>(`${A}/customers`, { params: q })).data,
  customer: async (id: string) => (await api.get<Cfg>(`${A}/customers/${id}`)).data,
  saveCustomer: async (id: string | null, data: Cfg, files: File[]) =>
    id
      ? (await api.patch<Cfg>(`${A}/customers/${id}`, form(data, files), { headers: { "Content-Type": "multipart/form-data" } })).data
      : (await api.post<Cfg>(`${A}/customers`, form(data, files), { headers: { "Content-Type": "multipart/form-data" } })).data,
  customerFile: async (id: string, key: string) => (await api.get<{ url: string }>(`${A}/customers/${id}/file`, { params: { key } })).data,
  mergeCustomer: async (id: string, duplicateId: string) => (await api.post<Cfg>(`${A}/customers/${id}/merge`, { duplicateId })).data,
  page: async () => (await api.get<Cfg>(`${A}/page`)).data,
  saveDraft: async (config: Cfg) => (await api.patch<Cfg>(`${A}/page/draft`, { config })).data,
  publish: async (config: Cfg, summary: string) => (await api.post<Cfg>(`${A}/page/publish`, { config, summary })).data,
  discard: async () => (await api.post<Cfg>(`${A}/page/discard`, {})).data,
  versions: async () => (await api.get<{ items: { version: number; summary: string; by: string; at: string }[] }>(`${A}/page/versions`)).data,
  restore: async (data: { version?: number; original?: boolean }) => (await api.post<Cfg>(`${A}/page/restore`, data)).data,
  image: async (file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return (await api.post<{ url: string }>(`${A}/images`, fd, { headers: { "Content-Type": "multipart/form-data" } })).data;
  },
  catalog: async () => (await api.get<AdminCatalog>(`${A}/services`)).data,
  saveCategory: async (id: string | null, data: Cfg) => (id ? (await api.patch<AdminCatalog>(`${A}/categories/${id}`, data)).data : (await api.post<AdminCatalog>(`${A}/categories`, data)).data),
  reorderCategories: async (ids: string[]) => (await api.post<AdminCatalog>(`${A}/categories/reorder`, { ids })).data,
  duplicateService: async (id: string) => (await api.post<AdminCatalog>(`${A}/services/${id}/duplicate`, {})).data,
  saveService: async (id: string | null, data: Cfg) => (id ? (await api.patch<AdminCatalog>(`${A}/services/${id}`, data)).data : (await api.post<AdminCatalog>(`${A}/services`, data)).data),
  reorderServices: async (ids: string[]) => (await api.post<AdminCatalog>(`${A}/services/reorder`, { ids })).data,
};

/* ---------------------- New Service Request / New Support Ticket, team & access */

export type DeskKind = "service_request" | "ticket";
export interface Opt {
  id: string;
  label: string;
}
export interface StaffMember {
  id: string;
  name: string;
  photo: string | null;
  online: boolean;
  lastSeen: string | null;
  superAdmin: boolean;
  active: number;
}
export interface DeskOptions {
  me: { id: string; name: string; superAdmin: boolean };
  can: { createRequest: boolean; createTicket: boolean; customers: boolean; searchAccounts: boolean; assign: boolean; notes: boolean; grantAccess: boolean };
  services: { id: string; name: string; slug: string; icon: string; available: boolean }[];
  staff: StaffMember[];
  departments: Opt[];
  categories: Opt[];
  modules: Opt[];
  sources: Opt[];
  priorities: Opt[];
  frequencies: Opt[];
  devices: Opt[];
  impacts: Opt[];
  currencies: Opt[];
  accountTypes: Opt[];
  customerTypes: Opt[];
  languages: Opt[];
  contactMethods: Opt[];
  access: { modes: Opt[]; permissions: Opt[]; viewOnly: string[]; durations: number[]; approvalMinutes: number; maxMinutes: number };
}
export interface AccountHit {
  refType: "user" | "organization" | "business";
  id: string;
  type: string;
  name: string;
  photo: string | null;
  status: string;
  ref: string;
  email?: string;
  contact: { firstName: string; lastName: string; email: string } | null;
}
export interface CustomerHit {
  id: string;
  reference: string;
  name: string;
  email: string;
  phone: string;
  organization: string;
  customerType: string;
  linkedUserId: string | null;
  contact: Cfg;
  entity: Cfg;
}
export interface DraftOut {
  id: string;
  kind: DeskKind;
  reference: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  draftStep: number;
  data: Cfg;
  files: { key: string; name: string; mimeType: string; size: number; visibleToCustomer: boolean }[];
}
export interface LiveItem {
  id: string;
  reference: string;
  kind: string;
  type: string;
  subject: string;
  priority: string;
  status: string;
  statusLabel: string;
  submittedAt: string;
  acknowledged: boolean;
  assigned: boolean;
  assignedName?: string;
  overdue: boolean;
}
export interface Grant {
  id: string;
  reference: string;
  specialist: { id: string; name: string };
  grantedBy: string;
  approvedBy: string;
  target: Cfg;
  reason: string;
  instructions: string;
  mode: string;
  modeLabel: string;
  permissions: Opt[];
  minutes: number;
  status: "pending_approval" | "active" | "revoked" | "expired" | "declined";
  createdAt: string;
  startsAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  revokedBy: string;
  revokeReason: string;
  caseId?: string;
}

const multipart = { headers: { "Content-Type": "multipart/form-data" } };
export const ssDeskApi = {
  options: async () => (await api.get<DeskOptions>(`${A}/desk/options`)).data,
  customers: async (q: string) => (await api.get<{ items: CustomerHit[] }>(`${A}/desk/customers`, { params: { q } })).data.items,
  accounts: async (q: string, type = "") => (await api.get<{ items: AccountHit[] }>(`${A}/desk/accounts`, { params: { q, type } })).data.items,
  drafts: async (q: Cfg = {}) => (await api.get<{ items: Cfg[] }>(`${A}/desk/drafts`, { params: q })).data.items,
  draft: async (id: string) => (await api.get<DraftOut>(`${A}/desk/drafts/${id}`)).data,
  saveDraft: async (kind: DeskKind, id: string | null, data: Cfg, files: File[], onProgress?: (pct: number) => void) =>
    (
      await api.post<DraftOut>(id ? `${A}/desk/drafts/${kind}/${id}` : `${A}/desk/drafts/${kind}`, form(data, files), {
        ...multipart,
        onUploadProgress: (e: { loaded: number; total?: number }) => onProgress?.(e.total ? Math.round((e.loaded / e.total) * 100) : 0),
      })
    ).data,
  deleteDraft: async (id: string) => (await api.delete(`${A}/desk/drafts/${id}`)).data,
  submit: async (kind: DeskKind, data: Cfg, files: File[], onProgress?: (pct: number) => void) =>
    (
      await api.post<{ id: string; reference: string; status: string; duplicate: boolean }>(`${A}/desk/submit/${kind}`, form(data, files), {
        ...multipart,
        onUploadProgress: (e: { loaded: number; total?: number }) => onProgress?.(e.total ? Math.round((e.loaded / e.total) * 100) : 0),
      })
    ).data,
  confirmation: async (id: string) => (await api.get<Cfg>(`${A}/desk/confirmation/${id}`)).data,
  live: async (display = false) => (await api.get<{ now: string; items: LiveItem[]; waiting: number; team?: StaffMember[] }>(`${A}/live`, { params: display ? { display: 1 } : {} })).data,
  ack: async (id: string) => (await api.post<Cfg>(`${A}/cases/${id}/ack`, {})).data,
  claim: async (id: string) => (await api.post<Cfg>(`${A}/cases/${id}/claim`, {})).data,
  team: async (id: string) => (await api.get<Cfg>(`${A}/cases/${id}/team`)).data,
  collaborator: async (id: string, userId: string, remove = false) => (await api.post<Cfg>(`${A}/cases/${id}/collaborators`, { userId, remove })).data,
  notifyTeam: async (id: string, data: { message?: string; userId?: string; assistance?: boolean }) => (await api.post(`${A}/cases/${id}/notify-team`, data)).data,
  escalate: async (id: string, reason: string) => (await api.post(`${A}/cases/${id}/escalate`, { reason })).data,
  account: async (id: string) => (await api.get<Cfg>(`${A}/cases/${id}/account`)).data,
  grants: async (id: string) => (await api.get<{ items: Grant[] }>(`${A}/cases/${id}/access`)).data.items,
  grant: async (id: string, data: Cfg, headers: Record<string, string>) => (await api.post<{ items: Grant[] }>(`${A}/cases/${id}/access`, data, { headers })).data.items,
  decide: async (grantId: string, approve: boolean, headers: Record<string, string>, reason = "") => (await api.post<{ items: Grant[] }>(`${A}/access/${grantId}/decide`, { approve, reason }, { headers })).data.items,
  revoke: async (grantId: string, reason: string) => (await api.post<{ items: Grant[] }>(`${A}/access/${grantId}/revoke`, { reason })).data.items,
  myAccess: async () => (await api.get<{ items: Grant[] }>(`${A}/access/mine`)).data.items,
};

export function errText(e: unknown, fallback: string): string {
  const r = (e as { response?: { data?: { message?: string | string[] } } })?.response?.data?.message;
  return Array.isArray(r) ? r.join(" ") : typeof r === "string" ? r : fallback;
}

export const KIND_LABEL: Record<CaseKind, string> = { service_request: "Service request", ticket: "Support ticket", consultation: "Consultation", contact: "Contact inquiry" };

/* ------------------------------------------- Availability & Schedule (admin) */

export interface AvailSettings {
  enabled: boolean;
  mode: "weekly" | "manual";
  timeZone: string;
  weekly: { day: number; periods: { open: string; close: string }[] }[];
  defaultHours: { open: string; close: string }[];
  slotMinutes: number;
  bufferMinutes: number;
  capacity: number;
  maxPerDay: number;
  minNoticeMinutes: number;
  maxAdvanceDays: number;
  holdMinutes: number;
  autoConfirm: boolean;
  methods: string[];
  cancelHours: number;
  rescheduleHours: number;
  reminders: number[];
  location: string;
  phone: string;
  instructions: string;
  closure: { mode: string; message: string; reopenAt: string | null; since?: string | null };
}
export interface AdminAppointment {
  id: string;
  date: string;
  time: string;
  endTime: string;
  timeZone: string;
  when: string;
  startsAt: string;
  method: string;
  methodLabel: string;
  status: "pending" | "confirmed" | "cancelled" | "completed" | "no_show";
  caseId: string | null;
  reference: string;
  title: string;
  customer: string;
  staffId: string | null;
  staffName: string;
  location: string;
  needsReschedule: boolean;
  cancelReason: string;
  history: { action: string; byName: string; note: string; at: string }[];
}
export interface AdminMonth {
  month: string;
  timeZone: string;
  today: string;
  mode: "weekly" | "manual";
  enabled: boolean;
  closure: AvailSettings["closure"];
  days: { date: string; state: DayState; free: number; total: number; booked: number; override: Cfg | null }[];
}
export interface AdminDay {
  date: string;
  timeZone: string;
  state: DayState;
  open: boolean;
  periods: { open: string; close: string }[] | null;
  override: Cfg | null;
  capacity: number;
  slots: { time: string; end: string; disabled: boolean; booked: number; available: boolean }[];
  bookings: AdminAppointment[];
}
export type DayChange = { applied: true; needsDecision: false; affected: number; onExisting: string | null } | { applied: false; needsDecision: true; affected: AdminAppointment[] };

export const ssAvailApi = {
  settings: async () => (await api.get<{ settings: AvailSettings; methods: { value: string; label: string }[]; canManage: boolean; canCoordinate: boolean }>(`${A}/availability`)).data,
  save: async (data: Partial<AvailSettings>) => (await api.patch<{ settings: AvailSettings; methods: { value: string; label: string }[]; canManage: boolean; canCoordinate: boolean }>(`${A}/availability`, data)).data,
  closure: async (data: { mode: string; message?: string; reopenAt?: string | null }) => (await api.post(`${A}/availability/closure`, data)).data,
  month: async (month: string) => (await api.get<AdminMonth>(`${A}/availability/month`, { params: { month } })).data,
  day: async (date: string) => (await api.get<AdminDay>(`${A}/availability/day`, { params: { date } })).data,
  days: async (data: Cfg) => (await api.post<DayChange>(`${A}/availability/days`, data)).data,
  copyWeek: async (data: Cfg) => (await api.post<DayChange>(`${A}/availability/copy-week`, data)).data,
  appointments: async (q: Cfg = {}) => (await api.get<{ timeZone: string; stats: { today: number; upcoming: number; pending: number; flagged: number }; items: AdminAppointment[] }>(`${A}/appointments`, { params: q })).data,
  act: async (id: string, action: string, data: Cfg = {}) => (await api.post<AdminAppointment>(`${A}/appointments/${id}/${action}`, data)).data,
  bookForCase: async (caseId: string, data: Cfg) => (await api.post<AdminAppointment>(`${A}/cases/${caseId}/appointment`, data)).data,
};
