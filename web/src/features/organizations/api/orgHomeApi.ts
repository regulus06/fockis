/**
 * orgHomeApi.ts — the public Fockis Organizations homepage endpoints
 * (GET /church/org-home…). Works signed out; signed in it also returns
 * follow state and the "For you" media order.
 */

import { churchRequest, getAuthToken } from "./organizationApi";

export type SectionResult<T> = { ok: true; data: T } | { ok: false; error: string };

export interface OrgRef {
  id: string;
  name: string;
  handle: string;
  logoUrl: string;
  type: string;
  category: string;
}

export interface HomeMedia {
  id: string;
  title: string;
  description: string;
  mediaType: "photo" | "video" | "audio" | "document" | string;
  category: string;
  thumbnailUrl: string;
  durationSeconds: number | null;
  publishedAt: string | null;
  publisher: OrgRef | null;
}

export interface MediaPage {
  filter: string;
  page: number;
  hasMore: boolean;
  items: HomeMedia[];
}

export interface MediaDetail extends HomeMedia {
  fileUrl: string;
  mimeType: string;
  speaker: string;
  tags: string[];
  related: HomeMedia[];
}

export interface HomeNews {
  id: string;
  slug: string;
  headline: string;
  excerpt: string;
  imageUrl: string;
  category: string;
  publishedAt: string | null;
  views: number;
  readingMinutes: number;
  featured: boolean;
  url: string;
  outlet: { id: string; slug: string; name: string; logoUrl: string; verified: boolean };
}

export interface HomeOrg extends OrgRef {
  description: string;
  location: { city: string; country: string } | null;
  following: boolean;
}

export interface OrgDirectory {
  total: number;
  page: number;
  hasMore: boolean;
  signedIn: boolean;
  items: HomeOrg[];
}

export interface HomeEvent {
  id: string;
  title: string;
  startDate: string | null;
  endDate: string | null;
  timeZone: string;
  isOnline: boolean;
  location: string;
  coverImageUrl: string;
  category: string;
  registration: "free" | "paid" | null;
  organization: OrgRef | null;
}

export interface HomeLive {
  id: string;
  title: string;
  thumbnailUrl: string;
  startedAt: string | null;
  viewers: number | null;
  organization: OrgRef | null;
  url: string;
}

export interface HomeAnnouncement {
  id: string;
  title: string;
  preview: string;
  publishedAt: string | null;
  organization: OrgRef | null;
  url: string;
}

export interface OrgHomeResponse {
  category: { id: string; label: string } | null;
  categories: { id: string; label: string }[];
  featuredMedia: SectionResult<HomeMedia[]>;
  media: SectionResult<MediaPage>;
  news: SectionResult<HomeNews[]>;
  organizations: SectionResult<OrgDirectory>;
  events: SectionResult<HomeEvent[]>;
  live: SectionResult<HomeLive[]>;
  announcements: SectionResult<HomeAnnouncement[]>;
  generatedAt: string;
}

const anon = () => !getAuthToken();

export function getOrgHome(category: string | null, signal?: AbortSignal): Promise<OrgHomeResponse> {
  return churchRequest<OrgHomeResponse>("/org-home", { query: { category: category || undefined }, signal, anonymous: anon() });
}

export function getOrgHomeMedia(
  q: { filter?: string; q?: string; page?: number; category?: string | null; organizationId?: string },
  signal?: AbortSignal,
): Promise<MediaPage> {
  return churchRequest<MediaPage>("/org-home/media", {
    query: { filter: q.filter, q: q.q || undefined, page: q.page, category: q.category || undefined, organizationId: q.organizationId },
    signal,
    anonymous: anon(),
  });
}

export function getOrgHomeMediaItem(id: string, signal?: AbortSignal): Promise<MediaDetail> {
  return churchRequest<MediaDetail>(`/org-home/media/${encodeURIComponent(id)}`, { signal, anonymous: true });
}

export function searchOrgDirectory(
  q: { q?: string; category?: string | null; location?: string; page?: number },
  signal?: AbortSignal,
): Promise<OrgDirectory> {
  return churchRequest<OrgDirectory>("/org-home/organizations", {
    query: { q: q.q || undefined, category: q.category || undefined, location: q.location || undefined, page: q.page },
    signal,
    anonymous: anon(),
  });
}
