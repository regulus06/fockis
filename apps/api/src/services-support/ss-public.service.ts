/**
 * Public side of the official Fockis Services & Support Center: the
 * published page (the draft only for App Admins who may edit it), the
 * service catalog, FAQs, search over published content, submissions,
 * secure tracking for guests, and "My Services & Support" for signed-in
 * customers.
 */

import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { randomInt } from "crypto";
import { Types } from "mongoose";

import { hasPermission, type Actor } from "../reports/utils/actor";
import type { UploadedSupportFile } from "../support/services/support-attachments.service";
import { AWAITING_CUSTOMER, CASE_KINDS, FINAL_STATUSES, SS, STATUS_LABEL, type CaseKind } from "./ss.constants";
import { SsBookingService } from "./ss-booking.service";
import { SsCasesService, str, type Who } from "./ss-cases.service";
import { SS_MODELS, oid, type Lean } from "./ss.schemas";
import { SsStore, sha, sign, verify } from "./ss.store";
import { DELIVERY_LABEL, DEVICE_LABEL, VISIBLE_STATES, scheduleLines, serviceCard, serviceDetail, zoneLabel } from "./ss.catalog";

/** Appointment method → the consultation method stored on the request. */
const CONSULTATION_METHOD: Record<string, string> = { phone: "telephone", video: "fockis_meeting", in_person: "in_person", organization_visit: "in_person", business_visit: "in_person", remote: "online" };

const rx = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

@Injectable()
export class SsPublicService {
  constructor(
    private readonly s: SsStore,
    private readonly cases: SsCasesService,
    private readonly booking: SsBookingService,
  ) {}

  /** The customer's view of a request, with its appointment. */
  private async view(c: Lean) {
    return { ...this.cases.customerView(c), appointment: await this.booking.customerView(c) };
  }

  /* ================================================================= page */

  async page(actor: Actor | null, preview: boolean) {
    const row = (await this.s.page.findById("main").lean().exec()) as Lean | null;
    if (!row) throw new NotFoundException("The page is not available yet.");
    const canEdit = hasPermission(actor, SS.PAGE_EDIT);
    const config = preview && canEdit ? row.draft ?? row.published : row.published;
    const sf = (config?.sections ?? []).find((x: Lean) => x.type === "services_faq");
    const [services, faqs] = await Promise.all([this.serviceList(), this.faqs(sf?.faqIds ?? [], sf?.faqLimit ?? 5)]);
    return {
      config,
      services,
      faqs,
      version: row.version,
      publishedAt: row.publishedAt,
      preview: Boolean(preview && canEdit),
      // Only App Admins with the platform page permission see the editing toolbar.
      canEdit,
      signedIn: Boolean(actor),
    };
  }

  async serviceList() {
    const rows = (await this.s.services.find({ status: "published" }).sort({ order: 1, name: 1 }).limit(100).lean().exec()) as Lean[];
    return rows.map((x) => ({
      id: String(x._id),
      slug: x.slug,
      name: x.name,
      icon: x.icon,
      imageUrl: x.imageUrl,
      summary: x.summary,
      description: x.description,
      available: x.available !== false,
      pricing: x.pricing,
      customerTypes: x.customerTypes ?? [],
      requiredInfo: x.requiredInfo ?? "",
      documents: x.documents ?? "",
    }));
  }

  /* ============================================================ catalog */

  private async categoryMap(): Promise<Map<string, Lean>> {
    const Cat = this.s.categories;
    if (!Cat) return new Map();
    const rows = ((await Cat.find({}).sort({ order: 1, name: 1 }).lean().exec()) as Lean[]).sort((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0));
    return new Map(rows.map((c) => [String(c._id), c]));
  }

  /**
   * Public catalog: visible services only (published, temporarily unavailable,
   * coming soon) — never drafts or archived ones. Filters run on the server.
   */
  async catalog(q: Lean = {}) {
    const cats = await this.categoryMap();
    const rows = (await this.s.services.find({ status: { $in: [...VISIBLE_STATES] } }).sort({ order: 1, name: 1 }).limit(500).lean().exec()) as Lean[];
    const all = rows.map((x) => serviceCard(x, cats)).filter((c) => !c.category || cats.get(c.category.id)?.active !== false);
    const term = str(q?.q, 80).toLowerCase();
    const category = str(q?.category, 60);
    const delivery = str(q?.delivery, 30);
    const country = str(q?.country, 60).toLowerCase();
    const price = str(q?.price, 20);
    const availability = str(q?.availability, 20);
    const items = all.filter((c) => {
      const raw = rows.find((r) => String(r._id) === c.id)!;
      if (term && ![c.name, c.summary, raw.description ?? "", c.category?.name ?? ""].some((t) => t.toLowerCase().includes(term))) return false;
      if (category && (category === "other" ? c.category !== null : c.category?.slug !== category)) return false;
      if (delivery && !c.deliveryMethods.includes(delivery)) return false;
      // No country listed = served everywhere.
      if (country && c.countries.length && !c.countries.some((x: string) => x.toLowerCase() === country)) return false;
      if (price === "free" && c.pricing.mode !== "free") return false;
      if (price === "priced" && !["fixed", "hourly", "per_session"].includes(c.pricing.mode)) return false;
      if (price === "quote" && !["quote", "consultation"].includes(c.pricing.mode)) return false;
      if (availability === "available" && !c.requestable) return false;
      return true;
    });
    // Categories that have at least one visible service (in admin order).
    const used = new Map<string, number>();
    for (const c of all) if (c.category) used.set(c.category.id, (used.get(c.category.id) ?? 0) + 1);
    const categories = [...cats.values()]
      .filter((c) => c.active !== false && used.has(String(c._id)))
      .map((c) => ({ id: String(c._id), slug: c.slug, name: c.name, description: c.description ?? "", icon: c.icon, count: used.get(String(c._id)) ?? 0 }));
    const uncategorized = all.filter((c) => !c.category).length;
    return {
      categories,
      uncategorized,
      items,
      featured: all.filter((c) => c.featured).slice(0, 8),
      popular: all.filter((c) => c.popular).slice(0, 8),
      filters: {
        delivery: [...new Set(all.flatMap((c) => c.deliveryMethods))].map((v) => ({ value: v, label: DELIVERY_LABEL[v] ?? v })),
        countries: [...new Set(all.flatMap((c) => c.countries))].sort(),
      },
      total: all.length,
    };
  }

  /** One visible service by its address, with related services. */
  async serviceBySlug(slug: string) {
    const s = str(slug, 80).toLowerCase();
    const x = (await this.s.services.findOne({ slug: s, status: { $in: [...VISIBLE_STATES] } }).lean().exec()) as Lean | null;
    if (!x) throw new NotFoundException("This service is not available.");
    const cats = await this.categoryMap();
    if (x.categoryId && cats.get(String(x.categoryId))?.active === false) throw new NotFoundException("This service is not available.");
    const status = await this.booking.publicStatus().catch(() => null);
    const bookingOpen = Boolean(status?.enabled) && !["unavailable", "temporarily_unavailable"].includes(String(status?.state));
    const related = (await this.s.services
      .find({ _id: { $ne: x._id }, status: "published", ...(x.categoryId ? { categoryId: x.categoryId } : {}) })
      .sort({ popular: -1, order: 1 })
      .limit(4)
      .lean()
      .exec()) as Lean[];
    const d = serviceDetail(x, cats, { bookingOpen });
    return {
      ...d,
      deviceLabels: d.devices.map((v: string) => DEVICE_LABEL[v] ?? v),
      deliveryLabels: d.deliveryMethods.map((v: string) => DELIVERY_LABEL[v] ?? v),
      related: related.map((r) => serviceCard(r, cats)),
      availability: status ? { state: status.state, label: status.label } : null,
    };
  }

  /**
   * Help & Support home: real availability, the team's hours, catalog
   * categories and — for a signed-in customer — their own counts and latest
   * requests. Never another customer's data.
   */
  async hub(userId: string | null) {
    const [status, settings, catalog] = await Promise.all([this.booking.publicStatus().catch(() => null), this.booking.settings().catch(() => null), this.catalog({})]);
    let mine: Lean | null = null;
    if (userId && Types.ObjectId.isValid(userId)) {
      const uid = new Types.ObjectId(userId);
      const rows = (await this.s.cases.find({ requesterUserId: uid, status: { $ne: "draft" } }).select("reference kind title status customerUnread lastActivityAt consultation.startsAt").sort({ lastActivityAt: -1 }).limit(300).lean().exec()) as Lean[];
      const Bk = this.s.model(SS_MODELS.booking);
      const upcoming = Bk ? Number(await Bk.countDocuments({ requesterUserId: uid, startsAt: { $gte: new Date() }, status: { $in: ["pending", "confirmed"] } })) : 0;
      mine = {
        open: rows.filter((r) => !FINAL_STATUSES.has(r.status)).length,
        awaitingYou: rows.filter((r) => AWAITING_CUSTOMER.has(r.status)).length,
        unread: rows.filter((r) => r.customerUnread).length,
        upcomingAppointments: upcoming,
        recent: rows.slice(0, 4).map((r) => ({ id: String(r._id), reference: r.reference, kind: r.kind, title: r.title, status: r.status, statusLabel: STATUS_LABEL[r.status] ?? r.status, unread: Boolean(r.customerUnread) })),
      };
    }
    return {
      availability: status
        ? {
            state: status.state,
            label: status.label,
            message: status.message ?? "",
            minutes: status.minutes ?? null,
            reopenAt: status.reopenAt ?? null,
            next: status.next ?? null,
            enabled: Boolean(status.enabled),
            timeZone: status.timeZone,
            zone: zoneLabel(status.timeZone),
            schedule: settings?.enabled ? scheduleLines(settings.weekly) : [],
          }
        : null,
      categories: catalog.categories,
      uncategorized: catalog.uncategorized,
      popular: catalog.popular.length ? catalog.popular : catalog.featured,
      mine,
      signedIn: Boolean(mine),
    };
  }

  /** Published Help Center FAQs chosen for the page, in the chosen order. */
  async faqs(ids: string[], limit: number) {
    const Help = this.s.model("HelpArticle");
    if (!Help) return [];
    const valid = ids.map(oid).filter(Boolean) as Types.ObjectId[];
    const rows = valid.length
      ? ((await Help.find({ _id: { $in: valid }, kind: "faq", status: "published" }).select("title summary slug").lean().exec()) as Lean[])
      : ((await Help.find({ kind: "faq", status: "published" }).sort({ featured: -1, order: 1 }).limit(limit).select("title summary slug").lean().exec()) as Lean[]);
    const order = new Map(valid.map((v, i) => [String(v), i]));
    return rows
      .sort((a, b) => (order.get(String(a._id)) ?? 99) - (order.get(String(b._id)) ?? 99))
      .slice(0, Math.max(limit, valid.length ? valid.length : limit))
      .map((r) => ({ id: String(r._id), question: r.title, answer: r.summary, slug: r.slug }));
  }

  /** Published services and Help Center content only — never tickets, customers or drafts. */
  async search(q: unknown, category: unknown) {
    const term = str(q, 80);
    if (term.length < 2) return { query: term, results: [], suggestions: [] };
    const re = new RegExp(rx(term), "i");
    const cat = String(category ?? "all");
    const out: Lean[] = [];
    if (cat === "all" || cat === "services") {
      const svc = (await this.s.services.find({ status: "published", $or: [{ name: re }, { summary: re }, { description: re }] }).limit(10).lean().exec()) as Lean[];
      out.push(...svc.map((x) => ({ type: "service", id: String(x._id), title: x.name, snippet: x.summary, to: x.slug ? `/services/${x.slug}` : `/support/request-service?service=${String(x._id)}` })));
    }
    const Help = this.s.model("HelpArticle");
    if (Help && (cat === "all" || cat === "faqs" || cat === "articles")) {
      const kinds = cat === "faqs" ? ["faq"] : cat === "articles" ? ["article"] : ["faq", "article"];
      const rows = (await Help.find({ status: "published", kind: { $in: kinds }, $or: [{ title: re }, { summary: re }, { keywords: re }, { "body.text": re }] })
        .select("title summary slug kind topic")
        .limit(20)
        .lean()
        .exec()) as Lean[];
      out.push(...rows.map((r) => ({ type: r.kind === "faq" ? "faq" : "article", id: String(r._id), title: r.title, snippet: String(r.summary ?? "").slice(0, 220), to: r.kind === "faq" ? `/help/faq#${r.slug}` : `/help/articles/${r.slug}`, topic: r.topic })));
    }
    return { query: term, results: out, suggestions: out.slice(0, 6).map((r) => r.title) };
  }

  /* ============================================================ submit */

  async submit(kind: string, body: Lean, files: UploadedSupportFile[], who: Who) {
    if (!(CASE_KINDS as readonly string[]).includes(kind)) throw new BadRequestException("Unknown form.");
    // Honeypot: a filled hidden field means an automated submission.
    if (str(body?.website_confirm, 100)) throw new BadRequestException("Your request could not be submitted.");
    // Appointment: the held time is re-checked against the current rules right before saving.
    const holdToken = typeof body?.holdToken === "string" ? body.holdToken : "";
    const settings = await this.booking.settings();
    if (kind === "consultation" && settings.enabled && !holdToken) throw new BadRequestException("Choose an available date and time for the consultation.");
    let form = body;
    let hold: Lean | null = null;
    if (holdToken && (kind === "consultation" || kind === "service_request")) {
      hold = await this.booking.checkHold(holdToken);
      if (kind === "consultation") form = { ...body, preferredDate: hold.date, preferredTime: hold.time, timeZone: hold.timeZone, method: CONSULTATION_METHOD[hold.method] ?? "other" };
    }
    const { c, duplicate } = await this.cases.create(kind as CaseKind, form, { ...who, staff: false }, files);
    let appointment: Lean | null = null;
    let appointmentError = "";
    if (hold && !duplicate) {
      try {
        await this.booking.attachHold(holdToken, c);
        appointment = await this.booking.customerView((await this.s.cases.findOne({ _id: c._id }).lean().exec()) as Lean);
      } catch (e: any) {
        appointmentError = e?.message ?? "The appointment could not be saved. The team will contact you to schedule it.";
      }
    } else if (hold) await this.booking.releaseHold(holdToken);
    else if (duplicate) appointment = await this.booking.customerView(c);
    return {
      appointment,
      appointmentError,
      id: String(c._id),
      reference: c.reference,
      kind: c.kind,
      status: c.status,
      statusLabel: STATUS_LABEL[c.status] ?? c.status,
      title: c.title,
      services: c.serviceNames ?? [],
      createdAt: c.createdAt,
      name: c.contact?.firstName ?? "",
      duplicate,
      // A link the browser can use right away (the same link is emailed).
      trackToken: sign({ c: String(c._id), e: sha(String(c.contact?.email ?? "")) }, 60 * 24 * 30),
    };
  }

  /* ============================================================ tracking */

  /** Always the same answer, so nobody can find out which references or emails exist. */
  async requestCode(body: Lean) {
    const reference = str(body?.reference, 20).toUpperCase();
    const email = str(body?.email, 200).toLowerCase();
    const generic = { sent: true, message: "If the reference and email match a request, we sent a verification code to that email." };
    if (!/^FK-(SR|ST|CS|CI)-\d{6}$/.test(reference) || !email) return generic;
    const c = (await this.s.cases.findOne({ reference, "contact.email": email, status: { $ne: "draft" } }).lean().exec()) as Lean | null;
    if (!c) return generic;
    const recent = await this.s.codes.countDocuments({ caseId: c._id, createdAt: { $gt: new Date(Date.now() - 15 * 60000) } });
    if (Number(recent) >= 3) return generic;
    const code = String(randomInt(100000, 1000000));
    await this.s.codes.create({ caseId: c._id, codeHash: sha(`${String(c._id)}:${code}`), attempts: 0, usedAt: null, expiresAt: new Date(Date.now() + 15 * 60000) });
    await this.s.email(c, "track_code", email, `Your Fockis verification code: ${code}`, [
      `Your code to view ${reference} is ${code}.`,
      "It expires in 15 minutes. If you did not ask for it, you can ignore this email.",
      "Fockis LLC",
    ], undefined, `track:${String(c._id)}:${code}`);
    return generic;
  }

  async verifyCode(body: Lean) {
    const reference = str(body?.reference, 20).toUpperCase();
    const email = str(body?.email, 200).toLowerCase();
    const code = str(body?.code, 10).replace(/\s/g, "");
    const fail = new BadRequestException("That code is not valid. Check the reference, the email and the code, or ask for a new code.");
    if (!/^\d{6}$/.test(code)) throw fail;
    const c = (await this.s.cases.findOne({ reference, "contact.email": email, status: { $ne: "draft" } }).select("_id contact.email").lean().exec()) as Lean | null;
    if (!c) throw fail;
    const row = (await this.s.codes.findOne({ caseId: c._id, usedAt: null, expiresAt: { $gt: new Date() } }).sort({ createdAt: -1 }).lean().exec()) as Lean | null;
    if (!row || Number(row.attempts) >= 5) throw fail;
    if (row.codeHash !== sha(`${String(c._id)}:${code}`)) {
      await this.s.codes.updateOne({ _id: row._id }, { $inc: { attempts: 1 } }).exec();
      throw fail;
    }
    const used = await this.s.codes.updateOne({ _id: row._id, usedAt: null }, { $set: { usedAt: new Date() } }).exec();
    if (!used.modifiedCount) throw fail;
    return { token: sign({ c: String(c._id), e: sha(email) }, 120) };
  }

  async tracked(token: unknown) {
    const c = await this.cases.byTrackToken(verify(token));
    await this.s.cases.updateOne({ _id: c._id }, { $set: { customerUnread: false } }).exec();
    return this.view(c);
  }

  async trackedReply(token: unknown, body: Lean, files: UploadedSupportFile[]) {
    const c = await this.cases.byTrackToken(verify(token));
    await this.cases.customerReply(c, body?.body, files, { userId: null });
    return this.view((await this.s.cases.findById(c._id).lean().exec()) as Lean);
  }

  async trackedAction(token: unknown, action: string, body: Lean) {
    const c = await this.cases.byTrackToken(verify(token));
    await this.act(c, action, body, null);
    return this.view((await this.s.cases.findById(c._id).lean().exec()) as Lean);
  }

  async trackedFile(token: unknown, key: string) {
    const c = await this.cases.byTrackToken(verify(token));
    return this.cases.fileLink(c, key, false);
  }

  /* ======================================================= signed-in user */

  async mine(userId: string, q: Lean) {
    const filter: Lean = { requesterUserId: new Types.ObjectId(userId), status: { $ne: "draft" } };
    if ((CASE_KINDS as readonly string[]).includes(q?.kind)) filter.kind = q.kind;
    const term = str(q?.q, 80);
    if (term) filter.$or = [{ reference: new RegExp(rx(term), "i") }, { title: new RegExp(rx(term), "i") }];
    const rows = (await this.s.cases.find(filter).sort({ lastActivityAt: -1 }).limit(200).lean().exec()) as Lean[];
    const all = (await this.s.cases.find({ requesterUserId: new Types.ObjectId(userId), status: { $ne: "draft" } }).select("kind status").lean().exec()) as Lean[];
    return {
      stats: {
        total: all.length,
        open: all.filter((x) => !FINAL_STATUSES.has(x.status)).length,
        inProgress: all.filter((x) => x.status === "in_progress").length,
        awaitingYou: all.filter((x) => AWAITING_CUSTOMER.has(x.status)).length,
        completed: all.filter((x) => x.kind === "service_request" && x.status === "completed").length,
        resolved: all.filter((x) => x.kind === "ticket" && ["resolved", "closed"].includes(x.status)).length,
      },
      items: rows.map((c) => ({ id: String(c._id), reference: c.reference, kind: c.kind, title: c.title, status: c.status, statusLabel: STATUS_LABEL[c.status] ?? c.status, createdAt: c.createdAt, lastActivityAt: c.lastActivityAt, unread: Boolean(c.customerUnread) })),
    };
  }

  async mineOne(userId: string, id: string) {
    const c = await this.cases.ownCase(id, userId);
    await this.s.cases.updateOne({ _id: c._id }, { $set: { customerUnread: false } }).exec();
    return this.view(c);
  }

  async mineReply(userId: string, id: string, body: Lean, files: UploadedSupportFile[]) {
    const c = await this.cases.ownCase(id, userId);
    await this.cases.customerReply(c, body?.body, files, { userId });
    return this.view((await this.s.cases.findById(c._id).lean().exec()) as Lean);
  }

  async mineAction(userId: string, id: string, action: string, body: Lean) {
    const c = await this.cases.ownCase(id, userId);
    await this.act(c, action, body, userId);
    return this.view((await this.s.cases.findById(c._id).lean().exec()) as Lean);
  }

  /** Request actions, and appointment actions (cancel, reschedule, book a time). */
  private async act(c: Lean, action: string, body: Lean, userId: string | null) {
    if (action === "cancel_appointment" || action === "reschedule_appointment") return this.booking.customerAction(c, action, body);
    if (action === "book_appointment") {
      if (["cancelled", "closed", "completed", "resolved"].includes(c.status)) throw new BadRequestException("This request is closed.");
      return this.booking.customerBook(c, String(body?.holdToken ?? ""));
    }
    return this.cases.customerAction(c, action, body, { userId });
  }

  async mineFile(userId: string, id: string, key: string) {
    return this.cases.fileLink(await this.cases.ownCase(id, userId), key, false);
  }

  /** Account details to pre-fill the forms (only the signed-in person's own). */
  async prefill(userId: string) {
    const u = await this.s.userBrief(userId);
    return u ? { firstName: u.firstName ?? "", lastName: u.lastName ?? "", email: u.email ?? "", phone: u.phone ?? "" } : null;
  }

  /** Organizations and businesses to contact directly (public directory data only). */
  async findEntities(q: unknown) {
    const term = str(q, 60);
    if (term.length < 2) return { items: [] };
    const re = new RegExp(rx(term), "i");
    const out: Lean[] = [];
    const Org = this.s.model("Organization");
    if (Org) {
      const rows = (await Org.find({ name: re, status: "active" }).select("name organizationType logoUrl").limit(12).lean().exec()) as Lean[];
      out.push(...rows.map((o) => ({ type: "organization", id: String(o._id), name: o.name, kind: o.organizationType ?? "organization", logoUrl: o.logoUrl ?? null, to: `/organizations/${String(o._id)}`, supportTo: `/organizations/${String(o._id)}/connect` })));
    }
    const Biz = this.s.model("Business");
    if (Biz) {
      const rows = (await Biz.find({ name: re }).select("name").limit(8).lean().exec()) as Lean[];
      out.push(...rows.map((b) => ({ type: "business", id: String(b._id), name: b.name, kind: "business", logoUrl: null, to: `/businesses/${String(b._id)}`, supportTo: null })));
    }
    return { items: out };
  }
}
