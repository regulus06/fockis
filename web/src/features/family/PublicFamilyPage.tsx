import { useEffect } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  Ban,
  Bell,
  ChartColumn,
  CheckCircle2,
  ChevronRight,
  CreditCard,
  FileText,
  Info,
  LifeBuoy,
  Lock,
  LogIn,
  Mail,
  MessageCircle,
  ShieldCheck,
  TriangleAlert,
  UserPlus,
  Users,
} from "lucide-react";

import LanguageSelector from "../../i18n/components/LanguageSelector";
import { getToken } from "../../utils/auth";
import { useFamilyMe, useFamilyText } from "./familyShared";
import "./Family.scss";

const CENTER = "/settings/family";

/**
 * /family — public Family & Child Safety page (no sign-in needed, no private
 * data). Every "Open Family Center" goes to the one Family Center in
 * Settings; signed-out people sign in with their existing account first and
 * come back here automatically.
 */
export default function PublicFamilyPage() {
  const { t } = useFamilyText();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const from = params.get("from");
  const signedIn = Boolean(getToken());
  const { data } = useFamilyMe();
  const teen = signedIn && data?.role === "teen";

  useEffect(() => {
    document.title = `${t("pf_heroTitle")} · Fockis`;
  }, [t]);

  const openCenter = () => navigate(signedIn ? CENTER : `/login?returnTo=${encodeURIComponent(CENTER)}`);
  const create = () => navigate(`/register?returnTo=${encodeURIComponent(CENTER)}`);

  const features = [
    { icon: Users, title: t("pf_fFamily"), text: t("pf_fFamilyText") },
    { icon: Lock, title: t("pf_fAccess"), text: t("pf_fAccessText") },
    { icon: ChartColumn, title: t("pf_fActivity"), text: t("pf_fActivityText") },
    { icon: Bell, title: t("pf_fAlerts"), text: t("pf_fAlertsText") },
    { icon: CheckCircle2, title: t("pf_fApprovals"), text: t("pf_fApprovalsText") },
    { icon: MessageCircle, title: t("pf_fComms"), text: t("pf_fCommsText") },
    { icon: ShieldCheck, title: t("pf_fPrivacy"), text: t("pf_fPrivacyText") },
    { icon: CreditCard, title: t("pf_fPayments"), text: t("pf_fPaymentsText") },
  ];
  const resources = [
    { icon: FileText, label: t("pf_rChild"), to: "/policies/child-safety" },
    { icon: FileText, label: t("pf_rPrivacy"), to: "/policies/privacy" },
    { icon: FileText, label: t("pf_rTerms"), to: "/policies/terms" },
    { icon: FileText, label: t("pf_rGuidelines"), to: "/policies/community-guidelines" },
    { icon: Info, label: t("pf_rAge"), to: "#ages" },
    { icon: TriangleAlert, label: t("pf_rReport"), to: signedIn ? "/settings/policy/safety" : "/help/contact" },
    { icon: Mail, label: t("pf_rContact"), to: "/help/contact" },
    { icon: LifeBuoy, label: t("pf_rHelp"), to: "/help" },
  ];

  return (
    <div className="fk-pf">
      <header className="fk-pf-top">
        <Link to="/" className="fk-pf-logo" aria-label="Fockis">
          <img src="/brand/fockis-icon-96.png" alt="" width={36} height={36} />
          <span>FOCKIS</span>
        </Link>
        <nav className="fk-pf-nav" aria-label={t("pf_heroTitle")}>
          <a href="#top" className="is-active">
            {t("pf_navFamily")}
          </a>
          <a href="#features">{t("pf_navSafety")}</a>
          <Link to="/policies">{t("pf_navPolicies")}</Link>
          <a href="#resources">{t("pf_navResources")}</a>
          <Link to="/help">{t("pf_navHelp")}</Link>
        </nav>
        <div className="fk-pf-top__end">
          <LanguageSelector />
          {!signedIn && (
            <Link className="fk-pf-signin" to={`/login?returnTo=${encodeURIComponent("/family")}`}>
              <LogIn size={16} aria-hidden="true" /> {t("pf_signIn")}
            </Link>
          )}
        </div>
      </header>

      <main id="top">
        <section className="fk-pf-hero">
          <div className="fk-pf-hero__copy">
            <h1>{t("pf_heroTitle")}</h1>
            <p className="fk-pf-hero__sub">{t("pf_heroSub")}</p>
            <p>{t("pf_heroText")}</p>
            {teen ? (
              <>
                <p className="fk-pf-hero__note">{t("pf_teenSignedIn")}</p>
                <div className="fk-pf-hero__actions">
                  <button type="button" className="fk-pf-btn fk-pf-btn--gold" onClick={() => navigate(CENTER)}>
                    <Users size={18} aria-hidden="true" /> {t("pf_teenOpen")}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="fk-pf-hero__actions">
                  <button type="button" className="fk-pf-btn fk-pf-btn--gold" onClick={openCenter}>
                    <Users size={18} aria-hidden="true" /> {t("pf_open")}
                  </button>
                  {!signedIn && (
                    <button type="button" className="fk-pf-btn fk-pf-btn--outline" onClick={create}>
                      <UserPlus size={18} aria-hidden="true" /> {t("pf_create")}
                    </button>
                  )}
                </div>
                <p className="fk-pf-hero__note">{t("pf_existing")}</p>
              </>
            )}
          </div>
          <FamilyArt />
        </section>

        <section className="fk-pf-section" id="ages" aria-labelledby="fk-pf-ages">
          <h2 id="fk-pf-ages">{t("pf_ageTitle")}</h2>
          <div className="fk-pf-ages">
            <article className="fk-pf-age fk-pf-age--no">
              <Ban size={40} aria-hidden="true" />
              <div>
                <h3>{t("pf_under13")}</h3>
                <p>{t("pf_under13Text")}</p>
              </div>
            </article>
            <article className="fk-pf-age fk-pf-age--teen">
              <Users size={40} aria-hidden="true" />
              <div>
                <h3>{t("pf_teen")}</h3>
                <p>{t("pf_teenText")}</p>
              </div>
            </article>
            <article className="fk-pf-age fk-pf-age--adult">
              <CheckCircle2 size={40} aria-hidden="true" />
              <div>
                <h3>{t("pf_adult")}</h3>
                <p>{t("pf_adultText")}</p>
              </div>
            </article>
          </div>
        </section>

        <section className="fk-pf-section" id="features" aria-labelledby="fk-pf-features">
          <h2 id="fk-pf-features">{t("pf_featuresTitle")}</h2>
          <div className="fk-pf-features">
            {features.map(({ icon: Icon, title, text }) => (
              <article key={title} className="fk-pf-feature">
                <Icon size={30} aria-hidden="true" />
                <div>
                  <h3>{title}</h3>
                  <p>{text}</p>
                </div>
              </article>
            ))}
          </div>
          <p className="fk-pf-soon">
            <Info size={15} aria-hidden="true" /> {t("pf_soon")}
          </p>
        </section>

        <section className="fk-pf-two">
          <div className="fk-pf-start">
            <h2>{t("pf_startTitle")}</h2>
            <ol>
              {(["pf_step1", "pf_step2", "pf_step3", "pf_step4"] as const).map((k, i) => (
                <li key={k}>
                  <span aria-hidden="true">{i + 1}</span>
                  {t(k)}
                </li>
              ))}
            </ol>
          </div>
          <div className="fk-pf-cta">
            <Users size={46} aria-hidden="true" />
            <div>
              <h2>{t("pf_ctaTitle")}</h2>
              <p>{t("pf_ctaText")}</p>
              <button type="button" className="fk-pf-btn" onClick={openCenter}>
                <LogIn size={18} aria-hidden="true" /> {t("pf_open")}
              </button>
            </div>
          </div>
        </section>

        <section className="fk-pf-section" id="resources" aria-labelledby="fk-pf-res">
          <h2 id="fk-pf-res">{t("pf_resTitle")}</h2>
          <div className="fk-pf-res">
            {resources.map(({ icon: Icon, label, to }) =>
              to.startsWith("#") ? (
                <a key={label} href={to}>
                  <Icon size={22} aria-hidden="true" />
                  <span>{label}</span>
                  <ChevronRight size={16} aria-hidden="true" />
                </a>
              ) : (
                <Link key={label} to={to}>
                  <Icon size={22} aria-hidden="true" />
                  <span>{label}</span>
                  <ChevronRight size={16} aria-hidden="true" />
                </Link>
              ),
            )}
          </div>
        </section>

        <div className="fk-pf-return">
          {from === "register" ? (
            <Link to="/register">
              <ArrowLeft size={16} aria-hidden="true" /> {t("pf_backRegister")}
            </Link>
          ) : from === "login" ? (
            <Link to="/login">
              <ArrowLeft size={16} aria-hidden="true" /> {t("pf_backLogin")}
            </Link>
          ) : from === "settings" ? (
            <Link to="/settings#family">
              <ArrowLeft size={16} aria-hidden="true" /> {t("brandFamily")}
            </Link>
          ) : null}
          <p>
            <Info size={16} aria-hidden="true" /> {t("pf_footerNote")}
          </p>
        </div>
      </main>

      <footer className="fk-pf-foot">
        <span className="fk-pf-logo fk-pf-logo--light">FOCKIS</span>
        <span>{t("pf_rights", { year: new Date().getFullYear() })}</span>
        <nav aria-label={t("pf_navPolicies")}>
          <Link to="/policies/terms">{t("si_terms")}</Link>
          <Link to="/policies/privacy">{t("si_privacy")}</Link>
          <Link to="/policies/child-safety">{t("si_childSafety")}</Link>
          <Link to="/help">{t("pf_navHelp")}</Link>
        </nav>
      </footer>
    </div>
  );
}

/** Decorative: a shield with a family over a laptop (no photos of real people). */
function FamilyArt() {
  return (
    <svg className="fk-pf-art" viewBox="0 0 360 240" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="pfShield" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#3f8cff" />
          <stop offset="1" stopColor="#0047d6" />
        </linearGradient>
        <linearGradient id="pfGold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffd45c" />
          <stop offset="1" stopColor="#f5a800" />
        </linearGradient>
      </defs>
      <path d="M8 232 C 120 150, 230 210, 352 120" fill="none" stroke="url(#pfGold)" strokeWidth="10" strokeLinecap="round" opacity="0.85" />
      <rect x="150" y="128" width="190" height="104" rx="12" fill="#0b2a5b" stroke="#2a5aa8" strokeWidth="3" />
      <rect x="162" y="140" width="166" height="80" rx="6" fill="#123d80" />
      <circle cx="245" cy="180" r="18" fill="#0057ff" />
      <path d="M238 172h18v6h-12v4h10v6h-10v8h-6z" fill="#ffd45c" />
      <g>
        <path d="M110 10l78 26v56c0 54-34 86-78 104-44-18-78-50-78-104V36z" fill="url(#pfShield)" stroke="#ffd45c" strokeWidth="6" />
        <circle cx="86" cy="72" r="13" fill="#fff" />
        <circle cx="134" cy="72" r="13" fill="#fff" />
        <circle cx="110" cy="86" r="10" fill="#fff" />
        <path d="M62 124c0-18 11-30 24-30s24 12 24 30z" fill="#fff" />
        <path d="M110 124c0-18 11-30 24-30s24 12 24 30z" fill="#fff" />
        <path d="M92 130c0-14 8-24 18-24s18 10 18 24z" fill="#e6efff" />
        <circle cx="160" cy="150" r="22" fill="url(#pfGold)" stroke="#fff" strokeWidth="4" />
        <path d="M150 150l7 7 14-15" fill="none" stroke="#0b2a5b" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  );
}
