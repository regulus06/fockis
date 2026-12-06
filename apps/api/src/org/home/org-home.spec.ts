/* eslint-disable @typescript-eslint/no-explicit-any */
import { BadRequestException, NotFoundException } from "@nestjs/common";
import { Types } from "mongoose";

import { InMemoryModel } from "../../reports/testing/in-memory-model";
import { OrgHomeService } from "./org-home.service";
import { categoryOfType, cleanOrganizationsDistribution } from "./org-categories";

const oid = () => new Types.ObjectId();
const DAY = 86_400_000;
const past = (d = 1) => new Date(Date.now() - d * DAY);
const future = (d = 1) => new Date(Date.now() + d * DAY);

function setup() {
  const m = {
    orgs: new InMemoryModel("Organization"),
    branches: new InMemoryModel("Branch"),
    media: new InMemoryModel("ChurchMedia"),
    articles: new InMemoryModel("NewsArticle"),
    outlets: new InMemoryModel("NewsMediaOutlet"),
    events: new InMemoryModel("Event"),
    lives: new InMemoryModel("LiveEvent"),
    views: new InMemoryModel("OrgLiveView"),
    ann: new InMemoryModel("Announcement"),
    follows: new InMemoryModel("OrganizationFollow"),
  };
  const svc = new OrgHomeService(
    m.orgs as any, m.branches as any, m.media as any, m.articles as any, m.outlets as any,
    m.events as any, m.lives as any, m.views as any, m.ann as any, m.follows as any,
  );
  return { m, svc };
}

async function org(m: any, o: Record<string, unknown> = {}) {
  return m.orgs.create({ name: "Org", organizationType: "church", status: "active", settings: { isDiscoverable: true }, ...o });
}

async function media(m: any, orgId: Types.ObjectId, o: Record<string, unknown> = {}) {
  return m.media.create({
    organizationId: orgId, title: "Item", mediaType: "video", visibility: "public", fileUrl: "/uploads/x.mp4",
    publishedAt: past(), processingStatus: "ready", showOnOrganizationsHome: true, showOnCategoryDiscovery: true,
    allowFeaturedPlacement: false, featured: false, ...o,
  });
}

describe("Organizations homepage — media", () => {
  it("shows only public, published, processed media whose organization opted in", async () => {
    const { m, svc } = setup();
    const o = await org(m);
    const ok = await media(m, o._id, { title: "Shown" });
    await media(m, o._id, { title: "Private", visibility: "members" });
    await media(m, o._id, { title: "Draft", publishedAt: null });
    await media(m, o._id, { title: "Scheduled", publishedAt: future() });
    await media(m, o._id, { title: "Processing", processingStatus: "processing" });
    await media(m, o._id, { title: "Not distributed", showOnOrganizationsHome: false });
    const s = await org(m, { status: "suspended" });
    await media(m, s._id, { title: "Suspended org" });

    const res = await svc.mediaList({ filter: "latest" }, null);
    expect(res.items.map((i: any) => i.title)).toEqual(["Shown"]);
    expect(res.items[0].publisher?.id).toBe(String(o._id));
    await expect(svc.mediaDetail(String(ok._id))).resolves.toMatchObject({ title: "Shown" });
  });

  it("a media item made private disappears from lists and its detail page", async () => {
    const { m, svc } = setup();
    const o = await org(m);
    const item = await media(m, o._id);
    expect((await svc.mediaList({}, null)).items).toHaveLength(1);
    await m.media.updateOne({ _id: item._id }, { $set: { visibility: "private" } });
    expect((await svc.mediaList({}, null)).items).toHaveLength(0);
    await expect(svc.mediaDetail(String(item._id))).rejects.toBeInstanceOf(NotFoundException);
  });

  it("featured media requires allowFeaturedPlacement", async () => {
    const { m, svc } = setup();
    const o = await org(m);
    await media(m, o._id, { title: "Plain" });
    await media(m, o._id, { title: "Featurable", allowFeaturedPlacement: true });
    const active = await (svc as any).activeOrgs(null);
    const rows = await svc.featuredMedia(active, null, 9);
    expect(rows.map((r: any) => r.title)).toEqual(["Featurable"]);
  });

  it("category pages use showOnCategoryDiscovery and the organization's category", async () => {
    const { m, svc } = setup();
    const church = await org(m, { organizationType: "church" });
    const club = await org(m, { organizationType: "sports_club" });
    await media(m, church._id, { title: "Sermon" });
    await media(m, club._id, { title: "Match" });
    await media(m, church._id, { title: "Home only", showOnCategoryDiscovery: false });
    expect((await svc.mediaList({ category: "faith" }, null)).items.map((i: any) => i.title)).toEqual(["Sermon"]);
    expect((await svc.mediaList({ category: "sports" }, null)).items.map((i: any) => i.title)).toEqual(["Match"]);
    await expect(svc.mediaList({ category: "nope" }, null)).rejects.toBeInstanceOf(BadRequestException);
  });

  it("type filters and For You (followed organizations first)", async () => {
    const { m, svc } = setup();
    const a = await org(m, { name: "A" });
    const b = await org(m, { name: "B" });
    await media(m, a._id, { title: "A photo", mediaType: "photo", publishedAt: past(3) });
    await media(m, b._id, { title: "B video", publishedAt: past(1) });
    expect((await svc.mediaList({ filter: "photo" }, null)).items.map((i: any) => i.title)).toEqual(["A photo"]);
    const user = oid();
    await m.follows.create({ userId: user, organizationId: a._id });
    const forYou = await svc.mediaList({ filter: "for_you" }, String(user));
    expect(forYou.items.map((i: any) => i.title)).toEqual(["A photo", "B video"]);
    const anon = await svc.mediaList({ filter: "for_you" }, null);
    expect(anon.items.map((i: any) => i.title)).toEqual(["B video", "A photo"]);
  });
});

describe("Organizations homepage — news distribution", () => {
  async function article(m: any, outletId: Types.ObjectId, o: Record<string, unknown> = {}) {
    return m.articles.create({
      outletId, headline: "Story", slug: "story", status: "published", publishedAt: past(), deletedAt: null, views: 12,
      distribution: { website: true, fockisNews: true, organizations: true, organizationCategories: ["technology"], allowFeatured: false },
      ...o,
    });
  }

  it("shows only published articles the publisher distributed to Organizations", async () => {
    const { m, svc } = setup();
    const outlet = await m.outlets.create({ slug: "fockis-news", name: "Fockis News", status: "active", deletedAt: null });
    await article(m, outlet._id, { headline: "Shown" });
    await article(m, outlet._id, { headline: "Not distributed", distribution: { website: true, fockisNews: true, organizations: false } });
    await article(m, outlet._id, { headline: "Old article without the setting", distribution: { website: true, fockisNews: true } });
    await article(m, outlet._id, { headline: "Draft", status: "draft" });
    await article(m, outlet._id, { headline: "Scheduled", publishedAt: future() });
    await article(m, outlet._id, { headline: "Deleted", deletedAt: new Date() });
    const suspended = await m.outlets.create({ slug: "x", name: "X", status: "suspended", deletedAt: null });
    await article(m, suspended._id, { headline: "Suspended publisher" });

    const rows = await svc.news(null, 10);
    expect(rows.map((r: any) => r.headline)).toEqual(["Shown"]);
    expect(rows[0]).toMatchObject({ url: "/news/fockis-news/story", views: 12, outlet: { name: "Fockis News" } });
  });

  it("category pages show only articles tagged with that category; disabling removes it", async () => {
    const { m, svc } = setup();
    const outlet = await m.outlets.create({ slug: "n", name: "N", status: "active", deletedAt: null });
    const a = await article(m, outlet._id);
    expect(await svc.news("technology", 5)).toHaveLength(1);
    expect(await svc.news("faith", 5)).toHaveLength(0);
    await m.articles.updateOne({ _id: a._id }, { $set: { "distribution.organizations": false } });
    expect(await svc.news(null, 5)).toHaveLength(0);
    // The article itself is untouched (still on Fockis News).
    expect((await m.articles.findOne({ _id: a._id }).exec()).distribution.fockisNews).toBe(true);
  });

  it("newsroom form values are validated: known categories only, featured needs publish rights", () => {
    expect(cleanOrganizationsDistribution({ organizations: true, organizationCategories: ["faith", "bogus", "faith", 3], allowFeatured: true }, false)).toEqual({
      organizations: true,
      organizationCategories: ["faith"],
      allowFeatured: false,
    });
    expect(cleanOrganizationsDistribution({ organizations: "yes", allowFeatured: true }, true)).toEqual({
      organizations: true,
      organizationCategories: [],
      allowFeatured: true,
    });
  });
});

describe("Organizations homepage — organizations, events, live, announcements", () => {
  it("lists active discoverable organizations with location and follow state", async () => {
    const { m, svc } = setup();
    const a = await org(m, { name: "Grace Church" });
    await org(m, { name: "Hidden", settings: { isDiscoverable: false } });
    await org(m, { name: "Pending", status: "pending" });
    const b = await org(m, { name: "United FC", organizationType: "sports_club" });
    await m.branches.create({ organizationId: b._id, isMainLocation: true, address: { city: "Columbus", country: "US" } });
    const user = oid();
    await m.follows.create({ userId: user, organizationId: a._id });

    const all = await svc.organizations({}, String(user));
    expect(all.items.map((o: any) => o.name).sort()).toEqual(["Grace Church", "United FC"]);
    expect(all.items.find((o: any) => o.name === "Grace Church")?.following).toBe(true);
    expect((await svc.organizations({ category: "sports" }, null)).items.map((o: any) => o.name)).toEqual(["United FC"]);
    expect((await svc.organizations({ q: "columbus" }, null)).items.map((o: any) => o.name)).toEqual(["United FC"]);
    expect((await svc.organizations({ location: "columbus" }, null)).items[0].location).toEqual({ city: "Columbus", country: "US" });
  });

  it("upcoming events exclude cancelled, private, draft, unpublished and past events", async () => {
    const { m, svc } = setup();
    const o = await org(m);
    const base = { organizationId: o._id, visibility: "public", startDate: future(1), endDate: future(2), timeZone: "America/New_York" };
    await m.events.create({ ...base, title: "Shown", registration: { mode: "required", isFree: false } });
    await m.events.create({ ...base, title: "Cancelled", isCancelled: true });
    await m.events.create({ ...base, title: "Private", visibility: "private" });
    await m.events.create({ ...base, title: "Draft", isDraft: true });
    await m.events.create({ ...base, title: "Not yet published", publishAt: future(1) });
    await m.events.create({ ...base, title: "Past", startDate: past(3), endDate: past(2) });
    await m.events.create({ ...base, title: "Personal event", organizationId: null });
    const active = await (svc as any).activeOrgs(null);
    const rows = await svc.upcomingEvents(active, null, 10);
    expect(rows.map((e: any) => e.title)).toEqual(["Shown"]);
    expect(rows[0]).toMatchObject({ registration: "paid", timeZone: "America/New_York" });
  });

  it("live now shows only public streams that are live right now, with active viewers", async () => {
    const { m, svc } = setup();
    const o = await org(m);
    const live = await m.lives.create({ organizationId: o._id, title: "Sunday service", state: "live", visibility: "public", sourceType: "meeting", settings: { showOnPublicPage: true }, isArchived: false });
    await m.lives.create({ organizationId: o._id, title: "Ended", state: "ended", visibility: "public" });
    await m.lives.create({ organizationId: o._id, title: "Members", state: "live", visibility: "members" });
    await m.views.create({ liveEventId: live._id, leftAt: null, isReplay: false, lastSeenAt: new Date() });
    await m.views.create({ liveEventId: live._id, leftAt: new Date(), isReplay: false, lastSeenAt: new Date() });
    const active = await (svc as any).activeOrgs(null);
    const rows = await svc.liveNow(active, 3);
    expect(rows.map((r: any) => r.title)).toEqual(["Sunday service"]);
    expect(rows[0].viewers).toBe(1);
  });

  it("announcements: only those for everyone (public), not member/department/group ones", async () => {
    const { m, svc } = setup();
    const o = await org(m);
    await m.ann.create({ organizationId: o._id, title: "Volunteers needed", body: "<b>Join</b> us", audience: "everyone", departmentId: null, groupId: null, publishedAt: past() });
    await m.ann.create({ organizationId: o._id, title: "Members only", body: "x", audience: "members", publishedAt: past() });
    await m.ann.create({ organizationId: o._id, title: "Dept", body: "x", audience: "everyone", departmentId: oid(), publishedAt: past() });
    const active = await (svc as any).activeOrgs(null);
    const rows = await svc.publicAnnouncements(active, 5);
    expect(rows.map((r: any) => r.title)).toEqual(["Volunteers needed"]);
    expect(rows[0].preview).toBe("Join us");
  });

  it("the homepage keeps working when one section fails", async () => {
    const { m, svc } = setup();
    await org(m);
    (m.articles as any).find = () => { throw new Error("boom"); };
    const home = await svc.home(undefined, null);
    expect(home.news).toEqual({ ok: false, error: "This section could not be loaded." });
    expect(home.organizations.ok).toBe(true);
    expect(home.categories).toHaveLength(13);
  });

  it("type → category mapping matches the web app", () => {
    expect(categoryOfType("church")).toBe("faith");
    expect(categoryOfType("sports_club")).toBe("sports");
    expect(categoryOfType("something_new")).toBe("other");
  });
});
