jest.mock("../notifications/notifications.service", () => ({ NotificationsService: class {} }));
jest.mock("../events/registrations/registration-mailer", () => ({ RegistrationMailer: class {} }));
jest.mock("../uploads/cloud-storage.service", () => ({ CloudStorageService: class {} }));
jest.mock("../support/services/support-attachments.service", () => ({ SupportAttachmentsService: class {} }));

import { Types } from "mongoose";

import { fakeModel } from "../org/invitations/invitations.fake";
import { SsBookingService } from "./ss-booking.service";
import { SsCasesService } from "./ss-cases.service";
import { SsPublicService } from "./ss-public.service";
import { REMOTE_ASSIST_RELEASES, SsRemoteService, remoteEligibility } from "./ss-remote.service";
import { CATALOG_V2 } from "./ss.catalog";
import { SS_MODELS } from "./ss.schemas";
import { SsStore } from "./ss.store";

const OK = { accuracy: true, processing: true, contact: true, terms: true };
const ADULT = new Types.ObjectId().toHexString();
const TEEN = new Types.ObjectId().toHexString();
const NO_DOB = new Types.ObjectId().toHexString();
const OTHER = new Types.ObjectId().toHexString();
const TECH = new Types.ObjectId().toHexString();

const ymd = (yearsAgo: number) => {
  const d = new Date();
  return `${d.getUTCFullYear() - yearsAgo}-01-01`;
};

function model(unique: string[][] = []) {
  const m = fakeModel(unique);
  const count = m.countDocuments;
  m.countDocuments = (f: any) => {
    const p = count(f);
    return { exec: () => p, then: (a: any, b: any) => p.then(a, b) };
  };
  return m;
}

async function setup() {
  const models: Record<string, any> = {
    User: fakeModel(),
    HelpArticle: fakeModel([["slug"]]),
    AdminRole: fakeModel(),
    AuditLog: fakeModel(),
    [SS_MODELS.category]: fakeModel([["slug"]]),
    [SS_MODELS.availability]: fakeModel(),
    [SS_MODELS.availabilityDay]: fakeModel([["date"]]),
    [SS_MODELS.booking]: fakeModel([["holdHash"]]),
    [SS_MODELS.slotCounter]: fakeModel(),
    [SS_MODELS.remoteDevice]: model(),
    [SS_MODELS.remoteAccess]: model([["reference"]]),
  };
  models.User.rows.push(
    { _id: new Types.ObjectId(ADULT), firstName: "Jean", lastName: "Pierre", email: "jean@example.org", birthDate: ymd(35), countryCode: "HT" },
    { _id: new Types.ObjectId(TEEN), firstName: "Tina", email: "tina@example.org", birthDate: ymd(15), countryCode: "US" },
    { _id: new Types.ObjectId(NO_DOB), firstName: "Old", email: "old@example.org", birthDate: "" },
    { _id: new Types.ObjectId(OTHER), firstName: "Other", email: "other@example.org", birthDate: ymd(40) },
    { _id: new Types.ObjectId(TECH), firstName: "Rose", lastName: "Agent", role: "it_technician", isActive: true, isSuperAdmin: false, mfaEnabled: true, permissions: ["services_support.view"] },
  );
  const notes: any[] = [];
  const store = new SsStore(model([["reference"], ["dedupeKey"]]), fakeModel(), fakeModel([["slug"]]), fakeModel([["_id"]]), fakeModel([["version"]]), fakeModel([["_id"]]), fakeModel([["dedupeKey"]]), fakeModel(), { models } as any, { create: async (n: any) => void notes.push(n) } as any, { send: async () => true } as any);
  (store as any).staffWith = async () => [TECH];
  const files = { upload: async () => ({ key: "k", name: "f", mimeType: "image/png", size: 1 }), link: async () => ({ url: "u" }) };
  const cases = new SsCasesService(store, {} as any, files as any);
  const pub = new SsPublicService(store, cases, new SsBookingService(store));
  const remote = new SsRemoteService(store);
  await store.seed();
  return { store, pub, remote, models, notes, devices: models[SS_MODELS.remoteDevice], access: models[SS_MODELS.remoteAccess] };
}

async function request(t: any, over: Record<string, any> = {}) {
  const dev = t.devices.rows.find((d: any) => String(d.userId) === ADULT && !d.removedAt);
  const created = await t.access.create({
    reference: `RA-${Math.random().toString(36).slice(2, 8)}`,
    customerId: new Types.ObjectId(ADULT),
    caseId: new Types.ObjectId(),
    caseReference: "FK-SR-000101",
    deviceId: dev._id,
    technicianId: new Types.ObjectId(TECH),
    requestedById: new Types.ObjectId(TECH),
    reason: "Check the slow startup",
    permissions: ["screen_view", "remote_control", "file_transfer"],
    approvedPermissions: [],
    durationMinutes: 45,
    status: "pending",
    expiresAt: new Date(Date.now() + 3_600_000),
    history: [],
    ...over,
  });
  return String(created._id);
}

describe("Remote Assist info", () => {
  it("offers no download while nothing is released and lists platforms as coming soon", async () => {
    const t = await setup();
    const info = await t.remote.info(null);
    expect(REMOTE_ASSIST_RELEASES).toEqual([]);
    expect(info.appReleased).toBe(false);
    expect(info.releases).toEqual([]);
    expect(info.platforms.every((p: any) => p.status === "coming_soon")).toBe(true);
    expect(info.platforms.find((p: any) => p.os === "ios")!.planned).toEqual(["screen_view"]);
    expect(info.eligibility).toEqual({ eligible: false, reason: "sign_in" });
  });

  it("is for adults only: teens and accounts without a date of birth can't use it", async () => {
    const t = await setup();
    expect((await t.remote.info(ADULT)).eligibility.eligible).toBe(true);
    expect((await t.remote.info(TEEN)).eligibility).toEqual({ eligible: false, reason: "adults_only" });
    expect((await t.remote.info(NO_DOB)).eligibility).toEqual({ eligible: false, reason: "date_of_birth_needed" });
    expect(remoteEligibility(null).reason).toBe("sign_in");
  });
});

describe("My Devices", () => {
  it("registers, renames and removes the caller's own devices without granting any access", async () => {
    const t = await setup();
    const r = await t.remote.registerDevice(ADULT, { name: "Office laptop", type: "laptop", os: "windows", osVersion: "11", serial: "SHOULD-NOT-BE-KEPT" });
    expect(r.items).toHaveLength(1);
    expect(r.items[0]).toMatchObject({ name: "Office laptop", os: "windows", appVersion: "", connection: "app_not_installed", activeSession: false });
    expect(t.devices.rows[0].serial).toBeUndefined();
    expect(t.access.rows).toHaveLength(0);
    const id = r.items[0].id;
    await expect(t.remote.renameDevice(OTHER, id, { name: "Mine now" })).rejects.toMatchObject({ status: 404 });
    expect((await t.remote.renameDevice(ADULT, id, { name: "Work PC" })).items[0].name).toBe("Work PC");
    expect((await t.remote.devices(OTHER)).items).toHaveLength(0);
    await expect(t.remote.removeDevice(OTHER, id)).rejects.toMatchObject({ status: 404 });
    expect((await t.remote.removeDevice(ADULT, id)).items).toHaveLength(0);
    expect(t.devices.rows[0].removedAt).toBeInstanceOf(Date);
  });

  it("needs a name and caps the number of devices", async () => {
    const t = await setup();
    await expect(t.remote.registerDevice(ADULT, { name: "" })).rejects.toMatchObject({ status: 400 });
    for (let i = 0; i < 10; i += 1) await t.remote.registerDevice(ADULT, { name: `Device ${i}` });
    await expect(t.remote.registerDevice(ADULT, { name: "One too many" })).rejects.toMatchObject({ status: 409 });
    await expect(t.remote.devices(null)).rejects.toMatchObject({ status: 403 });
  });
});

describe("Access requests", () => {
  it("approves only the ticked permissions, always with screen viewing, for this request only", async () => {
    const t = await setup();
    await t.remote.registerDevice(ADULT, { name: "Laptop", os: "windows" });
    const id = await request(t);
    const list = await t.remote.accessRequests(ADULT);
    expect(list.counts.pending).toBe(1);
    expect(list.items[0].technician).toMatchObject({ name: "Rose Agent", verified: true });
    await expect(t.remote.decide(ADULT, id, "approve", { permissions: ["remote_control"] })).rejects.toMatchObject({ status: 400 });
    const r = await t.remote.decide(ADULT, id, "approve", { permissions: ["screen_view", "clipboard", "camera"] });
    expect(r.items[0]).toMatchObject({ status: "approved", approvedPermissions: ["screen_view"] });
    await expect(t.remote.decide(ADULT, id, "approve", { permissions: ["screen_view"] })).rejects.toMatchObject({ status: 409 });
    expect(t.notes.some((n) => /Remote access approved/.test(n.title))).toBe(true);
    // Revoking ends it.
    expect((await t.remote.decide(ADULT, id, "revoke", {})).items[0].status).toBe("revoked");
  });

  it("never lets another customer see or answer a request", async () => {
    const t = await setup();
    await t.remote.registerDevice(ADULT, { name: "Laptop" });
    const id = await request(t);
    expect((await t.remote.accessRequests(OTHER)).items).toHaveLength(0);
    await expect(t.remote.decide(OTHER, id, "approve", { permissions: ["screen_view"] })).rejects.toMatchObject({ status: 404 });
  });

  it("expired requests can't be approved; the scheduler expires them too", async () => {
    const t = await setup();
    await t.remote.registerDevice(ADULT, { name: "Laptop" });
    const id = await request(t, { expiresAt: new Date(Date.now() - 1000) });
    await expect(t.remote.decide(ADULT, id, "approve", { permissions: ["screen_view"] })).rejects.toMatchObject({ status: 409 });
    expect(t.access.rows[0].status).toBe("expired");
    const id2 = await request(t, { expiresAt: new Date(Date.now() - 1000) });
    await t.store.expireRemoteAccess();
    expect(t.access.rows.find((r: any) => String(r._id) === id2).status).toBe("expired");
  });

  it("decline, report and asking for information are recorded; reports reach super admins", async () => {
    const t = await setup();
    await t.remote.registerDevice(ADULT, { name: "Laptop" });
    const a = await request(t);
    const b = await request(t);
    const c = await request(t);
    await expect(t.remote.decide(ADULT, a, "request_info", { message: "?" })).rejects.toMatchObject({ status: 400 });
    await t.remote.decide(ADULT, a, "request_info", { message: "Why do you need file transfer?" });
    // Still answerable after asking for information.
    await t.remote.decide(ADULT, a, "decline", {});
    await t.remote.decide(ADULT, b, "report", { message: "I did not ask for help" });
    const list = await t.remote.accessRequests(ADULT);
    expect(list.items.find((i: any) => i.id === a)!.status).toBe("declined");
    expect(list.items.find((i: any) => i.id === b)!.status).toBe("reported");
    expect(list.counts.declined).toBe(2);
    expect(list.counts.pending).toBe(1);
    await expect(t.remote.decide(ADULT, c, "hack", {})).rejects.toMatchObject({ status: 400 });
  });

  it("teen accounts can't approve; removing the device revokes its open requests", async () => {
    const t = await setup();
    await t.remote.registerDevice(ADULT, { name: "Laptop" });
    const id = await request(t);
    t.models.User.rows.find((u: any) => String(u._id) === ADULT).birthDate = ymd(16);
    await expect(t.remote.decide(ADULT, id, "approve", { permissions: ["screen_view"] })).rejects.toMatchObject({ status: 403 });
    t.models.User.rows.find((u: any) => String(u._id) === ADULT).birthDate = ymd(35);
    await t.remote.removeDevice(ADULT, String(t.devices.rows[0]._id));
    expect(t.access.rows[0].status).toBe("revoked");
  });
});

describe("Remote assistance request form", () => {
  const form = (over: Record<string, any> = {}) => ({
    remoteAssist: true,
    consents: OK,
    firstName: "Jean",
    lastName: "Pierre",
    email: "jean@example.org",
    customerType: "individual",
    description: "My computer is very slow since yesterday.",
    assistTypes: ["remote_troubleshooting"],
    deviceName: "Home PC",
    deviceType: "desktop",
    os: "windows",
    urgency: "high",
    timeZone: "America/Port-au-Prince",
    communication: "email",
    authorizationAck: true,
    ...over,
  });

  it("creates a service request with the details and never grants access", async () => {
    const t = await setup();
    const res: any = await t.pub.submit("service_request", form(), [], { userId: ADULT, ip: null });
    expect(res.reference).toMatch(/^FK-SR-/);
    const c = (t.store.cases as any).rows[0];
    expect(c.remoteAssist).toMatchObject({ assistTypes: ["remote_troubleshooting"], deviceName: "Home PC", os: "windows", accessGranted: false, authorizationAck: true });
    expect(c.title).toBe("Remote assistance: Remote troubleshooting");
    expect(c.priority).toBe("high");
    expect(t.access.rows).toHaveLength(0);
  });

  it("uses a registered device only if it belongs to the customer", async () => {
    const t = await setup();
    const mine = (await t.remote.registerDevice(ADULT, { name: "Laptop", os: "macos" })).items[0].id;
    const theirs = (await t.remote.registerDevice(OTHER, { name: "Theirs" })).items[0].id;
    await expect(t.pub.submit("service_request", form({ deviceId: theirs }), [], { userId: ADULT, ip: null })).rejects.toMatchObject({ status: 400 });
    await t.pub.submit("service_request", form({ deviceId: mine, description: "Different problem description here." }), [], { userId: ADULT, ip: null });
    expect((t.store.cases as any).rows[0].remoteAssist).toMatchObject({ deviceName: "Laptop", os: "macos" });
  });

  it("requires sign-in, an adult account, the acknowledgment and a kind of help", async () => {
    const t = await setup();
    await expect(t.pub.submit("service_request", form(), [], { userId: null, ip: null })).rejects.toMatchObject({ status: 403 });
    await expect(t.pub.submit("service_request", form(), [], { userId: TEEN, ip: null })).rejects.toMatchObject({ status: 403 });
    await expect(t.pub.submit("service_request", form(), [], { userId: NO_DOB, ip: null })).rejects.toMatchObject({ status: 403 });
    await expect(t.pub.submit("service_request", form({ authorizationAck: false }), [], { userId: ADULT, ip: null })).rejects.toMatchObject({ status: 400 });
    await expect(t.pub.submit("service_request", form({ assistTypes: [] }), [], { userId: ADULT, ip: null })).rejects.toMatchObject({ status: 400 });
    expect((t.store.cases as any).rows).toHaveLength(0);
  });
});

describe("catalog second pass", () => {
  it("adds Account Security and the missing services as drafts, once, without touching existing ones", async () => {
    const t = await setup();
    const cats = t.models[SS_MODELS.category].rows;
    expect(cats.find((c: any) => c.slug === "account-security")).toBeTruthy();
    const services = (t.store.services as any).rows;
    for (const name of CATALOG_V2.flatMap((c) => c.services)) {
      const row = services.find((s: any) => s.name === name);
      expect(row).toBeTruthy();
    }
    const added = services.filter((s: any) => s.order >= 2000 && s.slug !== "portfolio-career-development");
    expect(added.every((s: any) => s.status === "draft" && s.pricing.amount === null)).toBe(true);
    const before = services.length;
    await t.store.seed();
    expect((t.store.services as any).rows).toHaveLength(before);
  });
});
