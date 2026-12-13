import { Outlet, Route } from "react-router-dom";

import PortfolioHome from "../features/portfolio/PortfolioHome";
import PortfolioWizard from "../features/portfolio/PortfolioWizard";
import { PortfolioExplorePage, PortfolioFieldPage, PortfolioFieldsPage, PortfolioTemplatesPage, SavedProjectsPage } from "../features/portfolio/PortfolioExplore";
import { StudioLayout, StudioOverview, StudioSection } from "../features/portfolio/PortfolioStudio";
import ProjectEditor from "../features/portfolio/ProjectEditor";
import PortfolioServicePage from "../features/portfolio/PortfolioServicePage";
import {
  ExamplePortfolioPage,
  ExampleProjectsPage,
  PublicPortfolioPage,
  PublicProjectPage,
  PublicProjectsPage,
  PublicResumePage,
} from "../features/portfolio/PublicPortfolioPages";

/** Full-width white canvas for every Fockis Portfolio page (outside the app layout). */
function PortfolioShell() {
  return (
    <div className="pf">
      <Outlet />
    </div>
  );
}

/**
 * Fockis Portfolio (/portfolio/*). Fixed paths are listed before
 * /portfolio/:username; the API reserves these words so no one can take them.
 */
export function PortfolioRoutes() {
  return (
    <>
      <Route element={<PortfolioShell />}>
        <Route path="/portfolio" element={<PortfolioHome />} />
        <Route path="/portfolio/students" element={<PortfolioHome />} />
        <Route path="/portfolio/employers" element={<PortfolioHome />} />
        <Route path="/portfolio/help" element={<PortfolioHome />} />
        <Route path="/portfolio/create" element={<PortfolioWizard />} />
        <Route path="/portfolio/explore" element={<PortfolioExplorePage />} />
        <Route path="/portfolio/templates" element={<PortfolioTemplatesPage />} />
        <Route path="/portfolio/fields" element={<PortfolioFieldsPage />} />
        <Route path="/portfolio/fields/:key" element={<PortfolioFieldPage />} />
        <Route path="/portfolio/saved" element={<SavedProjectsPage />} />
        <Route path="/portfolio/examples/:key" element={<ExamplePortfolioPage />} />
        <Route path="/portfolio/examples/:key/projects" element={<ExampleProjectsPage />} />
        <Route path="/portfolio/examples/:key/projects/:slug" element={<ExamplePortfolioPage />} />
        <Route path="/portfolio/studio" element={<StudioLayout />}>
          <Route index element={<StudioOverview />} />
          <Route path="item/:id" element={<ProjectEditor />} />
          <Route path=":section" element={<StudioSection />} />
        </Route>
        <Route path="/portfolio/:username" element={<PublicPortfolioPage />} />
        <Route path="/portfolio/:username/projects" element={<PublicProjectsPage />} />
        <Route path="/portfolio/:username/projects/:slug" element={<PublicProjectPage />} />
        <Route path="/portfolio/:username/resume" element={<PublicResumePage />} />
        {/* Ranked above /services/:slug by React Router (fixed path beats a parameter). */}
        <Route path="/services/portfolio-career-development" element={<PortfolioServicePage />} />
      </Route>
    </>
  );
}

export default PortfolioRoutes;
