/**
 * Fockis Personal Workspace — collections.
 *
 * Every user-owned document carries `owner` (the authenticated user id, taken
 * from the JWT — never from the request body) and every query is scoped by it.
 *
 *   ws_contacts         private contacts (normalized email / phone for dedup)
 *   ws_meetings         meeting records and future appointments (one model)
 *   ws_notes            personal notes
 *   ws_tasks            personal tasks (sourceKey prevents duplicate auto-tasks)
 *   ws_templates        email templates (owner null = admin system override)
 *   ws_signatures       email signatures
 *   ws_emails           scheduled emails = outbox + email history
 *   ws_reminders        reminders (one document per reminder; recurrence moves fireAt forward)
 *   ws_consents         communication permissions (granted / withdrawn, with method and date)
 *   ws_selections       custom selection list items (owner null = admin defaults)
 *   ws_drafts           unfinished forms kept while subscribing (TTL)
 *   ws_activity         activity history
 *   ws_prefs            workspace preferences
 *   ws_config           global configuration (single document "global")
 *   ws_user_access      per-user grants, suspensions, limits, trial start
 *   ws_usage            usage counters (atomic quota)
 *   ws_admin_audit      administrative changes (append only)
 */

import { Schema } from "mongoose";

const OID = Schema.Types.ObjectId;
export type Lean = Record<string, any>;

export const WS_MODELS = {
  contact: "WsContact",
  meeting: "WsMeeting",
  note: "WsNote",
  task: "WsTask",
  template: "WsTemplate",
  signature: "WsSignature",
  email: "WsEmail",
  reminder: "WsReminder",
  consent: "WsConsent",
  selection: "WsSelection",
  draft: "WsDraft",
  activity: "WsActivity",
  prefs: "WsPrefs",
  config: "WsConfig",
  access: "WsUserAccess",
  usage: "WsUsage",
  audit: "WsAdminAudit",
} as const;

const owned = { owner: { type: OID, required: true, index: true } };
const opts = (collection: string) => ({ timestamps: true, collection, minimize: false });

/* ---------------------------------------------------------------- contacts */

export const WsContactSchema = new Schema(
  {
    ...owned,
    firstName: { type: String, required: true, trim: true, maxlength: 80 },
    lastName: { type: String, default: "", trim: true, maxlength: 80 },
    email: { type: String, default: "", trim: true, maxlength: 200 },
    emailNorm: { type: String, default: "" },
    phone: { type: String, default: "", trim: true, maxlength: 40 },
    phoneNorm: { type: String, default: "" },
    organization: { type: String, default: "", maxlength: 160 },
    title: { type: String, default: "", maxlength: 120 },
    category: { type: String, default: "other", maxlength: 60 },
    language: { type: String, default: "en", maxlength: 8 },
    address: { type: String, default: "", maxlength: 300 },
    info: { type: String, default: "", maxlength: 2000 },
    archived: { type: Boolean, default: false },
    deletedAt: { type: Date, default: null },
    lastActivityAt: { type: Date, default: null },
  },
  opts("ws_contacts"),
);
WsContactSchema.index({ owner: 1, emailNorm: 1 });
WsContactSchema.index({ owner: 1, phoneNorm: 1 });
WsContactSchema.index({ owner: 1, deletedAt: 1, archived: 1, lastName: 1 });

/* ---------------------------------------------------------------- meetings */

const Participant = new Schema(
  {
    contactId: { type: OID, default: null },
    name: { type: String, default: "", maxlength: 160 },
    email: { type: String, default: "", maxlength: 200 },
    phone: { type: String, default: "", maxlength: 40 },
    organization: { type: String, default: "", maxlength: 160 },
    language: { type: String, default: "en" },
    /** saved | linked | not_saved | existing */
    contactStatus: { type: String, default: "not_saved" },
  },
  { _id: false },
);

const Action = new Schema(
  {
    key: { type: String, required: true },
    label: { type: String, required: true, maxlength: 160 },
    dueAt: { type: Date, default: null },
    priority: { type: String, default: "normal" },
    details: { type: String, default: "", maxlength: 1000 },
    createTask: { type: Boolean, default: false },
    taskId: { type: OID, default: null },
    reminderMinutes: { type: Number, default: null },
  },
  { _id: false },
);

const Op = new Schema(
  {
    op: { type: String, required: true },
    status: { type: String, required: true }, // done | scheduled | failed | skipped
    detail: { type: String, default: "" },
    ref: { type: String, default: null },
    at: { type: Date, default: Date.now },
  },
  { _id: false },
);

export const WsMeetingSchema = new Schema(
  {
    ...owned,
    /** record = already happened; appointment = scheduled in the future. */
    kind: { type: String, enum: ["record", "appointment"], required: true },
    title: { type: String, required: true, maxlength: 200 },
    startsAt: { type: Date, required: true, index: true },
    durationMin: { type: Number, default: 60, min: 5, max: 1440 },
    timezone: { type: String, default: "UTC", maxlength: 64 },
    method: { type: String, default: "in_person" },
    location: { type: String, default: "", maxlength: 300 },
    phoneInstructions: { type: String, default: "", maxlength: 300 },
    externalLink: { type: String, default: "", maxlength: 500 },
    reason: { type: String, default: "", maxlength: 80 },
    reasonLabel: { type: String, default: "", maxlength: 200 },
    outcome: { type: String, default: "", maxlength: 80 },
    outcomeLabel: { type: String, default: "", maxlength: 200 },
    participants: { type: [Participant], default: [] },
    notes: { type: String, default: "", maxlength: 20000 },
    agreements: { type: String, default: "", maxlength: 10000 },
    decisions: { type: String, default: "", maxlength: 10000 },
    observations: { type: String, default: "", maxlength: 10000 },
    actions: { type: [Action], default: [] },
    summary: { type: String, default: "", maxlength: 20000 },
    followUp: { type: String, default: "later" },
    nextMeetingId: { type: OID, default: null },
    parentMeetingId: { type: OID, default: null, index: true },
    /** The existing Fockis Meeting created for this appointment (meetings collection). */
    fockisMeetingId: { type: OID, default: null },
    joinLink: { type: String, default: "" },
    status: { type: String, enum: ["scheduled", "completed", "cancelled"], default: "completed", index: true },
    archived: { type: Boolean, default: false },
    idemKey: { type: String, default: null },
    icsUid: { type: String, default: "" },
    icsSequence: { type: Number, default: 0 },
    ops: { type: [Op], default: [] },
    /** What the user asked the save to do (kept so failed steps can be retried). */
    automation: { type: Object, default: {} },
  },
  opts("ws_meetings"),
);
WsMeetingSchema.index({ owner: 1, idemKey: 1 }, { unique: true, partialFilterExpression: { idemKey: { $type: "string" } } });
WsMeetingSchema.index({ owner: 1, archived: 1, startsAt: -1 });
WsMeetingSchema.index({ owner: 1, "participants.contactId": 1 });

/* ------------------------------------------------------------------- notes */

export const WsNoteSchema = new Schema(
  {
    ...owned,
    title: { type: String, required: true, maxlength: 200 },
    category: { type: String, default: "general" },
    content: { type: String, default: "", maxlength: 100000 },
    priority: { type: String, default: "normal" },
    tags: { type: [String], default: [] },
    folder: { type: String, default: "", maxlength: 80 },
    pinned: { type: Boolean, default: false },
    contactId: { type: OID, default: null },
    meetingId: { type: OID, default: null },
    taskId: { type: OID, default: null },
    archived: { type: Boolean, default: false },
  },
  opts("ws_notes"),
);
WsNoteSchema.index({ owner: 1, archived: 1, pinned: -1, updatedAt: -1 });

/* ------------------------------------------------------------------- tasks */

export const WsTaskSchema = new Schema(
  {
    ...owned,
    title: { type: String, required: true, maxlength: 200 },
    description: { type: String, default: "", maxlength: 5000 },
    category: { type: String, default: "general" },
    priority: { type: String, default: "normal" },
    startDate: { type: Date, default: null },
    dueAt: { type: Date, default: null, index: true },
    status: { type: String, enum: ["pending", "in_progress", "completed", "cancelled"], default: "pending" },
    completedAt: { type: Date, default: null },
    contactId: { type: OID, default: null },
    meetingId: { type: OID, default: null },
    /** Auto-created tasks: "meeting:<id>:<actionKey>" — unique per owner. */
    sourceKey: { type: String, default: null },
    archived: { type: Boolean, default: false },
  },
  opts("ws_tasks"),
);
WsTaskSchema.index({ owner: 1, sourceKey: 1 }, { unique: true, partialFilterExpression: { sourceKey: { $type: "string" } } });

/* --------------------------------------------------------------- templates */

export const WsTemplateSchema = new Schema(
  {
    owner: { type: OID, default: null, index: true },
    category: { type: String, required: true },
    name: { type: String, required: true, maxlength: 120 },
    subject: { type: String, default: "", maxlength: 200 },
    body: { type: String, default: "", maxlength: 50000 },
    language: { type: String, default: "en" },
    /** User's default template for this category (one per owner+category). */
    isDefault: { type: Boolean, default: false },
    /** Which system template this was copied from (Restore original). */
    systemKey: { type: String, default: null },
    active: { type: Boolean, default: true },
    archived: { type: Boolean, default: false },
    version: { type: Number, default: 1 },
    settings: {
      autoUse: { type: Boolean, default: true },
      includeMeeting: { type: Boolean, default: true },
      includeLink: { type: Boolean, default: true },
      combine: { type: Boolean, default: false },
      copyMe: { type: Boolean, default: false },
      when: { type: String, default: "now" },
      branding: { type: Boolean, default: true },
    },
  },
  opts("ws_templates"),
);
WsTemplateSchema.index({ owner: 1, category: 1, archived: 1 });
WsTemplateSchema.index({ owner: 1, systemKey: 1 });

export const WsSignatureSchema = new Schema(
  {
    ...owned,
    name: { type: String, default: "My signature", maxlength: 80 },
    fullName: { type: String, default: "", maxlength: 120 },
    title: { type: String, default: "", maxlength: 120 },
    organization: { type: String, default: "", maxlength: 160 },
    email: { type: String, default: "", maxlength: 200 },
    phone: { type: String, default: "", maxlength: 40 },
    website: { type: String, default: "", maxlength: 300 },
    logoUrl: { type: String, default: "", maxlength: 500 },
    imageUrl: { type: String, default: "", maxlength: 500 },
    text: { type: String, default: "", maxlength: 2000 },
    isDefault: { type: Boolean, default: false },
  },
  opts("ws_signatures"),
);

/* ------------------------------------------------------------------ emails */

export const WsEmailSchema = new Schema(
  {
    ...owned,
    category: { type: String, required: true },
    status: { type: String, required: true, index: true },
    to: { type: String, required: true, maxlength: 200 },
    toName: { type: String, default: "", maxlength: 160 },
    /** true = to the owner themself (personal reminder): no consent needed. */
    toSelf: { type: Boolean, default: false },
    contactId: { type: OID, default: null, index: true },
    meetingId: { type: OID, default: null, index: true },
    taskId: { type: OID, default: null },
    templateId: { type: OID, default: null },
    subject: { type: String, required: true, maxlength: 300 },
    html: { type: String, required: true },
    text: { type: String, required: true },
    language: { type: String, default: "en" },
    /** Calendar invitation (confirmation / rescheduling / cancellation). */
    ics: { type: String, default: "" },
    sendAt: { type: Date, required: true, index: true },
    /** Meeting the email is about — used to skip obsolete emails. */
    relevantUntil: { type: Date, default: null },
    sentAt: { type: Date, default: null },
    attempts: { type: Number, default: 0 },
    lastError: { type: String, default: "" },
    statusReason: { type: String, default: "" },
    providerId: { type: String, default: "" },
    lockedUntil: { type: Date, default: null },
    idemKey: { type: String, required: true },
    copyToSelf: { type: Boolean, default: false },
  },
  opts("ws_emails"),
);
WsEmailSchema.index({ owner: 1, idemKey: 1 }, { unique: true });
WsEmailSchema.index({ status: 1, sendAt: 1 });

/* --------------------------------------------------------------- reminders */

export const WsReminderSchema = new Schema(
  {
    ...owned,
    title: { type: String, required: true, maxlength: 200 },
    note: { type: String, default: "", maxlength: 2000 },
    targetType: { type: String, default: "custom" }, // meeting | task | note | follow_up | custom
    meetingId: { type: OID, default: null, index: true },
    taskId: { type: OID, default: null },
    noteId: { type: OID, default: null },
    contactId: { type: OID, default: null },
    /** me | contact | both */
    recipients: { type: String, default: "me" },
    channels: { type: [String], default: ["notification"] },
    fireAt: { type: Date, required: true, index: true },
    offsetMin: { type: Number, default: null },
    timezone: { type: String, default: "UTC" },
    recurrence: {
      freq: { type: String, default: "none" }, // none | daily | weekly | monthly | yearly | weekdays | interval
      interval: { type: Number, default: 1 },
      weekdays: { type: [Number], default: [] }, // 0=Sun
      intervalMinutes: { type: Number, default: null },
      until: { type: Date, default: null },
      count: { type: Number, default: null },
      /** Local wall-clock time kept across DST ("HH:MM") and day of month. */
      localTime: { type: String, default: "" },
      dayOfMonth: { type: Number, default: null },
    },
    occurrences: { type: Number, default: 0 },
    skipNext: { type: Boolean, default: false },
    status: { type: String, enum: ["active", "paused", "done", "cancelled", "failed"], default: "active", index: true },
    statusReason: { type: String, default: "" },
    lastFiredAt: { type: Date, default: null },
    attempts: { type: Number, default: 0 },
    lastError: { type: String, default: "" },
    lockedUntil: { type: Date, default: null },
  },
  opts("ws_reminders"),
);
WsReminderSchema.index({ status: 1, fireAt: 1 });

/* ---------------------------------------------------------------- consents */

export const WsConsentSchema = new Schema(
  {
    ...owned,
    contactId: { type: OID, default: null, index: true },
    email: { type: String, required: true },
    purpose: { type: String, required: true },
    status: { type: String, enum: ["granted", "withdrawn"], required: true },
    method: { type: String, default: "verbal" },
    notes: { type: String, default: "", maxlength: 500 },
    recordedAt: { type: Date, default: Date.now },
    recordedBy: { type: OID, required: true },
    withdrawnAt: { type: Date, default: null },
    withdrawnVia: { type: String, default: "" },
  },
  opts("ws_consents"),
);
WsConsentSchema.index({ owner: 1, email: 1, purpose: 1 }, { unique: true });

/* ------------------------------------------------------- selections, prefs */

export const WsSelectionSchema = new Schema(
  {
    owner: { type: OID, default: null, index: true },
    list: { type: String, required: true },
    key: { type: String, required: true },
    label: { type: String, required: true, maxlength: 120 },
    value: { type: Number, default: null },
    order: { type: Number, default: 0 },
    active: { type: Boolean, default: true },
    archived: { type: Boolean, default: false },
  },
  opts("ws_selections"),
);
WsSelectionSchema.index({ owner: 1, list: 1, key: 1 }, { unique: true });

export const WsDraftSchema = new Schema(
  {
    ...owned,
    kind: { type: String, required: true },
    data: { type: Object, default: {} },
    expiresAt: { type: Date, required: true },
  },
  opts("ws_drafts"),
);
WsDraftSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const WsActivitySchema = new Schema(
  {
    ...owned,
    entityType: { type: String, required: true },
    entityId: { type: OID, required: true },
    contactId: { type: OID, default: null, index: true },
    action: { type: String, required: true },
    detail: { type: String, default: "", maxlength: 500 },
  },
  opts("ws_activity"),
);
WsActivitySchema.index({ owner: 1, entityId: 1, createdAt: -1 });

export const WsPrefsSchema = new Schema(
  {
    owner: { type: OID, required: true, unique: true },
    language: { type: String, default: "en" },
    emailLanguage: { type: String, default: "en" },
    timezone: { type: String, default: "" },
    dashboard: { type: [String], default: [] },
    meetingDefaults: {
      durationMin: { type: Number, default: 60 },
      method: { type: String, default: "in_person" },
      autoSaveContacts: { type: Boolean, default: true },
      reminderOffsets: { type: [Number], default: [1440, 60] },
      thankYouWhen: { type: String, default: "now" },
      mode: { type: String, default: "quick" },
    },
    notifications: {
      email: { type: Boolean, default: true },
      inApp: { type: Boolean, default: true },
    },
    subscriptionNoticeSeen: { type: Boolean, default: false },
  },
  opts("ws_prefs"),
);

/* ------------------------------------------------------------ admin config */

export const WsConfigSchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    availability: { type: String, default: "public" },
    mode: { type: String, default: "free" },
    activateAt: { type: Date, default: null },
    restrictFrom: { type: Date, default: null },
    restrictUntil: { type: Date, default: null },
    maintenanceMessage: { type: String, default: "" },
    trialDays: { type: Number, default: 14 },
    freeActivities: { type: Number, default: 10 },
    features: { type: Object, default: {} }, // { key: { enabled, visibility } }
    plans: { type: Object, default: {} }, // { PLAN: { features: [], limits: {} } }
    defaultLimits: { type: Object, default: {} }, // { limitKey: number|null }
    trialLimits: { type: Object, default: {} },
    emailPaused: { type: Boolean, default: false },
    emailPausedCategories: { type: [String], default: [] },
    remindersPaused: { type: Boolean, default: false },
    /** What happens to future communications when a subscription ends. */
    expiredPolicy: { type: String, default: "pause" }, // continue | pause | cancel
    dailyEmailLimitPerUser: { type: Number, default: 100 },
    version: { type: Number, default: 1 },
    updatedBy: { type: OID, default: null },
  },
  opts("ws_config"),
);

export const WsUserAccessSchema = new Schema(
  {
    userId: { type: OID, required: true, unique: true },
    /** none | granted | revoked | suspended */
    status: { type: String, default: "none" },
    expiresAt: { type: Date, default: null },
    allowFeatures: { type: [String], default: [] },
    denyFeatures: { type: [String], default: [] },
    limits: { type: Object, default: {} },
    /** Subscription exception: treat as entitled without changing billing. */
    subscriptionException: { type: Boolean, default: false },
    trialStartedAt: { type: Date, default: null },
    firstUsedAt: { type: Date, default: null },
    reason: { type: String, default: "", maxlength: 500 },
    updatedBy: { type: OID, default: null },
  },
  opts("ws_user_access"),
);

export const WsUsageSchema = new Schema(
  {
    userId: { type: OID, required: true },
    key: { type: String, required: true },
    period: { type: String, required: true },
    count: { type: Number, default: 0 },
  },
  opts("ws_usage"),
);
WsUsageSchema.index({ userId: 1, key: 1, period: 1 }, { unique: true });

export const WsAdminAuditSchema = new Schema(
  {
    adminId: { type: OID, required: true, index: true },
    action: { type: String, required: true },
    feature: { type: String, default: "" },
    userId: { type: OID, default: null },
    before: { type: Object, default: null },
    after: { type: Object, default: null },
    reason: { type: String, default: "" },
    result: { type: String, default: "success" },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: "ws_admin_audit" },
);
// Append-only: refuse updates and deletes through the model.
for (const op of ["updateOne", "updateMany", "findOneAndUpdate", "deleteOne", "deleteMany", "findOneAndDelete", "replaceOne"] as const) {
  WsAdminAuditSchema.pre(op, function () {
    throw new Error("Audit records cannot be modified.");
  });
}

export const WS_SCHEMAS = [
  { name: WS_MODELS.contact, schema: WsContactSchema },
  { name: WS_MODELS.meeting, schema: WsMeetingSchema },
  { name: WS_MODELS.note, schema: WsNoteSchema },
  { name: WS_MODELS.task, schema: WsTaskSchema },
  { name: WS_MODELS.template, schema: WsTemplateSchema },
  { name: WS_MODELS.signature, schema: WsSignatureSchema },
  { name: WS_MODELS.email, schema: WsEmailSchema },
  { name: WS_MODELS.reminder, schema: WsReminderSchema },
  { name: WS_MODELS.consent, schema: WsConsentSchema },
  { name: WS_MODELS.selection, schema: WsSelectionSchema },
  { name: WS_MODELS.draft, schema: WsDraftSchema },
  { name: WS_MODELS.activity, schema: WsActivitySchema },
  { name: WS_MODELS.prefs, schema: WsPrefsSchema },
  { name: WS_MODELS.config, schema: WsConfigSchema },
  { name: WS_MODELS.access, schema: WsUserAccessSchema },
  { name: WS_MODELS.usage, schema: WsUsageSchema },
  { name: WS_MODELS.audit, schema: WsAdminAuditSchema },
];
