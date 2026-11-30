import { Navigate, Route, Routes } from "react-router-dom";

import { SsAdminLayout, SsCasePage, SsCasesPage, SsFollowUpsPage, SsOverviewPage } from "./SsAdmin";
import { SsCustomerPage, SsCustomersPage, SsNewCasePage } from "./SsAdminForms";
import { SsCatalogPage, SsFaqsPage, SsPageEditorPage } from "./SsPageEditor";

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
        <Route path="follow-ups" element={<SsFollowUpsPage />} />
        <Route path="new/:kind" element={<SsNewCasePage />} />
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
