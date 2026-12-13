import type { ReactNode } from "react";
import React from "react";
import {
  Navigate,
  useParams,
  Route,
  Routes,
} from "react-router-dom";

import { AdminLayout } from "../layouts/AdminLayout";

import { AdminRouteGuard } from "./AdminRouteGuard";
import { PermissionRouteGuard } from "./PermissionRouteGuard";

import {
  PERMISSIONS,
  type PermissionValue,
} from "../permissions/permission.constants";

import { AdminDashboardPage } from "../pages/AdminDashboardPage";
import { AdministratorsPage } from "../pages/AdministratorsPage";
import { AuditLogsPage } from "../pages/AuditLogsPage";
import { AccessDeniedPage } from "../pages/AccessDeniedPage";
import { ModulePendingPage } from "../pages/ModulePendingPage";
import ModerationOverviewPage from "../moderation/pages/ModerationOverviewPage";
import ModerationQueuePage from "../moderation/pages/ModerationQueuePage";
import ModerationCaseDetailsPage from "../moderation/pages/ModerationCaseDetailsPage";
import ModerationSettingsPage from "../moderation/pages/ModerationSettingsPage";
import SupportModRoutes from "../support/SupportModRoutes";
import ServicesSupportRoutes from "../services-support/ServicesSupportRoutes";
import GiftsCoinsAdminRoutes from "../gifts-coins/GcAdminPages";
import PortfolioAdminRoutes from "../portfolio/PortfolioAdminPages";
import WorkspaceAdminRoutes from "../../workspace/admin/WorkspaceAdminRoutes";
import AddressVerificationRoutes from "../map-addresses/AddressVerificationPages";
import PublicPlacesReviewRoutes from "../map-addresses/PublicPlacesReviewPages";
import MapOpsRoutes from "../map-addresses/MapOpsPages";
import AcademyAdminCenterRoutes from "../academy/AcademyAdminCenterPages";
import LegalRoutes from "../legal/LegalRoutes";
import PolicyComplianceRoutes from "../policy-compliance/PolicyComplianceRoutes";
import SecurityRoutes from "../security/SecurityRoutes";

/* ================================================================
   SUBSCRIPTION PLAN MANAGEMENT
================================================================ */

import SubscriptionPlanManagementPage from "../../subscriptions/pages/SubscriptionPlanManagementPage";

/* ================================================================
   ADMIN RBAC
================================================================ */

import AdminRolesPage from "../pages/AdminRolesPage";
import AdminRoleDetailsPage from "../pages/AdminRoleDetailsPage";
import AdminRoleCreatePage from "../pages/AdminRoleCreatePage";
import AdminPermissionsPage from "../pages/AdminPermissionsPage";

/* ================================================================
   USER ADMIN
================================================================ */

import UserAdminRoutes from "../users/routes/UserAdminRoutes";
import AdminNotificationsPage from "../notifications/AdminNotificationsPage";
import { AdminDisputeDetailPage, AdminDisputesPage } from "../disputes/DisputePages";

/* ================================================================
   MUSIC ADMIN
================================================================ */

import MusicRulesPage from "../pages/MusicRulesPage";
import MusicProducerApplicationsPage from "../pages/MusicProducerApplicationsPage";

/* ================================================================
   FOCKIS AI / VAPI ADMIN
================================================================ */

import AiAdminRoutes from "../fockis-ai-admin-frontend/routes/AiAdminRoutes";

/* ================================================================
   DOMAIN ADMIN
================================================================ */

import DomainAdminDashboard from "../domains/pages/DomainAdminDashboard";
import DomainSettingsPage from "../domains/pages/DomainSettingsPage";
import DomainCampaignsPage from "../domains/pages/DomainCampaignsPage";
import DomainAuthorizationsPage from "../domains/pages/DomainAuthorizationsPage";
import DomainManagementPage from "../domains/pages/DomainManagementPage";
import { DomainFeeDetailPage, DomainFeesPage, DomainPricingPage, PersonalDomainDetailPage, PersonalDomainsPage } from "../domains/pages/DomainBillingPages";
import CareersAdminRoutes from "../careers/CareersAdminPages";

/* ================================================================
   MESSAGES ADMIN
================================================================ */

import MessageAdminDashboard from "../messages/pages/MessageAdminDashboard";
import MessageUsersPage from "../messages/pages/MessageUsersPage";
import FockisIdManagementPage from "../messages/pages/FockisIdManagementPage";
import FockisIdPricingPage from "../messages/pages/FockisIdPricingPage";
import MessageSettingsPage from "../messages/pages/MessageSettingsPage";
import CallSettingsPage from "../messages/pages/CallSettingsPage";
import AttachmentSettingsPage from "../messages/pages/AttachmentSettingsPage";
import MessageReportsPage from "../messages/pages/MessageReportsPage";

/* ================================================================
   FOCKIS TRAVEL ADMIN
================================================================ */

import TravelAdminDashboard from "../travel/pages/TravelAdminDashboard";
import TravelUsersPage from "../travel/pages/TravelUsersPage";
import TravelPartnersPage from "../travel/pages/TravelPartnersPage";
import TravelPartnerDetailsPage from "../travel/pages/TravelPartnerDetailsPage";
import TravelPartnerApplicationsPage from "../travel/pages/TravelPartnerApplicationsPage";
import TravelPartnerApplicationDetailsPage from "../travel/pages/TravelPartnerApplicationDetailsPage";
import TravelListingsPage from "../travel/pages/TravelListingsPage";
import TravelBookingsPage from "../travel/pages/TravelBookingsPage";

/* ================================================================
   FOCKIS FINANCE ADMIN
================================================================ */

import FinanceAdminRoutes from "../finance/routes/FinanceAdminRoutes";

/* ================================================================
   FOCKIS SHOP PLATFORM ADMIN
================================================================ */

import ShopAdminRoutes from "../shop/routes/ShopAdminRoutes";

/* ================================================================
   FOCKIS MARKETING ADMIN
================================================================ */

import MarketingAdminRoutes from "../marketing-admin-frontend/MarketingAdminRoutes";

/* ================================================================
   PERMISSION SHORTCUT
================================================================ */

const P = PERMISSIONS;

function guarded(
  anyOf: PermissionValue[],
  element: ReactNode,
): ReactNode {
  return (
    <PermissionRouteGuard requireAny={anyOf}>
      {element}
    </PermissionRouteGuard>
  );
}

function RecoveryRedirect(): React.ReactElement {
  const { id = "" } = useParams();
  return <Navigate to={`/admin/security/recovery/${encodeURIComponent(id)}`} replace />;
}

/* ================================================================
   MESSAGE SETTINGS ROUTE
================================================================ */

function MessageSettingsRoute(): React.ReactElement {
  return <MessageSettingsPage />;
}

/* ================================================================
   ADMIN ROUTES
================================================================ */

export function AdminRoutes(): React.ReactElement {
  return (
    <AdminRouteGuard>
      <Routes>
        <Route element={<AdminLayout />}>

          {/* ======================================================
              ADMIN ROOT
          ====================================================== */}

          <Route
            index
            element={
              <Navigate
                to="dashboard"
                replace
              />
            }
          />

          {/* ======================================================
              NOTIFICATIONS (every administrator; the API filters
              each notification by the reader's permissions)
          ====================================================== */}

          <Route
            path="notifications"
            element={<AdminNotificationsPage />}
          />

          {/* ======================================================
              DASHBOARD
          ====================================================== */}

          <Route
            path="dashboard"
            element={guarded(
              [P.ANALYTICS_VIEW],
              <AdminDashboardPage />,
            )}
          />

          {/* ======================================================
              USERS

              All /admin/users/* routes are handled by
              UserAdminRoutes.
          ====================================================== */}

          <Route
            path="users/*"
            element={guarded(
              [P.USERS_VIEW],
              <UserAdminRoutes />,
            )}
          />

          {/* ======================================================
              ADMINISTRATORS
          ====================================================== */}

          <Route
            path="administrators"
            element={guarded(
              [P.ADMINS_VIEW],
              <AdministratorsPage />,
            )}
          />

          <Route
            path="administrators/create"
            element={guarded(
              [P.ADMINS_CREATE],
              <ModulePendingPage
                title="Create Administrator"
                description="Create a new administrator account and assign a role."
              />,
            )}
          />

          <Route
            path="administrators/:id"
            element={guarded(
              [P.ADMINS_VIEW],
              <ModulePendingPage
                title="Administrator Details"
                description="Administrator profile, sessions, and permissions."
              />,
            )}
          />

          {/* ======================================================
              ROLES / PERMISSIONS
          ====================================================== */}

          <Route
            path="roles"
            element={guarded(
              [P.ROLES_VIEW],
              <AdminRolesPage />,
            )}
          />

          <Route
            path="roles/create"
            element={guarded(
              [
                P.ROLES_CREATE,
                P.PERMISSIONS_ASSIGN,
              ],
              <AdminRoleCreatePage />,
            )}
          />

          <Route
            path="roles/:id"
            element={guarded(
              [P.ROLES_VIEW],
              <AdminRoleDetailsPage />,
            )}
          />

          <Route
            path="permissions"
            element={guarded(
              [P.PERMISSIONS_VIEW],
              <AdminPermissionsPage />,
            )}
          />

          {/* ======================================================
              MODERATION
          ====================================================== */}

          <Route
            path="moderation"
            element={guarded(
              [P.MODERATION_VIEW],
              <ModerationOverviewPage />,
            )}
          />

          {/* "Moderation Reports" nav item: same queue, all cases. */}
          <Route
            path="moderation/reports"
            element={guarded(
              [P.MODERATION_VIEW],
              <ModerationQueuePage />,
            )}
          />

          <Route
            path="moderation/cases"
            element={guarded(
              [P.MODERATION_VIEW],
              <ModerationQueuePage />,
            )}
          />

          <Route
            path="moderation/cases/:caseId"
            element={guarded(
              [P.MODERATION_VIEW],
              <ModerationCaseDetailsPage />,
            )}
          />

          <Route
            path="moderation/appeals"
            element={guarded(
              [P.MODERATION_APPEALS],
              <ModerationQueuePage mode="appeals" />,
            )}
          />

          <Route
            path="moderation/settings"
            element={guarded(
              [P.MODERATION_VIEW],
              <ModerationSettingsPage />,
            )}
          />

          {/* ======================================================
              SUPPORT / RECOVERY
          ====================================================== */}

          {/* Support & Moderation (feedback, tickets, reports, hidden
              posts, history, help articles, live support). The pages and
              the API check the support.* / moderation.* permissions. */}
          <Route
            path="support/*"
            element={guarded(
              [P.SUPPORT_VIEW, P.MODERATION_VIEW, P.HELP_CONTENT_MANAGE],
              <SupportModRoutes />,
            )}
          />

          {/* Official Fockis Services & Support Center (platform support
              only; services_support.* permissions, checked again by the API). */}
          <Route
            path="services-support/*"
            element={guarded(
              [P.SERVICES_SUPPORT_VIEW, P.SERVICES_SUPPORT_PAGE_EDIT],
              <ServicesSupportRoutes />,
            )}
          />

          {/* Personal Workspace Management (personal_workspace.*; every
              endpoint re-checks permissions on the server). */}
          <Route
            path="personal-workspace/*"
            element={guarded([P.WORKSPACE_VIEW], <WorkspaceAdminRoutes />)}
          />

          {/* Maps: verify Smart Addresses people add (map.addresses.*). */}
          <Route
            path="map/addresses/*"
            element={guarded([P.MAP_ADDRESSES_VIEW], <AddressVerificationRoutes />)}
          />

          {/* Maps: overview, road & map reports, feature availability (map.admin.view / map.reports.*). */}
          <Route
            path="map/*"
            element={guarded([P.MAP_ADMIN_VIEW, P.MAP_REPORTS_VIEW, P.MAP_ADDRESSES_VIEW, P.MAP_DELIVERY_VIEW, P.MAP_DELIVERY_MANAGE, P.MAP_COURIERS_REVIEW, P.MAP_DELIVERY_IDENTITY_VIEW], <MapOpsRoutes />)}
          />

          {/* Maps: places people add for everyone's map (same map.addresses.* permissions). */}
          <Route
            path="map/places/*"
            element={guarded([P.MAP_ADDRESSES_VIEW], <PublicPlacesReviewRoutes />)}
          />

          {/* Academy: classes, seminars, schools, certificates, learner accounts. */}
          <Route
            path="academy/*"
            element={guarded([P.ACADEMY_VIEW], <AcademyAdminCenterRoutes />)}
          />

          {/* Careers: employers (approve / reject / block), jobs, employer plans. */}
          <Route
            path="careers/*"
            element={guarded([P.CAREERS_VIEW], <CareersAdminRoutes />)}
          />

          {/* Legal & Evidence (restricted: legal.* permissions only). */}
          <Route
            path="legal/*"
            element={guarded(
              [P.LEGAL_VIEW],
              <LegalRoutes />,
            )}
          />

          {/* Policy & Compliance (policy.* permissions). */}
          <Route
            path="policy-compliance/*"
            element={guarded(
              [P.POLICY_VIEW],
              <PolicyComplianceRoutes />,
            )}
          />

          {/* Account recovery lives in Security & Identity. */}
          <Route
            path="recovery"
            element={<Navigate to="/admin/security/recovery" replace />}
          />

          <Route
            path="recovery/:id"
            element={<RecoveryRedirect />}
          />

          {/* ======================================================
              MARKETPLACE
          ====================================================== */}

          <Route
            path="marketplace/products"
            element={guarded(
              [P.MARKETPLACE_PRODUCTS_VIEW],
              <ModulePendingPage
                title="Marketplace Products"
                description="Product listings pending approval or review."
              />,
            )}
          />

          <Route
            path="marketplace/sellers"
            element={guarded(
              [P.MARKETPLACE_SELLERS_VIEW],
              <ModulePendingPage
                title="Sellers"
                description="Seller accounts and approval status."
              />,
            )}
          />

          <Route
            path="marketplace/stores"
            element={guarded(
              [P.MARKETPLACE_VIEW],
              <ModulePendingPage
                title="Stores"
                description="Storefronts across the marketplace."
              />,
            )}
          />

          <Route
            path="marketplace/orders"
            element={guarded(
              [P.MARKETPLACE_ORDERS_VIEW],
              <ModulePendingPage
                title="Orders"
                description="Marketplace order activity."
              />,
            )}
          />

          <Route
            path="marketplace/disputes"
            element={guarded(
              [P.MARKETPLACE_ORDERS_VIEW, P.MARKETPLACE_DISPUTES_MANAGE],
              <AdminDisputesPage />,
            )}
          />

          <Route
            path="marketplace/disputes/:id"
            element={guarded(
              [P.MARKETPLACE_ORDERS_VIEW, P.MARKETPLACE_DISPUTES_MANAGE],
              <AdminDisputeDetailPage />,
            )}
          />

          <Route
            path="marketplace/reviews"
            element={guarded(
              [P.MARKETPLACE_REVIEWS_MANAGE],
              <ModulePendingPage
                title="Marketplace Reviews"
                description="Product and seller reviews."
              />,
            )}
          />

          <Route
            path="seller"
            element={guarded(
              [P.MARKETPLACE_SELLERS_VIEW],
              <ModulePendingPage
                title="Seller Center"
                description="Seller management console."
              />,
            )}
          />

          {/* ======================================================
              SHIPPING
          ====================================================== */}

          <Route
            path="shipping"
            element={guarded(
              [P.SHIPPING_VIEW],
              <ModulePendingPage
                title="Shipping"
                description="Shipments, exceptions, and tracking."
              />,
            )}
          />

          {/* ======================================================
              FOCKIS SHOP PLATFORM ADMIN
          ====================================================== */}

          <Route
            path="shop/*"
            element={guarded(
              [P.MARKETPLACE_VIEW],
              <ShopAdminRoutes />,
            )}
          />

          {/* ======================================================
              FOCKIS FINANCE ADMIN

              FinanceAdminRoutes owns ALL /admin/finance/*
              routes.
          ====================================================== */}

          <Route
            path="finance/*"
            element={guarded(
              [P.FINANCE_VIEW],
              <FinanceAdminRoutes />,
            )}
          />

          {/* ======================================================
              SUBSCRIPTIONS / GIFTS
          ====================================================== */}

          {/* Subscriber billing and subscription records are managed by FinanceAdminRoutes. */}
          <Route
            path="subscriptions"
            element={
              <Navigate
                to="/admin/finance/subscriptions"
                replace
              />
            }
          />

          {/* Manage the available Fockis subscription plans. */}
          <Route
            path="subscription-plans"
            element={guarded(
              [P.SUBSCRIPTIONS_VIEW],
              <SubscriptionPlanManagementPage />,
            )}
          />

          {/* Gifts & Coins Management (the old /admin/gifts address opens it). */}
          <Route path="gifts" element={<Navigate to="/admin/gifts-coins" replace />} />

          <Route
            path="gifts-coins/*"
            element={guarded(
              [P.GIFTS_VIEW, P.GIFTS_TRANSACTIONS_VIEW, P.GIFTS_WALLETS_REVIEW, P.GIFTS_AUDIT_VIEW],
              <GiftsCoinsAdminRoutes />,
            )}
          />

          {/* Portfolio Management (Fockis Portfolio publishing and discovery). */}
          <Route
            path="portfolio/*"
            element={guarded(
              [P.PORTFOLIO_VIEW],
              <PortfolioAdminRoutes />,
            )}
          />

          {/* ======================================================
              FOCKIS MARKETING ADMIN

              IMPORTANT:
              MarketingAdminRoutes owns the complete:

              /admin/marketing-admin/*
              
              route tree.
          ====================================================== */}

          <Route
            path="marketing-admin/*"
            element={
              <MarketingAdminRoutes />
            }
          />

          {/* ======================================================
              LEGACY MARKETING ROUTES

              Keep these redirects so old sidebar/bookmarks do
              not produce 403 or dead pages.
          ====================================================== */}

          <Route
            path="marketing/campaigns"
            element={
              <Navigate
                to="/admin/marketing-admin/campaigns"
                replace
              />
            }
          />

          <Route
            path="marketing/ads"
            element={
              <Navigate
                to="/admin/marketing-admin/ads"
                replace
              />
            }
          />

          <Route
            path="marketing/pending-review"
            element={
              <Navigate
                to="/admin/marketing-admin/pending-review"
                replace
              />
            }
          />

          <Route
            path="marketing/analytics"
            element={
              <Navigate
                to="/admin/marketing-admin/analytics"
                replace
              />
            }
          />

          {/* ======================================================
              FOCKIS AI / VAPI ADMIN
          ====================================================== */}

          <Route
            path="ai/*"
            element={guarded(
              [P.AI_VIEW],
              <AiAdminRoutes />,
            )}
          />

          {/* ======================================================
              FOCKIS MUSIC
          ====================================================== */}

          <Route
            path="music/rules"
            element={guarded(
              [P.ANALYTICS_VIEW],
              <MusicRulesPage />,
            )}
          />

          <Route
            path="music/producers"
            element={guarded(
              [P.ANALYTICS_VIEW],
              <MusicProducerApplicationsPage />,
            )}
          />

          {/* ======================================================
              FOCKIS TRAVEL
          ====================================================== */}

          <Route
            path="travel"
            element={guarded(
              [P.ANALYTICS_VIEW],
              <TravelAdminDashboard />,
            )}
          />

          <Route
            path="travel/users"
            element={guarded(
              [P.ANALYTICS_VIEW],
              <TravelUsersPage />,
            )}
          />

          <Route
            path="travel/partners"
            element={guarded(
              [P.ANALYTICS_VIEW],
              <TravelPartnersPage />,
            )}
          />

          <Route
            path="travel/partners/:id"
            element={guarded(
              [P.ANALYTICS_VIEW],
              <TravelPartnerDetailsPage />,
            )}
          />

          <Route
            path="travel/applications"
            element={guarded(
              [P.ANALYTICS_VIEW],
              <TravelPartnerApplicationsPage />,
            )}
          />

          <Route
            path="travel/applications/:id"
            element={guarded(
              [P.ANALYTICS_VIEW],
              <TravelPartnerApplicationDetailsPage />,
            )}
          />

          <Route
            path="travel/listings"
            element={guarded(
              [P.ANALYTICS_VIEW],
              <TravelListingsPage />,
            )}
          />

          <Route
            path="travel/bookings"
            element={guarded(
              [P.ANALYTICS_VIEW],
              <TravelBookingsPage />,
            )}
          />

          {/* ======================================================
              MESSAGES
          ====================================================== */}

          <Route
            path="messages"
            element={guarded(
              [P.USERS_VIEW],
              <MessageAdminDashboard />,
            )}
          />

          <Route
            path="messages/users"
            element={guarded(
              [P.USERS_VIEW],
              <MessageUsersPage />,
            )}
          />

          <Route
            path="messages/fockis-ids"
            element={guarded(
              [P.USERS_VIEW],
              <FockisIdManagementPage />,
            )}
          />

          <Route
            path="messages/fockis-ids/pricing"
            element={guarded(
              [P.FINANCE_VIEW],
              <FockisIdPricingPage />,
            )}
          />

          <Route
            path="messages/settings"
            element={guarded(
              [P.SYSTEM_SETTINGS],
              <MessageSettingsRoute />,
            )}
          />

          <Route
            path="messages/calls"
            element={guarded(
              [P.SYSTEM_SETTINGS],
              <CallSettingsPage />,
            )}
          />

          <Route
            path="messages/attachments"
            element={guarded(
              [P.SYSTEM_SETTINGS],
              <AttachmentSettingsPage />,
            )}
          />

          <Route
            path="messages/reports"
            element={guarded(
              [P.MODERATION_VIEW],
              <MessageReportsPage />,
            )}
          />

          {/* ======================================================
              DOMAIN ADMINISTRATION
          ====================================================== */}

          <Route
            path="domains"
            element={guarded(
              [P.SYSTEM_SETTINGS],
              <DomainAdminDashboard />,
            )}
          />

          <Route
            path="domains/settings"
            element={guarded(
              [P.SYSTEM_SETTINGS],
              <DomainSettingsPage />,
            )}
          />

          <Route
            path="domains/campaigns"
            element={guarded(
              [P.SYSTEM_SETTINGS],
              <DomainCampaignsPage />,
            )}
          />

          <Route
            path="domains/authorizations"
            element={guarded(
              [P.SYSTEM_SETTINGS],
              <DomainAuthorizationsPage />,
            )}
          />

          <Route
            path="domains/management"
            element={guarded(
              [P.SYSTEM_SETTINGS],
              <DomainManagementPage />,
            )}
          />

          {/* Fockis domain prices & organization fees (one list for every *.fockis.com) */}
          <Route
            path="domains/pricing"
            element={guarded(
              [P.DOMAINS_VIEW],
              <DomainPricingPage />,
            )}
          />

          <Route
            path="domains/fees"
            element={guarded(
              [P.DOMAINS_VIEW],
              <DomainFeesPage />,
            )}
          />

          <Route
            path="domains/fees/:organizationId"
            element={guarded(
              [P.DOMAINS_VIEW],
              <DomainFeeDetailPage />,
            )}
          />

          <Route
            path="domains/personal"
            element={guarded(
              [P.DOMAINS_VIEW],
              <PersonalDomainsPage />,
            )}
          />

          <Route
            path="domains/personal/:id"
            element={guarded(
              [P.DOMAINS_VIEW],
              <PersonalDomainDetailPage />,
            )}
          />

          {/* ======================================================
              LIVE / MEETINGS / OTHER MODULES
          ====================================================== */}

          <Route
            path="live"
            element={guarded(
              [P.LIVE_VIEW],
              <ModulePendingPage
                title="Live"
                description="Live streams and moderation."
              />,
            )}
          />

          <Route
            path="meetings"
            element={guarded(
              [P.MEETINGS_VIEW],
              <ModulePendingPage
                title="Meetings"
                description="Meetings and recordings."
              />,
            )}
          />

          <Route
            path="realestate"
            element={guarded(
              [P.REALESTATE_VIEW],
              <ModulePendingPage
                title="Real Estate"
                description="Properties, agents, and listings."
              />,
            )}
          />

          <Route
            path="documents"
            element={guarded(
              [P.DOCUMENTS_VIEW],
              <ModulePendingPage
                title="Documents"
                description="Scanned documents and OCR jobs."
              />,
            )}
          />

          <Route
            path="design"
            element={guarded(
              [P.DESIGN_VIEW],
              <ModulePendingPage
                title="Design Studio"
                description="Design templates and reported designs."
              />,
            )}
          />

          <Route
            path="playlists"
            element={guarded(
              [P.PLAYLISTS_VIEW],
              <ModulePendingPage
                title="Playlists"
                description="Playlists and reports."
              />,
            )}
          />

          <Route
            path="reviews"
            element={guarded(
              [P.REVIEWS_VIEW],
              <ModulePendingPage
                title="Reviews"
                description="Platform-wide review moderation."
              />,
            )}
          />

          {/* ======================================================
              ANALYTICS
          ====================================================== */}

          <Route
            path="analytics"
            element={guarded(
              [P.ANALYTICS_VIEW],
              <ModulePendingPage
                title="Global Analytics"
                description="Platform-wide analytics and charts."
              />,
            )}
          />

          {/* ======================================================
              SECURITY
          ====================================================== */}

          <Route
            path="security/*"
            element={guarded(
              [P.SECURITY_VIEW],
              <SecurityRoutes />,
            )}
          />

          {/* ======================================================
              AUDIT
          ====================================================== */}

          <Route
            path="audit"
            element={guarded(
              [P.AUDIT_VIEW],
              <AuditLogsPage />,
            )}
          />

          {/* ======================================================
              SYSTEM
          ====================================================== */}

          <Route
            path="system/settings"
            element={guarded(
              [P.SYSTEM_SETTINGS],
              <ModulePendingPage
                title="System Settings"
                description="Global platform configuration."
              />,
            )}
          />

          <Route
            path="system/features"
            element={guarded(
              [P.SYSTEM_FEATURES],
              <ModulePendingPage
                title="Feature Flags"
                description="Toggle platform features on or off."
              />,
            )}
          />

          <Route
            path="system/emergency"
            element={guarded(
              [
                P.EMERGENCY_EXECUTE,
                P.EMERGENCY_VIEW,
              ],
              <ModulePendingPage
                title="Emergency Center"
                description="Restricted to SUPER_ADMIN and authorized SECURITY_ADMIN users."
              />,
            )}
          />

          {/* ======================================================
              ACCESS DENIED
          ====================================================== */}

          <Route
            path="403"
            element={<AccessDeniedPage />}
          />

          <Route
            path="*"
            element={<AccessDeniedPage />}
          />

        </Route>
      </Routes>
    </AdminRouteGuard>
  );
}

export default AdminRoutes;