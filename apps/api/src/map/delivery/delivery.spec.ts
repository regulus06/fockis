/* eslint-disable @typescript-eslint/no-explicit-any */
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { Types } from "mongoose";

import { InMemoryModel } from "../../reports/testing/in-memory-model";
import { haversineMeters } from "../geo/geo-utils";
import { MapAvailabilityService } from "../ops/availability.service";
import { price, type Zone } from "./delivery.rules";
import { DeliveryService } from "./delivery.service";

const id = () => new Types.ObjectId().toHexString();
const SUPER = { id: id(), role: "super_admin", isSuperAdmin: true, permissions: [] } as any;
const VIEWER = { id: id(), role: "admin", permissions: ["map.delivery.view"] } as any;
const CUSTOMER = id();
const C1 = id();
const C2 = id();
// Ouanaminthe area (Nord-Est)
const A = { lat: 19.5509, lon: -71.7253 };
const B = { lat: 19.5620, lon: -71.7180 };
const FAR = { lat: 18.5944, lon: -72.3074 }; // Port-au-Prince

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const file = (mimetype = "image/png") => ({ buffer: PNG, mimetype, size: PNG.length, originalname: "doc.png" });

async function setup() {
  const availability = new MapAvailabilityService(new InMemoryModel("MapFeatureAvailability", [["countryCode", "region", "feature"]]) as any);
  const geo = {
    reverse: async (lat: number) => (lat > 19.3 ? { countryCode: "HT", department: "Nord-Est", commune: "Ouanaminthe" } : { countryCode: "HT", department: "Ouest", commune: "Port-au-Prince" }),
    // Stand-in for Valhalla: road distance = 1.3 × straight line.
    route: async (a: any, b: any) => ({ routes: [{ distanceM: haversineMeters(a, b) * 1.3, durationS: (haversineMeters(a, b) * 1.3) / 8 }] }),
  } as any;
  let n = 0;
  const files = { upload: async (owner: string, f: any) => ({ key: `support/staff/${owner}/${++n}.png`, name: f.originalname, mimeType: f.mimetype, size: f.size }), link: async () => ({ url: "https://signed" }) } as any;
  const notes: any[] = [];
  const d = new DeliveryService(
    new InMemoryModel("DeliveryZone") as any,
    new InMemoryModel("DeliveryCourier", [["userId"]]) as any,
    new InMemoryModel("DeliveryOrder", [["reference"], ["customerId", "idempotencyKey"]]) as any,
    new InMemoryModel("MapCounter") as any,
    availability,
    geo,
    files,
    { models: {} } as any,
    { create: async (x: any) => notes.push(x) } as any,
  );
  return { d, availability, notes };
}

const ZONE = {
  name: "Ouanaminthe",
  kind: "commune",
  countryCode: "HT",
  commune: "Ouanaminthe",
  services: ["package", "document"],
  vehicles: ["motorcycle", "bicycle"],
  currency: "HTG",
  pricing: { baseFee: 100, perKm: 50, minFee: 150, maxDistanceKm: 15, serviceFeePct: 10, commissionPct: 20, taxPct: 0, vehicleMultiplier: { motorcycle: 1, bicycle: 0.8 } },
  hours: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: "00:00", close: "23:59" })),
  timeZone: "America/Port-au-Prince",
};

async function courier(t: Awaited<ReturnType<typeof setup>>, user: string, zoneId: string) {
  await t.d.saveApplication(user, null, { firstName: "Jean", lastName: "Pierre", phone: "+509 3700 0000", commune: "Ouanaminthe", department: "Nord-Est", vehicle: { type: "motorcycle", plate: "AB-1234" }, emergencyContact: { name: "Marie", phone: "+509 3800 0000" } });
  for (const k of ["id", "photo", "license", "vehicle_registration"]) await t.d.uploadDocument(user, k, file());
  await t.d.submitApplication(user, null);
  const c = (t.d.couriers as any).docs.find((x: any) => String(x.userId) === user);
  await t.d.reviewCourier(SUPER, String(c._id), { action: "approve", zoneIds: [zoneId] });
  await t.d.setOnline(user, true);
  return String(c._id);
}

async function live() {
  const t = await setup();
  await t.availability.set(SUPER, { countryCode: "HT", feature: "delivery", stage: "public" });
  await t.availability.set(SUPER, { countryCode: "HT", feature: "courier_registration", stage: "public" });
  await t.d.saveZone(SUPER, null, ZONE);
  const zoneId = String((t.d.zones as any).docs[0]._id);
  const c1 = await courier(t, C1, zoneId);
  await t.d.saveZone(SUPER, zoneId, { ...ZONE, active: true });
  return { ...t, zoneId, c1 };
}

const order = (over: any = {}) => ({
  pickup: { ...A, address: "Rue du Marché" },
  dropoff: { ...B, landmark: "Near the church" },
  sender: { name: "Ana", phone: "+509 3100 0000" },
  recipient: { name: "Paul", phone: "+509 3200 0000" },
  service: "package",
  vehicle: "motorcycle",
  package: { category: "small_parcel", weightKg: 3 },
  prohibitedConfirmed: true,
  ...over,
});

describe("delivery rules", () => {
  it("prices from zone settings: max(minimum, base + per km) × vehicle, plus service fee; courier earns fee − commission", () => {
    const p = price(ZONE as unknown as Zone, "motorcycle", 4.04);
    expect(p).toMatchObject({ distanceKm: 4, distanceFee: 200, deliveryFee: 300, serviceFee: 30, total: 330, platformCommission: 60, courierEarnings: 240, currency: "HTG" });
    expect(price(ZONE as unknown as Zone, "bicycle", 0.5).deliveryFee).toBe(120); // minimum 150 × 0.8
  });
});

describe("delivery", () => {
  it("is off until the Super Admin turns it on, and zones can't go live without hours and couriers", async () => {
    const t = await setup();
    await expect(t.d.quote(CUSTOMER, null, order())).rejects.toBeInstanceOf(ForbiddenException);
    await expect(t.d.saveApplication(C1, null, { firstName: "Jean" })).rejects.toBeInstanceOf(ForbiddenException);
    await t.availability.set(SUPER, { countryCode: "HT", feature: "delivery", stage: "public" });
    await expect(t.d.saveZone(SUPER, null, { ...ZONE, active: true })).rejects.toBeInstanceOf(BadRequestException);
    await t.d.saveZone(SUPER, null, ZONE);
    const zid = String((t.d.zones as any).docs[0]._id);
    await expect(t.d.saveZone(SUPER, zid, { ...ZONE, active: true })).rejects.toThrow("Approve at least one courier");
    // Inactive zone: no orders.
    await expect(t.d.quote(CUSTOMER, null, order())).rejects.toThrow("doesn't serve these places");
    await expect(t.d.saveZone(VIEWER, null, ZONE)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("courier applications need documents and a review; only reviewers approve", async () => {
    const t = await setup();
    await t.availability.set(SUPER, { countryCode: "HT", feature: "courier_registration", stage: "public" });
    await t.d.saveApplication(C1, null, { firstName: "Jean", lastName: "Pierre", phone: "+509 3700 0000", commune: "Ouanaminthe", vehicle: { type: "motorcycle", plate: "AB-1234" }, emergencyContact: { name: "Marie", phone: "+509 3800 0000" } });
    await expect(t.d.submitApplication(C1, null)).rejects.toThrow("identity document");
    for (const k of ["id", "photo", "license", "vehicle_registration"]) await t.d.uploadDocument(C1, k, file());
    await expect(t.d.uploadDocument(C1, "id", file("text/plain"))).rejects.toBeInstanceOf(BadRequestException);
    const mine: any = await t.d.submitApplication(C1, null);
    expect(mine.courier.status).toBe("submitted");
    expect(mine.courier.documents[0]).not.toHaveProperty("key");
    await expect(t.d.setOnline(C1, true)).rejects.toBeInstanceOf(ForbiddenException);
    const cid = mine.courier.id;
    await expect(t.d.reviewCourier(VIEWER, cid, { action: "approve" })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(t.d.reviewCourier(SUPER, cid, { action: "approve", zoneIds: [] })).rejects.toBeInstanceOf(BadRequestException);
    await expect(t.d.reviewCourier(SUPER, cid, { action: "needs_info" })).rejects.toThrow("Add a note");
    await t.d.reviewCourier(SUPER, cid, { action: "needs_info", note: "The licence photo is blurry." });
    expect((await t.d.myCourier(C1)).courier!.editable).toBe(true);
  });

  it("quotes only inside an active zone, during hours, with allowed packages and vehicles", async () => {
    const t = await live();
    const q = await t.d.quote(CUSTOMER, null, order());
    expect(q.zone.name).toBe("Ouanaminthe");
    expect(q.price.currency).toBe("HTG");
    expect(q.price.total).toBeGreaterThan(0);
    await expect(t.d.quote(CUSTOMER, null, order({ dropoff: FAR }))).rejects.toThrow("doesn't serve these places");
    await expect(t.d.quote(CUSTOMER, null, order({ prohibitedConfirmed: false }))).rejects.toThrow("prohibited");
    await expect(t.d.quote(CUSTOMER, null, order({ vehicle: "bicycle", package: { category: "small_parcel", weightKg: 20 } }))).rejects.toThrow("10 kg");
    await expect(t.d.quote(CUSTOMER, null, order({ vehicle: "car" }))).rejects.toThrow("isn't offered");
    await expect(t.d.quote(CUSTOMER, null, order({ service: "restaurant" }))).rejects.toThrow("isn't offered");
    await t.d.saveZone(SUPER, t.zoneId, { ...ZONE, active: true, closure: { closed: true, message: "Closed for the holiday." } });
    await expect(t.d.quote(CUSTOMER, null, order())).rejects.toThrow("Closed for the holiday.");
  });

  it("creates an order once, only at the price the customer saw", async () => {
    const t = await live();
    const q = await t.d.quote(CUSTOMER, null, order());
    await expect(t.d.create(CUSTOMER, null, order({ idempotencyKey: "key-123456", expectedTotal: q.price.total + 1 }))).rejects.toBeInstanceOf(ConflictException);
    const r = await t.d.create(CUSTOMER, null, order({ idempotencyKey: "key-123456", expectedTotal: q.price.total }));
    expect(r.order).toMatchObject({ reference: "FD-HT-000001", status: "confirmed", payment: { method: "cash", status: "unpaid" } });
    expect(r.order.code).toMatch(/^\d{6}$/);
    expect(r.trackToken).toBeTruthy();
    const again = await t.d.create(CUSTOMER, null, order({ idempotencyKey: "key-123456", expectedTotal: q.price.total }));
    expect(again.duplicate).toBe(true);
    expect((t.d.orders as any).docs).toHaveLength(1);
  });

  it("two couriers can't accept the same job; the full flow needs the recipient's code", async () => {
    const t = await live();
    await courier(t, C2, t.zoneId);
    const q = await t.d.quote(CUSTOMER, null, order());
    const r = await t.d.create(CUSTOMER, null, order({ idempotencyKey: "key-abcdefgh", expectedTotal: q.price.total }));
    const jobs = await t.d.available(C1);
    expect(jobs.items).toHaveLength(1);
    expect(JSON.stringify(jobs.items[0])).not.toContain("+509"); // no phone numbers before accepting
    const both = await Promise.allSettled([t.d.accept(C1, r.order.id), t.d.accept(C2, r.order.id)]);
    expect(both.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    const winner = both[0].status === "fulfilled" ? C1 : C2;
    const loser = winner === C1 ? C2 : C1;
    await expect(t.d.advance(loser, r.order.id, { status: "picked_up" })).rejects.toBeInstanceOf(NotFoundException);
    const job: any = await t.d.advance(winner, r.order.id, { status: "picked_up" });
    expect(job.pickup.phone).toBe("+509 3100 0000");
    expect(job).not.toHaveProperty("code");
    await expect(t.d.cancel(CUSTOMER, r.order.id, {})).rejects.toBeInstanceOf(BadRequestException);
    await t.d.location(winner, { lat: 19.555, lon: -71.72 });
    const tracked: any = await t.d.track(r.trackToken!);
    expect(tracked.courierLocation).toMatchObject({ lat: 19.555 });
    expect(JSON.stringify(tracked)).not.toContain("+509");
    expect(tracked).not.toHaveProperty("code");
    await expect(t.d.advance(winner, r.order.id, { status: "delivered", code: "000000" === r.order.code ? "111111" : "000000" })).rejects.toThrow("isn't right");
    await expect(t.d.adminProofPhoto(VIEWER, r.order.id)).rejects.toBeInstanceOf(NotFoundException);
    await t.d.proofPhoto(winner, r.order.id, file());
    await expect(t.d.proofPhoto(loser, r.order.id, file())).rejects.toBeInstanceOf(NotFoundException);
    await expect(t.d.adminProofPhoto({ id: id(), role: "admin", permissions: [] } as any, r.order.id)).rejects.toBeInstanceOf(ForbiddenException);
    expect(await t.d.adminProofPhoto(VIEWER, r.order.id)).toEqual({ url: "https://signed" });
    const done: any = await t.d.advance(winner, r.order.id, { status: "delivered", code: r.order.code, signatureName: "Paul" });
    expect(done.status).toBe("delivered");
    const mine: any = await t.d.getMine(CUSTOMER, r.order.id);
    expect(mine).toMatchObject({ status: "delivered", payment: { status: "collected" }, proof: { codeVerified: true, signatureName: "Paul", photo: true }, courierLocation: null });
    const admin: any = await t.d.adminOrder(VIEWER, r.order.id);
    expect(admin).toMatchObject({ code: null, proof: { photo: true, codeVerified: true } });
    expect(JSON.stringify(admin)).not.toContain("codeHash");
    const e: any = await t.d.earnings(winner);
    expect(e.totals.HTG).toMatchObject({ deliveries: 1, earnings: q.price.courierEarnings, cashCollected: q.price.total });
    const s = await t.d.stats();
    expect(s).toMatchObject({ delivered: 1, revenue: { HTG: q.price.total } });
  });

  it("tracking links expire and can't be guessed", async () => {
    const t = await live();
    const q = await t.d.quote(CUSTOMER, null, order());
    const r = await t.d.create(CUSTOMER, null, order({ idempotencyKey: "key-track-01", expectedTotal: q.price.total }));
    await expect(t.d.track("x".repeat(32))).rejects.toBeInstanceOf(NotFoundException);
    await expect(t.d.track(r.trackToken!, new Date(Date.now() + 8 * 86_400_000))).rejects.toBeInstanceOf(NotFoundException);
    const fresh = await t.d.newTrackingLink(CUSTOMER, r.order.id);
    await expect(t.d.track(r.trackToken!)).rejects.toBeInstanceOf(NotFoundException);
    await expect(t.d.track(fresh.token)).resolves.toMatchObject({ reference: r.order.reference });
    await expect(t.d.getMine(id(), r.order.id)).rejects.toBeInstanceOf(NotFoundException);
  });

  it("suspending a courier reopens jobs not yet picked up", async () => {
    const t = await live();
    const q = await t.d.quote(CUSTOMER, null, order());
    const r = await t.d.create(CUSTOMER, null, order({ idempotencyKey: "key-suspend1", expectedTotal: q.price.total }));
    await t.d.accept(C1, r.order.id);
    await t.d.reviewCourier(SUPER, t.c1, { action: "suspend", note: "Documents expired." });
    const o: any = await t.d.adminOrder(SUPER, r.order.id);
    expect(o.status).toBe("confirmed");
    expect(o.courier).toBeNull();
    await expect(t.d.available(C1)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("dispatchers confirm manual zones and assign couriers; viewers can't act", async () => {
    const t = await live();
    await t.d.saveZone(SUPER, t.zoneId, { ...ZONE, active: true, autoConfirm: false });
    const q = await t.d.quote(CUSTOMER, null, order());
    const r = await t.d.create(CUSTOMER, null, order({ idempotencyKey: "key-manual-1", expectedTotal: q.price.total }));
    expect(r.order.status).toBe("awaiting_confirmation");
    await expect(t.d.adminOrderAction(VIEWER, r.order.id, { action: "confirm" })).rejects.toBeInstanceOf(ForbiddenException);
    await t.d.adminOrderAction(SUPER, r.order.id, { action: "confirm" });
    const done: any = await t.d.adminOrderAction(SUPER, r.order.id, { action: "assign", courierId: t.c1 });
    expect(done).toMatchObject({ status: "courier_assigned", courier: { name: "Jean Pierre" } });
    expect(done.code).toBeNull();
  });
});
