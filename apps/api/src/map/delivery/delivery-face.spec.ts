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

import { randomBytes } from "crypto";
import { DeliveryIdentityService, FACE_CONSENT_VERSION, hasExif } from "./delivery-identity.service";

const MANAGER = { id: id(), role: "admin", permissions: ["map.delivery.manage"] } as any;
const SECURITY = { id: id(), role: "admin", permissions: ["map.delivery.identity.view"] } as any;
// A canvas JPEG: SOI, JFIF APP0, then image data (unique bytes each time, like a real new photo).
const jfif = () => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), Buffer.from("JFIF\0", "latin1"), Buffer.alloc(9), Buffer.from([0xff, 0xda]), randomBytes(48)]);
const face = (buffer = jfif()) => ({ buffer, mimetype: "image/jpeg", size: buffer.length, originalname: "face.jpg" });
// What a phone camera app saves: SOI + APP1 "Exif" block.
const galleryJpeg = () => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x10]), Buffer.from("Exif\0\0", "latin1"), Buffer.alloc(8), Buffer.from([0xff, 0xda]), randomBytes(32)]);

async function setup() {
  const availability = new MapAvailabilityService(new InMemoryModel("MapFeatureAvailability", [["countryCode", "region", "feature"]]) as any);
  const geo = {
    reverse: async () => ({ countryCode: "HT", department: "Nord-Est", commune: "Ouanaminthe" }),
    route: async (a: any, b: any) => ({ routes: [{ distanceM: haversineMeters(a, b) * 1.3, durationS: 300 }] }),
  } as any;
  let n = 0;
  const files = { upload: async (owner: string, f: any) => ({ key: `support/staff/${owner}/${++n}.png`, name: f.originalname, mimeType: f.mimetype, size: f.size }), link: async () => ({ url: "https://signed" }) } as any;
  const stored = new Set<string>();
  const storage = { uploadBuffer: async (_b: Buffer, key: string) => void stored.add(key), deleteObject: async (key: string) => void stored.delete(key), getSignedUrl: async (key: string) => `https://signed/${key}` } as any;
  const faces = new DeliveryIdentityService(new InMemoryModel("DeliverySettings") as any, new InMemoryModel("DeliveryFacePhoto") as any, new InMemoryModel("DeliveryFaceConsent", [["userId", "version"]]) as any, new InMemoryModel("DeliveryFaceChallenge") as any, storage);
  const d = new DeliveryService(
    new InMemoryModel("DeliveryZone") as any,
    new InMemoryModel("DeliveryCourier", [["userId"]]) as any,
    new InMemoryModel("DeliveryOrder", [["reference"], ["customerId", "idempotencyKey"]]) as any,
    new InMemoryModel("MapCounter") as any,
    availability,
    geo,
    files,
    { models: {} } as any,
    { create: async () => undefined } as any,
    faces,
  );
  await availability.set(SUPER, { countryCode: "HT", feature: "delivery", stage: "public" });
  await availability.set(SUPER, { countryCode: "HT", feature: "courier_registration", stage: "public" });
  const ZONE = {
    name: "Ouanaminthe", kind: "commune", countryCode: "HT", commune: "Ouanaminthe", services: ["package"], vehicles: ["motorcycle"], currency: "HTG",
    pricing: { baseFee: 100, perKm: 50, minFee: 150, maxDistanceKm: 15 }, hours: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: "00:00", close: "23:59" })),
  };
  await d.saveZone(SUPER, null, ZONE);
  const zoneId = String((d.zones as any).docs[0]._id);
  await d.saveApplication(C1, null, { firstName: "Jean", lastName: "Pierre", phone: "+509 3700 0000", commune: "Ouanaminthe", vehicle: { type: "motorcycle", plate: "AB-1" }, emergencyContact: { name: "Marie", phone: "+509 3800 0000" } });
  for (const k of ["id", "photo", "license", "vehicle_registration"]) await d.uploadDocument(C1, k, file());
  await d.submitApplication(C1, null);
  const cid = String((d.couriers as any).docs[0]._id);
  await d.reviewCourier(SUPER, cid, { action: "approve", zoneIds: [zoneId] });
  await d.setOnline(C1, true);
  await d.saveZone(SUPER, zoneId, { ...ZONE, active: true });
  return { d, faces, stored };
}

const order = (over: any = {}) => ({
  pickup: { ...A }, dropoff: { ...B }, sender: { name: "Ana", phone: "+509 3100 0000" }, recipient: { name: "Paul", phone: "+509 3200 0000" },
  service: "package", vehicle: "motorcycle", package: { category: "small_parcel" }, prohibitedConfirmed: true, ...over,
});

async function photo(t: Awaited<ReturnType<typeof setup>>, user: string, step: string, at?: Date) {
  await t.faces.consent(user, FACE_CONSENT_VERSION);
  const { challengeId } = await t.faces.start(user, step, at);
  return (await t.faces.capture(user, step, challengeId, face(), at)).photoId;
}

describe("delivery face photos", () => {
  it("are on by default; only delivery managers change the rules, within limits", async () => {
    const t = await setup();
    expect(await t.faces.settings()).toMatchObject({ enabled: true, customerOnOrder: true, courierSteps: ["accept", "pickup", "deliver"], retentionDays: 90 });
    await expect(t.faces.saveSettings(SECURITY, { enabled: true, retentionDays: 30 })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(t.faces.saveSettings(MANAGER, { enabled: true, retentionDays: 3 })).rejects.toBeInstanceOf(BadRequestException);
    await expect(t.faces.saveSettings(MANAGER, { enabled: true, retentionDays: 1000 })).rejects.toBeInstanceOf(BadRequestException);
    const s = await t.faces.saveSettings(MANAGER, { enabled: true, customerOnOrder: true, courierSteps: ["pickup", "deliver", "bogus"], retentionDays: 45 });
    expect(s).toMatchObject({ retentionDays: 45, courierSteps: ["pickup", "deliver"], canManage: true });
    expect((await t.faces.status(C1)).required).toEqual({ order: true, accept: false, pickup: true, deliver: true });
  });

  it("need the notice accepted and a new photo from the in-app camera", async () => {
    const t = await setup();
    await expect(t.faces.start(CUSTOMER, "order")).rejects.toBeInstanceOf(ForbiddenException);
    await expect(t.faces.capture(CUSTOMER, "order", id(), face())).rejects.toBeInstanceOf(ForbiddenException);
    await expect(t.faces.consent(CUSTOMER, "old")).rejects.toBeInstanceOf(BadRequestException);
    await t.faces.consent(CUSTOMER, FACE_CONSENT_VERSION);
    await expect(t.faces.start(CUSTOMER, "selfie")).rejects.toBeInstanceOf(BadRequestException);
    const ch = async () => (await t.faces.start(CUSTOMER, "order")).challengeId;
    // Gallery and other-app pictures are refused.
    expect(hasExif(galleryJpeg())).toBe(true);
    expect(hasExif(jfif())).toBe(false);
    await expect(t.faces.capture(CUSTOMER, "order", await ch(), face(galleryJpeg()))).rejects.toThrow("gallery");
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    await expect(t.faces.capture(CUSTOMER, "order", await ch(), { buffer: png, mimetype: "image/png", size: png.length })).rejects.toThrow("gallery");
    await expect(t.faces.capture(CUSTOMER, "order", await ch(), { ...face(), buffer: Buffer.from("not a photo") })).rejects.toThrow("gallery");
    // The camera has to be opened in the app shortly before: no challenge, someone else's, the wrong step, or older than 2 minutes.
    await expect(t.faces.capture(CUSTOMER, "order", id(), face())).rejects.toThrow("opened too long ago");
    await t.faces.consent(C1, FACE_CONSENT_VERSION);
    await expect(t.faces.capture(CUSTOMER, "order", (await t.faces.start(C1, "order")).challengeId, face())).rejects.toThrow("opened too long ago");
    await expect(t.faces.capture(CUSTOMER, "order", (await t.faces.start(CUSTOMER, "accept")).challengeId, face())).rejects.toThrow("opened too long ago");
    const early = (await t.faces.start(CUSTOMER, "order", new Date(Date.now() - 3 * 60_000))).challengeId;
    await expect(t.faces.capture(CUSTOMER, "order", early, face())).rejects.toThrow("opened too long ago");
    // A good photo is stored privately; the same picture or the same camera session can't be used again.
    const c = await ch();
    const pic = jfif();
    const r = await t.faces.capture(CUSTOMER, "order", c, face(pic));
    expect(r.photoId).toBeTruthy();
    expect(t.stored.size).toBe(1);
    expect([...t.stored][0]).toMatch(new RegExp(`^delivery/faces/${CUSTOMER}/`));
    await expect(t.faces.capture(CUSTOMER, "order", await ch(), face(pic))).rejects.toThrow("already used");
    await expect(t.faces.capture(CUSTOMER, "order", c, face())).rejects.toThrow("opened too long ago");
  });

  it("customers can't order without their own fresh, unused photo", async () => {
    const t = await setup();
    const q = await t.d.quote(CUSTOMER, null, order());
    const body = (over: any = {}) => order({ idempotencyKey: "key-face-0001", expectedTotal: q.price.total, ...over });
    await expect(t.d.create(CUSTOMER, null, body())).rejects.toThrow("face");
    const someoneElse = await photo(t, C1, "order");
    await expect(t.d.create(CUSTOMER, null, body({ facePhotoId: someoneElse }))).rejects.toThrow("expired or was already used");
    const stale = await photo(t, CUSTOMER, "order", new Date(Date.now() - 20 * 60_000));
    await expect(t.d.create(CUSTOMER, null, body({ facePhotoId: stale }))).rejects.toThrow("expired");
    const p = await photo(t, CUSTOMER, "order");
    // A failed order (wrong price) gives the photo back.
    await expect(t.d.create(CUSTOMER, null, body({ facePhotoId: p, expectedTotal: 1 }))).rejects.toBeInstanceOf(ConflictException);
    const r = await t.d.create(CUSTOMER, null, body({ facePhotoId: p }));
    expect(r.duplicate).toBe(false);
    // The same request again returns the order without a new photo.
    expect((await t.d.create(CUSTOMER, null, body())).duplicate).toBe(true);
    await expect(t.d.create(CUSTOMER, null, body({ idempotencyKey: "key-face-0002", facePhotoId: p }))).rejects.toThrow("already used");
    const list = await t.faces.forOrder(SECURITY, r.order.id);
    expect(list.items).toHaveLength(1);
    expect(list.items[0]).toMatchObject({ role: "customer", step: "order", held: false, deleted: false });
    expect(JSON.stringify(list)).not.toContain("delivery/faces"); // storage keys never leave the server
    // The customer view never includes photos.
    expect(JSON.stringify(await t.d.getMine(CUSTOMER, r.order.id))).not.toContain("face");
  });

  it("couriers need a photo to accept, pick up and deliver; a wrong code doesn't use it up", async () => {
    const t = await setup();
    const q = await t.d.quote(CUSTOMER, null, order());
    const r = await t.d.create(CUSTOMER, null, order({ idempotencyKey: "key-face-0003", expectedTotal: q.price.total, facePhotoId: await photo(t, CUSTOMER, "order") }));
    await expect(t.d.accept(C1, r.order.id)).rejects.toThrow("face");
    await t.d.accept(C1, r.order.id, { facePhotoId: await photo(t, C1, "accept") });
    await t.d.advance(C1, r.order.id, { status: "approaching_pickup" }); // no photo for in-between steps
    await expect(t.d.advance(C1, r.order.id, { status: "picked_up" })).rejects.toThrow("face");
    await expect(t.d.advance(C1, r.order.id, { status: "picked_up", facePhotoId: await photo(t, C1, "deliver") })).rejects.toThrow("expired or was already used"); // wrong step
    await t.d.advance(C1, r.order.id, { status: "picked_up", facePhotoId: await photo(t, C1, "pickup") });
    const p = await photo(t, C1, "deliver");
    const wrong = r.order.code === "000000" ? "111111" : "000000";
    await expect(t.d.advance(C1, r.order.id, { status: "delivered", code: wrong, facePhotoId: p })).rejects.toThrow("isn't right");
    const done: any = await t.d.advance(C1, r.order.id, { status: "delivered", code: r.order.code, facePhotoId: p });
    expect(done.status).toBe("delivered");
    expect((await t.faces.forOrder(SECURITY, r.order.id)).items.map((x: any) => x.step)).toEqual(["order", "accept", "pickup", "deliver"]);
  });

  it("no photo is asked for when Fockis turns the check off", async () => {
    const t = await setup();
    await t.faces.saveSettings(MANAGER, { enabled: false, customerOnOrder: true, courierSteps: ["accept"], retentionDays: 90 });
    const q = await t.d.quote(CUSTOMER, null, order());
    const r = await t.d.create(CUSTOMER, null, order({ idempotencyKey: "key-face-0004", expectedTotal: q.price.total }));
    await t.d.accept(C1, r.order.id);
    expect((await t.faces.status(CUSTOMER)).required).toEqual({ order: false, accept: false, pickup: false, deliver: false });
  });

  it("only security staff open photos, every view is recorded, and holds need a reason", async () => {
    const t = await setup();
    const q = await t.d.quote(CUSTOMER, null, order());
    const r = await t.d.create(CUSTOMER, null, order({ idempotencyKey: "key-face-0005", expectedTotal: q.price.total, facePhotoId: await photo(t, CUSTOMER, "order") }));
    const list = await t.faces.forOrder(MANAGER, r.order.id);
    expect(list.canView).toBe(false);
    const pid = list.items[0].id;
    await expect(t.faces.open(MANAGER, r.order.id, pid)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(t.faces.forOrder({ id: id(), role: "admin", permissions: [] } as any, r.order.id)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(t.faces.open(SECURITY, id(), pid)).rejects.toBeInstanceOf(NotFoundException); // photo of another order
    expect((await t.faces.open(SECURITY, r.order.id, pid)).url).toMatch(/^https:\/\/signed\/delivery\/faces\//);
    expect((await t.faces.forOrder(SECURITY, r.order.id)).items[0].views).toBe(1);
    await expect(t.faces.hold(SECURITY, r.order.id, pid, { hold: true })).rejects.toBeInstanceOf(BadRequestException);
    const held = await t.faces.hold(SECURITY, r.order.id, pid, { hold: true, note: "Customer complaint #12" });
    expect(held.items[0]).toMatchObject({ held: true, holdNote: "Customer complaint #12", deletesAt: null });
  });

  it("are deleted after the retention period set by admins, unless held; unused photos go after an hour", async () => {
    const t = await setup();
    const q = await t.d.quote(CUSTOMER, null, order());
    const day = 86_400_000;
    const old = new Date(Date.now() - 40 * day);
    // Two orders with photos taken 40 days ago (claimed while fresh at that time).
    const ids: string[] = [];
    for (const k of ["key-face-0006", "key-face-0007"]) {
      const p = await photo(t, CUSTOMER, "order", old);
      await t.faces.claim(CUSTOMER, "order", p, old);
      const o = await t.d.create(CUSTOMER, null, order({ idempotencyKey: k, expectedTotal: q.price.total, facePhotoId: await photo(t, CUSTOMER, "order") }));
      await t.faces.link(p, o.order.id);
      ids.push(o.order.id);
    }
    const unused = await photo(t, CUSTOMER, "order", new Date(Date.now() - 2 * 60 * 60_000));
    const first = (await t.faces.forOrder(SECURITY, ids[0])).items.find((x: any) => x.takenAt === old.toISOString())!;
    await t.faces.hold(SECURITY, ids[0], first.id, { hold: true, note: "Police request" });
    // 90 days: nothing old enough except the unused photo.
    expect((await t.faces.cleanup()).deleted).toBe(1);
    expect((t.faces.photos as any).docs.find((x: any) => String(x._id) === unused).deletedAt).toBeTruthy();
    // Admin shortens the period to 30 days: the 40-day-old photo goes, the held one stays.
    await t.faces.saveSettings(MANAGER, { enabled: true, customerOnOrder: true, courierSteps: ["accept", "pickup", "deliver"], retentionDays: 30 });
    expect((await t.faces.cleanup()).deleted).toBe(1);
    const a = (await t.faces.forOrder(SECURITY, ids[0])).items.find((x: any) => x.id === first.id)!;
    const b = (await t.faces.forOrder(SECURITY, ids[1])).items.find((x: any) => x.takenAt === old.toISOString())!;
    expect(a).toMatchObject({ held: true, deleted: false });
    expect(b).toMatchObject({ deleted: true });
    await expect(t.faces.open(SECURITY, ids[1], b.id)).rejects.toBeInstanceOf(NotFoundException);
    // Storage holds only the photos still kept: the held one and the two recent ones.
    expect(t.stored.size).toBe(3);
  });
});
