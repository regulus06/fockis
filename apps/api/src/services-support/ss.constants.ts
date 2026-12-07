/**
 * Official Fockis Services & Support Center — shared values.
 *
 * This is the PLATFORM support scope operated by Fockis LLC. It is separate
 * from organization / business / school support: an entity id stored on a
 * case only says which page is affected and never gives that entity's
 * administrators access to the case.
 */

export const SUPPORT_SCOPE = "PLATFORM" as const;

export const CASE_KINDS = ["service_request", "ticket", "consultation", "contact"] as const;
export type CaseKind = (typeof CASE_KINDS)[number];

/** Reference prefixes: FK-SR-000128, FK-ST-000142, FK-CS-000025, FK-CI-000064. */
export const REFERENCE_PREFIX: Record<CaseKind, string> = {
  service_request: "FK-SR",
  ticket: "FK-ST",
  consultation: "FK-CS",
  contact: "FK-CI",
};

export const SERVICE_STATUSES = [
  "draft",
  "new",
  "under_review",
  "assigned",
  "contacted",
  "awaiting_information",
  "consultation_scheduled",
  "quote_prepared",
  "awaiting_approval",
  "in_progress",
  "on_hold",
  "completed",
  "cancelled",
  "closed",
] as const;

export const TICKET_STATUSES = [
  "open",
  "assigned",
  "in_progress",
  "awaiting_customer",
  "awaiting_technical",
  "escalated",
  "resolved",
  "closed",
  "reopened",
] as const;

export const CONSULTATION_STATUSES = ["requested", "confirmed", "rescheduled", "completed", "cancelled", "no_show"] as const;
export const CONTACT_STATUSES = ["new", "in_progress", "answered", "closed"] as const;

export const STATUSES: Record<CaseKind, readonly string[]> = {
  service_request: SERVICE_STATUSES,
  ticket: TICKET_STATUSES,
  consultation: CONSULTATION_STATUSES,
  contact: CONTACT_STATUSES,
};
export const INITIAL_STATUS: Record<CaseKind, string> = { service_request: "new", ticket: "open", consultation: "requested", contact: "new" };
/** Statuses where nothing is left to do. */
export const FINAL_STATUSES = new Set(["completed", "cancelled", "closed", "resolved", "answered", "no_show"]);
/** The customer is expected to act. */
export const AWAITING_CUSTOMER = new Set(["awaiting_information", "awaiting_approval", "awaiting_customer"]);

export const STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  new: "New",
  under_review: "Under Review",
  assigned: "Assigned",
  contacted: "Contacted",
  awaiting_information: "Awaiting Information",
  consultation_scheduled: "Consultation Scheduled",
  quote_prepared: "Quote Prepared",
  awaiting_approval: "Awaiting Customer Approval",
  in_progress: "In Progress",
  on_hold: "On Hold",
  completed: "Completed",
  cancelled: "Cancelled",
  closed: "Closed",
  open: "Open",
  awaiting_customer: "Awaiting Customer",
  awaiting_technical: "Awaiting Technical Team",
  escalated: "Escalated",
  resolved: "Resolved",
  reopened: "Reopened",
  requested: "Requested",
  confirmed: "Confirmed",
  rescheduled: "Rescheduled",
  no_show: "No-show",
  answered: "Answered",
};

export const PRIORITIES = ["low", "normal", "high", "urgent"] as const;

export const CUSTOMER_TYPES = ["individual", "business", "church", "organization", "school", "academy", "nonprofit", "seller", "employer", "other"] as const;

export const SOURCES = ["public_website", "fockis_app", "physical_visit", "telephone", "email", "whatsapp", "fockis_message", "online_consultation", "referral", "admin_registration", "other"] as const;
/** Sources an administrator can choose when registering a request. */
export const ADMIN_SOURCES = ["physical_visit", "telephone", "email", "whatsapp", "fockis_message", "online_consultation", "referral", "admin_registration", "other"] as const;

export const TICKET_PLATFORMS = [
  "public_pages",
  "business_pages",
  "organization_pages",
  "church_pages",
  "academy",
  "marketplace",
  "seller_center",
  "employer_center",
  "live_streaming",
  "meetings",
  "messages",
  "payments",
  "billing",
  "subscriptions",
  "account_security",
  "mobile_apps",
  "smart_checkin",
  "organization_management",
  "notifications",
  "file_uploads",
  "other",
] as const;

export const TICKET_CATEGORIES = [
  "page_not_loading",
  "unable_to_save",
  "feature_not_working",
  "login_problem",
  "permission_problem",
  "payment_problem",
  "upload_problem",
  "missing_information",
  "display_problem",
  "security_concern",
  "other",
] as const;

/** Issue categories of the administrative ticket form (served by the API). */
export const ADMIN_TICKET_CATEGORIES = [
  "login_authentication",
  "account_access",
  "website_not_loading",
  "page_configuration",
  "organization_management",
  "business_management",
  "membership",
  "smart_checkin",
  "attendance",
  "marketplace",
  "product_upload",
  "payments_billing",
  "subscriptions",
  "academy",
  "courses_certificates",
  "meetings",
  "fockis_live",
  "messaging",
  "notifications",
  "file_uploads",
  "mobile_application",
  "security",
  "performance",
  "other_technical",
] as const;
export const ALL_TICKET_CATEGORIES = [...TICKET_CATEGORIES, ...ADMIN_TICKET_CATEGORIES.filter((c) => !(TICKET_CATEGORIES as readonly string[]).includes(c))] as const;
export const SECURITY_CATEGORIES = new Set(["security_concern", "security", "login_authentication"]);

export const FREQUENCIES = ["once", "occasionally", "frequently", "every_time", "unknown"] as const;
export const DEVICES = ["desktop", "laptop", "smartphone", "tablet", "smart_tv", "other"] as const;
export const IMPACTS = ["none", "low", "moderate", "high", "critical"] as const;
export const CURRENCIES = ["USD", "HTG", "EUR", "CAD", "DOP", "GBP"] as const;

/** What a ticket is about (step 2 of the administrative ticket form). */
export const ACCOUNT_TYPES = ["personal", "business", "church", "organization", "school", "academy", "seller", "employer", "creator", "public_page", "platform", "other"] as const;

/** Internal teams a request can be routed to (no people are implied). */
export const DEPARTMENTS = ["customer_services", "technical_support", "website_services", "design_branding", "marketing", "billing", "security", "academy_education"] as const;
export const ASSIGN_MODES = ["unassigned", "me", "staff", "department", "specialist", "super_admin"] as const;

/* ------------------------------------------------- delegated specialist access */

export const ACCESS_MODES = ["view_only", "inspect_repair", "module_admin"] as const;
export const ACCESS_PERMISSIONS = ["view_page", "inspect_configuration", "inspect_error_logs", "inspect_records", "repair_configuration", "test_functionality", "upload_files", "submit_report"] as const;
/** View-only access can never include changes. */
export const VIEW_ONLY_PERMISSIONS = new Set(["view_page", "inspect_configuration", "inspect_error_logs", "inspect_records", "submit_report"]);
export const ACCESS_DURATIONS = [30, 60, 240, 480, 1440] as const;
/** Longer than this (or module administration) needs a second Super Admin's approval. */
export const ACCESS_APPROVAL_MINUTES = 480;
export const ACCESS_MAX_MINUTES = 72 * 60;

/* -------------------------------------------------------------- escalation */

/**
 * Minutes without acknowledgment before each step: 1 reminder to the team,
 * 2 support managers, 3 Super Admins, 4 overdue. Urgent requests are faster.
 */
export const ESCALATION_MINUTES = { normal: [5, 10, 15, 30], urgent: [2, 5, 8, 15] } as const;

export const CONSULTATION_METHODS = ["telephone", "fockis_meeting", "online", "in_person", "other"] as const;

/**
 * Consultation type of a request sent from the Fockis Organizations Showcase
 * ("Request a Demonstration"). Listed under Support & Requests → Demonstration Requests.
 */
export const DEMO_CONSULTATION_TYPE = "Organization Demonstration";
export const DEMO_CATEGORIES = ["faith", "business", "nonprofit", "sports", "social", "civic", "clubs", "arts", "health", "youth", "technology", "environment", "other"] as const;
export const CONTACT_METHODS = ["email", "phone", "whatsapp", "any"] as const;
export const LANGUAGES = ["en", "fr", "ht", "es"] as const;

/** draft → published; "unavailable" (temporarily) and "coming_soon" are shown but take no requests. */
export const SERVICE_STATES = ["draft", "published", "unavailable", "coming_soon", "archived"] as const;
export const PRICING_MODES = ["free", "fixed", "hourly", "per_session", "consultation", "quote", "subscription"] as const;

/** Files customers and staff may attach (same rules as Help & Support). */
export const MAX_FILES_PER_UPLOAD = 8;
export const NOTIFICATION_TYPE = "SUPPORT";

/** Admin Center permissions (also listed in admin/rbac). */
export const SS = {
  VIEW: "services_support.view",
  MANAGE: "services_support.manage",
  REPLY: "services_support.reply",
  NOTES: "services_support.notes",
  CUSTOMERS: "services_support.customers",
  PAGE_EDIT: "services_support.page.edit",
  PAGE_PUBLISH: "services_support.page.publish",
  CATALOG: "services_support.catalog",
  EXPORT: "services_support.export",
  SETTINGS: "services_support.settings",
  CREATE_REQUEST: "services_support.requests.create",
  CREATE_TICKET: "services_support.tickets.create",
  ACCOUNTS_SEARCH: "services_support.accounts.search",
  ASSIGN: "services_support.assign",
  ESCALATE: "services_support.escalate",
  ACCOUNT_INSPECT: "services_support.accounts.inspect",
  ACCESS_GRANT: "services_support.access.grant",
  ACCESS_REVOKE: "services_support.access.revoke",
  AVAILABILITY: "services_support.availability.manage",
  APPOINTMENTS: "services_support.appointments.manage",
} as const;

/* ----------------------------------------------------------------- consent */

/** Changing any wording below requires a new version (stored with each record). */
export const CONSENT_VERSION = "2026-11-30";
export const CONSENT_KEYS = ["accuracy", "processing", "contact", "terms"] as const;
export const CONSENT_TEXT: Record<(typeof CONSENT_KEYS)[number] | "marketing", string> = {
  accuracy: "I confirm that the information provided is accurate to the best of my knowledge.",
  processing: "I authorize Fockis LLC to process the information provided for the purpose of evaluating and fulfilling my service request.",
  contact: "I authorize Fockis LLC to contact me regarding this request.",
  terms: "I acknowledge the Fockis Privacy Policy and applicable Service Terms.",
  marketing: "I agree to receive updates, tips and offers from Fockis.",
};
