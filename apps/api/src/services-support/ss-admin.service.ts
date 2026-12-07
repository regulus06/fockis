/**
 * App Admin Center → Platform Services & Support Center. Every method takes
 * the authenticated actor and checks the platform permission it needs (the
 * controller's RbacGuard checks the entry permission as well). Organization
 * roles never count here — only platform (App Admin) permissions.
 */

import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { Types } from "mongoose";

import { buildCsv } from "../events/registrations/xlsx-lite";
import { actorId, hasPermission, isSuperAdmin, type Actor } from "../reports/utils/actor";
import type { UploadedSupportFile } from "../support/services/support-attachments.service";
import {
  AWAITING_CUSTOMER,
  CASE_KINDS,
  CONSULTATION_METHODS,
  CUSTOMER_TYPES,
  DEMO_CONSULTATION_TYPE,
  FINAL_STATUSES,
  PRICING_MODES,
  PRIORITIES,
  SERVICE_STATES,
  SOURCES,
  SS,
  STATUSES,
  STATUS_LABEL,
  type CaseKind,
} from "./ss.constants";
import { ICONS, cleanPage, defaultPage } from "./ss.page";
import { SsCasesService, fileOut, str } from "./ss-cases.service";
import { SS_MODELS, oid, type Lean } from "./ss.schemas";
import { METHOD_LABEL, localYmd } from "./ss-availability";
import { whenText } from "./ss-booking.service";
import { SsStore, fullName } from "./ss.store";
import { CatalogInputError, DELIVERY_LABEL, DELIVERY_METHODS, DEVICE_LABEL, PRICING_LABEL, STATE_LABEL, SUPPORTED_DEVICES, cleanCategory, cleanService, slugify } from "./ss.catalog";

const rx = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const isoDay = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");

@Injectable()
export class SsAdminService {
  constructor(
    private readonly s: SsStore,
    private readonly cases: SsCasesService,
  ) {}

  private need(actor: Actor, perm: string) {
    if (!hasPermission(actor, perm)) throw new ForbiddenException("You do not have permission for this action.");
    const id = actorId(actor);
    if (!id) throw new ForbiddenException("Sign in again.");
    return id;
  }
  private async name(id: string) {
    return (await this.s.names([id])).get(id) ?? "Fockis team";
  }

  /** What this App Admin may do (the pages show only those actions). */
  me(actor: Actor) {
    const out: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(SS)) out[k.toLowerCase()] = hasPermission(actor, v);
    return { permissions: out, helpContent: hasPermission(actor, "help.content.manage"), superAdmin: isSuperAdmin(actor), id: actorId(actor) };
  }

  /* ============================================================ overview */

  async overview(actor: Actor, q: Lean) {
    this.need(actor, SS.VIEW);
    const from = isoDay(q?.from) ? new Date(`${q.from}T00:00:00Z`) : new Date(Date.now() - 30 * 86400000);
    const to = isoDay(q?.to) ? new Date(`${q.to}T23:59:59Z`) : new Date();
    const inRange = { createdAt: { $gte: from, $lte: to }, status: { $ne: "draft" } };
    const C = this.s.cases;
    const count = (f: Lean) => C.countDocuments(f).then(Number);
    const open = { $nin: [...FINAL_STATUSES, "draft"] };
    const [srTotal, srNew, ticketsOpen, urgent, unassigned, inProgress, awaiting, completed, resolved, upcoming, overdue] = await Promise.all([
      count({ ...inRange, kind: "service_request" }),
      count({ kind: "service_request", status: "new" }),
      count({ kind: "ticket", status: open }),
      count({ kind: "ticket", status: open, priority: "urgent" }),
      count({ status: open, assignedTo: null }),
      count({ status: "in_progress" }),
      count({ status: { $in: [...AWAITING_CUSTOMER] } }),
      count({ ...inRange, kind: "service_request", status: "completed" }),
      count({ ...inRange, kind: "ticket", status: { $in: ["resolved", "closed"] } }),
      count({ kind: "consultation", status: { $in: ["confirmed", "rescheduled"] }, "consultation.startsAt": { $gte: new Date() } }),
      count({ followUpAt: { $lte: new Date() }, status: open }),
    ]);
    // Same-length previous period, for the trend arrows (real counts only).
    const span = to.getTime() - from.getTime();
    const prevRange = { createdAt: { $gte: new Date(from.getTime() - span), $lt: from }, status: { $ne: "draft" } };
    const pct = (now: number, before: number) => (before > 0 ? Math.round(((now - before) / before) * 100) : null);
    const [ticketsInRange, ticketsPrev, srPrev, completedPrev, customersTotal, customersInRange, customersPrev, followUpsUpcoming, drafts] = await Promise.all([
      count({ ...inRange, kind: "ticket" }),
      count({ ...prevRange, kind: "ticket" }),
      count({ ...prevRange, kind: "service_request" }),
      count({ ...prevRange, kind: "service_request", status: "completed" }),
      this.s.customers.countDocuments({ mergedInto: null }).then(Number),
      this.s.customers.countDocuments({ mergedInto: null, createdAt: { $gte: from, $lte: to } }).then(Number),
      this.s.customers.countDocuments({ mergedInto: null, createdAt: { $gte: new Date(from.getTime() - span), $lt: from } }).then(Number),
      count({ followUpAt: { $gte: new Date() }, status: open }),
      count({ status: "draft", submittedById: new Types.ObjectId(actorId(actor)) }),
    ]);
    const timing = (await C.aggregate([
      { $match: { ...inRange } },
      {
        $group: {
          _id: null,
          firstResponse: { $avg: { $cond: [{ $ifNull: ["$firstResponseAt", false] }, { $subtract: ["$firstResponseAt", "$createdAt"] }, null] } },
          resolution: { $avg: { $cond: [{ $ifNull: ["$resolvedAt", false] }, { $subtract: ["$resolvedAt", "$createdAt"] }, null] } },
          rating: { $avg: "$feedback.rating" },
          ratings: { $sum: { $cond: [{ $ifNull: ["$feedback.rating", false] }, 1, 0] } },
        },
      },
    ]).exec()) as Lean[];
    const t = timing[0] ?? {};
    const brief = (rows: Lean[]) => rows.map((c) => this.row(c, new Map()));
    const [recentRequests, recentTickets, priorityQueue, unassignedQueue, appointments, recentMessages] = await Promise.all([
      C.find({ kind: "service_request", status: { $ne: "draft" } }).sort({ createdAt: -1 }).limit(6).lean().exec(),
      C.find({ kind: "ticket" }).sort({ createdAt: -1 }).limit(6).lean().exec(),
      C.find({ status: open, priority: { $in: ["urgent", "high"] } }).sort({ priority: -1, lastActivityAt: 1 }).limit(8).lean().exec(),
      C.find({ status: open, assignedTo: null }).sort({ createdAt: 1 }).limit(8).lean().exec(),
      C.find({ kind: "consultation", status: { $in: ["confirmed", "rescheduled", "requested"] } }).sort({ "consultation.startsAt": 1, createdAt: 1 }).limit(8).lean().exec(),
      C.find({ staffUnread: true, "messages.0": { $exists: true } }).sort({ lastActivityAt: -1 }).limit(8).lean().exec(),
    ]);
    // Appointments (fockis_service_bookings), counted in the team's time zone.
    const Bk = this.s.model(SS_MODELS.booking);
    const tz = ((await this.s.model(SS_MODELS.availability)?.findOne({ _id: "main" }).select("timeZone").lean().exec()) as Lean | null)?.timeZone || "America/New_York";
    const today = localYmd(new Date(), tz);
    const [apptToday, apptUpcoming, apptPending] = Bk
      ? await Promise.all([
          Bk.countDocuments({ date: today, status: { $in: ["pending", "confirmed"] } }).then(Number),
          Bk.countDocuments({ startsAt: { $gte: new Date() }, status: { $in: ["pending", "confirmed"] } }).then(Number),
          Bk.countDocuments({ status: "pending" }).then(Number),
        ])
      : [0, 0, 0];
    const insights = await this.insights(from, to, tz);
    return {
      insights,
      range: { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) },
      stats: {
        todaysAppointments: apptToday,
        upcomingAppointments: apptUpcoming,
        pendingAppointments: apptPending,
        serviceRequests: srTotal,
        newServiceRequests: srNew,
        openTickets: ticketsOpen,
        urgentTickets: urgent,
        unassigned,
        inProgress,
        awaitingCustomer: awaiting,
        completedServices: completed,
        resolvedTickets: resolved,
        upcomingConsultations: upcoming,
        overdueFollowUps: overdue,
        avgFirstResponseHours: t.firstResponse ? Math.round((t.firstResponse / 3600000) * 10) / 10 : null,
        avgResolutionHours: t.resolution ? Math.round((t.resolution / 3600000) * 10) / 10 : null,
        satisfaction: t.ratings ? Math.round(t.rating * 10) / 10 : null,
        ratings: t.ratings ?? 0,
        ticketsInRange,
        registeredCustomers: customersTotal,
        upcomingFollowUps: followUpsUpcoming,
        myDrafts: drafts,
        trends: {
          serviceRequests: pct(srTotal, srPrev),
          tickets: pct(ticketsInRange, ticketsPrev),
          customers: pct(customersInRange, customersPrev),
          completedServices: pct(completed, completedPrev),
        },
      },
      recentRequests: brief(recentRequests as Lean[]),
      recentTickets: brief(recentTickets as Lean[]),
      priorityQueue: brief(priorityQueue as Lean[]),
      unassignedQueue: brief(unassignedQueue as Lean[]),
      appointments: brief(appointments as Lean[]),
      recentMessages: brief(recentMessages as Lean[]),
    };
  }

  /**
   * Dashboard charts and status — all counted from stored records:
   * requests per day, requests by catalog category, and the state of the
   * parts of the support system that exist (no invented "operational" rows).
   */
  private async insights(from: Date, to: Date, tz: string) {
    const C = this.s.cases;
    const match = { createdAt: { $gte: from, $lte: to }, status: { $ne: "draft" } };
    const perDay = (await C.aggregate([{ $match: match }, { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: tz } }, n: { $sum: 1 } } }]).exec()) as Lean[];
    const counts = new Map(perDay.map((r) => [String(r._id), Number(r.n)]));
    const series: { date: string; count: number }[] = [];
    const days = Math.min(92, Math.max(1, Math.round((to.getTime() - from.getTime()) / 86400000) + 1));
    for (let i = days - 1; i >= 0; i--) {
      const d = localYmd(new Date(to.getTime() - i * 86400000), tz);
      if (!series.some((x) => x.date === d)) series.push({ date: d, count: counts.get(d) ?? 0 });
    }
    // Service requests → their services' categories; tickets/consultations/contacts by kind.
    const rows = (await C.find(match).select("kind serviceIds").lean().exec()) as Lean[];
    const svcIds = [...new Set(rows.flatMap((r) => (r.serviceIds ?? []).map(String)))];
    const svcs = svcIds.length ? ((await this.s.services.find({ _id: { $in: svcIds.map((x) => new Types.ObjectId(x)) } }).select("categoryId").lean().exec()) as Lean[]) : [];
    const catOf = new Map(svcs.map((x) => [String(x._id), x.categoryId ? String(x.categoryId) : ""]));
    const cats = await this.categoryRows();
    const catName = new Map(cats.map((c) => [String(c._id), c.name]));
    const byCat = new Map<string, number>();
    const bump = (k: string) => byCat.set(k, (byCat.get(k) ?? 0) + 1);
    for (const r of rows) {
      if (r.kind === "service_request") {
        const c = (r.serviceIds ?? []).map((id: unknown) => catOf.get(String(id)) ?? "").find(Boolean);
        bump(c ? catName.get(c) ?? "Other services" : (r.serviceIds ?? []).length ? "Other services" : "Custom requests");
      } else bump(r.kind === "ticket" ? "Fockis support tickets" : r.kind === "consultation" ? "Consultations" : "Contact inquiries");
    }
    const byCategory = [...byCat.entries()].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count);

    const dayAgo = new Date(Date.now() - 86400000);
    const [sent, failed, pending, published, settings] = await Promise.all([
      this.s.emails.countDocuments({ status: "sent", updatedAt: { $gte: dayAgo } }).then(Number),
      this.s.emails.countDocuments({ status: "failed", updatedAt: { $gte: dayAgo } }).then(Number),
      this.s.emails.countDocuments({ status: "pending" }).then(Number),
      this.s.services.countDocuments({ status: "published" }).then(Number),
      (this.s.model(SS_MODELS.availability)?.findOne({ _id: "main" }).select("enabled closure").lean().exec() as Promise<Lean | null>) ?? Promise.resolve(null),
    ]);
    const closed = Boolean(settings?.closure?.mode);
    const system = [
      { key: "requests", label: "Support requests", state: "operational", detail: "Requests are being received." },
      { key: "email", label: "Email notifications", state: failed > 0 && sent === 0 ? "down" : failed > 0 ? "degraded" : "operational", detail: failed > 0 ? `${failed} failed in the last 24 hours (retried automatically)` : pending > 0 ? `${pending} waiting to send` : sent > 0 ? `${sent} sent in the last 24 hours` : "No emails in the last 24 hours" },
      { key: "booking", label: "Appointment booking", state: !settings?.enabled ? "off" : closed ? "paused" : "operational", detail: !settings?.enabled ? "Online booking is turned off." : closed ? "Bookings are paused." : "Customers can book online." },
      { key: "catalog", label: "Service catalog", state: published > 0 ? "operational" : "off", detail: `${published} published service${published === 1 ? "" : "s"}` },
    ];
    return { series, byCategory, total: rows.length, system };
  }

  /* =============================================================== cases */

  private row(c: Lean, names: Map<string, string>) {
    return {
      id: String(c._id),
      reference: c.reference,
      kind: c.kind,
      customer: fullName(c.contact) || c.contact?.email || "—",
      email: c.contact?.email ?? "",
      organization: c.entity?.name ?? "",
      customerType: c.entity?.customerType ?? "",
      what: c.kind === "ticket" ? c.ticket?.category : (c.serviceNames ?? []).join(", ") || c.title,
      title: c.title,
      source: c.source,
      country: c.entity?.country ?? "",
      priority: c.priority,
      status: c.status,
      statusLabel: STATUS_LABEL[c.status] ?? c.status,
      assignedTo: c.assignedTo ? String(c.assignedTo) : null,
      assignedName: c.assignedTo ? names.get(String(c.assignedTo)) ?? "" : "",
      createdAt: c.createdAt,
      lastActivityAt: c.lastActivityAt,
      followUpAt: c.followUpAt,
      startsAt: c.consultation?.startsAt ?? null,
      demo: c.kind === "consultation" && c.consultation?.type === DEMO_CONSULTATION_TYPE,
      staffUnread: Boolean(c.staffUnread),
    };
  }

  private filter(q: Lean, me: string): Lean {
    const f: Lean = {};
    if ((CASE_KINDS as readonly string[]).includes(q?.kind)) f.kind = q.kind;
    // Support & Requests → Demonstration Requests (from the Organizations Showcase).
    if (q?.demo === "1" || q?.demo === "true") {
      f.kind = "consultation";
      f["consultation.type"] = DEMO_CONSULTATION_TYPE;
    }
    if (q?.status === "open") f.status = { $nin: [...FINAL_STATUSES, "draft"] };
    else if (q?.status === "final") f.status = { $in: [...FINAL_STATUSES] };
    else if (typeof q?.status === "string" && /^[a-z_]{2,30}$/.test(q.status)) f.status = q.status;
    else f.status = { $ne: "draft" };
    if (q?.status === "draft") f.status = "draft";
    if ((PRIORITIES as readonly string[]).includes(q?.priority)) f.priority = q.priority;
    if ((SOURCES as readonly string[]).includes(q?.source)) f.source = q.source;
    if (q?.assigned === "me") f.assignedTo = new Types.ObjectId(me);
    else if (q?.assigned === "none") f.assignedTo = null;
    else if (oid(q?.assigned)) f.assignedTo = oid(q.assigned);
    if (q?.country) f["entity.country"] = new RegExp(`^${rx(str(q.country, 60))}$`, "i");
    if ((CUSTOMER_TYPES as readonly string[]).includes(q?.customerType)) f["entity.customerType"] = q.customerType;
    if (oid(q?.service)) f.serviceIds = oid(q.service);
    if (q?.followUp === "overdue") f.followUpAt = { $lte: new Date() };
    else if (q?.followUp === "scheduled") f.followUpAt = { $ne: null };
    if (isoDay(q?.from) || isoDay(q?.to)) f.createdAt = { ...(isoDay(q?.from) ? { $gte: new Date(`${q.from}T00:00:00Z`) } : {}), ...(isoDay(q?.to) ? { $lte: new Date(`${q.to}T23:59:59Z`) } : {}) };
    if (oid(q?.customer)) f.customerId = oid(q.customer);
    const term = str(q?.q, 80);
    if (term) {
      const re = new RegExp(rx(term), "i");
      f.$or = [{ reference: re }, { title: re }, { "contact.email": re }, { "contact.firstName": re }, { "contact.lastName": re }, { "entity.name": re }, { "contact.phone": re }];
    }
    return f;
  }

  async list(actor: Actor, q: Lean) {
    const me = this.need(actor, SS.VIEW);
    const f = this.filter(q, me);
    const page = Math.max(1, Number(q?.page) || 1);
    const pageSize = Math.min(100, Math.max(10, Number(q?.pageSize) || 25));
    const sortKey = ["createdAt", "lastActivityAt", "priority", "reference", "followUpAt", "status"].includes(q?.sort) ? q.sort : "lastActivityAt";
    const dir = q?.dir === "asc" ? 1 : -1;
    const [rows, total] = await Promise.all([this.s.cases.find(f).sort({ [sortKey]: dir, _id: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean().exec(), this.s.cases.countDocuments(f)]);
    const names = await this.s.names((rows as Lean[]).map((c) => c.assignedTo));
    const demoCounts = q?.demo === "1" || q?.demo === "true" ? await this.demoCounts() : undefined;
    return { page, pageSize, total: Number(total), items: (rows as Lean[]).map((c) => this.row(c, names)), staff: await this.staff(), ...(demoCounts ? { demoCounts } : {}) };
  }

  /** Totals for the Demonstration Requests page (all time, every status). */
  private async demoCounts() {
    const base = { kind: "consultation", "consultation.type": DEMO_CONSULTATION_TYPE };
    const n = async (extra: Lean) => Number(await this.s.cases.countDocuments({ ...base, ...extra }));
    const now = new Date();
    const [total, requested, confirmed, upcoming, completed, cancelled, followUp] = await Promise.all([
      n({ status: { $ne: "draft" } }),
      n({ status: "requested" }),
      n({ status: { $in: ["confirmed", "rescheduled"] } }),
      n({ status: { $in: ["confirmed", "rescheduled"] }, "consultation.startsAt": { $gte: now } }),
      n({ status: "completed" }),
      n({ status: { $in: ["cancelled", "no_show"] } }),
      n({ followUpAt: { $ne: null } }),
    ]);
    return { total, requested, confirmed, upcoming, completed, cancelled, followUp };
  }

  async staff() {
    const ids = await this.s.staffWith(SS.VIEW);
    const names = await this.s.names(ids);
    return ids.map((id) => ({ id, name: names.get(id) ?? "Staff" }));
  }

  async get(actor: Actor, id: string) {
    this.need(actor, SS.VIEW);
    const c = (await this.s.cases.findById(oid(id)).lean().exec()) as Lean | null;
    if (!c) throw new NotFoundException("Request not found.");
    await this.s.cases.updateOne({ _id: c._id }, { $set: { staffUnread: false } }).exec();
    const canNotes = hasPermission(actor, SS.NOTES);
    const names = await this.s.names([c.assignedTo, c.submittedById, ...(c.messages ?? []).map((m: Lean) => m.authorId), ...(c.history ?? []).map((h: Lean) => h.byId), ...(c.notes ?? []).map((n: Lean) => n.authorId)]);
    const customer = c.customerId ? ((await this.s.customers.findById(c.customerId).select("contact entity").lean().exec()) as Lean | null) : null;
    const linked = c.linkedCaseIds?.length ? ((await this.s.cases.find({ _id: { $in: c.linkedCaseIds } }).select("reference kind status title").lean().exec()) as Lean[]) : [];
    const requester = c.requesterUserId ? await this.s.userBrief(c.requesterUserId) : null;
    const emails = (await this.s.emails.find({ caseId: c._id }).select("template to status attempts lastError sentAt createdAt").sort({ createdAt: -1 }).limit(20).lean().exec()) as Lean[];
    const bk = c.bookingId ? ((await this.s.model(SS_MODELS.booking)?.findOne({ _id: c.bookingId }).lean().exec()) as Lean | null) : null;
    return {
      appointment: bk
        ? { id: String(bk._id), date: bk.date, time: bk.time, endTime: bk.endTime, timeZone: bk.timeZone, when: whenText(bk.startsAt, bk.timeZone), method: bk.method, methodLabel: METHOD_LABEL[bk.method] ?? bk.method, status: bk.status, location: bk.location ?? "", needsReschedule: Boolean(bk.needsReschedule), cancelReason: bk.cancelReason ?? "" }
        : null,
      ...this.row(c, names),
      statuses: STATUSES[c.kind as CaseKind].map((s) => ({ id: s, label: STATUS_LABEL[s] ?? s })),
      contact: c.contact,
      entity: c.entity,
      affected: c.affectedEntityId ? { type: c.affectedEntityType, id: String(c.affectedEntityId) } : null,
      services: c.serviceNames ?? [],
      serviceIds: (c.serviceIds ?? []).map(String),
      description: c.description,
      objectives: c.objectives,
      problems: c.problems,
      requirements: c.requirements,
      expectedDate: c.expectedDate,
      budget: c.budget,
      ticket: c.ticket,
      customerUrgency: c.customerUrgency,
      consultation: c.consultation,
      consent: c.consent,
      visit: c.visit,
      resolution: c.resolution,
      feedback: c.feedback?.at ? c.feedback : null,
      requester: requester ? { id: String(requester._id), name: `${requester.firstName ?? ""} ${requester.lastName ?? ""}`.trim() || requester.username } : null,
      submittedBy: c.submittedById ? names.get(String(c.submittedById)) ?? "" : "",
      customer: customer ? { id: String(customer._id), name: fullName(customer.contact) || customer.entity?.name || "Customer" } : null,
      linked: linked.map((l) => ({ id: String(l._id), reference: l.reference, kind: l.kind, status: l.status, title: l.title })),
      attachments: (c.attachments ?? []).map((a: Lean) => ({ ...fileOut(a), visibleToCustomer: a.visibleToCustomer !== false, uploadedBy: a.uploadedBy })),
      messages: (c.messages ?? []).map((m: Lean) => ({ id: String(m._id), author: m.author, name: m.author === "agent" ? m.authorName || names.get(String(m.authorId)) || "Staff" : m.author === "customer" ? fullName(c.contact) || "Customer" : "Fockis", body: m.body, createdAt: m.createdAt, attachments: (m.attachments ?? []).map(fileOut) })),
      notes: canNotes ? (c.notes ?? []).map((n: Lean) => ({ id: String(n._id), body: n.body, author: n.authorName || names.get(String(n.authorId)) || "Staff", createdAt: n.createdAt })) : null,
      history: (c.history ?? []).map((h: Lean) => ({ from: h.from, to: h.to, label: STATUS_LABEL[h.to] ?? h.to, by: h.byName || names.get(String(h.byId)) || "", publicNote: h.publicNote, privateReason: canNotes ? h.privateReason : undefined, at: h.at })),
      emails: emails.map((e) => ({ template: e.template, to: e.to, status: e.status, attempts: e.attempts, error: e.lastError, sentAt: e.sentAt, createdAt: e.createdAt })),
      firstResponseAt: c.firstResponseAt,
      resolvedAt: c.resolvedAt,
      submittedAt: c.submittedAt ?? null,
      acknowledged: c.ack?.at ? { at: c.ack.at, by: c.ack.byName } : null,
      escalation: c.escalation ?? { level: 0, overdue: false },
      currency: c.currency ?? "USD",
      customService: c.customService ?? "",
      details: c.details ?? null,
      affectedAccount: c.affectedAccount?.name || c.affectedAccount?.type ? { ...c.affectedAccount, refId: c.affectedAccount?.refId ? String(c.affectedAccount.refId) : null } : null,
      internal: Boolean(c.internal),
      technical: c.technical ?? null,
      department: c.department ?? "",
      specialistRequested: Boolean(c.specialistRequested),
      followUp: c.followUp ?? null,
      collaborators: (c.collaborators ?? []).map(String),
    };
  }

  /** New service request / ticket registered by staff (also from a field visit). */
  async create(actor: Actor, kind: string, body: Lean, files: UploadedSupportFile[]) {
    const me = this.need(actor, SS.MANAGE);
    if (!(CASE_KINDS as readonly string[]).includes(kind)) throw new BadRequestException("Unknown form.");
    const customerId = oid(body?.customerId);
    if (customerId && !(await this.s.customers.exists({ _id: customerId }))) throw new BadRequestException("That customer record was not found.");
    const assignedTo = oid(body?.assignedTo);
    if (assignedTo && !(await this.s.staffWith(SS.VIEW)).includes(String(assignedTo))) throw new BadRequestException("Choose a member of the support team.");
    // Linking to an existing account is explicit and checked; nothing is ever created.
    if (body?.requesterUserId && !(await this.s.userBrief(body.requesterUserId))) throw new BadRequestException("That Fockis account was not found.");
    const followUp = body?.followUpAt ? new Date(body.followUpAt) : null;
    const extra: Lean = {
      customerId,
      priority: (PRIORITIES as readonly string[]).includes(body?.priority) ? body.priority : "normal",
      assignedTo,
      assignedAt: assignedTo ? new Date() : null,
      followUpAt: followUp && !Number.isNaN(followUp.getTime()) ? followUp : null,
      visit: { date: isoDay(body?.visitDate), location: str(body?.visitLocation, 200) },
    };
    const note = str(body?.privateNote, 2000);
    if (note) extra.notes = [{ authorId: new Types.ObjectId(me), authorName: await this.name(me), body: note, createdAt: new Date() }];
    const { c } = await this.cases.create(kind as CaseKind, { ...body, consent: body?.consent === true || body?.consent === "true" }, { userId: me, staff: true }, files, extra);
    // Staff-registered photos are private unless marked for the customer.
    if (body?.filesPrivate === true || body?.filesPrivate === "true") await this.s.cases.updateOne({ _id: c._id }, { $set: { "attachments.$[].visibleToCustomer": false } }).exec();
    if (customerId) await this.s.customers.updateOne({ _id: customerId }, { $addToSet: { serviceIds: { $each: c.serviceIds ?? [] } } }).exec();
    await this.audit(me, "create", c, `${kind} via ${c.source}`);
    return { id: String(c._id), reference: c.reference, status: c.status };
  }

  /** Submits a staff draft: it becomes a real request and the customer is told (when they agreed). */
  async submitDraft(actor: Actor, id: string) {
    const me = this.need(actor, SS.MANAGE);
    const c = await this.must(id);
    if (c.status !== "draft") throw new BadRequestException("This request was already submitted.");
    await this.cases.build(c.kind, { ...c, ...c.contact, ...c.entity, serviceIds: c.serviceIds, subject: c.title, consent: c.consent?.contact }, { userId: me, staff: true });
    const to = c.kind === "service_request" ? "new" : c.kind === "ticket" ? "open" : c.kind === "consultation" ? "requested" : "new";
    const r = await this.s.cases.updateOne({ _id: c._id, status: "draft" }, { $set: { status: to, lastActivityAt: new Date(), submittedAt: new Date(), ack: { at: null, byId: null, byName: "" }, escalation: { level: 0, lastAt: null, overdue: false } }, $push: { history: { from: "draft", to, byId: new Types.ObjectId(me), byName: await this.name(me), at: new Date() } } }).exec();
    if (!r.modifiedCount) throw new BadRequestException("This request was already submitted.");
    const fresh = await this.must(id);
    await this.cases.announce(fresh, { userId: me, staff: true });
    await this.audit(me, "submit", fresh, "submitted on behalf of the customer");
    return { status: to };
  }

  private async must(id: string): Promise<Lean> {
    const c = (await this.s.cases.findById(oid(id)).lean().exec()) as Lean | null;
    if (!c) throw new NotFoundException("Request not found.");
    return c;
  }

  /** Status, priority, assignment, follow-up, consultation time, resolution, links. */
  async update(actor: Actor, id: string, b: Lean) {
    const me = this.need(actor, SS.MANAGE);
    const c = await this.must(id);
    const set: Lean = { lastActivityAt: new Date() };
    const push: Lean = {};
    const myName = await this.name(me);
    let statusChanged = false;
    if (b?.status !== undefined && b.status !== c.status) {
      if (!STATUSES[c.kind as CaseKind].includes(b.status) || b.status === "draft") throw new BadRequestException("That status is not available for this kind of request.");
      if (c.status === "draft") throw new BadRequestException("Submit the draft first.");
      set.status = b.status;
      if (["resolved", "completed", "answered"].includes(b.status)) set.resolvedAt = new Date();
      if (["closed", "cancelled"].includes(b.status)) set.closedAt = new Date();
      if (b.status === "reopened") Object.assign(set, { resolvedAt: null, closedAt: null });
      set.customerUnread = Boolean(str(b?.publicNote, 1000)) || c.customerUnread;
      push.history = { from: c.status, to: b.status, byId: new Types.ObjectId(me), byName: myName, publicNote: str(b?.publicNote, 1000), privateReason: str(b?.privateReason, 1000), at: new Date() };
      statusChanged = true;
    }
    if (b?.priority !== undefined) {
      if (!(PRIORITIES as readonly string[]).includes(b.priority)) throw new BadRequestException("Unknown priority.");
      set.priority = b.priority;
    }
    if (b?.assignedTo !== undefined) {
      const a = b.assignedTo ? oid(b.assignedTo) : null;
      if (b.assignedTo && (!a || !(await this.s.staffWith(SS.VIEW)).includes(String(a)))) throw new BadRequestException("Choose a member of the support team.");
      set.assignedTo = a;
      set.assignedAt = a ? new Date() : null;
      if (a && ["new", "open"].includes(c.status) && !set.status) {
        set.status = "assigned";
        push.history = { from: c.status, to: "assigned", byId: new Types.ObjectId(me), byName: myName, at: new Date() };
        statusChanged = true;
      }
    }
    if (b?.followUpAt !== undefined) {
      const d = b.followUpAt ? new Date(b.followUpAt) : null;
      if (d && Number.isNaN(d.getTime())) throw new BadRequestException("Enter a valid follow-up date.");
      set.followUpAt = d;
      set.followUpNotifiedAt = null;
    }
    if (b?.resolution !== undefined) set.resolution = str(b.resolution, 3000);
    if (b?.linkReference) {
      const other = (await this.s.cases.findOne({ reference: str(b.linkReference, 20).toUpperCase() }).select("_id").lean().exec()) as Lean | null;
      if (!other || String(other._id) === String(c._id)) throw new BadRequestException("That reference was not found.");
      await this.s.cases.updateOne({ _id: other._id }, { $addToSet: { linkedCaseIds: c._id } }).exec();
      push.linkedCaseIds = other._id;
    }
    if (b?.consultation && c.kind === "consultation") {
      // One booking system: with online booking on, times are set through Availability & Schedule.
      const booking = ((await this.s.model(SS_MODELS.availability)?.findOne({ _id: "main" }).select("enabled").lean().exec()) as Lean | null)?.enabled === true;
      if (booking && b.consultation.startsAt) throw new BadRequestException("Online booking is on: schedule this appointment from the Appointment panel so availability and double-booking rules apply.");
      const start = b.consultation.startsAt ? new Date(b.consultation.startsAt) : null;
      if (start && Number.isNaN(start.getTime())) throw new BadRequestException("Enter a valid appointment time.");
      const duration = Math.max(15, Math.min(240, Number(b.consultation.durationMinutes) || c.consultation?.durationMinutes || 30));
      const rep = set.assignedTo !== undefined ? set.assignedTo : c.assignedTo;
      if (start) {
        if (!rep) throw new BadRequestException("Assign a representative before confirming the appointment.");
        const end = new Date(start.getTime() + duration * 60000);
        // No double booking for the same representative.
        const clash = (await this.s.cases
          .find({ _id: { $ne: c._id }, kind: "consultation", assignedTo: rep, status: { $in: ["confirmed", "rescheduled"] }, "consultation.startsAt": { $lt: end, $gte: new Date(start.getTime() - 240 * 60000) } })
          .select("reference consultation")
          .lean()
          .exec()) as Lean[];
        const overlap = clash.find((x) => new Date(x.consultation.startsAt).getTime() + (x.consultation.durationMinutes ?? 30) * 60000 > start.getTime());
        if (overlap) throw new BadRequestException(`This representative already has ${overlap.reference} at that time.`);
      }
      set["consultation.startsAt"] = start;
      set["consultation.durationMinutes"] = duration;
      if (b.consultation.method !== undefined) set["consultation.method"] = (CONSULTATION_METHODS as readonly string[]).includes(b.consultation.method) ? b.consultation.method : c.consultation?.method;
      if (b.consultation.meetingLink !== undefined) {
        const link = str(b.consultation.meetingLink, 300);
        if (link && !/^(https:\/\/|\/)/.test(link)) throw new BadRequestException("Meeting links must start with https:// or be a Fockis page.");
        set["consultation.meetingLink"] = link;
      }
      if (b.consultation.location !== undefined) set["consultation.location"] = str(b.consultation.location, 200);
      if (start && !set.status && ["requested", "confirmed", "rescheduled"].includes(c.status)) {
        set.status = c.status === "requested" ? "confirmed" : "rescheduled";
        push.history = { from: c.status, to: set.status, byId: new Types.ObjectId(me), byName: myName, publicNote: str(b?.publicNote, 1000), at: new Date() };
        statusChanged = true;
      }
    }
    // Only one atomic update, guarded on the status we read.
    const r = await this.s.cases.updateOne({ _id: c._id, status: c.status }, { $set: set, ...(Object.keys(push).length ? { $push: push } : {}) }).exec();
    if (!r.modifiedCount) throw new BadRequestException("Someone else changed this request. Reload and try again.");
    const fresh = await this.must(id);
    if (set.assignedTo && String(set.assignedTo) !== String(c.assignedTo ?? "")) await this.s.notify([set.assignedTo], { title: `Assigned to you: ${c.reference}`, message: c.title, link: `/admin/services-support/cases/${id}`, entityId: id });
    if (statusChanged) await this.tellCustomer(fresh, "status", str(b?.publicNote, 1000) || (fresh.kind === "consultation" && fresh.consultation?.startsAt ? `Appointment: ${new Date(fresh.consultation.startsAt).toUTCString()}${fresh.consultation.meetingLink ? ` — ${fresh.consultation.meetingLink}` : ""}` : ""));
    await this.audit(me, "update", fresh, Object.keys(set).filter((k) => k !== "lastActivityAt").join(", "));
    return this.get(actor, id);
  }

  async bulk(actor: Actor, b: Lean) {
    const me = this.need(actor, SS.MANAGE);
    const ids = (Array.isArray(b?.ids) ? b.ids : []).map(oid).filter(Boolean).slice(0, 100);
    if (!ids.length) throw new BadRequestException("Choose requests.");
    let n = 0;
    for (const id of ids) {
      try {
        await this.update(actor, String(id), { ...(b.assignedTo !== undefined ? { assignedTo: b.assignedTo } : {}), ...(b.status ? { status: b.status } : {}), ...(b.priority ? { priority: b.priority } : {}) });
        n++;
      } catch {
        /* a request that cannot take the change is skipped */
      }
    }
    await this.audit(me, "bulk", null, `${n} of ${ids.length} updated`);
    return { updated: n, skipped: ids.length - n };
  }

  private async tellCustomer(c: Lean, kind: "status" | "reply", detail: string) {
    if (kind === "status" && c.status === "draft") return;
    if (c.requesterUserId) {
      await this.s.notify([c.requesterUserId], {
        title: kind === "reply" ? `New reply on ${c.reference}` : `${c.reference}: ${STATUS_LABEL[c.status] ?? c.status}`,
        message: kind === "reply" ? "A member of the Fockis team replied." : detail.slice(0, 160) || `Your request is now ${STATUS_LABEL[c.status] ?? c.status}.`,
        link: `/support/my-requests/${String(c._id)}`,
        entityId: String(c._id),
      });
    }
    if (c.contact?.email && c.consent?.contact !== false) await this.s.customerUpdate(c, kind, detail);
  }

  async reply(actor: Actor, id: string, body: Lean, files: UploadedSupportFile[]) {
    const me = this.need(actor, SS.REPLY);
    const c = await this.must(id);
    if (c.status === "draft") throw new BadRequestException("Submit the draft before writing to the customer.");
    const text = str(body?.body, 5000);
    if (!text && !files.length) throw new BadRequestException("Write a message or attach a file.");
    const attachments = await this.cases.upload(String(c._id), files.slice(0, 8), "staff", true);
    const now = new Date();
    const set: Lean = { lastActivityAt: now, customerUnread: true, ...(c.firstResponseAt ? {} : { firstResponseAt: now }) };
    const push: Lean = { messages: { author: "agent", authorId: new Types.ObjectId(me), authorName: await this.name(me), body: text, attachments, createdAt: now } };
    const ask = body?.askInfo === true || body?.askInfo === "true";
    if (ask) {
      const to = c.kind === "ticket" ? "awaiting_customer" : c.kind === "service_request" ? "awaiting_information" : null;
      if (to && to !== c.status) {
        set.status = to;
        push.history = { from: c.status, to, byId: new Types.ObjectId(me), byName: await this.name(me), publicNote: "We need more information from you.", at: now };
      }
    } else if (["new", "open", "assigned"].includes(c.status) && c.kind === "service_request") {
      set.status = "contacted";
      push.history = { from: c.status, to: "contacted", byId: new Types.ObjectId(me), byName: await this.name(me), at: now };
    }
    await this.s.cases.updateOne({ _id: c._id }, { $set: set, $push: push }).exec();
    const fresh = await this.must(id);
    await this.tellCustomer(fresh, "reply", text);
    await this.audit(me, "reply", fresh, ask ? "asked for information" : "replied");
    return this.get(actor, id);
  }

  /** Private internal note: never shown, notified or emailed to the customer. */
  async note(actor: Actor, id: string, body: Lean) {
    const me = this.need(actor, SS.NOTES);
    const text = str(body?.body, 2000);
    if (text.length < 2) throw new BadRequestException("Write the note.");
    const c = await this.must(id);
    await this.s.cases.updateOne({ _id: c._id }, { $push: { notes: { authorId: new Types.ObjectId(me), authorName: await this.name(me), body: text, createdAt: new Date() } } }).exec();
    return this.get(actor, id);
  }

  async addFiles(actor: Actor, id: string, files: UploadedSupportFile[], visible: boolean) {
    const me = this.need(actor, SS.MANAGE);
    const c = await this.must(id);
    const list = await this.cases.upload(String(c._id), files.slice(0, 8), "staff", visible);
    await this.s.cases.updateOne({ _id: c._id }, { $push: { attachments: { $each: list } } }).exec();
    await this.audit(me, "files", c, `${list.length} file(s)`);
    return this.get(actor, id);
  }

  async file(actor: Actor, id: string, key: string) {
    this.need(actor, SS.VIEW);
    return this.cases.fileLink(await this.must(id), key, true);
  }

  async exportCsv(actor: Actor, q: Lean) {
    const me = this.need(actor, SS.EXPORT);
    const rows = (await this.s.cases.find(this.filter(q, me)).sort({ createdAt: -1 }).limit(5000).lean().exec()) as Lean[];
    const names = await this.s.names(rows.map((c) => c.assignedTo));
    const header = ["Reference", "Type", "Customer", "Email", "Phone", "Organization", "Customer type", "Service / category", "Title", "Source", "Country", "Priority", "Status", "Assigned", "Submitted", "Last activity", "Next follow-up"];
    const data = rows.map((c) => {
      const r = this.row(c, names);
      return [r.reference, r.kind, r.customer, r.email, c.contact?.phone ?? "", r.organization, r.customerType, r.what, r.title, r.source, r.country, r.priority, r.statusLabel, r.assignedName, iso(r.createdAt), iso(r.lastActivityAt), iso(r.followUpAt)];
    });
    await this.audit(me, "export", null, `${rows.length} rows`);
    return { filename: `fockis-services-support-${new Date().toISOString().slice(0, 10)}.csv`, body: buildCsv(header, data as any) };
  }

  /* =========================================================== customers */

  private customerInput(b: Lean) {
    const out = {
      contact: {
        firstName: str(b?.firstName ?? b?.contact?.firstName, 80),
        lastName: str(b?.lastName ?? b?.contact?.lastName, 80),
        email: str(b?.email ?? b?.contact?.email, 200).toLowerCase(),
        phone: str(b?.phone ?? b?.contact?.phone, 40),
        whatsapp: str(b?.whatsapp ?? b?.contact?.whatsapp, 40),
        language: str(b?.language ?? b?.contact?.language, 5) || "en",
        contactMethod: str(b?.contactMethod ?? b?.contact?.contactMethod, 20) || "email",
        contactTime: str(b?.contactTime ?? b?.contact?.contactTime, 80),
      },
      entity: {
        customerType: (CUSTOMER_TYPES as readonly string[]).includes(b?.customerType ?? b?.entity?.customerType) ? b?.customerType ?? b?.entity?.customerType : "individual",
        name: str(b?.entityName ?? b?.entity?.name, 160),
        category: str(b?.category ?? b?.entity?.category, 80),
        representative: str(b?.representative ?? b?.entity?.representative, 120),
        position: str(b?.position ?? b?.entity?.position, 80),
        fockisPage: str(b?.fockisPage ?? b?.entity?.fockisPage, 300),
        website: str(b?.website ?? b?.entity?.website, 300),
        social: (Array.isArray(b?.social) ? b.social : String(b?.social ?? "").split(/[\s,]+/)).map((x: unknown) => str(x, 300)).filter(Boolean).slice(0, 8),
        street: str(b?.street ?? b?.entity?.street, 200),
        city: str(b?.city ?? b?.entity?.city, 100),
        region: str(b?.region ?? b?.entity?.region, 100),
        postalCode: str(b?.postalCode ?? b?.entity?.postalCode, 20),
        country: str(b?.country ?? b?.entity?.country, 80),
      },
      needs: str(b?.needs, 5000),
      source: (SOURCES as readonly string[]).includes(b?.source) ? b.source : "admin_registration",
    };
    if (out.contact.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(out.contact.email)) throw new BadRequestException("Enter a valid email address.");
    if (!out.contact.firstName && !out.contact.lastName && !out.entity.name) throw new BadRequestException("Enter the customer's name or the business / organization name.");
    return out;
  }

  async customers(actor: Actor, q: Lean) {
    this.need(actor, SS.VIEW);
    const f: Lean = { mergedInto: null };
    const term = str(q?.q, 80);
    if (term) {
      const re = new RegExp(rx(term), "i");
      f.$or = [{ "contact.firstName": re }, { "contact.lastName": re }, { "contact.email": re }, { "contact.phone": re }, { "entity.name": re }];
    }
    if (q?.assigned === "me") f.representativeId = new Types.ObjectId(actorId(actor));
    if (q?.followUp === "overdue") f.followUpAt = { $lte: new Date() };
    const rows = (await this.s.customers.find(f).sort({ updatedAt: -1 }).limit(200).lean().exec()) as Lean[];
    const names = await this.s.names(rows.map((r) => r.representativeId));
    return {
      items: rows.map((r) => ({ id: String(r._id), name: fullName(r.contact), email: r.contact?.email, phone: r.contact?.phone, organization: r.entity?.name, customerType: r.entity?.customerType, country: r.entity?.country, representative: names.get(String(r.representativeId)) ?? "", followUpAt: r.followUpAt, visits: (r.visits ?? []).length, updatedAt: r.updatedAt })),
    };
  }

  async customer(actor: Actor, id: string) {
    this.need(actor, SS.VIEW);
    const r = (await this.s.customers.findById(oid(id)).lean().exec()) as Lean | null;
    if (!r) throw new NotFoundException("Customer not found.");
    const canNotes = hasPermission(actor, SS.NOTES);
    const cases = (await this.s.cases.find({ customerId: r._id }).sort({ createdAt: -1 }).limit(100).lean().exec()) as Lean[];
    const names = await this.s.names([r.representativeId, ...(r.notes ?? []).map((n: Lean) => n.authorId), ...cases.map((c) => c.assignedTo)]);
    const user = r.linkedUserId ? await this.s.userBrief(r.linkedUserId) : null;
    const services = r.serviceIds?.length ? ((await this.s.services.find({ _id: { $in: r.serviceIds } }).select("name").lean().exec()) as Lean[]) : [];
    return {
      id: String(r._id),
      contact: r.contact,
      entity: r.entity,
      needs: r.needs,
      source: r.source,
      consent: r.consent,
      representativeId: r.representativeId ? String(r.representativeId) : null,
      representative: names.get(String(r.representativeId)) ?? "",
      followUpAt: r.followUpAt,
      linkedUser: user ? { id: String(user._id), name: `${user.firstName ?? ""} ${user.lastName ?? ""}`.trim() || user.username } : null,
      linkedEntity: r.linkedEntityId ? { type: r.linkedEntityType, id: String(r.linkedEntityId) } : null,
      services: services.map((s) => ({ id: String(s._id), name: s.name })),
      serviceIds: (r.serviceIds ?? []).map(String),
      visits: (r.visits ?? []).map((v: Lean) => ({ id: String(v._id), date: v.date, location: v.location, summary: v.summary, by: v.byName, at: v.at })),
      files: (r.files ?? []).map(fileOut),
      notes: canNotes ? (r.notes ?? []).map((n: Lean) => ({ id: String(n._id), body: n.body, author: n.authorName || names.get(String(n.authorId)) || "Staff", createdAt: n.createdAt })) : null,
      cases: cases.map((c) => this.row(c, names)),
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    };
  }

  /** Register customer information (also during a physical visit). Never creates an account or an entity. */
  async saveCustomer(actor: Actor, id: string | null, b: Lean, files: UploadedSupportFile[]) {
    const me = this.need(actor, SS.CUSTOMERS);
    const input = this.customerInput(b);
    const rep = b?.representativeId ? oid(b.representativeId) : null;
    if (b?.representativeId && (!rep || !(await this.s.staffWith(SS.VIEW)).includes(String(rep)))) throw new BadRequestException("Choose a member of the support team.");
    const link = b?.linkedUserId ? oid(b.linkedUserId) : null;
    if (b?.linkedUserId && (!link || !(await this.s.userBrief(link)))) throw new BadRequestException("That Fockis account was not found.");
    const svc = (Array.isArray(b?.serviceIds) ? b.serviceIds : []).map(oid).filter(Boolean) as Types.ObjectId[];
    const followUp = b?.followUpAt ? new Date(b.followUpAt) : null;
    const consent = b?.consent === true || b?.consent === "true";
    const set: Lean = {
      ...input,
      representativeId: rep,
      linkedUserId: link,
      serviceIds: svc,
      followUpAt: followUp && !Number.isNaN(followUp.getTime()) ? followUp : null,
      consent: { contact: consent, at: consent ? new Date() : null },
    };
    let _id = oid(id);
    if (_id) {
      const r = await this.s.customers.updateOne({ _id }, { $set: set }).exec();
      if (!r.matchedCount) throw new NotFoundException("Customer not found.");
    } else {
      _id = new Types.ObjectId();
      await this.s.customers.create({ _id, ...set, createdBy: new Types.ObjectId(me) });
    }
    const myName = await this.name(me);
    if (b?.visitDate || b?.visitLocation || b?.visitSummary) {
      await this.s.customers.updateOne({ _id }, { $push: { visits: { date: isoDay(b.visitDate), location: str(b.visitLocation, 200), summary: str(b.visitSummary, 3000), byId: new Types.ObjectId(me), byName: myName, at: new Date() } } }).exec();
    }
    const note = str(b?.privateNote, 2000);
    if (note && hasPermission(actor, SS.NOTES)) await this.s.customers.updateOne({ _id }, { $push: { notes: { authorId: new Types.ObjectId(me), authorName: myName, body: note, createdAt: new Date() } } }).exec();
    if (files.length) {
      const list = await this.cases.upload(`cust-${String(_id)}`, files.slice(0, 8), "staff", false);
      await this.s.customers.updateOne({ _id }, { $push: { files: { $each: list } } }).exec();
    }
    await this.audit(me, id ? "customer_update" : "customer_create", null, `${fullName(input.contact) || input.entity.name}`);
    return this.customer(actor, String(_id));
  }

  async customerFile(actor: Actor, id: string, key: string) {
    this.need(actor, SS.VIEW);
    const r = (await this.s.customers.findById(oid(id)).select("files").lean().exec()) as Lean | null;
    if (!r) throw new NotFoundException("Customer not found.");
    return this.cases.fileLink({ attachments: r.files ?? [] }, key, true);
  }

  /** Merge a verified duplicate into this record (requests follow). */
  async mergeCustomer(actor: Actor, id: string, b: Lean) {
    const me = this.need(actor, SS.CUSTOMERS);
    const target = oid(id);
    const dup = oid(b?.duplicateId);
    if (!target || !dup || String(target) === String(dup)) throw new BadRequestException("Choose the duplicate record.");
    const d = (await this.s.customers.findOne({ _id: dup, mergedInto: null }).lean().exec()) as Lean | null;
    if (!d || !(await this.s.customers.exists({ _id: target }))) throw new NotFoundException("Customer not found.");
    await this.s.customers.updateOne({ _id: target }, { $push: { visits: { $each: d.visits ?? [] }, files: { $each: d.files ?? [] }, notes: { $each: d.notes ?? [] } }, $addToSet: { serviceIds: { $each: d.serviceIds ?? [] } } }).exec();
    await this.s.cases.updateMany({ customerId: dup }, { $set: { customerId: target } }).exec();
    await this.s.customers.updateOne({ _id: dup }, { $set: { mergedInto: target } }).exec();
    await this.audit(me, "customer_merge", null, `${String(dup)} → ${String(target)}`);
    return this.customer(actor, String(target));
  }

  /* ================================================================ page */

  async pageGet(actor: Actor) {
    this.need(actor, SS.PAGE_EDIT);
    const row = (await this.s.page.findById("main").lean().exec()) as Lean;
    const Help = this.s.model("HelpArticle");
    const faqs = Help ? ((await Help.find({ kind: "faq", status: { $in: ["published", "draft"] } }).select("title summary status").sort({ order: 1 }).limit(300).lean().exec()) as Lean[]) : [];
    return {
      draft: row?.draft ?? row?.published,
      published: row?.published,
      version: row?.version ?? 0,
      publishedAt: row?.publishedAt,
      draftUpdatedAt: row?.draftUpdatedAt,
      hasDraft: JSON.stringify(row?.draft) !== JSON.stringify(row?.published),
      faqs: faqs.map((f) => ({ id: String(f._id), question: f.title, answer: f.summary, status: f.status })),
      icons: ICONS,
      canPublish: hasPermission(actor, SS.PAGE_PUBLISH),
      canManageFaqs: hasPermission(actor, "help.content.manage"),
    };
  }

  /** Draft changes never touch the live page. */
  async pageSave(actor: Actor, b: Lean) {
    const me = this.need(actor, SS.PAGE_EDIT);
    const clean = cleanPage(b?.config);
    await this.s.page.updateOne({ _id: "main" }, { $set: { draft: clean, draftUpdatedAt: new Date(), draftUpdatedBy: new Types.ObjectId(me) } }).exec();
    return this.pageGet(actor);
  }

  async pagePublish(actor: Actor, b: Lean) {
    const me = this.need(actor, SS.PAGE_PUBLISH);
    const row = (await this.s.page.findById("main").lean().exec()) as Lean;
    const config = cleanPage(b?.config ?? row.draft);
    const version = Number(row.version ?? 0) + 1;
    const r = await this.s.page.updateOne({ _id: "main", version: row.version }, { $set: { draft: config, published: config, version, publishedAt: new Date(), publishedBy: new Types.ObjectId(me) } }).exec();
    if (!r.modifiedCount) throw new BadRequestException("Someone else published at the same time. Reload the editor.");
    await this.s.versions.create({ version, config, previous: row.published, summary: str(b?.summary, 200) || "Published changes", publishedBy: new Types.ObjectId(me), publishedByName: await this.name(me), publishedAt: new Date() });
    await this.audit(me, "page_publish", null, `version ${version}`);
    return this.pageGet(actor);
  }

  async pageDiscard(actor: Actor) {
    this.need(actor, SS.PAGE_EDIT);
    const row = (await this.s.page.findById("main").lean().exec()) as Lean;
    await this.s.page.updateOne({ _id: "main" }, { $set: { draft: row.published, draftUpdatedAt: new Date() } }).exec();
    return this.pageGet(actor);
  }

  async pageVersions(actor: Actor) {
    this.need(actor, SS.PAGE_EDIT);
    const rows = (await this.s.versions.find({}).select("version summary publishedByName publishedAt").sort({ version: -1 }).limit(100).lean().exec()) as Lean[];
    return { items: rows.map((v) => ({ version: v.version, summary: v.summary, by: v.publishedByName, at: v.publishedAt })) };
  }

  /** Loads an older version (or the original design) into the draft; publishing makes it live. */
  async pageRestore(actor: Actor, b: Lean) {
    const me = this.need(actor, SS.PAGE_PUBLISH);
    let config: Lean;
    if (b?.original === true) {
      config = defaultPage();
      const first = (await this.s.versions.findOne({ version: 1 }).lean().exec()) as Lean | null;
      const sf = config.sections.find((x: Lean) => x.type === "services_faq");
      const firstSf = first?.config?.sections?.find((x: Lean) => x.type === "services_faq");
      if (sf && firstSf) sf.faqIds = firstSf.faqIds;
    } else {
      const v = (await this.s.versions.findOne({ version: Number(b?.version) }).lean().exec()) as Lean | null;
      if (!v) throw new NotFoundException("Version not found.");
      config = v.config;
    }
    await this.s.page.updateOne({ _id: "main" }, { $set: { draft: cleanPage(config), draftUpdatedAt: new Date(), draftUpdatedBy: new Types.ObjectId(me) } }).exec();
    await this.audit(me, "page_restore", null, b?.original ? "original design" : `version ${b?.version}`);
    return this.pageGet(actor);
  }

  /* ============================================================ catalog */

  async catalog(actor: Actor) {
    this.need(actor, SS.VIEW);
    const rows = (await this.s.services.find({}).sort({ status: 1, order: 1 }).lean().exec()) as Lean[];
    const counts = (await this.s.cases.aggregate([{ $match: { kind: "service_request" } }, { $unwind: "$serviceIds" }, { $group: { _id: "$serviceIds", n: { $sum: 1 } } }]).exec()) as Lean[];
    const byId = new Map(counts.map((c) => [String(c._id), c.n]));
    const cats = await this.categoryRows();
    return {
      items: rows.map((x) => ({
        id: String(x._id),
        slug: x.slug,
        name: x.name,
        icon: x.icon,
        imageUrl: x.imageUrl,
        summary: x.summary,
        description: x.description,
        status: x.status,
        available: x.available !== false,
        order: x.order,
        pricing: x.pricing,
        customerTypes: x.customerTypes ?? [],
        requiredInfo: x.requiredInfo,
        documents: x.documents,
        requests: byId.get(String(x._id)) ?? 0,
        categoryId: x.categoryId ? String(x.categoryId) : null,
        featured: Boolean(x.featured),
        popular: Boolean(x.popular),
        included: x.included ?? [],
        excluded: x.excluded ?? [],
        duration: x.duration ?? "",
        deliveryMethods: x.deliveryMethods ?? [],
        devices: x.devices ?? [],
        countries: x.countries ?? [],
        languages: x.languages ?? [],
        agreement: x.agreement ?? "",
        faqs: x.faqs ?? [],
        actions: x.actions ?? ["request"],
        seo: x.seo ?? { title: "", description: "" },
      })),
      categories: cats.map((c) => ({ id: String(c._id), slug: c.slug, name: c.name, description: c.description ?? "", icon: c.icon, order: c.order, active: c.active !== false, services: rows.filter((x) => String(x.categoryId ?? "") === String(c._id)).length })),
      icons: ICONS,
      options: {
        states: Object.entries(STATE_LABEL).map(([value, label]) => ({ value, label })),
        pricing: Object.entries(PRICING_LABEL).map(([value, label]) => ({ value, label })),
        delivery: DELIVERY_METHODS.map((v) => ({ value: v, label: DELIVERY_LABEL[v] })),
        devices: SUPPORTED_DEVICES.map((v) => ({ value: v, label: DEVICE_LABEL[v] })),
        actions: [
          { value: "request", label: "Request Service" },
          { value: "quote", label: "Request Quote" },
          { value: "book", label: "Book Appointment" },
          { value: "contact", label: "Contact Support" },
        ],
      },
    };
  }

  private async categoryRows(): Promise<Lean[]> {
    const Cat = this.s.categories;
    const rows = Cat ? ((await Cat.find({}).sort({ order: 1, name: 1 }).lean().exec()) as Lean[]) : [];
    return rows.sort((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0) || String(a.name).localeCompare(String(b.name)));
  }

  private catalogError(e: unknown): never {
    if (e instanceof CatalogInputError) throw new BadRequestException(e.message);
    throw e;
  }

  /** Create or edit a category. */
  async saveCategory(actor: Actor, id: string | null, b: Lean) {
    const me = this.need(actor, SS.CATALOG);
    const Cat = this.s.categories;
    if (!Cat) throw new BadRequestException("Categories are not available.");
    let set: Lean;
    try {
      set = cleanCategory(b);
    } catch (e) {
      this.catalogError(e);
    }
    if (id) {
      const r = await Cat.updateOne({ _id: oid(id) }, { $set: { ...set!, updatedBy: new Types.ObjectId(me) } }).exec();
      if (!((r as Lean).matchedCount ?? (r as Lean).modifiedCount)) throw new NotFoundException("Category not found.");
    } else {
      const base = slugify(set!.name) || "category";
      let slug = base;
      for (let i = 2; await Cat.exists({ slug }); i++) slug = `${base}-${i}`;
      const last = (await Cat.findOne({}).sort({ order: -1 }).select("order").lean().exec()) as Lean | null;
      await Cat.create({ ...set!, slug, order: Number(last?.order ?? -1) + 1, updatedBy: new Types.ObjectId(me) });
    }
    await this.audit(me, id ? "category_update" : "category_create", null, set!.name);
    return this.catalog(actor);
  }

  async reorderCategories(actor: Actor, b: Lean) {
    const me = this.need(actor, SS.CATALOG);
    const Cat = this.s.categories;
    if (!Cat) return this.catalog(actor);
    const ids = (Array.isArray(b?.ids) ? b.ids : []).map(oid).filter(Boolean) as Types.ObjectId[];
    await Promise.all(ids.map((id, i) => Cat.updateOne({ _id: id }, { $set: { order: i } }).exec()));
    await this.audit(me, "category_reorder", null, `${ids.length} categories`);
    return this.catalog(actor);
  }

  /** Copy of a service as an unpublished draft ("… (copy)"). */
  async duplicateService(actor: Actor, id: string) {
    const me = this.need(actor, SS.CATALOG);
    const src = (await this.s.services.findById(oid(id)).lean().exec()) as Lean | null;
    if (!src) throw new NotFoundException("Service not found.");
    const { _id, createdAt, updatedAt, __v, ...rest } = src;
    void _id;
    void createdAt;
    void updatedAt;
    void __v;
    const name = `${src.name} (copy)`.slice(0, 80);
    const base = slugify(name) || "service";
    let slug = base;
    for (let i = 2; await this.s.services.exists({ slug }); i++) slug = `${base}-${i}`;
    await this.s.services.create({ ...rest, name, slug, status: "draft", featured: false, popular: false, order: Number(src.order ?? 0) + 1, updatedBy: new Types.ObjectId(me) });
    await this.audit(me, "catalog_duplicate", null, name);
    return this.catalog(actor);
  }

  async saveService(actor: Actor, id: string | null, b: Lean) {
    const me = this.need(actor, SS.CATALOG);
    const catIds = new Set((await this.categoryRows()).map((c) => String(c._id)));
    let clean: Lean;
    try {
      clean = cleanService(b, catIds);
    } catch (e) {
      this.catalogError(e);
    }
    const name = clean!.name;
    const set: Lean = { ...clean!, categoryId: clean!.categoryId ? new Types.ObjectId(clean!.categoryId) : null, updatedBy: new Types.ObjectId(me) };
    if (id) {
      const r = await this.s.services.updateOne({ _id: oid(id) }, { $set: set }).exec();
      if (!((r as Lean).matchedCount ?? (r as Lean).modifiedCount)) throw new NotFoundException("Service not found.");
    } else {
      const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "service";
      let slug = base;
      for (let i = 2; await this.s.services.exists({ slug }); i++) slug = `${base}-${i}`;
      const last = (await this.s.services.findOne({}).sort({ order: -1 }).select("order").lean().exec()) as Lean | null;
      await this.s.services.create({ ...set, slug, order: Number(last?.order ?? -1) + 1 });
    }
    await this.audit(me, "catalog_save", null, name);
    return this.catalog(actor);
  }

  async reorderServices(actor: Actor, b: Lean) {
    const me = this.need(actor, SS.CATALOG);
    const ids = (Array.isArray(b?.ids) ? b.ids : []).map(oid).filter(Boolean) as Types.ObjectId[];
    await Promise.all(ids.map((id, i) => this.s.services.updateOne({ _id: id }, { $set: { order: i } }).exec()));
    await this.audit(me, "catalog_reorder", null, `${ids.length} services`);
    return this.catalog(actor);
  }

  /* =============================================================== audit */

  /** Admin Center audit log (AuditLog collection, same shape as AuditService.log). */
  private async audit(actorUserId: string, action: string, c: Lean | null, details: string) {
    const Audit = this.s.model("AuditLog");
    if (!Audit) return;
    try {
      await Audit.create({ userId: actorUserId, action: `services_support.${action}`, module: "services_support", targetId: c ? String(c._id) : undefined, metadata: { reference: c?.reference ?? null, details: details.slice(0, 300) } });
    } catch {
      /* the audit trail never blocks the action; each case also keeps its own history */
    }
  }
}

function iso(v: unknown) {
  return v ? new Date(v as string).toISOString() : "";
}
