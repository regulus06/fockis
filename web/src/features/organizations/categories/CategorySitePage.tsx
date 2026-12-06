/**
 * CategorySitePage.tsx — loads a real organization's website data and renders
 * CategoryWebsite. Used by OrganizationPage for every non-faith organization.
 *
 * Data: category records (/category-items: only published, public — or
 * members-only for members — records of enabled tools, enforced by the API),
 * events and announcements (already loaded by OrganizationPage), public media
 * (/org-home/media?organizationId=), giving availability (/giving info).
 * Requests go to the existing Requests inbox (/requests/submit).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import { getOrgHomeMedia } from "../api/orgHomeApi";
import type { PublicAnnouncement } from "../api/dashboardApi";
import { givingApi, type GivingInfo } from "../giving/givingApi";
import GiveDialog from "../giving/GiveDialog";
import { requestsApi } from "../requests/requestsApi";
import type { Organization } from "../types/organization.types";
import type { FockisEvent } from "../../events/types/event.types";
import { CATEGORY_COLORS, categoryDef, categoryItemsApi, initialsOf, orgCategory, orgFeatures, type OrgItem } from "./categoryConfig";
import CategoryWebsite, { type SiteActions, type SiteData, type SiteMedia } from "./CategoryWebsite";

type Org = Organization & { bannerUrl?: string | null; category?: string | null; profile?: Record<string, unknown> | null; features?: string[] | null };

export default function CategorySitePage({ org, signedIn, events, announcements }: { org: Org; signedIn: boolean; events: FockisEvent[]; announcements: PublicAnnouncement[] }): React.JSX.Element {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const category = orgCategory(org);
  const features = useMemo(() => orgFeatures(org), [org]);
  const [items, setItems] = useState<OrgItem[]>([]);
  const [media, setMedia] = useState<SiteMedia[]>([]);
  const [giving, setGiving] = useState<GivingInfo | null>(null);
  const [giveOpen, setGiveOpen] = useState(false);
  const startedAt = useRef(Date.now());

  useEffect(() => {
    const c = new AbortController();
    categoryItemsApi
      .list(org.id, undefined, c.signal)
      .then((r) => !c.signal.aborted && setItems(r.items))
      .catch(() => !c.signal.aborted && setItems([]));
    getOrgHomeMedia({ organizationId: org.id, page: 1 }, c.signal)
      .then((r) => !c.signal.aborted && setMedia(r.items.filter((m) => m.thumbnailUrl).map((m) => ({ id: m.id, title: m.title, thumb: m.thumbnailUrl, type: m.mediaType }))))
      .catch(() => !c.signal.aborted && setMedia([]));
    if (features.includes("giving"))
      givingApi
        .info(org.id, c.signal)
        .then((g) => !c.signal.aborted && setGiving(g))
        .catch(() => !c.signal.aborted && setGiving(null));
    return () => c.abort();
  }, [org.id, signedIn, features]);

  const profile = (org.profile ?? {}) as Record<string, unknown>;
  const now = Date.now();
  const data: SiteData = {
    org: {
      id: org.id,
      name: org.name,
      initials: initialsOf(org.name),
      tagline: org.tagline || "",
      description: org.description || org.mission || "",
      city: org.branches?.find((b) => b.isMainLocation)?.address?.city ?? "",
      address: (() => {
        const a = org.branches?.find((b) => b.isMainLocation)?.address;
        return a ? [a.line1, a.city, a.state, a.country].filter(Boolean).join(", ") : null;
      })(),
      logoUrl: org.logoUrl,
      email: org.contact?.email ?? null,
      phone: org.contact?.phone ?? null,
    },
    category,
    features,
    profile,
    items,
    events: events
      .filter((e) => e.startDate && new Date(e.startDate).getTime() >= now - 6 * 36e5)
      .sort((a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime())
      .map((e) => ({ id: e.id, title: e.title, startsAt: e.startDate, location: e.locationName ?? null })),
    notices: announcements.map((a) => ({ id: a.id, title: a.title, body: a.body, date: a.publishedAt ?? a.createdAt ?? null })),
    media,
    color: CATEGORY_COLORS[category]?.[0] ?? "#0965cb",
    colorDark: CATEGORY_COLORS[category]?.[1] ?? "#071d49",
    heroImage: org.bannerUrl || null,
    giving: Boolean(giving?.enabled),
    demo: false,
  };

  const portal = `/organization/me?organizationId=${encodeURIComponent(org.id)}`;
  const actions: SiteActions = {
    portalName: categoryDef(category).portal,
    sendRequest: async (r) => {
      const res = await requestsApi.submit(org.id, { ...r, consent: true, website: "", startedAt: startedAt.current });
      return res?.requestNumber ?? null;
    },
    give: giving?.enabled ? () => (signedIn || giving.allowGuests ? setGiveOpen(true) : navigate(`/login?returnTo=${encodeURIComponent(window.location.pathname + "?give=1")}`)) : undefined,
    openEvent: (e) => navigate(`/organizations/${encodeURIComponent(org.id)}/events/${encodeURIComponent(e.id)}`),
    openMedia: (m) => navigate(`/organizations/media/${encodeURIComponent(m.id)}`),
    openPortal: () => navigate(signedIn ? portal : `/login?returnTo=${encodeURIComponent(portal)}`),
  };

  useEffect(() => {
    if (params.get("give") === "1" && giving?.enabled && (signedIn || giving.allowGuests)) {
      setGiveOpen(true);
      const next = new URLSearchParams(params);
      next.delete("give");
      setParams(next, { replace: true });
    }
  }, [params, giving, signedIn, setParams]);

  const page = params.get("page") || "home";
  const go = useCallback(
    (p: string) => {
      const next = new URLSearchParams(params);
      if (p === "home") next.delete("page");
      else next.set("page", p);
      setParams(next);
      window.scrollTo({ top: 0 });
    },
    [params, setParams],
  );

  return (
    <div className="fkds-host">
      <CategoryWebsite data={data} actions={actions} page={page} go={go} />
      {giveOpen && giving?.enabled && (
        <GiveDialog organizationId={org.id} info={giving} signedIn={signedIn} signInHref={`/login?returnTo=${encodeURIComponent(window.location.pathname + "?give=1")}`} onClose={() => setGiveOpen(false)} />
      )}
    </div>
  );
}
