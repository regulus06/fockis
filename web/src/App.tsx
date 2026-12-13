import React from "react";
import {
  Navigate,
  Route,
  Routes,
  useLocation,
  useParams,
} from "react-router-dom";

import Layout from "./components/Layout";

// ============================================================================
// PAYMENT
// ============================================================================

import StripeProvider from "./features/payments/StripeProvider";
import CheckoutPage from "./features/payments/pages/CheckoutPage";

// ============================================================================
// ROUTES
// ============================================================================

import { SellerRoutes } from "./routes/SellerRoutes";
import { AdminRoutes } from "./features/admin/routes/AdminRoutes";
import { RealestateRoutes } from "./routes/RealestateRoutes";
import { CareersRoutes } from "./routes/CareersRoutes";
import { HelpRoutes } from "./routes/HelpRoutes";
import { ServicesSupportRoutes } from "./routes/ServicesSupportRoutes";
import { PortfolioRoutes } from "./routes/PortfolioRoutes";
import { WorkspaceRoutes } from "./routes/WorkspaceRoutes";
import { PolicyCenterRoutes } from "./routes/PolicyCenterRoutes";
import NotificationsPage from "./features/notifications/pages/NotificationsPage";
import { EmployerRoutes } from "./features/employer/routes/EmployerRoutes";

// ============================================================================
// FOCKIS SHOP
// ============================================================================

import { shopRoutes } from "./features/fockis-shop/routes/shopRoutes";

// ============================================================================
// FOCKIS WEBSITE STUDIO
// ============================================================================

import {
  HostedWebsiteRoute,
  PublicWebsiteRoute,
  WebsiteStudioRoutes,
  isWebsiteStudioHost,
} from "./features/website-studio/routes/WebsiteStudioRoutes";

// ============================================================================
// FOCKIS TRAVEL
// ============================================================================

import TravelRoutes from "./features/fockis-travel/routes/TravelRoutes";

// ============================================================================
// FOCKIS ACADEMY
// ============================================================================

import AcademyRoutes from "./fockis-src/routes/AcademyRoutes";

// ============================================================================
// FOCKIS ORGANIZATIONS
// ============================================================================

import OrganizationsHomePage from "./features/organizations/pages/OrganizationsHomePage";
import OrganizationsPage from "./features/organizations/pages/OrganizationsPage";
import OrganizationPage from "./features/organizations/pages/OrganizationPage";
import { OrgHandleRoute, OrganizationHostRoute, OrganizationIdRoute, isOrganizationHost } from "./features/organizations/website/OrgPublicRoutes";
import MinistryPublicPage from "./features/organizations/pages/MinistryPublicPage";
import MinistryCheckInPage from "./features/organizations/pages/MinistryCheckInPage";
import OrganizationMembersPage from "./features/organizations/pages/OrganizationMembersPage";
import OrganizationMemberProfilePage from "./features/organizations/pages/OrganizationMemberProfilePage";
import OrganizationDepartmentsPage from "./features/organizations/pages/OrganizationDepartmentsPage";
import GroupsPage from "./features/organizations/communities/GroupsPage";
import NewsRoutes from "./features/news/NewsRoutes";
import GroupProfilePage from "./features/organizations/communities/GroupProfilePage";
import InviteLinkPage from "./features/organizations/communities/InviteLinkPage";
import OrganizationEventsPage from "./features/organizations/pages/OrganizationEventsPage";
import OrganizationLivePage from "./features/organizations/pages/OrganizationLivePage";
import LiveWatchPage from "./features/organizations/live-center/LiveWatchPage";
import OrganizationLivestreamPage from "./features/organizations/pages/OrganizationLivestreamPage";
import OrganizationAttendancePage from "./features/organizations/pages/OrganizationAttendancePage";
import OrganizationAttendanceHubPage from "./features/organizations/pages/OrganizationAttendanceHubPage";
import OrganizationCommunicationPage from "./features/organizations/pages/OrganizationCommunicationPage";
import OrganizationMediaLibrary from "./features/organizations/pages/OrganizationMediaLibrary";
import { OrganizationMediaDetailPage, OrganizationsMediaPage } from "./features/organizations/home/OrganizationsMediaPages";
// Showcase & Demo Center: loaded only when opened (each demo is fictional sample content).
const ShowcaseLanding = React.lazy(() => import("./features/organizations/showcase/ShowcasePage").then((m) => ({ default: m.ShowcasePage })));
const ShowcaseDetails = React.lazy(() => import("./features/organizations/showcase/ShowcasePage").then((m) => ({ default: m.ShowcaseDetailsPage })));
const ShowcaseDemo = React.lazy(() => import("./features/organizations/showcase/DemoCenter"));
// Category system: records manager and Website & tools (non-faith categories).
const CategoryItemsPage = React.lazy(() => import("./features/organizations/categories/CategoryAdminPages").then((m) => ({ default: m.CategoryItemsPage })));
const CategoryWebsiteSettingsPage = React.lazy(() => import("./features/organizations/categories/CategoryAdminPages").then((m) => ({ default: m.CategoryWebsiteSettingsPage })));
const showcaseFallback = <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", background: "#071d49", color: "#fff", fontWeight: 700 }}>Fockis Organizations…</div>;
import OrganizationPlanVisitPage from "./features/organizations/pages/OrganizationPlanVisitPage";
import OrganizationJoinPage from "./features/organizations/pages/OrganizationJoinPage";
import OrganizationMyHistoryPage from "./features/organizations/pages/OrganizationMyHistoryPage";
import OrganizationVisitRequestsPage from "./features/organizations/admin/OrganizationVisitRequestsPage";
import RequestsPage from "./features/organizations/requests/RequestsPage";
import GivingAdminPage from "./features/organizations/giving/GivingAdminPage";
import OrgPayoutsPage from "./features/organizations/giving/OrgPayoutsPage";
import OrganizationBadgesPage from "./features/organizations/admin/OrganizationBadgesPage";
import OrganizationMyBadgePage from "./features/organizations/pages/OrganizationMyBadgePage";
import BadgeVerifyPage from "./features/organizations/badges/BadgeVerifyPage";

// ============================================================================
// ORGANIZATION MEMBER PORTAL
// ============================================================================

import OrganizationMemberPortalPage from "./features/organizations/pages/OrganizationMemberPortalPage";
import OrganizationMemberSettingsPage from "./features/organizations/pages/OrganizationMemberSettingsPage";

// ============================================================================
// ORGANIZATION ADMIN
// ============================================================================

import OrganizationAdminDashboard from "./features/organizations/admin/OrganizationAdminDashboard";
import OrganizationDepartmentManagement from "./features/organizations/admin/OrganizationDepartmentManagement";
import MinistriesPage from "./features/organizations/ministries/MinistriesPage";
import OrganizationEventManagement from "./features/organizations/admin/OrganizationEventManagement";
import CreateMemberPage from "./features/organizations/admin/members/CreateMemberPage";
import ConnectAdminPage from "./features/organizations/admin/ConnectAdminPage";
import VisitorRegistrationPage from "./features/organizations/connect/VisitorRegistrationPage";
import InvitationsAdminPage from "./features/organizations/admin/invitations/InvitationsAdminPage";
import ServicesSchedulesPage from "./features/organizations/admin/schedules/ServicesSchedulesPage";
import PublicSchedulePage from "./features/organizations/schedules/public/PublicSchedulePage";
import PublicServicePage from "./features/organizations/schedules/public/PublicServicePage";
import ServiceCheckInPage from "./features/organizations/schedules/public/ServiceCheckInPage";
import SmartCheckinPage from "./features/organizations/admin/checkin/SmartCheckinPage";
import CheckinDisplayPage from "./features/organizations/checkin/display/CheckinDisplayPage";
import CheckInScanPage from "./features/organizations/checkin/scan/CheckInScanPage";
import MyAttendancePage from "./features/organizations/checkin/MyAttendancePage";
import InviteLandingPage from "./features/organizations/invitations/InviteLandingPage";
import CertificateVerifyPage from "./features/organizations/invitations/CertificateVerifyPage";
import MyInvitationsPage from "./features/organizations/invitations/MyInvitationsPage";
import OrganizationMembersAdminPage from "./features/organizations/admin/OrganizationMembersAdminPage";
import CreateOrganizationWizard from "./features/organizations/admin/CreateOrganizationWizard";
import RequireOrgAdmin, { LegacyAdminRedirect } from "./features/organizations/ui/RequireOrgAdmin";
// Profile & Locations (redesigned edit view of the organization profile; same APIs).
import ProfileLocationsPage from "./features/organizations/admin/ProfileLocationsPage";
import OrganizationSettingsPage from "./features/organizations/admin/OrganizationSettingsPage";
import SettingsRolesPage from "./features/organizations/settings-center/SettingsRolesPage";
import OrganizationAdminLivestreamPage from "./features/organizations/admin/live/OrganizationAdminLivestreamPage";

// ============================================================================
// AUTH
// ============================================================================

import Login from "./pages/Login";
import Register from "./pages/Register";
import ForgotPassword from "./pages/ForgotPassword";
import ResetPassword from "./pages/ResetPassword";

// ============================================================================
// GENERAL
// ============================================================================

import FockisFeedPage from "./pages/FockisFeedPage";
import AccountSettingsPage from "./features/account/pages/AccountSettingsPage";
import AgeAssurancePage from "./features/account/pages/AgeAssurancePage";
import FamilyCenterPage from "./features/family/FamilyCenterPage";
import FamilyJoinPage from "./features/family/FamilyJoinPage";
import FamilyRouteGate from "./features/family/FamilyRouteGate";
import PublicFamilyPage from "./features/family/PublicFamilyPage";
import MyFockisDomainPage from "./features/account/fockis-domain/MyFockisDomainPage";
import MyFockisDomainPayPage from "./features/account/fockis-domain/MyFockisDomainPayPage";
import FockisProfilePage from "./features/gifts/fockisprofile/pages/FockisProfilePage";
import LegalPolicyPage from "./pages/legal/LegalPolicyPage";

// ============================================================================
// MESSAGES
// ============================================================================

import MessagesPage from "./messages/pages/MessagesPage";
import FockisIdPage from "./messages/pages/FockisIdPage";
import CallLayer from "./messages/calls/CallLayer";

// ============================================================================
// MEETINGS
// ============================================================================

import MeetingsRoutes from "./features/meetings/pages/MeetingsRoutes";
import MeetingJoinPage from "./features/meetings/pages/MeetingJoinPage";

// ============================================================================
// MAP
// ============================================================================

import { FockisMap } from "./map/FockisMap";
import MapsApp from "./map/maps/MapsApp";

// ============================================================================
// FRIENDS
// ============================================================================

import FockisFriendsPage from "./features/gifts/fockisprofile/pages/FockisFriendsPage";
import FockisSentRequestsPage from "./features/gifts/fockisprofile/pages/FockisSentRequestsPage";
import FockisBlockedUsersPage from "./features/gifts/fockisprofile/pages/FockisBlockedUsersPage";

// ============================================================================
// ORDERS
// ============================================================================

import OrdersPage from "./features/orders/pages/OrdersPage";

// ============================================================================
// MY LIVE
// ============================================================================

import MyLiveApp from "./my-live/app";
import LiveManagerPage from "./my-live/manager/LiveManagerPage";
import LiveViewer from "./my-live/viewer/LiveViewer";

import "./my-live/styles/app.scss";
import "./my-live/styles/viewer.scss";

// ============================================================================
// GIFTS
// ============================================================================

import GiftStorePage from "./features/gifts/pages/GiftStorePage";
import GiftsCoinsSettingsPage from "./features/gifts-coins/GiftsCoinsSettingsPage";
import { BuyCoinsPage as GcBuyCoinsPage, GiftHistoryPage, SpendingLimitsPage, WalletTransactionsPage } from "./features/gifts-coins/GcUserPages";

// ============================================================================
// EARNINGS
// ============================================================================

import EarningsPage from "./features/earnings/pages/EarningsPage";


// ============================================================================
// MARKETING
// ============================================================================

import FockisMarketingRoutes from "./features/admin/fockismail/routes/FockisMarketingRoutes";
import AdsRoutes from "./features/marketing/routes/AdsRoutes";

// ============================================================================
// SUBSCRIPTIONS
// ============================================================================

import SubscriptionPage from "./features/subscriptions/pages/SubscriptionPage";
import SubscriptionPlansPage from "./features/subscriptions/pages/SubscriptionPlans";
import SubscriptionBillingPage from "./features/subscriptions/pages/SubscriptionBillingPage";
import SubscriptionSuccessPage from "./features/subscriptions/pages/SubscriptionSuccessPage";
import SubscriptionCancelPage from "./features/subscriptions/pages/SubscriptionCancelPage";
import SubscriptionPlanManagementPage from "./features/subscriptions/pages/SubscriptionPlanManagementPage";

// ============================================================================
// WALLET
// ============================================================================


// ============================================================================
// FOCKIS MUSIC
// ============================================================================

import MusicHomePage from "./features/music/pages/MusicHomePage";
import MyPlaylistsPage from "./features/playlists/pages/MyPlaylistsPage";
import MusicChartsPage from "./features/music/pages/MusicChartsPage";
import MusicContentDetailsPage from "./features/music/pages/MusicContentDetailsPage";
import MusicProducerDashboardPage from "./features/music/pages/MusicProducerDashboardPage";
import MusicCreateReleasePage from "./features/music/pages/MusicCreateReleasePage";
import MusicBecomeProducerPage from "./features/music/pages/MusicBecomeProducerPage";
import MusicProducerProfilePage from "./features/music/pages/MusicProducerProfilePage";
import MusicProducerTeamPage from "./features/music/pages/MusicProducerTeamPage";

// ============================================================================
// FOCKIS ORGANIZATION IDENTITY
// ============================================================================

import OrganizationIdentityLauncherPage from "./features/organization-identity/pages/OrganizationIdentityLauncherPage";
import OrganizationIdentityHomePage from "./features/organization-identity/pages/OrganizationIdentityHomePage";
import OrganizationManagedUsersPage from "./features/organization-identity/pages/OrganizationManagedUsersPage";
import OrganizationCreateUserPage from "./features/organization-identity/pages/OrganizationCreateUserPage";
import OrganizationUserDetailsPage from "./features/organization-identity/pages/OrganizationUserDetailsPage";
import OrganizationDomainsPage from "./features/organization-identity/pages/OrganizationDomainsPage";
import OrganizationAddDomainPage from "./features/organization-identity/pages/OrganizationAddDomainPage";
import OrganizationDomainDetailsPage from "./features/organization-identity/pages/OrganizationDomainDetailsPage";
import OrganizationDomainCheckoutPage from "./features/organization-identity/pages/OrganizationDomainCheckoutPage";
import OrganizationIdentitySettingsPage from "./features/organization-identity/pages/OrganizationIdentitySettingsPage";

// ============================================================================
// FOCKIS EVENTS
// ============================================================================

import EventsPage from "./features/events/pages/EventsPage";
import CreateEventPage from "./features/events/pages/CreateEventPage";
import EditEventPage from "./features/events/pages/EditEventPage";
import EventDetailsPage from "./features/events/pages/EventDetailsPage";
import MyEventsPage from "./features/events/pages/MyEventsPage";
import PastEventsPage from "./features/events/pages/PastEventsPage";
import MyRsvpsPage from "./features/events/pages/MyRsvpsPage";
import EventRegistrationPage from "./features/events/registrations/RegistrationPage";
import RegistrationConfirmationPage from "./features/events/registrations/RegistrationConfirmationPage";
import EventRegistrationsPage from "./features/events/registrations/EventRegistrationsPage";
import EventCheckInPage from "./features/events/registrations/EventCheckInPage";
import MyModerationPage from "./features/reports/pages/MyModerationPage";

// ============================================================================
// BUSINESSES
// ============================================================================

import BusinessesPage from "./features/businesses/pages/BusinessesPage";
import BusinessPage from "./features/businesses/pages/BusinessPage";
import BusinessManagerPage from "./features/businesses/pages/BusinessManagerPage";
import CreateBusinessPage from "./features/businesses/pages/CreateBusinessPage";

// ============================================================================
// CREATE
// ============================================================================

import FockisCreatePage from "./create/pages/FockisCreatePage";
import CreateDocumentPage from "./create/pages/CreateDocumentPage";
import DocumentEditorPage from "./create/pages/DocumentEditorPage";
import DocumentScannerPage from "./create/pages/DocumentScannerPage";

// ============================================================================
// FOCKIS AI
// ============================================================================

import AiStudioPage from "./features/ai/pages/AiStudioPage";
import AiVideoPage from "./features/ai/pages/AiVideoPage";
import AiVideoResultPage from "./features/ai/pages/AiVideoResultPage";
import AiMusicPage from "./features/ai/pages/AiMusicPage";
import AiImagePage from "./features/ai/pages/AiImagePage";
import AiDesignPage from "./features/ai/pages/AiDesignPage";
import AiVoicePage from "./features/ai/pages/AiVoicePage";
import AiHistoryPage from "./features/ai/pages/AiHistoryPage";
import FockisAiPage from "./features/fockis-ai-user-frontend/pages/FockisAiPage";

// ============================================================================
// ORGANIZATION IDENTITY ROUTE WRAPPERS
// ============================================================================

function OrganizationIdentityHomeRoute(): React.JSX.Element {
  const { organizationId } =
    useParams<{ organizationId: string }>();

  if (!organizationId) {
    return <Navigate to="/fockis-preview" replace />;
  }

  return (
    <OrganizationIdentityHomePage
      organizationId={organizationId}
    />
  );
}

function OrganizationManagedUsersRoute(): React.JSX.Element {
  const { organizationId } =
    useParams<{ organizationId: string }>();

  if (!organizationId) {
    return <Navigate to="/fockis-preview" replace />;
  }

  return (
    <OrganizationManagedUsersPage
      organizationId={organizationId}
    />
  );
}

function OrganizationDomainsRoute(): React.JSX.Element {
  const { organizationId } =
    useParams<{ organizationId: string }>();

  if (!organizationId) {
    return <Navigate to="/fockis-preview" replace />;
  }

  return (
    <OrganizationDomainsPage
      organizationId={organizationId}
    />
  );
}

// ============================================================================
// GENERIC ORGANIZATION ROUTE WRAPPERS
// ============================================================================

function OrganizationHomeRoute(): React.JSX.Element {
  const { organizationId } =
    useParams<{ organizationId: string }>();

  if (!organizationId) {
    return <Navigate to="/organizations" replace />;
  }

  // Old /organizations/:id links show the organization's public name instead.
  return <OrganizationIdRoute />;
}

function OrganizationMembersRoute(): React.JSX.Element {
  const { organizationId } =
    useParams<{ organizationId: string }>();

  if (!organizationId) {
    return <Navigate to="/organizations" replace />;
  }

  return <OrganizationMembersPage />;
}

function OrganizationMemberProfileRoute(): React.JSX.Element {
  const { organizationId, memberId } =
    useParams<{
      organizationId: string;
      memberId: string;
    }>();

  if (!organizationId || !memberId) {
    return <Navigate to="/organizations" replace />;
  }

  return <OrganizationMemberProfilePage />;
}

function OrganizationDepartmentsRoute(): React.JSX.Element {
  const { organizationId } =
    useParams<{ organizationId: string }>();

  if (!organizationId) {
    return <Navigate to="/organizations" replace />;
  }

  return <OrganizationDepartmentsPage />;
}

function OrganizationGroupsRoute(): React.JSX.Element {
  const { organizationId } =
    useParams<{ organizationId: string }>();

  if (!organizationId) {
    return <Navigate to="/organizations" replace />;
  }

  return <GroupsPage />;
}

// ============================================================================
// ORGANIZATION MEMBER PORTAL
// ============================================================================

function OrganizationMemberPortalRoute(): React.JSX.Element {
  return <OrganizationMemberPortalPage />;
}

function OrganizationMemberSettingsRoute(): React.JSX.Element {
  return <OrganizationMemberSettingsPage />;
}

// ============================================================================
// ORGANIZATION EVENTS
// ============================================================================

function OrganizationEventsRoute(): React.JSX.Element {
  const { organizationId } =
    useParams<{ organizationId: string }>();

  if (!organizationId) {
    return <Navigate to="/organizations" replace />;
  }

  return <EventsPage />;
}

function OrganizationCreateEventRoute(): React.JSX.Element {
  const { organizationId } =
    useParams<{ organizationId: string }>();

  if (!organizationId) {
    return <Navigate to="/events/create" replace />;
  }

  return <CreateEventPage />;
}

function OrganizationEventDetailsRoute(): React.JSX.Element {
  const { organizationId, eventId } =
    useParams<{
      organizationId: string;
      eventId: string;
    }>();

  if (!organizationId || !eventId) {
    return <Navigate to="/events" replace />;
  }

  return <EventDetailsPage />;
}

function OrganizationEditEventRoute(): React.JSX.Element {
  const { organizationId, eventId } =
    useParams<{
      organizationId: string;
      eventId: string;
    }>();

  if (!organizationId || !eventId) {
    return <Navigate to="/events" replace />;
  }

  return <EditEventPage />;
}

// ============================================================================
// OTHER ORGANIZATION ROUTES
// ============================================================================

function OrganizationLiveRoute(): React.JSX.Element {
  const { organizationId } =
    useParams<{ organizationId: string }>();

  if (!organizationId) {
    return <Navigate to="/organizations" replace />;
  }

  return <OrganizationLivePage />;
}

function OrganizationMediaRoute(): React.JSX.Element {
  const { organizationId } =
    useParams<{ organizationId: string }>();

  if (!organizationId) {
    return <Navigate to="/organizations" replace />;
  }

  return <OrganizationMediaLibrary />;
}

function OrganizationCommunicationRoute(): React.JSX.Element {
  const { organizationId } =
    useParams<{ organizationId: string }>();

  if (!organizationId) {
    return <Navigate to="/organizations" replace />;
  }

  return <OrganizationCommunicationPage />;
}

function OrganizationAttendanceRoute(): React.JSX.Element {
  const { organizationId } =
    useParams<{ organizationId: string }>();

  if (!organizationId) {
    return <Navigate to="/organizations" replace />;
  }

  // Attendance is now per ministry; this page links to each one.
  return <OrganizationAttendanceHubPage />;
}

function OrganizationVisitRoute(): React.JSX.Element {
  const { organizationId } =
    useParams<{ organizationId: string }>();

  if (!organizationId) {
    return <Navigate to="/organizations" replace />;
  }

  return <OrganizationPlanVisitPage />;
}

// ============================================================================
// ORGANIZATION ADMIN ROUTES
// ============================================================================

function OrganizationAdminDashboardRoute(): React.JSX.Element {
  const { organizationId } =
    useParams<{ organizationId: string }>();

  if (!organizationId) {
    return <Navigate to="/organizations" replace />;
  }

  return <OrganizationAdminDashboard />;
}

/**
 * /organizations — the Fockis Organizations homepage. Older links that carry
 * search filters (?search=, ?category=, ?type=, ?page=) still open the
 * directory, now at /organizations/discover.
 */
function OrganizationsLandingRoute(): React.JSX.Element {
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  if (["search", "category", "type", "page"].some((k) => params.has(k))) {
    return <Navigate to={`/organizations/discover${search}`} replace />;
  }
  return <OrganizationsHomePage />;
}

function OrganizationAdminMembersRoute(): React.JSX.Element {
  const { organizationId } =
    useParams<{ organizationId: string }>();

  if (!organizationId) {
    return <Navigate to="/organizations" replace />;
  }

  return <OrganizationMembersAdminPage />;
}

function OrganizationAdminDepartmentsRoute(): React.JSX.Element {
  const { organizationId } =
    useParams<{ organizationId: string }>();

  if (!organizationId) {
    return <Navigate to="/organizations" replace />;
  }

  // Ministries dashboard (faith organizations); other organization types keep
  // the departments screen — MinistriesPage switches by organization type.
  return <MinistriesPage />;
}

function OrganizationAdminGroupsRoute(): React.JSX.Element {
  const { organizationId } =
    useParams<{ organizationId: string }>();

  if (!organizationId) {
    return <Navigate to="/organizations" replace />;
  }

  return <GroupsPage />;
}

function OrganizationAdminEventsRoute(): React.JSX.Element {
  const { organizationId } =
    useParams<{ organizationId: string }>();

  if (!organizationId) {
    return <Navigate to="/organizations" replace />;
  }

  return <OrganizationEventManagement />;
}

function OrganizationAdminLiveRoute(): React.JSX.Element {
  const { organizationId } =
    useParams<{ organizationId: string }>();

  if (!organizationId) {
    return <Navigate to="/organizations" replace />;
  }

  return <OrganizationAdminLivestreamPage />;
}

function OrganizationAdminMediaRoute(): React.JSX.Element {
  const { organizationId } =
    useParams<{ organizationId: string }>();

  if (!organizationId) {
    return <Navigate to="/organizations" replace />;
  }

  return <OrganizationMediaLibrary />;
}

function OrganizationAdminSettingsRoute(): React.JSX.Element {
  const { organizationId } =
    useParams<{ organizationId: string }>();

  if (!organizationId) {
    return <Navigate to="/organizations" replace />;
  }

  // Settings & Roles (Organization Administration Center).
  return <SettingsRolesPage />;
}

// ============================================================================
// ORGANIZATION ADMIN IDENTITY
// ============================================================================

function OrganizationAdminIdentityRoute(): React.JSX.Element {
  const { organizationId } =
    useParams<{ organizationId: string }>();

  if (!organizationId) {
    return <Navigate to="/organizations" replace />;
  }

  return (
    <OrganizationIdentityHomePage
      organizationId={organizationId}
    />
  );
}

function OrganizationAdminManagedUsersRoute(): React.JSX.Element {
  const { organizationId } =
    useParams<{ organizationId: string }>();

  if (!organizationId) {
    return <Navigate to="/organizations" replace />;
  }

  return (
    <OrganizationManagedUsersPage
      organizationId={organizationId}
    />
  );
}

function OrganizationAdminCreateUserRoute(): React.JSX.Element {
  const { organizationId } =
    useParams<{ organizationId: string }>();

  if (!organizationId) {
    return <Navigate to="/organizations" replace />;
  }

  return <OrganizationCreateUserPage />;
}

function OrganizationAdminUserDetailsRoute(): React.JSX.Element {
  const { organizationId, userId } =
    useParams<{
      organizationId: string;
      userId: string;
    }>();

  if (!organizationId || !userId) {
    return <Navigate to="/organizations" replace />;
  }

  return <OrganizationUserDetailsPage />;
}

function OrganizationAdminDomainsRoute(): React.JSX.Element {
  const { organizationId } =
    useParams<{ organizationId: string }>();

  if (!organizationId) {
    return <Navigate to="/organizations" replace />;
  }

  return (
    <OrganizationDomainsPage
      organizationId={organizationId}
    />
  );
}

function OrganizationAdminAddDomainRoute(): React.JSX.Element {
  const { organizationId } =
    useParams<{ organizationId: string }>();

  if (!organizationId) {
    return <Navigate to="/organizations" replace />;
  }

  return <OrganizationAddDomainPage />;
}

function OrganizationAdminDomainDetailsRoute(): React.JSX.Element {
  const { organizationId, domainId } =
    useParams<{
      organizationId: string;
      domainId: string;
    }>();

  if (!organizationId || !domainId) {
    return <Navigate to="/organizations" replace />;
  }

  return <OrganizationDomainDetailsPage />;
}

function OrganizationAdminIdentitySettingsRoute(): React.JSX.Element {
  const { organizationId } =
    useParams<{ organizationId: string }>();

  if (!organizationId) {
    return <Navigate to="/organizations" replace />;
  }

  return <OrganizationIdentitySettingsPage />;
}

// ============================================================================
// LEGACY CHURCH ORGANIZATION IDENTITY
// ============================================================================

function ChurchOrganizationIdentityHomeRoute(): React.JSX.Element {
  const { organizationId } =
    useParams<{ organizationId: string }>();

  if (!organizationId) {
    return <Navigate to="/church/organizations" replace />;
  }

  return (
    <OrganizationIdentityHomePage
      organizationId={organizationId}
    />
  );
}

function ChurchOrganizationManagedUsersRoute(): React.JSX.Element {
  const { organizationId } =
    useParams<{ organizationId: string }>();

  if (!organizationId) {
    return <Navigate to="/church/organizations" replace />;
  }

  return (
    <OrganizationManagedUsersPage
      organizationId={organizationId}
    />
  );
}

function ChurchOrganizationDomainsRoute(): React.JSX.Element {
  const { organizationId } =
    useParams<{ organizationId: string }>();

  if (!organizationId) {
    return <Navigate to="/church/organizations" replace />;
  }

  return (
    <OrganizationDomainsPage
      organizationId={organizationId}
    />
  );
}

// ============================================================================
// LEGACY CREATE USER REDIRECT
// ============================================================================

function LegacyOrganizationCreateUserRedirect(): React.JSX.Element {
  const { organizationId } =
    useParams<{ organizationId: string }>();

  if (!organizationId) {
    return <Navigate to="/fockis-preview" replace />;
  }

  return (
    <Navigate
      to={`/organizations/${encodeURIComponent(
        organizationId,
      )}/identity/users/new`}
      replace
    />
  );
}

// ============================================================================
// MUSIC TEAM
// ============================================================================

function MusicProducerTeamRoute(): React.JSX.Element {
  const { organizationId } =
    useParams<{ organizationId: string }>();

  if (!organizationId) {
    return <Navigate to="/organization-identity" replace />;
  }

  return <MusicProducerTeamPage />;
}

// ============================================================================
// UNIVERSAL CHECKOUT
// ============================================================================

export interface CheckoutRouteState {
  type?: string;
  amount?: number;
  currency?: string;
  country?: string;
  purpose?: string;
  referenceId?: string;
  title?: string;
  description?: string;
  metadata?: Record<string, string>;
}

function CheckoutRoute(): React.JSX.Element {
  const location = useLocation();

  const state =
    (location.state ?? {}) as CheckoutRouteState;

  const amount =
    typeof state.amount === "number" &&
    Number.isFinite(state.amount) &&
    state.amount > 0
      ? state.amount
      : 10;

  const currency =
    typeof state.currency === "string" &&
    state.currency.trim().length > 0
      ? state.currency.trim().toUpperCase()
      : "USD";

  const country =
    typeof state.country === "string" &&
    state.country.trim().length > 0
      ? state.country.trim().toUpperCase()
      : "US";

  const purpose =
    typeof state.purpose === "string" &&
    state.purpose.trim().length > 0
      ? state.purpose.trim().toLowerCase()
      : "other";

  const referenceId =
    typeof state.referenceId === "string" &&
    state.referenceId.trim().length > 0
      ? state.referenceId.trim()
      : `checkout-${Date.now()}`;

  const title =
    typeof state.title === "string" &&
    state.title.trim().length > 0
      ? state.title.trim()
      : "Fockis Checkout";

  const description =
    typeof state.description === "string" &&
    state.description.trim().length > 0
      ? state.description.trim()
      : "Complete your payment securely with Fockis.";

  const handleSuccess = (payment: unknown) => {
    console.log(
      "[Fockis Checkout] Payment succeeded:",
      payment,
    );
  };

  const handleCancel = () => {
    if (window.history.length > 1) {
      window.history.back();
      return;
    }

    window.location.href = "/fockis-preview";
  };

  return (
    <StripeProvider>
      <CheckoutPage
        amount={amount}
        currency={currency}
        country={country}
        purpose={purpose}
        referenceId={referenceId}
        title={title}
        description={description}
        metadata={state.metadata}
        onSuccess={handleSuccess}
        onCancel={handleCancel}
      />
    </StripeProvider>
  );
}

// ============================================================================
// STRIPE TEST CHECKOUT
// ============================================================================

function TestCheckoutRoute(): React.JSX.Element {
  const handleCancel = () => {
    if (window.history.length > 1) {
      window.history.back();
      return;
    }

    window.location.href = "/fockis-preview";
  };

  return (
    <StripeProvider>
      <CheckoutPage
        amount={10}
        currency="USD"
        country="US"
        purpose="other"
        referenceId="stripe-test-001"
        title="Fockis Stripe Test Payment"
        description="This is a test payment using your Fockis Stripe checkout."
        metadata={{
          test: "true",
          source: "fockis-stripe-test",
        }}
        onSuccess={(payment) => {
          console.log(
            "[Fockis Stripe Test] Payment succeeded:",
            payment,
          );
        }}
        onCancel={handleCancel}
      />
    </StripeProvider>
  );
}

// ============================================================================
// APP
// ============================================================================

/** /waves/:postId → that video in the feed's Waves player. */
function WaveRedirect() {
  const { postId = "" } = useParams();
  return <Navigate to={`/fockis-preview?waves=${encodeURIComponent(postId || "1")}`} replace />;
}

function App(): React.JSX.Element {
  // An organization's own Fockis address (e.g. methodiste.fockis.church)
  // shows its page; if no organization owns it, the usual app (or a Website
  // Studio site) is shown instead.
  if (isOrganizationHost()) {
    return <OrganizationHostRoute fallback={isWebsiteStudioHost() ? <HostedWebsiteRoute /> : <FockisApp />} />;
  }

  // Customer websites opened on their own subdomain / custom domain render
  // without the Fockis app shell (Website Studio public hosting).
  if (isWebsiteStudioHost()) {
    return <HostedWebsiteRoute />;
  }

  return <FockisApp />;
}

function FockisApp(): React.JSX.Element {
  return (
    <>
    {/* Incoming / outgoing calls ring on every page, not only in Messages. */}
    <CallLayer />
    {/* A supervised teen sees why a restricted page is unavailable (the API enforces it too). */}
    <FamilyRouteGate>
    <Routes>
      {/* ====================================================================
          AUTH
      ==================================================================== */}

      <Route
        path="/login"
        element={<Login />}
      />

      <Route
        path="/register"
        element={<Register />}
      />

      {/* Family & Child Safety: public page, invitation link (no sign-in needed to open). */}
      <Route path="/family" element={<PublicFamilyPage />} />
      <Route path="/family/join" element={<FamilyJoinPage />} />

      <Route
        path="/forgot-password"
        element={<ForgotPassword />}
      />

      <Route
        path="/reset-password"
        element={<ResetPassword />}
      />

      {/* ====================================================================
          FOCKIS WEBSITE STUDIO (full-screen, outside the app layout)
      ==================================================================== */}

      <Route
        path="/website-studio/*"
        element={<WebsiteStudioRoutes />}
      />

      {/* ====================================================================
          OFFICIAL FOCKIS SERVICES & SUPPORT CENTER (/support/*): own
          navigation and footer, open to guests.
      ==================================================================== */}

      {ServicesSupportRoutes()}

      {/* FOCKIS PORTFOLIO (/portfolio/*): own header, open to guests for public pages. */}
      {PortfolioRoutes()}

      {/* ====================================================================
          PERSONAL WORKSPACE (/workspace/*): own navy sidebar, signed-in
          users (the layout redirects guests to login).
      ==================================================================== */}

      {WorkspaceRoutes()}

      <Route
        path="/s/:siteSlug/*"
        element={<PublicWebsiteRoute />}
      />

      {/* ====================================================================
          FOCKIS NEWS & MEDIA (own frame: Fockis sidebar + news masthead)
      ==================================================================== */}

      <Route
        path="/news/*"
        element={<NewsRoutes />}
      />

      {/* ====================================================================
          GLOBAL ADMIN
      ==================================================================== */}

      {/* ====================================================================
          FOCKIS MARKETING ADMIN

          These specific routes must be outside the main Layout route tree.
          The generic /admin/* route is handled by AdminRoutes, so keeping
          these routes inside Layout causes the marketing pages to fall into
          the generic admin router instead of rendering the marketing app.
      ==================================================================== */}

      <Route
        path="/admin/fockismail/*"
        element={
          <FockisMarketingRoutes
            section="mailchimp"
            audienceId={
              import.meta.env.VITE_MAILCHIMP_AUDIENCE_ID || ""
            }
          />
        }
      />

      <Route
        path="/admin/fockismail/agency/*"
        element={
          <FockisMarketingRoutes
            section="agency"
            audienceId={
              import.meta.env.VITE_MAILCHIMP_AUDIENCE_ID || ""
            }
          />
        }
      />

      <Route
        path="/admin/fockismail/billing/*"
        element={
          <FockisMarketingRoutes
            section="billing"
            audienceId={
              import.meta.env.VITE_MAILCHIMP_AUDIENCE_ID || ""
            }
          />
        }
      />

      {/* ====================================================================
          FOCKIS MARKETING ALIAS

          Keep the same Fockis Marketing application available from /marketing
          without introducing duplicate page imports or a second marketing
          router.
      ==================================================================== */}

      <Route
        path="/marketing/*"
        element={
          <FockisMarketingRoutes
            section="mailchimp"
            audienceId={
              import.meta.env.VITE_MAILCHIMP_AUDIENCE_ID || ""
            }
          />
        }
      />

      {/* ====================================================================
          FOCKIS ADS

          Advertiser dashboard (features/marketing). It has its own sidebar,
          so it sits outside the main Layout like Fockis Mail above.
      ==================================================================== */}

      <Route
        path="/ads/*"
        element={<AdsRoutes />}
      />

      {/* ====================================================================
          GLOBAL ADMIN
      ==================================================================== */}

      <Route
        path="/admin/*"
        element={<AdminRoutes />}
      />

      {/* ====================================================================
          PUBLIC LIVE
      ==================================================================== */}

      <Route
        path="/live/:id"
        element={<LiveViewer />}
      />

      <Route
        path="/live/view/:id"
        element={<LiveViewer />}
      />

      {/* ====================================================================
          MY LIVE
      ==================================================================== */}

      <Route
        path="/my-live"
        element={<MyLiveApp />}
      />

      <Route
        path="/my-live/studio"
        element={<MyLiveApp />}
      />

      <Route
        path="/my-live/manager"
        element={<LiveManagerPage />}
      />

      <Route
        path="/live/manager"
        element={<LiveManagerPage />}
      />

      <Route
        path="/my-live/:id"
        element={<MyLiveApp />}
      />

      <Route
        path="/live/studio"
        element={<MyLiveApp />}
      />

      <Route
        path="/live/studio/:id"
        element={<MyLiveApp />}
      />

      {/* ====================================================================
          CANONICAL ORGANIZATIONS
      ==================================================================== */}

      <Route
        path="/organizations"
        element={<OrganizationsLandingRoute />}
      />

      <Route
        path="/organizations/discover"
        element={<OrganizationsPage />}
      />

      {/* Showcase & Demo Center: 13 fictional website models, guided tour, demonstration requests. */}
      <Route
        path="/organizations/showcase"
        element={<React.Suspense fallback={showcaseFallback}><ShowcaseLanding /></React.Suspense>}
      />

      <Route
        path="/organizations/showcase/:slug"
        element={<React.Suspense fallback={showcaseFallback}><ShowcaseDetails /></React.Suspense>}
      />

      <Route
        path="/organizations/demo/:slug"
        element={<React.Suspense fallback={showcaseFallback}><ShowcaseDemo /></React.Suspense>}
      />

      {/* Community Media & Resources (public media distributed to Fockis Organizations). */}
      <Route
        path="/organizations/media"
        element={<OrganizationsMediaPage />}
      />

      <Route
        path="/organizations/media/:mediaId"
        element={<OrganizationMediaDetailPage />}
      />

      <Route
        path="/organizations/new"
        element={<CreateOrganizationWizard />}
      />

      <Route
        path="/organization/member-portal"
        element={<OrganizationMemberPortalRoute />}
      />

      <Route
        path="/organization/member"
        element={<OrganizationMemberPortalRoute />}
      />

      <Route
        path="/organization/me"
        element={<OrganizationMemberPortalRoute />}
      />

      <Route
        path="/member/settings"
        element={<OrganizationMemberSettingsRoute />}
      />

      <Route
        path="/organizations/:organizationId"
        element={<OrganizationHomeRoute />}
      />

      {/* Public name: fockis.com/o/methodiste (old names redirect to the current one). */}
      <Route
        path="/o/:handle"
        element={<OrgHandleRoute />}
      />

      {/* Shareable join link: a short form to ask to join. */}
      <Route
        path="/organizations/:organizationId/join"
        element={<OrganizationJoinPage />}
      />

      {/* A member's own badge (ID card with QR code). */}
      <Route
        path="/organizations/:organizationId/my-badge"
        element={<OrganizationMyBadgePage />}
      />

      {/* What a badge QR code opens. Public. */}
      <Route
        path="/badges/verify/:token"
        element={<BadgeVerifyPage />}
      />

      {/* Current badge QR codes. Public. */}
      <Route
        path="/verify/church-member/:token"
        element={<BadgeVerifyPage />}
      />

      {/* A member's own invitations, links, campaigns and distinctions. */}
      <Route
        path="/organizations/:organizationId/my-invitations"
        element={<MyInvitationsPage />}
      />
      <Route
        path="/organizations/:organizationId/my-invitations/:tab"
        element={<MyInvitationsPage />}
      />

      {/* Public: an invitation link / QR code (no account needed). */}
      <Route
        path="/invite/:token"
        element={<InviteLandingPage />}
      />

      {/* Public: what a distinction certificate's QR code opens. */}
      <Route
        path="/certificates/verify/:token"
        element={<CertificateVerifyPage />}
      />

      {/* A member's own history in this organization. */}
      <Route
        path="/organizations/:organizationId/my-history"
        element={<OrganizationMyHistoryPage />}
      />

      <Route
        path="/organizations/:organizationId/visit"
        element={<OrganizationVisitRoute />}
      />

      {/* Services & Schedules — public (no sign-in): schedule, service details, member check-in. */}
      <Route
        path="/organizations/:organizationId/schedule"
        element={<PublicSchedulePage />}
      />
      <Route
        path="/organizations/:organizationId/services/check-in/:occurrenceId"
        element={<ServiceCheckInPage />}
      />

      {/* Smart Check-in — presentation screen (reusable link), shared QR code, member page. */}
      <Route
        path="/organizations/:organizationId/smart-check-in/display/:token"
        element={<CheckinDisplayPage />}
      />
      <Route path="/check-in/:qrToken" element={<CheckInScanPage />} />
      <Route
        path="/organizations/:organizationId/my-attendance"
        element={<MyAttendancePage />}
      />
      <Route
        path="/organizations/:organizationId/services/:serviceId"
        element={<PublicServicePage />}
      />

      {/* Fockis Connect: visitor registration, no sign-in (link, QR, kiosk). */}
      <Route
        path="/organizations/:organizationId/connect"
        element={<VisitorRegistrationPage />}
      />

      <Route
        path="/organizations/:organizationId/members"
        element={<OrganizationMembersRoute />}
      />

      <Route
        path="/organizations/:organizationId/members/:memberId"
        element={<OrganizationMemberProfileRoute />}
      />

      {/* QR / self check-in for one ministry meeting date. */}
      <Route
        path="/organizations/:organizationId/ministries/:ministryId/check-in/:sessionId"
        element={<MinistryCheckInPage />}
      />

      {/* Ministries dashboard for members (proposals, applications, my ministries). */}
      <Route
        path="/organizations/:organizationId/ministries"
        element={<MinistriesPage />}
      />

      {/* A ministry's public page on its church website. */}
      <Route
        path="/organizations/:organizationId/ministries/:ministryId"
        element={<MinistryPublicPage />}
      />

      <Route
        path="/organizations/:organizationId/departments"
        element={<OrganizationDepartmentsRoute />}
      />

      <Route
        path="/organizations/:organizationId/groups"
        element={<OrganizationGroupsRoute />}
      />

      <Route
        path="/organizations/:organizationId/groups/:groupId"
        element={<GroupProfilePage />}
      />

      <Route
        path="/organizations/:organizationId/group-invite/:token"
        element={<InviteLinkPage />}
      />

      {/* ====================================================================
          ORGANIZATION EVENTS
      ==================================================================== */}

      <Route
        path="/organizations/:organizationId/events"
        element={<OrganizationEventsRoute />}
      />

      <Route
        path="/organizations/:organizationId/events/create"
        element={<OrganizationCreateEventRoute />}
      />

      <Route
        path="/organizations/:organizationId/events/:eventId/edit"
        element={<OrganizationEditEventRoute />}
      />

      <Route
        path="/organizations/:organizationId/events/:eventId"
        element={<OrganizationEventDetailsRoute />}
      />

      <Route
        path="/organizations/:organizationId/live"
        element={<OrganizationLiveRoute />}
      />

      {/* One organization livestream (access checked by the server). */}
      <Route
        path="/organizations/:organizationId/live/:liveId"
        element={<LiveWatchPage />}
      />

      <Route
        path="/church/organizations/:organizationId/live/:liveId"
        element={<LiveWatchPage />}
      />

      <Route
        path="/organizations/:organizationId/media"
        element={<OrganizationMediaRoute />}
      />

      <Route
        path="/organizations/:organizationId/communication"
        element={<OrganizationCommunicationRoute />}
      />

      <Route
        path="/organizations/:organizationId/attendance"
        element={<OrganizationAttendanceRoute />}
      />

      {/* Previous church-event check-in page (kept for existing records). */}
      <Route
        path="/organizations/:organizationId/attendance/events"
        element={<OrganizationAttendancePage />}
      />

      {/* ====================================================================
          ORGANIZATION ADMIN
      ==================================================================== */}

      <Route
        path="/organizations/:organizationId/admin"
        element={<RequireOrgAdmin><OrganizationAdminDashboardRoute /></RequireOrgAdmin>}
      />

      <Route
        path="/organizations/:organizationId/admin/dashboard"
        element={<RequireOrgAdmin><OrganizationAdminDashboardRoute /></RequireOrgAdmin>}
      />

      <Route
        path="/organizations/:organizationId/admin/members"
        element={<RequireOrgAdmin><OrganizationAdminMembersRoute /></RequireOrgAdmin>}
      />

      {/* Create member account / invite (link + QR). */}
      <Route
        path="/organizations/:organizationId/admin/members/tools"
        element={<RequireOrgAdmin><CreateMemberPage /></RequireOrgAdmin>}
      />

      {/* Member badges: templates, every member's badge, printing. */}
      <Route
        path="/organizations/:organizationId/admin/badges"
        element={<RequireOrgAdmin><OrganizationBadgesPage /></RequireOrgAdmin>}
      />

      {/* Requests & Inquiries (under Communication). Staff only, checked by the API. */}
      {/* Category records (services, campaigns, matches…) and Website & tools. Admins only (checked by the API). */}
      <Route
        path="/organizations/:organizationId/admin/category/:kind"
        element={<React.Suspense fallback={null}><CategoryItemsPage /></React.Suspense>}
      />
      <Route
        path="/organizations/:organizationId/admin/website"
        element={<React.Suspense fallback={null}><CategoryWebsiteSettingsPage /></React.Suspense>}
      />

      <Route
        path="/organizations/:organizationId/admin/requests"
        element={<RequestsPage />}
      />

      {/* Give Online: settings and gifts. Giving managers only, checked by the API. */}
      <Route
        path="/organizations/:organizationId/admin/giving"
        element={<GivingAdminPage />}
      />

      {/* Payouts: gifts minus the Fockis fee, sent to the organization's Stripe account. Checked by the API. */}
      <Route
        path="/organizations/:organizationId/admin/payouts"
        element={<OrgPayoutsPage />}
      />

      {/* Services & Schedules (tabs in step with the sidebar sub-menu). */}
      <Route
        path="/organizations/:organizationId/admin/schedules"
        element={<RequireOrgAdmin><ServicesSchedulesPage /></RequireOrgAdmin>}
      />
      <Route
        path="/organizations/:organizationId/admin/schedules/services/:serviceId/edit"
        element={<RequireOrgAdmin><ServicesSchedulesPage /></RequireOrgAdmin>}
      />
      <Route
        path="/organizations/:organizationId/admin/schedules/:tab"
        element={<RequireOrgAdmin><ServicesSchedulesPage /></RequireOrgAdmin>}
      />

      {/* Smart Check-in (tabs in step with the sidebar sub-menu). */}
      <Route
        path="/organizations/:organizationId/admin/smart-check-in"
        element={<RequireOrgAdmin><SmartCheckinPage /></RequireOrgAdmin>}
      />
      <Route
        path="/organizations/:organizationId/admin/smart-check-in/:tab"
        element={<RequireOrgAdmin><SmartCheckinPage /></RequireOrgAdmin>}
      />

      {/* Invitations & Recognition (tabs in step with the sidebar sub-menu). */}
      <Route
        path="/organizations/:organizationId/admin/invitations"
        element={<RequireOrgAdmin><InvitationsAdminPage /></RequireOrgAdmin>}
      />
      <Route
        path="/organizations/:organizationId/admin/invitations/campaigns/:campaignId"
        element={<RequireOrgAdmin><InvitationsAdminPage /></RequireOrgAdmin>}
      />
      <Route
        path="/organizations/:organizationId/admin/invitations/:tab"
        element={<RequireOrgAdmin><InvitationsAdminPage /></RequireOrgAdmin>}
      />

      {/* Fockis Connect: visitor registrations, QR codes, settings. */}
      <Route
        path="/organizations/:organizationId/admin/connect"
        element={<RequireOrgAdmin><ConnectAdminPage /></RequireOrgAdmin>}
      />

      {/* Plan-a-visit requests (dates, party size). */}
      <Route
        path="/organizations/:organizationId/admin/visits"
        element={<RequireOrgAdmin><OrganizationVisitRequestsPage /></RequireOrgAdmin>}
      />

      <Route
        path="/organizations/:organizationId/admin/departments"
        element={<RequireOrgAdmin><OrganizationAdminDepartmentsRoute /></RequireOrgAdmin>}
      />

      <Route
        path="/organizations/:organizationId/admin/groups"
        element={<RequireOrgAdmin><OrganizationAdminGroupsRoute /></RequireOrgAdmin>}
      />

      <Route
        path="/organizations/:organizationId/admin/events"
        element={<RequireOrgAdmin><OrganizationAdminEventsRoute /></RequireOrgAdmin>}
      />

      <Route
        path="/organizations/:organizationId/admin/live"
        element={<RequireOrgAdmin><OrganizationAdminLiveRoute /></RequireOrgAdmin>}
      />

      <Route
        path="/organizations/:organizationId/admin/media"
        element={<RequireOrgAdmin><OrganizationAdminMediaRoute /></RequireOrgAdmin>}
      />

      <Route
        path="/organizations/:organizationId/admin/settings"
        element={<RequireOrgAdmin><OrganizationAdminSettingsRoute /></RequireOrgAdmin>}
      />

      <Route
        path="/organizations/:organizationId/admin/domains"
        element={<RequireOrgAdmin><OrganizationAdminDomainsRoute /></RequireOrgAdmin>}
      />

      <Route
        path="/organizations/:organizationId/admin/domains/new"
        element={<RequireOrgAdmin><OrganizationAdminAddDomainRoute /></RequireOrgAdmin>}
      />

      <Route
        path="/organizations/:organizationId/admin/domains/:domainId"
        element={<RequireOrgAdmin><OrganizationAdminDomainDetailsRoute /></RequireOrgAdmin>}
      />

      <Route
        path="/organizations/:organizationId/admin/identity"
        element={<RequireOrgAdmin><OrganizationAdminIdentityRoute /></RequireOrgAdmin>}
      />

      <Route
        path="/organizations/:organizationId/admin/identity/users"
        element={<RequireOrgAdmin><OrganizationAdminManagedUsersRoute /></RequireOrgAdmin>}
      />

      <Route
        path="/organizations/:organizationId/admin/identity/users/new"
        element={<RequireOrgAdmin><OrganizationAdminCreateUserRoute /></RequireOrgAdmin>}
      />

      <Route
        path="/organizations/:organizationId/admin/identity/users/create"
        element={<RequireOrgAdmin><OrganizationAdminCreateUserRoute /></RequireOrgAdmin>}
      />

      <Route
        path="/organizations/:organizationId/admin/identity/users/:userId"
        element={<RequireOrgAdmin><OrganizationAdminUserDetailsRoute /></RequireOrgAdmin>}
      />

      <Route
        path="/organizations/:organizationId/admin/identity/domains"
        element={<RequireOrgAdmin><OrganizationAdminDomainsRoute /></RequireOrgAdmin>}
      />

      <Route
        path="/organizations/:organizationId/admin/identity/domains/new"
        element={<RequireOrgAdmin><OrganizationAdminAddDomainRoute /></RequireOrgAdmin>}
      />

      <Route
        path="/organizations/:organizationId/admin/identity/domains/:domainId"
        element={<RequireOrgAdmin><OrganizationAdminDomainDetailsRoute /></RequireOrgAdmin>}
      />

      <Route
        path="/organizations/:organizationId/admin/identity/settings"
        element={<RequireOrgAdmin><OrganizationAdminIdentitySettingsRoute /></RequireOrgAdmin>}
      />

      {/* ====================================================================
          LEGACY CHURCH
      ==================================================================== */}

      <Route
        path="/church"
        element={<OrganizationsHomePage />}
      />

      <Route
        path="/church/me"
        element={<OrganizationMemberPortalPage />}
      />

      <Route
        path="/church/member"
        element={<OrganizationMemberPortalPage />}
      />

      <Route
        path="/church/member-portal"
        element={<OrganizationMemberPortalPage />}
      />

      <Route
        path="/church/me/settings"
        element={<OrganizationMemberSettingsPage />}
      />

      <Route
        path="/church/member/settings"
        element={<OrganizationMemberSettingsPage />}
      />

      <Route
        path="/church/member-portal/settings"
        element={<OrganizationMemberSettingsPage />}
      />

      <Route
        path="/church/live"
        element={<OrganizationLivestreamPage />}
      />

      <Route
        path="/church/organizations"
        element={<OrganizationsPage />}
      />

      <Route
        path="/church/organizations/new"
        element={<CreateOrganizationWizard />}
      />

      <Route
        path="/church/organizations/:organizationId"
        element={<OrganizationPage />}
      />

      <Route
        path="/church/organizations/:organizationId/visit"
        element={<OrganizationPlanVisitPage />}
      />

      <Route
        path="/church/organizations/:organizationId/members"
        element={<OrganizationMembersPage />}
      />

      <Route
        path="/church/organizations/:organizationId/members/:memberId"
        element={<OrganizationMemberProfilePage />}
      />

      <Route
        path="/church/organizations/:organizationId/departments"
        element={<OrganizationDepartmentsPage />}
      />

      <Route
        path="/church/organizations/:organizationId/groups"
        element={<GroupsPage />}
      />

      <Route
        path="/church/organizations/:organizationId/groups/:groupId"
        element={<GroupProfilePage />}
      />

      <Route
        path="/church/organizations/:organizationId/events"
        element={<OrganizationEventsPage />}
      />

      <Route
        path="/church/organizations/:organizationId/live"
        element={<OrganizationLivePage />}
      />

      <Route
        path="/church/organizations/:organizationId/media"
        element={<OrganizationMediaLibrary />}
      />

      <Route
        path="/church/organizations/:organizationId/communication"
        element={<OrganizationCommunicationPage />}
      />

      <Route
        path="/church/organizations/:organizationId/attendance"
        element={<OrganizationAttendancePage />}
      />

      <Route
        path="/church/organizations/:organizationId/admin"
        element={<RequireOrgAdmin><OrganizationAdminDashboard /></RequireOrgAdmin>}
      />

      <Route
        path="/church/organizations/:organizationId/admin/dashboard"
        element={<RequireOrgAdmin><OrganizationAdminDashboard /></RequireOrgAdmin>}
      />

      <Route
        path="/church/organizations/:organizationId/admin/members"
        element={<RequireOrgAdmin><OrganizationAdminMembersRoute /></RequireOrgAdmin>}
      />

      <Route
        path="/church/organizations/:organizationId/admin/departments"
        element={<RequireOrgAdmin><MinistriesPage /></RequireOrgAdmin>}
      />

      <Route
        path="/church/organizations/:organizationId/admin/groups"
        element={<RequireOrgAdmin><GroupsPage /></RequireOrgAdmin>}
      />

      <Route
        path="/church/organizations/:organizationId/admin/events"
        element={<RequireOrgAdmin><OrganizationEventManagement /></RequireOrgAdmin>}
      />

      <Route
        path="/church/organizations/:organizationId/admin/live"
        element={<RequireOrgAdmin><OrganizationAdminLivestreamPage /></RequireOrgAdmin>}
      />

      <Route
        path="/church/organizations/:organizationId/admin/media"
        element={<RequireOrgAdmin><OrganizationMediaLibrary /></RequireOrgAdmin>}
      />

      <Route
        path="/church/organizations/:organizationId/admin/settings"
        element={<RequireOrgAdmin><OrganizationSettingsPage /></RequireOrgAdmin>}
      />

      <Route
        path="/church/organizations/:organizationId/admin/domains"
        element={<RequireOrgAdmin><ChurchOrganizationDomainsRoute /></RequireOrgAdmin>}
      />

      <Route
        path="/church/organizations/:organizationId/admin/domains/new"
        element={<RequireOrgAdmin><OrganizationAddDomainPage /></RequireOrgAdmin>}
      />

      <Route
        path="/church/organizations/:organizationId/admin/domains/:domainId"
        element={<RequireOrgAdmin><OrganizationDomainDetailsPage /></RequireOrgAdmin>}
      />

      <Route
        path="/church/organizations/:organizationId/admin/identity"
        element={<RequireOrgAdmin><ChurchOrganizationIdentityHomeRoute /></RequireOrgAdmin>}
      />

      <Route
        path="/church/organizations/:organizationId/admin/identity/users"
        element={<RequireOrgAdmin><ChurchOrganizationManagedUsersRoute /></RequireOrgAdmin>}
      />

      <Route
        path="/church/organizations/:organizationId/admin/identity/users/new"
        element={<RequireOrgAdmin><OrganizationCreateUserPage /></RequireOrgAdmin>}
      />

      <Route
        path="/church/organizations/:organizationId/admin/identity/users/create"
        element={<RequireOrgAdmin><OrganizationCreateUserPage /></RequireOrgAdmin>}
      />

      <Route
        path="/church/organizations/:organizationId/admin/identity/users/:userId"
        element={<RequireOrgAdmin><OrganizationUserDetailsPage /></RequireOrgAdmin>}
      />

      <Route
        path="/church/organizations/:organizationId/admin/identity/domains"
        element={<RequireOrgAdmin><ChurchOrganizationDomainsRoute /></RequireOrgAdmin>}
      />

      <Route
        path="/church/organizations/:organizationId/admin/identity/domains/new"
        element={<RequireOrgAdmin><OrganizationAddDomainPage /></RequireOrgAdmin>}
      />

      <Route
        path="/church/organizations/:organizationId/admin/identity/domains/:domainId"
        element={<RequireOrgAdmin><OrganizationDomainDetailsPage /></RequireOrgAdmin>}
      />

      <Route
        path="/church/organizations/:organizationId/admin/identity/settings"
        element={<RequireOrgAdmin><OrganizationIdentitySettingsPage /></RequireOrgAdmin>}
      />

      <Route
        path="/church/admin"
        element={<LegacyAdminRedirect />}
      />

      <Route
        path="/church/admin/dashboard"
        element={<LegacyAdminRedirect />}
      />

      <Route
        path="/church/admin/organizations/new"
        element={<CreateOrganizationWizard />}
      />

      <Route
        path="/church/admin/organizations/:organizationId/edit"
        element={<RequireOrgAdmin>
          <ProfileLocationsPage />
        </RequireOrgAdmin>}
      />

      <Route
        path="/church/admin/members"
        element={<LegacyAdminRedirect section="members" />}
      />

      <Route
        path="/church/admin/departments"
        element={<LegacyAdminRedirect section="departments" />}
      />

      <Route
        path="/church/admin/groups"
        element={<LegacyAdminRedirect section="groups" />}
      />

      <Route
        path="/church/admin/events"
        element={<LegacyAdminRedirect section="events" />}
      />

      <Route
        path="/church/admin/live"
        element={<LegacyAdminRedirect section="live" />}
      />

      <Route
        path="/church/admin/media"
        element={<LegacyAdminRedirect section="media" />}
      />

      <Route
        path="/church/admin/settings"
        element={<LegacyAdminRedirect section="settings" />}
      />

      <Route
        path="/church/admin/organizations/:organizationId/domains"
        element={<RequireOrgAdmin><ChurchOrganizationDomainsRoute /></RequireOrgAdmin>}
      />

      <Route
        path="/church/admin/organizations/:organizationId/domains/new"
        element={<RequireOrgAdmin><OrganizationAddDomainPage /></RequireOrgAdmin>}
      />

      <Route
        path="/church/admin/organizations/:organizationId/domains/:domainId"
        element={<RequireOrgAdmin><OrganizationDomainDetailsPage /></RequireOrgAdmin>}
      />

      <Route
        path="/church/admin/organizations/:organizationId/identity"
        element={<RequireOrgAdmin><ChurchOrganizationIdentityHomeRoute /></RequireOrgAdmin>}
      />

      <Route
        path="/church/admin/organizations/:organizationId/identity/users"
        element={<RequireOrgAdmin><ChurchOrganizationManagedUsersRoute /></RequireOrgAdmin>}
      />

      <Route
        path="/church/admin/organizations/:organizationId/identity/users/new"
        element={<RequireOrgAdmin><OrganizationCreateUserPage /></RequireOrgAdmin>}
      />

      <Route
        path="/church/admin/organizations/:organizationId/identity/users/create"
        element={<RequireOrgAdmin><OrganizationCreateUserPage /></RequireOrgAdmin>}
      />

      <Route
        path="/church/admin/organizations/:organizationId/identity/users/:userId"
        element={<RequireOrgAdmin><OrganizationUserDetailsPage /></RequireOrgAdmin>}
      />

      <Route
        path="/church/admin/organizations/:organizationId/identity/domains"
        element={<RequireOrgAdmin><ChurchOrganizationDomainsRoute /></RequireOrgAdmin>}
      />

      <Route
        path="/church/admin/organizations/:organizationId/identity/domains/new"
        element={<RequireOrgAdmin><OrganizationAddDomainPage /></RequireOrgAdmin>}
      />

      <Route
        path="/church/admin/organizations/:organizationId/identity/domains/:domainId"
        element={<RequireOrgAdmin><OrganizationDomainDetailsPage /></RequireOrgAdmin>}
      />

      <Route
        path="/church/admin/organizations/:organizationId/identity/settings"
        element={<RequireOrgAdmin><OrganizationIdentitySettingsPage /></RequireOrgAdmin>}
      />

      {/* ====================================================================
          MAIN FOCKIS APPLICATION
      ==================================================================== */}

      <Route element={<Layout />}>

        {/* HOME */}

        <Route
          path="/"
          element={
            <Navigate
              to="/fockis-preview"
              replace
            />
          }
        />

        {/* FEED */}

        <Route
          path="/fockis-preview"
          element={<FockisFeedPage />}
        />

        {/* WAVES: the feed's full-screen video player (bottom navigation tab) */}

        <Route
          path="/waves"
          element={
            <Navigate
              to="/fockis-preview?waves=1"
              replace
            />
          }
        />

        <Route
          path="/waves/:postId"
          element={<WaveRedirect />}
        />

        {/* SHOP */}

        {shopRoutes.map((route) => (
          <Route
            key={String(route.path)}
            path={route.path}
            element={route.element}
          />
        ))}

        {/* ================================================================
            FOCKIS TRAVEL
        ================================================================ */}

        <Route
          path="/travel/*"
          element={<TravelRoutes />}
        />

        {/* ================================================================
            ACADEMY
        ================================================================ */}

        <Route
          path="/academy/*"
          element={<AcademyRoutes />}
        />

        {/* ==================================================================
            CREATE
        ================================================================== */}

        <Route
          path="/create"
          element={<FockisCreatePage />}
        />

        {/* ==================================================================
            FOCKIS AI STUDIO
        ================================================================== */}

        <Route
          path="/create/ai"
          element={<AiStudioPage />}
        />

        <Route
          path="/create/ai/video"
          element={<AiVideoPage />}
        />

        {/* AI VIDEO RESULT
            This route prevents completed AI jobs from falling through
            to the global /fockis-preview fallback.
        */}
        <Route
          path="/ai/jobs/:jobId/media"
          element={<AiVideoResultPage />}
        />

        <Route
          path="/create/ai/music"
          element={<AiMusicPage />}
        />

        <Route
          path="/create/ai/image"
          element={<AiImagePage />}
        />

        <Route
          path="/create/ai/design"
          element={<AiDesignPage />}
        />

        <Route
          path="/create/ai/voice"
          element={<AiVoicePage />}
        />

        <Route
          path="/create/ai/history"
          element={<AiHistoryPage />}
        />

        {/* ==================================================================
            FOCKIS AI — USER ASSISTANT
        ================================================================== */}

        <Route
          path="/fockis-ai"
          element={<FockisAiPage />}
        />

        <Route
          path="/create/documents/new"
          element={<CreateDocumentPage />}
        />

        <Route
          path="/create/document"
          element={<CreateDocumentPage />}
        />

        <Route
          path="/create/documents/:documentId"
          element={<DocumentEditorPage />}
        />

        <Route
          path="/create/scanner"
          element={<DocumentScannerPage />}
        />

        <Route
          path="/create/scan"
          element={<DocumentScannerPage />}
        />

        <Route
          path="/create/passport-photo"
          element={<DocumentScannerPage />}
        />

        <Route
          path="/create/id-photo"
          element={<DocumentScannerPage />}
        />

        <Route
          path="/create/background-remover"
          element={<DocumentScannerPage />}
        />

        <Route
          path="/create/remove-background"
          element={<DocumentScannerPage />}
        />

        <Route
          path="/create/handwriting-to-text"
          element={<DocumentScannerPage />}
        />

        <Route
          path="/create/pdf"
          element={<DocumentScannerPage />}
        />

        <Route
          path="/create/pdf-scanner"
          element={<DocumentScannerPage />}
        />

        <Route
          path="/create/logo"
          element={<CreateDocumentPage />}
        />

        <Route
          path="/create/flyer"
          element={<CreateDocumentPage />}
        />

        <Route
          path="/create/banner"
          element={<CreateDocumentPage />}
        />

        <Route
          path="/create/badge"
          element={<CreateDocumentPage />}
        />

        <Route
          path="/create/business-card"
          element={<CreateDocumentPage />}
        />

        <Route
          path="/create/poster"
          element={<CreateDocumentPage />}
        />

        <Route
          path="/create/invitation"
          element={<CreateDocumentPage />}
        />

        <Route
          path="/create/certificate"
          element={<CreateDocumentPage />}
        />

        <Route
          path="/create/social-media"
          element={<CreateDocumentPage />}
        />

        <Route
          path="/create/menu"
          element={<CreateDocumentPage />}
        />

        <Route
          path="/create/letterhead"
          element={<CreateDocumentPage />}
        />

        <Route
          path="/create/brochure"
          element={<CreateDocumentPage />}
        />

        <Route
          path="/create/templates"
          element={<FockisCreatePage />}
        />

        {/* ==================================================================
            MESSAGES
        ================================================================== */}

        <Route
          path="/messages"
          element={<MessagesPage />}
        />

        <Route
          path="/messages/profile/:userId"
          element={<FockisProfilePage />}
        />

        {/* ==================================================================
            FOCKIS ID
        ================================================================== */}

        <Route
          path="/settings/fockis-id"
          element={<FockisIdPage />}
        />

        {/* ================================================================
            ACCOUNT SETTINGS
        ================================================================ */}

        <Route
          path="/settings"
          element={<AccountSettingsPage />}
        />

        <Route
          path="/settings/account"
          element={<AccountSettingsPage />}
        />

        {/* Settings → Family & Parental Management: the one Family Center. */}
        <Route path="/settings/family" element={<FamilyCenterPage />} />
        <Route path="/settings/family/:section" element={<FamilyCenterPage />} />

        {/* Settings → Gifts & Coins (receiving, sending, features, audience, privacy). */}
        <Route path="/settings/gifts-coins" element={<GiftsCoinsSettingsPage />} />

        {/* Settings → Age Assurance (own account). */}
        <Route
          path="/settings/age-assurance"
          element={<AgeAssurancePage />}
        />

        {/* Personal Fockis domain (john.fockis.com) — price set in the Admin Center. */}
        <Route
          path="/settings/fockis-domain"
          element={<MyFockisDomainPage />}
        />

        <Route
          path="/settings/fockis-domain/pay"
          element={<MyFockisDomainPayPage />}
        />

        <Route
          path="/settings/appearance"
          element={<AccountSettingsPage />}
        />

        {/* ==================================================================
            MEETINGS
        ================================================================== */}

        {/* ----------------------------------------------------------------
            DIRECT MEETING LINK

            Shareable Fockis meeting links use:

              /meet/:joinToken

            Example:

              /meet/Grrlj8qHDSESy0w1IKWkQ-Io

            The join page reads the token from the route and lets the
            participant continue to the lobby.
        ---------------------------------------------------------------- */}

        <Route
          path="/meet/:joinToken"
          element={<MeetingJoinPage />}
        />

        {/* ----------------------------------------------------------------
            MEETINGS APPLICATION

            Dashboard, schedule, invitations, history, lobby, room, etc.
        ---------------------------------------------------------------- */}

        <Route
          path="/meetings/*"
          element={<MeetingsRoutes />}
        />

        {/* ==================================================================
            EVENTS
        ================================================================== */}

        <Route
          path="/events"
          element={<EventsPage />}
        />

        <Route
          path="/events/create"
          element={<CreateEventPage />}
        />

        <Route
          path="/events/my-events"
          element={<MyEventsPage />}
        />

        <Route
          path="/events/my-rsvps"
          element={<MyRsvpsPage />}
        />

        <Route
          path="/events/past"
          element={<PastEventsPage />}
        />

        {/* Registration: ticket / confirmation (guests open it with ?key=). */}
        <Route
          path="/events/registrations/:registrationId"
          element={<RegistrationConfirmationPage />}
        />

        <Route
          path="/events/:eventId/register"
          element={<EventRegistrationPage />}
        />

        {/* Organizer: registrations dashboard and QR check-in (API checks access). */}
        <Route
          path="/events/:eventId/registrations"
          element={<EventRegistrationsPage />}
        />

        <Route
          path="/events/:eventId/check-in"
          element={<EventCheckInPage />}
        />

        <Route
          path="/events/:eventId/edit"
          element={<EditEventPage />}
        />

        <Route
          path="/events/:eventId"
          element={<EventDetailsPage />}
        />

        {/* ==================================================================
            MODERATION CENTER (decisions about me, appeals, my reports)
        ================================================================== */}

        <Route
          path="/moderation"
          element={<MyModerationPage />}
        />

        {/* ==================================================================
            HELP & SUPPORT: /help/*
        ================================================================== */}

        {HelpRoutes()}

        {/* ==================================================================
            POLICY, PRIVACY & SAFETY: /settings/policy/* and /policies/*
        ================================================================== */}

        {PolicyCenterRoutes()}

        {/* NOTIFICATIONS */}

        <Route
          path="/notifications"
          element={<NotificationsPage />}
        />

        {/* ==================================================================
            BUSINESSES
        ================================================================== */}

        <Route
          path="/businesses"
          element={<BusinessesPage />}
        />

        <Route
          path="/business"
          element={<BusinessPage />}
        />

        <Route
          path="/business/manager"
          element={<BusinessManagerPage />}
        />

        <Route
          path="/businesses/manager"
          element={<BusinessManagerPage />}
        />

        <Route
          path="/business/create"
          element={<CreateBusinessPage />}
        />

        <Route
          path="/businesses/create"
          element={<CreateBusinessPage />}
        />

        <Route
          path="/business/deals"
          element={<BusinessManagerPage />}
        />

        <Route
          path="/businesses/deals"
          element={<BusinessManagerPage />}
        />

        <Route
          path="/business/spotlight"
          element={<BusinessManagerPage />}
        />

        <Route
          path="/businesses/spotlight"
          element={<BusinessManagerPage />}
        />

        <Route
          path="/businesses/manage"
          element={
            <Navigate
              to="/business/manager"
              replace
            />
          }
        />

        <Route
          path="/business/:businessId"
          element={<BusinessPage />}
        />

        <Route
          path="/businesses/:businessId"
          element={<BusinessPage />}
        />

        {/* ==================================================================
            MAP
        ================================================================== */}

        <Route
          path="/map"
          element={<MapsApp />}
        />

        <Route
          path="/map/p/:token"
          element={<MapsApp />}
        />

        {/* The previous Mapbox-based map, kept during the switch to MapLibre. */}
        <Route
          path="/map/classic"
          element={<FockisMap />}
        />

        {/* ==================================================================
            PROFILE
        ================================================================== */}

        <Route
          path="/profile"
          element={<FockisProfilePage />}
        />

        <Route
          path="/profile/:userId"
          element={<FockisProfilePage />}
        />

        {/* ==================================================================
            FRIENDS
        ================================================================== */}

        <Route
          path="/friends"
          element={<FockisFriendsPage />}
        />

        <Route
          path="/friends/requests"
          element={
            <FockisFriendsPage
              initialTab="requests"
            />
          }
        />

        <Route
          path="/friends/sent"
          element={<FockisSentRequestsPage />}
        />

        <Route
          path="/friends/suggestions"
          element={
            <FockisFriendsPage
              initialTab="suggestions"
            />
          }
        />

        <Route
          path="/friends/blocked"
          element={<FockisBlockedUsersPage />}
        />

        {/* ==================================================================
            CREATOR PLAYLISTS
        ================================================================== */}

        <Route
          path="/creator/playlists"
          element={<MyPlaylistsPage />}
        />

        {/* ==================================================================
            MUSIC
        ================================================================== */}

        <Route
          path="/music"
          element={<MusicHomePage />}
        />

        <Route
          path="/music/become-producer"
          element={<MusicBecomeProducerPage />}
        />

        <Route
          path="/music/producer/dashboard"
          element={<MusicProducerDashboardPage />}
        />

        <Route
          path="/music/producer/profile"
          element={<MusicProducerProfilePage />}
        />

        <Route
          path="/music/producer/team"
          element={
            <Navigate
              to="/organization-identity"
              replace
            />
          }
        />

        <Route
          path="/organizations/:organizationId/music/producer/team"
          element={<MusicProducerTeamRoute />}
        />

        <Route
          path="/music/studio"
          element={<MusicProducerDashboardPage />}
        />

        <Route
          path="/music/studio/create"
          element={<MusicCreateReleasePage />}
        />

        <Route
          path="/music/explore"
          element={<MusicHomePage />}
        />

        <Route
          path="/music/charts"
          element={<MusicChartsPage />}
        />

        <Route
          path="/music/tracks"
          element={<MusicHomePage />}
        />

        <Route
          path="/music/videos"
          element={<MusicHomePage />}
        />

        <Route
          path="/music/albums"
          element={<MusicHomePage />}
        />

        <Route
          path="/music/producers"
          element={<MusicHomePage />}
        />

        <Route
          path="/music/premium"
          element={<MusicHomePage />}
        />

        <Route
          path="/music/content/:id"
          element={<MusicContentDetailsPage />}
        />

        <Route
          path="/music/:id"
          element={<MusicContentDetailsPage />}
        />

        {/* ==================================================================
            ORGANIZATION IDENTITY
        ================================================================== */}

        <Route
          path="/organization-identity"
          element={<OrganizationIdentityLauncherPage />}
        />

        <Route
          path="/organizations/:organizationId/identity"
          element={<OrganizationIdentityHomeRoute />}
        />

        <Route
          path="/organizations/:organizationId/identity/users"
          element={<OrganizationManagedUsersRoute />}
        />

        <Route
          path="/organizations/:organizationId/identity/users/new"
          element={<OrganizationCreateUserPage />}
        />

        <Route
          path="/organizations/:organizationId/identity/users/create"
          element={<LegacyOrganizationCreateUserRedirect />}
        />

        <Route
          path="/organizations/:organizationId/identity/users/:userId"
          element={<OrganizationUserDetailsPage />}
        />

        <Route
          path="/organizations/:organizationId/identity/domains"
          element={<OrganizationDomainsRoute />}
        />

        <Route
          path="/organizations/:organizationId/identity/domains/new"
          element={<OrganizationAddDomainPage />}
        />

        {/* Pay / renew the Fockis domain (prices set in the Admin Center). */}
        <Route
          path="/organizations/:organizationId/identity/domains/pay"
          element={<OrganizationDomainCheckoutPage />}
        />

        <Route
          path="/organizations/:organizationId/identity/domains/:domainId"
          element={<OrganizationDomainDetailsPage />}
        />

        <Route
          path="/organizations/:organizationId/identity/settings"
          element={<OrganizationIdentitySettingsPage />}
        />

        {/* ==================================================================
            GIFTS
        ================================================================== */}

        <Route
          path="/gifts"
          element={<GiftStorePage />}
        />

        <Route
          path="/gifts/history"
          element={<GiftHistoryPage />}
        />

        {/* ==================================================================
            EARNINGS
        ================================================================== */}

        <Route
          path="/earnings"
          element={<EarningsPage />}
        />

        <Route
          path="/earnings/cash-out"
          element={<EarningsPage />}
        />

        <Route
          path="/cash-out"
          element={<EarningsPage />}
        />

        <Route
          path="/creator/earnings"
          element={<EarningsPage />}
        />

        {/* ==================================================================
            WALLET
        ================================================================== */}

        <Route
          path="/wallet"
          element={<GcBuyCoinsPage />}
        />

        <Route
          path="/wallet/buy"
          element={<GcBuyCoinsPage />}
        />

        <Route
          path="/wallet/buy-coins"
          element={<GcBuyCoinsPage />}
        />

        {/* Gifts & Coins: wallet ledger and personal spending limits. */}
        <Route path="/wallet/transactions" element={<WalletTransactionsPage />} />
        <Route path="/wallet/spending-limits" element={<SpendingLimitsPage />} />

        {/* ==================================================================
            UNIVERSAL CHECKOUT
        ================================================================== */}

        <Route
          path="/checkout"
          element={<CheckoutRoute />}
        />

        {/* ==================================================================
            STRIPE TEST CHECKOUT
        ================================================================== */}

        <Route
          path="/test-checkout"
          element={<TestCheckoutRoute />}
        />

        {/* ==================================================================
            SUBSCRIPTIONS
        ================================================================== */}

        <Route
          path="/subscriptions"
          element={<SubscriptionPage />}
        />

        <Route
          path="/subscriptions/plans"
          element={<SubscriptionPlansPage />}
        />

        <Route
          path="/subscriptions/billing"
          element={<SubscriptionBillingPage />}
        />

        <Route
          path="/subscriptions/success"
          element={<SubscriptionSuccessPage />}
        />

        <Route
          path="/subscriptions/cancel"
          element={<SubscriptionCancelPage />}
        />

        <Route
          path="/subscriptions/plan-management"
          element={<SubscriptionPlanManagementPage />}
        />

        {/* ==================================================================
            REAL ESTATE
        ================================================================== */}

        {RealestateRoutes()}

        {/* ==================================================================
            CAREERS
        ================================================================== */}

        {CareersRoutes()}

        {/* EMPLOYER CENTER: /careers/employer/* */}
        <Route
          path="/careers/employer/*"
          element={<EmployerRoutes />}
        />

        {/* ==================================================================
            SELLER
        ================================================================== */}

        {SellerRoutes()}

        {/* ==================================================================
            ORDERS
        ================================================================== */}

        <Route
          path="/orders"
          element={<OrdersPage />}
        />

        {/* ==================================================================
            LEGAL & POLICIES
        ================================================================== */}

        <Route
          path="/privacy"
          element={<LegalPolicyPage slug="privacy" />}
        />

        <Route
          path="/terms"
          element={<LegalPolicyPage slug="terms" />}
        />

        <Route
          path="/community-guidelines"
          element={<LegalPolicyPage slug="community-guidelines" />}
        />

        <Route
          path="/child-safety"
          element={<LegalPolicyPage slug="child-safety" />}
        />

        <Route
          path="/payments"
          element={<LegalPolicyPage slug="payments" />}
        />

        <Route
          path="/copyright"
          element={<LegalPolicyPage slug="copyright" />}
        />

        <Route
          path="/shop-advertising"
          element={<LegalPolicyPage slug="shop-advertising" />}
        />
      </Route>

      {/* ====================================================================
          FINAL FALLBACK
      ==================================================================== */}

      <Route
        path="*"
        element={
          <Navigate
            to="/fockis-preview"
            replace
          />
        }
      />
    </Routes>
    </FamilyRouteGate>
    </>
  );
}

export default App;
