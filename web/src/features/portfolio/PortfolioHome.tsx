import { useEffect, useState, type ComponentType } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  BarChart3,
  Briefcase,
  Building2,
  Check,
  ChevronDown,
  Code2,
  FileText,
  GraduationCap,
  HardHat,
  HeartPulse,
  LayoutGrid,
  Network,
  Palette,
  Play,
  Plus,
  ShieldCheck,
  type LucideProps,
} from "lucide-react";

import { getToken } from "../../utils/auth";
import PortfolioHeader from "./PortfolioHeader";
import { portfolioApi } from "./portfolioApi";
import { EXAMPLES } from "./portfolioExamples";
import "./Portfolio.scss";

export const FIELD_ICONS: Record<string, ComponentType<LucideProps>> = {
  shield: ShieldCheck,
  code: Code2,
  network: Network,
  hardhat: HardHat,
  briefcase: Briefcase,
  heart: HeartPulse,
  graduation: GraduationCap,
  palette: Palette,
  chart: BarChart3,
  grid: LayoutGrid,
};
/** A few icons get the gold accent, as in the reference. */
const GOLD_ICONS = new Set(["hardhat", "palette"]);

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

/** Drawn workspace: a laptop showing a portfolio, books, pencils and a plant. Decorative. */
export function WorkspaceArt() {
  return (
    <svg className="pf-hero__art" viewBox="0 0 560 300" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="pfScreen" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#eef1f5" />
        </linearGradient>
        <linearGradient id="pfDesk" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f3f1ec" />
          <stop offset="1" stopColor="#e7e3da" />
        </linearGradient>
      </defs>
      <rect x="0" y="246" width="560" height="54" fill="url(#pfDesk)" />
      {/* books */}
      <rect x="40" y="226" width="120" height="14" rx="2" fill="#10243d" />
      <rect x="48" y="212" width="104" height="14" rx="2" fill="#e9e4d8" stroke="#c9c2b2" />
      <rect x="44" y="240" width="128" height="8" rx="2" fill="#c59b42" />
      {/* pencil cup */}
      <rect x="182" y="176" width="40" height="70" rx="6" fill="#1f2937" />
      <path d="M186 186h32M186 198h32M186 210h32M186 222h32M186 234h32" stroke="#374151" strokeWidth="1.5" />
      <path d="M192 176l-12-62M202 176l2-70M212 176l14-58" stroke="#c59b42" strokeWidth="4" strokeLinecap="round" />
      <path d="M202 176l2-70" stroke="#2563eb" strokeWidth="4" strokeLinecap="round" />
      <path d="M212 176l14-58" stroke="#15803d" strokeWidth="4" strokeLinecap="round" />
      {/* laptop */}
      <g transform="rotate(-6 390 150)">
        <rect x="262" y="40" width="250" height="170" rx="10" fill="#111827" />
        <rect x="272" y="50" width="230" height="150" rx="4" fill="url(#pfScreen)" />
        <path d="M290 64l10 0-3 8h-9z" fill="#c59b42" />
        <rect x="286" y="80" width="60" height="6" rx="3" fill="#10243d" />
        {[0, 1, 2].map((i) => (
          <g key={i}>
            <rect x={286 + i * 70} y="96" width="62" height="40" rx="3" fill="#d9dde3" />
            <rect x={290 + i * 70} y="100" width="54" height="26" rx="2" fill={["#6b7280", "#374151", "#9ca3af"][i]} />
            <rect x={286 + i * 70} y="140" width="44" height="4" rx="2" fill="#4b5563" />
          </g>
        ))}
        {[0, 1, 2].map((i) => (
          <rect key={i} x={286 + i * 70} y="152" width="62" height="38" rx="3" fill="#e5e7eb" />
        ))}
      </g>
      <path d="M244 232l292-30 10 12-292 32z" fill="#cbd5e1" />
      {/* plant */}
      <rect x="500" y="196" width="44" height="50" rx="6" fill="#f8fafc" stroke="#d9dde3" />
      <path d="M522 196c-6-30-26-42-34-44 4 18 16 34 34 44zM522 196c4-28 20-44 30-48-2 20-12 36-30 48zM522 196c0-30 4-50 0-62-6 14-6 40 0 62z" fill="#3f7d4e" />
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
  const [catalog, setCatalog] = useState<Awaited<ReturnType<typeof portfolioApi.catalog>> | null>(null);
  const [open, setOpen] = useState<number | null>(0);
  useEffect(() => {
    portfolioApi.catalog().then(setCatalog, () => setCatalog({ fields: [], templates: [] }));
  }, []);
  // /portfolio/students, /employers, /help scroll to their section of this page.
  useEffect(() => {
    const target = pathname.split("/")[2];
    if (target && ["students", "employers", "help"].includes(target)) window.setTimeout(() => document.getElementById(`pf-${target}`)?.scrollIntoView({ behavior: "smooth" }), 80);
  }, [pathname]);
  const start = () => navigate(!getToken() ? "/login?returnTo=%2Fportfolio%2Fcreate" : has ? "/portfolio/studio" : "/portfolio/create");
  const startLabel = has ? "Open Portfolio Studio" : "Create My Portfolio";

  return (
    <div className="pf-page">
      <PortfolioHeader hasPortfolio={has} />
      <main className="pf-main pf-main--home">
        <section className="pf-hero">
          <div className="pf-hero__copy">
            <p className="pf-hero__eyebrow">
              <strong>Fockis</strong> Portfolio
            </p>
            <h1>Your Work. Your Skills. Your Future.</h1>
            <p className="pf-hero__lead">Create a professional portfolio, showcase your projects, labs, and certifications, and connect with education and career opportunities.</p>
            <div className="pf-hero__actions">
              <button type="button" className="pf-btn pf-btn--primary pf-btn--lg" onClick={start}>
                <Plus size={20} aria-hidden="true" /> {startLabel}
              </button>
              <button type="button" className="pf-btn pf-btn--outline pf-btn--lg" onClick={() => document.getElementById("pf-examples")?.scrollIntoView({ behavior: "smooth" })}>
                <Play size={18} fill="currentColor" aria-hidden="true" /> View Examples
              </button>
            </div>
          </div>
          <WorkspaceArt />
        </section>

        <section className="pf-section pf-fields" aria-labelledby="pf-fields-title">
          <h2 id="pf-fields-title">Choose Your Professional Field</h2>
          <div className="pf-fields__grid">
            {(catalog?.fields ?? []).map((f) => {
              const Icon = FIELD_ICONS[f.icon] ?? LayoutGrid;
              return (
                <Link key={f.key} className="pf-field" to={`/portfolio/templates?field=${encodeURIComponent(f.key)}`}>
                  <Icon size={30} strokeWidth={1.6} className={GOLD_ICONS.has(f.icon) ? "is-gold" : undefined} aria-hidden="true" />
                  <span>{f.name}</span>
                </Link>
              );
            })}
            {!catalog && Array.from({ length: 10 }, (_, i) => <span key={i} className="pf-field pf-field--loading" aria-hidden="true" />)}
          </div>
        </section>

        <section className="pf-section" id="pf-examples" aria-labelledby="pf-ex-title">
          <div className="pf-section__head">
            <h2 id="pf-ex-title">Featured Portfolio Examples</h2>
            <Link to="/portfolio/explore">Explore real portfolios →</Link>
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

        <section className="pf-section" aria-labelledby="pf-tpl-title">
          <div className="pf-section__head">
            <h2 id="pf-tpl-title">Available Templates</h2>
            <Link to="/portfolio/templates">See all templates →</Link>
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
          <button type="button" className="pf-btn pf-btn--primary pf-btn--lg" onClick={start}>
            <Plus size={20} aria-hidden="true" /> {startLabel}
          </button>
        </section>
      </main>
      <PortfolioFooter />
    </div>
  );
}
