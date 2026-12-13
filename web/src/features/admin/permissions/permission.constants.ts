// ============================================================
// FOCKIS ADMIN — PERMISSION CATALOGUE
// Single source of truth.
// Nothing outside this file should hardcode a permission string.
// ============================================================

export const PERMISSIONS = {
  // ============================================================
  // USERS
  // ============================================================

  USERS_VIEW: "users.view",
  USERS_VIEW_BASIC: "users.view_basic",
  USERS_VIEW_CONTACT: "users.view_contact",
  USERS_VIEW_SENSITIVE: "users.view_sensitive",
  USERS_VIEW_SECURITY: "users.view_security",
  USERS_VIEW_FINANCIAL: "users.view_financial",
  USERS_VIEW_DOCUMENTS: "users.view_documents",
  USERS_VIEW_PRIVATE_CONTENT: "users.view_private_content",
  USERS_CREATE: "users.create",
  USERS_EDIT: "users.edit",
  USERS_ACTIVATE: "users.activate",
  USERS_DEACTIVATE: "users.deactivate",
  USERS_SUSPEND: "users.suspend",
  USERS_BLOCK: "users.block",
  USERS_RESTORE: "users.restore",
  USERS_DELETE_REQUEST: "users.delete.request",
  USERS_DELETE_APPROVE: "users.delete.approve",
  USERS_DELETE_PERMANENT: "users.delete.permanent",
  USERS_FORCE_LOGOUT: "users.force_logout",
  USERS_RECOVERY: "users.recovery",

  // ============================================================
  // ADMINISTRATORS
  // ============================================================

  ADMINS_VIEW: "admins.view",
  ADMINS_CREATE: "admins.create",
  ADMINS_EDIT: "admins.edit",
  ADMINS_SUSPEND: "admins.suspend",
  ADMINS_DEACTIVATE: "admins.deactivate",
  ADMINS_RESTORE: "admins.restore",
  ADMINS_CHANGE_ROLE: "admins.change_role",

  // ============================================================
  // ROLES / PERMISSIONS
  // ============================================================

  ROLES_VIEW: "roles.view",
  ROLES_CREATE: "roles.create",
  ROLES_EDIT: "roles.edit",
  ROLES_DELETE: "roles.delete",

  PERMISSIONS_VIEW: "permissions.view",
  PERMISSIONS_ASSIGN: "permissions.assign",

  // ============================================================
  // MODERATION
  // ============================================================

  MODERATION_VIEW: "moderation.view",
  MODERATION_REVIEW: "moderation.review",
  MODERATION_RESTRICT: "moderation.restrict",
  MODERATION_RESTORE: "moderation.restore",
  MODERATION_ASSIGN: "moderation.assign",
  MODERATION_RESOLVE: "moderation.resolve",
  MODERATION_CONTENT_REMOVE: "moderation.content.remove",
  MODERATION_WARN: "moderation.warn",
  MODERATION_SUSPEND: "moderation.suspend",
  MODERATION_APPEALS: "moderation.appeals",
  MODERATION_SETTINGS: "moderation.settings",

  // ============================================================
  // SUPPORT
  // ============================================================

  SUPPORT_VIEW: "support.view",
  SUPPORT_CREATE: "support.create",
  SUPPORT_ASSIGN: "support.assign",
  SUPPORT_RESOLVE: "support.resolve",
  SUPPORT_RESPOND: "support.respond",
  SUPPORT_SETTINGS: "support.settings",
  HELP_CONTENT_MANAGE: "help.content.manage",

  // Official Fockis Services & Support Center (platform-level only; never
  // granted by organization, business or school roles).
  SERVICES_SUPPORT_VIEW: "services_support.view",
  SERVICES_SUPPORT_MANAGE: "services_support.manage",
  SERVICES_SUPPORT_REPLY: "services_support.reply",
  SERVICES_SUPPORT_NOTES: "services_support.notes",
  SERVICES_SUPPORT_CUSTOMERS: "services_support.customers",
  SERVICES_SUPPORT_PAGE_EDIT: "services_support.page.edit",
  SERVICES_SUPPORT_PAGE_PUBLISH: "services_support.page.publish",
  SERVICES_SUPPORT_CATALOG: "services_support.catalog",
  SERVICES_SUPPORT_EXPORT: "services_support.export",
  SERVICES_SUPPORT_SETTINGS: "services_support.settings",
  SERVICES_SUPPORT_CREATE_REQUEST: "services_support.requests.create",
  SERVICES_SUPPORT_CREATE_TICKET: "services_support.tickets.create",
  SERVICES_SUPPORT_ACCOUNTS_SEARCH: "services_support.accounts.search",
  SERVICES_SUPPORT_ASSIGN: "services_support.assign",
  SERVICES_SUPPORT_ESCALATE: "services_support.escalate",
  SERVICES_SUPPORT_ACCOUNT_INSPECT: "services_support.accounts.inspect",
  SERVICES_SUPPORT_ACCESS_GRANT: "services_support.access.grant",
  SERVICES_SUPPORT_ACCESS_REVOKE: "services_support.access.revoke",
  // Personal Workspace Management (personal_workspace.*)
  WORKSPACE_VIEW: "personal_workspace.view",
  WORKSPACE_AVAILABILITY: "personal_workspace.availability",
  WORKSPACE_FEATURES: "personal_workspace.features",
  WORKSPACE_POLICIES: "personal_workspace.policies",
  WORKSPACE_USERS: "personal_workspace.users",
  WORKSPACE_ENTITLEMENTS: "personal_workspace.entitlements",
  WORKSPACE_LIMITS: "personal_workspace.limits",
  WORKSPACE_EMAIL_OPS: "personal_workspace.email_ops",
  WORKSPACE_RETRY_JOBS: "personal_workspace.retry_jobs",
  WORKSPACE_REMINDERS: "personal_workspace.reminders",
  WORKSPACE_TEMPLATES: "personal_workspace.templates",
  WORKSPACE_SELECTIONS: "personal_workspace.selections",
  WORKSPACE_AUDIT: "personal_workspace.audit",
  SERVICES_SUPPORT_AVAILABILITY: "services_support.availability.manage",
  SERVICES_SUPPORT_APPOINTMENTS: "services_support.appointments.manage",

  // ============================================================
  // MAPS
  // ============================================================

  MAP_ADDRESSES_VIEW: "map.addresses.view",
  MAP_ADDRESSES_VERIFY: "map.addresses.verify",
  MAP_ADMIN_VIEW: "map.admin.view",
  MAP_REPORTS_VIEW: "map.reports.view",
  MAP_REPORTS_MODERATE: "map.reports.moderate",
  MAP_DELIVERY_VIEW: "map.delivery.view",
  MAP_DELIVERY_MANAGE: "map.delivery.manage",
  MAP_COURIERS_REVIEW: "map.couriers.review",
  MAP_DELIVERY_IDENTITY_VIEW: "map.delivery.identity.view",

  // ============================================================
  // ACADEMY
  // ============================================================

  ACADEMY_VIEW: "academy.view",
  ACADEMY_MANAGE: "academy.manage",

  // ============================================================
  // DOMAINS (Fockis domain prices & fees)
  // ============================================================

  DOMAINS_VIEW: "domains.view",
  DOMAINS_MANAGE: "domains.manage",

  // ============================================================
  // CAREERS (employers, job posts, employer plans)
  // ============================================================

  CAREERS_VIEW: "careers.view",
  CAREERS_MANAGE: "careers.manage",

  // ============================================================
  // LEGAL & EVIDENCE (restricted)
  // ============================================================

  LEGAL_VIEW: "legal.view",
  LEGAL_EVIDENCE_VIEW: "legal.evidence.view",
  LEGAL_EVIDENCE_PRESERVE: "legal.evidence.preserve",
  LEGAL_EVIDENCE_EXPORT: "legal.evidence.export",
  LEGAL_HOLDS_MANAGE: "legal.holds.manage",
  LEGAL_REQUESTS_MANAGE: "legal.requests.manage",
  LEGAL_REQUESTS_APPROVE: "legal.requests.approve",
  LEGAL_RETENTION_MANAGE: "legal.retention.manage",
  LEGAL_AUDIT_VIEW: "legal.audit.view",
  LEGAL_DELETIONS_VIEW: "legal.deletions.view",

  // ============================================================
  // POLICY & COMPLIANCE
  // ============================================================

  POLICY_VIEW: "policy.view",
  POLICY_EDIT: "policy.edit",
  POLICY_REVIEW: "policy.review",
  POLICY_PUBLISH: "policy.publish",
  POLICY_RULES_MANAGE: "policy.rules.manage",
  POLICY_ACCEPTANCE_VIEW: "policy.acceptance.view",
  POLICY_AUDIT_VIEW: "policy.audit.view",
  POLICY_SETTINGS: "policy.settings",

  // ============================================================
  // MARKETPLACE
  // ============================================================

  MARKETPLACE_VIEW: "marketplace.view",
  MARKETPLACE_PRODUCTS_VIEW: "marketplace.products.view",
  MARKETPLACE_PRODUCTS_APPROVE: "marketplace.products.approve",
  MARKETPLACE_PRODUCTS_REJECT: "marketplace.products.reject",
  MARKETPLACE_PRODUCTS_REMOVE: "marketplace.products.remove",
  MARKETPLACE_SELLERS_VIEW: "marketplace.sellers.view",
  MARKETPLACE_SELLERS_APPROVE: "marketplace.sellers.approve",
  MARKETPLACE_SELLERS_SUSPEND: "marketplace.sellers.suspend",
  MARKETPLACE_ORDERS_VIEW: "marketplace.orders.view",
  MARKETPLACE_ORDERS_MANAGE: "marketplace.orders.manage",
  MARKETPLACE_DISPUTES_MANAGE: "marketplace.disputes.manage",
  MARKETPLACE_REVIEWS_MANAGE: "marketplace.reviews.manage",

  // ============================================================
  // SHIPPING
  // ============================================================

  SHIPPING_VIEW: "shipping.view",
  SHIPPING_MANAGE: "shipping.manage",

  // ============================================================
  // FINANCE
  // ============================================================

  FINANCE_VIEW: "finance.view",
  FINANCE_TRANSACTIONS: "finance.transactions",
  FINANCE_REFUNDS: "finance.refunds",
  FINANCE_PAYOUTS: "finance.payouts",
  FINANCE_EARNINGS: "finance.earnings",

  // ============================================================
  // PAYMENTS
  // ============================================================

  PAYMENTS_VIEW: "payments.view",
  PAYMENTS_MANAGE: "payments.manage",
  PAYMENTS_REFUNDS: "payments.refunds",

  // ============================================================
  // SUBSCRIPTIONS
  // ============================================================

  SUBSCRIPTIONS_VIEW: "subscriptions.view",
  SUBSCRIPTIONS_MANAGE: "subscriptions.manage",
  SUBSCRIPTIONS_PLANS_MANAGE: "subscriptions.plans.manage",

  // ============================================================
  // GIFTS
  // ============================================================

  GIFTS_VIEW: "gifts.view",
  GIFTS_MANAGE: "gifts.manage",
  GIFTS_TRANSACTIONS: "gifts.transactions",
  // Gifts & Coins Management (granular; financial actions are separate)
  GIFTS_SETTINGS_MANAGE: "gifts.settings.manage",
  GIFTS_FEATURES_MANAGE: "gifts.features.manage",
  GIFTS_CATALOG_MANAGE: "gifts.catalog.manage",
  GIFTS_PACKAGES_MANAGE: "gifts.packages.manage",
  GIFTS_WALLETS_REVIEW: "gifts.wallets.review",
  GIFTS_USERS_RESTRICT: "gifts.users.restrict",
  GIFTS_TRANSACTIONS_VIEW: "gifts.transactions.view",
  GIFTS_COMMISSIONS_MANAGE: "gifts.commissions.manage",
  GIFTS_RISK_REVIEW: "gifts.risk.review",
  GIFTS_RECONCILIATION_VIEW: "gifts.reconciliation.view",
  GIFTS_REPORTS_EXPORT: "gifts.reports.export",
  GIFTS_AUDIT_VIEW: "gifts.audit.view",

  // ============================================================
  // PORTFOLIO
  // ============================================================

  PORTFOLIO_VIEW: "portfolio.view",
  PORTFOLIO_MODERATE: "portfolio.moderate",
  PORTFOLIO_FEATURE: "portfolio.feature",
  PORTFOLIO_SETTINGS_MANAGE: "portfolio.settings.manage",

  // ============================================================
  // MARKETING
  // ============================================================

  MARKETING_VIEW: "marketing.view",
  MARKETING_CAMPAIGNS: "marketing.campaigns",
  MARKETING_ADS: "marketing.ads",
  MARKETING_APPROVE: "marketing.approve",
  MARKETING_REJECT: "marketing.reject",
  MARKETING_ANALYTICS: "marketing.analytics",

  // ============================================================
  // LIVE
  // ============================================================

  LIVE_VIEW: "live.view",
  LIVE_MODERATE: "live.moderate",
  LIVE_REMOVE: "live.remove",
  LIVE_REPORTS: "live.reports",

  // ============================================================
  // MEETINGS
  // ============================================================

  MEETINGS_VIEW: "meetings.view",
  MEETINGS_MANAGE: "meetings.manage",
  MEETINGS_REPORTS: "meetings.reports",

  // ============================================================
  // REAL ESTATE
  // ============================================================

  REALESTATE_VIEW: "realestate.view",
  REALESTATE_MANAGE: "realestate.manage",
  REALESTATE_APPROVE: "realestate.approve",

  // ============================================================
  // DOCUMENTS
  // ============================================================

  DOCUMENTS_VIEW: "documents.view",
  DOCUMENTS_MANAGE: "documents.manage",
  DOCUMENTS_REVIEW: "documents.review",

  // ============================================================
  // DESIGN
  // ============================================================

  DESIGN_VIEW: "design.view",
  DESIGN_TEMPLATES: "design.templates",
  DESIGN_REVIEW: "design.review",
  DESIGN_REMOVE: "design.remove",

  // ============================================================
  // PLAYLISTS
  // ============================================================

  PLAYLISTS_VIEW: "playlists.view",
  PLAYLISTS_MANAGE: "playlists.manage",

  // ============================================================
  // REVIEWS
  // ============================================================

  REVIEWS_VIEW: "reviews.view",
  REVIEWS_MANAGE: "reviews.manage",

  // ============================================================
  // ANALYTICS
  // ============================================================

  ANALYTICS_VIEW: "analytics.view",

  // ============================================================
  // SECURITY
  // ============================================================

  SECURITY_VIEW: "security.view",
  SECURITY_SESSIONS: "security.sessions",
  SECURITY_EVENTS: "security.events",
  SECURITY_POLICIES: "security.policies",
  SECURITY_MANAGE: "security.manage",
  SECURITY_POLICIES_MANAGE: "security.policies.manage",
  SECURITY_SESSIONS_MANAGE: "security.sessions.manage",
  SECURITY_MFA_MANAGE: "security.mfa.manage",
  SECURITY_AUDIT_VIEW: "security.audit.view",
  SECURITY_ORG_DEFAULTS_MANAGE: "security.org_defaults.manage",
  SECURITY_ACCOUNT_RECOVERY: "security.account_recovery",

  // ============================================================
  // AUDIT
  // ============================================================

  AUDIT_VIEW: "audit.view",

  // ============================================================
  // SYSTEM
  // ============================================================

  SYSTEM_VIEW: "system.view",
  SYSTEM_SETTINGS: "system.settings",
  SYSTEM_FEATURES: "system.features",

  // ============================================================
  // EMERGENCY
  // ============================================================

  EMERGENCY_VIEW: "emergency.view",
  EMERGENCY_EXECUTE: "emergency.execute",

  // ============================================================
  // FOCKIS AI / VAPI
  // ============================================================

  AI_VIEW: "ai.view",
  AI_MANAGE: "ai.manage",

  AI_MANAGE_PLANS: "ai.plans.manage",
  AI_MANAGE_USERS: "ai.users.manage",
  AI_MANAGE_CONVERSATIONS: "ai.conversations.manage",
  AI_MANAGE_TOOLS: "ai.tools.manage",

  AI_RECOMMENDATIONS: "ai.recommendations",
  AI_SPECIAL_ADS: "ai.special_ads",

  AI_VIEW_USAGE: "ai.usage.view",

  AI_SETTINGS: "ai.settings",

  AI_VAPI_VIEW: "ai.vapi.view",
  AI_VAPI_MANAGE: "ai.vapi.manage",

  AI_MODERATE: "ai.moderate",

  AI_SYSTEM_CONTROL: "ai.system.control",
} as const;

export type PermissionKey = keyof typeof PERMISSIONS;

export type PermissionValue =
  (typeof PERMISSIONS)[PermissionKey];

export const ALL_PERMISSIONS: PermissionValue[] =
  Object.values(PERMISSIONS);

/**
 * Actions that always require the admin to type a reason
 * before proceeding.
 */
export const REASON_REQUIRED_ACTIONS = new Set<string>([
  "BLOCK",
  "DEACTIVATE",
  "SUSPEND",
  "RESTORE",
  "VIEW_SENSITIVE",
  "PERMANENT_DELETE",
  "FORCE_LOGOUT",
  "CHANGE_ADMIN_ROLE",
  "CHANGE_PERMISSIONS",
  "EMERGENCY_ACTION",
]);