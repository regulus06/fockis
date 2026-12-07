import { Route } from "react-router-dom";

import { SsFindOrganizationPage, SsHelpCenterRedirect, SsHomePage, SsServicesPage } from "../features/services-support/public/SsPublicPages";
import { SsFormPage } from "../features/services-support/public/SsForms";
import { SsMyRequestPage, SsMyRequestsPage, SsTrackPage } from "../features/services-support/public/SsTrack";
import { SsCatalogPage, SsServicePage, SsServiceRequestRedirect } from "../features/services-support/public/SsCatalog";

/**
 * Official Fockis Services & Support Center (/support/*). Full-screen pages
 * with their own navigation and footer (outside the app layout), open to
 * guests. Platform support only — organization support stays separate.
 */
export function ServicesSupportRoutes() {
  return (
    <>
      <Route path="/support" element={<SsHomePage />} />
      <Route path="/support/services" element={<SsServicesPage />} />
      <Route path="/support/request-service" element={<SsFormPage kind="service_request" />} />
      <Route path="/support/submit-ticket" element={<SsFormPage kind="ticket" />} />
      <Route path="/support/consultations" element={<SsFormPage kind="consultation" />} />
      <Route path="/support/contact" element={<SsFormPage kind="contact" />} />
      <Route path="/support/track" element={<SsTrackPage />} />
      <Route path="/support/help-center" element={<SsHelpCenterRedirect />} />
      <Route path="/support/find-organization" element={<SsFindOrganizationPage />} />
      <Route path="/support/my-requests" element={<SsMyRequestsPage />} />
      <Route path="/support/my-requests/:id" element={<SsMyRequestPage />} />

      {/* Public service catalog (indexable, open to guests). */}
      <Route path="/services" element={<SsCatalogPage />} />
      <Route path="/services/request" element={<SsServiceRequestRedirect />} />
      <Route path="/services/:slug" element={<SsServicePage />} />
    </>
  );
}

export default ServicesSupportRoutes;
