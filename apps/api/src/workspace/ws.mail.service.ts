/**
 * ws.mail.service.ts — email templates (system → admin override → the user's
 * saved templates), personalized rendering, preview (never sends), the email
 * outbox (scheduled emails / email history) and recipient links (opt-out,
 * reschedule request, decline) signed with expiring HMAC tokens.
 */

import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { createHmac, randomUUID, timingSafeEqual } from "crypto";
import { Types } from "mongoose";

import type { Actor } from "../reports/utils/actor";
import { WsAccessService } from "./ws.access.service";
import { WS_EMAIL_CATEGORIES, WS_EMAIL_CATEGORY_KEYS, WS_MAX_RECIPIENTS, WS_METHOD_LABEL, WS_SYSTEM_TEMPLATES, type WsEmailCategory, type WsFeature, type WsMethod } from "./ws.constants";
import { emailRow, WsRecordsService } from "./ws.records.service";
import { type Lean } from "./ws.schemas";
import { bool, date, esc, iso, oid, oidOrNull, str, WsStore, type Sender } from "./ws.store";
import { emailLayout, escapeHtml, formatInZone, headerSafe, renderTemplate, sanitizeHtml, validEmail, validZone, type TemplateContext } from "./ws.template";
import { toPublicLink } from "../config/public-url";

export const CATEGORY_FEATURE: Record<WsEmailCategory, WsFeature> = {
  thank_you: "thank_you_emails",
  confirmation: "confirmation_emails",
  reminder: "reminders",
  follow_up: "scheduled_emails",
  cancellation: "confirmation_emails",
  rescheduling: "confirmation_emails",
  personal_reminder: "reminders",
  task_reminder: "reminders",
  custom: "scheduled_emails",
};

export interface QueueInput {
  category: WsEmailCategory;
  to: string;
  toName?: string;
  toSelf?: boolean;
  contactId?: Types.ObjectId | string | null;
  meetingId?: Types.ObjectId | string | null;
  taskId?: Types.ObjectId | string | null;
  templateId?: string | null;
  subject: string;
  html: string;
  text: string;
  language?: string;
  ics?: string;
  sendAt: Date;
  relevantUntil?: Date | null;
  idemKey: string;
  status?: "scheduled" | "draft";
  copyToSelf?: boolean;
}

export interface RecipientCtx {
  contact?: Lean | null;
  participant?: { name?: string; email?: string; phone?: string; organization?: string; language?: string } | null;
  meeting?: Lean | null;
  nextMeeting?: Lean | null;
  task?: Lean | null;
  reminder?: Lean | null;
}

function tplOut(t: Lean, system: boolean) {
  return {
    id: system ? `sys:${t.key ?? t.systemKey}` : String(t._id),
    system,
    systemKey: system ? (t.key ?? t.systemKey) : (t.systemKey ?? null),
    category: t.category,
    name: t.name,
    subject: t.subject,
    body: t.body,
    language: t.language ?? "en",
    isDefault: Boolean(t.isDefault),
    active: t.active !== false,
    version: t.version ?? 1,
    settings: t.settings ?? { autoUse: true, includeMeeting: true, includeLink: true, combine: false, copyMe: false, when: "now", branding: true },
    createdAt: iso(t.createdAt),
    updatedAt: iso(t.updatedAt),
  };
}

@Injectable()
export class WsMailService {
  constructor(
    private readonly s: WsStore,
    private readonly access: WsAccessService,
    private readonly records: WsRecordsService,
  ) {}

  /* ============================================================== templates */

  /** System templates with administrator changes applied (owner null). */
  async systemTemplates(): Promise<Lean[]> {
    const overrides = (await this.s.templates.find({ owner: null }).lean().exec()) as Lean[];
    const base = WS_SYSTEM_TEMPLATES.map((t) => {
      const o = overrides.find((x) => x.systemKey === t.key);
      return o ? { ...t, name: o.name, subject: o.subject, body: o.body, language: o.language, active: o.active !== false, version: o.version ?? 1, updatedAt: o.updatedAt } : { ...t, active: true, version: 1 };
    });
    // Templates added by administrators (not in code).
    for (const o of overrides.filter((x) => x.systemKey && !WS_SYSTEM_TEMPLATES.some((t) => t.key === x.systemKey))) base.push({ key: o.systemKey, category: o.category, name: o.name, subject: o.subject, body: o.body, language: o.language, active: o.active !== false, version: o.version ?? 1, updatedAt: o.updatedAt });
    return base;
  }

  async listTemplates(owner: string, category?: string) {
    const sys = (await this.systemTemplates()).filter((t) => t.active && (!category || t.category === category));
    const mine = (await this.s.templates.find({ owner: oid(owner), archived: false, ...(category ? { category } : {}) }).sort({ isDefault: -1, updatedAt: -1 }).lean().exec()) as Lean[];
    return { system: sys.map((t) => tplOut(t, true)), mine: mine.map((t) => tplOut(t, false)) };
  }

  async getTemplate(owner: string, id: string) {
    if (id.startsWith("sys:")) {
      const t = (await this.systemTemplates()).find((x) => x.key === id.slice(4));
      if (!t) throw new NotFoundException("Template not found.");
      return tplOut(t, true);
    }
    return tplOut(await this.s.getOwned(this.s.templates, owner, id, "Template"), false);
  }

  /**
   * The template automation uses for a category: the user's default for that
   * category (any language), else the first active system template in the
   * recipient's language, else in English.
   */
  async effectiveTemplate(owner: string, category: WsEmailCategory, language: string, preferredId?: string | null): Promise<{ id: string | null; subject: string; body: string; language: string; settings: Lean }> {
    if (preferredId) {
      try {
        const t = await this.getTemplate(owner, preferredId);
        if (t.category === category || category === "thank_you" || category === "confirmation") return { id: t.system ? null : t.id, subject: t.subject, body: t.body, language: t.language, settings: t.settings };
      } catch {
        /* fall through to the default */
      }
    }
    const mine = (await this.s.templates.find({ owner: oid(owner), category, archived: false, isDefault: true }).lean().exec()) as Lean[];
    const pick = mine.find((t) => t.language === language) ?? mine[0];
    if (pick) return { id: String(pick._id), subject: pick.subject, body: pick.body, language: pick.language, settings: pick.settings ?? {} };
    const sys = (await this.systemTemplates()).filter((t) => t.category === category && t.active);
    const s = sys.find((t) => t.language === language) ?? sys.find((t) => t.language === "en") ?? sys[0];
    if (!s) throw new BadRequestException(`No ${category.replace(/_/g, " ")} template is available.`);
    return { id: null, subject: s.subject, body: s.body, language: s.language, settings: {} };
  }

  private cleanTemplate(b: Lean) {
    if (!WS_EMAIL_CATEGORY_KEYS.includes(b.category)) throw new BadRequestException("Unknown template category.");
    const name = str(b.name, 120);
    if (!name) throw new BadRequestException("Template name is required.");
    const subject = headerSafe(b.subject, 200);
    if (!subject && b.category !== "custom") throw new BadRequestException("Subject is required.");
    const body = sanitizeHtml(String(b.body ?? "")).slice(0, 50000);
    if (!body.replace(/<[^>]+>/g, "").trim()) throw new BadRequestException("Message is required.");
    const probe = renderTemplate({ subject, body }, {});
    if (probe.unknown.length) throw new BadRequestException(`Unknown field${probe.unknown.length > 1 ? "s" : ""}: ${probe.unknown.map((u) => `{{${u}}}`).join(", ")}`);
    const st = b.settings ?? {};
    return {
      category: b.category,
      name,
      subject,
      body,
      language: ["en", "fr", "ht", "es"].includes(b.language) ? b.language : "en",
      settings: { autoUse: st.autoUse !== false, includeMeeting: st.includeMeeting !== false, includeLink: st.includeLink !== false, combine: bool(st.combine), copyMe: bool(st.copyMe), when: ["now", "15m", "30m", "1h", "tomorrow"].includes(st.when) ? st.when : "now", branding: st.branding !== false },
    };
  }

  /**
   * Save options of the editor:
   *   default  — "Save changes as my default template" (copies a system template on first save)
   *   new      — "Save as a new reusable template"
   *   update   — save changes to one of my templates
   * Scheduled emails keep the content they were approved with.
   */
  async saveTemplate(actor: Actor, owner: string, b: Lean) {
    await this.access.require(actor, owner, ["email_templates"]);
    const mode = ["default", "new", "update"].includes(b.mode) ? b.mode : "update";
    const clean = this.cleanTemplate(b);
    const o = oid(owner);
    const id = str(b.id, 60);
    let doc: Lean;
    const isMine = id && !id.startsWith("sys:") && Types.ObjectId.isValid(id);
    if (isMine && mode !== "new") {
      const cur = await this.s.getOwned(this.s.templates, owner, id, "Template");
      await this.s.templates.updateOne({ _id: cur._id, owner: o }, { $set: { ...clean, version: (cur.version ?? 1) + 1 } }).exec();
      doc = { ...cur, ...clean };
    } else {
      await this.access.consume(owner, "templates");
      doc = (await this.s.templates.create({ ...clean, owner: o, systemKey: id.startsWith("sys:") ? id.slice(4) : null, isDefault: false })).toObject();
    }
    if (mode === "default" || bool(b.isDefault)) {
      await this.s.templates.updateMany({ owner: o, category: clean.category, _id: { $ne: doc._id } }, { $set: { isDefault: false } }).exec();
      await this.s.templates.updateOne({ _id: doc._id }, { $set: { isDefault: true } }).exec();
      doc.isDefault = true;
    } else if (b.isDefault === false && doc.isDefault) {
      await this.s.templates.updateOne({ _id: doc._id }, { $set: { isDefault: false } }).exec();
      doc.isDefault = false;
    }
    return tplOut({ ...doc, updatedAt: new Date() }, false);
  }

  /** Restore original system template: my copy gets the current system text again. */
  async restoreTemplate(owner: string, id: string) {
    const cur = await this.s.getOwned(this.s.templates, owner, id, "Template");
    if (!cur.systemKey) throw new BadRequestException("This template was not created from a system template.");
    const sys = (await this.systemTemplates()).find((t) => t.key === cur.systemKey);
    if (!sys) throw new NotFoundException("The original system template no longer exists.");
    await this.s.templates.updateOne({ _id: cur._id, owner: oid(owner) }, { $set: { subject: sys.subject, body: sys.body, language: sys.language, version: (cur.version ?? 1) + 1 } }).exec();
    return tplOut({ ...cur, subject: sys.subject, body: sys.body, language: sys.language }, false);
  }

  async deleteTemplate(owner: string, id: string) {
    const cur = await this.s.getOwned(this.s.templates, owner, id, "Template");
    await this.s.templates.deleteOne({ _id: cur._id, owner: oid(owner) }).exec();
    await this.access.release(owner, "templates");
    return { ok: true };
  }

  /* ============================================================== rendering */

  meetingVars(prefix: "meeting" | "nextMeeting", m: Lean | null | undefined, lang: string): TemplateContext {
    if (!m) return {};
    const tz = validZone(m.timezone);
    const start = new Date(m.startsAt);
    const dur = Number(m.durationMin ?? 60);
    const out: Lean = {
      [`${prefix}.title`]: m.title,
      [`${prefix}.date`]: formatInZone(start, tz, "date", lang),
      [`${prefix}.time`]: formatInZone(start, tz, "time", lang),
      [`${prefix}.location`]: m.method === "in_person" || m.method === "other" ? m.location : m.method === "phone" ? m.phoneInstructions || m.location : "",
      [`${prefix}.method`]: WS_METHOD_LABEL[m.method as WsMethod] ?? m.method,
    };
    if (prefix === "meeting") out["meeting.reason"] = m.reasonLabel || m.reason || "";
    else {
      out["nextMeeting.duration"] = dur >= 60 ? `${Math.floor(dur / 60)} h${dur % 60 ? ` ${dur % 60} min` : ""}` : `${dur} min`;
      out["nextMeeting.timezone"] = tz;
      // The real Fockis Meeting link only (never invented); external links as entered.
      out["nextMeeting.link"] = m.method === "fockis_meeting" ? toPublicLink(m.joinLink) : m.method === "external_online" ? m.externalLink || "" : "";
    }
    return out as TemplateContext;
  }

  contextFor(sender: Sender, r: RecipientCtx, lang: string): TemplateContext {
    const c = r.contact;
    const p = r.participant;
    const name = (c ? [c.firstName, c.lastName] : String(p?.name ?? "").split(" ")).filter(Boolean);
    const ctx: TemplateContext = {
      "contact.firstName": c?.firstName ?? name[0] ?? "",
      "contact.lastName": c?.lastName ?? name.slice(1).join(" "),
      "contact.fullName": name.join(" "),
      "contact.email": c?.email ?? p?.email ?? "",
      "contact.phone": c?.phone ?? p?.phone ?? "",
      "contact.organization": c?.organization ?? p?.organization ?? "",
      "contact.title": c?.title ?? "",
      "sender.firstName": sender.firstName,
      "sender.fullName": sender.fullName,
      "sender.email": sender.email,
      "sender.organization": sender.organization,
      "sender.signature": sender.signatureHtml,
      ...this.meetingVars("meeting", r.meeting, lang),
      ...this.meetingVars("nextMeeting", r.nextMeeting, lang),
    };
    if (r.task) {
      ctx["task.title"] = r.task.title;
      ctx["task.dueDate"] = r.task.dueAt ? formatInZone(new Date(r.task.dueAt), sender.timezone, "both", lang) : "";
    }
    if (r.reminder) {
      ctx["reminder.title"] = r.reminder.title;
      ctx["reminder.date"] = formatInZone(new Date(r.reminder.fireAt), r.reminder.timezone || sender.timezone, "date", lang);
      ctx["reminder.time"] = formatInZone(new Date(r.reminder.fireAt), r.reminder.timezone || sender.timezone, "time", lang);
    }
    return ctx;
  }

  /** Full email (layout, Join button, footer with the recipient's opt-out). */
  compose(rendered: { html: string }, opts: { owner: string; to: string; toSelf: boolean; joinUrl?: string | null; branding?: boolean; senderName: string; meetingId?: string | null; lang: string }) {
    const base = this.s.frontendUrl();
    const links: string[] = [];
    if (!opts.toSelf && base) {
      links.push(`<a href="${escapeHtml(`${base}/workspace/r/${this.token({ o: opts.owner, e: opts.to, a: "optout" }, 180)}`)}">Stop emails from ${escapeHtml(opts.senderName)}</a>`);
      if (opts.meetingId) {
        links.push(`<a href="${escapeHtml(`${base}/workspace/r/${this.token({ o: opts.owner, e: opts.to, a: "reschedule", m: opts.meetingId }, 60)}`)}">Request a new time</a>`);
        links.push(`<a href="${escapeHtml(`${base}/workspace/r/${this.token({ o: opts.owner, e: opts.to, a: "decline", m: opts.meetingId }, 60)}`)}">Decline</a>`);
      }
    }
    const footer = opts.toSelf ? "Personal reminder from your Fockis Personal Workspace." : `Sent by ${escapeHtml(opts.senderName)} with Fockis Personal Workspace. ${links.join(" · ")}`;
    return emailLayout(rendered.html, { branding: opts.branding, joinUrl: opts.joinUrl ?? null, footerHtml: footer });
  }

  /** Preview: renders for the chosen contact / meeting. Never sends anything. */
  async preview(owner: string, b: Lean) {
    const sender = await this.s.sender(owner, b.signatureId);
    const lang = ["en", "fr", "ht", "es"].includes(b.language) ? b.language : sender.language;
    let contact: Lean | null = null;
    let meeting: Lean | null = null;
    let next: Lean | null = null;
    if (b.contactId) contact = await this.s.getOwned(this.s.contacts, owner, String(b.contactId), "Contact");
    else if (b.contact && typeof b.contact === "object") contact = { firstName: str(b.contact.firstName, 80), lastName: str(b.contact.lastName, 80), email: str(b.contact.email, 200), organization: str(b.contact.organization, 160), title: str(b.contact.title, 120) };
    if (b.meetingId) {
      meeting = await this.s.getOwned(this.s.meetings, owner, String(b.meetingId), "Meeting");
      if (meeting.nextMeetingId) next = (await this.s.meetings.findOne({ _id: meeting.nextMeetingId, owner: oid(owner) }).lean().exec()) as Lean | null;
    }
    if (b.meeting && typeof b.meeting === "object") meeting = { ...b.meeting, startsAt: date(b.meeting.startsAt) ?? new Date(), reasonLabel: str(b.meeting.reason, 200) };
    if (b.nextMeeting && typeof b.nextMeeting === "object") next = { ...b.nextMeeting, startsAt: date(b.nextMeeting.startsAt) ?? new Date(), joinLink: "" };
    const ctx = this.contextFor(sender, { contact, meeting, nextMeeting: next }, lang);
    // Preview of an online meeting that does not exist yet: say so instead of inventing a link.
    if (next && next.method === "fockis_meeting" && !next.joinLink) ctx["nextMeeting.link"] = "(The Fockis Meeting link will be created when you save)";
    const r = renderTemplate({ subject: String(b.subject ?? ""), body: String(b.body ?? "") }, ctx, lang);
    return { subject: r.subject, html: r.html, text: r.text, missing: r.missing, unknown: r.unknown, joinButton: Boolean(next && next.method === "fockis_meeting"), preview: true };
  }

  /* ================================================================= outbox */

  /**
   * Queues one email for one recipient. Checks the feature, consent (unless
   * the email goes to the owner), address validity, daily abuse limit and the
   * scheduled-email quota. The idempotency key prevents duplicates.
   */
  async queue(actor: Actor, owner: string, q: QueueInput): Promise<{ id: string; status: string; duplicate: boolean }> {
    await this.access.require(actor, owner, [CATEGORY_FEATURE[q.category]]);
    if (!validEmail(q.to)) throw new BadRequestException(`"${q.to}" is not a valid email address.`);
    const purpose = WS_EMAIL_CATEGORIES[q.category];
    if (!q.toSelf && purpose && !(await this.records.hasConsent(owner, q.to, purpose))) throw new ForbiddenException({ code: "NO_PERMISSION", message: `${q.toName || q.to} has not agreed to receive this email.` });
    if (!q.toSelf && !purpose) throw new ForbiddenException("Personal reminders can only be sent to yourself.");
    const existing = (await this.s.emails.findOne({ owner: oid(owner), idemKey: q.idemKey }).lean().exec()) as Lean | null;
    if (existing) return { id: String(existing._id), status: existing.status, duplicate: true };
    const cfg = await this.access.config();
    const day = await this.s.emails.countDocuments({ owner: oid(owner), createdAt: { $gte: new Date(Date.now() - 86_400_000) } }).exec();
    if (day >= Number(cfg.dailyEmailLimitPerUser ?? 100)) throw new BadRequestException("You have reached today's email limit. Try again tomorrow.");
    await this.access.consume(owner, "scheduled_emails");
    try {
      const doc = await this.s.emails.create({
        owner: oid(owner),
        category: q.category,
        status: q.status ?? "scheduled",
        to: headerSafe(q.to, 200),
        toName: headerSafe(q.toName ?? "", 160),
        toSelf: Boolean(q.toSelf),
        contactId: oidOrNull(q.contactId),
        meetingId: oidOrNull(q.meetingId),
        taskId: oidOrNull(q.taskId),
        templateId: oidOrNull(q.templateId),
        subject: headerSafe(q.subject, 300),
        html: q.html,
        text: q.text,
        language: q.language ?? "en",
        ics: q.ics ?? "",
        sendAt: q.sendAt,
        relevantUntil: q.relevantUntil ?? null,
        idemKey: q.idemKey,
        copyToSelf: Boolean(q.copyToSelf),
      });
      return { id: String(doc._id), status: doc.status, duplicate: false };
    } catch (e) {
      await this.access.release(owner, "scheduled_emails");
      if ((e as { code?: number }).code === 11000) {
        const d = (await this.s.emails.findOne({ owner: oid(owner), idemKey: q.idemKey }).lean().exec()) as Lean;
        return { id: String(d._id), status: d.status, duplicate: true };
      }
      throw e;
    }
  }

  /** Scheduled Emails page: one email per recipient, each rendered individually. */
  async createScheduled(actor: Actor, owner: string, b: Lean) {
    await this.access.require(actor, owner, ["scheduled_emails"]);
    const recipients: { contactId?: string; email?: string; name?: string }[] = Array.isArray(b.recipients) ? b.recipients.slice(0, WS_MAX_RECIPIENTS + 1) : [];
    if (!recipients.length) throw new BadRequestException("Add a recipient.");
    if (recipients.length > WS_MAX_RECIPIENTS) throw new BadRequestException(`Scheduled emails can go to at most ${WS_MAX_RECIPIENTS} people — this is not a bulk email tool.`);
    const category: WsEmailCategory = ["custom", "follow_up", "thank_you"].includes(b.category) ? b.category : "custom";
    const sender = await this.s.sender(owner, b.signatureId);
    const tz = validZone(b.timezone || sender.timezone);
    const sendNow = b.action === "send_now";
    const asDraft = b.action === "draft";
    const sendAt = sendNow ? new Date() : (date(b.sendAt) ?? null);
    if (!asDraft && !sendNow && (!sendAt || sendAt.getTime() < Date.now() - 60_000)) throw new BadRequestException("Choose a future date and time.");
    const meeting = b.meetingId ? await this.s.getOwned(this.s.meetings, owner, String(b.meetingId), "Meeting") : null;
    const next = meeting?.nextMeetingId ? ((await this.s.meetings.findOne({ _id: meeting.nextMeetingId, owner: oid(owner) }).lean().exec()) as Lean | null) : null;
    const batch = randomUUID();
    const results: Lean[] = [];
    for (const [i, r] of recipients.entries()) {
      const contact = r.contactId ? await this.s.getOwned(this.s.contacts, owner, String(r.contactId), "Contact") : null;
      const to = contact?.email || str(r.email, 200);
      const lang = contact?.language || sender.language;
      const rendered = renderTemplate({ subject: String(b.subject ?? ""), body: String(b.body ?? "") }, this.contextFor(sender, { contact, participant: contact ? null : { name: str(r.name, 160), email: to }, meeting, nextMeeting: next }, lang), lang);
      if (rendered.unknown.length) throw new BadRequestException(`Unknown fields: ${rendered.unknown.join(", ")}`);
      if (!asDraft && rendered.missing.length) throw new BadRequestException(`Missing information for ${to || "a recipient"}: ${rendered.missing.join(", ")}.`);
      if (!rendered.subject) throw new BadRequestException("Subject is required.");
      const res = await this.queue(actor, owner, {
        category,
        to,
        toName: contact ? [contact.firstName, contact.lastName].filter(Boolean).join(" ") : str(r.name, 160),
        contactId: contact?._id ?? null,
        meetingId: meeting?._id ?? null,
        taskId: oidOrNull(b.taskId),
        templateId: b.templateId && !String(b.templateId).startsWith("sys:") ? String(b.templateId) : null,
        subject: rendered.subject,
        html: this.compose(rendered, { owner, to, toSelf: false, senderName: sender.fullName, lang }),
        text: rendered.text,
        language: lang,
        sendAt: sendAt ?? new Date(Date.now() + 365 * 86_400_000),
        idemKey: str(b.idemKey, 80) ? `${str(b.idemKey, 80)}:${i}` : `custom:${batch}:${i}`,
        status: asDraft ? "draft" : "scheduled",
        copyToSelf: bool(b.copyToSelf),
      });
      results.push({ ...res, to });
    }
    return { items: results, timezone: tz };
  }

  async listEmails(owner: string, q: Lean) {
    const filter: Lean = { owner: oid(owner) };
    if (q.scope === "scheduled") filter.status = { $in: ["scheduled", "paused", "draft"] };
    else if (q.scope === "history") filter.status = { $in: ["processing", "sent", "delivered", "failed", "bounced", "cancelled", "skipped"] };
    if (q.status) filter.status = str(q.status, 20);
    if (q.category) filter.category = str(q.category, 30);
    if (q.meetingId) filter.meetingId = oidOrNull(q.meetingId);
    if (q.contactId) filter.contactId = oidOrNull(q.contactId);
    const term = str(q.q, 80);
    if (term) filter.$or = [{ subject: new RegExp(esc(term), "i") }, { to: new RegExp(esc(term), "i") }, { toName: new RegExp(esc(term), "i") }];
    const page = Math.max(1, Number(q.page) || 1);
    const [items, total] = await Promise.all([this.s.emails.find(filter).sort(q.scope === "scheduled" ? { sendAt: 1 } : { sendAt: -1 }).skip((page - 1) * 30).limit(30).select("-html -text -ics").lean().exec(), this.s.emails.countDocuments(filter).exec()]);
    return { items: (items as Lean[]).map(emailRow), total, page, pages: Math.max(1, Math.ceil(total / 30)) };
  }

  async getEmail(owner: string, id: string) {
    const e = await this.s.getOwned(this.s.emails, owner, id, "Email");
    return { ...emailRow(e), html: e.html, text: e.text, hasCalendarInvite: Boolean(e.ics) };
  }

  /** pause | resume | cancel | reschedule | retry | edit | send_now */
  async actOnEmail(actor: Actor, owner: string, id: string, action: string, b: Lean) {
    const e = await this.s.getOwned(this.s.emails, owner, id, "Email");
    const o = oid(owner);
    const set = (patch: Lean, from: string[]) => this.s.emails.updateOne({ _id: e._id, owner: o, status: { $in: from } }, { $set: patch }).exec();
    let res;
    switch (action) {
      case "pause":
        res = await set({ status: "paused" }, ["scheduled"]);
        break;
      case "resume": {
        await this.access.require(actor, owner, [CATEGORY_FEATURE[e.category as WsEmailCategory] ?? "scheduled_emails"]);
        const late = new Date(e.sendAt).getTime() < Date.now();
        res = await set({ status: "scheduled", ...(late ? { sendAt: new Date() } : {}) }, ["paused", "draft"]);
        break;
      }
      case "cancel":
        res = await set({ status: "cancelled", statusReason: "Cancelled by you" }, ["scheduled", "paused", "draft"]);
        break;
      case "reschedule":
      case "send_now": {
        const when = action === "send_now" ? new Date() : date(b.sendAt);
        if (!when || when.getTime() < Date.now() - 60_000) throw new BadRequestException("Choose a future date and time.");
        await this.access.require(actor, owner, [CATEGORY_FEATURE[e.category as WsEmailCategory] ?? "scheduled_emails"]);
        res = await set({ sendAt: when, status: "scheduled" }, ["scheduled", "paused", "draft"]);
        break;
      }
      case "edit": {
        const subject = headerSafe(b.subject ?? e.subject, 300);
        const body = sanitizeHtml(String(b.body ?? ""));
        if (!subject || !body.replace(/<[^>]+>/g, "").trim()) throw new BadRequestException("Subject and message are required.");
        const sender = await this.s.sender(owner);
        const rendered = { html: body };
        res = await set({ subject, html: this.compose(rendered, { owner, to: e.to, toSelf: e.toSelf, senderName: sender.fullName, lang: e.language }), text: body.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() }, ["scheduled", "paused", "draft"]);
        break;
      }
      case "retry":
        // Retrying keeps the idempotency key: a message the provider already
        // accepted is not delivered twice (Resend), and uncertain SMTP results
        // are only retried when the user asks for it.
        await this.access.require(actor, owner, [CATEGORY_FEATURE[e.category as WsEmailCategory] ?? "scheduled_emails"]);
        res = await set({ status: "scheduled", sendAt: new Date(), lastError: "", lockedUntil: null }, ["failed"]);
        break;
      default:
        throw new BadRequestException("Unknown action.");
    }
    if (!res.matchedCount) throw new BadRequestException(`This email is ${e.status} and cannot be changed that way.`);
    return this.getEmail(owner, id);
  }

  /* ============================================================ token links */

  private secret(): string {
    const s = process.env.WORKSPACE_LINK_SECRET || process.env.JWT_SECRET;
    if (!s) throw new Error("WORKSPACE_LINK_SECRET (or JWT_SECRET) must be set.");
    return s;
  }

  token(payload: { o: string; e: string; a: string; m?: string }, days: number): string {
    const body = Buffer.from(JSON.stringify({ ...payload, x: Date.now() + days * 86_400_000 })).toString("base64url");
    const sig = createHmac("sha256", this.secret()).update(body).digest("base64url").slice(0, 32);
    return `${body}.${sig}`;
  }

  verify(token: string): { o: string; e: string; a: string; m?: string } {
    const [body, sig] = String(token ?? "").split(".");
    if (!body || !sig) throw new BadRequestException("This link is invalid.");
    const expect = createHmac("sha256", this.secret()).update(body).digest("base64url").slice(0, 32);
    if (expect.length !== sig.length || !timingSafeEqual(Buffer.from(expect), Buffer.from(sig))) throw new BadRequestException("This link is invalid.");
    const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (!p.x || p.x < Date.now()) throw new BadRequestException("This link has expired.");
    if (!Types.ObjectId.isValid(p.o) || !validEmail(p.e)) throw new BadRequestException("This link is invalid.");
    return p;
  }

  /** Public recipient actions: opt-out, request reschedule, decline. Shows no private data. */
  async recipientAction(token: string, confirm: boolean) {
    const p = this.verify(token);
    const sender = await this.s.sender(p.o);
    const meeting = p.m && Types.ObjectId.isValid(p.m) ? ((await this.s.meetings.findOne({ _id: oid(p.m), owner: oid(p.o) }).lean().exec()) as Lean | null) : null;
    const isParticipant = meeting ? (meeting.participants ?? []).some((x: Lean) => String(x.email).toLowerCase() === p.e.toLowerCase()) : true;
    if (!isParticipant) throw new BadRequestException("This link is invalid.");
    const info = { action: p.a, sender: sender.fullName, meeting: meeting ? { title: meeting.title, when: formatInZone(new Date(meeting.startsAt), meeting.timezone, "both"), status: meeting.status } : null };
    if (!confirm) return { ...info, done: false };
    if (p.a === "optout") {
      for (const purpose of ["thank_you", "confirmation", "reminders", "follow_up"]) {
        await this.s.consents.updateOne({ owner: oid(p.o), email: p.e.toLowerCase(), purpose, status: "granted" }, { $set: { status: "withdrawn", withdrawnAt: new Date(), withdrawnVia: "recipient_link" } }).exec();
      }
      await this.records.stopCommunications(p.o, p.e, ["thank_you", "confirmation", "reminders", "follow_up"], "Recipient opted out");
      await this.s.notify(p.o, "Email permission withdrawn", `${p.e} asked not to receive further emails. Pending emails to them were cancelled.`, "/workspace/emails/history");
    } else if (p.a === "reschedule" && meeting) {
      await this.s.notify(p.o, "Reschedule requested", `${p.e} asked for a new time for "${meeting.title}".`, `/workspace/meetings/${String(meeting._id)}`, String(meeting._id));
      await this.s.log(p.o, "meeting", meeting._id, "reschedule_requested", p.e);
    } else if (p.a === "decline" && meeting) {
      await this.s.notify(p.o, "Meeting declined", `${p.e} declined "${meeting.title}".`, `/workspace/meetings/${String(meeting._id)}`, String(meeting._id));
      await this.s.log(p.o, "meeting", meeting._id, "declined_by_participant", p.e);
    } else throw new BadRequestException("This link is invalid.");
    return { ...info, done: true };
  }
}
