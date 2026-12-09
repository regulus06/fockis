/**
 * SsStore — what the Services & Support services share: collections,
 * reference numbers, signed tracking links, confirmation emails (logged,
 * de-duplicated, retried) and notifications to customers and to the Fockis
 * support team (never to organization administrators).
 */

import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from "@nestjs/common";
import { InjectConnection, InjectModel } from "@nestjs/mongoose";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "crypto";
import { Connection, Model, Types } from "mongoose";

import { EventEmitter2 } from "@nestjs/event-emitter";

import { AdminNotificationsGateway } from "../admin/notifications/admin-notifications.gateway";
import { ADMIN_NOTIFICATION_EVENT, ADMIN_NOTIFICATION_RESOLVED_EVENT } from "../admin/notifications/admin-notification.types";
import { RegistrationMailer } from "../events/registrations/registration-mailer";
import { NotificationsService } from "../notifications/notifications.service";
import { RolePermissions } from "../admin/rbac/role-permissions";
import { ESCALATION_MINUTES, FINAL_STATUSES, NOTIFICATION_TYPE, REFERENCE_PREFIX, SS, STATUS_LABEL, type CaseKind } from "./ss.constants";
import { DEFAULT_FAQS, DEFAULT_SERVICES, cleanPage, defaultPage } from "./ss.page";
import { ADMIN_ASSISTANCE_NOTE, CATALOG_V2, INITIAL_CATALOG, PORTFOLIO_CATEGORY, PORTFOLIO_SERVICE, slugify } from "./ss.catalog";
import { SS_MODELS, type Lean } from "./ss.schemas";
import { publicAppUrl } from "../config/public-url";

const PROCESS_SECRET = randomBytes(32).toString("hex");
const secret = () => process.env.SERVICES_SUPPORT_SECRET || process.env.JWT_SECRET || PROCESS_SECRET;

export const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Signed, expiring token: base64url(json).base64url(hmac). */
export function sign(payload: Record<string, unknown>, minutes: number): string {
  const body = Buffer.from(JSON.stringify({ ...payload, x: Date.now() + minutes * 60000 })).toString("base64url");
  const mac = createHmac("sha256", secret()).update(`ss.${body}`).digest().subarray(0, 18).toString("base64url");
  return `${body}.${mac}`;
}
export function verify(token: unknown): Record<string, any> | null {
  if (typeof token !== "string" || token.length > 600) return null;
  const [body, mac] = token.split(".");
  if (!body || !mac) return null;
  const expected = createHmac("sha256", secret()).update(`ss.${body}`).digest().subarray(0, 18);
  const got = Buffer.from(mac, "base64url");
  if (got.toString("base64url") !== mac || got.length !== expected.length || !timingSafeEqual(got, expected)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    return typeof p?.x === "number" && p.x > Date.now() ? p : null;
  } catch {
    return null;
  }
}

export const fullName = (c: Lean | null | undefined) => `${c?.firstName ?? ""} ${c?.lastName ?? ""}`.trim();
export const webOrigin = () => publicAppUrl();

@Injectable()
export class SsStore implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger("ServicesSupport");
  private timer: ReturnType<typeof setInterval> | null = null;
  private staffCache: { at: number; perm: string; ids: string[] }[] = [];

  constructor(
    @InjectModel(SS_MODELS.case) readonly cases: Model<any>,
    @InjectModel(SS_MODELS.customer) readonly customers: Model<any>,
    @InjectModel(SS_MODELS.service) readonly services: Model<any>,
    @InjectModel(SS_MODELS.page) readonly page: Model<any>,
    @InjectModel(SS_MODELS.version) readonly versions: Model<any>,
    @InjectModel(SS_MODELS.counter) readonly counters: Model<any>,
    @InjectModel(SS_MODELS.email) readonly emails: Model<any>,
    @InjectModel(SS_MODELS.track) readonly codes: Model<any>,
    @InjectConnection() readonly connection: Connection,
    @Optional() private readonly notifications?: NotificationsService,
    @Optional() private readonly mailer?: RegistrationMailer,
    @Optional() private readonly adminSocket?: AdminNotificationsGateway,
    @Optional() private readonly events?: EventEmitter2,
  ) {}

  /** Specialist access grants (registered with the other collections). */
  get grants(): Model<any> {
    return this.model(SS_MODELS.grant) as Model<any>;
  }

  model(name: string): Model<any> | null {
    return (this.connection.models[name] as Model<any>) ?? null;
  }

  /* ---------------------------------------------------------------- setup */

  async onModuleInit() {
    await this.seed().catch((e) => this.logger.warn(`Seeding skipped: ${String(e)}`));
    if (process.env.NODE_ENV === "test") return;
    this.timer = setInterval(() => void this.tick().catch(() => undefined), 60_000);
    this.timer.unref?.();
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** The original page, the ten services and the reference FAQs — only when missing. */
  async seed() {
    if (!(await this.services.countDocuments({}))) {
      await this.services.insertMany(
        DEFAULT_SERVICES.map(([slug, name, icon, summary], i) => ({ slug, name, icon, summary, order: i, status: "published", available: true, pricing: { mode: "quote", amount: null, currency: "USD", note: "" } })),
      );
    }
    const faqIds: string[] = [];
    const Help = this.model("HelpArticle");
    if (Help) {
      for (const [i, [slug, title, summary]] of DEFAULT_FAQS.entries()) {
        let doc = (await Help.findOne({ slug }).select("_id").lean().exec()) as Lean | null;
        if (!doc) doc = (await Help.create({ slug, kind: "faq", topic: "account", title, summary, status: "published", order: 100 + i, publishedAt: new Date(), keywords: ["fockis support", "services"] })).toObject();
        faqIds.push(String(doc!._id));
      }
    }
    await this.seedCatalog().catch((e) => this.logger.warn(`Catalog seeding skipped: ${String(e)}`));
    await this.seedCatalogV2().catch((e) => this.logger.warn(`Catalog v2 seeding skipped: ${String(e)}`));
    await this.seedPortfolioService().catch((e) => this.logger.warn(`Portfolio service seeding skipped: ${String(e)}`));
    const exists = await this.page.exists({ _id: "main" });
    if (!exists) {
      const cfg = defaultPage();
      const sf = cfg.sections.find((s: Lean) => s.type === "services_faq");
      if (sf) sf.faqIds = faqIds;
      const clean = cleanPage(cfg);
      await this.page.create({ _id: "main", draft: clean, published: clean, version: 1, publishedAt: new Date() });
      await this.versions.create({ version: 1, config: clean, summary: "Original design", publishedAt: new Date() });
    }
  }

  /** Service categories (registered with the other collections). */
  get categories(): Model<any> | null {
    return this.model(SS_MODELS.category);
  }

  /**
   * The initial catalog: categories plus UNPUBLISHED draft services without
   * prices. Runs once (a marker in the counters collection); an existing
   * service with the same address is never overwritten.
   */
  async seedCatalog() {
    const Cat = this.categories;
    if (!Cat) return;
    if (await this.counters.exists({ _id: "seed:catalog-v1" })) return;
    for (const [i, c] of INITIAL_CATALOG.entries()) {
      let cat = (await Cat.findOne({ slug: c.slug }).lean().exec()) as Lean | null;
      if (!cat) cat = (await Cat.create({ slug: c.slug, name: c.name, description: c.description, icon: c.icon, order: i, active: true })).toObject();
      for (const [j, name] of c.services.entries()) {
        const slug = slugify(name);
        if (await this.services.exists({ slug })) continue;
        await this.services.create({
          slug,
          name,
          icon: c.icon,
          summary: "",
          status: "draft",
          available: true,
          categoryId: cat!._id,
          order: 1000 + i * 50 + j,
          pricing: { mode: "quote", amount: null, currency: "USD", note: "" },
          actions: ["request"],
          agreement: c.slug === "administrative-assistance" ? ADMIN_ASSISTANCE_NOTE : "",
        });
      }
    }
    await this.counters.create({ _id: "seed:catalog-v1", seq: 0 });
  }

  /** Second pass: new category and services as drafts. Never overwrites anything. */
  async seedCatalogV2() {
    const Cat = this.categories;
    if (!Cat) return;
    if (await this.counters.exists({ _id: "seed:catalog-v2" })) return;
    const count = Number(await Cat.countDocuments({}));
    for (const [i, c] of CATALOG_V2.entries()) {
      let cat = (await Cat.findOne({ slug: c.slug }).lean().exec()) as Lean | null;
      if (!cat) cat = (await Cat.create({ slug: c.slug, name: c.name, description: c.description, icon: c.icon, order: count + i, active: true })).toObject();
      for (const [j, name] of c.services.entries()) {
        const slug = slugify(name);
        if (await this.services.exists({ slug })) continue;
        await this.services.create({
          slug,
          name,
          icon: c.icon,
          summary: "",
          status: "draft",
          available: true,
          categoryId: cat!._id,
          order: 2000 + i * 50 + j,
          pricing: { mode: "quote", amount: null, currency: "USD", note: "" },
          actions: ["request"],
          agreement: c.slug === "administrative-assistance" ? ADMIN_ASSISTANCE_NOTE : "",
        });
      }
    }
    await this.counters.create({ _id: "seed:catalog-v2", seq: 0 });
  }

  /** Adds the Portfolio & Career Development category and service once (never overwrites an edited one). */
  async seedPortfolioService() {
    const Cat = this.categories;
    if (!Cat) return;
    if (await this.counters.exists({ _id: "seed:portfolio-v1" })) return;
    let cat = (await Cat.findOne({ slug: PORTFOLIO_CATEGORY.slug }).lean().exec()) as Lean | null;
    if (!cat) cat = (await Cat.create({ ...PORTFOLIO_CATEGORY, order: Number(await Cat.countDocuments({})), active: true })).toObject();
    if (!(await this.services.exists({ slug: PORTFOLIO_SERVICE.slug }))) {
      await this.services.create({ ...PORTFOLIO_SERVICE, status: "published", available: true, categoryId: cat!._id, order: 3000, actions: ["request", "book"], deliveryMethods: ["remote"] });
    }
    await this.counters.create({ _id: "seed:portfolio-v1", seq: 0 });
  }

  async tick(now = new Date()) {
    await this.retryEmails(now);
    await this.overdueFollowUps(now);
    await this.escalate(now);
    await this.expireGrants(now);
    await this.expireRemoteAccess(now);
  }

  /* ----------------------------------------------------------- references */

  /** FK-SR-000128 … (atomic counter; the unique index is the final guard). */
  async nextReference(kind: CaseKind): Promise<string> {
    const prefix = REFERENCE_PREFIX[kind];
    const row = (await this.counters.findOneAndUpdate({ _id: prefix }, { $inc: { seq: 1 } }, { upsert: true, new: true }).lean().exec()) as Lean;
    return `${prefix}-${String(row.seq).padStart(6, "0")}`;
  }

  /* -------------------------------------------------------------- people */

  async userBrief(id: unknown): Promise<Lean | null> {
    const User = this.model("User");
    if (!User || !Types.ObjectId.isValid(String(id ?? ""))) return null;
    return (await User.findById(String(id)).select("firstName lastName username email phone profilePicture").lean().exec()) as Lean | null;
  }

  async names(ids: unknown[]): Promise<Map<string, string>> {
    const User = this.model("User");
    const valid = [...new Set(ids.filter(Boolean).map(String))].filter((x) => Types.ObjectId.isValid(x));
    if (!User || !valid.length) return new Map();
    const rows = (await User.find({ _id: { $in: valid } }).select("firstName lastName username").lean().exec()) as Lean[];
    return new Map(rows.map((r) => [String(r._id), `${r.firstName ?? ""} ${r.lastName ?? ""}`.trim() || r.username || "Staff"]));
  }

  /** Platform staff holding a permission (super admins included). Never organization administrators. */
  async staffWith(perm: string): Promise<string[]> {
    const hit = this.staffCache.find((c) => c.perm === perm && Date.now() - c.at < 5 * 60_000);
    if (hit) return hit.ids;
    const User = this.model("User");
    if (!User) return [];
    const Role = this.model("AdminRole");
    const roleIds = Role ? ((await Role.find({ isActive: { $ne: false }, permissions: perm }).select("_id").lean().exec()) as Lean[]).map((r) => r._id) : [];
    // Roles whose baseline includes the permission, users granted it directly, and custom admin roles.
    const roles = Object.entries(RolePermissions as Record<string, string[]>)
      .filter(([, list]) => (list as string[]).includes(perm))
      .map(([r]) => r);
    const rows = (await User.find({
      isActive: { $ne: false },
      $or: [{ isSuperAdmin: true }, { role: "super_admin" }, ...(roles.length ? [{ role: { $in: roles } }] : []), { permissions: perm }, ...(roleIds.length ? [{ adminRoleId: { $in: roleIds } }] : [])],
    })
      .select("_id")
      .limit(50)
      .lean()
      .exec()) as Lean[];
    const ids = rows.map((r) => String(r._id));
    this.staffCache = [...this.staffCache.filter((c) => c.perm !== perm), { at: Date.now(), perm, ids }];
    return ids;
  }

  async notify(userIds: unknown[], n: { title: string; message: string; link: string; entityId: string; entityType?: string }) {
    if (!this.notifications) return;
    for (const id of [...new Set(userIds.filter(Boolean).map(String))].filter((x) => Types.ObjectId.isValid(x))) {
      try {
        await this.notifications.create({ recipientId: id, type: NOTIFICATION_TYPE, title: n.title, message: n.message, link: n.link, entityId: n.entityId, entityType: n.entityType ?? "fockis_service_case" } as any);
      } catch (e) {
        this.logger.warn(`Notification to ${id} failed: ${String(e)}`);
      }
    }
  }

  /** The assigned representative, or everyone with the permission. */
  async notifyStaff(c: Lean, title: string, message: string, perm: string = SS.VIEW) {
    const to = c.assignedTo ? [String(c.assignedTo)] : await this.staffWith(perm);
    await this.notify(to, { title, message, link: `/admin/services-support/cases/${String(c._id)}`, entityId: String(c._id) });
  }

  /** Super Admins only (escalations, privileged-access approvals). */
  async superAdmins(): Promise<string[]> {
    const User = this.model("User");
    if (!User) return [];
    const rows = (await User.find({ isActive: { $ne: false }, $or: [{ isSuperAdmin: true }, { role: "super_admin" }] }).select("_id").limit(50).lean().exec()) as Lean[];
    return rows.map((r) => String(r._id));
  }

  /* ------------------------------------------------- real-time & team alerts */

  /**
   * "Something changed" signal to every support-team member's open admin
   * pages (authenticated /admin-notifications socket). Carries no customer
   * data: the pages re-read through the permission-checked API.
   */
  async broadcast(reason: string) {
    if (!this.adminSocket) return;
    for (const id of await this.staffWith(SS.VIEW)) this.adminSocket.deliver(id, { kind: "changed", category: "services_support", title: reason.slice(0, 80) });
  }

  /**
   * Admin Center notification (stored per recipient, pushed in real time,
   * re-checked against the reader's permissions). Same case = same
   * notification, escalated rather than duplicated. Falls back to the
   * regular notification center when the admin notifications module is absent.
   */
  async alertTeam(c: Lean, a: { title: string; message: string; priority: "low" | "medium" | "high" | "critical"; perms?: string[]; users?: string[]; type?: string; group?: string; link?: string }) {
    const link = a.link ?? (c._id ? `/admin/services-support/cases/${String(c._id)}` : "/admin/services-support/appointments");
    if (this.events && !a.users) {
      this.events.emit(ADMIN_NOTIFICATION_EVENT, {
        type: a.type ?? "services_support.case",
        category: "support",
        priority: a.priority,
        title: a.title.slice(0, 140),
        message: a.message.slice(0, 280),
        groupKey: a.group ?? `fockis_service_case:${String(c._id)}`,
        entityType: "fockis_service_case",
        entityId: String(c._id),
        link,
        requiredPermissions: a.perms ?? [SS.VIEW],
        actionRequired: true,
        metadata: { reference: c.reference ?? null, kind: c.kind ?? null },
      });
      return;
    }
    const to = a.users ?? (await this.staffWith((a.perms ?? [SS.VIEW])[0]));
    await this.notify(to, { title: a.title, message: a.message, link, entityId: String(c._id) });
  }

  /** The case needs no further "action required" alert (acknowledged). */
  resolveAlerts(c: Lean, byId: string) {
    this.events?.emit(ADMIN_NOTIFICATION_RESOLVED_EVENT, { entityType: "fockis_service_case", entityId: String(c._id), resolvedBy: byId });
  }

  /**
   * Unacknowledged requests: 1 reminder to the team, 2 support managers,
   * 3 Super Admins, 4 overdue. Stops as soon as someone acknowledges.
   * Each step is claimed atomically (one API instance acts once).
   */
  async escalate(now = new Date()) {
    const rows = (await this.cases
      .find({ submittedAt: { $ne: null }, "ack.at": null, "escalation.level": { $lt: 4 }, status: { $nin: [...FINAL_STATUSES, "draft"] } })
      .select("reference kind title priority submittedAt escalation assignedTo")
      .limit(100)
      .lean()
      .exec()) as Lean[];
    for (const c of rows) {
      const steps = c.priority === "urgent" ? ESCALATION_MINUTES.urgent : ESCALATION_MINUTES.normal;
      const waited = (now.getTime() - new Date(c.submittedAt).getTime()) / 60000;
      const level = Number(c.escalation?.level ?? 0);
      if (level >= 4 || waited < steps[level]) continue;
      const next = level + 1;
      const claimed = await this.cases
        .updateOne({ _id: c._id, "ack.at": null, "escalation.level": level }, { $set: { "escalation.level": next, "escalation.lastAt": now, ...(next === 4 ? { "escalation.overdue": true } : {}) } })
        .exec();
      if (!claimed.modifiedCount) continue;
      const label = c.kind === "ticket" ? "Support ticket" : c.kind === "service_request" ? "Service request" : "Request";
      const mins = Math.round(waited);
      if (next === 1) await this.alertTeam(c, { title: `Reminder: ${c.reference} is waiting`, message: `${label} not acknowledged for ${mins} minutes.`, priority: "high" });
      if (next === 2) await this.alertTeam(c, { title: `${c.reference} needs a manager`, message: `${label} not acknowledged for ${mins} minutes.`, priority: "high", perms: [SS.MANAGE], group: `fockis_service_case:${String(c._id)}:manager` });
      if (next === 3) await this.alertTeam(c, { title: `Escalated to Super Admin: ${c.reference}`, message: `${label} not acknowledged for ${mins} minutes.`, priority: "critical", users: await this.superAdmins() });
      if (next === 4) await this.alertTeam(c, { title: `Overdue: ${c.reference}`, message: `${label} still not acknowledged after ${mins} minutes.`, priority: "critical" });
      await this.broadcast("escalation");
    }
  }

  /** Grants end on time even when nobody revokes them. */
  async expireGrants(now = new Date()) {
    const G = this.grants;
    if (!G) return;
    const due = (await G.find({ status: "active", expiresAt: { $lte: now } }).select("_id caseId specialistId reference").limit(100).lean().exec()) as Lean[];
    for (const g of due) {
      const r = await G.updateOne({ _id: g._id, status: "active" }, { $set: { status: "expired" } }).exec();
      if (r.modifiedCount) await this.notify([g.specialistId], { title: `Access ended: ${g.reference}`, message: "Your temporary problem-specific access has expired.", link: `/admin/services-support/cases/${String(g.caseId)}`, entityId: String(g.caseId) });
    }
  }

  /** Remote Assist requests past their expiry can never be approved or used. */
  async expireRemoteAccess(now = new Date()) {
    const M = this.model(SS_MODELS.remoteAccess);
    if (!M) return;
    const due = (await M.find({ status: { $in: ["pending", "info_requested", "approved"] }, expiresAt: { $lte: now } }).select("_id technicianId reference caseId").limit(200).lean().exec()) as Lean[];
    for (const r of due) {
      const res = await M.updateOne({ _id: r._id, status: { $in: ["pending", "info_requested", "approved"] } }, { $set: { status: "expired" }, $push: { history: { at: now, by: "system", action: "expired" } } }).exec();
      if (res.modifiedCount) await this.notify([r.technicianId], { title: `Remote access expired: ${r.reference}`, message: "The authorization window ended.", link: `/admin/services-support/cases/${String(r.caseId)}`, entityId: String(r.caseId) });
    }
  }

  /* --------------------------------------------------------------- email */

  trackLink(c: Lean): string {
    return `${webOrigin()}/support/track?token=${encodeURIComponent(sign({ c: String(c._id), e: sha(String(c.contact?.email ?? "")) }, 60 * 24 * 30))}`;
  }

  /**
   * Queues an email once per dedupe key and tries to send it now. A failure
   * is logged and retried; it never undoes the submission.
   */
  async email(c: Lean | null, template: string, to: string, subject: string, lines: string[], button?: { label: string; url: string }, dedupe?: string) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(to ?? ""))) return null;
    const key = dedupe ?? `${template}:${c ? String(c._id) : sha(to + subject)}`;
    const text = [...lines, ...(button ? ["", `${button.label}: ${button.url}`] : [])].join("\n");
    const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.55;color:#1f2a44;max-width:600px">${lines
      .map((l) => (l ? `<p style="margin:0 0 12px">${esc(l)}</p>` : ""))
      .join("")}${button ? `<p style="margin:20px 0"><a href="${esc(button.url)}" style="background:#1450c8;color:#fff;padding:11px 20px;border-radius:8px;text-decoration:none;font-weight:bold">${esc(button.label)}</a></p>` : ""}</div>`;
    let row: Lean | null = null;
    try {
      row = (await this.emails.create({ caseId: c?._id ?? null, template, to, dedupeKey: key, subject, text, html, status: "pending", attempts: 0, nextAttemptAt: new Date() })).toObject();
    } catch (e: any) {
      if (e?.code === 11000) return (await this.emails.findOne({ dedupeKey: key }).lean().exec()) as Lean;
      throw e;
    }
    await this.deliver(row!);
    return row;
  }

  private async deliver(row: Lean) {
    let ok = false;
    let error = "";
    try {
      ok = this.mailer ? await this.mailer.send({ to: row.to, subject: row.subject, text: row.text, html: row.html }) : false;
      if (!ok) error = this.mailer ? "The mail provider did not accept the message (check MAIL_FROM / RESEND_API_KEY / SMTP settings)." : "Email is not configured.";
    } catch (e) {
      error = String(e).slice(0, 300);
    }
    const attempts = Number(row.attempts ?? 0) + 1;
    await this.emails
      .updateOne(
        { _id: row._id },
        ok
          ? { $set: { status: "sent", sentAt: new Date(), attempts, lastError: "", nextAttemptAt: null } }
          : { $set: { status: attempts >= 4 ? "failed" : "pending", attempts, lastError: error, nextAttemptAt: attempts >= 4 ? null : new Date(Date.now() + [1, 5, 30][attempts - 1] * 60000) } },
      )
      .exec();
  }

  async retryEmails(now = new Date()) {
    const due = (await this.emails.find({ status: "pending", nextAttemptAt: { $lte: now } }).limit(20).lean().exec()) as Lean[];
    for (const row of due) {
      const claimed = await this.emails.updateOne({ _id: row._id, status: "pending", nextAttemptAt: row.nextAttemptAt }, { $set: { nextAttemptAt: new Date(now.getTime() + 10 * 60000) } }).exec();
      if (claimed.modifiedCount) await this.deliver(row);
    }
    // Tell staff once about emails that failed for good.
    const failed = (await this.emails.find({ status: "failed", failureNotifiedAt: null }).limit(20).lean().exec()) as Lean[];
    for (const row of failed) {
      const claimed = await this.emails.updateOne({ _id: row._id, failureNotifiedAt: null }, { $set: { failureNotifiedAt: now } }).exec();
      if (!claimed.modifiedCount || !row.caseId) continue;
      const c = (await this.cases.findById(row.caseId).select("reference assignedTo").lean().exec()) as Lean | null;
      if (c) await this.notifyStaff(c, "Confirmation email failed", `The ${row.template} email for ${c.reference} could not be delivered to the customer.`);
    }
  }

  async overdueFollowUps(now = new Date()) {
    const rows = (await this.cases.find({ followUpAt: { $lte: now }, followUpNotifiedAt: null }).select("reference assignedTo followUpAt").limit(50).lean().exec()) as Lean[];
    for (const c of rows) {
      const claimed = await this.cases.updateOne({ _id: c._id, followUpNotifiedAt: null }, { $set: { followUpNotifiedAt: now } }).exec();
      if (claimed.modifiedCount) await this.notifyStaff(c, "Follow-up due", `The follow-up for ${c.reference} is due.`);
    }
  }

  /* ---------------------------------------------------- confirmation copy */

  async sendConfirmation(c: Lean) {
    const name = fullName(c.contact) || "there";
    const date = new Date(c.createdAt ?? Date.now()).toUTCString().slice(0, 16);
    const link = this.trackLink(c);
    // Registered by a member of the Fockis team on the customer's behalf.
    if (c.submittedById && c.kind === "service_request") {
      return this.email(c, "service_request_received", c.contact.email, `Fockis Service Request Received — ${c.reference}`, [
        `Hello ${name},`,
        "Thank you for contacting Fockis.",
        `We have successfully received your professional service request for ${(c.serviceNames ?? []).join(", ") || c.title}.`,
        `Your request reference is ${c.reference}.`,
        "A member of our team will review your information and contact you as soon as possible.",
        "You can securely track your request using the link below.",
        "Thank you for choosing Fockis.",
        "Fockis Services & Support Team",
      ], { label: "Track My Request", url: link });
    }
    if (c.submittedById && c.kind === "ticket") {
      return this.email(c, "ticket_received", c.contact.email, `Fockis Support Ticket Received — ${c.reference}`, [
        `Hello ${name},`,
        "Your technical support ticket has been successfully registered with the Fockis Support Team.",
        `Ticket reference: ${c.reference}`,
        `Reported issue: ${c.title}`,
        "Our team will review the reported problem and contact you with further information or a solution as soon as possible.",
        "Thank you for your patience.",
        "Fockis Services & Support Team",
      ], { label: "Track My Support Ticket", url: link });
    }
    if (c.kind === "service_request") {
      return this.email(c, "service_request_received", c.contact.email, "We Have Received Your Service Request — Fockis", [
        `Dear ${name},`,
        "Thank you for choosing Fockis.",
        "We have successfully received your service request. A member of our team will review your information and contact you very soon to discuss your needs and the next steps.",
        `Request reference: ${c.reference}`,
        `Requested services: ${(c.serviceNames ?? []).join(", ") || c.title}`,
        `Submission date: ${date}`,
        `Current status: Received`,
        "You can securely track your request using the link below.",
        "We look forward to assisting you.",
        "Best regards,",
        "Fockis Professional Services — Fockis LLC",
      ], { label: "Track My Request", url: link });
    }
    if (c.kind === "ticket") {
      return this.email(c, "ticket_received", c.contact.email, "Your Fockis Support Ticket Has Been Received", [
        `Dear ${name},`,
        "Thank you for contacting official Fockis Support.",
        "Your support ticket has been successfully submitted. A member of our technical support team will review the reported issue and contact you as soon as possible.",
        `Ticket reference: ${c.reference}`,
        `Subject: ${c.title}`,
        "Current status: Open",
        "You can securely track your ticket, provide additional information and communicate with our support team using the link below.",
        "Thank you for your patience.",
        "Best regards,",
        "Fockis Support Team — Fockis LLC",
      ], { label: "View Support Ticket", url: link });
    }
    if (c.kind === "consultation") {
      return this.email(c, "consultation_received", c.contact.email, "Your Fockis Consultation Request — " + c.reference, [
        `Dear ${name},`,
        "Thank you for requesting a consultation with the Fockis team.",
        `We received your requested time (${c.consultation?.preferredDate ?? ""} ${c.consultation?.preferredTime ?? ""} ${c.consultation?.timeZone ?? ""}). You will receive a separate message once the appointment is confirmed.`,
        `Reference: ${c.reference}`,
        "Best regards,",
        "Fockis Professional Services — Fockis LLC",
      ], { label: "Track My Request", url: link });
    }
    return this.email(c, "contact_received", c.contact.email, "We Received Your Message — Fockis", [
      `Dear ${name},`,
      "Thank you for contacting the Fockis team. We received your message and will reply as soon as possible.",
      `Reference: ${c.reference}`,
      `Subject: ${c.title}`,
      "Best regards,",
      "Fockis Support Team — Fockis LLC",
    ], { label: "Track My Request", url: link });
  }

  /** Customer-facing email for a status change or a representative reply (never includes private notes). */
  async customerUpdate(c: Lean, kind: "status" | "reply", detail: string) {
    const name = fullName(c.contact) || "there";
    const subject = kind === "reply" ? `New reply on ${c.reference} — Fockis` : `${c.reference}: ${STATUS_LABEL[c.status] ?? c.status} — Fockis`;
    const lines =
      kind === "reply"
        ? [`Dear ${name},`, `A member of the Fockis team replied to your request ${c.reference}.`, detail.slice(0, 1500), "Reply or add information from the link below."]
        : [`Dear ${name},`, `The status of your request ${c.reference} is now: ${STATUS_LABEL[c.status] ?? c.status}.`, ...(detail ? [detail.slice(0, 1500)] : []), "You can follow your request using the link below."];
    return this.email(c, `${kind}`, c.contact.email, subject, [...lines, "Fockis LLC"], { label: "View My Request", url: this.trackLink(c) }, `${kind}:${String(c._id)}:${sha(detail + (c.status ?? "")).slice(0, 16)}:${Math.floor(Date.now() / 60000)}`);
  }
}
