/**
 * wsApi.ts — Personal Workspace API client (existing Fockis axios instance:
 * same base URL, JWT and error handling as the rest of the app).
 */

import api from "../../api/api";

export type Lean = Record<string, any>;

export interface WsError {
  status: number;
  code: string;
  message: string;
  draftId?: string | null;
  candidates?: Contact[];
  participant?: number;
  features?: string[];
  subscriptionRequired?: boolean;
}

export function wsError(e: unknown): WsError {
  const r = (e as { response?: { status?: number; data?: Lean } })?.response;
  const d = r?.data ?? {};
  const msg = Array.isArray(d.message) ? d.message.join(" ") : d.message;
  // Only a request that never got an answer is "offline"; a bug in the page is not.
  const x = e as { isAxiosError?: boolean; code?: string; request?: unknown; message?: string };
  const offline = !r && (x?.code === "ERR_NETWORK" || (x?.isAxiosError === true && Boolean(x.request)) || (typeof navigator !== "undefined" && navigator.onLine === false));
  if (!r && !offline && typeof console !== "undefined") console.error("[workspace]", e);
  return {
    status: r?.status ?? 0,
    code: d.code ?? (r ? "ERROR" : offline ? "OFFLINE" : "ERROR"),
    message: msg || (r ? "Something went wrong. Please try again." : offline ? "You appear to be offline. Your work is kept on this device." : "Something went wrong on this page. Your form is kept on this device — please try again."),
    draftId: d.draftId ?? null,
    candidates: d.candidates,
    participant: d.participant,
    features: d.features,
    subscriptionRequired: Boolean(d.subscriptionRequired) || r?.status === 402,
  };
}

export interface FeatureState {
  label: string;
  canView: boolean;
  canWrite: boolean;
  code: string;
  message: string;
  visibility: "visible" | "hidden" | "locked" | "subscription" | "preview" | "save_restricted" | "read_only" | "unavailable";
  subscriptionRequired: boolean;
}

export interface AccessSummary {
  entry: { allowed: boolean; code: string; message: string };
  availability: string;
  mode: string;
  notice: string;
  trial: { days: number; startedAt: string | null } | null;
  freeActivities: { allowed: number; used: number } | null;
  subscription: { plan: string; status: string; active: boolean; periodEnd: string | null; cancelAtPeriodEnd: boolean; requiredByPolicy: boolean };
  access: { status: string; expiresAt: string | null };
  features: Record<string, FeatureState>;
  usage: { key: string; label: string; period: string; used: number; limit: number | null }[];
  me: { id: string; name: string; firstName: string; email: string; timezone: string; language: string };
}

export interface Contact {
  id: string;
  firstName: string;
  lastName: string;
  fullName: string;
  email: string;
  phone: string;
  organization: string;
  title: string;
  category: string;
  language: string;
  address?: string;
  info?: string;
  archived: boolean;
  lastActivityAt: string | null;
  createdAt: string | null;
}

export interface ListItem {
  key: string;
  label: string;
  value?: number | null;
  order: number;
  active: boolean;
  archived?: boolean;
  source: string;
}

export interface Template {
  id: string;
  system: boolean;
  systemKey: string | null;
  category: string;
  name: string;
  subject: string;
  body: string;
  language: string;
  isDefault: boolean;
  active: boolean;
  version: number;
  settings: { autoUse: boolean; includeMeeting: boolean; includeLink: boolean; combine: boolean; copyMe: boolean; when: string; branding: boolean };
  updatedAt: string | null;
}

export interface MeetingRow {
  id: string;
  kind: "record" | "appointment";
  title: string;
  startsAt: string;
  durationMin: number;
  timezone: string;
  method: string;
  reason: string;
  outcome: string;
  followUp: string;
  status: string;
  contactName: string;
  contactId: string | null;
  participants: number;
  pendingActions: number;
  joinLink: string | null;
  nextMeetingId: string | null;
  archived: boolean;
  emailStatus?: string;
}

export interface EmailRow {
  id: string;
  category: string;
  status: string;
  to: string;
  toName: string;
  toSelf: boolean;
  subject: string;
  sendAt: string | null;
  sentAt: string | null;
  attempts: number;
  lastError: string;
  statusReason: string;
  meetingId: string | null;
  contactId: string | null;
}

const g = async <T = Lean>(url: string, params?: Lean) => (await api.get<T>(url, { params })).data;
const p = async <T = Lean>(url: string, body?: Lean) => (await api.post<T>(url, body ?? {})).data;
const u = async <T = Lean>(url: string, body?: Lean) => (await api.put<T>(url, body ?? {})).data;
const pa = async <T = Lean>(url: string, body?: Lean) => (await api.patch<T>(url, body ?? {})).data;
const d = async <T = Lean>(url: string, params?: Lean) => (await api.delete<T>(url, { params })).data;

export const wsApi = {
  access: () => g<AccessSummary>("/workspace/access"),
  plans: (features: string[]) => g<{ plans: Lean[]; subscription: Lean }>("/workspace/plans", { features: features.join(",") }),
  dashboard: () => g("/workspace/dashboard"),
  lists: (all = false) => g<Record<string, ListItem[]>>("/workspace/lists", all ? { all: 1 } : undefined),
  saveListItem: (list: string, body: Lean) => u(`/workspace/lists/${list}`, body),
  reorderList: (list: string, keys: string[]) => p(`/workspace/lists/${list}/reorder`, { keys }),
  calendar: (from: string, to: string, types: string[]) => g<{ items: Lean[] }>("/workspace/calendar", { from, to, types: types.join(",") }),

  contacts: (q: Lean) => g<{ items: Contact[]; total: number; page: number; pages: number }>("/workspace/contacts", q),
  lookup: (email: string, phone: string) => g<{ byEmail: Contact[]; byPhone: Contact[] }>("/workspace/contacts/lookup", { email, phone }),
  contact: (id: string) => g(`/workspace/contacts/${id}`),
  createContact: (b: Lean) => p<Contact>("/workspace/contacts", b),
  updateContact: (id: string, b: Lean) => pa<Contact>(`/workspace/contacts/${id}`, b),
  deleteContact: (id: string, mode: "keep_history" | "erase") => d(`/workspace/contacts/${id}`, { mode }),
  contactsCsvUrl: "/workspace/contacts/export",
  consents: (email: string) => g<Record<string, Lean>>("/workspace/consents", { email }),
  setConsent: (b: Lean) => u("/workspace/consents", b),

  meetings: (q: Lean) => g<{ items: MeetingRow[]; total: number; page: number; pages: number }>("/workspace/meetings", q),
  saveMeeting: (b: Lean) => p("/workspace/meetings", b),
  meeting: (id: string) => g(`/workspace/meetings/${id}`),
  updateMeeting: (id: string, b: Lean) => pa(`/workspace/meetings/${id}`, b),
  retry: (id: string, op: string) => p(`/workspace/meetings/${id}/retry/${op}`),
  reschedule: (id: string, b: Lean) => p(`/workspace/meetings/${id}/reschedule`, b),
  cancelMeeting: (id: string, b: Lean) => p(`/workspace/meetings/${id}/cancel`, b),
  followUp: (id: string, b: Lean) => p(`/workspace/meetings/${id}/follow-up`, b),
  exportMeetings: () => g<Lean[]>("/workspace/meetings/export"),

  notes: (q: Lean) => g<{ items: Lean[]; total: number; pages: number; folders: string[] }>("/workspace/notes", q),
  createNote: (b: Lean) => p("/workspace/notes", b),
  updateNote: (id: string, b: Lean) => pa(`/workspace/notes/${id}`, b),
  duplicateNote: (id: string) => p(`/workspace/notes/${id}/duplicate`),
  noteToTask: (id: string, b: Lean) => p(`/workspace/notes/${id}/to-task`, b),
  deleteNote: (id: string) => d(`/workspace/notes/${id}`),

  tasks: (q: Lean) => g<{ items: Lean[]; total: number; pages: number }>("/workspace/tasks", q),
  createTask: (b: Lean) => p("/workspace/tasks", b),
  updateTask: (id: string, b: Lean) => pa(`/workspace/tasks/${id}`, b),
  deleteTask: (id: string) => d(`/workspace/tasks/${id}`),

  reminders: (q: Lean) => g<Lean[]>("/workspace/reminders", q),
  createReminder: (b: Lean) => p("/workspace/reminders", b),
  reminderAction: (id: string, action: string, b: Lean = {}) => p(`/workspace/reminders/${id}/${action}`, b),

  templates: (category?: string) => g<{ system: Template[]; mine: Template[] }>("/workspace/templates", category ? { category } : undefined),
  template: (id: string) => g<Template>(`/workspace/templates/${encodeURIComponent(id)}`),
  saveTemplate: (b: Lean) => p<Template>("/workspace/templates", b),
  restoreTemplate: (id: string) => p<Template>(`/workspace/templates/${id}/restore`),
  deleteTemplate: (id: string) => d(`/workspace/templates/${id}`),
  preview: (b: Lean) => p<{ subject: string; html: string; text: string; missing: string[]; unknown: string[]; joinButton: boolean }>("/workspace/templates/preview", b),

  emails: (q: Lean) => g<{ items: EmailRow[]; total: number; pages: number }>("/workspace/emails", q),
  email: (id: string) => g<EmailRow & { html: string; text: string; hasCalendarInvite: boolean }>(`/workspace/emails/${id}`),
  createEmail: (b: Lean) => p("/workspace/emails", b),
  emailAction: (id: string, action: string, b: Lean = {}) => p(`/workspace/emails/${id}/${action}`, b),

  signatures: () => g<Lean[]>("/workspace/signatures"),
  createSignature: (b: Lean) => p("/workspace/signatures", b),
  updateSignature: (id: string, b: Lean) => u(`/workspace/signatures/${id}`, b),
  deleteSignature: (id: string) => d(`/workspace/signatures/${id}`),

  prefs: () => g("/workspace/preferences"),
  savePrefs: (b: Lean) => u("/workspace/preferences", b),

  drafts: () => g<Lean[]>("/workspace/drafts"),
  draft: (id: string) => g(`/workspace/drafts/${id}`),
  saveDraft: (b: Lean) => u<{ id: string; expiresAt: string }>("/workspace/drafts", b),
  deleteDraft: (id: string) => d(`/workspace/drafts/${id}`),
  exportAll: () => g("/workspace/export"),

  recipient: (token: string) => g(`/workspace/public/r/${encodeURIComponent(token)}`),
  recipientConfirm: (token: string) => p(`/workspace/public/r/${encodeURIComponent(token)}`),
};

export const wsAdminApi = {
  overview: () => g("/admin/personal-workspace/overview"),
  config: () => g("/admin/personal-workspace/config"),
  impact: (b: Lean) => p("/admin/personal-workspace/config/impact", b),
  updateConfig: (b: Lean) => u("/admin/personal-workspace/config", b),
  plans: () => g<Lean[]>("/admin/personal-workspace/plans"),
  updatePlan: (plan: string, b: Lean) => u(`/admin/personal-workspace/plans/${plan}`, b),
  users: (q: Lean) => g<{ items: Lean[] }>("/admin/personal-workspace/users", q),
  user: (id: string) => g(`/admin/personal-workspace/users/${id}`),
  setUser: (id: string, b: Lean) => u(`/admin/personal-workspace/users/${id}`, b),
  emails: (q: Lean) => g("/admin/personal-workspace/emails", q),
  emailJob: (id: string, action: string, reason: string) => p(`/admin/personal-workspace/emails/${id}/${action}`, { reason }),
  reminders: () => g("/admin/personal-workspace/reminders"),
  reminderJob: (id: string, action: string, reason: string) => p(`/admin/personal-workspace/reminders/${id}/${action}`, { reason }),
  templates: () => g<Lean[]>("/admin/personal-workspace/templates"),
  previewTemplate: (b: Lean) => p("/admin/personal-workspace/templates/preview", b),
  saveTemplate: (key: string, b: Lean) => u(`/admin/personal-workspace/templates/${key || "new"}`, b),
  lists: () => g<Record<string, ListItem[]>>("/admin/personal-workspace/lists"),
  saveListItem: (list: string, b: Lean) => u(`/admin/personal-workspace/lists/${list}`, b),
  reorderList: (list: string, keys: string[]) => p(`/admin/personal-workspace/lists/${list}/reorder`, { keys }),
  audit: (q: Lean) => g("/admin/personal-workspace/audit", q),
};

/* ---------------------------------------------------------------- helpers */

export const METHOD_LABEL: Record<string, string> = {
  in_person: "In person",
  fockis_meeting: "Online – Fockis Meeting",
  phone: "Phone call",
  external_online: "External online meeting",
  other: "Other",
};

export const VARIABLES: { key: string; label: string; group: string }[] = [
  { key: "contact.firstName", label: "Contact First Name", group: "contact" },
  { key: "contact.fullName", label: "Contact Full Name", group: "contact" },
  { key: "contact.organization", label: "Organization", group: "contact" },
  { key: "contact.title", label: "Title", group: "contact" },
  { key: "meeting.date", label: "Meeting Date", group: "meeting" },
  { key: "meeting.reason", label: "Meeting Reason", group: "meeting" },
  { key: "nextMeeting.date", label: "Next Meeting Date", group: "next" },
  { key: "nextMeeting.time", label: "Next Meeting Time", group: "next" },
  { key: "nextMeeting.link", label: "Meeting Link", group: "next" },
  { key: "sender.signature", label: "My Signature", group: "sender" },
  { key: "sender.fullName", label: "My Name", group: "sender" },
  { key: "contact.lastName", label: "Last Name", group: "contact" },
  { key: "meeting.time", label: "Meeting Time", group: "meeting" },
  { key: "meeting.location", label: "Location", group: "meeting" },
];

export function fmtDate(iso: string | null | undefined, opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", year: "numeric" }) {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, opts);
}
export function fmtTime(iso: string | null | undefined) {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}
export const fmtWhen = (iso: string | null | undefined) => (iso ? `${fmtDate(iso)} ${fmtTime(iso)}` : "");

export function newKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** Local wall-clock "YYYY-MM-DDTHH:mm" in the browser zone → ISO. */
export function localToIso(dateStr: string, timeStr: string): string | null {
  if (!dateStr) return null;
  const d = new Date(`${dateStr}T${timeStr || "09:00"}`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export const browserZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
};
