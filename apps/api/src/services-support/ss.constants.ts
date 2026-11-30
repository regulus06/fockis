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

export const SOURCES = ["public_website", "fockis_app", "physical_visit", "telephone", "email", "whatsapp", "referral", "admin_registration", "other"] as const;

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

export const CONSULTATION_METHODS = ["telephone", "fockis_meeting", "online", "in_person", "other"] as const;
export const CONTACT_METHODS = ["email", "phone", "whatsapp", "any"] as const;
export const LANGUAGES = ["en", "fr", "ht", "es"] as const;

export const SERVICE_STATES = ["draft", "published", "archived"] as const;
export const PRICING_MODES = ["free", "fixed", "consultation", "quote"] as const;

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
} as const;
