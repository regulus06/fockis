import type { LucideIcon } from "lucide-react";
import {
  FolderKanban,
  Bot,
  Briefcase,
  BriefcaseBusiness,
  ChartColumn,
  Crown,
  FileText,
  Globe,
  GraduationCap,
  Headset,
  Landmark,
  LayoutDashboard,
  LockKeyhole,
  MapPinned,
  Megaphone,
  Scale,
  ScrollText,
  Settings,
  ShieldCheck,
  Store,
  Users,
} from "lucide-react";

import { PERMISSIONS } from "../permissions/permission.constants";

/* ============================================================================
   ADMIN NAVIGATION CONFIG

   Every path below is an existing route (AdminRoutes.tsx, the nested module
   routers, or App.tsx). `anyOf` mirrors the permission guard on that route so
   the sidebar only shows what the administrator can actually open.
   Links that previously pointed at non-existent routes (/admin/categories,
   /admin/inventory, /admin/business) are intentionally not listed.
============================================================================ */

const P = PERMISSIONS;

export interface AdminNavLink {
  label: string;
  path: string;
  anyOf?: readonly string[];
}

export interface AdminNavItem extends AdminNavLink {
  icon: LucideIcon;
  /** When present the item renders as an expandable group. */
  children?: AdminNavLink[];
}

export const ADMIN_NAV: AdminNavItem[] = [
  {
    label: "Dashboard",
    icon: LayoutDashboard,
    path: "/admin/dashboard",
    anyOf: [P.ANALYTICS_VIEW],
  },
  {
    label: "Users",
    icon: Users,
    path: "/admin/users",
    anyOf: [P.USERS_VIEW],
  },
  {
    label: "Administrators",
    icon: ShieldCheck,
    path: "/admin/administrators",
    children: [
      { label: "Administrators", path: "/admin/administrators", anyOf: [P.ADMINS_VIEW] },
      { label: "Roles", path: "/admin/roles", anyOf: [P.ROLES_VIEW] },
      { label: "Permissions", path: "/admin/permissions", anyOf: [P.PERMISSIONS_VIEW] },
    ],
  },
  {
    label: "Audit Logs",
    icon: ScrollText,
    path: "/admin/audit",
    anyOf: [P.AUDIT_VIEW],
  },
  {
    label: "Security & Identity",
    icon: LockKeyhole,
    path: "/admin/security",
    children: [
      { label: "Security Overview", path: "/admin/security", anyOf: [P.SECURITY_VIEW] },
      { label: "Authentication Policies", path: "/admin/security/authentication", anyOf: [P.SECURITY_VIEW] },
      { label: "Password Security", path: "/admin/security/password", anyOf: [P.SECURITY_VIEW] },
      { label: "Login Protection", path: "/admin/security/login-protection", anyOf: [P.SECURITY_VIEW] },
      { label: "Session Management", path: "/admin/security/sessions", anyOf: [P.SECURITY_VIEW] },
      { label: "Two-Factor Authentication", path: "/admin/security/two-factor", anyOf: [P.SECURITY_VIEW] },
      { label: "Login Alerts", path: "/admin/security/alerts", anyOf: [P.SECURITY_VIEW] },
      { label: "Account Protection", path: "/admin/security/account-protection", anyOf: [P.SECURITY_VIEW] },
      { label: "Security Incidents", path: "/admin/security/incidents", anyOf: [P.SECURITY_VIEW] },
      { label: "Sign-in Restrictions", path: "/admin/security/restrictions", anyOf: [P.SECURITY_VIEW] },
      { label: "Recovery Cases", path: "/admin/security/recovery", anyOf: [P.SECURITY_ACCOUNT_RECOVERY] },
      { label: "Organization Identity Policies", path: "/admin/security/organizations", anyOf: [P.SECURITY_VIEW] },
      {
        label: "Security Audit Logs",
        path: "/admin/security/audit",
        anyOf: [P.SECURITY_AUDIT_VIEW, P.AUDIT_VIEW],
      },
    ],
  },
  {
    label: "Marketplace",
    icon: Store,
    path: "/admin/shop",
    children: [
      { label: "Overview", path: "/admin/shop", anyOf: [P.MARKETPLACE_VIEW] },
      { label: "Products", path: "/admin/shop/products", anyOf: [P.MARKETPLACE_VIEW] },
      { label: "Sellers", path: "/admin/shop/sellers", anyOf: [P.MARKETPLACE_VIEW] },
      { label: "Stores", path: "/admin/shop/stores", anyOf: [P.MARKETPLACE_VIEW] },
      { label: "Orders", path: "/admin/marketplace/orders", anyOf: [P.MARKETPLACE_ORDERS_VIEW] },
      { label: "Disputes", path: "/admin/marketplace/disputes", anyOf: [P.MARKETPLACE_ORDERS_VIEW] },
      { label: "Reviews", path: "/admin/marketplace/reviews", anyOf: [P.MARKETPLACE_REVIEWS_MANAGE] },
      { label: "Shipping", path: "/admin/shipping", anyOf: [P.SHIPPING_VIEW] },
      { label: "Moderation", path: "/admin/shop/moderation", anyOf: [P.MARKETPLACE_VIEW] },
      { label: "Shop Rules", path: "/admin/shop/rules", anyOf: [P.MARKETPLACE_VIEW] },
    ],
  },
  {
    label: "Finance",
    icon: Landmark,
    path: "/admin/finance",
    children: [
      { label: "Overview", path: "/admin/finance", anyOf: [P.FINANCE_VIEW] },
      { label: "Transactions", path: "/admin/finance/transactions", anyOf: [P.FINANCE_TRANSACTIONS] },
      { label: "Payments", path: "/admin/finance/payments", anyOf: [P.PAYMENTS_VIEW, P.FINANCE_VIEW] },
      { label: "Payouts", path: "/admin/finance/payouts", anyOf: [P.FINANCE_PAYOUTS] },
      { label: "Refunds", path: "/admin/finance/refunds", anyOf: [P.FINANCE_REFUNDS] },
      { label: "Invoices", path: "/admin/finance/invoices", anyOf: [P.FINANCE_VIEW] },
      { label: "Revenue", path: "/admin/finance/revenue", anyOf: [P.FINANCE_EARNINGS, P.FINANCE_VIEW] },
      { label: "Fees", path: "/admin/finance/fees", anyOf: [P.FINANCE_VIEW] },
      { label: "Wallets", path: "/admin/finance/wallets", anyOf: [P.FINANCE_VIEW] },
      { label: "Coins", path: "/admin/finance/coins", anyOf: [P.FINANCE_VIEW] },
    ],
  },
  {
    label: "Subscriptions",
    icon: Crown,
    path: "/admin/finance/subscriptions",
    children: [
      {
        label: "Subscribers",
        path: "/admin/finance/subscriptions",
        anyOf: [P.SUBSCRIPTIONS_VIEW, P.FINANCE_VIEW],
      },
      { label: "Manage Plans", path: "/admin/subscription-plans", anyOf: [P.SUBSCRIPTIONS_VIEW] },
      { label: "Gifts & Coins", path: "/admin/gifts-coins", anyOf: [P.GIFTS_VIEW, P.GIFTS_TRANSACTIONS_VIEW, P.GIFTS_WALLETS_REVIEW, P.GIFTS_AUDIT_VIEW] },
    ],
  },
  {
    label: "Marketing",
    icon: Megaphone,
    path: "/admin/marketing-admin",
    children: [
      { label: "Marketing Admin", path: "/admin/marketing-admin" },
      { label: "Campaigns", path: "/admin/marketing-admin/campaigns" },
      { label: "Ads", path: "/admin/marketing-admin/ads" },
      { label: "Pending Review", path: "/admin/marketing-admin/pending-review" },
      { label: "Analytics", path: "/admin/marketing-admin/analytics" },
      { label: "Advertisers", path: "/admin/marketing-admin/advertisers" },
      { label: "Workflow & Settings", path: "/admin/marketing-admin/workflow" },
      { label: "Marketing Audit", path: "/admin/marketing-admin/audit" },
      { label: "Fockis Marketing", path: "/marketing" },
      { label: "Marketing Campaigns", path: "/marketing/campaigns" },
      { label: "Marketing Credits", path: "/marketing/credits" },
    ],
  },
  {
    label: "Support & Moderation",
    icon: Headset,
    path: "/admin/support",
    children: [
      { label: "Overview", path: "/admin/support", anyOf: [P.SUPPORT_VIEW, P.MODERATION_VIEW] },
      { label: "Feedback Inbox", path: "/admin/support/feedback", anyOf: [P.SUPPORT_VIEW] },
      { label: "Support Tickets", path: "/admin/support/tickets", anyOf: [P.SUPPORT_VIEW] },
      { label: "Content Reports", path: "/admin/support/reports", anyOf: [P.MODERATION_VIEW] },
      { label: "Hidden Posts", path: "/admin/support/hidden-posts", anyOf: [P.MODERATION_VIEW] },
      { label: "Moderation History", path: "/admin/support/history", anyOf: [P.MODERATION_VIEW] },
      { label: "Help Articles", path: "/admin/support/articles", anyOf: [P.HELP_CONTENT_MANAGE] },
      { label: "Live Support", path: "/admin/support/live", anyOf: [P.SUPPORT_VIEW] },
    ],
  },
  {
    label: "Platform Services & Support Center",
    icon: Headset,
    path: "/admin/services-support",
    children: [
      { label: "Overview", path: "/admin/services-support", anyOf: [P.SERVICES_SUPPORT_VIEW] },
      { label: "New Service Request", path: "/admin/services-support/requests/new", anyOf: [P.SERVICES_SUPPORT_CREATE_REQUEST] },
      { label: "New Support Ticket", path: "/admin/services-support/tickets/new", anyOf: [P.SERVICES_SUPPORT_CREATE_TICKET] },
      { label: "Live Operations Display", path: "/admin/services-support/live", anyOf: [P.SERVICES_SUPPORT_VIEW] },
      { label: "Professional Service Requests", path: "/admin/services-support/cases?kind=service_request", anyOf: [P.SERVICES_SUPPORT_VIEW] },
      { label: "Fockis Support Tickets", path: "/admin/services-support/cases?kind=ticket", anyOf: [P.SERVICES_SUPPORT_VIEW] },
      { label: "Consultations", path: "/admin/services-support/cases?kind=consultation", anyOf: [P.SERVICES_SUPPORT_VIEW] },
      { label: "Demonstration Requests", path: "/admin/services-support/cases?kind=consultation&demo=1", anyOf: [P.SERVICES_SUPPORT_VIEW] },
      { label: "Contact Inquiries", path: "/admin/services-support/cases?kind=contact", anyOf: [P.SERVICES_SUPPORT_VIEW] },
      { label: "Appointments", path: "/admin/services-support/appointments", anyOf: [P.SERVICES_SUPPORT_VIEW] },
      { label: "Availability & Schedule", path: "/admin/services-support/availability", anyOf: [P.SERVICES_SUPPORT_VIEW] },
      { label: "Follow-ups", path: "/admin/services-support/follow-ups", anyOf: [P.SERVICES_SUPPORT_VIEW] },
      { label: "Customer Records & Field Visits", path: "/admin/services-support/customers", anyOf: [P.SERVICES_SUPPORT_VIEW] },
      { label: "Service Catalog", path: "/admin/services-support/services", anyOf: [P.SERVICES_SUPPORT_VIEW] },
      { label: "Public Page Editor", path: "/admin/services-support/page-editor", anyOf: [P.SERVICES_SUPPORT_PAGE_EDIT] },
      { label: "FAQ Management", path: "/admin/services-support/faqs", anyOf: [P.SERVICES_SUPPORT_PAGE_EDIT] },
    ],
  },
  {
    label: "Personal Workspace Management",
    icon: BriefcaseBusiness,
    path: "/admin/personal-workspace",
    children: [
      { label: "Overview", path: "/admin/personal-workspace", anyOf: [P.WORKSPACE_VIEW] },
      { label: "Availability & Policies", path: "/admin/personal-workspace/policies", anyOf: [P.WORKSPACE_AVAILABILITY, P.WORKSPACE_POLICIES] },
      { label: "Features & Visibility", path: "/admin/personal-workspace/features", anyOf: [P.WORKSPACE_FEATURES] },
      { label: "Plan Entitlements & Limits", path: "/admin/personal-workspace/plans", anyOf: [P.WORKSPACE_ENTITLEMENTS, P.WORKSPACE_LIMITS] },
      { label: "User Access", path: "/admin/personal-workspace/users", anyOf: [P.WORKSPACE_USERS] },
      { label: "Email Operations", path: "/admin/personal-workspace/emails", anyOf: [P.WORKSPACE_EMAIL_OPS] },
      { label: "Reminder Operations", path: "/admin/personal-workspace/reminders", anyOf: [P.WORKSPACE_REMINDERS] },
      { label: "System Templates", path: "/admin/personal-workspace/templates", anyOf: [P.WORKSPACE_TEMPLATES] },
      { label: "Selection Lists", path: "/admin/personal-workspace/lists", anyOf: [P.WORKSPACE_SELECTIONS] },
      { label: "Audit Log", path: "/admin/personal-workspace/audit", anyOf: [P.WORKSPACE_AUDIT] },
    ],
  },
  {
    label: "Maps",
    icon: MapPinned,
    path: "/admin/map",
    children: [
      { label: "Overview", path: "/admin/map", anyOf: [P.MAP_ADMIN_VIEW, P.MAP_REPORTS_VIEW, P.MAP_ADDRESSES_VIEW] },
      { label: "Address Verification", path: "/admin/map/addresses", anyOf: [P.MAP_ADDRESSES_VIEW] },
      { label: "Places Added", path: "/admin/map/places", anyOf: [P.MAP_ADDRESSES_VIEW] },
      { label: "Place Change Requests", path: "/admin/map/places/changes", anyOf: [P.MAP_ADDRESSES_VIEW] },
      { label: "Road & Map Reports", path: "/admin/map/reports", anyOf: [P.MAP_REPORTS_VIEW, P.MAP_REPORTS_MODERATE] },
      { label: "Deliveries", path: "/admin/map/delivery", anyOf: [P.MAP_DELIVERY_VIEW, P.MAP_DELIVERY_MANAGE, P.MAP_DELIVERY_IDENTITY_VIEW] },
      { label: "Delivery Zones", path: "/admin/map/delivery/zones", anyOf: [P.MAP_DELIVERY_VIEW, P.MAP_DELIVERY_MANAGE] },
      { label: "Couriers", path: "/admin/map/delivery/couriers", anyOf: [P.MAP_COURIERS_REVIEW, P.MAP_DELIVERY_VIEW, P.MAP_DELIVERY_MANAGE] },
      { label: "Delivery Security", path: "/admin/map/delivery/security", anyOf: [P.MAP_DELIVERY_VIEW, P.MAP_DELIVERY_MANAGE, P.MAP_DELIVERY_IDENTITY_VIEW] },
      { label: "Feature Availability", path: "/admin/map/availability", anyOf: [P.MAP_ADMIN_VIEW] },
    ],
  },
  {
    label: "Academy",
    icon: GraduationCap,
    path: "/admin/academy",
    children: [
      { label: "Overview", path: "/admin/academy", anyOf: [P.ACADEMY_VIEW] },
      { label: "Classes & Seminars", path: "/admin/academy/classes", anyOf: [P.ACADEMY_VIEW] },
      { label: "Creators", path: "/admin/academy/creators", anyOf: [P.ACADEMY_VIEW] },
      { label: "Schools & Organizations", path: "/admin/academy/schools", anyOf: [P.ACADEMY_VIEW] },
      { label: "Certificates", path: "/admin/academy/certificates", anyOf: [P.ACADEMY_VIEW] },
      { label: "Learner Accounts", path: "/admin/academy/learners", anyOf: [P.ACADEMY_VIEW] },
    ],
  },
  {
    label: "Careers",
    icon: Briefcase,
    path: "/admin/careers",
    children: [
      { label: "Overview", path: "/admin/careers", anyOf: [P.CAREERS_VIEW] },
      { label: "Employers", path: "/admin/careers/employers", anyOf: [P.CAREERS_VIEW] },
      { label: "Jobs", path: "/admin/careers/jobs", anyOf: [P.CAREERS_VIEW] },
      { label: "Employer Plans", path: "/admin/careers/plans", anyOf: [P.CAREERS_VIEW] },
    ],
  },
  {
    label: "Portfolio",
    icon: FolderKanban,
    path: "/admin/portfolio",
    children: [
      { label: "Overview", path: "/admin/portfolio", anyOf: [P.PORTFOLIO_VIEW] },
      { label: "Published Portfolios", path: "/admin/portfolio/portfolios", anyOf: [P.PORTFOLIO_VIEW] },
      { label: "Published Projects", path: "/admin/portfolio/projects", anyOf: [P.PORTFOLIO_VIEW] },
      { label: "Reported Content", path: "/admin/portfolio/reports", anyOf: [P.PORTFOLIO_VIEW] },
      { label: "Homepage & Discovery", path: "/admin/portfolio/settings", anyOf: [P.PORTFOLIO_VIEW] },
    ],
  },
  {
    label: "Domains",
    icon: Globe,
    path: "/admin/domains/pricing",
    children: [
      { label: "Domain Pricing", path: "/admin/domains/pricing", anyOf: [P.DOMAINS_VIEW] },
      { label: "Organization Fees", path: "/admin/domains/fees", anyOf: [P.DOMAINS_VIEW] },
      { label: "Personal Domains", path: "/admin/domains/personal", anyOf: [P.DOMAINS_VIEW] },
      { label: "Academy School Fees", path: "/admin/academy/schools", anyOf: [P.ACADEMY_VIEW] },
      { label: "Domain Administration", path: "/admin/domains", anyOf: [P.SYSTEM_SETTINGS] },
    ],
  },
  {
    label: "Legal & Evidence",
    icon: Scale,
    path: "/admin/legal",
    children: [
      { label: "Overview", path: "/admin/legal", anyOf: [P.LEGAL_VIEW] },
      { label: "Evidence Archive", path: "/admin/legal/evidence", anyOf: [P.LEGAL_VIEW] },
      { label: "Deleted Accounts", path: "/admin/legal/deletions", anyOf: [P.LEGAL_DELETIONS_VIEW] },
      { label: "Legal Requests", path: "/admin/legal/requests", anyOf: [P.LEGAL_VIEW] },
      { label: "Legal Holds", path: "/admin/legal/holds", anyOf: [P.LEGAL_VIEW] },
      { label: "Evidence Export", path: "/admin/legal/exports", anyOf: [P.LEGAL_VIEW] },
      { label: "Access Audit Logs", path: "/admin/legal/audit", anyOf: [P.LEGAL_AUDIT_VIEW] },
      { label: "Retention Policies", path: "/admin/legal/retention", anyOf: [P.LEGAL_VIEW] },
    ],
  },
  {
    label: "Policy & Compliance",
    icon: ShieldCheck,
    path: "/admin/policy-compliance",
    children: [
      { label: "Overview", path: "/admin/policy-compliance", anyOf: [P.POLICY_VIEW] },
      { label: "Policies", path: "/admin/policy-compliance/policies", anyOf: [P.POLICY_VIEW] },
      { label: "Operational Rules", path: "/admin/policy-compliance/rules", anyOf: [P.POLICY_VIEW] },
      { label: "Versions", path: "/admin/policy-compliance/versions", anyOf: [P.POLICY_VIEW] },
      { label: "Approvals", path: "/admin/policy-compliance/approvals", anyOf: [P.POLICY_VIEW] },
      { label: "Acceptance Records", path: "/admin/policy-compliance/acceptances", anyOf: [P.POLICY_ACCEPTANCE_VIEW] },
      { label: "Audit Logs", path: "/admin/policy-compliance/audit", anyOf: [P.POLICY_AUDIT_VIEW] },
      { label: "Settings", path: "/admin/policy-compliance/settings", anyOf: [P.POLICY_VIEW] },
    ],
  },
  {
    label: "Content",
    icon: FileText,
    path: "/admin/messages",
    children: [
      { label: "Messages", path: "/admin/messages", anyOf: [P.USERS_VIEW] },
      { label: "Moderation", path: "/admin/moderation", anyOf: [P.MODERATION_VIEW] },
      { label: "Moderation Queue", path: "/admin/moderation/cases", anyOf: [P.MODERATION_VIEW] },
      { label: "Appeals", path: "/admin/moderation/appeals", anyOf: [P.MODERATION_APPEALS] },
      { label: "Music Rules", path: "/admin/music/rules", anyOf: [P.ANALYTICS_VIEW] },
      { label: "Creator Applications", path: "/admin/music/producers", anyOf: [P.ANALYTICS_VIEW] },
      { label: "Live", path: "/admin/live", anyOf: [P.LIVE_VIEW] },
      { label: "Meetings", path: "/admin/meetings", anyOf: [P.MEETINGS_VIEW] },
      { label: "Real Estate", path: "/admin/realestate", anyOf: [P.REALESTATE_VIEW] },
      { label: "Documents", path: "/admin/documents", anyOf: [P.DOCUMENTS_VIEW] },
      { label: "Design Studio", path: "/admin/design", anyOf: [P.DESIGN_VIEW] },
      { label: "Playlists", path: "/admin/playlists", anyOf: [P.PLAYLISTS_VIEW] },
    ],
  },
  {
    label: "Platforms",
    icon: Globe,
    path: "/admin/travel",
    children: [
      { label: "Travel Admin", path: "/admin/travel", anyOf: [P.ANALYTICS_VIEW] },
      { label: "Travel Users", path: "/admin/travel/users", anyOf: [P.ANALYTICS_VIEW] },
      { label: "Travel Partners", path: "/admin/travel/partners", anyOf: [P.ANALYTICS_VIEW] },
      { label: "Travel Applications", path: "/admin/travel/applications", anyOf: [P.ANALYTICS_VIEW] },
      { label: "Travel Listings", path: "/admin/travel/listings", anyOf: [P.ANALYTICS_VIEW] },
      { label: "Travel Bookings", path: "/admin/travel/bookings", anyOf: [P.ANALYTICS_VIEW] },
    ],
  },
  {
    label: "AI & Vapi",
    icon: Bot,
    path: "/admin/ai",
    anyOf: [P.AI_VIEW],
  },
  {
    label: "Reports",
    icon: ChartColumn,
    path: "/admin/analytics",
    children: [
      { label: "Global Analytics", path: "/admin/analytics", anyOf: [P.ANALYTICS_VIEW] },
      {
        label: "Financial Reports",
        path: "/admin/finance/reports",
        anyOf: [P.FINANCE_VIEW, P.FINANCE_EARNINGS],
      },
      { label: "Moderation Reports", path: "/admin/moderation/reports", anyOf: [P.MODERATION_VIEW] },
      { label: "Message Reports", path: "/admin/messages/reports", anyOf: [P.MODERATION_VIEW] },
    ],
  },
  {
    label: "Settings",
    icon: Settings,
    path: "/admin/system/settings",
    children: [
      { label: "System Settings", path: "/admin/system/settings", anyOf: [P.SYSTEM_SETTINGS] },
      { label: "Feature Flags", path: "/admin/system/features", anyOf: [P.SYSTEM_FEATURES] },
      {
        label: "Emergency Center",
        path: "/admin/system/emergency",
        anyOf: [P.EMERGENCY_EXECUTE, P.EMERGENCY_VIEW],
      },
    ],
  },
];

/** Every navigable path, used to pick the single best-matching active link. */
export function allNavPaths(items: AdminNavItem[]): string[] {
  const paths: string[] = [];

  for (const item of items) {
    if (item.children?.length) {
      for (const child of item.children) paths.push(child.path);
    } else {
      paths.push(item.path);
    }
  }

  return paths;
}

/**
 * Longest-prefix match so exactly one link is active, e.g. /admin/roles/42
 * highlights "Roles" and /admin/finance/refunds highlights "Refunds" rather
 * than the Finance "Overview" link.
 */
export function bestMatchingPath(pathname: string, paths: string[]): string | null {
  let best: string | null = null;

  for (const path of paths) {
    const matches = pathname === path || pathname.startsWith(`${path}/`);

    if (matches && (!best || path.length > best.length)) {
      best = path;
    }
  }

  return best;
}
