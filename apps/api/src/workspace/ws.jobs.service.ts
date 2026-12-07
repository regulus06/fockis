/**
 * ws.jobs.service.ts — reminders and the persistent background worker.
 *
 * The outbox is the database (ws_emails, ws_reminders); nothing lives in
 * memory, so restarts, deployments and closed browsers lose nothing. Every
 * 30 s each running API instance claims due jobs with an atomic
 * findOneAndUpdate (status + lock expiry), so two instances never process the
 * same job. Before sending, each job is validated again at execution time
 * (record still exists, not cancelled, still relevant, permission still
 * granted, feature still authorized, quota, emergency pauses). Failures retry
 * with exponential backoff; uncertain deliveries are not resent automatically.
 *
 * Render: the API web service must stay running for timely delivery (a free
 * instance that sleeps delivers late — jobs older than the staleness window
 * are skipped, never sent late). See the delivery report for options.
 */

import { isCollectionLimit } from "./ws.errors";
import { BadRequestException, Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";

import type { Actor } from "../reports/utils/actor";
import { WsAccessService } from "./ws.access.service";
import { WS_MAX_ATTEMPTS, WS_STALE_EMAIL_MS, WS_STALE_REMINDER_MS, type WsEmailCategory } from "./ws.constants";
import { CATEGORY_FEATURE, WsMailService } from "./ws.mail.service";
import { WsMailer } from "./ws.mailer";
import { WsRecordsService } from "./ws.records.service";
import { type Lean } from "./ws.schemas";
import { date, iso, oid, oidOrNull, str, WsStore } from "./ws.store";
import { nextOccurrence, renderTemplate, validEmail, validZone, zoneParts, type Recurrence } from "./ws.template";
import { rebaseAppLinks, toPublicLink } from "../config/public-url";

const LOCK_MS = 5 * 60_000;
const backoff = (attempt: number) => Math.min(6 * 3_600_000, 60_000 * 2 ** Math.max(0, attempt - 1));

export function reminderOut(r: Lean) {
  return {
    id: String(r._id),
    title: r.title,
    note: r.note,
    targetType: r.targetType,
    meetingId: r.meetingId ? String(r.meetingId) : null,
    taskId: r.taskId ? String(r.taskId) : null,
    noteId: r.noteId ? String(r.noteId) : null,
    contactId: r.contactId ? String(r.contactId) : null,
    recipients: r.recipients,
    channels: r.channels,
    fireAt: iso(r.fireAt),
    offsetMin: r.offsetMin,
    timezone: r.timezone,
    recurrence: r.recurrence ?? { freq: "none" },
    occurrences: r.occurrences ?? 0,
    skipNext: Boolean(r.skipNext),
    status: r.status,
    statusReason: r.statusReason || "",
    lastFiredAt: iso(r.lastFiredAt),
    lastError: r.lastError || "",
  };
}

@Injectable()
export class WsJobsService implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  private busy = false;
  lastRunAt: Date | null = null;
  lastError = "";

  constructor(
    private readonly s: WsStore,
    private readonly access: WsAccessService,
    private readonly mail: WsMailService,
    private readonly mailer: WsMailer,
    private readonly records: WsRecordsService,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === "test" || process.env.WORKSPACE_WORKER === "off") return;
    this.timer = setInterval(() => void this.tick(), 30_000);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private lastWarnAt = 0;

  async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      await this.processEmails();
      await this.processReminders();
      this.lastRunAt = new Date();
      this.lastError = "";
    } catch (e) {
      const limit = isCollectionLimit(e);
      const msg = limit ? "Database collection limit reached — the workspace cannot store emails or reminders until space is freed." : String(e).slice(0, 300);
      // The same problem is logged at most every 10 minutes.
      if (msg !== this.lastError || Date.now() - this.lastWarnAt > 600_000) {
        this.s.logger.warn(`Workspace worker: ${msg}`);
        this.lastWarnAt = Date.now();
      }
      this.lastError = msg;
    } finally {
      this.busy = false;
    }
  }

  /* ============================================================ reminders */

  cleanRecurrence(b: Lean, fireAt: Date, tz: string): Recurrence & Lean {
    const freq = ["none", "daily", "weekly", "monthly", "yearly", "weekdays", "interval"].includes(b?.freq) ? b.freq : "none";
    const p = zoneParts(fireAt, tz);
    return {
      freq,
      interval: Math.min(365, Math.max(1, Number(b?.interval) || 1)),
      weekdays: (Array.isArray(b?.weekdays) ? b.weekdays : []).map(Number).filter((n: number) => n >= 0 && n <= 6),
      intervalMinutes: freq === "interval" ? Math.max(15, Number(b?.intervalMinutes) || 60) : null,
      until: date(b?.until),
      count: b?.count ? Math.min(1000, Math.max(1, Number(b.count))) : null,
      localTime: `${String(p.hh).padStart(2, "0")}:${String(p.mm).padStart(2, "0")}`,
      dayOfMonth: p.d,
    };
  }

  async createReminder(actor: Actor, owner: string, b: Lean, opts: { internal?: boolean } = {}) {
    const recurring = b.recurrence?.freq && b.recurrence.freq !== "none";
    await this.access.require(actor, owner, recurring ? ["reminders", "recurring_reminders"] : ["reminders"]);
    const title = str(b.title, 200);
    if (!title) throw new BadRequestException("Reminder title is required.");
    const fireAt = date(b.fireAt);
    if (!fireAt || fireAt.getTime() < Date.now() - 60_000) throw new BadRequestException("Choose a future date and time for the reminder.");
    const tz = validZone(b.timezone || (await this.s.prefsOf(owner)).timezone);
    const recipients = ["me", "contact", "both"].includes(b.recipients) ? b.recipients : "me";
    const contact = b.contactId ? await this.s.getOwned(this.s.contacts, owner, String(b.contactId), "Contact") : null;
    if (recipients !== "me") {
      if (!contact?.email) throw new BadRequestException("Reminders to a contact need a contact with an email address.");
      if (!(await this.records.hasConsent(owner, contact.email, "reminders"))) throw new BadRequestException(`${contact.firstName} has not agreed to receive reminders.`);
    }
    if (b.meetingId) await this.s.getOwned(this.s.meetings, owner, String(b.meetingId), "Meeting");
    if (b.taskId) await this.s.getOwned(this.s.tasks, owner, String(b.taskId), "Task");
    if (b.noteId) await this.s.getOwned(this.s.notes, owner, String(b.noteId), "Note");
    const channels = (Array.isArray(b.channels) ? b.channels : ["notification"]).filter((c: string) => ["notification", "email", "push"].includes(c));
    await this.access.consume(owner, recurring ? "recurring_reminders" : "reminders");
    const r = await this.s.reminders.create({
      owner: oid(owner),
      title,
      note: str(b.note, 2000),
      targetType: ["meeting", "task", "note", "follow_up", "custom"].includes(b.targetType) ? b.targetType : "custom",
      meetingId: oidOrNull(b.meetingId),
      taskId: oidOrNull(b.taskId),
      noteId: oidOrNull(b.noteId),
      contactId: contact?._id ?? null,
      recipients,
      channels: channels.length ? channels : ["notification"],
      fireAt,
      offsetMin: b.offsetMin != null ? Number(b.offsetMin) : null,
      timezone: tz,
      recurrence: this.cleanRecurrence(b.recurrence, fireAt, tz),
    });
    if (!opts.internal) await this.s.log(owner, "reminder", r._id, "created", title, contact?._id);
    return reminderOut(r.toObject());
  }

  async listReminders(owner: string, q: Lean) {
    const filter: Lean = { owner: oid(owner) };
    filter.status = q.status === "all" ? { $exists: true } : q.status ? str(q.status, 20) : { $in: ["active", "paused"] };
    if (q.meetingId) filter.meetingId = oidOrNull(q.meetingId);
    const rows = (await this.s.reminders.find(filter).sort({ fireAt: 1 }).limit(200).lean().exec()) as Lean[];
    return rows.map(reminderOut);
  }

  /** pause | resume | cancel | skip | edit (this occurrence) | edit_series */
  async actOnReminder(actor: Actor, owner: string, id: string, action: string, b: Lean) {
    const r = await this.s.getOwned(this.s.reminders, owner, id, "Reminder");
    const o = oid(owner);
    const up = (q: Lean, patch: Lean) => this.s.reminders.updateOne({ _id: r._id, owner: o, ...q }, patch).exec();
    if (action === "pause") await up({ status: "active" }, { $set: { status: "paused" } });
    else if (action === "resume") {
      await this.access.require(actor, owner, ["reminders"]);
      // Do not fire a past occurrence on resume: move to the next one.
      let fire = new Date(r.fireAt);
      let n = r.occurrences ?? 0;
      while (fire.getTime() < Date.now()) {
        const nx = nextOccurrence(fire, r.recurrence, r.timezone, ++n);
        if (!nx) break;
        fire = nx;
      }
      if (fire.getTime() < Date.now()) await up({}, { $set: { status: "done", statusReason: "Ended while paused" } });
      else await up({ status: "paused" }, { $set: { status: "active", fireAt: fire } });
    } else if (action === "cancel") await up({ status: { $in: ["active", "paused"] } }, { $set: { status: "cancelled", statusReason: "Cancelled by you" } });
    else if (action === "skip") {
      if (!r.recurrence || r.recurrence.freq === "none") throw new BadRequestException("Only recurring reminders can skip an occurrence.");
      const nx = nextOccurrence(new Date(r.fireAt), r.recurrence, r.timezone, (r.occurrences ?? 0) + 1);
      await up({}, nx ? { $set: { fireAt: nx }, $inc: { occurrences: 1 } } : { $set: { status: "done", statusReason: "Series ended" } });
    } else if (action === "edit" || action === "edit_series") {
      const fireAt = date(b.fireAt) ?? new Date(r.fireAt);
      if (fireAt.getTime() < Date.now() - 60_000) throw new BadRequestException("Choose a future date and time.");
      const patch: Lean = { title: str(b.title ?? r.title, 200) || r.title, note: str(b.note ?? r.note, 2000), fireAt };
      if (action === "edit_series") patch.recurrence = this.cleanRecurrence({ ...r.recurrence, ...(b.recurrence ?? {}) }, fireAt, r.timezone);
      // "This occurrence": only the next fire time changes; the rule keeps its local time.
      await up({}, { $set: patch });
    } else throw new BadRequestException("Unknown action.");
    return reminderOut((await this.s.reminders.findById(r._id).lean().exec()) as Lean);
  }

  /** Reminders for an appointment (me and/or the contact), skipping past times. */
  async scheduleMeetingReminders(actor: Actor, owner: string, meeting: Lean, mine: number[], theirs: number[], contact: Lean | null) {
    const out: { who: string; offset: number; status: string; id?: string; reason?: string }[] = [];
    const start = new Date(meeting.startsAt).getTime();
    for (const [who, list] of [["me", mine], ["contact", theirs]] as const) {
      for (const offset of [...new Set(list.map(Number).filter((n) => n > 0))].slice(0, 5)) {
        const fireAt = new Date(start - offset * 60_000);
        if (fireAt.getTime() < Date.now() + 60_000) {
          out.push({ who, offset, status: "skipped", reason: "Time already passed" });
          continue;
        }
        try {
          const r = await this.createReminder(actor, owner, { title: meeting.title, targetType: "meeting", meetingId: String(meeting._id), contactId: contact ? String(contact._id) : null, recipients: who, channels: who === "me" ? ["notification", "email"] : ["email"], fireAt: fireAt.toISOString(), offsetMin: offset, timezone: meeting.timezone }, { internal: true });
          out.push({ who, offset, status: "scheduled", id: r.id });
        } catch (e) {
          out.push({ who, offset, status: "failed", reason: (e as Error).message });
        }
      }
    }
    return out;
  }

  /* ============================================================ the worker */

  private async claim(model: typeof this.s.emails, filter: Lean, timeField: string) {
    const now = new Date();
    return (await model
      .findOneAndUpdate(
        { ...filter, [timeField]: { $lte: now }, $or: [{ lockedUntil: null }, { lockedUntil: { $lt: now } }] },
        { $set: { lockedUntil: new Date(now.getTime() + LOCK_MS) }, $inc: { attempts: 1 } },
        { new: true, sort: { [timeField]: 1 } },
      )
      .lean()
      .exec()) as Lean | null;
  }

  async processEmails(max = 50) {
    const cfg = await this.access.config(true);
    if (cfg.emailPaused) return;
    const paused: string[] = cfg.emailPausedCategories ?? [];
    for (let i = 0; i < max; i++) {
      const e = await this.claim(this.s.emails, { status: "scheduled", ...(paused.length ? { category: { $nin: paused } } : {}) }, "sendAt");
      if (!e) return;
      await this.deliverEmail(e, cfg);
    }
  }

  private async finish(e: Lean, patch: Lean) {
    await this.s.emails.updateOne({ _id: e._id }, { $set: { lockedUntil: null, ...patch } }).exec();
  }

  /** Execution-time validation, then delivery. Exposed for tests. */
  async deliverEmail(e: Lean, cfg: Lean) {
    const owner = String(e.owner);
    const now = Date.now();
    // 1. obsolete or expired
    if (now - new Date(e.sendAt).getTime() > WS_STALE_EMAIL_MS && !e.toSelf) return this.finish(e, { status: "skipped", statusReason: "Not sent: the scheduled time passed while delivery was unavailable." });
    if (e.relevantUntil && new Date(e.relevantUntil).getTime() < now) return this.finish(e, { status: "skipped", statusReason: "Not sent: no longer relevant." });
    if (e.meetingId) {
      const m = (await this.s.meetings.findOne({ _id: e.meetingId, owner: e.owner }).select("status startsAt").lean().exec()) as Lean | null;
      if (!m) return this.finish(e, { status: "cancelled", statusReason: "The meeting no longer exists." });
      if (m.status === "cancelled" && e.category !== "cancellation") return this.finish(e, { status: "cancelled", statusReason: "The meeting was cancelled." });
    }
    // 2. permission (owner's own emails need none)
    const purpose = { thank_you: "thank_you", confirmation: "confirmation", cancellation: "confirmation", rescheduling: "confirmation", reminder: "reminders", follow_up: "follow_up", custom: "follow_up" }[e.category as string];
    if (!e.toSelf && (!purpose || !(await this.records.hasConsent(owner, e.to, purpose as never)))) return this.finish(e, { status: "cancelled", statusReason: "The recipient's permission is no longer valid." });
    // 3. feature + subscription policy
    const feature = CATEGORY_FEATURE[e.category as WsEmailCategory] ?? "scheduled_emails";
    const d = await this.access.decide({ id: owner }, owner, feature, "write");
    if (!d.allowed) {
      if (d.subscriptionWouldAllow) {
        const policy = cfg.expiredPolicy ?? "pause";
        if (policy === "cancel") return this.finish(e, { status: "cancelled", statusReason: "Subscription no longer includes this feature." });
        if (policy === "pause") return this.finish(e, { status: "paused", statusReason: "Paused: subscription no longer includes this feature." });
      } else return this.finish(e, { status: "paused", statusReason: d.message || "Feature currently unavailable." });
    }
    // 4. monthly delivery quota
    try {
      await this.access.consume(owner, "emails_month");
    } catch {
      return this.finish(e, { status: "failed", lastError: "Monthly email limit reached." });
    }
    // 5. send (idempotency key = job key: a retry is not a second delivery)
    const sender = await this.s.sender(owner);
    // Emails queued before the public domain was fixed may still hold links to an
    // old app host (e.g. *.vercel.app). Only our own legacy hosts are rewritten.
    e.html = rebaseAppLinks(String(e.html ?? ""));
    e.text = rebaseAppLinks(String(e.text ?? ""));
    if (e.ics) e.ics = rebaseAppLinks(String(e.ics));
    const res = await this.mailer.send({ to: e.to, toName: e.toName, fromName: sender.fullName, replyTo: sender.email || undefined, subject: e.subject, html: e.html, text: e.text, ics: e.ics || undefined, icsMethod: e.category === "cancellation" ? "CANCEL" : "REQUEST", idempotencyKey: `ws:${String(e._id)}:${e.idemKey}`, listUnsubscribeUrl: undefined });
    if (res.ok) {
      await this.finish(e, { status: "sent", sentAt: new Date(), providerId: res.providerId, lastError: "" });
      if (e.copyToSelf && sender.email && validEmail(sender.email)) await this.mailer.send({ to: sender.email, fromName: sender.fullName, subject: `[Copy] ${e.subject}`, html: e.html, text: e.text, idempotencyKey: `ws:${String(e._id)}:copy` });
      if (e.meetingId) await this.s.log(owner, "meeting", e.meetingId, "email_sent", `${e.category} → ${e.toName || e.to}`, e.contactId);
      return;
    }
    await this.access.release(owner, "emails_month");
    if (res.retryable && (e.attempts ?? 1) < WS_MAX_ATTEMPTS) return this.finish(e, { status: "scheduled", sendAt: new Date(Date.now() + backoff(e.attempts ?? 1)), lastError: res.error });
    await this.finish(e, { status: "failed", lastError: res.uncertain ? `Delivery uncertain — check before retrying. ${res.error}` : res.error });
    await this.s.notify(owner, "Email not sent", `"${e.subject}" to ${e.toName || e.to} could not be sent.`, "/workspace/emails/history");
  }

  async processReminders(max = 50) {
    const cfg = await this.access.config(true);
    if (cfg.remindersPaused) return;
    for (let i = 0; i < max; i++) {
      const r = await this.claim(this.s.reminders as never, { status: "active" }, "fireAt");
      if (!r) return;
      await this.fireReminder(r, cfg);
    }
  }

  private async advance(r: Lean, patch: Lean = {}) {
    let n = (r.occurrences ?? 0) + 1;
    let next = nextOccurrence(new Date(r.fireAt), r.recurrence, r.timezone, n);
    // A skipped occurrence ("skip next") moves one step further.
    if (next && r.skipNext) {
      n += 1;
      next = nextOccurrence(next, r.recurrence, r.timezone, n);
    }
    while (next && next.getTime() < Date.now()) {
      n += 1;
      next = nextOccurrence(next, r.recurrence, r.timezone, n);
    }
    await this.s.reminders
      .updateOne({ _id: r._id }, { $set: { lockedUntil: null, skipNext: false, occurrences: n, ...(next ? { fireAt: next, status: "active" } : { status: "done" }), ...patch } })
      .exec();
  }

  /** Execution-time validation, then delivery. Exposed for tests. */
  async fireReminder(r: Lean, cfg: Lean) {
    const owner = String(r.owner);
    if (Date.now() - new Date(r.fireAt).getTime() > WS_STALE_REMINDER_MS) return this.advance(r, { statusReason: "An occurrence was skipped because it was too late to remind." });
    let meeting: Lean | null = null;
    if (r.meetingId) {
      meeting = (await this.s.meetings.findOne({ _id: r.meetingId, owner: r.owner }).lean().exec()) as Lean | null;
      if (!meeting || meeting.status === "cancelled") return this.s.reminders.updateOne({ _id: r._id }, { $set: { status: "cancelled", statusReason: "The meeting was cancelled.", lockedUntil: null } }).exec();
    }
    let task: Lean | null = null;
    if (r.taskId) {
      task = (await this.s.tasks.findOne({ _id: r.taskId, owner: r.owner }).lean().exec()) as Lean | null;
      if (!task || ["completed", "cancelled"].includes(task.status)) return this.s.reminders.updateOne({ _id: r._id }, { $set: { status: "done", statusReason: "The task is finished.", lockedUntil: null } }).exec();
    }
    const d = await this.access.decide({ id: owner }, owner, "reminders", "write");
    if (!d.allowed && !(d.subscriptionWouldAllow && cfg.expiredPolicy === "continue")) {
      if (d.subscriptionWouldAllow && cfg.expiredPolicy === "cancel") return this.s.reminders.updateOne({ _id: r._id }, { $set: { status: "cancelled", statusReason: "Subscription no longer includes reminders.", lockedUntil: null } }).exec();
      return this.s.reminders.updateOne({ _id: r._id }, { $set: { status: "paused", statusReason: d.message || "Reminders are unavailable.", lockedUntil: null } }).exec();
    }
    const errors: string[] = [];
    const sender = await this.s.sender(owner);
    const link = meeting ? `/workspace/meetings/${String(meeting._id)}` : task ? "/workspace/tasks" : "/workspace/reminders";
    // To me: in-app notification (and my own email when asked). Personal reminders need no consent.
    if (r.recipients === "me" || r.recipients === "both") {
      if ((r.channels ?? []).includes("notification") || (r.channels ?? []).includes("push")) await this.s.notify(owner, `Reminder: ${r.title}`, r.note || (meeting ? `Meeting at ${new Date(meeting.startsAt).toISOString()}` : r.title), link, String(r._id));
      if ((r.channels ?? []).includes("email") && validEmail(sender.email)) {
        try {
          const tpl = await this.mail.effectiveTemplate(owner, task ? "task_reminder" : "personal_reminder", sender.language);
          const rendered = renderTemplate(tpl, this.mail.contextFor(sender, { reminder: r, task, nextMeeting: meeting }, sender.language), sender.language);
          await this.mail.queue({ id: owner }, owner, { category: task ? "task_reminder" : "personal_reminder", to: sender.email, toName: sender.fullName, toSelf: true, meetingId: meeting?._id ?? null, taskId: task?._id ?? null, subject: rendered.subject || `Reminder: ${r.title}`, html: this.mail.compose(rendered, { owner, to: sender.email, toSelf: true, senderName: sender.fullName, joinUrl: meeting?.status === "scheduled" ? toPublicLink(meeting?.joinLink) || null : null, lang: sender.language }), text: rendered.text, sendAt: new Date(), idemKey: `rem:${String(r._id)}:${r.occurrences ?? 0}:me` });
        } catch (e) {
          errors.push(`own email: ${(e as Error).message}`);
        }
      }
    }
    // To the contact: through the email outbox (consent checked again there and at send time).
    if ((r.recipients === "contact" || r.recipients === "both") && r.contactId) {
      try {
        const contact = (await this.s.contacts.findOne({ _id: r.contactId, owner: r.owner, deletedAt: null }).lean().exec()) as Lean | null;
        if (!contact?.email) throw new Error("The contact has no email address.");
        const lang = contact.language || sender.language;
        const tpl = await this.mail.effectiveTemplate(owner, "reminder", lang);
        const rendered = renderTemplate(tpl, this.mail.contextFor(sender, { contact, nextMeeting: meeting, reminder: r }, lang), lang);
        if (rendered.missing.length) throw new Error(`Missing information: ${rendered.missing.join(", ")}`);
        await this.mail.queue({ id: owner }, owner, { category: "reminder", to: contact.email, toName: [contact.firstName, contact.lastName].filter(Boolean).join(" "), contactId: contact._id, meetingId: meeting?._id ?? null, subject: rendered.subject, html: this.mail.compose(rendered, { owner, to: contact.email, toSelf: false, senderName: sender.fullName, joinUrl: meeting?.method === "fockis_meeting" ? toPublicLink(meeting.joinLink) || null : null, meetingId: meeting ? String(meeting._id) : null, lang }), text: rendered.text, language: lang, sendAt: new Date(), relevantUntil: meeting ? new Date(meeting.startsAt) : null, idemKey: `rem:${String(r._id)}:${r.occurrences ?? 0}:contact` });
      } catch (e) {
        errors.push(`contact email: ${(e as Error).message}`);
      }
    }
    await this.advance(r, { lastFiredAt: new Date(), lastError: errors.join(" · ").slice(0, 500) });
  }

  /* ========================================================= admin helpers */

  health() {
    return { running: Boolean(this.timer), lastRunAt: iso(this.lastRunAt), lastError: this.lastError, mailConfigured: this.mailer.configured() };
  }
}

