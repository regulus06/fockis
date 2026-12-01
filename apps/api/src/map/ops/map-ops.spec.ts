/* eslint-disable @typescript-eslint/no-explicit-any */
import { BadRequestException, ConflictException, ForbiddenException } from "@nestjs/common";
import { Types } from "mongoose";

import { InMemoryModel } from "../../reports/testing/in-memory-model";
import { PlacesService } from "../places/places.service";
import { MapAvailabilityService } from "./availability.service";
import { MapOpsOverviewService } from "./map-ops.controller";
import { RoadReportsService } from "./road-reports.service";

const id = () => new Types.ObjectId().toHexString();
const SUPER = { id: id(), role: "super_admin", isSuperAdmin: true, permissions: [] };
const MOD = { id: id(), role: "admin", permissions: ["map.reports.view", "map.reports.moderate", "map.admin.view"] };
const VIEWER = { id: id(), role: "admin", permissions: ["map.reports.view"] };
const STAFF = { id: id(), role: "admin", permissions: ["map.admin.view"] };
const A = id();
const B = id();
const C = id();
const D = id();
// Ouanaminthe
const OUA = { lat: 19.5509, lon: -71.7253 };

function setup(reverse: any = { countryCode: "HT", department: "Nord-Est", commune: "Ouanaminthe" }) {
  const availability = new MapAvailabilityService(new InMemoryModel("MapFeatureAvailability", [["countryCode", "region", "feature"]]) as any);
  const geo = { reverse: async () => reverse } as any;
  const notes: any[] = [];
  const notifications = { create: async (n: any) => notes.push(n) } as any;
  const users = new InMemoryModel("User");
  const connection = { models: { User: users } } as any;
  const reports = new RoadReportsService(new InMemoryModel("MapRoadReport") as any, availability, geo, connection, notifications);
  return { availability, reports, notes, users, connection };
}

describe("feature availability", () => {
  it("defaults: what is built is public, unbuilt features are off", async () => {
    const t = setup();
    const f = await t.availability.resolve("HT");
    expect(f.map.available).toBe(true);
    expect(f.road_reports.stage).toBe("public");
    expect(f.delivery).toMatchObject({ stage: "disabled", available: false });
    expect(f.offline_maps.available).toBe(false);
  });

  it("only the Super Admin changes availability; unbuilt features can't go public", async () => {
    const t = setup();
    await expect(t.availability.set(MOD, { countryCode: "HT", feature: "map", stage: "disabled" })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(t.availability.set(SUPER, { countryCode: "HT", feature: "offline_maps", stage: "public" })).rejects.toBeInstanceOf(BadRequestException);
    await t.availability.set(SUPER, { countryCode: "HT", feature: "delivery", stage: "internal" });
    expect((await t.availability.resolve("HT", {}, null)).delivery.available).toBe(false);
    // Internal testing: Maps staff only.
    expect((await t.availability.resolve("HT", {}, STAFF as any)).delivery.available).toBe(true);
  });

  it("the most specific region wins (commune, then department, then country)", async () => {
    const t = setup();
    await t.availability.set(SUPER, { countryCode: "HT", feature: "road_reports", stage: "disabled", message: "Coming soon to your area." });
    await t.availability.set(SUPER, { countryCode: "HT", regionKind: "department", regionName: "Nord-Est", feature: "road_reports", stage: "beta" });
    await t.availability.set(SUPER, { countryCode: "HT", regionKind: "commune", regionName: "Fort-Liberté", feature: "road_reports", stage: "suspended", message: "Paused for maintenance." });
    expect((await t.availability.resolve("HT", { department: "Ouest" })).road_reports).toMatchObject({ available: false, message: "Coming soon to your area." });
    expect((await t.availability.resolve("HT", { department: "Nord-Est", commune: "Ouanaminthe" })).road_reports).toMatchObject({ available: true, beta: true, source: "department:Nord-Est" });
    expect((await t.availability.resolve("HT", { department: "Nord-Est", commune: "Fort-Liberté" })).road_reports).toMatchObject({ available: false, stage: "suspended" });
    await expect(t.availability.set(SUPER, { countryCode: "HT", regionKind: "department", regionName: "Nowhere", feature: "map", stage: "public" })).rejects.toBeInstanceOf(BadRequestException);
  });

  it("switching digital addresses off blocks new Smart Addresses there", async () => {
    const t = setup();
    await t.availability.set(SUPER, { countryCode: "HT", feature: "digital_addresses", stage: "suspended", message: "Address registration is paused." });
    const places = new PlacesService(new InMemoryModel("SavedLocation", [["smartAddressId"]]) as any, new InMemoryModel("MapCounter") as any, new InMemoryModel("SavedRoute") as any, undefined, t.availability);
    await expect(places.create(A, { label: "Home", latitude: OUA.lat, longitude: OUA.lon, countryCode: "HT" } as any)).rejects.toThrow("Address registration is paused.");
  });
});

describe("road and map reports", () => {
  it("a report is shown as community reported, without the reporter", async () => {
    const t = setup();
    const r = await t.reports.create(A, null, { category: "flooded_road", ...OUA, description: "Water over the road near the bridge" });
    expect(r.merged).toBe(false);
    expect(r.report).toMatchObject({ status: "reported", statusLabel: "Community reported", verified: false, condition: true, mine: true });
    const pub = await t.reports.inBounds({ south: 19.5, west: -71.8, north: 19.6, east: -71.7 }, B);
    expect(pub.items).toHaveLength(1);
    expect(pub.items[0]).not.toHaveProperty("reporterId");
    expect(pub.items[0].mine).toBe(false);
    expect(JSON.stringify(pub.items[0])).not.toContain(A);
    const row = (t.reports.reports as any).docs[0];
    expect(row).toMatchObject({ countryCode: "HT", department: "Nord-Est", commune: "Ouanaminthe" });
    // Flooding expires after 48 hours unless confirmed or extended.
    expect(new Date(row.expiresAt).getTime() - new Date(row.occurredAt).getTime()).toBe(48 * 3_600_000);
  });

  it("the same person can't report the same problem twice; another person's report confirms it", async () => {
    const t = setup();
    await t.reports.create(A, null, { category: "blocked_road", ...OUA });
    await expect(t.reports.create(A, null, { category: "blocked_road", lat: OUA.lat + 0.0003, lon: OUA.lon })).rejects.toBeInstanceOf(ConflictException);
    const second = await t.reports.create(B, null, { category: "blocked_road", lat: OUA.lat + 0.0005, lon: OUA.lon });
    expect(second.merged).toBe(true);
    expect(second.report.confirmations).toBe(1);
    expect((t.reports.reports as any).docs).toHaveLength(1);
  });

  it("limits reports per day", async () => {
    const t = setup();
    for (let i = 0; i < 10; i++) await t.reports.create(A, null, { category: "damaged_road", lat: OUA.lat + i * 0.01, lon: OUA.lon });
    await expect(t.reports.create(A, null, { category: "damaged_road", lat: 19.7, lon: -71.5 })).rejects.toBeInstanceOf(BadRequestException);
  });

  it("respects feature availability where the problem is", async () => {
    const t = setup();
    await t.availability.set(SUPER, { countryCode: "HT", regionKind: "department", regionName: "Nord-Est", feature: "road_reports", stage: "disabled" });
    await expect(t.reports.create(A, null, { category: "accident", ...OUA })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("conditions expire; map corrections stay until resolved", async () => {
    const t = setup();
    const now = new Date();
    await t.reports.create(A, null, { category: "traffic_congestion", ...OUA }, now);
    await t.reports.create(A, null, { category: "incorrect_street_name", lat: 19.56, lon: -71.73, description: "Rue is called Rue Liberté" }, now);
    const later = new Date(now.getTime() + 4 * 3_600_000);
    expect(await t.reports.expire(later)).toBe(1);
    const box = { south: 19.5, west: -71.8, north: 19.6, east: -71.7 };
    const left = await t.reports.inBounds(box, "", later);
    expect(left.items.map((x) => x.category)).toEqual(["incorrect_street_name"]);
  });

  it("community 'no longer there' votes close an unverified report, not a verified one", async () => {
    const t = setup();
    const r = await t.reports.create(A, null, { category: "blocked_road", ...OUA });
    await expect(t.reports.vote(A, r.report.id, "gone")).rejects.toBeInstanceOf(BadRequestException);
    await t.reports.vote(B, r.report.id, "gone");
    await t.reports.vote(C, r.report.id, "gone");
    const closed = await t.reports.vote(D, r.report.id, "gone");
    expect(closed.status).toBe("resolved");

    const v = await t.reports.create(A, null, { category: "closed_bridge", lat: 19.58, lon: -71.74 });
    await t.reports.review(MOD, v.report.id, { action: "verify" });
    for (const u of [B, C, D]) await t.reports.vote(u, v.report.id, "gone");
    expect((t.reports.reports as any).docs.find((x: any) => String(x._id) === v.report.id).status).toBe("verified");
  });

  it("moderation: permissions, statuses, reporter notifications", async () => {
    const t = setup();
    const r = await t.reports.create(A, null, { category: "missing_road", ...OUA, description: "New road behind the market" });
    expect(t.notes.length).toBe(0); // no reviewers in this test world
    await expect(t.reports.review(VIEWER, r.report.id, { action: "verify" })).rejects.toBeInstanceOf(ForbiddenException);
    await t.reports.review(MOD, r.report.id, { action: "start_review" });
    await expect(t.reports.review(MOD, r.report.id, { action: "reject" })).rejects.toBeInstanceOf(BadRequestException);
    const done: any = await t.reports.review(MOD, r.report.id, { action: "reject", note: "We could not find this road on recent imagery." });
    expect(done.status).toBe("rejected");
    expect(t.notes[0]).toMatchObject({ recipientId: A, title: "Missing road report: Not confirmed" });
    const mine = await t.reports.mine(A);
    expect(mine.items[0].reviewNote).toContain("recent imagery");
    const list: any = await t.reports.adminList(VIEWER, { status: "rejected" });
    expect(list.items[0].reporterId).toBe(A);
    expect(list.canModerate).toBe(false);
    await expect(t.reports.adminList({ id: id(), role: "user", permissions: [] } as any, {})).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("overview counts real records only", async () => {
    const t = setup();
    await t.reports.create(A, null, { category: "accident", ...OUA });
    const SavedLocation = new InMemoryModel("SavedLocation");
    await SavedLocation.create({ userId: new Types.ObjectId(A), verificationStatus: "verified" });
    const ov = new MapOpsOverviewService(t.reports, t.availability, { models: { SavedLocation } } as any);
    const o: any = await ov.overview(STAFF as any);
    expect(o.stats).toMatchObject({ addresses: 1, addressesVerified: 1, placesApproved: null });
    expect(o.stats.reports.reported).toBe(1);
    expect(o.haiti.find((x: any) => x.feature === "delivery").stage).toBe("disabled");
    await expect(ov.overview({ id: id(), role: "user", permissions: [] } as any)).rejects.toBeInstanceOf(ForbiddenException);
  });
});
