import api from "../../api/api";
import { API_BASE_URL } from "../../api/api";

export type Visibility = "private" | "unlisted" | "public";
export type ItemKind = "project" | "lab" | "certificate" | "education" | "experience" | "research" | "skill";
export type Lean = Record<string, any>;

export interface OwnerPortfolio {
  id: string;
  username: string;
  profile: Lean;
  photoFileId: string | null;
  templateKey: string;
  customize: { accent: string; font: string; sectionOrder: string[]; hiddenSections: string[]; featuredProjectIds: string[]; showStats: boolean; footerText: string };
  contact: { enabled: boolean; employers: boolean };
  resume: { mode: "none" | "file" | "generated"; fileId?: string | null; visibility: "public" | "private" };
  visibility: Visibility;
  status: "draft" | "published";
  discoverable: boolean;
  searchIndexing: boolean;
  teen: boolean;
  hasUnpublishedChanges: boolean;
  lastSavedAt: string;
  publishedAt: string | null;
  suspended: { at: string; reason: string } | null;
  stats: { projects: number; labs: number; certificates: number; published: number; drafts: number; views: number; skills: number };
  storage: { used: number; limit: number };
}

export interface MeResponse {
  portfolio: OwnerPortfolio | null;
  prefill: { fullName: string; country: string; city: string; photo: string; suggestedUsername: string; teen: boolean };
  enabled: boolean;
  creationEnabled: boolean;
}

export interface Item {
  id: string;
  kind: ItemKind;
  slug: string;
  data: Lean;
  status: "draft" | "in_progress" | "completed" | "archived";
  published: boolean;
  publishedAt: string | null;
  visibility: "public" | "private";
  fileIds: string[];
  order: number;
  updatedAt: string;
}

export interface PFile {
  id: string;
  name: string;
  ext: string;
  mime: string;
  size: number;
  category: string;
  description: string;
  visibility: "public" | "private";
  allowDownload: boolean;
  scanStatus: "pending_scan" | "clean" | "sanitized" | "rejected";
  publicReady: boolean;
  itemId: string | null;
}

export interface PublicView {
  profile: Lean;
  template: string;
  customize: OwnerPortfolio["customize"];
  featured: Lean[];
  projects: Lean[];
  labs: Lean[];
  certificates: Lean[];
  education: Lean[];
  experience: Lean[];
  internships: Lean[];
  research: Lean[];
  skills: Lean[];
  resume: null | { mode: "generated" } | { mode: "file"; file: Lean };
  contact: { enabled: boolean; ownerUserId?: string };
  stats: null | { projects: number; certificates: number; skills: number };
  searchIndexing: boolean;
}

export interface PublicResponse {
  owner: boolean;
  notPublic: boolean;
  visibility: Visibility;
  status: string;
  username: string;
  view: PublicView;
}

const base = API_BASE_URL.replace(/\/+$/, "");

/** Public file link (the API checks it's published and passed the safety check, then redirects). */
export const publicFileUrl = (username: string, fileId: string, download = false) => `${base}/portfolio/public/p/${encodeURIComponent(username)}/files/${fileId}${download ? "?download=1" : ""}`;

export const portfolioApi = {
  me: async (): Promise<MeResponse> => (await api.get("/portfolio/me")).data,
  available: async (u: string): Promise<{ available: boolean; reason: string | null }> => (await api.get("/portfolio/me/username-available", { params: { u } })).data,
  create: async (body: Lean): Promise<MeResponse> => (await api.post("/portfolio/me", body)).data,
  update: async (body: Lean): Promise<MeResponse> => (await api.patch("/portfolio/me", body)).data,
  publish: async (body: Lean): Promise<MeResponse> => (await api.post("/portfolio/me/publish", body)).data,
  unpublish: async (): Promise<MeResponse> => (await api.post("/portfolio/me/unpublish", {})).data,
  visibility: async (body: Lean): Promise<MeResponse> => (await api.post("/portfolio/me/visibility", body)).data,
  preview: async (): Promise<{ username: string; status: string; visibility: Visibility; view: PublicView }> => (await api.get("/portfolio/me/preview")).data,
  analytics: async (days: number) => (await api.get("/portfolio/me/analytics", { params: { days } })).data,
  exportData: async () => (await api.get("/portfolio/me/export")).data,
  remove: async (confirmUsername: string) => (await api.post("/portfolio/me/delete", { confirmUsername })).data,
  items: async (kind: ItemKind, params: Lean = {}): Promise<Item[]> => (await api.get(`/portfolio/me/items/${kind}`, { params })).data,
  createItem: async (kind: ItemKind, body: Lean): Promise<Item> => (await api.post(`/portfolio/me/items/${kind}`, body)).data,
  reorder: async (kind: ItemKind, ids: string[]): Promise<Item[]> => (await api.post(`/portfolio/me/items/${kind}/reorder`, { ids })).data,
  item: async (id: string): Promise<Item> => (await api.get(`/portfolio/me/item/${id}`)).data,
  updateItem: async (id: string, body: Lean): Promise<Item> => (await api.patch(`/portfolio/me/item/${id}`, body)).data,
  deleteItem: async (id: string) => (await api.delete(`/portfolio/me/item/${id}`)).data,
  duplicate: async (id: string): Promise<Item> => (await api.post(`/portfolio/me/item/${id}/duplicate`, {})).data,
  publishItem: async (id: string, confirm = false): Promise<Item> => (await api.post(`/portfolio/me/item/${id}/publish`, { confirm })).data,
  unpublishItem: async (id: string): Promise<Item> => (await api.post(`/portfolio/me/item/${id}/unpublish`, {})).data,
  files: async (params: Lean = {}): Promise<PFile[]> => (await api.get("/portfolio/me/files", { params })).data,
  updateFile: async (id: string, body: Lean): Promise<PFile> => (await api.patch(`/portfolio/me/files/${id}`, body)).data,
  deleteFile: async (id: string) => (await api.delete(`/portfolio/me/files/${id}`)).data,
  fileUrl: async (id: string, download = false): Promise<{ url: string }> => (await api.get(`/portfolio/me/files/${id}/url`, { params: { download: download ? "1" : undefined } })).data,
  /** Upload with progress and cancel. */
  upload: (file: File, meta: Lean, onProgress: (pct: number) => void, signal: AbortSignal): Promise<PFile> => {
    const form = new FormData();
    form.append("file", file);
    for (const [k, v] of Object.entries(meta)) if (v !== undefined && v !== null) form.append(k, String(v));
    // The shared client defaults to JSON and a 15-second timeout: a file needs multipart and more time.
    return api.post("/portfolio/me/files", form, { signal, timeout: 600_000, headers: { "Content-Type": "multipart/form-data" }, onUploadProgress: (e: { loaded: number; total?: number }) => onProgress(e.total ? Math.round((e.loaded / e.total) * 100) : 0) }).then((r: { data: PFile }) => r.data);
  },
  catalog: async (): Promise<{ fields: { key: string; name: string; icon: string }[]; templates: { key: string; name: string; description: string; field: string; accent: string; premium: boolean; isDefault: boolean }[] }> =>
    (await api.get("/portfolio/public/catalog")).data,
  explore: async (params: Lean) => (await api.get("/portfolio/public/explore", { params })).data,
  publicView: async (username: string): Promise<PublicResponse> => (await api.get(`/portfolio/public/p/${encodeURIComponent(username)}`)).data,
  publicProject: async (username: string, slug: string) => (await api.get(`/portfolio/public/p/${encodeURIComponent(username)}/projects/${encodeURIComponent(slug)}`)).data,
  track: (username: string, kind: string) => {
    void api.post(`/portfolio/public/p/${encodeURIComponent(username)}/view`, { kind, referrer: document.referrer }).catch(() => undefined);
  },
  report: async (username: string, reason: string, details: string) => (await api.post(`/portfolio/public/p/${encodeURIComponent(username)}/report`, { reason, details })).data,
  conversations: async (): Promise<Lean[]> => {
    const d = (await api.get("/messages/conversations")).data;
    return Array.isArray(d) ? d : Array.isArray(d?.conversations) ? d.conversations : [];
  },
};

export function errorText(e: unknown, fallback = "Something went wrong. Please try again."): string {
  const m = (e as { response?: { data?: { message?: unknown } } })?.response?.data?.message;
  return Array.isArray(m) ? String(m[0]) : typeof m === "string" && m ? m : fallback;
}
export function errorCode(e: unknown): string {
  return String((e as { response?: { data?: { code?: string } } })?.response?.data?.code ?? "");
}

export const KIND_LABEL: Record<ItemKind, string> = {
  project: "Project",
  lab: "Lab",
  certificate: "Certificate",
  education: "Education",
  experience: "Experience",
  research: "Research",
  skill: "Skill",
};

export function bytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1073741824) return `${(n / 1048576).toFixed(1)} MB`;
  return `${(n / 1073741824).toFixed(2)} GB`;
}
