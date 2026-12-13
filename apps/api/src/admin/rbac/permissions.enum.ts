export enum Permission {
  // ========================================================================
  // USERS — GENERAL
  // ========================================================================

  USER_READ = "user:read",
  USER_WRITE = "user:write",
  USER_DELETE = "user:delete",

  // ========================================================================
  // USERS — ADMINISTRATION
  // ========================================================================

  /**
   * View the Users Administration dashboard/list.
   */
  USERS_VIEW = "users.view",

  /**
   * View a user's detailed administrative profile.
   */
  USERS_DETAILS_VIEW = "users.details.view",

  /**
   * Manage general user information.
   */
  USERS_MANAGE = "users.manage",

  /**
   * Update a user's profile from administration.
   */
  USERS_PROFILE_MANAGE = "users.profile.manage",

  /**
   * Change account status.
   */
  USERS_STATUS_MANAGE = "users.status.manage",

  /**
   * Assign/change a user's system or custom administrative role.
   */
  USERS_ROLES_MANAGE = "users.roles.manage",

  /**
   * Assign/remove direct user permissions.
   */
  USERS_PERMISSIONS_MANAGE = "users.permissions.manage",

  /**
   * Manage account verification.
   */
  USERS_VERIFICATION_MANAGE = "users.verification.manage",

  /**
   * Manage premium/subscription status.
   */
  USERS_PREMIUM_MANAGE = "users.premium.manage",

  /**
   * Manage Fockis ID access.
   */
  USERS_FOCKIS_ID_MANAGE = "users.fockis_id.manage",

  /**
   * Lock user accounts.
   */
  USERS_LOCK = "users.lock",

  /**
   * Unlock user accounts.
   */
  USERS_UNLOCK = "users.unlock",

  /**
   * Force a password change.
   */
  USERS_FORCE_PASSWORD_CHANGE =
    "users.force_password_change",

  /**
   * Reset a user's password.
   */
  USERS_RESET_PASSWORD =
    "users.reset_password",

  /**
   * Export user data.
   */
  USERS_EXPORT = "users.export",

  /**
   * Delete users.
   *
   * This is a highly sensitive permission.
   */
  USERS_DELETE = "users.delete",

  /**
   * Perform bulk administrative actions.
   */
  USERS_BULK_MANAGE = "users.bulk.manage",

  // ========================================================================
  // USERS — DATA SECTIONS
  // ========================================================================

  /**
   * View user activity.
   */
  USERS_ACTIVITY_VIEW = "users.activity.view",

  /**
   * View user messages.
   */
  USERS_MESSAGES_VIEW = "users.messages.view",

  /**
   * View user bookings.
   */
  USERS_BOOKINGS_VIEW = "users.bookings.view",

  /**
   * View user payment information.
   */
  USERS_PAYMENTS_VIEW = "users.payments.view",

  /**
   * View user reports.
   */
  USERS_REPORTS_VIEW = "users.reports.view",

  /**
   * View user's domain information.
   */
  USERS_DOMAINS_VIEW = "users.domains.view",

  /**
   * View user security information.
   */
  USERS_SECURITY_VIEW = "users.security.view",

  // ========================================================================
  // CONTENT
  // ========================================================================

  POST_MODERATE = "post:moderate",

  // ========================================================================
  // ADMINISTRATION
  // ========================================================================

  ADMIN_READ = "admin:read",
  ADMIN_WRITE = "admin:write",

  // ========================================================================
  // ADMINISTRATOR MANAGEMENT
  // ========================================================================

  ADMINISTRATORS_VIEW =
    "administrators.view",

  ADMINISTRATORS_CREATE =
    "administrators.create",

  ADMINISTRATORS_UPDATE =
    "administrators.update",

  ADMINISTRATORS_DELETE =
    "administrators.delete",

  ADMINISTRATORS_ROLES_MANAGE =
    "administrators.roles.manage",

  // ========================================================================
  // MARKETPLACE
  // ========================================================================

  MARKETPLACE_MANAGE =
    "marketplace:manage",

  MARKETPLACE_VIEW =
    "marketplace.view",

  MARKETPLACE_PRODUCTS_VIEW =
    "marketplace.products.view",

  MARKETPLACE_PRODUCTS_MANAGE =
    "marketplace.products.manage",

  MARKETPLACE_ORDERS_VIEW =
    "marketplace.orders.view",

  MARKETPLACE_ORDERS_MANAGE =
    "marketplace.orders.manage",

  MARKETPLACE_SELLERS_VIEW =
    "marketplace.sellers.view",

  MARKETPLACE_SELLERS_MANAGE =
    "marketplace.sellers.manage",

  MARKETPLACE_REVIEWS_MANAGE =
    "marketplace.reviews.manage",

  // ========================================================================
  // FINANCE
  // ========================================================================

  FINANCE_VIEW =
    "finance.view",

  FINANCE_PAYOUTS_MANAGE =
    "finance.payouts.manage",

  FINANCE_SUBSCRIPTIONS_VIEW =
    "finance.subscriptions.view",

  // ========================================================================
  // GIFTS & COINS (Admin Center → Gifts & Coins Management)
  // Financial actions are separate permissions so duties can be split.
  // ========================================================================

  GIFTS_VIEW = "gifts.view",
  GIFTS_SETTINGS_MANAGE = "gifts.settings.manage",
  GIFTS_FEATURES_MANAGE = "gifts.features.manage",
  GIFTS_CATALOG_MANAGE = "gifts.catalog.manage",
  GIFTS_PACKAGES_MANAGE = "gifts.packages.manage",
  GIFTS_WALLETS_REVIEW = "gifts.wallets.review",
  GIFTS_USERS_RESTRICT = "gifts.users.restrict",
  GIFTS_TRANSACTIONS_VIEW = "gifts.transactions.view",
  GIFTS_COMMISSIONS_MANAGE = "gifts.commissions.manage",
  GIFTS_RISK_REVIEW = "gifts.risk.review",
  GIFTS_RECONCILIATION_VIEW = "gifts.reconciliation.view",
  GIFTS_REPORTS_EXPORT = "gifts.reports.export",
  GIFTS_AUDIT_VIEW = "gifts.audit.view",

  // ========================================================================
  // PORTFOLIO (Admin Center → Portfolio Management)
  // ========================================================================

  PORTFOLIO_VIEW = "portfolio.view",
  PORTFOLIO_MODERATE = "portfolio.moderate",
  PORTFOLIO_FEATURE = "portfolio.feature",
  PORTFOLIO_SETTINGS_MANAGE = "portfolio.settings.manage",

  // ========================================================================
  // AI
  // ========================================================================

  AI_VIEW =
    "ai.view",

  AI_MANAGE =
    "ai.manage",

  // ========================================================================
  // MUSIC
  // ========================================================================

  MUSIC_VIEW =
    "music.view",

  MUSIC_RULES_MANAGE =
    "music.rules.manage",

  MUSIC_CREATORS_MANAGE =
    "music.creators.manage",

  // ========================================================================
  // TRAVEL
  // ========================================================================

  TRAVEL_VIEW =
    "travel.view",

  TRAVEL_MANAGE =
    "travel.manage",

  // ========================================================================
  // PLATFORM
  // ========================================================================

  MESSAGES_MANAGE =
    "messages.manage",

  LIVE_MANAGE =
    "live.manage",

  MEETINGS_MANAGE =
    "meetings.manage",

  REALESTATE_MANAGE =
    "realestate.manage",

  DOCUMENTS_MANAGE =
    "documents.manage",

  DESIGN_MANAGE =
    "design.manage",

  PLAYLISTS_MANAGE =
    "playlists.manage",

  // ========================================================================
  // MODERATION
  // ========================================================================

  MODERATION_VIEW =
    "moderation.view",

  MODERATION_MANAGE =
    "moderation.manage",

  MODERATION_REVIEW = "moderation.review",
  MODERATION_ASSIGN = "moderation.assign",
  MODERATION_RESOLVE = "moderation.resolve",
  MODERATION_CONTENT_REMOVE = "moderation.content.remove",
  MODERATION_WARN = "moderation.warn",
  MODERATION_RESTRICT = "moderation.restrict",
  MODERATION_SUSPEND = "moderation.suspend",
  MODERATION_RESTORE = "moderation.restore",
  MODERATION_APPEALS = "moderation.appeals",
  MODERATION_SETTINGS = "moderation.settings",

  // ========================================================================
  // HELP & SUPPORT (feedback, tickets, live chat, help articles)
  // ========================================================================

  SUPPORT_VIEW = "support.view",
  SUPPORT_RESPOND = "support.respond",
  SUPPORT_ASSIGN = "support.assign",
  SUPPORT_RESOLVE = "support.resolve",
  SUPPORT_SETTINGS = "support.settings",
  HELP_CONTENT_MANAGE = "help.content.manage",

  // ========================================================================
  // OFFICIAL FOCKIS SERVICES & SUPPORT CENTER (platform scope)
  // ========================================================================

  SERVICES_SUPPORT_VIEW = "services_support.view",
  SERVICES_SUPPORT_MANAGE = "services_support.manage",
  SERVICES_SUPPORT_REPLY = "services_support.reply",
  SERVICES_SUPPORT_NOTES = "services_support.notes",
  SERVICES_SUPPORT_CUSTOMERS = "services_support.customers",
  SERVICES_SUPPORT_PAGE_EDIT = "services_support.page.edit",
  SERVICES_SUPPORT_PAGE_PUBLISH = "services_support.page.publish",
  SERVICES_SUPPORT_CATALOG = "services_support.catalog",
  SERVICES_SUPPORT_EXPORT = "services_support.export",
  SERVICES_SUPPORT_SETTINGS = "services_support.settings",
  SERVICES_SUPPORT_CREATE_REQUEST = "services_support.requests.create",
  SERVICES_SUPPORT_CREATE_TICKET = "services_support.tickets.create",
  SERVICES_SUPPORT_ACCOUNTS_SEARCH = "services_support.accounts.search",
  SERVICES_SUPPORT_ASSIGN = "services_support.assign",
  SERVICES_SUPPORT_ESCALATE = "services_support.escalate",
  SERVICES_SUPPORT_ACCOUNT_INSPECT = "services_support.accounts.inspect",
  SERVICES_SUPPORT_ACCESS_GRANT = "services_support.access.grant",
  SERVICES_SUPPORT_ACCESS_REVOKE = "services_support.access.revoke",
  SERVICES_SUPPORT_AVAILABILITY = "services_support.availability.manage",
  SERVICES_SUPPORT_APPOINTMENTS = "services_support.appointments.manage",

  // ========================================================================
  // MAPS — Smart Address verification
  // ========================================================================

  MAP_ADDRESSES_VIEW = "map.addresses.view",
  MAP_ADDRESSES_VERIFY = "map.addresses.verify",
  MAP_ADMIN_VIEW = "map.admin.view",
  MAP_REPORTS_VIEW = "map.reports.view",
  MAP_REPORTS_MODERATE = "map.reports.moderate",
  MAP_DELIVERY_VIEW = "map.delivery.view",
  MAP_DELIVERY_MANAGE = "map.delivery.manage",
  MAP_COURIERS_REVIEW = "map.couriers.review",
  MAP_DELIVERY_IDENTITY_VIEW = "map.delivery.identity.view",

  // ========================================================================
  // ACADEMY — classes, seminars, schools, certificates, learner accounts
  // ========================================================================

  ACADEMY_VIEW = "academy.view",
  ACADEMY_MANAGE = "academy.manage",

  // ========================================================================
  // CAREERS — employers (approve, reject, block), jobs, employer plans
  // ========================================================================

  CAREERS_VIEW = "careers.view",
  CAREERS_MANAGE = "careers.manage",

  // ========================================================================
  // LEGAL & EVIDENCE (restricted: not granted to ordinary admins)
  // ========================================================================

  LEGAL_VIEW = "legal.view",
  LEGAL_EVIDENCE_VIEW = "legal.evidence.view",
  LEGAL_EVIDENCE_PRESERVE = "legal.evidence.preserve",
  LEGAL_EVIDENCE_EXPORT = "legal.evidence.export",
  LEGAL_HOLDS_MANAGE = "legal.holds.manage",
  LEGAL_REQUESTS_MANAGE = "legal.requests.manage",
  LEGAL_REQUESTS_APPROVE = "legal.requests.approve",
  LEGAL_RETENTION_MANAGE = "legal.retention.manage",
  LEGAL_AUDIT_VIEW = "legal.audit.view",
  LEGAL_DELETIONS_VIEW = "legal.deletions.view",

  // ========================================================================
  // POLICY & COMPLIANCE
  // ========================================================================

  POLICY_VIEW = "policy.view",
  POLICY_EDIT = "policy.edit",
  POLICY_REVIEW = "policy.review",
  POLICY_PUBLISH = "policy.publish",
  POLICY_RULES_MANAGE = "policy.rules.manage",
  POLICY_ACCEPTANCE_VIEW = "policy.acceptance.view",
  POLICY_AUDIT_VIEW = "policy.audit.view",
  POLICY_SETTINGS = "policy.settings",

  // ========================================================================
  // SECURITY
  // ========================================================================

  SECURITY_VIEW =
    "security.view",

  SECURITY_MANAGE =
    "security.manage",

  SECURITY_POLICIES_MANAGE =
    "security.policies.manage",

  SECURITY_SESSIONS_MANAGE =
    "security.sessions.manage",

  SECURITY_MFA_MANAGE =
    "security.mfa.manage",

  SECURITY_AUDIT_VIEW =
    "security.audit.view",

  SECURITY_ORG_DEFAULTS_MANAGE =
    "security.org_defaults.manage",

  SECURITY_ACCOUNT_RECOVERY =
    "security.account_recovery",

  // ========================================================================
  // AUDIT
  // ========================================================================

  VIEW_AUDIT =
    "audit:view",

  AUDIT_VIEW =
    "audit.view",

  // ========================================================================
  // DOMAINS
  // ========================================================================

  DOMAINS_VIEW =
    "domains.view",

  DOMAINS_MANAGE =
    "domains.manage",

  // ========================================================================
  // SYSTEM
  // ========================================================================

  SYSTEM_SETTINGS_MANAGE =
    "system.settings.manage",

  // ========================================================================
  // DESTRUCTIVE / SYSTEM
  // ========================================================================

  DELETE_USER =
    "delete:user",

  DELETE_POST =
    "delete:post",

  DELETE_MEDIA =
    "delete:media",

  DELETE_DB =
    "delete:db",

  SYSTEM_CLEANUP =
    "system:cleanup",

  // ========================================================================
  // MARKETING
  // ========================================================================

  MARKETING_VIEW =
    "marketing.view",

  MARKETING_MANAGE =
    "marketing.manage",

  MARKETING_CAMPAIGN_VIEW =
    "marketing.campaign.view",

  MARKETING_CAMPAIGN_CREATE =
    "marketing.campaign.create",

  MARKETING_CAMPAIGN_EDIT =
    "marketing.campaign.edit",

  MARKETING_CAMPAIGN_APPROVE =
    "marketing.campaign.approve",

  MARKETING_CAMPAIGN_PUBLISH =
    "marketing.campaign.publish",

  MARKETING_CAMPAIGN_REJECT =
    "marketing.campaign.reject",

  MARKETING_CAMPAIGN_PAUSE =
    "marketing.campaign.pause",

  MARKETING_CAMPAIGN_RESUME =
    "marketing.campaign.resume",

  MARKETING_CAMPAIGN_BLOCK =
    "marketing.campaign.block",

  MARKETING_CAMPAIGN_UNBLOCK =
    "marketing.campaign.unblock",

  MARKETING_CAMPAIGN_ARCHIVE =
    "marketing.campaign.archive",

  MARKETING_AD_VIEW =
    "marketing.ad.view",

  MARKETING_AD_CREATE =
    "marketing.ad.create",

  MARKETING_AD_EDIT =
    "marketing.ad.edit",

  MARKETING_AD_APPROVE =
    "marketing.ad.approve",

  MARKETING_AD_PUBLISH =
    "marketing.ad.publish",

  MARKETING_AD_REJECT =
    "marketing.ad.reject",

  MARKETING_AD_PAUSE =
    "marketing.ad.pause",

  MARKETING_AD_RESUME =
    "marketing.ad.resume",

  MARKETING_AD_BLOCK =
    "marketing.ad.block",

  MARKETING_AD_UNBLOCK =
    "marketing.ad.unblock",

  MARKETING_AD_ARCHIVE =
    "marketing.ad.archive",

  MARKETING_ADVERTISER_VIEW =
    "marketing.advertiser.view",

  MARKETING_AUDIENCE_VIEW =
    "marketing.audience.view",

  MARKETING_PLACEMENT_VIEW =
    "marketing.placement.view",

  MARKETING_ANALYTICS_VIEW =
    "marketing.analytics.view",

  MARKETING_BILLING_VIEW =
    "marketing.billing.view",

  MARKETING_WORKFLOW_VIEW =
    "marketing.workflow.view",

  MARKETING_WORKFLOW_EDIT =
    "marketing.workflow.edit",

  MARKETING_AUDIT_VIEW =
    "marketing.audit.view",

  // ========================================================================
  // PERSONAL WORKSPACE (App Admin Center → Personal Workspace Management)
  // Operational management only: no access to users' private records.
  // ========================================================================

  WORKSPACE_VIEW = "personal_workspace.view",
  WORKSPACE_AVAILABILITY = "personal_workspace.availability",
  WORKSPACE_FEATURES = "personal_workspace.features",
  WORKSPACE_POLICIES = "personal_workspace.policies",
  WORKSPACE_USERS = "personal_workspace.users",
  WORKSPACE_ENTITLEMENTS = "personal_workspace.entitlements",
  WORKSPACE_LIMITS = "personal_workspace.limits",
  WORKSPACE_EMAIL_OPS = "personal_workspace.email_ops",
  WORKSPACE_RETRY_JOBS = "personal_workspace.retry_jobs",
  WORKSPACE_REMINDERS = "personal_workspace.reminders",
  WORKSPACE_TEMPLATES = "personal_workspace.templates",
  WORKSPACE_SELECTIONS = "personal_workspace.selections",
  WORKSPACE_AUDIT = "personal_workspace.audit",
}
