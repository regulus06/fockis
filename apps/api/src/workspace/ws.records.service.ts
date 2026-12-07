/**
 * ws.records.service.ts — contacts (with duplicate detection), notes, tasks,
 * signatures, selection lists, preferences, drafts, communication permissions,
 * calendar, dashboard and exports. Every query is scoped to the owner.
 */

import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Types } from "mongoose";

import { WsAccessService } from "./ws.access.service";
import { WS_CONSENT_METHODS, WS_CONSENT_PURPOSES, WS_DEFAULT_LISTS, WS_DRAFT_TTL_MS, WS_LISTS, type WsConsentPurpose, type WsList } from "./ws.constants";
import { type Lean } from "./ws.schemas";
import { bool, date, esc, iso, oid, oidOrNull, str, WsStore } from "./ws.store";
import { normEmail, normPhone, sanitizeHtml, validEmail, validZone } from "./ws.template";
import type { Actor } from "../reports/utils/actor";
import { toPublicLink } from "../config/public-url";

export interface ParticipantInput {
  contactId?: string | null;
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
  organization?: string;
  title?: string;
  category?: string;
  language?: string;
  address?: string;
  info?: string;
}

export type ResolveResult =
  | { status: "existing" | "linked" | "saved"; contactId: Types.ObjectId; contact: Lean }
  | { status: "not_saved"; contactId: null; contact: null }
  | { status: "conflict"; contactId: null; contact: null; candidates: Lean[] };

const PAGE = 25;
const PRIORITIES = ["low", "normal", "high", "urgent"];

export function contactOut(c: Lean) {
  return {
    id: String(c._id),
    firstName: c.firstName,
    lastName: c.lastName,
    fullName: [c.firstName, c.lastName].filter(Boolean).join(" "),
    email: c.email,
    phone: c.phone,
    organization: c.organization,
    title: c.title,
    category: c.category,
    language: c.language,
    address: c.address,
    info: c.info,
    archived: Boolean(c.archived),
    lastActivityAt: iso(c.lastActivityAt),
    createdAt: iso(c.createdAt),
  };
}

export const noteOut = (n: Lean) => ({ id: String(n._id), title: n.title, category: n.category, content: n.content, priority: n.priority, tags: n.tags ?? [], folder: n.folder, pinned: Boolean(n.pinned), contactId: n.contactId ? String(n.contactId) : null, meetingId: n.meetingId ? String(n.meetingId) : null, taskId: n.taskId ? String(n.taskId) : null, archived: Boolean(n.archived), createdAt: iso(n.createdAt), updatedAt: iso(n.updatedAt) });

export function taskOut(t: Lean) {
  const overdue = t.status !== "completed" && t.status !== "cancelled" && t.dueAt && new Date(t.dueAt).getTime() < Date.now();
  return { id: String(t._id), title: t.title, description: t.description, category: t.category, priority: t.priority, startDate: iso(t.startDate), dueAt: iso(t.dueAt), status: overdue ? "overdue" : t.status, storedStatus: t.status, contactId: t.contactId ? String(t.contactId) : null, meetingId: t.meetingId ? String(t.meetingId) : null, fromMeeting: Boolean(t.sourceKey), archived: Boolean(t.archived), completedAt: iso(t.completedAt), createdAt: iso(t.createdAt) };
}

@Injectable()
export class WsRecordsService {
  constructor(
    private readonly s: WsStore,
    private readonly access: WsAccessService,
  ) {}

  /* =============================================================== contacts */

  cleanContact(b: ParticipantInput) {
    const email = str(b.email, 200);
    if (email && !validEmail(email)) throw new BadRequestException(`"${email}" is not a valid email address.`);
    const firstName = str(b.firstName, 80);
    if (!firstName) throw new BadRequestException("First name is required.");
    return {
      firstName,
      lastName: str(b.lastName, 80),
      email,
      emailNorm: normEmail(email),
      phone: str(b.phone, 40),
      phoneNorm: normPhone(b.phone),
      organization: str(b.organization, 160),
      title: str(b.title, 120),
      category: str(b.category, 60) || "other",
      language: ["en", "fr", "ht", "es"].includes(String(b.language)) ? String(b.language) : "en",
      address: str(b.address, 300),
      info: str(b.info, 2000),
    };
  }

  /** Contacts of this owner matching the email or phone (never other users'). */
  async findMatches(owner: string, email: string, phone: string): Promise<{ byEmail: Lean[]; byPhone: Lean[] }> {
    const e = normEmail(email);
    const p = normPhone(phone);
    const base = { owner: oid(owner), deletedAt: null };
    const [byEmail, byPhone] = await Promise.all([e ? this.s.contacts.find({ ...base, emailNorm: e }).limit(5).lean().exec() : [], p ? this.s.contacts.find({ ...base, phoneNorm: p }).limit(5).lean().exec() : []]);
    return { byEmail: byEmail as Lean[], byPhone: byPhone as Lean[] };
  }

  /**
   * Link or create the contact for a meeting participant.
   *  - an explicit contactId must belong to the owner;
   *  - one reliable match (email and/or phone pointing to the same contact) is linked;
   *  - email and phone pointing to different contacts → conflict (the user chooses);
   *  - otherwise a new contact is created only when automatic saving is on.
   * Existing information is never overwritten; only empty fields are filled.
   */
  async resolveParticipant(owner: string, p: ParticipantInput, autoSave: boolean, chosen?: string | null): Promise<ResolveResult> {
    if (p.contactId || chosen) {
      const c = await this.s.getOwned(this.s.contacts, owner, String(chosen ?? p.contactId), "Contact");
      await this.fillEmpty(c, p);
      return { status: p.contactId ? "existing" : "linked", contactId: c._id, contact: c };
    }
    const { byEmail, byPhone } = await this.findMatches(owner, p.email ?? "", p.phone ?? "");
    const ids = new Set([...byEmail, ...byPhone].map((c) => String(c._id)));
    if (ids.size > 1) return { status: "conflict", contactId: null, contact: null, candidates: [...byEmail, ...byPhone].filter((c, i, a) => a.findIndex((x) => String(x._id) === String(c._id)) === i).map(contactOut) };
    if (ids.size === 1) {
      const c = (byEmail[0] ?? byPhone[0]) as Lean;
      await this.fillEmpty(c, p);
      return { status: "linked", contactId: c._id, contact: c };
    }
    if (!autoSave) return { status: "not_saved", contactId: null, contact: null };
    const clean = this.cleanContact(p);
    await this.access.consume(owner, "contacts");
    const c = (await this.s.contacts.create({ ...clean, owner: oid(owner), lastActivityAt: new Date() })).toObject() as Lean;
    await this.s.log(owner, "contact", c._id, "created", "Saved from a meeting", c._id);
    return { status: "saved", contactId: c._id, contact: c };
  }

  private async fillEmpty(c: Lean, p: ParticipantInput) {
    const set: Lean = {};
    for (const k of ["lastName", "email", "phone", "organization", "title"] as const) {
      const v = str(p[k], 200);
      if (v && !c[k]) {
        if (k === "email" && !validEmail(v)) continue;
        set[k] = v;
        if (k === "email") set.emailNorm = normEmail(v);
        if (k === "phone") set.phoneNorm = normPhone(v);
      }
    }
    set.lastActivityAt = new Date();
    await this.s.contacts.updateOne({ _id: c._id, owner: c.owner }, { $set: set }).exec();
    Object.assign(c, set);
  }

  async listContacts(owner: string, q: Lean) {
    const filter: Lean = { owner: oid(owner), deletedAt: null, archived: q.archived === "1" };
    if (q.category) filter.category = str(q.category, 60);
    const term = str(q.q, 80);
    if (term) {
      const rx = new RegExp(esc(term), "i");
      filter.$or = [{ firstName: rx }, { lastName: rx }, { email: rx }, { organization: rx }, { phone: rx }];
    }
    const page = Math.max(1, Number(q.page) || 1);
    const [items, total] = await Promise.all([this.s.contacts.find(filter).sort(q.sort === "recent" ? { lastActivityAt: -1, createdAt: -1 } : { firstName: 1, lastName: 1 }).skip((page - 1) * PAGE).limit(PAGE).lean().exec(), this.s.contacts.countDocuments(filter).exec()]);
    return { items: (items as Lean[]).map(contactOut), total, page, pages: Math.max(1, Math.ceil(total / PAGE)) };
  }

  async createContact(actor: Actor, owner: string, b: Lean) {
    await this.access.require(actor, owner, ["contacts"]);
    const clean = this.cleanContact(b);
    if (!bool(b.force)) {
      const { byEmail, byPhone } = await this.findMatches(owner, clean.email, clean.phone);
      const dups = [...byEmail, ...byPhone].filter((c, i, a) => a.findIndex((x) => String(x._id) === String(c._id)) === i);
      if (dups.length) throw new ConflictException({ code: "DUPLICATE_CONTACT", message: "A contact with this email or phone already exists.", candidates: dups.map(contactOut) });
    }
    await this.access.consume(owner, "contacts");
    const c = (await this.s.contacts.create({ ...clean, owner: oid(owner) })).toObject();
    await this.s.log(owner, "contact", c._id, "created", "", c._id);
    return contactOut(c);
  }

  async updateContact(actor: Actor, owner: string, id: string, b: Lean) {
    await this.access.require(actor, owner, ["contacts"]);
    const c = await this.s.getOwned(this.s.contacts, owner, id, "Contact");
    const clean = this.cleanContact({ ...contactOut(c), ...b });
    await this.s.contacts.updateOne({ _id: c._id, owner: oid(owner) }, { $set: clean }).exec();
    await this.s.log(owner, "contact", c._id, "updated", "", c._id);
    return contactOut({ ...c, ...clean });
  }

  async archiveContact(actor: Actor, owner: string, id: string, archived: boolean) {
    await this.access.require(actor, owner, ["contacts"]);
    const c = await this.s.getOwned(this.s.contacts, owner, id, "Contact");
    await this.s.contacts.updateOne({ _id: c._id, owner: oid(owner) }, { $set: { archived } }).exec();
    return { ok: true };
  }

  /**
   * Deletes a contact. Meeting history keeps the participant's name only
   * (contact link removed); pending communications to the contact are
   * cancelled. `mode=erase` also removes the name/email/phone from history.
   */
  async deleteContact(actor: Actor, owner: string, id: string, mode: "keep_history" | "erase") {
    await this.access.require(actor, owner, ["contacts"], "view");
    const c = await this.s.getOwned(this.s.contacts, owner, id, "Contact");
    const o = oid(owner);
    await this.s.emails.updateMany({ owner: o, contactId: c._id, status: { $in: ["scheduled", "paused", "draft"] } }, { $set: { status: "cancelled", statusReason: "Contact deleted" } }).exec();
    await this.s.reminders.updateMany({ owner: o, contactId: c._id, status: { $in: ["active", "paused"] }, recipients: { $ne: "me" } }, { $set: { status: "cancelled", statusReason: "Contact deleted" } }).exec();
    await this.s.meetings.updateMany({ owner: o, "participants.contactId": c._id }, mode === "erase" ? { $set: { "participants.$[p].contactId": null, "participants.$[p].name": "Deleted contact", "participants.$[p].email": "", "participants.$[p].phone": "" } } : { $set: { "participants.$[p].contactId": null } }, { arrayFilters: [{ "p.contactId": c._id }] }).exec();
    await this.s.consents.deleteMany({ owner: o, contactId: c._id }).exec();
    await this.s.contacts.updateOne({ _id: c._id, owner: o }, { $set: { deletedAt: new Date(), firstName: "Deleted", lastName: "", email: "", emailNorm: "", phone: "", phoneNorm: "", info: "", address: "" } }).exec();
    await this.access.release(owner, "contacts");
    return { ok: true };
  }

  async contactDetail(owner: string, id: string) {
    const c = await this.s.getOwned(this.s.contacts, owner, id, "Contact");
    const o = oid(owner);
    const now = new Date();
    const [meetings, notes, tasks, reminders, emails, consents, activity] = await Promise.all([
      this.s.meetings.find({ owner: o, "participants.contactId": c._id }).sort({ startsAt: -1 }).limit(50).lean().exec(),
      this.s.notes.find({ owner: o, contactId: c._id }).sort({ updatedAt: -1 }).limit(30).lean().exec(),
      this.s.tasks.find({ owner: o, contactId: c._id }).sort({ dueAt: 1 }).limit(30).lean().exec(),
      this.s.reminders.find({ owner: o, contactId: c._id, status: { $in: ["active", "paused"] } }).sort({ fireAt: 1 }).limit(30).lean().exec(),
      this.s.emails.find({ owner: o, contactId: c._id }).sort({ sendAt: -1 }).limit(50).select("-html -text -ics").lean().exec(),
      this.s.consents.find({ owner: o, $or: [{ contactId: c._id }, ...(c.emailNorm ? [{ email: c.emailNorm }] : [])] }).lean().exec(),
      this.s.activity.find({ owner: o, contactId: c._id }).sort({ createdAt: -1 }).limit(30).lean().exec(),
    ]);
    const m = meetings as Lean[];
    return {
      contact: contactOut(c),
      upcoming: m.filter((x) => x.status === "scheduled" && new Date(x.startsAt) >= now).map(meetingRow),
      previous: m.filter((x) => !(x.status === "scheduled" && new Date(x.startsAt) >= now)).map(meetingRow),
      agreements: m.filter((x) => str(x.agreements)).map((x) => ({ meetingId: String(x._id), date: iso(x.startsAt), text: x.agreements })),
      notes: (notes as Lean[]).map(noteOut),
      tasks: (tasks as Lean[]).map(taskOut),
      reminders: (reminders as Lean[]).map((r) => ({ id: String(r._id), title: r.title, fireAt: iso(r.fireAt), status: r.status })),
      emails: (emails as Lean[]).map(emailRow),
      consents: consentState(consents as Lean[]),
      activity: (activity as Lean[]).map((a) => ({ action: a.action, entityType: a.entityType, detail: a.detail, at: iso(a.createdAt) })),
    };
  }

  /** Everything the user owns (no limits beyond a safety cap), for "Export my data". */
  async exportAll(owner: string) {
    const o = { owner: oid(owner) };
    const CAP = 20000;
    const [notes, tasks, reminders, emails, consents, signatures, templates] = await Promise.all([
      this.s.notes.find(o).sort({ createdAt: 1 }).limit(CAP).lean().exec(),
      this.s.tasks.find(o).sort({ createdAt: 1 }).limit(CAP).lean().exec(),
      this.s.reminders.find(o).sort({ fireAt: 1 }).limit(CAP).lean().exec(),
      this.s.emails.find(o).sort({ createdAt: 1 }).limit(CAP).select("-html -ics -idemKey -lockedUntil").lean().exec(),
      this.s.consents.find(o).limit(CAP).lean().exec(),
      this.s.signatures.find(o).lean().exec(),
      this.s.templates.find(o).lean().exec(),
    ]);
    const strip = (rows: unknown[]) => (rows as Lean[]).map(({ _id, owner: _o, __v, ...rest }) => ({ id: String(_id), ...rest }));
    return { notes: strip(notes), tasks: strip(tasks), reminders: strip(reminders), emails: strip(emails), consents: strip(consents), signatures: strip(signatures), templates: strip(templates) };
  }

  async exportContacts(owner: string): Promise<string> {
    const rows = (await this.s.contacts.find({ owner: oid(owner), deletedAt: null }).sort({ firstName: 1 }).lean().exec()) as Lean[];
    const cell = (v: unknown) => {
      const t = String(v ?? "");
      const safe = /^[=+\-@]/.test(t) ? `'${t}` : t; // spreadsheet formula injection
      return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
    };
    const head = ["First name", "Last name", "Email", "Phone", "Organization", "Title", "Category", "Language", "Archived"];
    return [head.join(","), ...rows.map((c) => [c.firstName, c.lastName, c.email, c.phone, c.organization, c.title, c.category, c.language, c.archived ? "yes" : "no"].map(cell).join(","))].join("\n");
  }

  /* ================================================================ consent */

  async setConsent(owner: string, b: { contactId?: string | null; email: string; purpose: string; granted: boolean; method?: string; notes?: string }) {
    if (!(WS_CONSENT_PURPOSES as readonly string[]).includes(b.purpose)) throw new BadRequestException("Unknown communication purpose.");
    const email = normEmail(b.email);
    if (!validEmail(email)) throw new BadRequestException("A valid email address is required.");
    const method = (WS_CONSENT_METHODS as readonly string[]).includes(String(b.method)) ? String(b.method) : "verbal";
    const now = new Date();
    if (b.granted) {
      await this.s.consents.updateOne({ owner: oid(owner), email, purpose: b.purpose }, { $set: { status: "granted", method, notes: str(b.notes, 500), recordedAt: now, recordedBy: oid(owner), withdrawnAt: null, withdrawnVia: "", contactId: oidOrNull(b.contactId) } }, { upsert: true }).exec();
    } else {
      const had = await this.s.consents.findOne({ owner: oid(owner), email, purpose: b.purpose, status: "granted" }).lean().exec();
      if (had) {
        await this.s.consents.updateOne({ _id: (had as Lean)._id }, { $set: { status: "withdrawn", withdrawnAt: now, withdrawnVia: "user" } }).exec();
        await this.stopCommunications(owner, email, [b.purpose as WsConsentPurpose], "Permission withdrawn");
      }
    }
    return { ok: true };
  }

  async hasConsent(owner: string, email: string, purpose: WsConsentPurpose): Promise<boolean> {
    const c = await this.s.consents.findOne({ owner: oid(owner), email: normEmail(email), purpose, status: "granted" }).select("_id").lean().exec();
    return Boolean(c);
  }

  /** Withdrawal (by the user or the recipient's opt-out link) stops pending communications. */
  async stopCommunications(owner: string, email: string, purposes: WsConsentPurpose[], reason: string) {
    const o = oid(owner);
    const cats = Object.entries({ thank_you: "thank_you", confirmation: "confirmation", cancellation: "confirmation", rescheduling: "confirmation", reminder: "reminders", follow_up: "follow_up", custom: "follow_up" })
      .filter(([, p]) => purposes.includes(p as WsConsentPurpose))
      .map(([c]) => c);
    await this.s.emails.updateMany({ owner: o, to: new RegExp(`^${esc(normEmail(email))}$`, "i"), toSelf: false, category: { $in: cats }, status: { $in: ["scheduled", "paused", "draft"] } }, { $set: { status: "cancelled", statusReason: reason } }).exec();
    if (purposes.includes("reminders")) {
      const contacts = (await this.s.contacts.find({ owner: o, emailNorm: normEmail(email) }).select("_id").lean().exec()) as Lean[];
      if (contacts.length) await this.s.reminders.updateMany({ owner: o, contactId: { $in: contacts.map((c) => c._id) }, recipients: "contact", status: { $in: ["active", "paused"] } }, { $set: { status: "cancelled", statusReason: reason } }).exec();
      // "me and the contact" reminders keep reminding the owner only.
      if (contacts.length) await this.s.reminders.updateMany({ owner: o, contactId: { $in: contacts.map((c) => c._id) }, recipients: "both" }, { $set: { recipients: "me" } }).exec();
    }
  }

  async consentsFor(owner: string, email: string) {
    const rows = (await this.s.consents.find({ owner: oid(owner), email: normEmail(email) }).lean().exec()) as Lean[];
    return consentState(rows);
  }

  /* ================================================================== notes */

  cleanNote(b: Lean) {
    const title = str(b.title, 200);
    if (!title) throw new BadRequestException("Title is required.");
    return {
      title,
      category: str(b.category, 60) || "general",
      content: sanitizeHtml(String(b.content ?? "")).slice(0, 100000),
      priority: PRIORITIES.includes(b.priority) ? b.priority : "normal",
      tags: (Array.isArray(b.tags) ? b.tags : String(b.tags ?? "").split(","))
        .map((t: unknown) => str(t, 40))
        .filter(Boolean)
        .slice(0, 20),
      folder: str(b.folder, 80),
      pinned: bool(b.pinned),
      contactId: oidOrNull(b.contactId),
      meetingId: oidOrNull(b.meetingId),
      taskId: oidOrNull(b.taskId),
    };
  }

  private async assertLinks(owner: string, b: { contactId?: unknown; meetingId?: unknown; taskId?: unknown }) {
    if (b.contactId) await this.s.getOwned(this.s.contacts, owner, String(b.contactId), "Contact");
    if (b.meetingId) await this.s.getOwned(this.s.meetings, owner, String(b.meetingId), "Meeting");
    if (b.taskId) await this.s.getOwned(this.s.tasks, owner, String(b.taskId), "Task");
  }

  async listNotes(owner: string, q: Lean) {
    const filter: Lean = { owner: oid(owner), archived: q.archived === "1" };
    if (q.folder) filter.folder = str(q.folder, 80);
    if (q.tag) filter.tags = str(q.tag, 40);
    if (q.contactId) filter.contactId = oidOrNull(q.contactId);
    if (q.meetingId) filter.meetingId = oidOrNull(q.meetingId);
    const term = str(q.q, 80);
    if (term) {
      const rx = new RegExp(esc(term), "i");
      filter.$or = [{ title: rx }, { content: rx }, { tags: rx }];
    }
    const page = Math.max(1, Number(q.page) || 1);
    const [items, total, folders] = await Promise.all([this.s.notes.find(filter).sort({ pinned: -1, updatedAt: -1 }).skip((page - 1) * PAGE).limit(PAGE).lean().exec(), this.s.notes.countDocuments(filter).exec(), this.s.notes.distinct("folder", { owner: oid(owner) }).exec()]);
    return { items: (items as Lean[]).map(noteOut), total, page, pages: Math.max(1, Math.ceil(total / PAGE)), folders: (folders as string[]).filter(Boolean).sort() };
  }

  async createNote(actor: Actor, owner: string, b: Lean) {
    await this.access.require(actor, owner, ["notes"]);
    const clean = this.cleanNote(b);
    await this.assertLinks(owner, clean);
    await this.access.consume(owner, "notes");
    const n = (await this.s.notes.create({ ...clean, owner: oid(owner) })).toObject();
    await this.s.log(owner, "note", n._id, "created", "", clean.contactId);
    return noteOut(n);
  }

  async updateNote(actor: Actor, owner: string, id: string, b: Lean) {
    await this.access.require(actor, owner, ["notes"]);
    const n = await this.s.getOwned(this.s.notes, owner, id, "Note");
    const patch: Lean = {};
    if ("archived" in b) patch.archived = bool(b.archived);
    if ("pinned" in b) patch.pinned = bool(b.pinned);
    if ("title" in b || "content" in b) Object.assign(patch, this.cleanNote({ ...noteOut(n), ...b }));
    await this.assertLinks(owner, patch);
    await this.s.notes.updateOne({ _id: n._id, owner: oid(owner) }, { $set: patch }).exec();
    return noteOut({ ...n, ...patch, updatedAt: new Date() });
  }

  async duplicateNote(actor: Actor, owner: string, id: string) {
    const n = await this.s.getOwned(this.s.notes, owner, id, "Note");
    return this.createNote(actor, owner, { ...noteOut(n), title: `${n.title} (copy)`.slice(0, 200), pinned: false });
  }

  async deleteNote(actor: Actor, owner: string, id: string) {
    await this.access.require(actor, owner, ["notes"], "view");
    const n = await this.s.getOwned(this.s.notes, owner, id, "Note");
    await this.s.notes.deleteOne({ _id: n._id, owner: oid(owner) }).exec();
    await this.access.release(owner, "notes");
    return { ok: true };
  }

  async noteToTask(actor: Actor, owner: string, id: string, b: Lean) {
    const n = await this.s.getOwned(this.s.notes, owner, id, "Note");
    const task = await this.createTask(actor, owner, { title: b.title || n.title, description: String(n.content ?? "").replace(/<[^>]+>/g, " ").slice(0, 5000), dueAt: b.dueAt, contactId: n.contactId, meetingId: n.meetingId, priority: n.priority });
    await this.s.notes.updateOne({ _id: n._id }, { $set: { taskId: oid(task.id) } }).exec();
    return task;
  }

  /* ================================================================== tasks */

  cleanTask(b: Lean) {
    const title = str(b.title, 200);
    if (!title) throw new BadRequestException("Title is required.");
    return {
      title,
      description: str(b.description, 5000),
      category: str(b.category, 60) || "general",
      priority: PRIORITIES.includes(b.priority) ? b.priority : "normal",
      startDate: date(b.startDate),
      dueAt: date(b.dueAt),
      status: ["pending", "in_progress", "completed", "cancelled"].includes(b.status) ? b.status : "pending",
      contactId: oidOrNull(b.contactId),
      meetingId: oidOrNull(b.meetingId),
    };
  }

  async listTasks(owner: string, q: Lean) {
    const o = oid(owner);
    const filter: Lean = { owner: o, archived: q.archived === "1" };
    const now = new Date();
    const startOfDay = new Date(now);
    startOfDay.setUTCHours(0, 0, 0, 0);
    const endOfDay = new Date(startOfDay.getTime() + 86_400_000);
    switch (q.view) {
      case "today":
        Object.assign(filter, { status: { $in: ["pending", "in_progress"] }, dueAt: { $gte: startOfDay, $lt: endOfDay } });
        break;
      case "upcoming":
        Object.assign(filter, { status: { $in: ["pending", "in_progress"] }, dueAt: { $gte: now } });
        break;
      case "overdue":
        Object.assign(filter, { status: { $in: ["pending", "in_progress"] }, dueAt: { $lt: now } });
        break;
      case "completed":
        filter.status = "completed";
        break;
      default:
        if (q.status && ["pending", "in_progress", "completed", "cancelled"].includes(q.status)) filter.status = q.status;
    }
    if (q.contactId) filter.contactId = oidOrNull(q.contactId);
    const term = str(q.q, 80);
    if (term) filter.title = new RegExp(esc(term), "i");
    const page = Math.max(1, Number(q.page) || 1);
    const [items, total] = await Promise.all([this.s.tasks.find(filter).sort({ status: 1, dueAt: 1, createdAt: -1 }).skip((page - 1) * 50).limit(50).lean().exec(), this.s.tasks.countDocuments(filter).exec()]);
    return { items: (items as Lean[]).map(taskOut), total, page, pages: Math.max(1, Math.ceil(total / 50)) };
  }

  async createTask(actor: Actor, owner: string, b: Lean, sourceKey: string | null = null) {
    await this.access.require(actor, owner, ["tasks"]);
    const clean = this.cleanTask(b);
    await this.assertLinks(owner, clean);
    if (sourceKey) {
      const existing = (await this.s.tasks.findOne({ owner: oid(owner), sourceKey }).lean().exec()) as Lean | null;
      if (existing) return taskOut(existing);
    }
    await this.access.consume(owner, "tasks");
    try {
      const t = (await this.s.tasks.create({ ...clean, owner: oid(owner), sourceKey })).toObject();
      await this.s.log(owner, "task", t._id, "created", "", clean.contactId);
      return taskOut(t);
    } catch (e) {
      await this.access.release(owner, "tasks");
      if ((e as { code?: number }).code === 11000 && sourceKey) return taskOut((await this.s.tasks.findOne({ owner: oid(owner), sourceKey }).lean().exec()) as Lean);
      throw e;
    }
  }

  async updateTask(actor: Actor, owner: string, id: string, b: Lean) {
    await this.access.require(actor, owner, ["tasks"]);
    const t = await this.s.getOwned(this.s.tasks, owner, id, "Task");
    const patch: Lean = "title" in b ? this.cleanTask({ ...taskOut(t), status: t.status, ...b }) : {};
    if ("status" in b && ["pending", "in_progress", "completed", "cancelled"].includes(b.status)) patch.status = b.status;
    if ("archived" in b) patch.archived = bool(b.archived);
    if (patch.status === "completed" && t.status !== "completed") patch.completedAt = new Date();
    if (patch.status && patch.status !== "completed") patch.completedAt = null;
    await this.assertLinks(owner, patch);
    await this.s.tasks.updateOne({ _id: t._id, owner: oid(owner) }, { $set: patch }).exec();
    if (patch.status === "completed" || patch.status === "cancelled") await this.s.reminders.updateMany({ owner: oid(owner), taskId: t._id, status: { $in: ["active", "paused"] } }, { $set: { status: "cancelled", statusReason: `Task ${patch.status}` } }).exec();
    return taskOut({ ...t, ...patch });
  }

  async deleteTask(actor: Actor, owner: string, id: string) {
    await this.access.require(actor, owner, ["tasks"], "view");
    const t = await this.s.getOwned(this.s.tasks, owner, id, "Task");
    await this.s.tasks.deleteOne({ _id: t._id, owner: oid(owner) }).exec();
    await this.s.reminders.updateMany({ owner: oid(owner), taskId: t._id, status: { $in: ["active", "paused"] } }, { $set: { status: "cancelled", statusReason: "Task deleted" } }).exec();
    await this.access.release(owner, "tasks");
    return { ok: true };
  }

  /* ============================================================= signatures */

  async listSignatures(owner: string) {
    const rows = (await this.s.signatures.find({ owner: oid(owner) }).sort({ isDefault: -1, createdAt: 1 }).lean().exec()) as Lean[];
    return rows.map((x) => ({ id: String(x._id), name: x.name, fullName: x.fullName, title: x.title, organization: x.organization, email: x.email, phone: x.phone, website: x.website, logoUrl: x.logoUrl, imageUrl: x.imageUrl, text: x.text, isDefault: Boolean(x.isDefault) }));
  }

  async saveSignature(owner: string, id: string | null, b: Lean) {
    const website = str(b.website, 300);
    if (website && !/^https?:\/\//i.test(website)) throw new BadRequestException("Website must start with http:// or https://.");
    const email = str(b.email, 200);
    if (email && !validEmail(email)) throw new BadRequestException("Invalid signature email.");
    const doc = { name: str(b.name, 80) || "My signature", fullName: str(b.fullName, 120), title: str(b.title, 120), organization: str(b.organization, 160), email, phone: str(b.phone, 40), website, logoUrl: /^https:\/\//.test(str(b.logoUrl)) ? str(b.logoUrl, 500) : "", imageUrl: /^https:\/\//.test(str(b.imageUrl)) ? str(b.imageUrl, 500) : "", text: str(b.text, 2000) };
    const o = oid(owner);
    let saved: Lean;
    if (id) {
      const cur = await this.s.getOwned(this.s.signatures, owner, id, "Signature");
      await this.s.signatures.updateOne({ _id: cur._id, owner: o }, { $set: doc }).exec();
      saved = { ...cur, ...doc };
    } else {
      if ((await this.s.signatures.countDocuments({ owner: o }).exec()) >= 10) throw new BadRequestException("You can keep up to 10 signatures.");
      const first = (await this.s.signatures.countDocuments({ owner: o }).exec()) === 0;
      saved = (await this.s.signatures.create({ ...doc, owner: o, isDefault: first })).toObject();
    }
    if (bool(b.isDefault)) {
      await this.s.signatures.updateMany({ owner: o, _id: { $ne: saved._id } }, { $set: { isDefault: false } }).exec();
      await this.s.signatures.updateOne({ _id: saved._id }, { $set: { isDefault: true } }).exec();
    }
    return { id: String(saved._id) };
  }

  async deleteSignature(owner: string, id: string) {
    const cur = await this.s.getOwned(this.s.signatures, owner, id, "Signature");
    await this.s.signatures.deleteOne({ _id: cur._id }).exec();
    if (cur.isDefault) {
      const next = (await this.s.signatures.findOne({ owner: oid(owner) }).sort({ createdAt: 1 }).lean().exec()) as Lean | null;
      if (next) await this.s.signatures.updateOne({ _id: next._id }, { $set: { isDefault: true } }).exec();
    }
    return { ok: true };
  }

  /* ============================================================= selections */

  /** System defaults → admin overrides (owner null) → the user's own items. */
  async lists(owner: string | null, opts: { includeInactive?: boolean } = {}) {
    const rows = (await this.s.selections.find({ $or: [{ owner: null }, ...(owner ? [{ owner: oid(owner) }] : [])] }).lean().exec()) as Lean[];
    const out: Record<string, Lean[]> = {};
    for (const list of WS_LISTS) {
      const map = new Map<string, Lean>();
      WS_DEFAULT_LISTS[list].forEach((o, i) => map.set(o.key, { key: o.key, label: o.label, value: o.value ?? null, order: i, active: true, source: "system" }));
      for (const r of rows.filter((x) => x.list === list && x.owner === null)) map.set(r.key, { key: r.key, label: r.label, value: r.value ?? map.get(r.key)?.value ?? null, order: r.order, active: r.active && !r.archived, archived: r.archived, source: "admin" });
      for (const r of rows.filter((x) => x.list === list && x.owner)) map.set(r.key, { key: r.key, label: r.label, value: r.value ?? map.get(r.key)?.value ?? null, order: r.order, active: r.active && !r.archived, archived: r.archived, source: map.has(r.key) && map.get(r.key)!.source !== "user" ? "user_override" : "user" });
      out[list] = [...map.values()].filter((x) => opts.includeInactive || (x.active && !x.archived)).sort((a, b) => a.order - b.order);
    }
    return out;
  }

  async saveListItem(owner: string | null, list: string, b: Lean) {
    if (!(WS_LISTS as readonly string[]).includes(list)) throw new BadRequestException("Unknown list.");
    const label = str(b.label, 120);
    if (!label) throw new BadRequestException("Label is required.");
    const key = str(b.key, 60) || `${label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40)}_${Date.now().toString(36)}`;
    const set: Lean = { label, order: Number.isFinite(Number(b.order)) ? Number(b.order) : 1000, active: b.active === undefined ? true : bool(b.active), archived: bool(b.archived) };
    if (list === "reminder_offsets") {
      const v = Number(b.value);
      if (!Number.isFinite(v) || v < 1 || v > 525600) throw new BadRequestException("Reminder time must be between 1 minute and 1 year.");
      set.value = Math.round(v);
    }
    await this.s.selections.updateOne({ owner: owner ? oid(owner) : null, list, key }, { $set: set }, { upsert: true }).exec();
    return { key };
  }

  async reorderList(owner: string | null, list: WsList, keys: string[]) {
    const current = (await this.lists(owner, { includeInactive: true }))[list] ?? [];
    let i = 0;
    for (const key of keys.slice(0, 200)) {
      const item = current.find((x) => x.key === key);
      if (!item) continue;
      await this.s.selections.updateOne({ owner: owner ? oid(owner) : null, list, key }, { $set: { order: i++, label: item.label, ...(item.value != null ? { value: item.value } : {}) }, $setOnInsert: { active: item.active, archived: false } }, { upsert: true }).exec();
    }
    return { ok: true };
  }

  async me(owner: string) {
    const s = await this.s.sender(owner);
    // Only a time zone the person chose. Empty → the app uses the browser/device
    // zone (an unset preference must not turn into "UTC" for everyone).
    const chosen = String((await this.s.prefsOf(owner)).timezone ?? "").trim();
    return { id: owner, name: s.fullName, firstName: s.firstName, email: s.email, timezone: chosen ? validZone(chosen) : "", language: s.language };
  }

  /* ================================================================== prefs */

  async getPrefs(owner: string) {
    const p = await this.s.prefsOf(owner);
    return { language: p.language, emailLanguage: p.emailLanguage, timezone: p.timezone, dashboard: p.dashboard ?? [], meetingDefaults: p.meetingDefaults, notifications: p.notifications };
  }

  async savePrefs(owner: string, b: Lean) {
    const langs = ["en", "fr", "ht", "es"];
    const set: Lean = {};
    if (langs.includes(b.language)) set.language = b.language;
    if (langs.includes(b.emailLanguage)) set.emailLanguage = b.emailLanguage;
    if ("timezone" in b) {
      try {
        new Intl.DateTimeFormat("en-US", { timeZone: String(b.timezone) });
        set.timezone = String(b.timezone);
      } catch {
        throw new BadRequestException("Unknown time zone.");
      }
    }
    if (Array.isArray(b.dashboard)) set.dashboard = b.dashboard.map((x: unknown) => str(x, 40)).slice(0, 20);
    if (b.meetingDefaults && typeof b.meetingDefaults === "object") {
      const md = b.meetingDefaults;
      set.meetingDefaults = {
        durationMin: Math.min(1440, Math.max(5, Number(md.durationMin) || 60)),
        method: ["in_person", "fockis_meeting", "phone", "external_online", "other"].includes(md.method) ? md.method : "in_person",
        autoSaveContacts: md.autoSaveContacts !== false,
        reminderOffsets: (Array.isArray(md.reminderOffsets) ? md.reminderOffsets : []).map(Number).filter((n: number) => n > 0 && n <= 525600).slice(0, 5),
        thankYouWhen: ["now", "15m", "30m", "1h", "tomorrow"].includes(md.thankYouWhen) ? md.thankYouWhen : "now",
        mode: md.mode === "detailed" ? "detailed" : "quick",
      };
    }
    if (b.notifications && typeof b.notifications === "object") set.notifications = { email: b.notifications.email !== false, inApp: b.notifications.inApp !== false };
    await this.s.prefs.updateOne({ owner: oid(owner) }, { $set: set, $setOnInsert: { owner: oid(owner) } }, { upsert: true }).exec();
    return this.getPrefs(owner);
  }

  /* ================================================================= drafts */

  /** Unfinished forms (kept 30 days). A draft never triggers emails or meetings. */
  async saveDraft(owner: string, id: string | null, kind: string, data: unknown) {
    const json = JSON.stringify(data ?? {});
    if (json.length > 200_000) throw new BadRequestException("This draft is too large.");
    const expiresAt = new Date(Date.now() + WS_DRAFT_TTL_MS);
    if (id) {
      const res = await this.s.drafts.updateOne({ _id: oid(id), owner: oid(owner) }, { $set: { data: JSON.parse(json), expiresAt, kind: str(kind, 40) } }).exec();
      if (res.matchedCount) return { id, expiresAt: iso(expiresAt) };
    }
    if ((await this.s.drafts.countDocuments({ owner: oid(owner) }).exec()) >= 50) throw new BadRequestException("You have too many saved drafts. Delete some first.");
    const d = await this.s.drafts.create({ owner: oid(owner), kind: str(kind, 40), data: JSON.parse(json), expiresAt });
    return { id: String(d._id), expiresAt: iso(expiresAt) };
  }

  async getDraft(owner: string, id: string) {
    const d = await this.s.getOwned(this.s.drafts, owner, id, "Draft");
    if (new Date(d.expiresAt).getTime() < Date.now()) throw new NotFoundException("This draft has expired.");
    return { id: String(d._id), kind: d.kind, data: d.data, updatedAt: iso(d.updatedAt), expiresAt: iso(d.expiresAt) };
  }

  async listDrafts(owner: string) {
    const rows = (await this.s.drafts.find({ owner: oid(owner), expiresAt: { $gt: new Date() } }).sort({ updatedAt: -1 }).limit(50).lean().exec()) as Lean[];
    return rows.map((d) => ({ id: String(d._id), kind: d.kind, title: str(d.data?.title ?? d.data?.meeting?.title ?? ([d.data?.firstName, d.data?.lastName].filter(Boolean).join(" ") || d.data?.contact?.firstName), 120), updatedAt: iso(d.updatedAt), expiresAt: iso(d.expiresAt) }));
  }

  async deleteDraft(owner: string, id: string) {
    await this.s.drafts.deleteOne({ _id: oid(id), owner: oid(owner) }).exec();
    return { ok: true };
  }

  /* ========================================================= calendar, home */

  async calendar(owner: string, fromRaw: string, toRaw: string, types: string[]) {
    const from = date(fromRaw) ?? new Date(Date.now() - 7 * 86_400_000);
    const to = date(toRaw) ?? new Date(from.getTime() + 42 * 86_400_000);
    if (to.getTime() - from.getTime() > 400 * 86_400_000) throw new BadRequestException("Choose a shorter period.");
    const o = oid(owner);
    const want = (t: string) => !types.length || types.includes(t);
    const items: Lean[] = [];
    if (want("meetings")) {
      const ms = (await this.s.meetings.find({ owner: o, archived: false, startsAt: { $gte: from, $lt: to } }).select("title startsAt durationMin method status joinLink kind participants").lean().exec()) as Lean[];
      ms.forEach((m) => items.push({ type: "meeting", id: String(m._id), title: m.title, start: iso(m.startsAt), end: iso(new Date(new Date(m.startsAt).getTime() + m.durationMin * 60_000)), method: m.method, status: m.status, kind: m.kind, joinLink: m.status === "scheduled" ? toPublicLink(m.joinLink) || null : null, contact: m.participants?.[0]?.name ?? "" }));
    }
    if (want("tasks")) {
      const ts = (await this.s.tasks.find({ owner: o, archived: false, dueAt: { $gte: from, $lt: to } }).select("title dueAt status priority").lean().exec()) as Lean[];
      ts.forEach((t) => items.push({ type: "task", id: String(t._id), title: t.title, start: iso(t.dueAt), status: taskOut(t).status, priority: t.priority }));
    }
    if (want("reminders")) {
      const rs = (await this.s.reminders.find({ owner: o, status: { $in: ["active", "paused"] }, fireAt: { $gte: from, $lt: to } }).select("title fireAt status recurrence").lean().exec()) as Lean[];
      rs.forEach((r) => items.push({ type: "reminder", id: String(r._id), title: r.title, start: iso(r.fireAt), status: r.status, recurring: r.recurrence?.freq && r.recurrence.freq !== "none" }));
    }
    if (want("emails")) {
      const es = (await this.s.emails.find({ owner: o, status: { $in: ["scheduled", "paused"] }, sendAt: { $gte: from, $lt: to } }).select("subject sendAt status toName to").lean().exec()) as Lean[];
      es.forEach((e) => items.push({ type: "email", id: String(e._id), title: e.subject, start: iso(e.sendAt), status: e.status, to: e.toName || e.to }));
    }
    items.sort((a, b) => String(a.start).localeCompare(String(b.start)));
    return { from: iso(from), to: iso(to), items };
  }

  async dashboard(actor: Actor, owner: string) {
    const o = oid(owner);
    const now = new Date();
    const dayStart = new Date(now);
    dayStart.setUTCHours(0, 0, 0, 0);
    const dayEnd = new Date(dayStart.getTime() + 86_400_000);
    const week = new Date(now.getTime() + 7 * 86_400_000);
    const [today, upcoming, pending, overdue, reminders, scheduled, notes, contacts, followUps, failed, counts] = await Promise.all([
      this.s.meetings.find({ owner: o, archived: false, startsAt: { $gte: dayStart, $lt: dayEnd } }).sort({ startsAt: 1 }).limit(10).lean().exec(),
      this.s.meetings.find({ owner: o, archived: false, status: "scheduled", startsAt: { $gte: now } }).sort({ startsAt: 1 }).limit(5).lean().exec(),
      this.s.tasks.find({ owner: o, archived: false, status: { $in: ["pending", "in_progress"] }, $or: [{ dueAt: null }, { dueAt: { $gte: now } }] }).sort({ dueAt: 1 }).limit(6).lean().exec(),
      this.s.tasks.find({ owner: o, archived: false, status: { $in: ["pending", "in_progress"] }, dueAt: { $lt: now } }).sort({ dueAt: 1 }).limit(6).lean().exec(),
      this.s.reminders.find({ owner: o, status: "active", fireAt: { $gte: now, $lt: week } }).sort({ fireAt: 1 }).limit(6).lean().exec(),
      this.s.emails.find({ owner: o, status: "scheduled" }).sort({ sendAt: 1 }).limit(6).select("subject to toName sendAt category").lean().exec(),
      this.s.notes.find({ owner: o, archived: false }).sort({ pinned: -1, updatedAt: -1 }).limit(5).lean().exec(),
      this.s.contacts.find({ owner: o, deletedAt: null, archived: false }).sort({ createdAt: -1 }).limit(5).lean().exec(),
      this.s.meetings.find({ owner: o, archived: false, followUp: { $in: ["waiting", "later"] }, status: { $ne: "cancelled" } }).sort({ startsAt: -1 }).limit(6).lean().exec(),
      this.s.emails.find({ owner: o, status: { $in: ["failed", "bounced"] }, updatedAt: { $gte: new Date(now.getTime() - 30 * 86_400_000) } }).sort({ updatedAt: -1 }).limit(6).select("subject to toName lastError category").lean().exec(),
      Promise.all([this.s.meetings.countDocuments({ owner: o }), this.s.contacts.countDocuments({ owner: o, deletedAt: null }), this.s.notes.countDocuments({ owner: o }), this.s.tasks.countDocuments({ owner: o, status: { $in: ["pending", "in_progress"] } })]),
    ]);
    const prefs = await this.s.prefsOf(owner);
    return {
      sections: prefs.dashboard?.length ? prefs.dashboard : null,
      counts: { meetings: counts[0], contacts: counts[1], notes: counts[2], openTasks: counts[3] },
      today: (today as Lean[]).map(meetingRow),
      upcoming: (upcoming as Lean[]).map(meetingRow),
      pendingTasks: (pending as Lean[]).map(taskOut),
      overdueTasks: (overdue as Lean[]).map(taskOut),
      reminders: (reminders as Lean[]).map((r) => ({ id: String(r._id), title: r.title, fireAt: iso(r.fireAt) })),
      scheduledEmails: (scheduled as Lean[]).map((e) => ({ id: String(e._id), subject: e.subject, to: e.toName || e.to, sendAt: iso(e.sendAt), category: e.category })),
      recentNotes: (notes as Lean[]).map(noteOut),
      recentContacts: (contacts as Lean[]).map(contactOut),
      followUps: (followUps as Lean[]).map(meetingRow),
      failedEmails: (failed as Lean[]).map((e) => ({ id: String(e._id), subject: e.subject, to: e.toName || e.to, error: e.lastError, category: e.category })),
      usage: (await this.access.summary(actor, owner)).usage,
    };
  }
}

export function meetingRow(m: Lean) {
  const p = (m.participants ?? [])[0];
  return {
    id: String(m._id),
    kind: m.kind,
    title: m.title,
    startsAt: iso(m.startsAt),
    durationMin: m.durationMin,
    timezone: m.timezone,
    method: m.method,
    reason: m.reasonLabel || m.reason,
    outcome: m.outcomeLabel || m.outcome,
    followUp: m.followUp,
    status: m.status,
    contactName: p?.name ?? "",
    contactId: p?.contactId ? String(p.contactId) : null,
    participants: (m.participants ?? []).length,
    pendingActions: (m.actions ?? []).filter((a: Lean) => a.key !== "no_action_required").length,
    joinLink: m.status === "scheduled" ? toPublicLink(m.joinLink) || null : null,
    nextMeetingId: m.nextMeetingId ? String(m.nextMeetingId) : null,
    archived: Boolean(m.archived),
  };
}

export function emailRow(e: Lean) {
  return { id: String(e._id), category: e.category, status: e.status, to: e.to, toName: e.toName, toSelf: Boolean(e.toSelf), subject: e.subject, sendAt: iso(e.sendAt), sentAt: iso(e.sentAt), attempts: e.attempts ?? 0, lastError: e.lastError || "", statusReason: e.statusReason || "", meetingId: e.meetingId ? String(e.meetingId) : null, contactId: e.contactId ? String(e.contactId) : null };
}

export function consentState(rows: Lean[]) {
  const out: Record<string, Lean> = {};
  for (const p of WS_CONSENT_PURPOSES) {
    const r = rows.find((x) => x.purpose === p);
    out[p] = r ? { status: r.status, method: r.method, recordedAt: iso(r.recordedAt), withdrawnAt: iso(r.withdrawnAt), notes: r.notes } : { status: "none" };
  }
  return out;
}
