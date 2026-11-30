jest.mock("../notifications/notifications.service", () => ({ NotificationsService: class {} }));
jest.mock("../events/registrations/registration-mailer", () => ({ RegistrationMailer: class {} }));
jest.mock("../uploads/cloud-storage.service", () => ({ CloudStorageService: class {} }));
jest.mock("../support/services/support-attachments.service", () => ({ SupportAttachmentsService: class {} }));
jest.mock("../admin/security/platform-security/account-security.service", () => ({ AccountSecurityService: class {} }));
jest.mock("../admin/security/platform-security/security-events.service", () => ({ SecurityEventsService: class {} }));
jest.mock("../admin/notifications/admin-notifications.gateway", () => ({ AdminNotificationsGateway: class {} }));

import { BadRequestException, ConflictException, ForbiddenException } from "@nestjs/common";
import { Types } from "mongoose";

import { fakeModel } from "../org/invitations/invitations.fake";
import { SsAdminService } from "./ss-admin.service";
import { SsCasesService, redactSecrets, safeSubject } from "./ss-cases.service";
import { SsDeskService } from "./ss-desk.service";
import { SS_MODELS } from "./ss.schemas";
import { SsStore } from "./ss.store";

const id = () => new Types.ObjectId().toHexString();
const ADMIN = id();
const OTHER = id();
const SUPER = id();
const SUPER2 = id();
const SPECIALIST = id();
const CUSTOMER_USER = id();
const ORG = id();

const BASE = ["services_support.view", "services_support.manage", "services_support.reply", "services_support.notes", "services_support.customers", "services_support.requests.create", "services_support.tickets.create", "services_support.accounts.search", "services_support.assign", "services_support.escalate"];
const admin = { id: ADMIN, role: "admin", permissions: BASE };
const other = { id: OTHER, role: "admin", permissions: BASE.filter((p) => p !== "services_support.manage") };
const superAdmin = { id: SUPER, role: "super_admin", isSuperAdmin: true, permissions: [] };
const superAdmin2 = { id: SUPER2, role: "super_admin", isSuperAdmin: true, permissions: [] };
/** An organization administrator: organization roles give no platform permission. */
const orgAdmin = { id: id(), role: "user", permissions: [] };
const yes = { reauthenticated: true, ip: "10.0.0.1", userAgent: "jest" };
const no = { reauthenticated: false };

async function setup() {
  const models: Record<string, any> = { User: fakeModel(), HelpArticle: fakeModel([["slug"]]), AdminRole: fakeModel(), AuditLog: fakeModel(), Organization: fakeModel(), Business: fakeModel(), [SS_MODELS.grant]: fakeModel() };
  const oidOf = (x: string) => new Types.ObjectId(x);
  models.User.rows.push(
    { _id: oidOf(ADMIN), firstName: "Rose", lastName: "Agent", role: "admin", isActive: true, online: true },
    { _id: oidOf(OTHER), firstName: "Paul", lastName: "Agent", role: "admin", isActive: true },
    { _id: oidOf(SPECIALIST), firstName: "Dave", lastName: "Specialist", role: "admin", isActive: true },
    { _id: oidOf(SUPER), firstName: "Super", lastName: "One", role: "super_admin", isSuperAdmin: true, isActive: true },
    { _id: oidOf(SUPER2), firstName: "Super", lastName: "Two", role: "super_admin", isSuperAdmin: true, isActive: true },
    { _id: oidOf(CUSTOMER_USER), firstName: "Jean", lastName: "Pierre", username: "jeanp", email: "jean@example.org", fockisId: "FK1234", isActive: true, password: "hash" },
  );
  models.Organization.rows.push({ _id: oidOf(ORG), name: "Église Bethel", organizationType: "church", status: "active" });
  const notified: any[] = [];
  const mails: any[] = [];
  const events: any[] = [];
  const signals: any[] = [];
  const security: any[] = [];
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
    { send: async (m: any) => (mails.push(m), true) } as any,
    { deliver: (userId: string, signal: any) => signals.push({ userId, signal }) } as any,
    { emit: (name: string, e: any) => events.push({ name, e }) } as any,
  );
  const removed: string[] = [];
  const files = {
    upload: async (owner: string, f: any) => ({ key: `support/staff/${owner}/${f.originalname}`, name: f.originalname, mimeType: f.mimetype, size: f.size }),
    link: async () => ({ url: "https://signed" }),
  };
  const storage = { uploadBuffer: async () => undefined, deleteObject: async (k: string) => removed.push(k) };
  const cases = new SsCasesService(store, storage as any, files as any);
  const desk = new SsDeskService(store, cases, undefined, { record: async (e: any) => (security.push(e), true) } as any);
  const adminSvc = new SsAdminService(store, cases);
  await store.seed();
  // RolePermissions has no "admin" baseline in this fake world; list the staff explicitly.
  (store as any).staffCache = [{ at: Date.now(), perm: "services_support.view", ids: [ADMIN, OTHER, SPECIALIST, SUPER, SUPER2] }, { at: Date.now(), perm: "services_support.manage", ids: [ADMIN, SUPER, SUPER2] }, { at: Date.now(), perm: "services_support.assign", ids: [ADMIN, SUPER] }];
  const svc = (store.services as any).rows;
  return { store, cases, desk, adminSvc, models, notified, mails, events, signals, security, removed, svc };
}

const key = () => `k-${Math.random().toString(36).slice(2)}-${Date.now()}`;
const serviceForm = (t: Awaited<ReturnType<typeof setup>>, over: Record<string, any> = {}) => ({
  serviceIds: [String(t.svc[0]._id)],
  title: "Church website",
  description: "Create the church website with Smart Check-in for Sunday services.",
  objectives: "Members find service times.",
  priority: "normal",
  source: "physical_visit",
  firstName: "Marie",
  lastName: "Joseph",
  email: "marie@example.org",
  phone: "+509 3712 0000",
  customerType: "church",
  name: "Église de Ouanaminthe",
  consent: true,
  notify: { email: true, inApp: true, team: true },
  ...over,
});
const ticketForm = (over: Record<string, any> = {}) => ({
  category: "website_not_loading",
  subject: "Organization website not loading",
  description: "The public page shows a blank screen since this morning. password=hunter2 was shared by the customer.",
  module: "organization_pages",
  priority: "urgent",
  frequency: "every_time",
  device: "smartphone",
  accountType: "church",
  affected: { refType: "organization", refId: ORG },
  firstName: "Marie",
  email: "marie@example.org",
  consent: true,
  notify: { email: true, team: true },
  ...over,
});

describe("administrative forms — permissions", () => {
  it("options need a create permission; organization administrators get nothing", async () => {
    const t = await setup();
    const o = await t.desk.options(admin);
    expect(o.services.length).toBeGreaterThanOrEqual(10);
    expect(o.categories.map((c) => c.label)).toContain("Login & Authentication");
    expect(o.staff.find((s) => s.id === ADMIN)?.online).toBe(true);
    await expect(t.desk.options(orgAdmin)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(t.desk.submit(orgAdmin, "ticket", ticketForm({ submissionKey: key() }), [])).rejects.toBeInstanceOf(ForbiddenException);
    await expect(t.desk.searchAccounts(orgAdmin, "jean", "")).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe("drafts", () => {
  it("save, resume, update and submit — drafts notify nobody, send no email and never escalate", async () => {
    const t = await setup();
    const d = await t.desk.saveDraft(admin, "service_request", null, { ...serviceForm(t), description: "", draftStep: 2, privateNote: "Met at the church office." }, [{ originalname: "logo.png", mimetype: "image/png", size: 10, buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]) } as any]);
    expect(d.status).toBe("draft");
    expect(d.draftStep).toBe(2);
    expect(d.files).toHaveLength(1);
    expect(t.mails).toHaveLength(0);
    expect(t.notified).toHaveLength(0);
    expect(t.events).toHaveLength(0);
    const row = (t.store.cases as any).rows[0];
    row.createdAt = new Date(Date.now() - 3600000);
    await t.store.escalate(new Date());
    expect((t.store.cases as any).rows[0].escalation.level).toBe(0);
    expect((await t.desk.live(admin, {})).items).toHaveLength(0);

    // Resume exactly where it was left.
    const back = await t.desk.getDraft(admin, d.id);
    expect(back.data.privateNote).toBe("Met at the church office.");
    expect(back.data.contact.firstName).toBe("Marie");
    // Another administrator cannot change someone else's draft.
    await expect(t.desk.saveDraft(other, "service_request", d.id, serviceForm(t), [])).rejects.toBeInstanceOf(ForbiddenException);
    // Update: remove the file, keep the rest.
    const upd = await t.desk.saveDraft(admin, "service_request", d.id, { ...serviceForm(t), keepFiles: [] }, []);
    expect(upd.files).toHaveLength(0);
    expect(t.removed).toHaveLength(1);
    expect((await t.desk.drafts(admin, {})).items).toHaveLength(1);

    const k = key();
    const r = await t.desk.submit(admin, "service_request", { ...serviceForm(t), draftId: d.id, submissionKey: k, assignMode: "me" }, []);
    expect(r.reference).toBe(d.reference);
    expect(r.status).toBe("assigned");
    expect(t.mails).toHaveLength(1);
    expect(t.mails[0].subject).toBe(`Fockis Service Request Received — ${d.reference}`);
    expect(t.mails[0].text).toContain("Hello Marie Joseph,");
    expect(t.events.some((e) => e.e.title.startsWith("New service request"))).toBe(true);
    expect(t.signals.length).toBeGreaterThan(0);
    // The signals carry no customer data.
    expect(JSON.stringify(t.signals)).not.toMatch(/Marie|example\.org/);
    expect((await t.desk.drafts(admin, {})).items).toHaveLength(0);
  });

  it("only the owner deletes a draft; submitted requests cannot be deleted", async () => {
    const t = await setup();
    const d = await t.desk.saveDraft(admin, "ticket", null, ticketForm({ description: "" }), []);
    await expect(t.desk.deleteDraft(other, d.id)).rejects.toBeInstanceOf(ForbiddenException);
    expect((await t.desk.deleteDraft(admin, d.id)).deleted).toBe(true);
    const s = await t.desk.submit(admin, "ticket", ticketForm({ submissionKey: key() }), []);
    await expect(t.desk.deleteDraft(admin, s.id)).rejects.toBeInstanceOf(ConflictException);
  });
});

describe("submission", () => {
  it("the same submission key never creates a second request or a second email", async () => {
    const t = await setup();
    const k = key();
    const [a, b] = await Promise.all([t.desk.submit(admin, "service_request", serviceForm(t, { submissionKey: k }), []), t.desk.submit(admin, "service_request", serviceForm(t, { submissionKey: k }), [])]);
    expect(a.id).toBe(b.id);
    const again = await t.desk.submit(admin, "service_request", serviceForm(t, { submissionKey: k }), []);
    expect(again.duplicate).toBe(true);
    expect((t.store.cases as any).rows).toHaveLength(1);
    expect(t.mails).toHaveLength(1);
    expect(a.reference).toMatch(/^FK-SR-\d{6}$/);
  });

  it("validates required fields and the custom service description", async () => {
    const t = await setup();
    await expect(t.desk.submit(admin, "service_request", serviceForm(t, { serviceIds: [], submissionKey: key() }), [])).rejects.toBeInstanceOf(BadRequestException);
    await expect(t.desk.submit(admin, "service_request", serviceForm(t, { description: "short", submissionKey: key() }), [])).rejects.toBeInstanceOf(BadRequestException);
    const otherSvc = t.svc.find((x: any) => x.slug.startsWith("other"));
    await expect(t.desk.submit(admin, "service_request", serviceForm(t, { serviceIds: [String(otherSvc._id)], customService: "", submissionKey: key() }), [])).rejects.toThrow("Describe the custom service.");
    await expect(t.desk.submit(admin, "ticket", ticketForm({ subject: "x", submissionKey: key() }), [])).rejects.toBeInstanceOf(BadRequestException);
    await expect(t.desk.submit(admin, "service_request", serviceForm(t, { submissionKey: "bad" }), [])).rejects.toBeInstanceOf(BadRequestException);
  });

  it("registers a new customer record without creating any account, page or entity", async () => {
    const t = await setup();
    const users = t.models.User.rows.length;
    const orgs = t.models.Organization.rows.length;
    const r = await t.desk.submit(admin, "service_request", serviceForm(t, { registerCustomer: true, submissionKey: key() }), []);
    expect((t.store.customers as any).rows).toHaveLength(1);
    expect(String((t.store.cases as any).rows[0].customerId)).toBe(String((t.store.customers as any).rows[0]._id));
    expect(t.models.User.rows).toHaveLength(users);
    expect(t.models.Organization.rows).toHaveLength(orgs);
    expect(r.status).toBe("new");
  });

  it("no customer email without consent, or for internal platform tickets", async () => {
    const t = await setup();
    await t.desk.submit(admin, "service_request", serviceForm(t, { consent: false, submissionKey: key() }), []);
    await t.desk.submit(admin, "ticket", { category: "performance", subject: "Slow feed for everyone", description: "Feed takes 9 seconds to load across the platform.", internal: true, accountType: "platform", priority: "high", notify: { email: true }, submissionKey: key() }, []);
    expect(t.mails).toHaveLength(0);
    const internal = (t.store.cases as any).rows[1];
    expect(internal.internal).toBe(true);
    const conf = await t.desk.confirmation(admin, String(internal._id));
    expect(conf.email.status).toBe("not_applicable");
    expect(conf.customer).toBe("Internal platform problem");
  });
});

describe("support tickets", () => {
  it("removes secrets, keeps the organization for reference only, and alerts the team as urgent", async () => {
    const t = await setup();
    const r = await t.desk.submit(admin, "ticket", ticketForm({ steps: "Login with Authorization: Bearer abc.def.ghi then open the page", submissionKey: key() }), []);
    const c = (t.store.cases as any).rows[0];
    expect(r.reference).toMatch(/^FK-ST-\d{6}$/);
    expect(c.description).toContain("password=[removed]");
    expect(c.ticket.steps).toContain("Bearer [removed]");
    expect(c.supportScope).toBe("PLATFORM");
    expect(c.affectedAccount.name).toBe("Église Bethel");
    expect(String(c.affectedEntityId)).toBe(ORG);
    expect(c.ticket.module).toBe("organization_pages");
    expect(c.ticket.frequency).toBe("every_time");
    expect(t.mails[0].subject).toBe(`Fockis Support Ticket Received — ${r.reference}`);
    const alert = t.events.find((e) => e.e.title.startsWith("Urgent support ticket"));
    expect(alert.e.priority).toBe("critical");
    expect(alert.e.requiredPermissions).toEqual(["services_support.view"]);
    expect(JSON.stringify(alert.e)).not.toMatch(/marie@example/);
  });

  it("account search needs its permission and reveals no private data", async () => {
    const t = await setup();
    const res = await t.desk.searchAccounts(admin, "FK1234", "");
    expect(res.items[0].name).toBe("Jean Pierre");
    expect(res.items[0].email).toBe("je••@example.org");
    expect(JSON.stringify(res)).not.toContain("hash");
    expect((await t.desk.searchAccounts(admin, `https://fockis.com/organizations/${ORG}`, "")).items[0].name).toBe("Église Bethel");
    await expect(t.desk.searchAccounts(other, "x", "")).resolves.toBeDefined();
    await expect(t.desk.searchAccounts({ id: OTHER, permissions: ["services_support.view"] }, "jean", "")).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe("team collaboration", () => {
  it("only one administrator can claim a request; acknowledgment is tracked separately", async () => {
    const t = await setup();
    const r = await t.desk.submit(admin, "ticket", ticketForm({ submissionKey: key() }), []);
    const results = await Promise.allSettled([t.desk.claim(admin, r.id), t.desk.claim(other, r.id)]);
    expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect((results.find((x) => x.status === "rejected") as PromiseRejectedResult).reason).toBeInstanceOf(ConflictException);
    const c = (t.store.cases as any).rows[0];
    expect(c.status).toBe("assigned");
    expect(c.ack.at).toBeInstanceOf(Date);
    expect(t.events.some((e) => e.name === "admin.notification.resolved")).toBe(true);
  });

  it("escalates unacknowledged requests step by step and stops once acknowledged", async () => {
    const t = await setup();
    const r = await t.desk.submit(admin, "service_request", serviceForm(t, { submissionKey: key() }), []);
    const c = (t.store.cases as any).rows[0];
    const t0 = new Date(c.submittedAt).getTime();
    await t.store.escalate(new Date(t0 + 6 * 60000));
    expect(c.escalation.level).toBe(1);
    await t.store.escalate(new Date(t0 + 6 * 60000));
    expect(c.escalation.level).toBe(1);
    await t.store.escalate(new Date(t0 + 11 * 60000));
    expect(c.escalation.level).toBe(2);
    await t.desk.acknowledge(other, r.id);
    await t.store.escalate(new Date(t0 + 40 * 60000));
    expect(c.escalation.level).toBe(2);
    expect(c.ack.byName).toBe("Paul Agent");
  });

  it("urgent requests escalate faster and become overdue", async () => {
    const t = await setup();
    await t.desk.submit(admin, "ticket", ticketForm({ submissionKey: key() }), []);
    const c = (t.store.cases as any).rows[0];
    const t0 = new Date(c.submittedAt).getTime();
    for (const m of [2, 5, 8, 15]) await t.store.escalate(new Date(t0 + m * 60000 + 1000));
    expect(c.escalation.level).toBe(4);
    expect(c.escalation.overdue).toBe(true);
    expect(t.notified.some((n) => n.title.startsWith("Escalated to Super Admin"))).toBe(true);
  });

  it("the operations display shows safe summaries only", async () => {
    const t = await setup();
    await t.desk.submit(admin, "ticket", ticketForm({ subject: "Call me at +509 3712 0000 or marie@example.org", submissionKey: key() }), []);
    const live = await t.desk.live(admin, { display: "1" });
    const json = JSON.stringify(live);
    expect(live.items[0].reference).toMatch(/^FK-ST/);
    expect(json).not.toMatch(/marie@example|3712|Église|Marie/);
    expect(live.items[0].subject).toContain("[number]");
    expect(live.team).toBeUndefined();
    expect(live.items[0].assignedName).toBeUndefined();
  });
});

describe("delegated specialist access", () => {
  async function ticket(t: Awaited<ReturnType<typeof setup>>) {
    return t.desk.submit(admin, "ticket", ticketForm({ affected: { refType: "user", refId: CUSTOMER_USER }, accountType: "personal", submissionKey: key() }), []);
  }
  const grant = { specialistId: SPECIALIST, reason: "Inspect the broken page configuration.", mode: "view_only", permissions: ["view_page", "inspect_configuration"], duration: 60 };

  it("needs the Super Admin permission and a fresh password + two-factor confirmation", async () => {
    const t = await setup();
    const r = await ticket(t);
    await expect(t.desk.grantAccess(admin, r.id, grant, yes)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(t.desk.grantAccess(superAdmin, r.id, grant, no)).rejects.toMatchObject({ response: { code: "REAUTH_REQUIRED" } });
    await expect(t.desk.grantAccess(superAdmin, r.id, { ...grant, permissions: ["repair_configuration"] }, yes)).rejects.toThrow("View-only access");
    await expect(t.desk.grantAccess(superAdmin, r.id, { ...grant, specialistId: SUPER }, yes)).rejects.toBeInstanceOf(BadRequestException);
    const out = await t.desk.grantAccess(superAdmin, r.id, grant, yes);
    expect(out.items[0].status).toBe("active");
    expect(t.security.map((e) => e.action)).toContain("services_support.access_granted");
    expect(await t.desk.can(SPECIALIST, r.id, "view_page")).toBe(true);
    expect(await t.desk.can(SPECIALIST, r.id, "repair_configuration")).toBe(false);
    expect(await t.desk.can(OTHER, r.id, "view_page")).toBe(false);
    // The specialist sees the account summary through the grant; others without permission do not.
    const summary = await t.desk.accountSummary({ id: SPECIALIST, permissions: ["services_support.view"] }, r.id, yes);
    expect(summary.name).toBe("Jean Pierre");
    expect(JSON.stringify(summary)).not.toContain("hash");
    await expect(t.desk.accountSummary({ id: OTHER, permissions: ["services_support.view"] }, r.id, yes)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("extended access waits for a second Super Admin; revocation and expiry end it", async () => {
    const t = await setup();
    const r = await ticket(t);
    await expect(t.desk.grantAccess(superAdmin, r.id, { ...grant, duration: 1440 }, yes)).rejects.toThrow("justification");
    const out = await t.desk.grantAccess(superAdmin, r.id, { ...grant, duration: 1440, justification: "Production incident affecting the whole church page." }, yes);
    const g = out.items[0];
    expect(g.status).toBe("pending_approval");
    expect(await t.desk.can(SPECIALIST, r.id, "view_page")).toBe(false);
    await expect(t.desk.decideAccess(superAdmin, g.id, { approve: true }, yes)).rejects.toBeInstanceOf(ForbiddenException);
    await t.desk.decideAccess(superAdmin2, g.id, { approve: true }, yes);
    expect(await t.desk.can(SPECIALIST, r.id, "view_page")).toBe(true);
    await t.desk.revokeAccess(superAdmin, g.id, { reason: "Fixed" }, yes);
    expect(await t.desk.can(SPECIALIST, r.id, "view_page")).toBe(false);
    await expect(t.desk.revokeAccess(superAdmin, g.id, {}, yes)).rejects.toBeInstanceOf(ConflictException);
    // Records stay.
    expect((t.store.grants as any).rows).toHaveLength(1);

    const short = (await t.desk.grantAccess(superAdmin, r.id, grant, yes)).items.find((x: any) => x.status === "active");
    (t.store.grants as any).rows.find((x: any) => String(x._id) === short!.id).expiresAt = new Date(Date.now() - 1000);
    expect(await t.desk.can(SPECIALIST, r.id, "view_page")).toBe(false);
    await t.store.expireGrants(new Date());
    expect((t.store.grants as any).rows.find((x: any) => String(x._id) === short!.id).status).toBe("expired");
  });

  it("drafts never activate access", async () => {
    const t = await setup();
    const d = await t.desk.saveDraft(admin, "ticket", null, ticketForm({ affected: { refType: "user", refId: CUSTOMER_USER } }), []);
    await expect(t.desk.grantAccess(superAdmin, d.id, grant, yes)).rejects.toThrow("Drafts never activate access");
  });
});

describe("helpers", () => {
  it("redacts credentials and masks contact details", () => {
    expect(redactSecrets('{"password":"x1","token": "abc"} api_key=XYZ card 4111 1111 1111 1111')).toBe('{"password":"[removed]","token": "[removed]"} api_key=[removed] card [card number removed]');
    expect(safeSubject("Call +1 (305) 555-0100 or a@b.co https://x.y/z")).toBe("Call [number] or [email] [link]");
  });
});
