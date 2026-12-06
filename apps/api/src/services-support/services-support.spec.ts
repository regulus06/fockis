jest.mock("../notifications/notifications.service", () => ({ NotificationsService: class {} }));
jest.mock("../events/registrations/registration-mailer", () => ({ RegistrationMailer: class {} }));
jest.mock("../uploads/cloud-storage.service", () => ({ CloudStorageService: class {} }));
jest.mock("../support/services/support-attachments.service", () => ({ SupportAttachmentsService: class {} }));

import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { Types } from "mongoose";

import { fakeModel } from "../org/invitations/invitations.fake";
import { SsAdminService } from "./ss-admin.service";
import { SsBookingService } from "./ss-booking.service";
import { SsCasesService, sanitizeUrl } from "./ss-cases.service";
import { SsPublicService } from "./ss-public.service";
import { cleanPage, defaultPage } from "./ss.page";
import { SS_MODELS } from "./ss.schemas";
import { SsStore } from "./ss.store";

const rows = (m: unknown): any[] => (m as { rows: any[] }).rows;
/** The four required consent boxes, checked by the customer. */
const OK = { accuracy: true, processing: true, contact: true, terms: true };
const STAFF = new Types.ObjectId().toHexString();
const ORG_ADMIN = new Types.ObjectId().toHexString();
const CUSTOMER = new Types.ObjectId().toHexString();
const ALL = ["services_support.view", "services_support.manage", "services_support.reply", "services_support.notes", "services_support.customers", "services_support.page.edit", "services_support.page.publish", "services_support.catalog", "services_support.export"];
const staff = { id: STAFF, role: "admin", permissions: ALL };
/** An organization administrator: organization roles give no platform permission. */
const orgAdmin = { id: ORG_ADMIN, role: "user", permissions: [] };

async function setup(mailOk = true) {
  const models: Record<string, any> = {
    User: fakeModel(),
    HelpArticle: fakeModel([["slug"]]),
    AdminRole: fakeModel(),
    AuditLog: fakeModel(),
    [SS_MODELS.availability]: fakeModel(),
    [SS_MODELS.availabilityDay]: fakeModel([["date"]]),
    [SS_MODELS.booking]: fakeModel([["holdHash"]]),
    [SS_MODELS.slotCounter]: fakeModel(),
  };
  models.User.rows.push({ _id: new Types.ObjectId(STAFF), firstName: "Rose", lastName: "Agent", role: "admin", isActive: true }, { _id: new Types.ObjectId(CUSTOMER), firstName: "Jean", lastName: "Pierre", email: "jean@example.org" });
  const notified: any[] = [];
  const mails: any[] = [];
  const mailer = { ok: mailOk, send: async (m: any) => (mails.push(m), mailer.ok) };
  const store = new SsStore(
    fakeModel([["reference"], ["dedupeKey"]]),
    fakeModel(),
    fakeModel([["slug"]]),
    fakeModel([["_id"]]),
    fakeModel([["version"]]),
    fakeModel([["_id"]]),
    fakeModel([["dedupeKey"]]),
    fakeModel(),
    { models } as any,
    { create: async (n: any) => notified.push(n) } as any,
    mailer as any,
  );
  const stored: any[] = [];
  const files = {
    upload: async (owner: string, f: any) => {
      const key = `support/u/${owner}/${stored.length}.png`;
      stored.push(key);
      return { key, name: f.originalname ?? "file.png", mimeType: f.mimetype, size: f.size };
    },
    link: async (allowed: any[], key: string) => {
      if (!allowed.some((a) => a.key === key)) throw new Error("not found");
      return { url: `https://signed/${key}` };
    },
  };
  const cases = new SsCasesService(store, {} as any, files as any);
  const pub = new SsPublicService(store, cases, new SsBookingService(store));
  const admin = new SsAdminService(store, cases);
  await store.seed();
  return { store, cases, pub, admin, models, notified, mails, mailer };
}

const serviceForm = (store: SsStore, over: Record<string, any> = {}) =>
  (store.services as any).rows.slice(0, 2).map((x: any) => String(x._id)) &&
  ({
    firstName: "Marie",
    lastName: "Joseph",
    email: "marie@example.org",
    customerType: "church",
    name: "Église de Ouanaminthe",
    serviceIds: (store.services as any).rows.slice(0, 2).map((x: any) => String(x._id)),
    description: "We need a website and Smart Check-in for Sunday services.",
    consents: OK,
    ...over,
  } as Record<string, any>);

describe("public page", () => {
  it("is seeded with the original design, the ten services and the FAQs", async () => {
    const t = await setup();
    const p = await t.pub.page(null, false);
    expect(p.config.sections.map((s: any) => s.type)).toEqual(["hero", "primary_cards", "secondary_cards", "org_banner", "services_faq", "how_it_works", "cta"]);
    expect(p.config.sections[0].heading).toBe("We're here to help you.");
    expect(p.services).toHaveLength(10);
    expect(p.faqs.map((f: any) => f.question)[0]).toBe("Is this the official Fockis Support Center?");
    expect(p.canEdit).toBe(false);
  });

  it("only App Admins with the page permission see the editing toolbar — not organization administrators", async () => {
    const t = await setup();
    expect((await t.pub.page(staff, false)).canEdit).toBe(true);
    expect((await t.pub.page(orgAdmin, false)).canEdit).toBe(false);
    await expect(t.admin.pageSave(orgAdmin, { config: defaultPage() })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("draft changes stay off the live page until published; versions can be restored", async () => {
    const t = await setup();
    const cfg = defaultPage();
    cfg.sections[0].heading = "How can we help today?";
    await t.admin.pageSave(staff, { config: cfg });
    expect((await t.pub.page(null, false)).config.sections[0].heading).toBe("We're here to help you.");
    expect((await t.pub.page(orgAdmin, true)).config.sections[0].heading).toBe("We're here to help you."); // preview needs the permission
    expect((await t.pub.page(staff, true)).config.sections[0].heading).toBe("How can we help today?");
    await t.admin.pagePublish(staff, { summary: "New heading" });
    expect((await t.pub.page(null, false)).config.sections[0].heading).toBe("How can we help today?");
    await t.admin.pageRestore(staff, { version: 1 });
    await t.admin.pagePublish(staff, {});
    const live = await t.pub.page(null, false);
    expect(live.config.sections[0].heading).toBe("We're here to help you.");
    expect(live.version).toBe(3);
  });

  it("refuses scripts, unknown sections, foreign images and bad colors", () => {
    const c = defaultPage();
    c.sections[1].cards[0].to = "javascript:alert(1)";
    c.sections[0].imageUrl = "https://evil.example/x.png";
    c.sections[0].gradientFrom = "red;background:url(x)";
    c.sections.push({ id: "x", type: "html", html: "<script>" });
    const clean = cleanPage(c);
    expect(clean.sections[1].cards[0].to).toBe("/support");
    expect(clean.sections[0].imageUrl).toBe("/support-assets/support-agent.svg");
    expect(clean.sections[0].gradientFrom).toBe("#0a2a8f");
    expect(clean.sections.some((s: any) => s.type === "html")).toBe(false);
  });

  it("public search returns published services and FAQs only", async () => {
    const t = await setup();
    rows(t.models.HelpArticle).push({ _id: new Types.ObjectId(), slug: "draft-x", kind: "faq", title: "Smart Check-in secret draft", summary: "", status: "draft" });
    const r = await t.pub.search("smart check-in", "all");
    expect(r.results.map((x: any) => x.title)).toContain("Smart Check-in");
    expect(r.results.map((x: any) => x.title)).not.toContain("Smart Check-in secret draft");
  });
});

describe("service requests and tickets", () => {
  it("a guest service request gets FK-SR-000001, a confirmation email and reaches the Fockis team only", async () => {
    const t = await setup();
    const r = await t.pub.submit("service_request", serviceForm(t.store), [], { userId: null });
    expect(r).toMatchObject({ reference: "FK-SR-000001", status: "new", duplicate: false, services: ["Website Creation", "Business Setup"] });
    expect(t.mails).toHaveLength(1);
    expect(t.mails[0].subject).toBe("We Have Received Your Service Request — Fockis");
    expect(rows(t.store.emails)[0].status).toBe("sent");
    expect(t.notified.map((n) => n.recipientId)).toEqual([STAFF]);
    expect(t.notified.some((n) => n.recipientId === ORG_ADMIN)).toBe(false);
    expect(rows(t.models.User)).toHaveLength(2); // no account created
  });

  it("the same submission twice creates one request and one email", async () => {
    const t = await setup();
    const a = await t.pub.submit("service_request", serviceForm(t.store), [], { userId: null });
    const b = await t.pub.submit("service_request", serviceForm(t.store), [], { userId: null });
    expect(b).toMatchObject({ reference: a.reference, duplicate: true });
    expect(rows(t.store.cases)).toHaveLength(1);
    expect(t.mails).toHaveLength(1);
  });

  it("requires consent and valid input", async () => {
    const t = await setup();
    await expect(t.pub.submit("service_request", serviceForm(t.store, { consents: { ...OK, terms: false } }), [], { userId: null })).rejects.toBeInstanceOf(BadRequestException);
    await expect(t.pub.submit("ticket", { firstName: "A", email: "bad", subject: "x", description: "y", consents: OK }, [], { userId: null })).rejects.toBeInstanceOf(BadRequestException);
  });

  it("a ticket is FK-ST-…, keeps the affected organization as a reference only, and strips secrets from the page address", async () => {
    const t = await setup();
    const orgId = new Types.ObjectId().toHexString();
    const r = await t.pub.submit(
      "ticket",
      { firstName: "Jean", email: "jean@example.org", subject: "Our page does not load", description: "The church page shows a blank screen.", platform: "church_pages", category: "page_not_loading", pageUrl: "https://fockis.com/organizations/1?token=abc&tab=info", affectedEntityType: "organization", affectedEntityId: orgId, urgency: "urgent", consents: OK },
      [],
      { userId: CUSTOMER },
    );
    expect(r.reference).toBe("FK-ST-000001");
    const c = rows(t.store.cases)[0];
    expect(c.ticket.pageUrl).toBe("https://fockis.com/organizations/1?token=%5Bremoved%5D&tab=info");
    expect(String(c.affectedEntityId)).toBe(orgId);
    expect(c.supportScope).toBe("PLATFORM");
    // The organization's administrator has no platform permission: no access.
    await expect(t.admin.get(orgAdmin, String(c._id))).rejects.toBeInstanceOf(ForbiddenException);
    expect(sanitizeUrl("javascript:alert(1)")).toBe("");
  });

  it("an email failure never undoes the request; it is retried", async () => {
    const t = await setup(false);
    const r = await t.pub.submit("contact", { firstName: "Ana", email: "ana@example.org", subject: "Hello", message: "A question about Fockis.", consents: OK }, [], { userId: null });
    expect(r.reference).toBe("FK-CI-000001");
    const log = rows(t.store.emails)[0];
    expect(log).toMatchObject({ status: "pending", attempts: 1 });
    t.mailer.ok = true;
    await t.store.retryEmails(new Date(Date.now() + 2 * 60000));
    expect(rows(t.store.emails)[0]).toMatchObject({ status: "sent", attempts: 2 });
  });
});

describe("tracking and conversation", () => {
  it("guests verify with a code; private notes never reach the customer", async () => {
    const t = await setup();
    const r = await t.pub.submit("service_request", serviceForm(t.store), [], { userId: null });
    const generic = await t.pub.requestCode({ reference: "FK-SR-000099", email: "marie@example.org" });
    const real = await t.pub.requestCode({ reference: r.reference, email: "MARIE@example.org" });
    expect(real).toEqual(generic);
    const code = /is (\d{6})\./.exec(t.mails[t.mails.length - 1].text)![1];
    await expect(t.pub.verifyCode({ reference: r.reference, email: "marie@example.org", code: code === "111111" ? "222222" : "111111" })).rejects.toBeInstanceOf(BadRequestException);
    const { token } = await t.pub.verifyCode({ reference: r.reference, email: "marie@example.org", code });

    await t.admin.note(staff, r.id, { body: "Customer seems unsure about budget — call Tuesday." });
    await t.admin.update(staff, r.id, { status: "under_review", publicNote: "We are reviewing your request.", privateReason: "Waiting for Rose" });
    await t.admin.reply(staff, r.id, { body: "Hello Marie, when can we call you?" }, []);
    const view: any = await t.pub.tracked(token);
    const json = JSON.stringify(view);
    expect(json).not.toMatch(/budget — call Tuesday|Waiting for Rose/);
    expect(view.messages.map((m: any) => m.body)).toEqual(["Hello Marie, when can we call you?"]);
    expect(view.history.map((h: any) => h.status)).toEqual(["new", "under_review"]);
    expect(t.mails.some((m) => /budget/.test(m.text))).toBe(false);

    await t.pub.trackedReply(token, { body: "Any morning works." }, []);
    const admin: any = await t.admin.get(staff, r.id);
    expect(admin.messages.map((m: any) => m.author)).toEqual(["agent", "customer"]);
    expect(admin.notes).toHaveLength(1);
  });

  it("a signed-in customer sees only their own requests; a resolved ticket can be reopened", async () => {
    const t = await setup();
    const r = await t.pub.submit("ticket", { firstName: "Jean", email: "jean@example.org", subject: "Cannot upload photos", description: "Uploads fail with an error.", consents: OK }, [], { userId: CUSTOMER });
    expect((await t.pub.mine(CUSTOMER, {})).items).toHaveLength(1);
    expect((await t.pub.mine(ORG_ADMIN, {})).items).toHaveLength(0);
    await expect(t.pub.mineOne(ORG_ADMIN, r.id)).rejects.toThrow();
    await t.admin.update(staff, r.id, { status: "resolved", publicNote: "Fixed the upload limit." });
    const v: any = await t.pub.mineAction(CUSTOMER, r.id, "reopen", { reason: "Still failing for videos." });
    expect(v.status).toBe("reopened");
  });
});

describe("staff registration and consultations", () => {
  it("registers customer information without creating an account, then a draft request submitted on their behalf", async () => {
    const t = await setup();
    const cust: any = await t.admin.saveCustomer(staff, null, { firstName: "Paul", phone: "+509 3000 0000", entityName: "Boutique Paul", customerType: "business", visitDate: "2026-12-01", visitLocation: "Cap-Haïtien", visitSummary: "Needs an online store", privateNote: "Prefers WhatsApp", consent: true }, []);
    expect(cust.visits).toHaveLength(1);
    expect(cust.notes).toHaveLength(1);
    expect(rows(t.models.User)).toHaveLength(2);
    const r = await t.admin.create(staff, "service_request", { status: "draft", customerId: cust.id, firstName: "Paul", phone: "+509 3000 0000", email: "paul@example.org", serviceIds: [String(rows(t.store.services)[4]._id)], description: "Online store with delivery.", source: "physical_visit", consent: true }, []);
    expect(r.status).toBe("draft");
    expect(t.mails).toHaveLength(0);
    await t.admin.submitDraft(staff, r.id);
    expect(t.mails.map((m) => m.subject)).toEqual(["Fockis Service Request Received — FK-SR-000001"]);
    const c = rows(t.store.cases)[0];
    expect(c).toMatchObject({ status: "new", source: "physical_visit" });
  });

  it("prevents double-booking the same representative", async () => {
    const t = await setup();
    const day = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    const a = await t.pub.submit("consultation", { firstName: "A", email: "a@example.org", description: "Website plans", preferredDate: day, preferredTime: "10:00", timeZone: "America/New_York", method: "online", consents: OK }, [], { userId: null });
    const b = await t.pub.submit("consultation", { firstName: "B", email: "b@example.org", description: "Store setup", preferredDate: day, preferredTime: "10:00", timeZone: "America/New_York", method: "telephone", consents: OK }, [], { userId: null });
    const start = `${day}T15:00:00.000Z`;
    await t.admin.update(staff, a.id, { assignedTo: STAFF, consultation: { startsAt: start, durationMinutes: 30 } });
    await expect(t.admin.update(staff, b.id, { assignedTo: STAFF, consultation: { startsAt: `${day}T15:15:00.000Z`, durationMinutes: 30 } })).rejects.toBeInstanceOf(BadRequestException);
    const ok: any = await t.admin.update(staff, b.id, { assignedTo: STAFF, consultation: { startsAt: `${day}T15:30:00.000Z`, durationMinutes: 30 } });
    expect(ok.status).toBe("confirmed");
  });
});

describe("organization demonstration requests (Organizations Showcase)", () => {
  const demo = (over: Record<string, any> = {}) => ({
    consultationType: "organization_demo",
    firstName: "Lucie",
    lastName: "Noel",
    email: "lucie@example.org",
    name: "Église de la Grâce",
    category: "faith",
    position: "Secretary",
    country: "Haiti",
    description: "Organization Demonstration Request\nOrganization: Église de la Grâce",
    preferredDate: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10),
    preferredTime: "14:00",
    timeZone: "America/Port-au-Prince",
    method: "fockis_meeting",
    consents: OK,
    ...over,
  });

  it("a guest's request is saved as a real consultation, confirmed by email and alerted to the team", async () => {
    const t = await setup();
    const r: any = await t.pub.submit("consultation", demo(), [], { userId: null });
    expect(r.reference).toMatch(/^FK-CS-\d{6}$/);
    expect(r.status).toBe("requested");
    const c = rows(t.store.cases)[0];
    expect(c.consultation).toMatchObject({ type: "Organization Demonstration", method: "fockis_meeting", startsAt: null });
    expect(c.entity).toMatchObject({ name: "Église de la Grâce", category: "faith", customerType: "organization" });
    expect(c.title).toBe("Organization demonstration — Église de la Grâce");
    await new Promise((res) => setImmediate(res));
    expect(t.mails.length).toBeGreaterThan(0);
    expect(t.notified.length).toBeGreaterThan(0);
  });

  it("requires the organization name and one of the 13 categories", async () => {
    const t = await setup();
    await expect(t.pub.submit("consultation", demo({ name: "" }), [], { userId: null })).rejects.toBeInstanceOf(BadRequestException);
    await expect(t.pub.submit("consultation", demo({ category: "casino" }), [], { userId: null })).rejects.toBeInstanceOf(BadRequestException);
    await expect(t.pub.submit("consultation", demo({ consents: {} }), [], { userId: null })).rejects.toBeInstanceOf(BadRequestException);
  });

  it("Demonstration Requests lists only demonstration requests, with totals; other consultations are unchanged", async () => {
    const t = await setup();
    await t.pub.submit("consultation", demo(), [], { userId: null });
    await t.pub.submit("consultation", { firstName: "B", email: "b@example.org", description: "Store setup", consultationType: "General", preferredDate: demo().preferredDate, preferredTime: "10:00", method: "online", consents: OK }, [], { userId: null });
    const list: any = await t.admin.list(staff, { demo: "1" });
    expect(list.items.map((x: any) => x.title)).toEqual(["Organization demonstration — Église de la Grâce"]);
    expect(list.items[0].demo).toBe(true);
    expect(list.demoCounts).toMatchObject({ total: 1, requested: 1, confirmed: 0 });
    const all: any = await t.admin.list(staff, { kind: "consultation" });
    expect(all.items).toHaveLength(2);
    expect(all.demoCounts).toBeUndefined();
    await expect(t.admin.list(orgAdmin, { demo: "1" })).rejects.toBeInstanceOf(ForbiddenException);
  });
});
