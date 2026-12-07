import { Navigate, Route, Routes, useParams } from "react-router-dom";

import { SsAdminLayout, SsCasePage, SsCasesPage, SsFollowUpsPage, SsOverviewPage } from "./SsAdmin";
import { SsCustomerPage, SsCustomersPage, SsNewCasePage } from "./SsAdminForms";
import { SsFaqsPage, SsPageEditorPage } from "./SsPageEditor";
import { SsCatalogPage } from "./SsCatalogAdmin";
import { SsAppointmentsPage, SsAvailabilityPage } from "./SsAvailability";
import { SsLiveDisplayPage } from "./SsTeam";
import { SsCreatedPage, SsDraftsPage, SsNewRequestPage, SsNewTicketPage } from "./SsWizard";

/** The old /new/service_request and /new/ticket addresses open the new forms. */
function NewCase() {
  const { kind = "" } = useParams();
  if (kind === "service_request") return <Navigate to="/admin/services-support/requests/new" replace />;
  if (kind === "ticket") return <Navigate to="/admin/services-support/tickets/new" replace />;
  return <SsNewCasePage />;
}

/**
 * Admin Center → Platform Services & Support Center
 * (mounted at /admin/services-support/*). Every page also checks the
 * services_support.* permissions on the server.
 */
export default function ServicesSupportRoutes() {
  return (
    <Routes>
      <Route element={<SsAdminLayout />}>
        <Route index element={<SsOverviewPage />} />
        <Route path="cases" element={<SsCasesPage />} />
        <Route path="cases/:id" element={<SsCasePage />} />
        <Route path="cases/:id/created" element={<SsCreatedPage />} />
        <Route path="requests/new" element={<SsNewRequestPage />} />
        <Route path="tickets/new" element={<SsNewTicketPage />} />
        <Route path="drafts" element={<SsDraftsPage />} />
        <Route path="live" element={<SsLiveDisplayPage />} />
        <Route path="follow-ups" element={<SsFollowUpsPage />} />
        <Route path="appointments" element={<SsAppointmentsPage />} />
        <Route path="availability" element={<SsAvailabilityPage />} />
        <Route path="new/:kind" element={<NewCase />} />
        <Route path="customers" element={<SsCustomersPage />} />
        <Route path="customers/:id" element={<SsCustomerPage />} />
        <Route path="services" element={<SsCatalogPage />} />
        <Route path="page-editor" element={<SsPageEditorPage />} />
        <Route path="faqs" element={<SsFaqsPage />} />
        <Route path="*" element={<Navigate to="/admin/services-support" replace />} />
      </Route>
    </Routes>
  );
}
