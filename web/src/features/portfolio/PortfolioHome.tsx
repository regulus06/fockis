import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowRight, Briefcase, Building2, Check, ChevronDown, FileText, GraduationCap, Play, Plus } from "lucide-react";

import { getToken } from "../../utils/auth";
import PortfolioHeader from "./PortfolioHeader";
import { FieldCards, PortfolioList, ProjectBrowser, useCatalog, type ProjectQuery } from "./discovery";
import { portfolioApi } from "./portfolioApi";
import { EXAMPLES } from "./portfolioExamples";
import "./Portfolio.scss";

export { FIELD_ICONS } from "./discovery";

export function usePortfolioOwner() {
  const [has, setHas] = useState<boolean | null>(getToken() ? null : false);
  useEffect(() => {
    if (!getToken()) return;
    portfolioApi.me().then((m) => setHas(Boolean(m.portfolio)), () => setHas(false));
  }, []);
  return has;
}

export function PortfolioFooter() {
  return (
    <footer className="pf-footer">
      <div className="pf-footer__inner">
        <span className="pf-footer__brand">
          <img src="/brand/fockis-icon-96.png" alt="" width={24} height={24} /> Fockis Portfolio
        </span>
        <nav aria-label="Footer">
          <Link to="/policies/terms">Terms</Link>
          <Link to="/policies/privacy">Privacy</Link>
          <Link to="/policies/child-safety">Child Safety</Link>
          <Link to="/services/portfolio-career-development">Professional Assistance</Link>
          <Link to="/help">Help &amp; Support</Link>
        </nav>
        <span>© {new Date().getFullYear()} Fockis LLC</span>
      </div>
    </footer>
  );
}

/** Drawn workspace: a laptop showing portfolio cards, books, a plant and a gold pencil cup. Decorative. */
export function WorkspaceArt() {
  return (
    <svg className="pf-hero__art" viewBox="0 0 620 300" aria-hidden="true" focusable="false">
      {/* desk */}
      <rect x="0" y="252" width="620" height="48" fill="#f4f2ee" />
      <rect x="0" y="252" width="620" height="2" fill="#e6e1d6" />
      {/* plant */}
      <g>
        <path d="M150 168c-18-40-52-62-78-66 10 30 40 56 78 66z" fill="#4c8a4f" />
        <path d="M152 166c-4-46 10-86 34-104 6 38-6 78-34 104z" fill="#5d9d55" />
        <path d="M150 168c10-40 42-64 72-70-6 34-36 60-72 70z" fill="#3f7a44" />
        <path d="M148 170c-28-18-62-20-84-12 22 18 54 22 84 12z" fill="#6aad5c" />
        <path d="M152 170c20-26 52-36 80-32-16 22-46 34-80 32z" fill="#4c8a4f" />
        <path d="M151 168v-40" stroke="#3a6b3d" strokeWidth="2" />
        <path d="M118 166h66l-6 56h-54z" fill="#ffffff" stroke="#dcdfe4" />
        <rect x="114" y="160" width="74" height="10" rx="3" fill="#f3f4f6" stroke="#dcdfe4" />
      </g>
      {/* books */}
      <rect x="70" y="222" width="150" height="16" rx="2" fill="#16304f" />
      <rect x="70" y="236" width="150" height="2" fill="#0d1f36" />
      <rect x="60" y="238" width="166" height="16" rx="2" fill="#d6aa4b" />
      <rect x="60" y="250" width="166" height="4" fill="#b98c34" />
      <rect x="196" y="222" width="22" height="16" fill="#f1ede4" />
      {/* laptop */}
      <g>
        <path d="M296 40h214a10 10 0 0 1 10 10v160H286V50a10 10 0 0 1 10-10z" fill="#1b2430" />
        <rect x="298" y="52" width="210" height="150" rx="3" fill="#ffffff" />
        <rect x="312" y="64" width="10" height="5" rx="1" fill="#c59b42" />
        <rect x="312" y="74" width="56" height="5" rx="2.5" fill="#10243d" />
        {[0, 1, 2].map((i) => (
          <g key={i}>
            <rect x={312 + i * 64} y="88" width="56" height="44" rx="3" fill="#e6e9ee" />
            <path d={`M${318 + i * 64} 124l12-14 10 9 8-7 12 12z`} fill="#b7bfca" />
            <circle cx={346 + i * 64} cy="100" r="4" fill="#ffffff" />
            <rect x={312 + i * 64} y="138" width="44" height="4" rx="2" fill="#374151" />
            <rect x={312 + i * 64} y="146" width="52" height="3" rx="1.5" fill="#9ca3af" />
            <rect x={312 + i * 64} y="153" width="36" height="3" rx="1.5" fill="#9ca3af" />
          </g>
        ))}
        {[0, 1, 2].map((i) => (
          <rect key={i} x={312 + i * 64} y="166" width="56" height="26" rx="3" fill="#f1f3f6" />
        ))}
        <path d="M268 210h270l18 30H250z" fill="#d1d5db" />
        <path d="M250 240h306v8a6 6 0 0 1-6 6H256a6 6 0 0 1-6-6z" fill="#9ca3af" />
        <rect x="372" y="216" width="62" height="6" rx="3" fill="#b8bec7" />
      </g>
      {/* pencil cup */}
      <path d="M560 112l-8-46M570 112l10-50M578 114l18-38" stroke="#c59b42" strokeWidth="5" strokeLinecap="round" />
      <rect x="546" y="160" width="50" height="94" rx="4" fill="#d4a849" />
      <rect x="546" y="160" width="12" height="94" fill="#e8c46b" opacity="0.6" />
      <path d="M552 160l4-50M566 160l6-56M580 160l12-48" stroke="#a87f2c" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}

const STEPS = [
  { n: 1, t: "Create your private portfolio", d: "Use your Fockis account. Choose your field and a template — nothing is public yet." },
  { n: 2, t: "Document your work", d: "Add projects, labs, files, screenshots, certificates, education and skills at your own pace." },
  { n: 3, t: "Preview on every screen", d: "Check how it looks on desktop, tablet and phone before anyone sees it." },
  { n: 4, t: "Publish when ready", d: "Choose Public or Unlisted, confirm, and share your fockis.com/portfolio address." },
];

const FAQ = [
  ["Is my portfolio public as soon as I create it?", "No. Every portfolio starts private. Visitors can only see it after you choose Public or Unlisted and confirm."],
  ["What's the difference between Public and Unlisted?", "Public portfolios can be found in Explore (if you allow it). Unlisted portfolios are only visible to people who have the link — that isn't the same as confidential, so don't publish anything secret."],
  ["Do I need GitHub?", "No. You can keep your documentation, commands, screenshots and files directly on Fockis. GitHub, GitLab and YouTube links are optional."],
  ["Can I keep some projects private?", "Yes. Each project and lab has its own publish switch and visibility. A public portfolio can contain drafts that visitors never see."],
  ["When can visitors download my files?", "Images are re-encoded by Fockis and can be shown right away. Other files (PDFs, Packet Tracer files, archives) stay visible only to you until Fockis's security check is available."],
  ["How do employers contact me?", "Through Fockis Messages, following your messaging privacy settings. Your email and phone number are never shown."],
];

export default function PortfolioHome() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const has = usePortfolioOwner();
  const catalog = useCatalog();
  const [counts, setCounts] = useState<Record<string, number> | undefined>(undefined);
  const [open, setOpen] = useState<number | null>(0);
  const home = catalog?.home ?? { order: ["fields", "projects", "portfolios", "examples", "templates"], hidden: [], projectsCount: 6, portfoliosCount: 3, defaultSort: "recent" };
  const [query, setQuery] = useState<ProjectQuery>({});
  useEffect(() => {
    portfolioApi.facets().then((f) => setCounts(f.fields), () => undefined);
  }, []);
  // /portfolio/students, /employers, /help scroll to their section of this page.
  useEffect(() => {
    const target = pathname.split("/")[2];
    if (target && ["students", "employers", "help"].includes(target)) window.setTimeout(() => document.getElementById(`pf-${target}`)?.scrollIntoView({ behavior: "smooth" }), 80);
  }, [pathname]);
  // Signed out: sign in first, then come back to Portfolio Studio (which starts the setup if there's no portfolio yet).
  const studio = () => navigate(!getToken() ? "/login?returnTo=%2Fportfolio%2Fstudio" : has === false ? "/portfolio/create" : "/portfolio/studio");
  const openStudio = (
    <button type="button" className="pf-btn pf-btn--primary" onClick={studio}>
      <Plus size={18} aria-hidden="true" /> Open Portfolio Studio
    </button>
  );
  const allQuery = new URLSearchParams(Object.entries({ ...query, page: undefined }).filter(([, v]) => v) as [string, string][]).toString();

  const sections: Record<string, ReactNode> = {
    fields: (
      <section key="fields" className="pf-section pf-home-fields" aria-labelledby="pf-fields-title">
        <div className="pf-section__head">
          <h2 id="pf-fields-title">Choose Your Professional Field</h2>
          <Link to="/portfolio/fields" className="pf-arrowlink">
            View All Fields <ArrowRight size={18} aria-hidden="true" />
          </Link>
        </div>
        <FieldCards catalog={catalog} counts={counts} />
      </section>
    ),
    projects: (
      <section key="projects" className="pf-section" aria-labelledby="pf-projects-title">
        <ProjectBrowser
          title="Explore Published Projects"
          titleId="pf-projects-title"
          query={{ sort: home.defaultSort === "recent" ? undefined : home.defaultSort, ...query }}
          onQuery={setQuery}
          pageSize={home.projectsCount}
          paged={false}
          viewAll={`/portfolio/explore${allQuery ? `?${allQuery}` : ""}`}
          emptyAction={openStudio}
        />
      </section>
    ),
    portfolios: (
      <section key="portfolios" className="pf-section" aria-labelledby="pf-portfolios-title">
        <div className="pf-section__head">
          <h2 id="pf-portfolios-title">Discover Public Portfolios</h2>
          <Link to="/portfolio/explore?tab=portfolios" className="pf-arrowlink">
            View All Portfolios <ArrowRight size={18} aria-hidden="true" />
          </Link>
        </div>
        <PortfolioList
          params={{ limit: home.portfoliosCount, sort: home.defaultSort === "featured" ? "featured" : undefined }}
          empty={
            <>
              <strong>No public portfolios yet.</strong>
              <span className="pf-muted">Publish yours as Public with public discovery on to appear here.</span>
              {openStudio}
            </>
          }
        />
      </section>
    ),
    examples: (
      <section key="examples" className="pf-section" id="pf-examples" aria-labelledby="pf-ex-title">
        <div className="pf-section__head">
          <h2 id="pf-ex-title">Featured Portfolio Examples</h2>
          <Link to={`/portfolio/examples/${EXAMPLES[0]?.key ?? ""}`} className="pf-arrowlink">
            Explore examples <ArrowRight size={18} aria-hidden="true" />
          </Link>
        </div>
        <p className="pf-muted">These are examples made by Fockis to show what a portfolio can look like. They aren't real people.</p>
        <div className="pf-cards3">
          {EXAMPLES.map((e) => (
            <Link key={e.key} to={`/portfolio/examples/${e.key}`} className="pf-excard">
              <span className="pf-tag pf-tag--example">Example</span>
              <strong>{e.view.profile.fullName}</strong>
              <span className="pf-gold">{e.view.profile.title}</span>
              <span className="pf-muted">{e.view.profile.school}</span>
              <span className="pf-excard__meta">
                {e.view.projects.length + e.view.labs.length} projects · {e.view.certificates.length} certificates
              </span>
            </Link>
          ))}
        </div>
      </section>
    ),
    templates: (
      <section key="templates" className="pf-section" aria-labelledby="pf-tpl-title">
        <div className="pf-section__head">
          <h2 id="pf-tpl-title">Available Templates</h2>
          <Link to="/portfolio/templates" className="pf-arrowlink">
            See all templates <ArrowRight size={18} aria-hidden="true" />
          </Link>
        </div>
        <div className="pf-chips">
          {(catalog?.templates ?? []).map((t) => (
            <Link key={t.key} to={`/portfolio/templates#${t.key}`} className="pf-chip">
              {t.name}
              {t.isDefault && <span className="pf-tag">Default</span>}
            </Link>
          ))}
        </div>
      </section>
    ),
  };

  return (
    <div className="pf-page">
      <PortfolioHeader hasPortfolio={has} />
      <main className="pf-main pf-main--home">
        <section className="pf-hero" aria-labelledby="pf-hero-title">
          <div className="pf-hero__copy">
            <p className="pf-hero__eyebrow">Fockis Portfolio</p>
            <h1 id="pf-hero-title">Showcase your work. Build your future.</h1>
            <p className="pf-hero__lead">Create a professional portfolio, publish real projects, and let students, employers, and organizations discover your skills.</p>
            <div className="pf-hero__actions">
              <button type="button" className="pf-btn pf-btn--primary pf-btn--lg" onClick={studio}>
                <Plus size={20} aria-hidden="true" /> Open Portfolio Studio
              </button>
              <Link to="/portfolio/explore?tab=portfolios" className="pf-btn pf-btn--outline pf-btn--lg">
                <Play size={18} fill="currentColor" aria-hidden="true" /> Explore Portfolios
              </Link>
            </div>
          </div>
          <WorkspaceArt />
        </section>

        {home.order.filter((k) => !home.hidden.includes(k) && sections[k]).map((k) => sections[k])}

        <section className="pf-section" aria-labelledby="pf-how-title">
          <h2 id="pf-how-title">How It Works</h2>
          <ol className="pf-steps4">
            {STEPS.map((s) => (
              <li key={s.n}>
                <span className="pf-step-n">{s.n}</span>
                <strong>{s.t}</strong>
                <span>{s.d}</span>
              </li>
            ))}
          </ol>
        </section>

        <section className="pf-section pf-benefits">
          <article id="pf-students">
            <GraduationCap size={28} aria-hidden="true" />
            <h2>For Students</h2>
            <ul>
              <li>
                <Check size={16} /> Document labs step by step: topology, IP tables, commands, testing.
              </li>
              <li>
                <Check size={16} /> Keep coursework private and publish only what you choose.
              </li>
              <li>
                <Check size={16} /> Free private portfolio and the default template.
              </li>
            </ul>
          </article>
          <article>
            <Briefcase size={28} aria-hidden="true" />
            <h2>For Professionals</h2>
            <ul>
              <li>
                <Check size={16} /> Projects, experience, certificates and research in one site.
              </li>
              <li>
                <Check size={16} /> Your own address: fockis.com/portfolio/yourname.
              </li>
              <li>
                <Check size={16} /> See real visits to your portfolio and projects.
              </li>
            </ul>
          </article>
          <article id="pf-employers">
            <Building2 size={28} aria-hidden="true" />
            <h2>For Employers</h2>
            <ul>
              <li>
                <Check size={16} /> Browse portfolios whose owners chose to be listed.
              </li>
              <li>
                <Check size={16} /> Review real project documentation, not just a résumé.
              </li>
              <li>
                <Check size={16} /> Contact candidates through Fockis Messages.
              </li>
            </ul>
            <Link to="/portfolio/explore" className="pf-btn pf-btn--outline">
              Explore Portfolios
            </Link>
          </article>
        </section>

        <section className="pf-section pf-assist">
          <FileText size={30} aria-hidden="true" />
          <div>
            <h2>Need help with your portfolio?</h2>
            <p>The Fockis team can set up or review your portfolio, document projects and prepare your résumé.</p>
          </div>
          <Link to="/services/portfolio-career-development" className="pf-btn pf-btn--outline">
            Professional Assistance
          </Link>
        </section>

        <section className="pf-section" id="pf-help" aria-labelledby="pf-faq-title">
          <h2 id="pf-faq-title">Frequently Asked Questions</h2>
          <div className="pf-faq">
            {FAQ.map(([q, a], i) => (
              <div key={q} className={`pf-faq__item${open === i ? " is-open" : ""}`}>
                <button type="button" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>
                  {q}
                  <ChevronDown size={18} aria-hidden="true" />
                </button>
                {open === i && <p>{a}</p>}
              </div>
            ))}
          </div>
        </section>

        <section className="pf-cta">
          <h2>Start building your portfolio today.</h2>
          <p>Private until you're ready. Free to start.</p>
          <button type="button" className="pf-btn pf-btn--primary pf-btn--lg" onClick={studio}>
            <Plus size={20} aria-hidden="true" /> Open Portfolio Studio
          </button>
        </section>
      </main>
      <PortfolioFooter />
    </div>
  );
}
