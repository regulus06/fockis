import { Permission } from "./permissions.enum";
import { Role } from "./roles.enum";

/**
 * System role → baseline permissions.
 *
 * Important:
 * - USER receives no administrative permissions.
 * - MODERATOR receives moderation/audit permissions only.
 * - ADMIN receives normal administrative/marketing permissions.
 * - SUPER_ADMIN receives the complete permission catalog.
 *
 * Highly destructive/system permissions such as DELETE_DB and
 * SYSTEM_CLEANUP remain restricted to SUPER_ADMIN.
 */
export const RolePermissions: Record<Role, Permission[]> = {
  // ========================================================================
  // USER
  // ========================================================================

  [Role.USER]: [],

  // ========================================================================
  // MODERATOR
  // ========================================================================

  [Role.MODERATOR]: [
    Permission.VIEW_AUDIT,
    Permission.POST_MODERATE,

    // Reports & moderation (account suspension and settings stay with admins)
    Permission.MODERATION_VIEW,
    Permission.MODERATION_REVIEW,
    Permission.MODERATION_ASSIGN,
    Permission.MODERATION_RESOLVE,
    Permission.MODERATION_CONTENT_REMOVE,
    Permission.MODERATION_WARN,
    Permission.MODERATION_RESTRICT,
    Permission.MODERATION_RESTORE,
    Permission.MODERATION_APPEALS,

    // Help & Support: moderators could already answer tickets; keep that.
    Permission.SUPPORT_VIEW,
    Permission.SUPPORT_RESPOND,
    Permission.SUPPORT_RESOLVE,
  ],

  // ========================================================================
  // ADMIN
  // ========================================================================

  [Role.ADMIN]: [
    // ----------------------------------------------------------------------
    // General administration / audit
    // ----------------------------------------------------------------------

    Permission.VIEW_AUDIT,

    // ----------------------------------------------------------------------
    // Content moderation
    // ----------------------------------------------------------------------

    Permission.DELETE_POST,
    Permission.DELETE_MEDIA,

    // ----------------------------------------------------------------------
    // Marketing overview
    // ----------------------------------------------------------------------

    Permission.MARKETING_VIEW,

    // ----------------------------------------------------------------------
    // Campaigns
    // ----------------------------------------------------------------------

    Permission.MARKETING_CAMPAIGN_VIEW,
    Permission.MARKETING_CAMPAIGN_CREATE,
    Permission.MARKETING_CAMPAIGN_EDIT,
    Permission.MARKETING_CAMPAIGN_APPROVE,
    Permission.MARKETING_CAMPAIGN_PUBLISH,
    Permission.MARKETING_CAMPAIGN_REJECT,
    Permission.MARKETING_CAMPAIGN_PAUSE,
    Permission.MARKETING_CAMPAIGN_RESUME,
    Permission.MARKETING_CAMPAIGN_BLOCK,
    Permission.MARKETING_CAMPAIGN_UNBLOCK,
    Permission.MARKETING_CAMPAIGN_ARCHIVE,

    // ----------------------------------------------------------------------
    // Advertisements
    // ----------------------------------------------------------------------

    Permission.MARKETING_AD_VIEW,
    Permission.MARKETING_AD_CREATE,
    Permission.MARKETING_AD_EDIT,
    Permission.MARKETING_AD_APPROVE,
    Permission.MARKETING_AD_PUBLISH,
    Permission.MARKETING_AD_REJECT,
    Permission.MARKETING_AD_PAUSE,
    Permission.MARKETING_AD_RESUME,
    Permission.MARKETING_AD_BLOCK,
    Permission.MARKETING_AD_UNBLOCK,
    Permission.MARKETING_AD_ARCHIVE,

    // ----------------------------------------------------------------------
    // Marketing administration
    // ----------------------------------------------------------------------

    Permission.MARKETING_ADVERTISER_VIEW,
    Permission.MARKETING_AUDIENCE_VIEW,
    Permission.MARKETING_PLACEMENT_VIEW,
    Permission.MARKETING_ANALYTICS_VIEW,
    Permission.MARKETING_BILLING_VIEW,

    // ----------------------------------------------------------------------
    // Marketing workflow
    // ----------------------------------------------------------------------

    Permission.MARKETING_WORKFLOW_VIEW,
    Permission.MARKETING_WORKFLOW_EDIT,

    // ----------------------------------------------------------------------
    // Marketing audit
    // ----------------------------------------------------------------------

    Permission.MARKETING_AUDIT_VIEW,

    // ----------------------------------------------------------------------
    // Reports & moderation
    // ----------------------------------------------------------------------

    Permission.MODERATION_VIEW,
    Permission.MODERATION_MANAGE,
    Permission.MODERATION_REVIEW,
    Permission.MODERATION_ASSIGN,
    Permission.MODERATION_RESOLVE,
    Permission.MODERATION_CONTENT_REMOVE,
    Permission.MODERATION_WARN,
    Permission.MODERATION_RESTRICT,
    Permission.MODERATION_SUSPEND,
    Permission.MODERATION_RESTORE,
    Permission.MODERATION_APPEALS,
    Permission.MODERATION_SETTINGS,

    // Help & Support
    Permission.SUPPORT_VIEW,
    Permission.SUPPORT_RESPOND,
    Permission.SUPPORT_ASSIGN,
    Permission.SUPPORT_RESOLVE,
    Permission.SUPPORT_SETTINGS,
    Permission.HELP_CONTENT_MANAGE,

    // Gifts & Coins: read-only overview for administrators. Prices, payouts,
    // restrictions, wallets and exports need a custom role (or super admin),
    // so regular staff never get financial powers automatically.
    Permission.GIFTS_VIEW,
    Permission.GIFTS_AUDIT_VIEW,

    // Portfolio: reviewing, moderating and featuring public content. Discovery
    // and homepage settings stay with super admins or a custom role.
    Permission.PORTFOLIO_VIEW,
    Permission.PORTFOLIO_MODERATE,
    Permission.PORTFOLIO_FEATURE,

    // Official Fockis Services & Support (publishing the public page and its
    // settings stay with super admins or a custom role).
    Permission.SERVICES_SUPPORT_VIEW,
    Permission.SERVICES_SUPPORT_MANAGE,
    Permission.SERVICES_SUPPORT_REPLY,
    Permission.SERVICES_SUPPORT_NOTES,
    Permission.SERVICES_SUPPORT_CUSTOMERS,
    Permission.SERVICES_SUPPORT_PAGE_EDIT,
    Permission.SERVICES_SUPPORT_CATALOG,
    Permission.SERVICES_SUPPORT_EXPORT,
    Permission.SERVICES_SUPPORT_CREATE_REQUEST,
    Permission.SERVICES_SUPPORT_CREATE_TICKET,
    Permission.SERVICES_SUPPORT_ACCOUNTS_SEARCH,
    Permission.SERVICES_SUPPORT_ASSIGN,
    Permission.SERVICES_SUPPORT_ESCALATE,
    Permission.SERVICES_SUPPORT_APPOINTMENTS,
    // Inspecting accounts and granting / revoking specialist access stay
    // with Super Admins (or a custom role given them explicitly).

    // Maps: review Smart Addresses people add
    Permission.MAP_ADDRESSES_VIEW,
    Permission.MAP_ADDRESSES_VERIFY,
    Permission.MAP_ADMIN_VIEW,
    Permission.MAP_REPORTS_VIEW,
    Permission.MAP_REPORTS_MODERATE,
    Permission.MAP_DELIVERY_VIEW,

    // Academy: classes, seminars, schools, certificates
    Permission.ACADEMY_VIEW,
    Permission.ACADEMY_MANAGE,

    // Fockis domains: prices and organizations' domain fees
    Permission.DOMAINS_VIEW,
    Permission.DOMAINS_MANAGE,

    // Careers: employers, job posts, employer plans
    Permission.CAREERS_VIEW,
    Permission.CAREERS_MANAGE,

    // Policy & Compliance (approval, publishing and sensitive records stay
    // with super admins and the seeded Policy Approver / Compliance roles)
    Permission.POLICY_VIEW,
    Permission.POLICY_EDIT,
    Permission.POLICY_RULES_MANAGE,
    Permission.POLICY_AUDIT_VIEW,

    // Security & Identity: read-only for administrators. Changing policies,
    // two-factor rules, sessions and account recovery needs a custom role
    // with the specific security.* permission (or super admin).
    Permission.SECURITY_VIEW,
    Permission.SECURITY_AUDIT_VIEW,
  ],

  // ========================================================================
  // SUPER ADMIN
  // ========================================================================

  [Role.SUPER_ADMIN]: Object.values(Permission),
};
