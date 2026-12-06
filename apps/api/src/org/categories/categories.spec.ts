/* eslint-disable @typescript-eslint/no-explicit-any */
import { BadRequestException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { existsSync, readFileSync } from "fs";
import { join } from "path";
import { Types } from "mongoose";

import { InMemoryModel } from "../../reports/testing/in-memory-model";
import { CATEGORY_CONFIG } from "./category-config.data";
import { categoryOfOrganization, cleanFeatures, cleanProfile, defaultFeatures, featuresOf, publicProfile } from "./category-config";
import { OrgItemsService } from "./org-items.service";

const id = () => new Types.ObjectId();

describe("category configuration", () => {
  it("has the 13 categories, each with its own layout, creation fields and tools", () => {
    expect(CATEGORY_CONFIG.map((c) => c.id)).toEqual(["faith", "business", "nonprofit", "sports", "social", "civic", "clubs", "arts", "health", "youth", "technology", "environment", "other"]);
    expect(new Set(CATEGORY_CONFIG.map((c) => c.layout)).size).toBe(13);
    CATEGORY_CONFIG.forEach((c) => {
      expect(c.profile.length).toBeGreaterThan(0);
      expect(c.features.length).toBeGreaterThan(0);
      const keys = new Set(c.features.map((f) => f.key));
      c.kinds.forEach((k) => expect(keys.has(k.feature)).toBe(true));
    });
  });

  it("category config is identical in API and web", () => {
    const web = join(__dirname, "../../../../../web/src/features/organizations/categories/category-config.data.ts");
    if (!existsSync(web)) return; // only in the full repository
    expect(readFileSync(web, "utf8").replace(/\r/g, "")).toBe(readFileSync(join(__dirname, "category-config.data.ts"), "utf8").replace(/\r/g, ""));
  });

  it("validates creation fields per category (required, options, private)", () => {
    expect(() => cleanProfile("sports", { level: "Academy" })).toThrow(BadRequestException); // sport missing
    expect(() => cleanProfile("sports", { sport: "Curling", level: "Academy" })).toThrow(BadRequestException);
    const p = cleanProfile("business", { industry: "Retail", businessType: "LLC", registrationNumber: "RC-123", hack: "<x>", opens: "08:30" });
    expect(p).toEqual({ industry: "Retail", businessType: "LLC", registrationNumber: "RC-123", opens: "08:30" });
    expect(publicProfile("business", p)).toEqual({ industry: "Retail", businessType: "LLC", opens: "08:30" });
    // A church's fields are not accepted for a sports club.
    expect(cleanProfile("sports", { sport: "Basketball", level: "Academy", denomination: "Baptist" })).toEqual({ sport: "Basketball", level: "Academy" });
  });

  it("older organizations keep working: category from the type, default tools", () => {
    expect(categoryOfOrganization({ organizationType: "church" })).toBe("faith");
    expect(categoryOfOrganization({ organizationType: "sports_club" })).toBe("sports");
    expect(featuresOf({ organizationType: "church" })).toEqual(defaultFeatures("faith"));
    expect(featuresOf({ category: "nonprofit", features: ["campaigns", "unknown"] })).toEqual(["campaigns"]);
    expect(cleanFeatures("sports", ["teams", "sermons"])).toEqual(["teams"]);
  });
});

describe("category records (services, campaigns, matches…)", () => {
  function setup(org: Record<string, unknown>) {
    const items = new InMemoryModel("OrgItem");
    const orgs = new InMemoryModel("Organization");
    const admin = id().toHexString();
    const member = id().toHexString();
    const members = {
      isAdmin: async (_o: string, u: string) => u === admin,
      hasPermission: async () => false,
      getMembershipOrNull: async (_o: string, u: string) => (u === member ? { status: "active" } : null),
    };
    const svc = new OrgItemsService(items as any, orgs as any, members as any);
    return { items, orgs, svc, admin, member, org };
  }

  it("an administrator manages records of the organization's own category only", async () => {
    const t = setup({});
    const o = await t.orgs.create({ name: "Riverside FC", organizationType: "sports_club", category: "sports", status: "active", features: ["teams", "players", "matches", "standings"] });
    const oid = String(o._id);
    const match = await t.svc.create(oid, { kind: "match", title: "Lakeside FC", fields: { startsAt: "2026-12-12T20:00:00Z", homeAway: "Home", status: "Scheduled" } }, t.admin);
    expect(match).toMatchObject({ kind: "match", title: "Lakeside FC", status: "published", visibility: "public" });
    await expect(t.svc.create(oid, { kind: "campaign", title: "Water", fields: { goal: 100 } }, t.admin)).rejects.toBeInstanceOf(BadRequestException);
    await expect(t.svc.create(oid, { kind: "match", title: "X", fields: {} }, t.admin)).rejects.toBeInstanceOf(BadRequestException); // kick-off required
    await expect(t.svc.create(oid, { kind: "match", title: "X", fields: { startsAt: "2026-12-12T20:00:00Z" } }, t.member)).rejects.toBeInstanceOf(ForbiddenException);
    const upd = await t.svc.update(oid, match.id, { fields: { startsAt: "2026-12-12T20:00:00Z", status: "Final", scoreFor: 3, scoreAgainst: 1 } }, t.admin);
    expect(upd.fields).toMatchObject({ status: "Final", scoreFor: 3, scoreAgainst: 1 });
  });

  it("a tool must be turned on before its records can be created", async () => {
    const t = setup({});
    const o = await t.orgs.create({ name: "Hope", organizationType: "charity", category: "nonprofit", status: "active", features: ["projects"] });
    await expect(t.svc.create(String(o._id), { kind: "campaign", title: "Water", fields: { goal: 5000 } }, t.admin)).rejects.toBeInstanceOf(BadRequestException);
    await expect(t.svc.create(String(o._id), { kind: "project", title: "Wells", fields: {} }, t.admin)).resolves.toMatchObject({ kind: "project" });
  });

  it("visitors see published public records; members also see members-only; drafts stay with administrators", async () => {
    const t = setup({});
    const o = await t.orgs.create({ name: "Northline", organizationType: "company", category: "business", status: "active", features: ["services", "products"] });
    const oid = String(o._id);
    await t.svc.create(oid, { kind: "service", title: "Strategy", fields: {} }, t.admin);
    await t.svc.create(oid, { kind: "service", title: "Members rate", fields: {}, visibility: "members" }, t.admin);
    await t.svc.create(oid, { kind: "product", title: "Draft product", fields: {}, status: "draft" }, t.admin);
    expect((await t.svc.list(oid, {}, null)).items.map((i: any) => i.title)).toEqual(["Strategy"]);
    expect((await t.svc.list(oid, {}, t.member)).items.map((i: any) => i.title).sort()).toEqual(["Members rate", "Strategy"]);
    expect((await t.svc.list(oid, {}, t.admin)).items).toHaveLength(3);
    expect((await t.svc.list(oid, { kind: "product" }, null)).items).toHaveLength(0);
    const suspended = await t.orgs.create({ name: "Gone", organizationType: "company", category: "business", status: "suspended" });
    await expect(t.svc.list(String(suspended._id), {}, null)).rejects.toBeInstanceOf(NotFoundException);
  });

  it("deleting needs an administrator; counts per kind for the dashboard", async () => {
    const t = setup({});
    const o = await t.orgs.create({ name: "Green Ridge", organizationType: "environmental_organization", category: "environment", status: "active", features: ["projects", "campaigns", "impact"] });
    const oid = String(o._id);
    const p = await t.svc.create(oid, { kind: "project", title: "Ridge", fields: { lat: 18.4, lng: -72.3, progress: 68 } }, t.admin);
    await t.svc.create(oid, { kind: "impact", title: "Trees planted", fields: { value: "18,420" } }, t.admin);
    await expect(t.svc.remove(oid, p.id, t.member)).rejects.toBeInstanceOf(ForbiddenException);
    expect(await t.svc.counts(oid, t.admin)).toMatchObject({ project: { total: 1, published: 1 }, impact: { total: 1 }, campaign: { total: 0 } });
    await t.svc.remove(oid, p.id, t.admin);
    expect((await t.svc.counts(oid, t.admin)).project.total).toBe(0);
  });
});

