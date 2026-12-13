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
  showOnProfile: boolean;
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
  visibility: "public" | "unlisted" | "private";
  discoverable: boolean;
  listed: boolean;
  pendingReview: boolean;
  views: number;
  suspended: { at: string; reason: string } | null;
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
  /** Real view counts per project id. */
  views?: Record<string, number>;
}

/** A published project as shown on discovery cards (built by the API from the published copy). */
export interface ProjectCardData {
  id: string;
  slug: string;
  kind?: string;
  username: string;
  title: string;
  summary: string;
  difficulty: "" | "beginner" | "intermediate" | "advanced" | "expert";
  fieldKey: string;
  type: string;
  tools: string[];
  cover: { id: string } | null;
  creator: { name: string; photo: { id: string } | null; accountPhoto: string; audience?: string; school?: string };
  publishedAt: string | null;
  updatedAt?: string | null;
  views?: number;
  featured?: boolean;
}

export interface PortfolioCardData {
  username: string;
  fullName: string;
  title: string;
  field: string;
  accountType?: string;
  school?: string;
  bio?: string;
  location?: string;
  photo: { id: string } | null;
  accountPhoto: string;
  skills: string[];
  projects: number;
  featured?: boolean;
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface Exposure {
  eligible: boolean;
  listed: boolean;
  pendingReview: boolean;
  onPortfolio: boolean;
  reasons: string[];
}

export type Catalog = {
  home?: { order: string[]; hidden: string[]; projectsCount: number; portfoliosCount: number; defaultSort: string };
  difficulty?: string[];
  fields: { key: string; name: string; icon: string }[];
  templates: { key: string; name: string; description: string; field: string; accent: string; premium: boolean; isDefault: boolean }[];
};

/** Tells other open Fockis tabs that public results changed (they refetch). */
export function announceDiscoveryChange() {
  try {
    localStorage.setItem("pf-discovery-changed", String(Date.now()));
  } catch {
    /* storage unavailable */
  }
}

const base = API_BASE_URL.replace(/\/+$/, "");

/** Public file link (the API checks it's published and passed the safety check, then redirects). */
export const publicFileUrl = (username: string, fileId: string, download = false) => `${base}/portfolio/public/p/${encodeURIComponent(username)}/files/${fileId}${download ? "?download=1" : ""}`;

export const portfolioApi = {
  me: async (): Promise<MeResponse> => (await api.get("/portfolio/me")).data,
  available: async (u: string): Promise<{ available: boolean; reason: string | null }> => (await api.get("/portfolio/me/username-available", { params: { u } })).data,
  create: async (body: Lean): Promise<MeResponse> => (await api.post("/portfolio/me", body)).data,
  update: async (body: Lean): Promise<MeResponse> => (await api.patch("/portfolio/me", body)).data,
  publish: async (body: Lean): Promise<MeResponse> => {
    const data = (await api.post("/portfolio/me/publish", body)).data;
    announceDiscoveryChange();
    return data;
  },
  unpublish: async (): Promise<MeResponse> => {
    const data = (await api.post("/portfolio/me/unpublish", {})).data;
    announceDiscoveryChange();
    return data;
  },
  visibility: async (body: Lean): Promise<MeResponse> => {
    const data = (await api.post("/portfolio/me/visibility", body)).data;
    announceDiscoveryChange();
    return data;
  },
  preview: async (): Promise<{ username: string; status: string; visibility: Visibility; view: PublicView }> => (await api.get("/portfolio/me/preview")).data,
  analytics: async (days: number) => (await api.get("/portfolio/me/analytics", { params: { days } })).data,
  exportData: async () => (await api.get("/portfolio/me/export")).data,
  remove: async (confirmUsername: string) => (await api.post("/portfolio/me/delete", { confirmUsername })).data,
  items: async (kind: ItemKind, params: Lean = {}): Promise<Item[]> => (await api.get(`/portfolio/me/items/${kind}`, { params })).data,
  createItem: async (kind: ItemKind, body: Lean): Promise<Item> => (await api.post(`/portfolio/me/items/${kind}`, body)).data,
  reorder: async (kind: ItemKind, ids: string[]): Promise<Item[]> => (await api.post(`/portfolio/me/items/${kind}/reorder`, { ids })).data,
  item: async (id: string): Promise<Item> => (await api.get(`/portfolio/me/item/${id}`)).data,
  updateItem: async (id: string, body: Lean): Promise<Item> => (await api.patch(`/portfolio/me/item/${id}`, body)).data,
  deleteItem: async (id: string) => {
    const data = (await api.delete(`/portfolio/me/item/${id}`)).data;
    announceDiscoveryChange();
    return data;
  },
  duplicate: async (id: string): Promise<Item> => (await api.post(`/portfolio/me/item/${id}/duplicate`, {})).data,
  publishItem: async (id: string, confirm = false, extra: Lean = {}): Promise<Item & { exposure?: Exposure; username?: string }> => {
    const data = (await api.post(`/portfolio/me/item/${id}/publish`, { confirm, ...extra })).data;
    announceDiscoveryChange();
    return data;
  },
  exposure: async (id: string): Promise<{ now: Exposure; ifPublished: Exposure; username: string; portfolio: { status: string; visibility: Visibility; discoverable: boolean; teen: boolean } }> =>
    (await api.get(`/portfolio/me/item/${id}/exposure`)).data,
  unpublishItem: async (id: string): Promise<Item> => {
    const data = (await api.post(`/portfolio/me/item/${id}/unpublish`, {})).data;
    announceDiscoveryChange();
    return data;
  },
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
  catalog: async (): Promise<Catalog> => (await api.get("/portfolio/public/catalog")).data,
  explore: async (params: Lean): Promise<Paged<PortfolioCardData>> => (await api.get("/portfolio/public/explore", { params })).data,
  projects: async (params: Lean, signal?: AbortSignal): Promise<Paged<ProjectCardData>> => (await api.get("/portfolio/public/projects", { params, signal })).data,
  portfolios: async (params: Lean, signal?: AbortSignal): Promise<Paged<PortfolioCardData>> => (await api.get("/portfolio/public/portfolios", { params, signal })).data,
  facets: async (): Promise<{ fields: Record<string, number>; difficulty: Record<string, number>; types: Record<string, number>; portfolios: Record<string, number>; tools: { name: string; count: number }[] }> =>
    (await api.get("/portfolio/public/facets")).data,
  changes: async (): Promise<{ version: string }> => (await api.get("/portfolio/public/changes")).data,
  byUser: async (userId: string): Promise<{ portfolio: (PortfolioCardData & { projectCards: ProjectCardData[] }) | null }> => (await api.get(`/portfolio/public/by-user/${encodeURIComponent(userId)}`)).data,
  saved: async (): Promise<{ items: ProjectCardData[] }> => (await api.get("/portfolio/saved")).data,
  save: async (id: string, on: boolean) => (on ? await api.post(`/portfolio/saved/${id}`, {}) : await api.delete(`/portfolio/saved/${id}`)).data,
  publicView: async (username: string): Promise<PublicResponse> => (await api.get(`/portfolio/public/p/${encodeURIComponent(username)}`)).data,
  publicProject: async (username: string, slug: string) => (await api.get(`/portfolio/public/p/${encodeURIComponent(username)}/projects/${encodeURIComponent(slug)}`)).data,
  track: (username: string, kind: string) => {
    void api.post(`/portfolio/public/p/${encodeURIComponent(username)}/view`, { kind, referrer: document.referrer }).catch(() => undefined);
  },
  report: async (username: string, reason: string, details: string, projectSlug?: string) => (await api.post(`/portfolio/public/p/${encodeURIComponent(username)}/report`, { reason, details, projectSlug })).data,
  trackProject: (username: string, slug: string) => {
    void api.post(`/portfolio/public/p/${encodeURIComponent(username)}/view`, { kind: "project", slug, referrer: document.referrer }).catch(() => undefined);
  },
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
