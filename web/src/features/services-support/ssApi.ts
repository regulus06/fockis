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
export interface SubmitResult {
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

export const ssApi = {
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
};

/* ------------------------------------------------------------------ admin */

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
  staffUnread: boolean;
}

const A = "/admin/services-support";
export const ssAdminApi = {
  me: async () => (await api.get<{ permissions: Record<string, boolean>; helpContent: boolean }>(`${A}/me`)).data,
  overview: async (q: Cfg = {}) => (await api.get<Cfg>(`${A}/overview`, { params: q })).data,
  cases: async (q: Cfg) => (await api.get<{ page: number; pageSize: number; total: number; items: CaseRow[]; staff: { id: string; name: string }[] }>(`${A}/cases`, { params: q })).data,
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
  catalog: async () => (await api.get<{ items: Cfg[]; icons: string[] }>(`${A}/services`)).data,
  saveService: async (id: string | null, data: Cfg) => (id ? (await api.patch<Cfg>(`${A}/services/${id}`, data)).data : (await api.post<Cfg>(`${A}/services`, data)).data),
  reorderServices: async (ids: string[]) => (await api.post<Cfg>(`${A}/services/reorder`, { ids })).data,
};

export function errText(e: unknown, fallback: string): string {
  const r = (e as { response?: { data?: { message?: string | string[] } } })?.response?.data?.message;
  return Array.isArray(r) ? r.join(" ") : typeof r === "string" ? r : fallback;
}

export const KIND_LABEL: Record<CaseKind, string> = { service_request: "Service request", ticket: "Support ticket", consultation: "Consultation", contact: "Contact inquiry" };
