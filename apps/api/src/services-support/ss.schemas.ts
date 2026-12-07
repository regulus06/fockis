/**
 * Official Fockis Services & Support Center — collections.
 *
 *   fockis_service_cases        service requests, support tickets, consultations, contact inquiries
 *   fockis_service_customers    private customer records (incl. field visits)
 *   fockis_service_catalog      professional services shown on the public page
 *   fockis_service_categories   categories of the service catalog
 *   fockis_service_page         the public page (draft + published configuration)
 *   fockis_service_page_versions  published versions (restore)
 *   fockis_service_counters     reference number sequences
 *   fockis_service_email_log    confirmation emails (dedupe, retries, status)
 *   fockis_service_track_codes  one-time tracking verification codes (TTL)
 *   fockis_service_access_grants  temporary, problem-specific specialist access (never deleted)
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
    /** What the customer saw when asking (name, category, price) — kept even if the catalog changes. */
    serviceSnapshot: { type: Schema.Types.Mixed, default: null },
    /** Remote assistance request details (never grants access by itself). */
    remoteAssist: { type: Schema.Types.Mixed, default: null },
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
      module: { type: String, default: "" },
      affectedPage: { type: String, default: "" },
      frequency: { type: String, default: "" },
      device: { type: String, default: "" },
      os: { type: String, default: "" },
      browser: { type: String, default: "" },
      appVersion: { type: String, default: "" },
      impact: { type: String, default: "" },
    },
    /** Administrative forms: what the request is about in more detail. */
    currency: { type: String, default: "USD" },
    customService: { type: String, default: "" },
    details: {
      features: { type: String, default: "" },
      design: { type: String, default: "" },
      colors: { type: String, default: "" },
      existingWebsite: { type: String, default: "" },
      existingPage: { type: String, default: "" },
      instructions: { type: String, default: "" },
      deliveryDate: { type: String, default: "" },
    },
    /** The exact account / entity the ticket is about (reference only — grants nothing). */
    affectedAccount: {
      type: { type: String, default: "" },
      refType: { type: String, default: "" },
      refId: { type: OID, default: null },
      name: { type: String, default: "" },
      ref: { type: String, default: "" },
      resource: { type: String, default: "" },
    },
    /** Internal platform problem without a customer (no customer email is ever sent). */
    internal: { type: Boolean, default: false },
    /** Staff-only technical information (sanitized: no passwords, tokens or secrets). */
    technical: {
      observations: { type: String, default: "" },
      troubleshooting: { type: String, default: "" },
      investigation: { type: String, default: "" },
    },
    department: { type: String, default: "" },
    assignMode: { type: String, default: "unassigned" },
    specialistRequested: { type: Boolean, default: false },
    followUp: {
      timeZone: { type: String, default: "" },
      method: { type: String, default: "" },
      responsibleId: { type: OID, default: null },
      reminder: { type: Boolean, default: true },
      consultationRequired: { type: Boolean, default: false },
    },
    /** Notification choices made at submission (administrative forms). */
    notify: {
      email: { type: Boolean, default: true },
      inApp: { type: Boolean, default: true },
      assignee: { type: Boolean, default: true },
      team: { type: Boolean, default: true },
      superAdmin: { type: Boolean, default: false },
      display: { type: Boolean, default: true },
    },
    /** When the request really entered the queue (drafts have none). */
    submittedAt: { type: Date, default: null, index: true },
    /** Acknowledgment is tracked apart from the status. */
    ack: { at: { type: Date, default: null }, byId: { type: OID, default: null }, byName: { type: String, default: "" } },
    escalation: { level: { type: Number, default: 0 }, lastAt: { type: Date, default: null }, overdue: { type: Boolean, default: false } },
    views: { type: [new Schema({ byId: { type: OID, required: true }, at: { type: Date, default: () => new Date() } }, { _id: false })], default: [] },
    collaborators: { type: [OID], default: [] },
    draftStep: { type: Number, default: 1 },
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
    consent: {
      contact: { type: Boolean, default: false },
      at: { type: Date, default: null },
      /** The exact wording accepted, its version and how it was given. */
      version: { type: String, default: "" },
      items: { type: [new Schema({ key: String, text: String, accepted: Boolean }, { _id: false })], default: [] },
      marketing: { type: Boolean, default: false },
      method: { type: String, default: "" },
      recordedById: { type: OID, default: null },
      verifiedContact: { type: String, default: "" },
    },
    /** The current appointment (fockis_service_bookings). */
    bookingId: { type: OID, default: null },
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
SsCaseSchema.index({ "ack.at": 1, submittedAt: 1 });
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
    consent: {
      contact: { type: Boolean, default: false },
      at: { type: Date, default: null },
      /** The exact wording accepted, its version and how it was given. */
      version: { type: String, default: "" },
      items: { type: [new Schema({ key: String, text: String, accepted: Boolean }, { _id: false })], default: [] },
      marketing: { type: Boolean, default: false },
      method: { type: String, default: "" },
      recordedById: { type: OID, default: null },
      verifiedContact: { type: String, default: "" },
    },
    /** The current appointment (fockis_service_bookings). */
    bookingId: { type: OID, default: null },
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
    categoryId: { type: OID, default: null, index: true },
    featured: { type: Boolean, default: false },
    popular: { type: Boolean, default: false },
    included: { type: [String], default: [] },
    excluded: { type: [String], default: [] },
    duration: { type: String, default: "" },
    deliveryMethods: { type: [String], default: [] },
    devices: { type: [String], default: [] },
    countries: { type: [String], default: [] },
    languages: { type: [String], default: [] },
    agreement: { type: String, default: "" },
    faqs: { type: [{ _id: false, question: String, answer: String }], default: [] },
    actions: { type: [String], default: ["request"] },
    seo: { title: { type: String, default: "" }, description: { type: String, default: "" } },
    pricing: { mode: { type: String, default: "quote" }, amount: { type: Number, default: null }, currency: { type: String, default: "USD" }, note: { type: String, default: "" } },
    customerTypes: { type: [String], default: [] },
    requiredInfo: { type: String, default: "" },
    documents: { type: String, default: "" },
    updatedBy: { type: OID, default: null },
  },
  { timestamps: true, collection: "fockis_service_catalog" },
);

export const SsCategorySchema = new Schema(
  {
    slug: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    description: { type: String, default: "" },
    icon: { type: String, default: "grid" },
    order: { type: Number, default: 0 },
    active: { type: Boolean, default: true },
    updatedBy: { type: OID, default: null },
  },
  { timestamps: true, collection: "fockis_service_categories" },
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

/**
 * Temporary, problem-specific access for a specialist, granted by a Super
 * Admin for one ticket. Records are never deleted (revocation is recorded).
 */
export const SsAccessGrantSchema = new Schema(
  {
    caseId: { type: OID, required: true, index: true },
    reference: { type: String, default: "" },
    specialistId: { type: OID, required: true, index: true },
    grantedById: { type: OID, required: true },
    approvedById: { type: OID, default: null },
    target: {
      type: { type: String, default: "" },
      refType: { type: String, default: "" },
      refId: { type: OID, default: null },
      name: { type: String, default: "" },
      module: { type: String, default: "" },
      resource: { type: String, default: "" },
    },
    reason: { type: String, required: true },
    instructions: { type: String, default: "" },
    mode: { type: String, required: true },
    permissions: { type: [String], default: [] },
    minutes: { type: Number, required: true },
    justification: { type: String, default: "" },
    status: { type: String, enum: ["pending_approval", "active", "revoked", "expired", "declined"], required: true, index: true },
    startsAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null, index: true },
    revokedAt: { type: Date, default: null },
    revokedById: { type: OID, default: null },
    revokeReason: { type: String, default: "" },
  },
  { timestamps: true, collection: "fockis_service_access_grants" },
);

/* ------------------------------------------------ appointments & availability */

const PeriodS = new Schema({ open: { type: String, required: true }, close: { type: String, required: true } }, { _id: false });

/** One document ("main"): the team's booking rules, set by administrators. */
export const SsAvailabilitySchema = new Schema(
  {
    _id: { type: String },
    enabled: { type: Boolean, default: false },
    mode: { type: String, enum: ["weekly", "manual"], default: "weekly" },
    timeZone: { type: String, default: "America/New_York" },
    weekly: { type: [new Schema({ day: { type: Number, min: 0, max: 6 }, periods: { type: [PeriodS], default: [] } }, { _id: false })], default: [] },
    defaultHours: { type: [PeriodS], default: [] },
    slotMinutes: { type: Number, default: 60 },
    bufferMinutes: { type: Number, default: 0 },
    capacity: { type: Number, default: 1 },
    maxPerDay: { type: Number, default: 0 },
    minNoticeMinutes: { type: Number, default: 120 },
    maxAdvanceDays: { type: Number, default: 60 },
    holdMinutes: { type: Number, default: 10 },
    autoConfirm: { type: Boolean, default: false },
    methods: { type: [String], default: [] },
    cancelHours: { type: Number, default: 24 },
    rescheduleHours: { type: Number, default: 24 },
    reminders: { type: [Number], default: [] },
    location: { type: String, default: "" },
    phone: { type: String, default: "" },
    instructions: { type: String, default: "" },
    closure: {
      mode: { type: String, default: "" },
      message: { type: String, default: "" },
      reopenAt: { type: Date, default: null },
      since: { type: Date, default: null },
      byId: { type: OID, default: null },
    },
    updatedById: { type: OID, default: null },
  },
  { timestamps: true, collection: "fockis_service_availability", _id: false },
);

/** A date that differs from the weekly rules (activated, deactivated, custom hours, blocked hours, disabled slots). */
export const SsAvailabilityDaySchema = new Schema(
  {
    date: { type: String, required: true, unique: true },
    state: { type: String, enum: ["", "open", "closed"], default: "" },
    custom: { type: Boolean, default: false },
    periods: { type: [PeriodS], default: [] },
    blocked: { type: [PeriodS], default: [] },
    disabledSlots: { type: [String], default: [] },
    capacity: { type: Number, default: null },
    note: { type: String, default: "" },
    byId: { type: OID, default: null },
  },
  { timestamps: true, collection: "fockis_service_availability_days" },
);

/** Appointments (and the short holds taken while a customer finishes a form). */
export const SsBookingSchema = new Schema(
  {
    slotKey: { type: String, required: true },
    date: { type: String, required: true },
    time: { type: String, required: true },
    endTime: { type: String, required: true },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    timeZone: { type: String, required: true },
    method: { type: String, default: "phone" },
    status: { type: String, enum: ["hold", "pending", "confirmed", "cancelled", "completed", "no_show", "expired"], required: true },
    /** Counters of the slot and the day are held while true. */
    counted: { type: Boolean, default: false },
    holdExpiresAt: { type: Date, default: null },
    holdHash: { type: String, default: null },
    ipHash: { type: String, default: "" },
    caseId: { type: OID, default: null },
    reference: { type: String, default: "" },
    title: { type: String, default: "" },
    customer: { name: { type: String, default: "" }, email: { type: String, default: "" } },
    requesterUserId: { type: OID, default: null },
    staffId: { type: OID, default: null },
    location: { type: String, default: "" },
    needsReschedule: { type: Boolean, default: false },
    cancelReason: { type: String, default: "" },
    remindersSent: { type: [Number], default: [] },
    history: {
      type: [new Schema({ action: String, byId: { type: OID, default: null }, byName: { type: String, default: "" }, note: { type: String, default: "" }, at: { type: Date, default: () => new Date() } }, { _id: false })],
      default: [],
    },
  },
  { timestamps: true, collection: "fockis_service_bookings" },
);
SsBookingSchema.index({ slotKey: 1, status: 1 });
SsBookingSchema.index({ date: 1, status: 1 });
SsBookingSchema.index({ status: 1, holdExpiresAt: 1 });
SsBookingSchema.index({ status: 1, startsAt: 1 });
SsBookingSchema.index({ caseId: 1 });
SsBookingSchema.index({ holdHash: 1 }, { unique: true, partialFilterExpression: { holdHash: { $type: "string" } } });

/** Atomic counters per slot ("2026-12-10T10:00") and per day ("day:2026-12-10"). */
export const SsSlotCounterSchema = new Schema({ _id: { type: String }, count: { type: Number, default: 0 } }, { collection: "fockis_service_slot_counters", _id: false });

/**
 * Fockis Remote Assist — a customer's registered device. Registration only
 * records what the customer typed; it never authorizes access. No hardware
 * identifiers are collected.
 */
export const SsRemoteDeviceSchema = new Schema(
  {
    userId: { type: OID, required: true, index: true },
    name: { type: String, required: true },
    type: { type: String, required: true },
    os: { type: String, required: true },
    osVersion: { type: String, default: "" },
    /** Set by the Remote Assist app once it exists; empty means not installed. */
    appVersion: { type: String, default: "" },
    lastConnectedAt: { type: Date, default: null },
    removedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: "fockis_remote_devices" },
);
SsRemoteDeviceSchema.index({ userId: 1, removedAt: 1, createdAt: -1 });

/**
 * A technician's request for remote access to one device for one support
 * request. Approval is specific to this request, its permissions and its
 * time window. Records are never deleted.
 */
export const SsRemoteAccessSchema = new Schema(
  {
    reference: { type: String, required: true, unique: true },
    customerId: { type: OID, required: true, index: true },
    caseId: { type: OID, required: true, index: true },
    caseReference: { type: String, default: "" },
    deviceId: { type: OID, required: true },
    technicianId: { type: OID, required: true, index: true },
    requestedById: { type: OID, required: true },
    serviceCategory: { type: String, default: "" },
    reason: { type: String, required: true },
    permissions: { type: [String], default: [] },
    approvedPermissions: { type: [String], default: [] },
    durationMinutes: { type: Number, required: true },
    agreementVersion: { type: String, default: "" },
    status: { type: String, enum: ["pending", "approved", "declined", "expired", "revoked", "info_requested", "reported", "active", "completed"], required: true, index: true },
    expiresAt: { type: Date, required: true, index: true },
    decidedAt: { type: Date, default: null },
    customerMessage: { type: String, default: "" },
    history: { type: [Schema.Types.Mixed], default: [] },
  },
  { timestamps: true, collection: "fockis_remote_access_requests" },
);
SsRemoteAccessSchema.index({ customerId: 1, createdAt: -1 });

export const SS_MODELS = {
  case: "FockisServiceCase",
  customer: "FockisServiceCustomer",
  service: "FockisServiceCatalog",
  category: "FockisServiceCategory",
  page: "FockisServicePage",
  version: "FockisServicePageVersion",
  counter: "FockisServiceCounter",
  email: "FockisServiceEmailLog",
  track: "FockisServiceTrackCode",
  grant: "FockisServiceAccessGrant",
  availability: "FockisServiceAvailability",
  availabilityDay: "FockisServiceAvailabilityDay",
  booking: "FockisServiceBooking",
  slotCounter: "FockisServiceSlotCounter",
  remoteDevice: "FockisRemoteDevice",
  remoteAccess: "FockisRemoteAccessRequest",
} as const;

export const SS_SCHEMAS = [
  { name: SS_MODELS.case, schema: SsCaseSchema },
  { name: SS_MODELS.customer, schema: SsCustomerSchema },
  { name: SS_MODELS.service, schema: SsServiceSchema },
  { name: SS_MODELS.category, schema: SsCategorySchema },
  { name: SS_MODELS.page, schema: SsPageSchema },
  { name: SS_MODELS.version, schema: SsPageVersionSchema },
  { name: SS_MODELS.counter, schema: SsCounterSchema },
  { name: SS_MODELS.email, schema: SsEmailLogSchema },
  { name: SS_MODELS.track, schema: SsTrackCodeSchema },
  { name: SS_MODELS.grant, schema: SsAccessGrantSchema },
  { name: SS_MODELS.availability, schema: SsAvailabilitySchema },
  { name: SS_MODELS.availabilityDay, schema: SsAvailabilityDaySchema },
  { name: SS_MODELS.booking, schema: SsBookingSchema },
  { name: SS_MODELS.slotCounter, schema: SsSlotCounterSchema },
  { name: SS_MODELS.remoteDevice, schema: SsRemoteDeviceSchema },
  { name: SS_MODELS.remoteAccess, schema: SsRemoteAccessSchema },
];

export const oid = (v: unknown): Types.ObjectId | null => (Types.ObjectId.isValid(String(v ?? "")) && String(v).length === 24 ? new Types.ObjectId(String(v)) : null);
