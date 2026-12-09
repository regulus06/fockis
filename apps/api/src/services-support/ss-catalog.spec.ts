jest.mock("../notifications/notifications.service", () => ({ NotificationsService: class {} }));
jest.mock("../events/registrations/registration-mailer", () => ({ RegistrationMailer: class {} }));
jest.mock("../uploads/cloud-storage.service", () => ({ CloudStorageService: class {} }));
jest.mock("../support/services/support-attachments.service", () => ({ SupportAttachmentsService: class {} }));

import { BadRequestException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { Types } from "mongoose";

import { fakeModel } from "../org/invitations/invitations.fake";
import { SsAdminService } from "./ss-admin.service";
import { SsBookingService } from "./ss-booking.service";
import { SsCasesService } from "./ss-cases.service";
import { SsPublicService } from "./ss-public.service";
import { INITIAL_CATALOG, scheduleLines } from "./ss.catalog";
import { SS_MODELS } from "./ss.schemas";
import { SsStore } from "./ss.store";

const OK = { accuracy: true, processing: true, contact: true, terms: true };
const STAFF = new Types.ObjectId().toHexString();
const CUSTOMER = new Types.ObjectId().toHexString();
const OTHER = new Types.ObjectId().toHexString();
const ALL = ["services_support.view", "services_support.manage", "services_support.reply", "services_support.notes", "services_support.customers", "services_support.catalog"];
const staff = { id: STAFF, role: "admin", permissions: ALL };
const viewer = { id: new Types.ObjectId().toHexString(), role: "admin", permissions: ["services_support.view"] };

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
  };
  models.User.rows.push({ _id: new Types.ObjectId(STAFF), firstName: "Rose", lastName: "Agent", role: "admin", isActive: true }, { _id: new Types.ObjectId(CUSTOMER), firstName: "Jean", lastName: "Pierre", email: "jean@example.org" });
  const mailer = { send: async () => true };
  const store = new SsStore(fakeModel([["reference"], ["dedupeKey"]]), fakeModel(), fakeModel([["slug"]]), fakeModel([["_id"]]), fakeModel([["version"]]), fakeModel([["_id"]]), fakeModel([["dedupeKey"]]), fakeModel(), { models } as any, { create: async () => undefined } as any, mailer as any);
  const files = { upload: async () => ({ key: "k", name: "f", mimeType: "image/png", size: 1 }), link: async () => ({ url: "u" }) };
  const cases = new SsCasesService(store, {} as any, files as any);
  const pub = new SsPublicService(store, cases, new SsBookingService(store));
  const admin = new SsAdminService(store, cases);
  await store.seed();
  return { store, pub, admin, models, cats: models[SS_MODELS.category] };
}

const svc = (t: any, slug: string) => (t.store.services as any).rows.find((r: any) => r.slug === slug);
async function publish(t: any, slug: string, over: Record<string, any> = {}) {
  const s = svc(t, slug);
  await t.admin.saveService(staff, String(s._id), { ...s, categoryId: s.categoryId ? String(s.categoryId) : null, status: "published", summary: "Ready", ...over });
  return svc(t, slug);
}

describe("initial catalog", () => {
  it("adds the published Portfolio & Career Development service once, without a price", async () => {
    const t = await setup();
    const s = svc(t, "portfolio-career-development");
    expect(s).toMatchObject({ status: "published", pricing: { mode: "quote", amount: null, note: "Free & paid options" } });
    expect(t.cats.rows.find((c: any) => c.slug === "portfolio-career")?.name).toBe("Portfolio & Career Development");
    await t.store.seedPortfolioService();
    expect((t.store.services as any).rows.filter((r: any) => r.slug === "portfolio-career-development")).toHaveLength(1);
    const pub = await t.pub.catalog({});
    expect(pub.items.map((x: any) => x.slug)).toContain("portfolio-career-development");
    expect((await t.pub.serviceBySlug("portfolio-career-development")).name).toBe("Portfolio & Career Development");
  });

  it("creates the 10 categories and their services as unpublished drafts without prices — once", async () => {
    const t = await setup();
    expect(t.cats.rows.map((c: any) => c.name).slice(0, INITIAL_CATALOG.length)).toEqual(INITIAL_CATALOG.map((c) => c.name));
    // Second pass (IT Support & Remote Assist): Account Security is added after the originals.
    expect(t.cats.rows.map((c: any) => c.slug).slice(INITIAL_CATALOG.length)).toEqual(["account-security", "portfolio-career"]);
    // (The Portfolio & Career Development service is the one published exception.)
    const drafts = (t.store.services as any).rows.filter((r: any) => r.categoryId && r.slug !== "portfolio-career-development");
    expect(drafts.length).toBeGreaterThan(70);
    expect(drafts.every((r: any) => r.status === "draft" && r.pricing.amount === null)).toBe(true);
    await t.store.seed();
    expect((t.store.services as any).rows.filter((r: any) => r.categoryId && r.slug !== "portfolio-career-development")).toHaveLength(drafts.length);
    // The ten original published services are untouched.
    expect((t.store.services as any).rows.filter((r: any) => r.status === "published" && r.slug !== "portfolio-career-development")).toHaveLength(10);
  });

  it("administrative assistance carries the 'not legal/medical/financial advice' notice", async () => {
    const t = await setup();
    expect(svc(t, "online-form-assistance").agreement).toMatch(/not legal, immigration, medical or financial advice/);
  });

  it("drafts never reach customers; a category appears only when it has a visible service", async () => {
    const t = await setup();
    const before = await t.pub.catalog({});
    expect(before.items.some((x: any) => x.slug === "computer-troubleshooting")).toBe(false);
    // Only the published Portfolio & Career Development category is visible before anything else is published.
    expect(before.categories.map((c: any) => c.slug)).toEqual(["portfolio-career"]);
    await expect(t.pub.serviceBySlug("computer-troubleshooting")).rejects.toBeInstanceOf(NotFoundException);
    await publish(t, "computer-troubleshooting", { popular: true });
    const after = await t.pub.catalog({});
    expect(after.categories.map((c: any) => c.name)).toEqual(["IT & Computer Support", "Portfolio & Career Development"]);
    expect(after.popular.map((x: any) => x.slug)).toEqual(["computer-troubleshooting"]);
  });
});

describe("public catalog", () => {
  it("filters by search, category, delivery, country, price and availability on the server", async () => {
    const t = await setup();
    await publish(t, "computer-troubleshooting", { deliveryMethods: ["remote"], countries: ["Haiti"], pricing: { mode: "hourly", amount: 25, currency: "USD" } });
    await publish(t, "router-configuration", { deliveryMethods: ["on_site"], pricing: { mode: "quote" } });
    await publish(t, "phishing-assistance", { status: "coming_soon" });
    const q = async (p: any) => (await t.pub.catalog(p)).items.map((x: any) => x.slug).filter((s: string) => ["computer-troubleshooting", "router-configuration", "phishing-assistance"].includes(s)).sort();
    expect(await q({ q: "router" })).toEqual(["router-configuration"]);
    expect(await q({ category: "network-wifi" })).toEqual(["router-configuration"]);
    expect(await q({ delivery: "remote" })).toEqual(["computer-troubleshooting"]);
    expect(await q({ country: "haiti" })).toEqual(["computer-troubleshooting", "router-configuration", "phishing-assistance"].sort()); // no country = everywhere
    expect(await q({ country: "france" })).toEqual(["phishing-assistance", "router-configuration"]);
    expect(await q({ price: "priced" })).toEqual(["computer-troubleshooting"]);
    expect(await q({ availability: "available" })).toEqual(["computer-troubleshooting", "router-configuration"]);
  });

  it("service page: real price, only configured actions, no request button when coming soon", async () => {
    const t = await setup();
    await publish(t, "computer-troubleshooting", { actions: ["request", "quote", "contact"], included: ["Diagnosis", "Fix"], pricing: { mode: "fixed", amount: 49.5, currency: "USD" } });
    await publish(t, "phishing-assistance", { status: "coming_soon", actions: ["request", "contact"] });
    const d = await t.pub.serviceBySlug("computer-troubleshooting");
    expect(d.pricing).toMatchObject({ mode: "fixed", amount: 49.5, currency: "USD" });
    expect(d.actions).toEqual(["request", "quote", "contact"]); // booking is not enabled → no "book"
    expect(d.included).toEqual(["Diagnosis", "Fix"]);
    const soon = await t.pub.serviceBySlug("phishing-assistance");
    expect(soon.requestable).toBe(false);
    expect(soon.actions).toEqual(["contact"]);
  });

  it("archived services and services of a hidden category are not shown", async () => {
    const t = await setup();
    const s = await publish(t, "computer-troubleshooting");
    const cat = t.cats.rows.find((c: any) => c.slug === "it-computer-support");
    await t.admin.saveCategory(staff, String(cat._id), { ...cat, active: false });
    expect((await t.pub.catalog({})).items.some((x: any) => x.id === String(s._id))).toBe(false);
    await expect(t.pub.serviceBySlug("computer-troubleshooting")).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe("catalog management", () => {
  it("validates prices and fields; only catalog managers may change the catalog", async () => {
    const t = await setup();
    await expect(t.admin.saveService(staff, null, { name: "X" })).rejects.toBeInstanceOf(BadRequestException);
    await expect(t.admin.saveService(staff, null, { name: "Paid help", pricing: { mode: "fixed" } })).rejects.toThrow("Enter the price.");
    await expect(t.admin.saveService(viewer, null, { name: "Paid help" })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(t.admin.saveCategory(viewer, null, { name: "New" })).rejects.toBeInstanceOf(ForbiddenException);
    const out = await t.admin.saveService(staff, null, { name: "Paid help", pricing: { mode: "fixed", amount: "30" }, deliveryMethods: ["remote", "teleport"], included: "One\nTwo\n\n" });
    const row = out.items.find((x: any) => x.name === "Paid help");
    expect(row).toMatchObject({ status: "draft", deliveryMethods: ["remote"], included: ["One", "Two"] });
    expect(row.pricing.amount).toBe(30);
  });

  it("creates, renames, hides and reorders categories; duplicates a service as a draft", async () => {
    const t = await setup();
    let out = await t.admin.saveCategory(staff, null, { name: "Smart Home", icon: "settings" });
    const c = out.categories.find((x: any) => x.name === "Smart Home");
    expect(c.slug).toBe("smart-home");
    out = await t.admin.reorderCategories(staff, { ids: [c.id, ...out.categories.filter((x: any) => x.id !== c.id).map((x: any) => x.id)] });
    expect(out.categories[0].name).toBe("Smart Home");
    const s = await publish(t, "computer-troubleshooting", { popular: true });
    out = await t.admin.duplicateService(staff, String(s._id));
    const copy = out.items.find((x: any) => x.name === "Computer troubleshooting (copy)");
    expect(copy).toMatchObject({ status: "draft", popular: false, categoryId: String(s.categoryId) });
    expect(t.models.AuditLog.rows.map((r: any) => r.action)).toEqual(expect.arrayContaining(["services_support.category_create", "services_support.category_reorder", "services_support.catalog_duplicate"]));
  });
});

describe("requests from the catalog", () => {
  const form = (over: any = {}) => ({ firstName: "Marie", lastName: "Joseph", email: "marie@example.org", customerType: "individual", description: "My computer will not start since yesterday.", consents: OK, ...over });

  it("keeps a snapshot of the service and price the customer saw", async () => {
    const t = await setup();
    const s = await publish(t, "computer-troubleshooting", { pricing: { mode: "hourly", amount: 25, currency: "USD" } });
    const r: any = await t.pub.submit("service_request", form({ serviceIds: [String(s._id)] }), [], { userId: null, ip: null });
    await t.admin.saveService(staff, String(s._id), { ...svc(t, "computer-troubleshooting"), categoryId: String(s.categoryId), pricing: { mode: "hourly", amount: 40, currency: "USD" } });
    const c = (t.store.cases as any).rows.find((x: any) => x.reference === r.reference);
    expect(c.serviceSnapshot[0]).toMatchObject({ name: "Computer troubleshooting", category: "IT & Computer Support", pricing: { mode: "hourly", amount: 25 } });
  });

  it("drafts and coming-soon services cannot be requested", async () => {
    const t = await setup();
    const d = svc(t, "router-configuration");
    await expect(t.pub.submit("service_request", form({ serviceIds: [String(d._id)] }), [], { userId: null, ip: null })).rejects.toBeInstanceOf(BadRequestException);
    const soon = await publish(t, "phishing-assistance", { status: "coming_soon" });
    await expect(t.pub.submit("service_request", form({ serviceIds: [String(soon._id)] }), [], { userId: null, ip: null })).rejects.toBeInstanceOf(BadRequestException);
  });

  it("a custom service request lands in the same request queue", async () => {
    const t = await setup();
    const r: any = await t.pub.submit("service_request", form({ custom: "true", title: "Set up cameras for our church", customService: "Security cameras" }), [], { userId: null, ip: null });
    const c = (t.store.cases as any).rows.find((x: any) => x.reference === r.reference);
    expect(c).toMatchObject({ kind: "service_request", customService: "Security cameras", title: "Set up cameras for our church" });
    expect(r.reference).toMatch(/^FK-SR-/);
  });
});

describe("Help & Support home", () => {
  it("shows availability and categories to guests; own counts only to the signed-in customer", async () => {
    const t = await setup();
    await publish(t, "computer-troubleshooting");
    const s = svc(t, "computer-troubleshooting");
    await t.pub.submit("service_request", { ...{ firstName: "Jean", lastName: "Pierre", email: "jean@example.org", customerType: "individual", description: "My computer is very slow every morning.", consents: OK }, serviceIds: [String(s._id)] }, [], { userId: CUSTOMER, ip: null });
    const guest = await t.pub.hub(null);
    expect(guest.mine).toBeNull();
    expect(guest.categories.map((c: any) => c.name)).toEqual(["IT & Computer Support", "Portfolio & Career Development"]);
    expect(guest.availability?.state).toBe("unavailable"); // booking not enabled yet
    const me = await t.pub.hub(CUSTOMER);
    expect(me.mine).toMatchObject({ open: 1 });
    expect(me.mine.recent[0].reference).toMatch(/^FK-SR-/);
    const other = await t.pub.hub(OTHER);
    expect(other.mine).toMatchObject({ open: 0, recent: [] });
  });

  it("schedule lines group days with the same hours", () => {
    const P = [{ open: "08:00", close: "20:00" }];
    expect(scheduleLines([1, 2, 3, 4, 5, 6].map((day) => ({ day, periods: P })))).toEqual(["Mon – Sat: 8:00 AM – 8:00 PM"]);
    expect(scheduleLines([{ day: 1, periods: P }, { day: 3, periods: P }, { day: 6, periods: [{ open: "09:00", close: "12:30" }] }])).toEqual(["Mon, Wed: 8:00 AM – 8:00 PM", "Sat: 9:00 AM – 12:30 PM"]);
    expect(scheduleLines([{ day: 0, periods: P }, { day: 1, periods: P }, { day: 2, periods: P }])).toEqual(["Mon, Tue, Sun: 8:00 AM – 8:00 PM"]);
  });
});
