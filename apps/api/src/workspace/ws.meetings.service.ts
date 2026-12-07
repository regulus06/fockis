/**
 * ws.meetings.service.ts — the Meeting Notebook and the one-button save.
 *
 * save() coordinates everything the user selected, in order:
 *   access & subscription (unfinished form kept as a draft when refused) →
 *   validation → contacts (link / create, conflicts returned to the user) →
 *   meeting record → tasks → communication permissions → follow-up
 *   appointment → real Fockis Meeting (existing MeetingsService) → emails
 *   (personalized per recipient, queued in the outbox) → reminders → activity.
 *
 * Idempotent: the same idemKey returns the first result. Each external step
 * is recorded in `ops`; a failed step never undoes the saved record and can
 * be retried without repeating the steps that succeeded.
 */

import { BadRequestException, ConflictException, HttpException, Injectable } from "@nestjs/common";
import { Types } from "mongoose";

import { MeetingsService } from "../meetings/services/meetings.service";
import type { Actor } from "../reports/utils/actor";
import { WsAccessService } from "./ws.access.service";
import { WS_CONSENT_PURPOSES, WS_FOLLOW_UP, WS_METHODS, WS_NO_ACTION, type WsFeature, type WsMethod } from "./ws.constants";
import { WsJobsService } from "./ws.jobs.service";
import { WsMailService } from "./ws.mail.service";
import { contactOut, emailRow, meetingRow, noteOut, taskOut, WsRecordsService, type ParticipantInput } from "./ws.records.service";
import { reminderOut } from "./ws.jobs.service";
import { type Lean } from "./ws.schemas";
import { bool, date, esc, iso, oid, oidOrNull, str, WsStore } from "./ws.store";
import { buildIcs, localToUtc, meetingSummary, renderTemplate, sanitizeHtml, sendTimeFor, validEmail, validZone } from "./ws.template";
import { publicLink, toPublicLink } from "../config/public-url";
import { capacityError, capacityPolicy, seatSummary } from "../meetings/meeting-capacity";

type Op = { op: string; status: "done" | "scheduled" | "failed" | "skipped"; detail: string; ref?: string | null };

const PRIORITIES = ["low", "normal", "high", "urgent"];

@Injectable()
export class WsMeetingsService {
  constructor(
    private readonly s: WsStore,
    private readonly access: WsAccessService,
    private readonly records: WsRecordsService,
    private readonly mail: WsMailService,
    private readonly jobs: WsJobsService,
    private readonly fockisMeetings: MeetingsService,
  ) {}

  /* ================================================================ save */

  /** Features the request asks for (checked before anything is written). */
  featuresFor(b: Lean): WsFeature[] {
    const f = new Set<WsFeature>(["meetings"]);
    const parts: Lean[] = Array.isArray(b.participants) ? b.participants : [];
    if (parts.some((p) => !p.contactId) && b.autoSaveContacts !== false) f.add("contact_autosave").add("contacts");
    if (bool(b.thankYou?.send)) f.add("thank_you_emails");
    const fu = b.followUp ?? {};
    if (fu.answer === "yes") {
      if (bool(fu.confirmation?.send)) f.add("confirmation_emails");
      if (fu.method === "fockis_meeting") f.add("fockis_meeting");
      if ((fu.reminders?.me ?? []).length || (fu.reminders?.contact ?? []).length) f.add("reminders");
    }
    const start = b.meeting?.date ? localToUtc(b.meeting.date, b.meeting.time, validZone(b.meeting.timezone)) : date(b.meeting?.startsAt);
    if (b.meeting?.method === "fockis_meeting" && start && start.getTime() > Date.now()) f.add("fockis_meeting");
    if ((Array.isArray(b.actions) ? b.actions : []).some((a: Lean) => bool(a.createTask))) f.add("tasks");
    if ((Array.isArray(b.actions) ? b.actions : []).some((a: Lean) => Number(a.reminderMinutes) > 0) || (fu.answer === "waiting" && fu.contactLaterAt) || (Array.isArray(b.personalReminders) && b.personalReminders.length)) f.add("reminders");
    return [...f];
  }

  private cleanMeeting(m: Lean, lists: Record<string, Lean[]>) {
    // Date and time are chosen in the meeting's own time zone.
    const startsAt = m.date ? localToUtc(m.date, m.time, validZone(m.timezone)) : date(m.startsAt);
    if (!startsAt) throw new BadRequestException("Meeting date and time are required.");
    const method: WsMethod = (WS_METHODS as readonly string[]).includes(m.method) ? m.method : "in_person";
    const reason = str(m.reason, 80);
    const reasonOpt = lists.meeting_reasons.find((x) => x.key === reason);
    const outcome = str(m.outcome, 80);
    const outcomeOpt = lists.meeting_outcomes.find((x) => x.key === outcome);
    const reasonLabel = reason === "other" ? str(m.reasonOther, 200) : (reasonOpt?.label ?? str(m.reasonOther, 200));
    if (reason === "other" && !reasonLabel) throw new BadRequestException("Describe the meeting reason.");
    const outcomeLabel = outcome === "other" ? str(m.outcomeOther, 200) : (outcomeOpt?.label ?? "");
    const externalLink = str(m.externalLink, 500);
    if (externalLink && !/^https:\/\//i.test(externalLink)) throw new BadRequestException("The external meeting link must start with https://.");
    return {
      startsAt,
      durationMin: Math.min(1440, Math.max(5, Number(m.durationMin) || 60)),
      timezone: validZone(m.timezone),
      method,
      location: str(m.location, 300),
      phoneInstructions: str(m.phoneInstructions, 300),
      externalLink,
      reason,
      reasonLabel,
      outcome,
      outcomeLabel,
      notes: str(m.notes, 20000),
      agreements: str(m.agreements, 10000),
      decisions: str(m.decisions, 10000),
      observations: str(m.observations, 10000),
    };
  }

  private cleanActions(actions: Lean[], lists: Record<string, Lean[]>) {
    const list = (Array.isArray(actions) ? actions : []).slice(0, 30);
    const keys = list.map((a) => str(a.key, 80)).filter(Boolean);
    if (keys.includes(WS_NO_ACTION) && keys.length > 1) throw new BadRequestException('"No action required" cannot be combined with other actions.');
    const seen = new Set<string>();
    return list
      .filter((a) => {
        const k = str(a.key, 80);
        if (!k || seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .map((a) => {
        const opt = lists.actions.find((x) => x.key === a.key);
        const label = a.key === "other" || !opt ? str(a.label, 160) : opt.label;
        if (!label) throw new BadRequestException("Describe the action.");
        return { key: str(a.key, 80), label, dueAt: date(a.dueAt), priority: PRIORITIES.includes(a.priority) ? a.priority : "normal", details: str(a.details, 1000), createTask: a.key !== WS_NO_ACTION && bool(a.createTask), taskId: null as Types.ObjectId | null, reminderMinutes: Number(a.reminderMinutes) > 0 ? Number(a.reminderMinutes) : null };
      });
  }

  async save(actor: Actor, owner: string, b: Lean) {
    const idemKey = str(b.idemKey, 80);
    if (!idemKey) throw new BadRequestException("Missing save key — refresh the form and try again.");
    const prior = (await this.s.meetings.findOne({ owner: oid(owner), idemKey }).lean().exec()) as Lean | null;
    if (prior) return { ...(await this.detail(owner, String(prior._id))), duplicate: true };

    // 1–5. availability, features, subscription. A refused save keeps the form.
    try {
      await this.access.require(actor, owner, this.featuresFor(b));
    } catch (e) {
      if (e instanceof HttpException) {
        const d = await this.records.saveDraft(owner, str(b.draftId, 30) || null, "meeting", b.form ?? b).catch(() => null);
        const body = e.getResponse() as Lean;
        throw new HttpException({ ...body, draftId: d?.id ?? null }, e.getStatus());
      }
      throw e;
    }

    // 6. validate
    const lists = await this.records.lists(owner, { includeInactive: true });
    const m = this.cleanMeeting(b.meeting ?? {}, lists);
    const actions = this.cleanActions(b.actions, lists);
    const parts: (ParticipantInput & { chosenContactId?: string; consent?: Lean })[] = (Array.isArray(b.participants) ? b.participants : []).slice(0, 20);
    if (!parts.length) throw new BadRequestException("Add the person you met.");
    for (const p of parts) {
      if (!p.contactId && !str(p.firstName)) throw new BadRequestException("Each participant needs a first name.");
      if (p.email && !validEmail(p.email)) throw new BadRequestException(`"${p.email}" is not a valid email address.`);
    }
    const future = m.startsAt.getTime() > Date.now();
    const kind: "record" | "appointment" = future ? "appointment" : "record";
    const followUp = (WS_FOLLOW_UP as readonly string[]).includes(b.followUp?.answer) ? b.followUp.answer : "later";
    if (kind === "record" && !m.outcome && b.requireOutcome) throw new BadRequestException("Select the meeting outcome.");
    const fu = b.followUp ?? {};
    if (followUp === "yes") {
      const at = fu.date ? localToUtc(fu.date, fu.time, validZone(fu.timezone || m.timezone)) : date(fu.startsAt);
      if (!at || at.getTime() <= Date.now()) throw new BadRequestException("Choose a future date and time for the next meeting.");
    }
    // Online meeting capacity is checked before anything is saved, with the
    // same rules as the Fockis Meeting form (plan / platform limits).
    const capacityChecks: unknown[] = [];
    if (followUp === "yes" && fu.method === "fockis_meeting" && !blankValue(fu.maxParticipants)) capacityChecks.push(fu.maxParticipants);
    if (future && m.method === "fockis_meeting" && !blankValue(b.meeting?.maxParticipants)) capacityChecks.push(b.meeting.maxParticipants);
    if (capacityChecks.length) {
      const policy = await capacityPolicy(owner);
      for (const c of capacityChecks) {
        const err = capacityError(c, policy);
        if (err) throw new BadRequestException(err);
      }
    }
    const thankYou = b.thankYou ?? {};
    if (bool(thankYou.send) && !parts.some((p) => validEmail(p.email) || p.contactId)) throw new BadRequestException("A thank you email needs the person's email address.");

    // 7. permission check before any write: emails need recorded permission
    if (bool(thankYou.send) && !parts.some((p) => bool(p.consent?.thank_you) || p.contactId)) throw new BadRequestException("Confirm that the person agreed to receive a thank you email.");

    // 8–9. contacts (conflicts are returned without writing anything)
    const autoSave = b.autoSaveContacts !== false;
    const resolved: Exclude<Awaited<ReturnType<WsRecordsService["resolveParticipant"]>>, { status: "conflict" }>[] = [];
    for (const [i, p] of parts.entries()) {
      const r = await this.records.resolveParticipant(owner, p, autoSave, p.chosenContactId ?? null);
      if (r.status === "conflict") throw new ConflictException({ code: "CONTACT_CONFLICT", participant: i, message: `The email and phone of ${p.firstName ?? "this person"} match different contacts. Choose the right contact.`, candidates: r.candidates });
      resolved.push(r);
    }
    await this.access.chargeFreeActivity(actor, owner, "meetings");
    await this.access.consume(owner, "meetings");

    const participants = parts.map((p, i) => {
      const r = resolved[i];
      const c = r.contact;
      return {
        contactId: r.contactId,
        name: c ? [c.firstName, c.lastName].filter(Boolean).join(" ") : [str(p.firstName, 80), str(p.lastName, 80)].filter(Boolean).join(" "),
        email: c?.email || str(p.email, 200),
        phone: c?.phone || str(p.phone, 40),
        organization: c?.organization || str(p.organization, 160),
        language: c?.language || str(p.language, 8) || "en",
        contactStatus: r.status,
      };
    });
    const primary = participants[0];
    const title = str(b.meeting?.title, 200) || [m.reasonLabel || "Meeting", primary.name ? `with ${primary.name}` : ""].filter(Boolean).join(" ");

    // 10–11. the record (notes stay private: never copied into emails)
    const summary = str(b.summary, 20000) || meetingSummary({ contactName: participants.map((p) => p.name).join(", "), startsAt: m.startsAt, timezone: m.timezone, method: m.method, reason: m.reasonLabel, outcome: m.outcomeLabel, actions: actions.map((a) => a.label), agreements: m.agreements, notes: m.notes, followUp, kind, nextMeeting: followUp === "yes" ? { startsAt: (fu.date ? localToUtc(fu.date, fu.time, validZone(fu.timezone || m.timezone)) : date(fu.startsAt)) as Date, timezone: validZone(fu.timezone || m.timezone) } : null });
    let meeting: Lean;
    try {
      meeting = (
        await this.s.meetings.create({
          ...m,
          owner: oid(owner),
          kind,
          title,
          participants,
          actions,
          summary,
          followUp,
          status: kind === "appointment" ? "scheduled" : "completed",
          idemKey,
          automation: { thankYou: { ...thankYou, body: thankYou.body ? sanitizeHtml(thankYou.body) : undefined }, followUp: fu },
        })
      ).toObject();
    } catch (e) {
      await this.access.release(owner, "meetings");
      if ((e as { code?: number }).code === 11000) {
        const again = (await this.s.meetings.findOne({ owner: oid(owner), idemKey }).lean().exec()) as Lean;
        return { ...(await this.detail(owner, String(again._id))), duplicate: true };
      }
      throw e;
    }
    meeting.icsUid = `ws-${String(meeting._id)}@fockis.com`;
    const ops: Op[] = resolved.map((r, i) => ({ op: "contact", status: r.status === "not_saved" ? "skipped" : "done", detail: `${participants[i].name}: ${{ existing: "existing contact", linked: "linked to your existing contact", saved: "saved to My Contacts", not_saved: "not saved (kept in this meeting only)" }[r.status]}`, ref: r.contactId ? String(r.contactId) : null }));
    for (const r of resolved) if (r.contactId) await this.s.contacts.updateOne({ _id: r.contactId, owner: oid(owner) }, { $set: { lastActivityAt: new Date() } }).exec();

    // 12. tasks (sourceKey prevents duplicates on retry)
    for (const a of actions) {
      if (!a.createTask) continue;
      try {
        const t = await this.records.createTask(actor, owner, { title: `${a.label}${primary.name ? ` — ${primary.name}` : ""}`, description: a.details, dueAt: a.dueAt?.toISOString() ?? null, priority: a.priority, contactId: primary.contactId ? String(primary.contactId) : null, meetingId: String(meeting._id), category: "follow_up" }, `meeting:${String(meeting._id)}:${a.key}`);
        a.taskId = oid(t.id);
        ops.push({ op: "task", status: "done", detail: t.title, ref: t.id });
        if (a.reminderMinutes && a.dueAt) {
          const fireAt = new Date(a.dueAt.getTime() - a.reminderMinutes * 60_000);
          if (fireAt.getTime() > Date.now() + 60_000) {
            const r = await this.jobs.createReminder(actor, owner, { title: a.label, targetType: "task", taskId: t.id, fireAt: fireAt.toISOString(), timezone: m.timezone, channels: ["notification", "email"] }, { internal: true });
            ops.push({ op: "reminder", status: "scheduled", detail: `Task reminder: ${a.label}`, ref: r.id });
          }
        }
      } catch (e) {
        ops.push({ op: "task", status: "failed", detail: `${a.label}: ${(e as Error).message}` });
      }
    }
    await this.s.meetings.updateOne({ _id: meeting._id }, { $set: { actions, icsUid: meeting.icsUid } }).exec();

    // 13. communication permissions (separate from contact saving)
    const method = ["verbal", "written", "email", "online", "other"].includes(b.consentMethod) ? b.consentMethod : "verbal";
    for (const [i, p] of parts.entries()) {
      const email = participants[i].email;
      if (!validEmail(email)) continue;
      for (const purpose of WS_CONSENT_PURPOSES) {
        if (p.consent && purpose in p.consent && bool(p.consent[purpose])) await this.records.setConsent(owner, { contactId: participants[i].contactId ? String(participants[i].contactId) : null, email, purpose, granted: true, method, notes: str(b.consentNotes, 500) });
      }
    }

    // 14–17. follow-up appointment, the real online meeting, calendar
    let next: Lean | null = null;
    if (kind === "appointment" && m.method === "fockis_meeting") {
      const res = await this.ensureFockisMeeting(owner, meeting, b.meeting?.allowGuests !== false, b.meeting?.maxParticipants);
      ops.push(res);
      meeting = (await this.s.meetings.findById(meeting._id).lean().exec()) as Lean;
    }
    if (followUp === "yes") {
      const r = await this.createFollowUp(actor, owner, meeting, fu, participants, ops);
      next = r;
    } else if (followUp === "waiting" && fu.contactLaterAt) {
      try {
        const r = await this.jobs.createReminder(actor, owner, { title: `Contact ${primary.name || "the person"} about the next meeting`, targetType: "follow_up", meetingId: String(meeting._id), contactId: primary.contactId ? String(primary.contactId) : null, fireAt: fu.contactLaterAt, timezone: m.timezone, channels: ["notification", "email"] }, { internal: true });
        ops.push({ op: "reminder", status: "scheduled", detail: "Reminder to contact the person later", ref: r.id });
      } catch (e) {
        ops.push({ op: "reminder", status: "failed", detail: (e as Error).message });
      }
    }

    // 18–19. emails (thank you, optionally combined with the confirmation)
    await this.thankYouEmails(actor, owner, meeting, next, thankYou, ops);
    if (next) await this.confirmationEmails(actor, owner, next, meeting, ops, { combinedWithThankYou: bool(thankYou.send) && bool(thankYou.combine) });

    // 20. independent personal reminders
    for (const pr of (Array.isArray(b.personalReminders) ? b.personalReminders : []).slice(0, 5)) {
      try {
        const r = await this.jobs.createReminder(actor, owner, { title: str(pr.title, 200) || `Follow up: ${title}`, targetType: "meeting", meetingId: String(meeting._id), fireAt: pr.fireAt, timezone: m.timezone, channels: pr.channels ?? ["notification"] }, { internal: true });
        ops.push({ op: "reminder", status: "scheduled", detail: r.title, ref: r.id });
      } catch (e) {
        ops.push({ op: "reminder", status: "failed", detail: (e as Error).message });
      }
    }

    // 21. activity, ops, draft cleanup
    await this.s.meetings.updateOne({ _id: meeting._id }, { $push: { ops: { $each: ops.map((o) => ({ ...o, at: new Date() })) } } }).exec();
    if (next) {
      // The appointment shows its own steps (online meeting, confirmation) so they can be retried there.
      const own = ops.filter((o) => o.op === "fockis_meeting" || o.op.startsWith("confirmation") || o.op === "thank_you_confirmation_email" || (o.op === "reminder" && /reminder \d+ min/.test(o.detail)));
      if (own.length) await this.s.meetings.updateOne({ _id: next._id }, { $push: { ops: { $each: own.map((o) => ({ ...o, at: new Date() })) } } }).exec();
    }
    await this.s.log(owner, "meeting", meeting._id, "created", title, primary.contactId);
    if (b.draftId) await this.records.deleteDraft(owner, String(b.draftId)).catch(() => undefined);
    return { ...(await this.detail(owner, String(meeting._id))), duplicate: false };
  }

  /* ======================================================= Fockis Meeting */

  /** Creates the real online meeting through the existing MeetingsService (never a fake link). */
  private async ensureFockisMeeting(owner: string, appt: Lean, allowGuests: boolean, maxParticipants?: unknown): Promise<Op> {
    if (appt.fockisMeetingId && appt.joinLink) return { op: "fockis_meeting", status: "done", detail: "Online meeting already created", ref: String(appt.fockisMeetingId) };
    try {
      const sender = await this.s.sender(owner);
      const start = new Date(appt.startsAt);
      const created = (await this.fockisMeetings.create(owner, sender.fullName, {
        topic: appt.title,
        description: appt.reasonLabel || undefined,
        startTime: start.toISOString(),
        endTime: new Date(start.getTime() + appt.durationMin * 60_000).toISOString(),
        durationMinutes: appt.durationMin,
        timezone: appt.timezone,
        visibility: "private",
        requireApproval: true,
        allowGuests,
        // Exactly what the user chose (validated by the meeting service).
        maxParticipants: blankValue(maxParticipants) ? undefined : Number(maxParticipants),
        inviteeIds: [],
      } as never)) as Lean;
      const id = String(created?.id ?? created?.meetingId ?? created?._id ?? "");
      const rel = String(created?.joinLink ?? "");
      if (!id || !rel.startsWith("/meet/")) throw new Error("The meeting service did not return a joining link.");
      const joinLink = publicLink(rel);
      await this.s.meetings.updateOne({ _id: appt._id }, { $set: { fockisMeetingId: oid(id), joinLink } }).exec();
      return { op: "fockis_meeting", status: "done", detail: "Fockis Meeting created", ref: id };
    } catch (e) {
      return { op: "fockis_meeting", status: "failed", detail: `Online meeting not created: ${(e as Error).message}` };
    }
  }

  private async createFollowUp(actor: Actor, owner: string, parent: Lean, fu: Lean, participants: Lean[], ops: Op[]): Promise<Lean | null> {
    const lists = await this.records.lists(owner, { includeInactive: true });
    const cm = this.cleanMeeting({ startsAt: fu.startsAt, date: fu.date, time: fu.time, durationMin: fu.durationMin, timezone: fu.timezone || parent.timezone, method: fu.method, location: fu.location, phoneInstructions: fu.phoneInstructions, externalLink: fu.externalLink, reason: parent.reason, reasonOther: parent.reasonLabel }, lists);
    if (cm.startsAt.getTime() <= Date.now()) throw new BadRequestException("The next meeting must be in the future.");
    const title = str(fu.purpose, 200) || `Follow-up: ${parent.title}`.slice(0, 200);
    let next = (
      await this.s.meetings.create({
        ...cm,
        owner: oid(owner),
        kind: "appointment",
        title,
        participants,
        followUp: "later",
        status: "scheduled",
        parentMeetingId: parent._id,
        summary: "",
        automation: { followUp: fu },
      })
    ).toObject() as Lean;
    next.icsUid = `ws-${String(next._id)}@fockis.com`;
    await this.s.meetings.updateOne({ _id: next._id }, { $set: { icsUid: next.icsUid } }).exec();
    await this.s.meetings.updateOne({ _id: parent._id }, { $set: { nextMeetingId: next._id, followUp: "yes" } }).exec();
    ops.push({ op: "follow_up", status: "done", detail: `Next meeting: ${title}`, ref: String(next._id) });
    if (cm.method === "fockis_meeting") {
      ops.push(await this.ensureFockisMeeting(owner, next, fu.allowGuests !== false, fu.maxParticipants));
      next = (await this.s.meetings.findById(next._id).lean().exec()) as Lean;
    }
    const contact = participants[0]?.contactId ? ((await this.s.contacts.findOne({ _id: participants[0].contactId, owner: oid(owner) }).lean().exec()) as Lean | null) : null;
    const theirs = contact?.email && (await this.records.hasConsent(owner, contact.email, "reminders")) ? (fu.reminders?.contact ?? []) : [];
    if ((fu.reminders?.contact ?? []).length && !theirs.length) ops.push({ op: "reminder", status: "skipped", detail: "Reminders to the contact need a saved contact with email and their permission." });
    for (const r of await this.jobs.scheduleMeetingReminders(actor, owner, next, fu.reminders?.me ?? [], theirs, contact)) ops.push({ op: "reminder", status: r.status as Op["status"], detail: `${r.who === "me" ? "My" : "Contact"} reminder ${r.offset} min before${r.reason ? ` — ${r.reason}` : ""}`, ref: r.id ?? null });
    await this.s.log(owner, "meeting", next._id, "scheduled", title, participants[0]?.contactId);
    return next;
  }

  /* ================================================================ emails */

  private async recipientsOf(owner: string, m: Lean) {
    const out: { contact: Lean | null; participant: Lean; email: string; lang: string }[] = [];
    for (const p of m.participants ?? []) {
      const contact = p.contactId ? ((await this.s.contacts.findOne({ _id: p.contactId, owner: oid(owner), deletedAt: null }).lean().exec()) as Lean | null) : null;
      const email = contact?.email || p.email;
      if (!validEmail(email)) continue;
      out.push({ contact, participant: p, email, lang: contact?.language || p.language || "en" });
    }
    return out;
  }

  private async thankYouEmails(actor: Actor, owner: string, meeting: Lean, next: Lean | null, ty: Lean, ops: Op[]) {
    if (!bool(ty.send)) return;
    const sender = await this.s.sender(owner, ty.signatureId);
    const tz = validZone(meeting.timezone);
    const sendAt = sendTimeFor(ty.when ?? "now", tz, ty.customAt);
    const combine = bool(ty.combine) && next;
    for (const r of await this.recipientsOf(owner, meeting)) {
      const lang = bool(ty.useContactLanguage ?? true) ? r.lang : sender.language;
      try {
        if (!(await this.records.hasConsent(owner, r.email, "thank_you"))) {
          ops.push({ op: "thank_you_email", status: "skipped", detail: `${r.participant.name}: no permission to email` });
          continue;
        }
        const withNext = combine && (await this.records.hasConsent(owner, r.email, "confirmation"));
        const tpl = ty.body && ty.subject ? { subject: String(ty.subject), body: String(ty.body) } : await this.mail.effectiveTemplate(owner, "thank_you", lang, ty.templateId);
        const ctx = this.mail.contextFor(sender, { contact: r.contact, participant: r.participant, meeting, nextMeeting: withNext ? next : null }, lang);
        if (withNext && next?.method === "fockis_meeting" && !next.joinLink) throw new Error("The online meeting link does not exist yet.");
        const rendered = renderTemplate(tpl, ctx, lang);
        if (rendered.missing.length) throw new Error(`Missing information: ${rendered.missing.join(", ")}`);
        const res = await this.mail.queue(actor, owner, {
          category: "thank_you",
          to: r.email,
          toName: r.participant.name,
          contactId: r.contact?._id ?? null,
          meetingId: meeting._id,
          subject: rendered.subject,
          html: this.mail.compose(rendered, { owner, to: r.email, toSelf: false, senderName: sender.fullName, joinUrl: withNext && next?.method === "fockis_meeting" ? toPublicLink(next.joinLink) : null, meetingId: withNext ? String(next!._id) : null, lang }),
          text: rendered.text,
          language: lang,
          ics: withNext ? this.ics(next!, sender, r, false) : "",
          sendAt,
          idemKey: `ty:${String(meeting._id)}:${r.email.toLowerCase()}`,
          copyToSelf: bool(ty.copyMe),
        });
        ops.push({ op: withNext ? "thank_you_confirmation_email" : "thank_you_email", status: "scheduled", detail: `${r.participant.name} · ${sendAt.getTime() <= Date.now() + 60_000 ? "sending now" : `at ${sendAt.toISOString()}`}`, ref: res.id });
      } catch (e) {
        ops.push({ op: "thank_you_email", status: "failed", detail: `${r.participant.name}: ${(e as Error).message}` });
      }
    }
  }

  private ics(m: Lean, sender: Lean, r: { email: string; participant: Lean }, cancel: boolean) {
    return buildIcs({ uid: m.icsUid || `ws-${String(m._id)}@fockis.com`, sequence: m.icsSequence ?? 0, start: new Date(m.startsAt), durationMin: m.durationMin, title: m.title, description: m.joinLink ? `Join: ${toPublicLink(m.joinLink)}` : m.reasonLabel || "", location: m.method === "fockis_meeting" ? toPublicLink(m.joinLink) : m.location, url: m.method === "fockis_meeting" ? toPublicLink(m.joinLink) : m.externalLink || undefined, organizerEmail: String(process.env.MAIL_FROM ?? "").match(/<([^>]+)>/)?.[1] ?? String(process.env.MAIL_FROM ?? "noreply@fockis.com"), organizerName: sender.fullName, attendeeEmail: r.email, attendeeName: r.participant.name, cancel });
  }

  /** Confirmation (or rescheduling / cancellation) emails for an appointment, per recipient. */
  private async confirmationEmails(actor: Actor, owner: string, appt: Lean, parent: Lean | null, ops: Op[], opts: { combinedWithThankYou?: boolean; category?: "confirmation" | "rescheduling" | "cancellation"; force?: boolean } = {}) {
    const fu = appt.automation?.followUp ?? {};
    const category = opts.category ?? "confirmation";
    if (category === "confirmation" && !opts.force && !bool(fu.confirmation?.send)) return;
    if (category !== "cancellation" && appt.method === "fockis_meeting" && !appt.joinLink) {
      ops.push({ op: `${category}_email`, status: "failed", detail: "Waiting for the online meeting link — retry creating the Fockis Meeting." });
      return;
    }
    const sender = await this.s.sender(owner);
    for (const r of await this.recipientsOf(owner, appt)) {
      try {
        if (!(await this.records.hasConsent(owner, r.email, "confirmation"))) {
          ops.push({ op: `${category}_email`, status: "skipped", detail: `${r.participant.name}: no permission for meeting emails` });
          continue;
        }
        if (opts.combinedWithThankYou && category === "confirmation" && (await this.records.hasConsent(owner, r.email, "thank_you"))) {
          ops.push({ op: "confirmation_email", status: "skipped", detail: `${r.participant.name}: included in the thank you email` });
          continue;
        }
        const tpl = category === "confirmation" ? await this.mail.effectiveTemplate(owner, "confirmation", r.lang, fu.confirmation?.templateId) : await this.mail.effectiveTemplate(owner, category, r.lang);
        const rendered = renderTemplate(tpl, this.mail.contextFor(sender, { contact: r.contact, participant: r.participant, meeting: parent, nextMeeting: appt }, r.lang), r.lang);
        if (rendered.missing.length) throw new Error(`Missing information: ${rendered.missing.join(", ")}`);
        const res = await this.mail.queue(actor, owner, {
          category,
          to: r.email,
          toName: r.participant.name,
          contactId: r.contact?._id ?? null,
          meetingId: appt._id,
          subject: rendered.subject,
          html: this.mail.compose(rendered, { owner, to: r.email, toSelf: false, senderName: sender.fullName, joinUrl: category !== "cancellation" && appt.method === "fockis_meeting" ? toPublicLink(appt.joinLink) : null, meetingId: category === "cancellation" ? null : String(appt._id), lang: r.lang }),
          text: rendered.text,
          language: r.lang,
          ics: this.ics(appt, sender, r, category === "cancellation"),
          sendAt: new Date(),
          relevantUntil: category === "cancellation" ? null : new Date(appt.startsAt),
          idemKey: `${category}:${String(appt._id)}:${appt.icsSequence ?? 0}:${r.email.toLowerCase()}`,
        });
        ops.push({ op: `${category}_email`, status: "scheduled", detail: r.participant.name, ref: res.id });
      } catch (e) {
        ops.push({ op: `${category}_email`, status: "failed", detail: `${r.participant.name}: ${(e as Error).message}` });
      }
    }
  }

  /* ========================================================= retry, edit */

  /** Retry a failed step without repeating what already succeeded. */
  async retry(actor: Actor, owner: string, id: string, op: string) {
    const m = await this.s.getOwned(this.s.meetings, owner, id, "Meeting");
    const ops: Op[] = [];
    if (op === "fockis_meeting") {
      await this.access.require(actor, owner, ["fockis_meeting"]);
      if (m.status !== "scheduled") throw new BadRequestException("Online meetings are only created for scheduled appointments.");
      ops.push(await this.ensureFockisMeeting(owner, m, m.automation?.followUp?.allowGuests !== false, m.automation?.followUp?.maxParticipants));
      const fresh = (await this.s.meetings.findById(m._id).lean().exec()) as Lean;
      if (fresh.joinLink && bool(fresh.automation?.followUp?.confirmation?.send)) {
        const parent = fresh.parentMeetingId ? ((await this.s.meetings.findById(fresh.parentMeetingId).lean().exec()) as Lean) : null;
        await this.confirmationEmails(actor, owner, fresh, parent, ops);
      }
    } else if (op === "confirmation_email") {
      const parent = m.parentMeetingId ? ((await this.s.meetings.findById(m.parentMeetingId).lean().exec()) as Lean) : null;
      await this.confirmationEmails(actor, owner, m, parent, ops, { force: true });
    } else if (op === "thank_you_email") {
      const next = m.nextMeetingId ? ((await this.s.meetings.findById(m.nextMeetingId).lean().exec()) as Lean) : null;
      await this.thankYouEmails(actor, owner, m, next, { ...(m.automation?.thankYou ?? {}), send: true }, ops);
    } else throw new BadRequestException("This step cannot be retried.");
    await this.s.meetings.updateOne({ _id: m._id }, { $push: { ops: { $each: ops.map((o) => ({ ...o, at: new Date() })) } } }).exec();
    return this.detail(owner, id);
  }

  async update(actor: Actor, owner: string, id: string, b: Lean) {
    await this.access.require(actor, owner, ["meetings"]);
    const m = await this.s.getOwned(this.s.meetings, owner, id, "Meeting");
    const lists = await this.records.lists(owner, { includeInactive: true });
    const set: Lean = {};
    for (const k of ["notes", "agreements", "decisions", "observations", "summary"]) if (k in b) set[k] = str(b[k], k === "notes" || k === "summary" ? 20000 : 10000);
    if ("title" in b && str(b.title, 200)) set.title = str(b.title, 200);
    if ("outcome" in b) {
      const o = lists.meeting_outcomes.find((x) => x.key === b.outcome);
      set.outcome = str(b.outcome, 80);
      set.outcomeLabel = b.outcome === "other" ? str(b.outcomeOther, 200) : (o?.label ?? "");
    }
    if ("followUp" in b && (WS_FOLLOW_UP as readonly string[]).includes(b.followUp) && !m.nextMeetingId) set.followUp = b.followUp;
    if ("archived" in b) set.archived = bool(b.archived);
    if (m.kind === "record" && ("location" in b || "reason" in b)) Object.assign(set, { location: str(b.location ?? m.location, 300) });
    await this.s.meetings.updateOne({ _id: m._id, owner: oid(owner) }, { $set: set }).exec();
    await this.s.log(owner, "meeting", m._id, "updated", Object.keys(set).join(", "));
    return this.detail(owner, id);
  }

  /** Schedule a follow-up later ("Decide later" / "Waiting" meetings). */
  async scheduleFollowUp(actor: Actor, owner: string, id: string, b: Lean) {
    const m = await this.s.getOwned(this.s.meetings, owner, id, "Meeting");
    if (m.nextMeetingId) throw new BadRequestException("This meeting already has a next meeting.");
    const fu = { ...(b.followUp ?? {}), answer: "yes" };
    await this.access.require(actor, owner, this.featuresFor({ meeting: {}, participants: [], followUp: fu }));
    const ops: Op[] = [];
    const next = await this.createFollowUp(actor, owner, m, fu, m.participants, ops);
    if (next) await this.confirmationEmails(actor, owner, next, m, ops);
    await this.s.meetings.updateOne({ _id: m._id }, { $push: { ops: { $each: ops.map((o) => ({ ...o, at: new Date() })) } } }).exec();
    return this.detail(owner, id);
  }

  /* ======================================================= reschedule, cancel */

  private async cancelPending(owner: string, meetingId: Types.ObjectId, reason: string) {
    await this.s.emails.updateMany({ owner: oid(owner), meetingId, status: { $in: ["scheduled", "paused", "draft"] }, category: { $nin: ["cancellation"] } }, { $set: { status: "cancelled", statusReason: reason } }).exec();
    await this.s.reminders.updateMany({ owner: oid(owner), meetingId, status: { $in: ["active", "paused"] } }, { $set: { status: "cancelled", statusReason: reason } }).exec();
  }

  async reschedule(actor: Actor, owner: string, id: string, b: Lean) {
    await this.access.require(actor, owner, ["meetings"]);
    const m = await this.s.getOwned(this.s.meetings, owner, id, "Meeting");
    if (m.status !== "scheduled") throw new BadRequestException("Only scheduled appointments can be rescheduled.");
    const startsAt = b.date ? localToUtc(b.date, b.time, validZone(b.timezone || m.timezone)) : date(b.startsAt);
    if (!startsAt || startsAt.getTime() <= Date.now()) throw new BadRequestException("Choose a future date and time.");
    const durationMin = Math.min(1440, Math.max(5, Number(b.durationMin) || m.durationMin));
    const timezone = validZone(b.timezone || m.timezone);
    const ops: Op[] = [];
    // existing Fockis Meeting keeps its joining link
    if (m.fockisMeetingId) {
      try {
        await this.fockisMeetings.update(String(m.fockisMeetingId), owner, { startTime: startsAt.toISOString(), endTime: new Date(startsAt.getTime() + durationMin * 60_000).toISOString(), durationMinutes: durationMin, timezone } as never);
        ops.push({ op: "fockis_meeting", status: "done", detail: "Online meeting moved (same link)" });
      } catch (e) {
        ops.push({ op: "fockis_meeting", status: "failed", detail: `Online meeting not updated: ${(e as Error).message}` });
      }
    }
    await this.cancelPending(owner, m._id, "Meeting rescheduled");
    await this.s.meetings.updateOne({ _id: m._id }, { $set: { startsAt, durationMin, timezone }, $inc: { icsSequence: 1 } }).exec();
    const fresh = (await this.s.meetings.findById(m._id).lean().exec()) as Lean;
    const fu = fresh.automation?.followUp ?? {};
    const contact = fresh.participants?.[0]?.contactId ? ((await this.s.contacts.findOne({ _id: fresh.participants[0].contactId, owner: oid(owner) }).lean().exec()) as Lean | null) : null;
    const theirs = contact?.email && (await this.records.hasConsent(owner, contact.email, "reminders")) ? (fu.reminders?.contact ?? []) : [];
    for (const r of await this.jobs.scheduleMeetingReminders(actor, owner, fresh, b.reminders?.me ?? fu.reminders?.me ?? [], theirs, contact)) ops.push({ op: "reminder", status: r.status as Op["status"], detail: `${r.who} ${r.offset} min`, ref: r.id ?? null });
    if (b.notify !== false) {
      const parent = fresh.parentMeetingId ? ((await this.s.meetings.findById(fresh.parentMeetingId).lean().exec()) as Lean) : null;
      await this.confirmationEmails(actor, owner, fresh, parent, ops, { category: "rescheduling", force: true });
    }
    await this.s.meetings.updateOne({ _id: m._id }, { $push: { ops: { $each: ops.map((o) => ({ ...o, at: new Date() })) } } }).exec();
    await this.s.log(owner, "meeting", m._id, "rescheduled", startsAt.toISOString());
    return this.detail(owner, id);
  }

  async cancel(actor: Actor, owner: string, id: string, b: Lean) {
    await this.access.require(actor, owner, ["meetings"], "view");
    const m = await this.s.getOwned(this.s.meetings, owner, id, "Meeting");
    if (m.status !== "scheduled") throw new BadRequestException("Only scheduled appointments can be cancelled. Completed meetings are kept.");
    const ops: Op[] = [];
    await this.cancelPending(owner, m._id, "Meeting cancelled");
    await this.s.meetings.updateOne({ _id: m._id }, { $set: { status: "cancelled" }, $inc: { icsSequence: 1 } }).exec();
    if (m.fockisMeetingId) {
      try {
        await this.fockisMeetings.cancel(String(m.fockisMeetingId), owner);
        ops.push({ op: "fockis_meeting", status: "done", detail: "Online meeting cancelled (link disabled)" });
      } catch (e) {
        ops.push({ op: "fockis_meeting", status: "failed", detail: `Online meeting not cancelled: ${(e as Error).message}` });
      }
    }
    if (b.notify !== false) {
      const fresh = (await this.s.meetings.findById(m._id).lean().exec()) as Lean;
      await this.confirmationEmails(actor, owner, fresh, null, ops, { category: "cancellation", force: true });
    }
    // The original meeting record is never deleted; its follow-up state is reopened.
    if (m.parentMeetingId) await this.s.meetings.updateOne({ _id: m.parentMeetingId, owner: oid(owner) }, { $set: { followUp: "later", nextMeetingId: null } }).exec();
    await this.s.meetings.updateOne({ _id: m._id }, { $push: { ops: { $each: ops.map((o) => ({ ...o, at: new Date() })) } } }).exec();
    await this.s.log(owner, "meeting", m._id, "cancelled", str(b.reason, 200));
    return this.detail(owner, id);
  }

  /* ================================================================== reads */

  async list(owner: string, q: Lean) {
    const o = oid(owner);
    const now = new Date();
    const filter: Lean = { owner: o, archived: q.filter === "archived" };
    switch (q.filter) {
      case "upcoming":
        Object.assign(filter, { status: "scheduled", startsAt: { $gte: now } });
        break;
      case "completed":
        filter.status = "completed";
        break;
      case "pending_follow_up":
        Object.assign(filter, { followUp: { $in: ["waiting", "later"] }, status: { $ne: "cancelled" } });
        break;
      case "no_follow_up":
        filter.followUp = "no";
        break;
      case "online":
        filter.method = { $in: ["fockis_meeting", "external_online"] };
        break;
      case "in_person":
        filter.method = "in_person";
        break;
      case "phone":
        filter.method = "phone";
        break;
      case "cancelled":
        filter.status = "cancelled";
        break;
    }
    const term = str(q.q, 80);
    if (term) {
      const rx = new RegExp(esc(term), "i");
      filter.$or = [{ title: rx }, { "participants.name": rx }, { reasonLabel: rx }, { outcomeLabel: rx }];
    }
    if (q.contactId) filter["participants.contactId"] = oidOrNull(q.contactId);
    const page = Math.max(1, Number(q.page) || 1);
    const [items, total] = await Promise.all([this.s.meetings.find(filter).sort({ startsAt: q.filter === "upcoming" ? 1 : -1 }).skip((page - 1) * 25).limit(25).lean().exec(), this.s.meetings.countDocuments(filter).exec()]);
    const ids = (items as Lean[]).map((m) => m._id);
    const emails = ids.length ? ((await this.s.emails.aggregate([{ $match: { owner: o, meetingId: { $in: ids } } }, { $group: { _id: { m: "$meetingId", s: "$status" }, n: { $sum: 1 } } }]).exec()) as Lean[]) : [];
    return {
      items: (items as Lean[]).map((m) => {
        const mine = emails.filter((e) => String(e._id.m) === String(m._id));
        const state = mine.some((e) => ["failed", "bounced"].includes(e._id.s)) ? "failed" : mine.some((e) => ["scheduled", "processing"].includes(e._id.s)) ? "scheduled" : mine.some((e) => ["sent", "delivered"].includes(e._id.s)) ? "sent" : "none";
        return { ...meetingRow(m), emailStatus: state };
      }),
      total,
      page,
      pages: Math.max(1, Math.ceil(total / 25)),
    };
  }

  async detail(owner: string, id: string) {
    const m = await this.s.getOwned(this.s.meetings, owner, id, "Meeting");
    const o = oid(owner);
    const related = [m._id, ...(m.nextMeetingId ? [m.nextMeetingId] : [])];
    const [next, parent, contacts, emails, reminders, tasks, notes, activity] = await Promise.all([
      m.nextMeetingId ? this.s.meetings.findOne({ _id: m.nextMeetingId, owner: o }).lean().exec() : null,
      m.parentMeetingId ? this.s.meetings.findOne({ _id: m.parentMeetingId, owner: o }).select("title startsAt").lean().exec() : null,
      this.s.contacts.find({ owner: o, _id: { $in: (m.participants ?? []).map((p: Lean) => p.contactId).filter(Boolean) } }).lean().exec(),
      this.s.emails.find({ owner: o, meetingId: { $in: related } }).sort({ sendAt: 1 }).select("-html -text -ics").lean().exec(),
      this.s.reminders.find({ owner: o, meetingId: { $in: related } }).sort({ fireAt: 1 }).lean().exec(),
      this.s.tasks.find({ owner: o, meetingId: m._id }).lean().exec(),
      this.s.notes.find({ owner: o, meetingId: m._id }).lean().exec(),
      this.s.activity.find({ owner: o, entityId: { $in: related } }).sort({ createdAt: -1 }).limit(50).lean().exec(),
    ]);
    const n = next as Lean | null;
    const seats = new Map<string, unknown>();
    for (const x of [m, n]) if (x?.fockisMeetingId) seats.set(String(x._id), await this.onlineSeats(owner, String(x.fockisMeetingId)));
    const out = (x: Lean) => ({
      ...meetingRow(x),
      location: x.location,
      phoneInstructions: x.phoneInstructions,
      externalLink: x.externalLink,
      reasonKey: x.reason,
      outcomeKey: x.outcome,
      notes: x.notes,
      agreements: x.agreements,
      decisions: x.decisions,
      observations: x.observations,
      summary: x.summary,
      actions: (x.actions ?? []).map((a: Lean) => ({ ...a, dueAt: iso(a.dueAt), taskId: a.taskId ? String(a.taskId) : null })),
      participantList: (x.participants ?? []).map((p: Lean) => ({ ...p, contactId: p.contactId ? String(p.contactId) : null })),
      fockisMeetingId: x.fockisMeetingId ? String(x.fockisMeetingId) : null,
      joinLink: x.status === "scheduled" ? toPublicLink(x.joinLink) || null : null,
      capacity: seats.get(String(x._id)) ?? null,
      ops: (x.ops ?? []).map((op: Lean) => ({ ...op, at: iso(op.at) })),
      automation: { thankYou: { send: bool(x.automation?.thankYou?.send), when: x.automation?.thankYou?.when ?? null }, confirmation: bool(x.automation?.followUp?.confirmation?.send) },
      createdAt: iso(x.createdAt),
      updatedAt: iso(x.updatedAt),
    });
    return {
      meeting: out(m),
      nextMeeting: n ? out(n) : null,
      parent: parent ? { id: String((parent as Lean)._id), title: (parent as Lean).title, startsAt: iso((parent as Lean).startsAt) } : null,
      contacts: (contacts as Lean[]).map(contactOut),
      emails: (emails as Lean[]).map(emailRow),
      reminders: (reminders as Lean[]).map(reminderOut),
      tasks: (tasks as Lean[]).map(taskOut),
      notes: (notes as Lean[]).map(noteOut),
      activity: (activity as Lean[]).map((a) => ({ action: a.action, detail: a.detail, at: iso(a.createdAt) })),
    };
  }

  /** Saved capacity of the linked Fockis Meeting (the only place it is stored). */
  private async onlineSeats(owner: string, fockisMeetingId: string) {
    try {
      const fm = (await this.fockisMeetings.getById(fockisMeetingId, owner)) as Lean;
      return fm?.capacity ?? seatSummary(fm?.maxParticipants, 0);
    } catch {
      return null;
    }
  }

  async exportMeetings(owner: string) {
    const rows = (await this.s.meetings.find({ owner: oid(owner) }).sort({ startsAt: -1 }).limit(5000).lean().exec()) as Lean[];
    return rows.map((m) => ({ title: m.title, kind: m.kind, status: m.status, startsAt: iso(m.startsAt), durationMin: m.durationMin, timezone: m.timezone, method: m.method, location: m.location, reason: m.reasonLabel, outcome: m.outcomeLabel, participants: (m.participants ?? []).map((p: Lean) => ({ name: p.name, email: p.email, phone: p.phone })), notes: m.notes, agreements: m.agreements, decisions: m.decisions, summary: m.summary, actions: (m.actions ?? []).map((a: Lean) => a.label), followUp: m.followUp }));
  }
}

function blankValue(v: unknown): boolean {
  return v === undefined || v === null || v === "";
}
