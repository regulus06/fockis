/**
 * org-home.service.ts — public content for the Fockis Organizations homepage
 * (/organizations) and category discovery (/organizations/discover?category=).
 *
 * Read-only aggregation over the existing records — nothing is copied:
 *   - media:          church_media (organization media library)
 *   - news:           news_articles + news_outlets (Fockis News & Media)
 *   - organizations:  church_organizations (+ main branch for the location)
 *   - events:         events (Fockis events created by organizations)
 *   - live:           church_live_events (+ live_streams / church_live_views for viewers)
 *   - announcements:  church_announcements
 *
 * Every section has its own eligibility rules (publication, visibility,
 * distribution, organization status) enforced here, on the server. Each
 * section is loaded independently: one failing section never breaks the others.
 */

import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';

import { ChurchMedia, ChurchMediaDocument, ChurchMediaType, ChurchMediaVisibility } from '../media/schemas/church-media.schema';
import { Organization } from '../organizations/schemas/organization.schema';
import { Branch } from '../branches/schemas/branch.schema';
import { LiveEvent, LiveEventState, LiveEventVisibility, LiveSourceType } from '../live/schemas/live-event.schema';
import { OrgLiveView } from '../live/schemas/live-view.schema';
import { Announcement, AnnouncementAudience } from '../communication/schemas/announcement.schema';
import { OrganizationFollow } from '../followers/organization-follow.schema';
import { Event } from '../../events/schemas/event.schema';
import { NEWS_MODEL } from '../../news/news.schemas';
import { ORG_CATEGORIES, ORG_CATEGORY_LABEL, OrgCategory, categoryOfType, isOrgCategory } from './org-categories';

type Lean = Record<string, any>;
type M = Model<any>;

const ACTIVE_VIEWER_MS = 90_000;
const MEDIA_FILTERS = ['for_you', 'latest', 'video', 'photo', 'audio', 'document'] as const;
export type MediaFilter = (typeof MEDIA_FILTERS)[number];
const PAGE_SIZE = 12;

const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);
const isOid = (v: unknown) => typeof v === 'string' && /^[a-f0-9]{24}$/i.test(v);
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const clip = (s: unknown, n: number) => {
  const t = String(s ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
};

/** Only http(s) or site-relative links leave the server. */
const safeLink = (u: unknown): string => {
  const s = String(u ?? '').trim();
  if (!s) return '';
  if (s.startsWith('/') && !s.startsWith('//')) return s;
  return /^https?:\/\//i.test(s) ? s : '';
};

export interface OrgPublic {
  id: string;
  name: string;
  handle: string;
  logoUrl: string;
  type: string;
  category: OrgCategory;
}

@Injectable()
export class OrgHomeService {
  private readonly log = new Logger(OrgHomeService.name);

  constructor(
    @InjectModel(Organization.name) private readonly orgs: M,
    @InjectModel(Branch.name) private readonly branches: M,
    @InjectModel(ChurchMedia.name) private readonly media: Model<ChurchMediaDocument>,
    @InjectModel(NEWS_MODEL.article) private readonly articles: M,
    @InjectModel(NEWS_MODEL.outlet) private readonly outlets: M,
    @InjectModel(Event.name) private readonly events: M,
    @InjectModel(LiveEvent.name) private readonly lives: M,
    @InjectModel(OrgLiveView.name) private readonly liveViews: M,
    @InjectModel(Announcement.name) private readonly announcements: M,
    @InjectModel(OrganizationFollow.name) private readonly follows: M,
  ) {}

  /* ==========================================================================
   * Shared helpers
   * ======================================================================== */

  category(raw: unknown): OrgCategory | null {
    if (raw === undefined || raw === null || raw === '' || raw === 'all') return null;
    if (!isOrgCategory(raw)) throw new BadRequestException('Unknown category.');
    return raw;
  }

  private orgCard(o: Lean): OrgPublic {
    return {
      id: String(o._id),
      name: o.name,
      handle: o.handle || '',
      logoUrl: safeLink(o.logoUrl),
      type: o.organizationType || '',
      category: categoryOfType(o.organizationType),
    };
  }

  /**
   * Active organizations (optionally of one category). `discoverable` limits
   * to organizations listed in Discover; content sections only need "active".
   */
  private async activeOrgs(category: OrgCategory | null, discoverable = false): Promise<Map<string, Lean>> {
    const q: Lean = { status: 'active' };
    if (discoverable) q['settings.isDiscoverable'] = { $ne: false };
    const rows = (await this.orgs
      .find(q)
      .select('name handle logoUrl organizationType description settings createdAt')
      .lean()
      .exec()) as Lean[];
    const out = new Map<string, Lean>();
    rows.forEach((o) => {
      if (!category || categoryOfType(o.organizationType) === category) out.set(String(o._id), o);
    });
    return out;
  }

  private oids(map: Map<string, Lean>) {
    return [...map.keys()].map((k) => new Types.ObjectId(k));
  }

  /** Runs one homepage section; a failure is reported for that section only. */
  private async section<T>(name: string, run: () => Promise<T>): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
    try {
      return { ok: true, data: await run() };
    } catch (e) {
      this.log.warn(`Organizations homepage section "${name}" failed: ${(e as Error).message}`);
      return { ok: false, error: 'This section could not be loaded.' };
    }
  }

  /* ==========================================================================
   * Homepage (one request)
   * ======================================================================== */

  async home(rawCategory: unknown, userId: string | null) {
    const category = this.category(rawCategory);
    const active = await this.activeOrgs(category);
    const [featuredMedia, media, news, organizations, events, live, announcements] = await Promise.all([
      this.section('featuredMedia', () => this.featuredMedia(active, category, 9)),
      this.section('media', () => this.mediaPage(active, category, { filter: 'for_you' }, userId)),
      this.section('news', () => this.news(category, 5)),
      this.section('organizations', () => this.organizations({ category: category ?? undefined }, userId, 10)),
      this.section('events', () => this.upcomingEvents(active, category, 4)),
      this.section('live', () => this.liveNow(active, 3)),
      this.section('announcements', () => this.publicAnnouncements(active, 4)),
    ]);
    return {
      category: category ? { id: category, label: ORG_CATEGORY_LABEL[category] } : null,
      categories: ORG_CATEGORIES.map((id) => ({ id, label: ORG_CATEGORY_LABEL[id] })),
      featuredMedia,
      media,
      news,
      organizations,
      events,
      live,
      announcements,
      generatedAt: new Date().toISOString(),
    };
  }

  /* ==========================================================================
   * Media
   * ======================================================================== */

  /**
   * Public, published, processed media whose organization opted in:
   * homepage → showOnOrganizationsHome; a category page → showOnCategoryDiscovery.
   */
  private mediaBase(active: Map<string, Lean>, category: OrgCategory | null): Lean {
    return {
      organizationId: { $in: this.oids(active) },
      visibility: ChurchMediaVisibility.Public,
      publishedAt: { $ne: null, $lte: new Date() },
      processingStatus: { $nin: ['pending', 'processing', 'failed'] },
      ...(category ? { showOnCategoryDiscovery: true } : { showOnOrganizationsHome: true }),
    };
  }

  private mediaCard(m: Lean, orgs: Map<string, Lean>) {
    const o = orgs.get(String(m.organizationId));
    const type = String(m.mediaType);
    return {
      id: String(m._id),
      title: m.title,
      description: clip(m.description, 180),
      mediaType: type,
      category: m.category || '',
      thumbnailUrl: safeLink(m.thumbnailUrl) || (type === ChurchMediaType.Photo ? safeLink(m.fileUrl) : ''),
      durationSeconds: type === ChurchMediaType.Video || type === ChurchMediaType.Audio ? m.durationSeconds ?? null : null,
      publishedAt: iso(m.publishedAt),
      publisher: o ? this.orgCard(o) : null,
    };
  }

  async featuredMedia(active: Map<string, Lean>, category: OrgCategory | null, limit: number) {
    const rows = (await this.media
      .find({ ...this.mediaBase(active, category), allowFeaturedPlacement: true })
      .sort({ featured: -1, publishedAt: -1 })
      .limit(limit)
      .lean()
      .exec()) as Lean[];
    return rows.map((m) => this.mediaCard(m, active));
  }

  async mediaPage(
    active: Map<string, Lean>,
    category: OrgCategory | null,
    opts: { filter?: string; q?: string; page?: number; organizationId?: string },
    userId: string | null,
  ) {
    const filter: MediaFilter = (MEDIA_FILTERS as readonly string[]).includes(String(opts.filter)) ? (opts.filter as MediaFilter) : 'latest';
    const page = Math.min(Math.max(1, Math.floor(Number(opts.page) || 1)), 200);
    const q: Lean = this.mediaBase(active, category);
    if (filter === 'video' || filter === 'photo' || filter === 'audio' || filter === 'document') q.mediaType = filter;
    if (opts.q && String(opts.q).trim()) q.title = new RegExp(escapeRe(String(opts.q).trim().slice(0, 80)), 'i');
    if (opts.organizationId) {
      if (!isOid(opts.organizationId) || !active.has(opts.organizationId)) return { items: [], page, hasMore: false, filter };
      q.organizationId = new Types.ObjectId(opts.organizationId);
    }

    // "For you": newest media of the organizations the visitor follows first, then everything newest first.
    let followed: Types.ObjectId[] = [];
    if (filter === 'for_you' && userId && isOid(userId)) {
      const f = (await this.follows.find({ userId: new Types.ObjectId(userId) }).select('organizationId').lean().exec()) as Lean[];
      followed = f.map((r) => r.organizationId).filter((id) => active.has(String(id)));
    }

    const skip = (page - 1) * PAGE_SIZE;
    let rows: Lean[];
    if (followed.length && page === 1) {
      const mine = (await this.media
        .find({ ...q, organizationId: { $in: followed } })
        .sort({ publishedAt: -1 })
        .limit(4)
        .lean()
        .exec()) as Lean[];
      const seen = new Set(mine.map((m) => String(m._id)));
      const rest = (await this.media.find(q).sort({ publishedAt: -1 }).limit(PAGE_SIZE + 1).lean().exec()) as Lean[];
      rows = [...mine, ...rest.filter((m) => !seen.has(String(m._id)))].slice(0, PAGE_SIZE + 1);
    } else {
      rows = (await this.media.find(q).sort({ publishedAt: -1 }).skip(skip).limit(PAGE_SIZE + 1).lean().exec()) as Lean[];
    }
    return {
      filter,
      page,
      hasMore: rows.length > PAGE_SIZE,
      items: rows.slice(0, PAGE_SIZE).map((m) => this.mediaCard(m, active)),
    };
  }

  async mediaList(query: Record<string, unknown>, userId: string | null) {
    const category = this.category(query.category);
    const active = await this.activeOrgs(category);
    return this.mediaPage(
      active,
      category,
      { filter: String(query.filter ?? ''), q: String(query.q ?? ''), page: Number(query.page), organizationId: query.organizationId ? String(query.organizationId) : undefined },
      userId,
    );
  }

  /**
   * One media item for the public viewer. Same rules as the lists (public,
   * published, processed, active organization, distributed to Organizations).
   */
  async mediaDetail(id: string) {
    if (!isOid(id)) throw new NotFoundException('This media is no longer available.');
    const m = (await this.media.findOne({ _id: new Types.ObjectId(id) }).lean().exec()) as Lean | null;
    const gone = new NotFoundException('This media is no longer available.');
    if (!m) throw gone;
    const now = Date.now();
    if (
      m.visibility !== ChurchMediaVisibility.Public ||
      !m.publishedAt ||
      new Date(m.publishedAt).getTime() > now ||
      ['pending', 'processing', 'failed'].includes(String(m.processingStatus)) ||
      !(m.showOnOrganizationsHome || m.showOnCategoryDiscovery)
    )
      throw gone;
    const org = (await this.orgs
      .findOne({ _id: m.organizationId, status: 'active' })
      .select('name handle logoUrl organizationType')
      .lean()
      .exec()) as Lean | null;
    if (!org) throw gone;
    const orgs = new Map([[String(org._id), org]]);
    const related = (await this.media
      .find({
        _id: { $ne: m._id },
        organizationId: m.organizationId,
        visibility: ChurchMediaVisibility.Public,
        publishedAt: { $ne: null, $lte: new Date() },
        processingStatus: { $nin: ['pending', 'processing', 'failed'] },
        $or: [{ showOnOrganizationsHome: true }, { showOnCategoryDiscovery: true }],
      })
      .sort({ publishedAt: -1 })
      .limit(6)
      .lean()
      .exec()) as Lean[];
    return {
      ...this.mediaCard(m, orgs),
      description: String(m.description ?? ''),
      fileUrl: safeLink(m.fileUrl),
      mimeType: m.mimeType || '',
      speaker: m.speaker || '',
      tags: Array.isArray(m.tags) ? m.tags.slice(0, 20) : [],
      related: related.map((r) => this.mediaCard(r, orgs)),
    };
  }

  /* ==========================================================================
   * News (Fockis News & Media articles the publisher distributed to Organizations)
   * ======================================================================== */

  async news(category: OrgCategory | null, limit: number) {
    const now = new Date();
    const blocked = (await this.outlets
      .find({ $or: [{ status: { $ne: 'active' } }, { deletedAt: { $ne: null } }] })
      .select('_id')
      .lean()
      .exec()) as Lean[];
    const q: Lean = {
      deletedAt: null,
      status: 'published',
      publishedAt: { $ne: null, $lte: now },
      'distribution.organizations': true,
    };
    if (blocked.length) q.outletId = { $nin: blocked.map((b) => b._id) };
    if (category) q['distribution.organizationCategories'] = category;
    const rows = (await this.articles
      .find(q)
      .sort({ 'distribution.allowFeatured': -1, publishedAt: -1 })
      .limit(limit)
      .lean()
      .exec()) as Lean[];
    const ids = [...new Set(rows.map((a) => String(a.outletId)))].map((x) => new Types.ObjectId(x));
    const outlets = ids.length
      ? ((await this.outlets.find({ _id: { $in: ids } }).select('slug name logoUrl verified').lean().exec()) as Lean[])
      : [];
    const byId = new Map(outlets.map((o) => [String(o._id), o]));
    return rows
      .filter((a) => byId.has(String(a.outletId)))
      .map((a) => {
        const o = byId.get(String(a.outletId))!;
        return {
          id: String(a._id),
          slug: a.slug,
          headline: a.headline,
          excerpt: clip(a.excerpt || a.subtitle, 200),
          imageUrl: safeLink(a.featuredImage?.url),
          category: a.category || '',
          publishedAt: iso(a.publishedAt),
          views: Number(a.views ?? 0),
          readingMinutes: Number(a.readingMinutes ?? 1),
          featured: Boolean(a.distribution?.allowFeatured),
          url: `/news/${o.slug}/${a.slug}`,
          outlet: { id: String(o._id), slug: o.slug, name: o.name, logoUrl: safeLink(o.logoUrl), verified: Boolean(o.verified) },
        };
      });
  }

  /* ==========================================================================
   * Organizations directory
   * ======================================================================== */

  async organizations(query: { category?: string; q?: string; location?: string; type?: string; page?: number }, userId: string | null, limit = 12) {
    const category = this.category(query.category);
    const map = await this.activeOrgs(category, true);
    let list = [...map.values()];
    const text = String(query.q ?? '').trim().slice(0, 80).toLowerCase();
    if (query.type) list = list.filter((o) => o.organizationType === query.type);

    // Main location (city, country) from the organization's branches.
    const ids = list.map((o) => o._id);
    const branchRows = ids.length
      ? ((await this.branches
          .find({ organizationId: { $in: ids } })
          .select('organizationId isMainLocation address.city address.country')
          .lean()
          .exec()) as Lean[])
      : [];
    const where = new Map<string, { city: string; country: string }>();
    branchRows
      .sort((a, b) => Number(Boolean(b.isMainLocation)) - Number(Boolean(a.isMainLocation)))
      .forEach((b) => {
        const k = String(b.organizationId);
        if (!where.has(k) && (b.address?.city || b.address?.country)) where.set(k, { city: b.address?.city || '', country: b.address?.country || '' });
      });

    const loc = String(query.location ?? '').trim().toLowerCase();
    if (loc) list = list.filter((o) => {
      const w = where.get(String(o._id));
      return Boolean(w && `${w.city} ${w.country}`.toLowerCase().includes(loc));
    });
    if (text)
      list = list.filter((o) => {
        const w = where.get(String(o._id));
        const label = ORG_CATEGORY_LABEL[categoryOfType(o.organizationType)];
        return `${o.name} ${o.handle ?? ''} ${o.organizationType ?? ''} ${label} ${w?.city ?? ''} ${w?.country ?? ''}`.toLowerCase().includes(text);
      });

    list.sort((a, b) => new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime());
    const page = Math.min(Math.max(1, Math.floor(Number(query.page) || 1)), 500);
    const slice = list.slice((page - 1) * limit, page * limit);

    let following = new Set<string>();
    if (userId && isOid(userId) && slice.length) {
      const f = (await this.follows
        .find({ userId: new Types.ObjectId(userId), organizationId: { $in: slice.map((o) => o._id) } })
        .select('organizationId')
        .lean()
        .exec()) as Lean[];
      following = new Set(f.map((r) => String(r.organizationId)));
    }
    return {
      total: list.length,
      page,
      hasMore: page * limit < list.length,
      signedIn: Boolean(userId),
      items: slice.map((o) => ({
        ...this.orgCard(o),
        description: clip(o.description, 140),
        location: where.get(String(o._id)) ?? null,
        following: following.has(String(o._id)),
      })),
    };
  }

  /* ==========================================================================
   * Events
   * ======================================================================== */

  async upcomingEvents(active: Map<string, Lean>, category: OrgCategory | null, limit: number) {
    const now = new Date();
    const rows = (await this.events
      .find({
        organizationId: { $in: this.oids(active) },
        visibility: { $in: ['public', null] },
        isDraft: { $ne: true },
        isArchived: { $ne: true },
        isCancelled: { $ne: true },
        isPostponed: { $ne: true },
        endDate: { $gte: now },
        $or: [{ publishAt: null }, { publishAt: { $lte: now } }],
      })
      .select('title startDate endDate timeZone isOnline locationName city country coverImageUrl organizationId registration.mode registration.isFree category')
      .sort({ startDate: 1 })
      .limit(limit)
      .lean()
      .exec()) as Lean[];
    return rows.map((e) => {
      const o = active.get(String(e.organizationId));
      const reg = e.registration;
      return {
        id: String(e._id),
        title: e.title,
        startDate: iso(e.startDate),
        endDate: iso(e.endDate),
        timeZone: e.timeZone || 'UTC',
        isOnline: Boolean(e.isOnline),
        location: e.isOnline ? '' : [e.locationName, e.city, e.country].filter(Boolean).join(', '),
        coverImageUrl: safeLink(e.coverImageUrl),
        category: o ? ORG_CATEGORY_LABEL[categoryOfType(o.organizationType)] : '',
        registration: reg && reg.mode && reg.mode !== 'none' ? (reg.isFree === false ? 'paid' : 'free') : null,
        organization: o ? this.orgCard(o) : null,
      };
    }).filter((e) => !category || e.organization);
  }

  /* ==========================================================================
   * Live now
   * ======================================================================== */

  async liveNow(active: Map<string, Lean>, limit: number) {
    const rows = (await this.lives
      .find({
        organizationId: { $in: this.oids(active) },
        state: LiveEventState.Live,
        visibility: LiveEventVisibility.Public,
        isArchived: { $ne: true },
        'settings.showOnPublicPage': { $ne: false },
      })
      .select('title organizationId posterUrl coverUrl actualStart sourceType liveStreamId')
      .sort({ actualStart: -1 })
      .limit(limit)
      .lean()
      .exec()) as Lean[];
    const viewers = await this.viewers(rows);
    return rows.map((l) => {
      const o = active.get(String(l.organizationId));
      return {
        id: String(l._id),
        title: l.title,
        thumbnailUrl: safeLink(l.posterUrl) || safeLink(l.coverUrl),
        startedAt: iso(l.actualStart),
        viewers: viewers.has(String(l._id)) ? viewers.get(String(l._id))! : null,
        organization: o ? this.orgCard(o) : null,
        url: `/organizations/${String(l.organizationId)}/live/${String(l._id)}`,
      };
    });
  }

  /** Same counting as the live module: Fockis Live socket count, otherwise active viewer sessions. */
  private async viewers(rows: Lean[]) {
    const out = new Map<string, number>();
    if (!rows.length) return out;
    const streamIds = rows.filter((r) => r.sourceType === LiveSourceType.FockisLive && r.liveStreamId).map((r) => r.liveStreamId);
    if (streamIds.length) {
      const coll = this.lives.db?.collection?.('live_streams');
      if (coll) {
        const streams = await coll.find({ _id: { $in: streamIds } }, { projection: { viewerCount: 1 } }).toArray();
        const by = new Map(streams.map((s: Lean) => [String(s._id), Number(s.viewerCount ?? 0)]));
        rows.forEach((r) => r.liveStreamId && by.has(String(r.liveStreamId)) && out.set(String(r._id), by.get(String(r.liveStreamId))!));
      }
    }
    const others = rows.filter((r) => !out.has(String(r._id)));
    const since = new Date(Date.now() - ACTIVE_VIEWER_MS);
    for (const r of others) {
      out.set(String(r._id), await this.liveViews.countDocuments({ liveEventId: r._id, leftAt: null, isReplay: { $ne: true }, lastSeenAt: { $gte: since } }).exec());
    }
    return out;
  }

  /* ==========================================================================
   * Announcements
   * ======================================================================== */

  async publicAnnouncements(active: Map<string, Lean>, limit: number) {
    const rows = (await this.announcements
      .find({
        organizationId: { $in: this.oids(active) },
        audience: AnnouncementAudience.Everyone,
        departmentId: null,
        groupId: null,
      })
      .select('title body organizationId pinned publishedAt')
      .sort({ publishedAt: -1 })
      .limit(limit)
      .lean()
      .exec()) as Lean[];
    return rows.map((a) => {
      const o = active.get(String(a.organizationId));
      return {
        id: String(a._id),
        title: a.title,
        preview: clip(a.body, 160),
        publishedAt: iso(a.publishedAt),
        organization: o ? this.orgCard(o) : null,
        url: `/organizations/${String(a.organizationId)}#announcements`,
      };
    });
  }
}
