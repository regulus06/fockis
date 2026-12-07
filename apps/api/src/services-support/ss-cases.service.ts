/**
 * Cases of the official Fockis Services & Support Center: validation of the
 * four forms, creation (public, signed-in customers, or staff on behalf of a
 * customer), private files, the customer view (no internal notes, no private
 * reasons, no staff-only files) and the conversation.
 */

import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { randomUUID } from "crypto";
import { Types } from "mongoose";

import { SupportAttachmentsService, type UploadedSupportFile } from "../support/services/support-attachments.service";
import { ATTACHMENT_MAX_BYTES, ATTACHMENT_TYPES } from "../support/support.constants";
import { CloudStorageService } from "../uploads/cloud-storage.service";
import {
  CONSENT_KEYS,
  CONSENT_TEXT,
  CONSENT_VERSION,
  AWAITING_CUSTOMER,
  CASE_KINDS,
  CONSULTATION_METHODS,
  CONTACT_METHODS,
  DEMO_CATEGORIES,
  DEMO_CONSULTATION_TYPE,
  CUSTOMER_TYPES,
  FINAL_STATUSES,
  INITIAL_STATUS,
  LANGUAGES,
  MAX_FILES_PER_UPLOAD,
  PRIORITIES,
  SOURCES,
  SS,
  STATUS_LABEL,
  SUPPORT_SCOPE,
  ALL_TICKET_CATEGORIES,
  SECURITY_CATEGORIES,
  TICKET_CATEGORIES,
  TICKET_PLATFORMS,
  type CaseKind,
} from "./ss.constants";
import { SS_MODELS, oid, type Lean } from "./ss.schemas";
import { ASSIST_TYPE_LABEL, cleanRemoteAssist, remoteEligibility } from "./ss-remote.service";
import { SsStore, fullName, sha } from "./ss.store";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Word documents accepted from staff (in addition to the Help & Support types). */
export const OFFICE_TYPES: Record<string, string> = {
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
  "application/msword": ".doc",
};
function sniffOffice(buffer: Buffer, mime: string): boolean {
  if (mime === "application/msword") return buffer[0] === 0xd0 && buffer[1] === 0xcf && buffer[2] === 0x11 && buffer[3] === 0xe0;
  return buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04 && buffer.includes("word/");
}

/**
 * Removes credentials from text before it is stored or shown: passwords,
 * bearer / JWT tokens, API keys, one-time codes, cookies and card numbers.
 */
export function redactSecrets(v: unknown): string {
  return String(v ?? "")
    .replace(/\bBearer\s+[A-Za-z0-9._~+\/-]+=*/gi, "Bearer [removed]")
    .replace(/\b(password|passwd|pwd|secret|api[_-]?key|access[_-]?key|client[_-]?secret|mfa|otp|totp|pin|token|refresh[_-]?token|session(?:id)?|cookie|authorization)\b(\s*["']?\s*[:=]\s*)(?!\[|Bearer\b)("[^"]*"|'[^']*'|[^\s,;&]+)/gi, (_m, k, sep, v: string) => `${k}${sep}${/^["']/.test(v) ? `${v[0]}[removed]${v[0]}` : "[removed]"}`)
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, "[token removed]")
    .replace(/\b(?:\d[ -]?){13,19}\b/g, (m) => (luhn(m.replace(/\D/g, "")) ? "[card number removed]" : m))
    .replace(/\b[A-Fa-f0-9]{40,}\b/g, "[secret removed]");
}
function luhn(d: string) {
  if (d.length < 13 || d.length > 19) return false;
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let n = Number(d[d.length - 1 - i]);
    if (i % 2) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  }
  return sum % 10 === 0;
}

/** A subject safe for shared screens and team alerts: no emails, phone numbers, links or long digit runs. */
export function safeSubject(v: unknown, max = 90): string {
  return String(v ?? "")
    .replace(/[^\s@]+@[^\s@]+/g, "[email]")
    .replace(/https?:\/\/\S+/gi, "[link]")
    .replace(/\+?\d[\d\s().-]{6,}\d/g, "[number]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}
export const str = (v: unknown, max: number, d = ""): string => (typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, max) : d);
const pick = <T extends readonly string[]>(v: unknown, list: T, d: T[number]): T[number] => ((list as readonly string[]).includes(String(v)) ? (String(v) as T[number]) : d);
const ymd = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");

/** Never store tokens, passwords or query secrets from a reported page address. */
export function sanitizeUrl(v: unknown): string {
  const s = str(v, 500);
  if (!s) return "";
  try {
    const u = new URL(s, "https://fockis.invalid");
    if (!/^https?:$/.test(u.protocol)) return "";
    for (const k of [...u.searchParams.keys()]) if (/token|key|secret|password|code|session|auth|sig/i.test(k)) u.searchParams.set(k, "[removed]");
    u.hash = "";
    return (u.origin === "https://fockis.invalid" ? u.pathname + u.search : u.toString()).slice(0, 500);
  } catch {
    return "";
  }
}

/**
 * The consent record: the exact wording of every box, whether it was checked,
 * the version and how it was given. Customers must check the four required
 * boxes themselves (never pre-checked); marketing stays optional and separate.
 */
export function consentRecord(b: Lean, who: { staff?: boolean; userId?: string | null }) {
  const raw = b?.consents && typeof b.consents === "object" ? (b.consents as Lean) : null;
  const yes = (v: unknown) => v === true || v === "true";
  if (!raw) {
    // Staff registrations record the customer's contact permission only (their own authorization flow comes later).
    if (!who.staff) throw new BadRequestException("Please check each required consent box.");
    const contact = yes(b?.consent);
    return { contact, at: contact ? new Date() : null, version: "", items: [], marketing: false, method: contact ? "staff_recorded" : "", recordedById: oid(who.userId), verifiedContact: "" };
  }
  const items = CONSENT_KEYS.map((key) => ({ key, text: CONSENT_TEXT[key], accepted: yes(raw[key]) }));
  if (!who.staff && items.some((i) => !i.accepted)) throw new BadRequestException("Please check each required consent box.");
  const any = items.some((i) => i.accepted);
  return {
    contact: yes(raw.contact),
    at: any ? new Date() : null,
    version: CONSENT_VERSION,
    items,
    marketing: yes(raw.marketing),
    method: who.staff ? "staff_recorded" : "online_form",
    recordedById: who.staff ? oid(who.userId) : null,
    verifiedContact: "",
  };
}

export interface Who {
  userId: string | null;
  staff?: boolean;
  ip?: string | null;
}

@Injectable()
export class SsCasesService {
  constructor(
    readonly s: SsStore,
    private readonly storage: CloudStorageService,
    private readonly files: SupportAttachmentsService,
  ) {}

  /* ================================================================ input */

  private contact(b: Lean, mode: "public" | "staff" | "draft") {
    const c = {
      firstName: str(b?.firstName, 80),
      lastName: str(b?.lastName, 80),
      email: str(b?.email, 200).toLowerCase(),
      phone: str(b?.phone, 40),
      whatsapp: str(b?.whatsapp, 40),
      language: pick(b?.language, LANGUAGES, "en"),
      contactMethod: pick(b?.contactMethod, CONTACT_METHODS, "email"),
      contactTime: str(b?.contactTime, 80),
    };
    if (c.email && !EMAIL.test(c.email)) throw new BadRequestException("Enter a valid email address.");
    if (mode === "public") {
      if (!c.firstName) throw new BadRequestException("Enter your first name.");
      if (!c.email) throw new BadRequestException("Enter your email address.");
    } else if (mode === "staff") {
      // Registered during a visit or a call: an email or a phone number is enough.
      if (!c.firstName && !c.lastName) throw new BadRequestException("Enter the customer's name.");
      if (!c.email && !c.phone && !c.whatsapp) throw new BadRequestException("Enter an email address or a phone number.");
    }
    return c;
  }

  private entity(b: Lean) {
    return {
      customerType: pick(b?.customerType, CUSTOMER_TYPES, "individual"),
      name: str(b?.name, 160),
      category: str(b?.category, 80),
      representative: str(b?.representative, 120),
      position: str(b?.position, 80),
      fockisPage: str(b?.fockisPage, 300),
      website: str(b?.website, 300),
      social: (Array.isArray(b?.social) ? b.social : String(b?.social ?? "").split(/[\s,]+/)).map((x: unknown) => str(x, 300)).filter(Boolean).slice(0, 8),
      street: str(b?.street, 200),
      city: str(b?.city, 100),
      region: str(b?.region, 100),
      postalCode: str(b?.postalCode, 20),
      country: str(b?.country, 80),
    };
  }

  /** Published services by id (unknown or archived ids are refused). */
  private async servicesFor(ids: unknown): Promise<Lean[]> {
    const list = (Array.isArray(ids) ? ids : []).map(oid).filter(Boolean) as Types.ObjectId[];
    if (!list.length) return [];
    const rows = (await this.s.services.find({ _id: { $in: list.slice(0, 10) }, status: "published" }).select("name slug available categoryId pricing").lean().exec()) as Lean[];
    if (rows.length !== Math.min(list.length, 10)) throw new BadRequestException("One of the selected services is not available.");
    return rows;
  }

  /** Builds a validated case document from a form (public or staff). */
  async build(kind: CaseKind, b: Lean, who: Who): Promise<Lean> {
    if (!(CASE_KINDS as readonly string[]).includes(kind)) throw new BadRequestException("Unknown form.");
    const contact = this.contact(b?.contact ?? b, !who.staff ? "public" : b?.status === "draft" || (kind === "ticket" && (b?.internal === true || b?.contactOptional === true)) ? "draft" : "staff");
    const doc: Lean = { kind, contact, entity: this.entity(b?.entity ?? b), supportScope: SUPPORT_SCOPE };
    // Staff drafts may be incomplete; submission validates everything.
    const staffDraft = Boolean(who.staff && b?.status === "draft");
    if (kind === "service_request") {
      const svcs = await this.servicesFor(b?.serviceIds);
      doc.serviceIds = svcs.map((x) => x._id);
      doc.serviceNames = svcs.map((x) => x.name);
      // The service and price as the customer saw them (the catalog may change later).
      if (svcs.length) {
        const cats = this.s.categories ? ((await this.s.categories.find({ _id: { $in: svcs.map((x) => x.categoryId).filter(Boolean) } }).select("name").lean().exec()) as Lean[]) : [];
        const catName = new Map(cats.map((c) => [String(c._id), c.name]));
        doc.serviceSnapshot = svcs.map((x) => ({ id: String(x._id), slug: x.slug ?? "", name: x.name, category: x.categoryId ? catName.get(String(x.categoryId)) ?? "" : "", pricing: x.pricing ?? null, at: new Date().toISOString() }));
      }
      // "Need a Custom Service?": a request for something not in the catalog.
      if (b?.custom === true || b?.custom === "true") doc.customService = str(b?.customService ?? b?.title, 200) || "Custom service";
      // Remote assistance request: signed-in adults only. It records the
      // request and the customer's acknowledgment; access is never granted here.
      if (b?.remoteAssist === true || b?.remoteAssist === "true") {
        if (who.staff) throw new BadRequestException("Remote assistance requests are submitted by the customer.");
        const User = this.s.model("User");
        const uid = oid(who.userId);
        const user = User && uid ? ((await User.findById(uid).select("birthDate countryCode").lean().exec()) as Lean | null) : null;
        const elig = remoteEligibility(user);
        if (!elig.eligible) {
          throw new ForbiddenException(
            elig.reason === "sign_in"
              ? "Sign in to request remote assistance."
              : elig.reason === "date_of_birth_needed"
                ? "Add your date of birth in Settings → Age Assurance to request remote assistance."
                : "Remote assistance is only available for adult accounts right now.",
          );
        }
        const Dev = this.s.model(SS_MODELS.remoteDevice);
        const devId = oid(b?.deviceId);
        const device = devId && Dev ? ((await Dev.findOne({ _id: devId, userId: uid, removedAt: null }).lean().exec()) as Lean | null) : null;
        if (devId && !device) throw new BadRequestException("That device was not found.");
        doc.remoteAssist = cleanRemoteAssist(b, device);
        if (!str(b?.title, 160)) b = { ...b, title: `Remote assistance: ${ASSIST_TYPE_LABEL[doc.remoteAssist.assistTypes[0]]}` };
        doc.customerUrgency = doc.remoteAssist.urgency;
        doc.priority = doc.remoteAssist.urgency === "urgent" ? "high" : doc.remoteAssist.urgency;
      }
      doc.title = str(b?.title, 160) || doc.serviceNames.join(", ");
      doc.description = str(b?.description, 5000);
      doc.objectives = str(b?.objectives, 3000);
      doc.problems = str(b?.problems, 3000);
      doc.requirements = str(b?.requirements, 3000);
      doc.expectedDate = ymd(b?.expectedDate);
      doc.budget = str(b?.budget, 80);
      if (!who.staff || b?.status !== "draft") {
        if (!svcs.length && !doc.title) throw new BadRequestException("Choose at least one service.");
        if (doc.description.length < 10) throw new BadRequestException("Describe the work you need (at least a sentence).");
      }
    } else if (kind === "ticket") {
      doc.title = str(b?.subject ?? b?.title, 160);
      doc.description = str(b?.description, 5000);
      doc.ticket = {
        platform: pick(b?.platform, TICKET_PLATFORMS, "other"),
        category: who.staff ? pick(b?.category, ALL_TICKET_CATEGORIES, "other") : pick(b?.category, TICKET_CATEGORIES, "other"),
        pageUrl: sanitizeUrl(b?.pageUrl),
        steps: str(b?.steps, 3000),
        expected: str(b?.expected, 2000),
        actual: str(b?.actual, 2000),
        startedOn: ymd(b?.startedOn),
        errorMessage: str(b?.errorMessage, 2000),
        diagnostics: this.diagnostics(b?.diagnostics),
      };
      doc.customerUrgency = pick(b?.urgency, PRIORITIES, "normal");
      doc.priority = doc.customerUrgency === "urgent" ? "high" : doc.customerUrgency;
      // The affected page is stored for reference only; it grants nothing to that entity.
      const eType = pick(b?.affectedEntityType, ["", "organization", "business", "school", "store", "employer", "user"] as const, "");
      const eId = oid(b?.affectedEntityId);
      doc.affectedEntityType = eId ? eType : "";
      doc.affectedEntityId = eId && eType ? eId : null;
      if (!staffDraft && doc.title.length < 4) throw new BadRequestException("Enter a short subject for the ticket.");
      if (!staffDraft && doc.description.length < 10) throw new BadRequestException("Describe the problem (at least a sentence).");
    } else if (kind === "consultation") {
      // "Request a Demonstration" (Organizations Showcase): an organization name and one of the 13 categories are required.
      const demo = b?.consultationType === "organization_demo";
      if (demo) {
        if (!doc.entity.name) throw new BadRequestException("Enter the name of your organization.");
        if (!(DEMO_CATEGORIES as readonly string[]).includes(doc.entity.category)) throw new BadRequestException("Choose your organization category.");
        doc.entity.customerType = "organization";
      }
      doc.title = str(b?.title, 160) || (demo ? `Organization demonstration — ${doc.entity.name}`.slice(0, 160) : "Consultation");
      doc.description = str(b?.description, 5000);
      doc.consultation = {
        type: demo ? DEMO_CONSULTATION_TYPE : str(b?.consultationType, 80) || "General",
        preferredDate: ymd(b?.preferredDate),
        preferredTime: /^([01]\d|2[0-3]):[0-5]\d$/.test(String(b?.preferredTime ?? "")) ? b.preferredTime : "",
        timeZone: str(b?.timeZone, 60),
        method: pick(b?.method, CONSULTATION_METHODS, "online"),
        startsAt: null,
        durationMinutes: 30,
        meetingLink: "",
        location: "",
      };
      if (!doc.consultation.preferredDate || !doc.consultation.preferredTime) throw new BadRequestException("Choose a preferred date and time.");
      if (doc.consultation.preferredDate < new Date().toISOString().slice(0, 10)) throw new BadRequestException("Choose a date in the future.");
      if (doc.description.length < 5) throw new BadRequestException("Tell us briefly what you would like to discuss.");
    } else {
      doc.title = str(b?.subject ?? b?.title, 160);
      doc.description = str(b?.message ?? b?.description, 5000);
      if (doc.title.length < 2) throw new BadRequestException("Enter a subject.");
      if (doc.description.length < 5) throw new BadRequestException("Write your message.");
    }
    doc.consent = consentRecord(b, who);
    return doc;
  }

  private diagnostics(d: unknown) {
    if (!d || typeof d !== "object") return null;
    const x = d as Lean;
    // Only these fields are ever kept — never cookies, tokens or page contents.
    return {
      module: str(x.module, 80),
      appVersion: str(x.appVersion, 40),
      browser: str(x.browser, 120),
      os: str(x.os, 80),
      device: str(x.device, 40),
      screen: str(x.screen, 20),
      language: str(x.language, 20),
      pageUrl: sanitizeUrl(x.pageUrl),
    };
  }

  /* ============================================================== create */

  /**
   * Saves a case. The same submission sent twice within 10 minutes returns
   * the first one (no second record, no second email).
   */
  async create(kind: CaseKind, b: Lean, who: Who, files: UploadedSupportFile[] = [], extraIn: Lean = {}): Promise<{ c: Lean; duplicate: boolean }> {
    // The administrative forms run their own notifications after submission.
    const { __skipAnnounce: skipAnnounce, ...extra } = extraIn;
    const doc = await this.build(kind, b, who);
    const draft = who.staff && b?.status === "draft";
    const bucket = Math.floor(Date.now() / 600000);
    const dedupeKey = extra.dedupeKey !== undefined ? extra.dedupeKey : draft ? null : `${kind}:${sha([doc.contact.email, doc.title, String(doc.description).slice(0, 300)].join("|"))}:${bucket}`;
    if (dedupeKey) {
      const existing = (await this.s.cases.findOne({ dedupeKey }).lean().exec()) as Lean | null;
      if (existing) return { c: existing, duplicate: true };
    }
    if (files.length > MAX_FILES_PER_UPLOAD) throw new BadRequestException(`Attach up to ${MAX_FILES_PER_UPLOAD} files.`);
    const _id = new Types.ObjectId();
    const attachments = await this.upload(String(_id), files, who.staff ? "staff" : "customer", true);
    const now = new Date();
    const reference = await this.s.nextReference(kind);
    const status = draft ? "draft" : INITIAL_STATUS[kind];
    const source = who.staff ? pick(b?.source, SOURCES, "admin_registration") : pick(b?.source, ["public_website", "fockis_app"] as const, "public_website");
    const record = {
      _id,
      ...doc,
      reference,
      status,
      source,
      requesterUserId: who.staff ? oid(b?.requesterUserId) : oid(who.userId),
      submittedById: who.staff ? oid(who.userId) : null,
      attachments,
      messages: [],
      notes: [],
      history: [{ from: "", to: status, byId: oid(who.userId), byName: "", publicNote: "", privateReason: "", at: now }],
      lastActivityAt: now,
      staffUnread: !who.staff,
      customerUnread: false,
      dedupeKey,
      formVersion: 1,
      submittedAt: draft ? null : now,
      ack: { at: null, byId: null, byName: "" },
      escalation: { level: 0, lastAt: null, overdue: false },
      ...extra,
    };
    try {
      await this.s.cases.create(record);
    } catch (e: any) {
      if (e?.code === 11000 && dedupeKey) {
        const existing = (await this.s.cases.findOne({ dedupeKey }).lean().exec()) as Lean;
        return { c: existing, duplicate: true };
      }
      throw e;
    }
    const c = (await this.s.cases.findById(_id).lean().exec()) as Lean;
    if (!draft && !skipAnnounce) await this.announce(c, who);
    return { c, duplicate: false };
  }

  /** Confirmation email + notifications after a case is really saved. */
  async announce(c: Lean, who: Who) {
    if (c.contact?.email && (!who.staff || c.consent?.contact)) await this.s.sendConfirmation(c);
    const label = c.kind === "service_request" ? "Service request" : c.kind === "ticket" ? "Support ticket" : c.kind === "consultation" ? "Consultation request" : "Contact inquiry";
    if (c.requesterUserId) {
      await this.s.notify([c.requesterUserId], {
        title: `${label} received`,
        message:
          c.kind === "service_request"
            ? "Your service request has been successfully submitted. A member of the Fockis team will contact you very soon."
            : `We received ${c.reference}. A member of the Fockis team will get back to you.`,
        link: `/support/my-requests/${String(c._id)}`,
        entityId: String(c._id),
      });
    }
    if (!who.staff) {
      const urgent = c.kind === "ticket" && (c.customerUrgency === "urgent" || SECURITY_CATEGORIES.has(c.ticket?.category));
      // Team alert without customer details (the case page shows them to authorized staff).
      await this.s.alertTeam(c, { title: urgent ? `Urgent ticket ${c.reference}` : `New ${label.toLowerCase()} ${c.reference}`, message: safeSubject(c.title), priority: urgent ? "critical" : "medium", type: `services_support.new_${c.kind}` });
      await this.s.broadcast("new");
    }
  }

  /* =============================================================== files */

  async upload(caseId: string, files: UploadedSupportFile[], by: "customer" | "staff", visible: boolean) {
    const out: Lean[] = [];
    for (const original of files) {
      let f = original;
      if (!f?.buffer?.length) continue;
      if (by === "staff" && OFFICE_TYPES[f.mimetype]) {
        // Word documents from staff: checked by content, stored privately like every other file.
        if (f.size > ATTACHMENT_MAX_BYTES) throw new BadRequestException("Files can be up to 25 MB each.");
        if (!sniffOffice(f.buffer, f.mimetype)) throw new BadRequestException("That file's contents don't match its type.");
        const ext = OFFICE_TYPES[f.mimetype];
        const key = `support/staff/ss-${caseId}/${randomUUID()}${ext}`;
        await this.storage.uploadBuffer(f.buffer, key, f.mimetype);
        const base = String(f.originalname ?? "document").replace(/[^\w.\- ()]/g, "_").slice(0, 150) || "document";
        out.push({ key, name: base.toLowerCase().endsWith(ext) ? base : `${base}${ext}`, mimeType: f.mimetype, size: f.size, visibleToCustomer: visible, uploadedBy: by, createdAt: new Date() });
        continue;
      }
      // Technical logs are cleaned of passwords, tokens and secrets before they are stored.
      if (f.mimetype === "text/plain") {
        const clean = Buffer.from(redactSecrets(f.buffer.toString("utf8")), "utf8");
        f = { ...f, buffer: clean, size: clean.length };
      }
      if (!ATTACHMENT_TYPES[f.mimetype]) throw new BadRequestException("Attach images (PNG, JPG, GIF, WebP), videos (MP4, WebM, MOV), PDFs or text files.");
      if (f.size > ATTACHMENT_MAX_BYTES) throw new BadRequestException("Files can be up to 25 MB each.");
      // Same checks as Help & Support (type sniffing), private storage under this case only.
      const stored = await this.files.upload(`ss-${caseId}-${randomUUID().slice(0, 8)}`, f, by === "staff");
      out.push({ ...stored, visibleToCustomer: visible, uploadedBy: by, createdAt: new Date() });
    }
    return out;
  }

  /** Deletes stored files that were removed from a draft (private storage only). */
  async removeStored(list: Lean[]) {
    for (const a of list ?? []) {
      const key = String(a?.key ?? "");
      if (!key.startsWith("support/") || key.includes("..")) continue;
      try {
        await this.storage.deleteObject(key);
      } catch {
        /* a file that cannot be deleted now stays private and unreferenced */
      }
    }
  }

  async fileLink(c: Lean, key: string, staff: boolean) {
    const all = [...(c.attachments ?? []), ...(c.messages ?? []).flatMap((m: Lean) => m.attachments ?? [])];
    const allowed = staff ? all : all.filter((a: Lean) => a.visibleToCustomer !== false);
    return this.files.link(allowed, String(key ?? ""));
  }

  /* ======================================================= customer view */

  /** What a customer may see. Notes, private reasons and staff-only files are removed here. */
  customerView(c: Lean, names: Map<string, string> = new Map()) {
    return {
      id: String(c._id),
      reference: c.reference,
      provider: "Official Fockis Support (Fockis LLC)",
      kind: c.kind,
      status: c.status,
      statusLabel: STATUS_LABEL[c.status] ?? c.status,
      title: c.title,
      description: c.description,
      services: c.serviceNames ?? [],
      createdAt: c.createdAt,
      lastActivityAt: c.lastActivityAt,
      awaitingCustomer: AWAITING_CUSTOMER.has(c.status),
      final: FINAL_STATUSES.has(c.status),
      canReopen: c.kind === "ticket" && ["resolved", "closed"].includes(c.status) && Date.now() - new Date(c.resolvedAt ?? c.closedAt ?? c.updatedAt).getTime() < 30 * 86400000,
      canCancel: c.kind !== "ticket" && !FINAL_STATUSES.has(c.status) && !["in_progress"].includes(c.status),
      canConfirm: c.kind === "ticket" && c.status === "resolved",
      feedback: c.feedback?.at ? { rating: c.feedback.rating, comment: c.feedback.comment } : null,
      consultation: c.kind === "consultation" ? { ...c.consultation } : null,
      ticket: c.kind === "ticket" ? { platform: c.ticket?.platform, category: c.ticket?.category, pageUrl: c.ticket?.pageUrl } : null,
      attachments: (c.attachments ?? []).filter((a: Lean) => a.visibleToCustomer !== false).map(fileOut),
      messages: (c.messages ?? []).map((m: Lean) => ({
        id: String(m._id),
        author: m.author,
        name: m.author === "agent" ? m.authorName || names.get(String(m.authorId)) || "Fockis Support" : m.author === "system" ? "Fockis" : fullName(c.contact) || "You",
        body: m.body,
        createdAt: m.createdAt,
        attachments: (m.attachments ?? []).filter((a: Lean) => a.visibleToCustomer !== false).map(fileOut),
      })),
      history: (c.history ?? []).filter((h: Lean) => h.to && h.to !== "draft").map((h: Lean) => ({ status: h.to, label: STATUS_LABEL[h.to] ?? h.to, note: h.publicNote || "", at: h.at })),
      unread: Boolean(c.customerUnread),
    };
  }

  /* ======================================================= conversation */

  async customerReply(c: Lean, body: string, files: UploadedSupportFile[], who: Who) {
    const text = str(body, 5000);
    if (!text && !files.length) throw new BadRequestException("Write a message or attach a file.");
    if (["cancelled", "closed"].includes(c.status)) throw new BadRequestException("This request is closed. Submit a new one, or reopen a resolved ticket.");
    if ((c.messages ?? []).length >= 300) throw new BadRequestException("This conversation is too long. Submit a new request.");
    const attachments = await this.upload(String(c._id), files.slice(0, MAX_FILES_PER_UPLOAD), "customer", true);
    const now = new Date();
    const set: Lean = { lastActivityAt: now, staffUnread: true };
    let history: Lean | null = null;
    // A reply to "awaiting customer" puts the case back in the team's hands.
    const next = c.status === "awaiting_customer" ? "in_progress" : c.status === "awaiting_information" ? "under_review" : null;
    if (next) {
      set.status = next;
      history = { from: c.status, to: next, byId: oid(who.userId), byName: "Customer", publicNote: "", privateReason: "Customer replied", at: now };
    }
    await this.s.cases.updateOne({ _id: c._id }, { $push: { messages: { author: "customer", authorId: oid(who.userId), body: text, attachments, createdAt: now }, ...(history ? { history } : {}) }, $set: set }).exec();
    await this.s.notifyStaff(c, `Customer reply on ${c.reference}`, text.slice(0, 160) || "New file attached.", SS.VIEW);
  }

  /** Cancel (requests), confirm resolution, reopen (tickets), feedback. */
  async customerAction(c: Lean, action: string, b: Lean, who: Who) {
    const now = new Date();
    const move = async (to: string, note = "") => {
      await this.s.cases
        .updateOne(
          { _id: c._id, status: c.status },
          {
            $set: { status: to, lastActivityAt: now, staffUnread: true, ...(to === "closed" ? { closedAt: now } : {}), ...(to === "reopened" ? { resolvedAt: null, closedAt: null } : {}) },
            $push: { history: { from: c.status, to, byId: oid(who.userId), byName: "Customer", publicNote: note, privateReason: "", at: now } },
          },
        )
        .exec();
      await this.s.notifyStaff(c, `${c.reference}: ${STATUS_LABEL[to]}`, `The customer changed the request to ${STATUS_LABEL[to]}.${note ? ` ${note}` : ""}`);
    };
    const view = this.customerView(c);
    if (action === "cancel") {
      if (!view.canCancel) throw new BadRequestException("This request can no longer be cancelled here. Write to the team instead.");
      return move("cancelled", str(b?.reason, 300));
    }
    if (action === "confirm") {
      if (!view.canConfirm) throw new BadRequestException("Only a resolved ticket can be confirmed.");
      return move("closed", "The customer confirmed the problem is solved.");
    }
    if (action === "reopen") {
      if (!view.canReopen) throw new BadRequestException("This ticket cannot be reopened. Submit a new ticket.");
      const why = str(b?.reason, 1000);
      if (why.length < 5) throw new BadRequestException("Tell us what still does not work.");
      await move("reopened", "The problem continues after resolution.");
      await this.s.cases.updateOne({ _id: c._id }, { $push: { messages: { author: "customer", authorId: oid(who.userId), body: why, attachments: [], createdAt: now } } }).exec();
      return;
    }
    if (action === "feedback") {
      if (!FINAL_STATUSES.has(c.status)) throw new BadRequestException("You can rate the help once the request is finished.");
      const rating = Number(b?.rating);
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new BadRequestException("Choose a rating from 1 to 5.");
      await this.s.cases.updateOne({ _id: c._id }, { $set: { feedback: { rating, comment: str(b?.comment, 1000), at: now } } }).exec();
      return;
    }
    throw new BadRequestException("Unknown action.");
  }

  /* ================================================================ access */

  /** A signed-in customer's own case (by account), never by organization role. */
  async ownCase(id: string, userId: string | null): Promise<Lean> {
    const _id = oid(id);
    if (!_id || !userId) throw new NotFoundException("Request not found.");
    const c = (await this.s.cases.findOne({ _id, requesterUserId: new Types.ObjectId(userId), status: { $ne: "draft" } }).lean().exec()) as Lean | null;
    if (!c) throw new NotFoundException("Request not found.");
    return c;
  }

  async byTrackToken(payload: Lean | null): Promise<Lean> {
    if (!payload?.c) throw new ForbiddenException("This tracking link has expired. Verify your email again.");
    const c = (await this.s.cases.findOne({ _id: oid(payload.c), status: { $ne: "draft" } }).lean().exec()) as Lean | null;
    if (!c || sha(String(c.contact?.email ?? "")) !== payload.e) throw new ForbiddenException("This tracking link has expired. Verify your email again.");
    return c;
  }
}

export function fileOut(a: Lean) {
  return { key: a.key, name: a.name, mimeType: a.mimeType, size: a.size };
}
