/**
 * Official Fockis Services & Support Center — collections.
 *
 *   fockis_service_cases        service requests, support tickets, consultations, contact inquiries
 *   fockis_service_customers    private customer records (incl. field visits)
 *   fockis_service_catalog      professional services shown on the public page
 *   fockis_service_page         the public page (draft + published configuration)
 *   fockis_service_page_versions  published versions (restore)
 *   fockis_service_counters     reference number sequences
 *   fockis_service_email_log    confirmation emails (dedupe, retries, status)
 *   fockis_service_track_codes  one-time tracking verification codes (TTL)
 */

import { Schema, Types } from "mongoose";

import { CASE_KINDS, PRIORITIES, SERVICE_STATES, SUPPORT_SCOPE } from "./ss.constants";

const OID = Schema.Types.ObjectId;
export type Lean = Record<string, any>;

const Attachment = new Schema(
  {
    key: { type: String, required: true },
    name: { type: String, required: true },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true },
    /** Staff-only files (e.g. field-visit photos) are never shown to the customer. */
    visibleToCustomer: { type: Boolean, default: true },
    uploadedBy: { type: String, default: "customer" },
    createdAt: { type: Date, default: () => new Date() },
  },
  { _id: false },
);

const Contact = new Schema(
  {
    firstName: { type: String, default: "" },
    lastName: { type: String, default: "" },
    email: { type: String, default: "", lowercase: true, trim: true },
    phone: { type: String, default: "" },
    whatsapp: { type: String, default: "" },
    language: { type: String, default: "en" },
    contactMethod: { type: String, default: "email" },
    contactTime: { type: String, default: "" },
  },
  { _id: false },
);

const Entity = new Schema(
  {
    customerType: { type: String, default: "individual" },
    name: { type: String, default: "" },
    category: { type: String, default: "" },
    representative: { type: String, default: "" },
    position: { type: String, default: "" },
    fockisPage: { type: String, default: "" },
    website: { type: String, default: "" },
    social: { type: [String], default: [] },
    street: { type: String, default: "" },
    city: { type: String, default: "" },
    region: { type: String, default: "" },
    postalCode: { type: String, default: "" },
    country: { type: String, default: "" },
  },
  { _id: false },
);

const Message = new Schema(
  {
    author: { type: String, enum: ["customer", "agent", "system"], required: true },
    authorId: { type: OID, default: null },
    authorName: { type: String, default: "" },
    body: { type: String, default: "" },
    attachments: { type: [Attachment], default: [] },
    createdAt: { type: Date, default: () => new Date() },
  },
  { _id: true },
);

const Note = new Schema(
  {
    authorId: { type: OID, required: true },
    authorName: { type: String, default: "" },
    body: { type: String, required: true },
    createdAt: { type: Date, default: () => new Date() },
  },
  { _id: true },
);

const History = new Schema(
  {
    from: { type: String, default: "" },
    to: { type: String, default: "" },
    byId: { type: OID, default: null },
    byName: { type: String, default: "" },
    /** Shown to the customer. */
    publicNote: { type: String, default: "" },
    /** Staff only. */
    privateReason: { type: String, default: "" },
    at: { type: Date, default: () => new Date() },
  },
  { _id: false },
);

export const SsCaseSchema = new Schema(
  {
    supportScope: { type: String, default: SUPPORT_SCOPE, enum: [SUPPORT_SCOPE], index: true },
    kind: { type: String, enum: CASE_KINDS, required: true, index: true },
    reference: { type: String, required: true, unique: true },
    status: { type: String, required: true, index: true },
    priority: { type: String, enum: PRIORITIES, default: "normal", index: true },
    /** What the customer said (tickets). Staff set `priority`. */
    customerUrgency: { type: String, enum: PRIORITIES, default: "normal" },
    source: { type: String, default: "public_website", index: true },
    customerId: { type: OID, default: null, index: true },
    requesterUserId: { type: OID, default: null, index: true },
    submittedById: { type: OID, default: null },
    contact: { type: Contact, default: () => ({}) },
    entity: { type: Entity, default: () => ({}) },
    /** Affected Fockis entity (reference only — grants nothing). */
    affectedEntityType: { type: String, default: "" },
    affectedEntityId: { type: OID, default: null },
    serviceIds: { type: [OID], default: [] },
    serviceNames: { type: [String], default: [] },
    title: { type: String, default: "" },
    description: { type: String, default: "" },
    objectives: { type: String, default: "" },
    problems: { type: String, default: "" },
    requirements: { type: String, default: "" },
    expectedDate: { type: String, default: "" },
    budget: { type: String, default: "" },
    ticket: {
      platform: { type: String, default: "" },
      category: { type: String, default: "" },
      pageUrl: { type: String, default: "" },
      steps: { type: String, default: "" },
      expected: { type: String, default: "" },
      actual: { type: String, default: "" },
      startedOn: { type: String, default: "" },
      errorMessage: { type: String, default: "" },
      diagnostics: { type: Schema.Types.Mixed, default: null },
    },
    consultation: {
      type: { type: String, default: "" },
      preferredDate: { type: String, default: "" },
      preferredTime: { type: String, default: "" },
      timeZone: { type: String, default: "" },
      method: { type: String, default: "" },
      startsAt: { type: Date, default: null },
      durationMinutes: { type: Number, default: 30 },
      meetingLink: { type: String, default: "" },
      location: { type: String, default: "" },
    },
    attachments: { type: [Attachment], default: [] },
    messages: { type: [Message], default: [] },
    notes: { type: [Note], default: [] },
    history: { type: [History], default: [] },
    assignedTo: { type: OID, default: null, index: true },
    assignedAt: { type: Date, default: null },
    followUpAt: { type: Date, default: null, index: true },
    followUpNotifiedAt: { type: Date, default: null },
    consent: { contact: { type: Boolean, default: false }, at: { type: Date, default: null } },
    visit: { date: { type: String, default: "" }, location: { type: String, default: "" } },
    linkedCaseIds: { type: [OID], default: [] },
    resolution: { type: String, default: "" },
    feedback: { rating: { type: Number, default: null }, comment: { type: String, default: "" }, at: { type: Date, default: null } },
    lastActivityAt: { type: Date, default: () => new Date(), index: true },
    firstResponseAt: { type: Date, default: null },
    resolvedAt: { type: Date, default: null },
    closedAt: { type: Date, default: null },
    customerUnread: { type: Boolean, default: false },
    staffUnread: { type: Boolean, default: true },
    /** Same email + kind + title within 10 minutes = the same submission. */
    dedupeKey: { type: String, default: null },
    formVersion: { type: Number, default: 1 },
  },
  { timestamps: true, collection: "fockis_service_cases" },
);
SsCaseSchema.index({ kind: 1, status: 1, lastActivityAt: -1 });
SsCaseSchema.index({ "contact.email": 1, createdAt: -1 });
SsCaseSchema.index({ dedupeKey: 1 }, { unique: true, partialFilterExpression: { dedupeKey: { $type: "string" } } });

export const SsCustomerSchema = new Schema(
  {
    contact: { type: Contact, default: () => ({}) },
    entity: { type: Entity, default: () => ({}) },
    linkedUserId: { type: OID, default: null, index: true },
    linkedEntityType: { type: String, default: "" },
    linkedEntityId: { type: OID, default: null },
    source: { type: String, default: "admin_registration" },
    representativeId: { type: OID, default: null, index: true },
    followUpAt: { type: Date, default: null, index: true },
    consent: { contact: { type: Boolean, default: false }, at: { type: Date, default: null } },
    needs: { type: String, default: "" },
    serviceIds: { type: [OID], default: [] },
    visits: {
      type: [
        new Schema(
          { date: { type: String, default: "" }, location: { type: String, default: "" }, summary: { type: String, default: "" }, byId: { type: OID, default: null }, byName: { type: String, default: "" }, at: { type: Date, default: () => new Date() } },
          { _id: true },
        ),
      ],
      default: [],
    },
    files: { type: [Attachment], default: [] },
    notes: { type: [Note], default: [] },
    createdBy: { type: OID, default: null },
    mergedInto: { type: OID, default: null },
  },
  { timestamps: true, collection: "fockis_service_customers" },
);
SsCustomerSchema.index({ "contact.email": 1 });
SsCustomerSchema.index({ "entity.name": 1 });

export const SsServiceSchema = new Schema(
  {
    slug: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    icon: { type: String, default: "sparkles" },
    imageUrl: { type: String, default: "" },
    summary: { type: String, default: "" },
    description: { type: String, default: "" },
    status: { type: String, enum: SERVICE_STATES, default: "published", index: true },
    available: { type: Boolean, default: true },
    order: { type: Number, default: 0 },
    pricing: { mode: { type: String, default: "quote" }, amount: { type: Number, default: null }, currency: { type: String, default: "USD" }, note: { type: String, default: "" } },
    customerTypes: { type: [String], default: [] },
    requiredInfo: { type: String, default: "" },
    documents: { type: String, default: "" },
    updatedBy: { type: OID, default: null },
  },
  { timestamps: true, collection: "fockis_service_catalog" },
);

export const SsPageSchema = new Schema(
  {
    _id: { type: String },
    draft: { type: Schema.Types.Mixed, default: null },
    published: { type: Schema.Types.Mixed, default: null },
    version: { type: Number, default: 0 },
    publishedAt: { type: Date, default: null },
    publishedBy: { type: OID, default: null },
    draftUpdatedAt: { type: Date, default: null },
    draftUpdatedBy: { type: OID, default: null },
  },
  { timestamps: true, collection: "fockis_service_page", _id: false },
);

export const SsPageVersionSchema = new Schema(
  {
    version: { type: Number, required: true, unique: true },
    config: { type: Schema.Types.Mixed, required: true },
    previous: { type: Schema.Types.Mixed, default: null },
    summary: { type: String, default: "" },
    publishedBy: { type: OID, default: null },
    publishedByName: { type: String, default: "" },
    publishedAt: { type: Date, default: () => new Date() },
  },
  { collection: "fockis_service_page_versions" },
);

export const SsCounterSchema = new Schema({ _id: { type: String }, seq: { type: Number, default: 0 } }, { collection: "fockis_service_counters", _id: false });

export const SsEmailLogSchema = new Schema(
  {
    caseId: { type: OID, default: null, index: true },
    template: { type: String, required: true },
    to: { type: String, required: true },
    dedupeKey: { type: String, required: true, unique: true },
    subject: { type: String, default: "" },
    text: { type: String, default: "" },
    html: { type: String, default: "" },
    status: { type: String, enum: ["pending", "sent", "failed"], default: "pending", index: true },
    attempts: { type: Number, default: 0 },
    lastError: { type: String, default: "" },
    nextAttemptAt: { type: Date, default: null, index: true },
    sentAt: { type: Date, default: null },
    failureNotifiedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: "fockis_service_email_log" },
);

export const SsTrackCodeSchema = new Schema(
  {
    caseId: { type: OID, required: true, index: true },
    codeHash: { type: String, required: true },
    attempts: { type: Number, default: 0 },
    usedAt: { type: Date, default: null },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true, collection: "fockis_service_track_codes" },
);
SsTrackCodeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const SS_MODELS = {
  case: "FockisServiceCase",
  customer: "FockisServiceCustomer",
  service: "FockisServiceCatalog",
  page: "FockisServicePage",
  version: "FockisServicePageVersion",
  counter: "FockisServiceCounter",
  email: "FockisServiceEmailLog",
  track: "FockisServiceTrackCode",
} as const;

export const SS_SCHEMAS = [
  { name: SS_MODELS.case, schema: SsCaseSchema },
  { name: SS_MODELS.customer, schema: SsCustomerSchema },
  { name: SS_MODELS.service, schema: SsServiceSchema },
  { name: SS_MODELS.page, schema: SsPageSchema },
  { name: SS_MODELS.version, schema: SsPageVersionSchema },
  { name: SS_MODELS.counter, schema: SsCounterSchema },
  { name: SS_MODELS.email, schema: SsEmailLogSchema },
  { name: SS_MODELS.track, schema: SsTrackCodeSchema },
];

export const oid = (v: unknown): Types.ObjectId | null => (Types.ObjectId.isValid(String(v ?? "")) && String(v).length === 24 ? new Types.ObjectId(String(v)) : null);
