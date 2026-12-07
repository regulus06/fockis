/**
 * ws.constants.ts — Fockis Personal Workspace: features, access modes, default
 * selection lists and the initial system email templates.
 *
 * Nothing here is user data. Administrators override these defaults from the
 * App Admin Center (stored in the database); users save their own lists and
 * templates on top. Code defaults are only the starting point.
 */

/* ------------------------------------------------------------------ features */

export const WS_FEATURES = [
  { key: "notes", label: "Personal Notes", depends: [] as string[] },
  { key: "meetings", label: "Meeting Notebook", depends: [] },
  { key: "contact_autosave", label: "Automatic Contact Saving", depends: ["contacts", "meetings"] },
  { key: "contacts", label: "My Contacts", depends: [] },
  { key: "tasks", label: "Personal Tasks", depends: [] },
  { key: "calendar", label: "Calendar", depends: [] },
  { key: "thank_you_emails", label: "Thank You Emails", depends: ["meetings"] },
  { key: "confirmation_emails", label: "Meeting Confirmation Emails", depends: ["meetings"] },
  { key: "reminders", label: "Automatic Reminders", depends: [] },
  { key: "scheduled_emails", label: "Scheduled Emails", depends: [] },
  { key: "email_templates", label: "Custom Email Templates", depends: [] },
  { key: "fockis_meeting", label: "Fockis Meeting Integration", depends: ["meetings"] },
  { key: "recurring_reminders", label: "Recurring Reminders", depends: ["reminders"] },
  { key: "documents", label: "Document Attachments", depends: [] },
  { key: "pdf_export", label: "PDF Export", depends: [] },
  { key: "offline", label: "Offline Mode", depends: [] },
] as const;

export type WsFeature = (typeof WS_FEATURES)[number]["key"];
export const WS_FEATURE_KEYS = WS_FEATURES.map((f) => f.key) as WsFeature[];
export const isWsFeature = (k: unknown): k is WsFeature => typeof k === "string" && (WS_FEATURE_KEYS as string[]).includes(k);

/** How a restricted feature is presented to someone who may not use it. */
export const WS_VISIBILITY = ["hidden", "locked", "subscription", "preview", "save_restricted", "read_only", "unavailable"] as const;
export type WsVisibility = (typeof WS_VISIBILITY)[number];

/** Access policies (App Admin Center → Access Policies). */
export const WS_MODES = ["free", "subscription_entry", "subscription_save", "limited_free", "trial", "selected", "read_only", "admins", "disabled"] as const;
export type WsMode = (typeof WS_MODES)[number];

/** Global availability. */
export const WS_AVAILABILITY = ["public", "admins", "selected", "maintenance", "disabled"] as const;
export type WsAvailability = (typeof WS_AVAILABILITY)[number];

/** Usage limits (null = unlimited). `period` month = calendar month (UTC). */
export const WS_LIMITS = [
  { key: "meetings", label: "Meeting records", period: "total" },
  { key: "contacts", label: "Contacts", period: "total" },
  { key: "notes", label: "Notes", period: "total" },
  { key: "tasks", label: "Tasks", period: "total" },
  { key: "scheduled_emails", label: "Scheduled emails", period: "total" },
  { key: "emails_month", label: "Emails delivered per month", period: "month" },
  { key: "reminders", label: "Automatic reminders", period: "total" },
  { key: "recurring_reminders", label: "Recurring reminders", period: "total" },
  { key: "templates", label: "Custom email templates", period: "total" },
  { key: "documents", label: "Document uploads", period: "total" },
  { key: "storage_mb", label: "Storage (MB)", period: "total" },
  { key: "pdf_exports", label: "PDF exports per month", period: "month" },
  { key: "online_meetings", label: "Online meetings per month", period: "month" },
  // Not a usage counter: the highest participant capacity a person may choose
  // for one Fockis Meeting (host included). Empty = no plan limit.
  { key: "meeting_participants", label: "Fockis Meeting participants per meeting", period: "cap" },
  { key: "free_activities", label: "Free activities (limited free usage)", period: "total" },
] as const;
export type WsLimitKey = (typeof WS_LIMITS)[number]["key"];
export const WS_LIMIT_KEYS = WS_LIMITS.map((l) => l.key) as WsLimitKey[];

/* --------------------------------------------------------- selection lists */

export const WS_LISTS = ["meeting_reasons", "meeting_outcomes", "actions", "contact_categories", "task_categories", "note_categories", "reminder_offsets", "languages"] as const;
export type WsList = (typeof WS_LISTS)[number];

const opts = (labels: string[]) => labels.map((label) => ({ key: label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, ""), label }));

export const WS_DEFAULT_LISTS: Record<WsList, { key: string; label: string; value?: number }[]> = {
  meeting_reasons: opts(["Project presentation", "Business discussion", "Service request", "Consultation", "Partnership discussion", "Organization presentation", "Product demonstration", "Customer meeting", "Personal meeting", "Follow-up discussion", "Problem resolution", "Document review", "Financial discussion", "Planning meeting", "Interview", "Training", "Other"]),
  meeting_outcomes: opts(["Interested", "Very interested", "Proposal accepted", "Proposal declined", "Needs more information", "Needs time to decide", "Waiting for confirmation", "Agreement reached", "Service requested", "Problem resolved", "Further action required", "Not interested", "Meeting objective completed", "Other"]),
  actions: opts(["Send information", "Send documents", "Prepare a proposal", "Send pricing", "Make a phone call", "Send an email", "Prepare a demonstration", "Schedule another meeting", "Complete a service", "Review documents", "Contact another person", "Collect information", "Prepare an agreement", "Follow up later", "No action required", "Other"]),
  contact_categories: opts(["Personal", "Friend", "Family", "Potential customer", "Existing customer", "Business partner", "Organization representative", "Professional contact", "Service provider", "Other"]),
  task_categories: opts(["General", "Follow-up", "Call", "Email", "Document", "Meeting preparation", "Personal", "Other"]),
  note_categories: opts(["General", "Meeting", "Idea", "Personal", "Work", "Other"]),
  reminder_offsets: [
    { key: "30d", label: "30 days before", value: 43200 },
    { key: "14d", label: "14 days before", value: 20160 },
    { key: "7d", label: "7 days before", value: 10080 },
    { key: "3d", label: "3 days before", value: 4320 },
    { key: "24h", label: "24 hours before", value: 1440 },
    { key: "12h", label: "12 hours before", value: 720 },
    { key: "2h", label: "2 hours before", value: 120 },
    { key: "1h", label: "1 hour before", value: 60 },
    { key: "30m", label: "30 minutes before", value: 30 },
    { key: "15m", label: "15 minutes before", value: 15 },
  ],
  languages: [
    { key: "en", label: "English" },
    { key: "fr", label: "French" },
    { key: "ht", label: "Haitian Creole" },
    { key: "es", label: "Spanish" },
  ],
};

export const WS_NO_ACTION = "no_action_required";
export const WS_LANGS = ["en", "fr", "ht", "es"] as const;

export const WS_METHODS = ["in_person", "fockis_meeting", "phone", "external_online", "other"] as const;
export type WsMethod = (typeof WS_METHODS)[number];
export const WS_METHOD_LABEL: Record<WsMethod, string> = {
  in_person: "In person",
  fockis_meeting: "Online — Fockis Meeting",
  phone: "Phone call",
  external_online: "External online meeting",
  other: "Other",
};

export const WS_FOLLOW_UP = ["yes", "no", "waiting", "later"] as const;
export type WsFollowUp = (typeof WS_FOLLOW_UP)[number];

export const WS_CONSENT_PURPOSES = ["thank_you", "confirmation", "reminders", "follow_up"] as const;
export type WsConsentPurpose = (typeof WS_CONSENT_PURPOSES)[number];
export const WS_CONSENT_METHODS = ["verbal", "written", "email", "online", "other"] as const;

export const WS_EMAIL_STATUSES = ["draft", "scheduled", "processing", "sent", "delivered", "failed", "bounced", "cancelled", "paused", "skipped"] as const;
export type WsEmailStatus = (typeof WS_EMAIL_STATUSES)[number];

/** Email categories ↔ the consent each one requires (personal = to yourself, none). */
export const WS_EMAIL_CATEGORIES = {
  thank_you: "thank_you",
  confirmation: "confirmation",
  reminder: "reminders",
  follow_up: "follow_up",
  cancellation: "confirmation",
  rescheduling: "confirmation",
  personal_reminder: null,
  task_reminder: null,
  custom: "follow_up",
} as const satisfies Record<string, WsConsentPurpose | null>;
export type WsEmailCategory = keyof typeof WS_EMAIL_CATEGORIES;
export const WS_EMAIL_CATEGORY_KEYS = Object.keys(WS_EMAIL_CATEGORIES) as WsEmailCategory[];

export const WS_SEND_WHEN = ["now", "15m", "30m", "1h", "tomorrow", "custom"] as const;
export type WsSendWhen = (typeof WS_SEND_WHEN)[number];

/* --------------------------------------------------------- system templates */

export interface WsSystemTemplate {
  key: string;
  category: WsEmailCategory;
  name: string;
  language: string;
  subject: string;
  body: string;
}

const T = (key: string, category: WsEmailCategory, name: string, subject: string, body: string, language = "en"): WsSystemTemplate => ({ key, category, name, language, subject, body });

const NEXT = `{{#if nextMeeting.date}}<p>Our next meeting is scheduled for <b>{{nextMeeting.date}} at {{nextMeeting.time}}</b> ({{nextMeeting.timezone}}).</p>{{/if}}{{#if nextMeeting.link}}<p>You can join our online meeting using the following link: {{nextMeeting.link}}</p>{{/if}}{{#if nextMeeting.location}}<p>Location: {{nextMeeting.location}}</p>{{/if}}`;

export const WS_SYSTEM_TEMPLATES: WsSystemTemplate[] = [
  T("thank_you_professional", "thank_you", "Professional thank you", "Thank You for Your Time", `<p>Hello {{contact.firstName}},</p><p>Thank you for taking the time to meet with me.</p><p>I appreciate the opportunity to discuss {{meeting.reason}} with you.</p><p>It was a pleasure speaking with you, and I look forward to staying in touch.</p>${NEXT}<p>Best regards,</p><p>{{sender.signature}}</p>`),
  T("thank_you_short", "thank_you", "Short thank you", "Thank you", `<p>Hello {{contact.firstName}},</p><p>Thank you for meeting with me today. I look forward to staying in touch.</p>${NEXT}<p>{{sender.signature}}</p>`),
  T("thank_you_personal", "thank_you", "Personal thank you", "It was great to see you", `<p>Hi {{contact.firstName}},</p><p>It was really nice to spend time with you. Thank you!</p>${NEXT}<p>{{sender.signature}}</p>`),
  T("thank_you_interest", "thank_you", "Thank you for your interest", "Thank you for your interest", `<p>Hello {{contact.firstName}},</p><p>Thank you for your interest in {{meeting.reason}}. I will follow up with the information we discussed.</p>${NEXT}<p>Best regards,</p><p>{{sender.signature}}</p>`),
  T("thank_you_presentation", "thank_you", "Thank you after a presentation", "Thank you for attending my presentation", `<p>Hello {{contact.firstName}},</p><p>Thank you for attending the presentation. I hope it was useful, and I am happy to answer any questions.</p>${NEXT}<p>Best regards,</p><p>{{sender.signature}}</p>`),
  T("thank_you_consultation", "thank_you", "Thank you after a consultation", "Thank you for the consultation", `<p>Hello {{contact.firstName}},</p><p>Thank you for our consultation. I will send the next steps we agreed on.</p>${NEXT}<p>Best regards,</p><p>{{sender.signature}}</p>`),
  T("thank_you_business", "thank_you", "Thank you after a business meeting", "Thank you for the meeting", `<p>Hello {{contact.firstName}},</p><p>Thank you for the productive meeting about {{meeting.reason}}. I look forward to working together.</p>${NEXT}<p>Best regards,</p><p>{{sender.signature}}</p>`),
  T("thank_you_fr", "thank_you", "Remerciement professionnel", "Merci pour votre temps", `<p>Bonjour {{contact.firstName}},</p><p>Merci d'avoir pris le temps de me rencontrer.</p><p>J'ai apprécié notre échange au sujet de : {{meeting.reason}}.</p>{{#if nextMeeting.date}}<p>Notre prochaine rencontre est prévue le <b>{{nextMeeting.date}} à {{nextMeeting.time}}</b>.</p>{{/if}}{{#if nextMeeting.link}}<p>Lien de la réunion en ligne : {{nextMeeting.link}}</p>{{/if}}<p>Cordialement,</p><p>{{sender.signature}}</p>`, "fr"),
  T("thank_you_ht", "thank_you", "Remèsiman pwofesyonèl", "Mèsi pou tan ou", `<p>Bonjou {{contact.firstName}},</p><p>Mèsi paske ou te pran tan pou nou rankontre.</p><p>Mwen te apresye diskisyon nou sou : {{meeting.reason}}.</p>{{#if nextMeeting.date}}<p>Pwochen rankont nou an ap fèt <b>{{nextMeeting.date}} a {{nextMeeting.time}}</b>.</p>{{/if}}{{#if nextMeeting.link}}<p>Lyen reyinyon an : {{nextMeeting.link}}</p>{{/if}}<p>Avèk respè,</p><p>{{sender.signature}}</p>`, "ht"),
  T("thank_you_es", "thank_you", "Agradecimiento profesional", "Gracias por su tiempo", `<p>Hola {{contact.firstName}},</p><p>Gracias por tomarse el tiempo de reunirse conmigo.</p><p>Aprecié la oportunidad de conversar sobre {{meeting.reason}}.</p>{{#if nextMeeting.date}}<p>Nuestra próxima reunión está programada para el <b>{{nextMeeting.date}} a las {{nextMeeting.time}}</b>.</p>{{/if}}{{#if nextMeeting.link}}<p>Enlace de la reunión en línea: {{nextMeeting.link}}</p>{{/if}}<p>Saludos cordiales,</p><p>{{sender.signature}}</p>`, "es"),
  T("confirmation_default", "confirmation", "Meeting confirmation", "Meeting confirmed: {{nextMeeting.date}} at {{nextMeeting.time}}", `<p>Hello {{contact.firstName}},</p><p>This confirms our meeting{{#if nextMeeting.title}} "{{nextMeeting.title}}"{{/if}}.</p><p><b>{{nextMeeting.date}} at {{nextMeeting.time}}</b> ({{nextMeeting.timezone}}) · {{nextMeeting.duration}}<br/>{{nextMeeting.method}}</p>{{#if nextMeeting.location}}<p>Location: {{nextMeeting.location}}</p>{{/if}}{{#if nextMeeting.link}}<p>Join the online meeting: {{nextMeeting.link}}</p>{{/if}}<p>A calendar invitation is attached.</p><p>Best regards,</p><p>{{sender.signature}}</p>`),
  T("reminder_default", "reminder", "Meeting reminder", "Reminder: our meeting on {{nextMeeting.date}}", `<p>Hello {{contact.firstName}},</p><p>A friendly reminder of our meeting on <b>{{nextMeeting.date}} at {{nextMeeting.time}}</b> ({{nextMeeting.timezone}}).</p>{{#if nextMeeting.location}}<p>Location: {{nextMeeting.location}}</p>{{/if}}{{#if nextMeeting.link}}<p>Join the online meeting: {{nextMeeting.link}}</p>{{/if}}<p>{{sender.signature}}</p>`),
  T("follow_up_default", "follow_up", "Follow-up", "Following up", `<p>Hello {{contact.firstName}},</p><p>I am following up on our conversation about {{meeting.reason}}. Please let me know if you have any questions.</p><p>Best regards,</p><p>{{sender.signature}}</p>`),
  T("cancellation_default", "cancellation", "Meeting cancellation", "Meeting cancelled: {{nextMeeting.date}}", `<p>Hello {{contact.firstName}},</p><p>Our meeting planned for {{nextMeeting.date}} at {{nextMeeting.time}} has been cancelled. I apologize for any inconvenience.</p><p>{{sender.signature}}</p>`),
  T("rescheduling_default", "rescheduling", "Meeting rescheduled", "Meeting moved to {{nextMeeting.date}} at {{nextMeeting.time}}", `<p>Hello {{contact.firstName}},</p><p>Our meeting has been moved to <b>{{nextMeeting.date}} at {{nextMeeting.time}}</b> ({{nextMeeting.timezone}}).</p>{{#if nextMeeting.link}}<p>Join the online meeting: {{nextMeeting.link}}</p>{{/if}}<p>An updated calendar invitation is attached.</p><p>{{sender.signature}}</p>`),
  T("personal_reminder_default", "personal_reminder", "Personal reminder", "Reminder: {{reminder.title}}", `<p>Reminder for {{reminder.date}} at {{reminder.time}}:</p><p><b>{{reminder.title}}</b></p>`),
  T("task_reminder_default", "task_reminder", "Task reminder", "Task due: {{task.title}}", `<p>Your task <b>{{task.title}}</b> is due {{task.dueDate}}.</p>`),
  T("custom_default", "custom", "Custom message", "", `<p>Hello {{contact.firstName}},</p><p></p><p>{{sender.signature}}</p>`),
];

export const DAY_MS = 86_400_000;
/** Drafts kept while someone subscribes (unfinished meeting forms). */
export const WS_DRAFT_TTL_MS = 30 * DAY_MS;
/** Jobs older than this past their time are skipped, never sent late. */
export const WS_STALE_EMAIL_MS = 6 * 3_600_000;
export const WS_STALE_REMINDER_MS = 2 * 3_600_000;
export const WS_MAX_ATTEMPTS = 5;
export const WS_MAX_RECIPIENTS = 10;
