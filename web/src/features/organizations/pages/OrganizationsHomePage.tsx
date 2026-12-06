/**
 * OrganizationsHomePage.tsx
 * -----------------------------------------------------------------------------
 * /organizations — the Fockis Organizations community homepage.
 *
 *   header      public navigation (adapts to signed in / guest)
 *   hero        the original Fockis Organizations banner (wordmark, tagline,
 *               five slanted photo panels with category bands, blue waves)
 *   content     Featured Media | Latest News & Stories
 *               13 category cards
 *               Find Your People | Upcoming Events
 *               Community Media & Resources | Live Now
 *               Community Announcements
 *   platform    Everything Your Organization Needs · public website · Why Fockis
 *   support     How can we help you?
 *   footer
 *
 * All content comes from GET /church/org-home (real records, eligibility
 * enforced on the server). Each section shows its own loading, empty and
 * error state; nothing is filled with sample data.
 * -----------------------------------------------------------------------------
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  BadgeCheck,
  Bookmark,
  BookmarkCheck,
  Building2,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  ClipboardList,
  CreditCard,
  Eye,
  Film,
  Globe,
  Headphones,
  HelpCircle,
  History,
  IdCard,
  Image as ImageIcon,
  KeyRound,
  LifeBuoy,
  MapPin,
  Megaphone,
  MessageSquare,
  Network,
  Newspaper,
  PlayCircle,
  Radio,
  Search,
  Share2,
  UserPlus,
  Users,
  WifiOff,
  BarChart3,
  FileText,
  Video,
} from "lucide-react";

import { getAuthToken } from "../api/organizationApi";
import { followOrganization, unfollowOrganization } from "../api/dashboardApi";
import {
  getOrgHome,
  getOrgHomeMedia,
  searchOrgDirectory,
  type HomeAnnouncement,
  type HomeEvent,
  type HomeLive,
  type HomeMedia,
  type HomeNews,
  type HomeOrg,
  type MediaPage,
  type OrgDirectory,
  type OrgHomeResponse,
  type SectionResult,
} from "../api/orgHomeApi";
import { newsApi } from "../../news/newsApi";
import { ssApi, type Availability } from "../../services-support/ssApi";
import FockisFMark from "../ui/FockisFMark";
import { PLATFORM_CATEGORIES, categoryInfo, type CategoryInfo, type PlatformCategory } from "../ui/orgTerminology";
import { typeLabel } from "../ui/orgCategories";
import { OrgLogoBox, useOrgFonts } from "../ui/orgUi";
import { HeadLink, OrgPublicFooter, OrgPublicHeader } from "../home/OrgPublicChrome";
import { MediaCard, assetUrl, orgUrl, shareLink, useDate, useFlash } from "../home/MediaParts";
import ShareMediaDialog from "../home/ShareMediaDialog";
import { useOrgHomeText, type OrgHomeKey } from "../home/orgHomeText";
import "../ui/fockisOrgTheme.scss";
import "../styles/OrganizationsLanding.scss";
import "../styles/OrganizationsCommunityHome.scss";

const BASE = import.meta.env.BASE_URL || "/";
const HERO_PANELS = `${BASE}organizations/hero-panels.jpg`;
const HERO_PANELS_WEBP = `${BASE}organizations/hero-panels.webp`;

const discoverLink = (c: string) => `/organizations/discover?category=${encodeURIComponent(c)}`;
const byId = (id: PlatformCategory) => PLATFORM_CATEGORIES.find((c) => c.id === id) as CategoryInfo;

/** The five photo panels of the original banner, left to right, with their band shapes. */
const PANELS: { id: PlatformCategory; clip: string; cx: number }[] = [
  { id: "faith", clip: "polygon(5.6% 69.12%, 25.52% 69.12%, 20.61% 100%, 0.67% 100%)", cx: 13.1 },
  { id: "business", clip: "polygon(26.49% 69.12%, 45.44% 69.12%, 40.75% 100%, 21.59% 100%)", cx: 33.57 },
  { id: "nonprofit", clip: "polygon(46.41% 69.12%, 65.45% 69.12%, 60.79% 100%, 41.72% 100%)", cx: 53.59 },
  { id: "sports", clip: "polygon(66.43% 69.12%, 85.23% 69.12%, 79.93% 100%, 61.77% 100%)", cx: 73.34 },
  { id: "social", clip: "polygon(86.21% 69.12%, 100% 69.12%, 100% 100%, 80.91% 100%)", cx: 91.78 },
];

/** Existing organization tools (informational; each lives in the organization workspace). */
const TOOLS: { icon: typeof Globe; key: string; label: Record<"en" | "fr" | "ht" | "es", string> }[] = [
  { icon: Globe, key: "web", label: { en: "Public Website", fr: "Site public", ht: "Sit piblik", es: "Sitio público" } },
  { icon: Users, key: "members", label: { en: "Member Management", fr: "Gestion des membres", ht: "Jesyon manm", es: "Gestión de miembros" } },
  { icon: MapPin, key: "branches", label: { en: "Branches & Locations", fr: "Sites & lieux", ht: "Branch & kote", es: "Sedes & ubicaciones" } },
  { icon: Network, key: "depts", label: { en: "Departments & Groups", fr: "Départements & groupes", ht: "Depatman & gwoup", es: "Departamentos & grupos" } },
  { icon: CalendarDays, key: "events", label: { en: "Events & Attendance", fr: "Événements & présence", ht: "Evènman & prezans", es: "Eventos & asistencia" } },
  { icon: Film, key: "media", label: { en: "Media & Live", fr: "Médias & direct", ht: "Medya & dirèk", es: "Medios & en vivo" } },
  { icon: MessageSquare, key: "comms", label: { en: "Communication", fr: "Communication", ht: "Kominikasyon", es: "Comunicación" } },
  { icon: KeyRound, key: "roles", label: { en: "Roles & Permissions", fr: "Rôles & permissions", ht: "Wòl & otorizasyon", es: "Roles & permisos" } },
  { icon: CreditCard, key: "giving", label: { en: "Giving & Payments", fr: "Dons & paiements", ht: "Don & peman", es: "Donaciones & pagos" } },
  { icon: BarChart3, key: "reports", label: { en: "Reports & Analytics", fr: "Rapports & analyses", ht: "Rapò & analiz", es: "Informes & análisis" } },
  { icon: IdCard, key: "badges", label: { en: "Member ID Badges", fr: "Cartes de membre", ht: "Kat manm", es: "Credenciales de miembro" } },
  { icon: Building2, key: "domains", label: { en: "Organization Domains", fr: "Domaines d'organisation", ht: "Domèn òganizasyon", es: "Dominios de organización" } },
  { icon: UserPlus, key: "apps", label: { en: "Membership Applications", fr: "Demandes d'adhésion", ht: "Demann manm", es: "Solicitudes de membresía" } },
  { icon: History, key: "records", label: { en: "Records & History", fr: "Dossiers & historique", ht: "Dosye & istwa", es: "Registros & historial" } },
];

const WHY: Record<"en" | "fr" | "ht" | "es", string[]> = {
  en: ["Integrated Fockis accounts", "Custom organization domains", "Privacy & security", "Responsive design", "Easy organization setup", "Member management", "Centralized administration", "For every type of organization"],
  fr: ["Comptes Fockis intégrés", "Domaines d'organisation", "Confidentialité & sécurité", "Design adaptatif", "Création facile", "Gestion des membres", "Administration centralisée", "Pour tout type d'organisation"],
  ht: ["Kont Fockis entegre", "Domèn pou òganizasyon", "Konfidansyalite & sekirite", "Fonksyone sou tout aparèy", "Fasil pou kreye", "Jesyon manm", "Administrasyon santralize", "Pou tout kalite òganizasyon"],
  es: ["Cuentas Fockis integradas", "Dominios de organización", "Privacidad & seguridad", "Diseño adaptable", "Configuración sencilla", "Gestión de miembros", "Administración centralizada", "Para todo tipo de organización"],
};

const MEDIA_TABS: { id: string; key: OrgHomeKey }[] = [
  { id: "for_you", key: "forYou" },
  { id: "latest", key: "latest" },
  { id: "video", key: "videos" },
  { id: "photo", key: "photos" },
  { id: "audio", key: "audio" },
  { id: "document", key: "documents" },
];

/* ============================================================================
   Small helpers
============================================================================ */

function Waves(): React.JSX.Element {
  return (
    <svg className="fol-waves" viewBox="0 0 1672 300" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="fol-wave-blue" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0%" stopColor="#0757c2" />
          <stop offset="45%" stopColor="#1a8cff" />
          <stop offset="100%" stopColor="#0a63d1" />
        </linearGradient>
        <linearGradient id="fol-wave-light" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#f3f7fc" />
        </linearGradient>
        <linearGradient id="fol-wave-right" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0%" stopColor="#1a8cff" stopOpacity="0" />
          <stop offset="60%" stopColor="#1a8cff" />
          <stop offset="100%" stopColor="#0757c2" />
        </linearGradient>
      </defs>
      <path d="M0 40 C 180 120, 420 150, 640 120 C 900 85, 1250 105, 1672 95 L1672 300 L0 300 Z" fill="url(#fol-wave-blue)" />
      <path d="M0 64 C 210 140, 430 160, 650 132" fill="none" stroke="#7cc0ff" strokeWidth="3" opacity="0.7" />
      <path d="M0 150 C 260 132, 520 112, 820 108 C 1120 104, 1380 122, 1672 112 L1672 300 L0 300 Z" fill="url(#fol-wave-light)" />
      <path d="M1180 150 C 1380 170, 1560 150, 1672 120 L1672 210 C 1540 205, 1380 185, 1180 150 Z" fill="url(#fol-wave-right)" opacity="0.9" />
    </svg>
  );
}

function BrushUnderline(): React.JSX.Element {
  return (
    <svg className="fol-hero__brush" viewBox="0 0 300 18" aria-hidden="true" focusable="false">
      <path d="M4 14 C 80 4, 200 2, 296 8" fill="none" stroke="#1a8cff" strokeWidth="6" strokeLinecap="round" />
    </svg>
  );
}

/** "Faith & Religion" → two lines, as on the original banner. */
function TwoLines({ text }: { text: string }): React.JSX.Element {
  const i = text.indexOf(" & ");
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)} &amp;
      <br />
      {text.slice(i + 3)}
    </>
  );
}

function Card({
  icon: Icon,
  title,
  sub,
  action,
  className = "",
  id,
  children,
}: {
  icon: typeof Globe;
  title: string;
  sub?: string;
  action?: React.ReactNode;
  className?: string;
  id?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const hid = `fxh-h-${title.replace(/\W+/g, "-").toLowerCase()}`;
  return (
    <section className={`fxh-card ${className}`} aria-labelledby={hid} id={id}>
      <header className="fxh-card__head">
        <Icon className="fxh-card__icon" aria-hidden="true" />
        <div className="fxh-card__titles">
          <h2 id={hid}>{title}</h2>
          {sub && <p>{sub}</p>}
        </div>
        {action && <div className="fxh-card__action">{action}</div>}
      </header>
      {children}
    </section>
  );
}

function SectionError({ onRetry }: { onRetry: () => void }): React.JSX.Element {
  const { tx } = useOrgHomeText();
  return (
    <div className="fxh-state fxh-state--error" role="alert">
      <span>{tx("sectionError")}</span>
      <button type="button" className="fxh-btn fxh-btn--ghost fxh-btn--sm" onClick={onRetry}>
        {tx("retry")}
      </button>
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <p className="fxh-state">{children}</p>;
}

function Skeletons({ n, h, className = "" }: { n: number; h: number; className?: string }): React.JSX.Element {
  return (
    <div className={`fxh-skels ${className}`} aria-busy="true">
      {Array.from({ length: n }).map((_, i) => (
        <div key={i} className="fxh-skel" style={{ height: h }} />
      ))}
    </div>
  );
}

function useOnline(): boolean {
  const [on, setOn] = useState(typeof navigator === "undefined" ? true : navigator.onLine);
  useEffect(() => {
    const up = () => setOn(true);
    const down = () => setOn(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);
  return on;
}

type Load<T> = { state: "loading" } | { state: "error" } | { state: "ready"; data: T };
const fromSection = <T,>(s: SectionResult<T> | undefined): Load<T> =>
  !s ? { state: "loading" } : s.ok ? { state: "ready", data: s.data } : { state: "error" };

/* ============================================================================
   Featured Media (carousel)
============================================================================ */

function FeaturedMedia({ load, onRetry }: { load: Load<HomeMedia[]>; onRetry: () => void }): React.JSX.Element {
  const { tx } = useOrgHomeText();
  const track = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: true, end: true, page: 0, pages: 1 });

  const measure = useCallback(() => {
    const el = track.current;
    if (!el) return;
    const pages = Math.max(1, Math.ceil(el.scrollWidth / Math.max(1, el.clientWidth) - 0.05));
    const page = Math.round(el.scrollLeft / Math.max(1, el.clientWidth));
    setEdges({ start: el.scrollLeft <= 2, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 2, page: Math.min(page, pages - 1), pages });
  }, []);

  useEffect(() => {
    measure();
    const el = track.current;
    if (!el) return;
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [measure, load]);

  const reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const go = (dir: number) => {
    const el = track.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth, behavior: reduced ? "auto" : "smooth" });
  };

  return (
    <Card icon={PlayCircle} title={tx("featuredMedia")} action={<HeadLink to="/organizations/media">{tx("viewAllMedia")}</HeadLink>} className="fxh-featured">
      {load.state === "loading" ? (
        <Skeletons n={3} h={190} className="fxh-skels--row" />
      ) : load.state === "error" ? (
        <SectionError onRetry={onRetry} />
      ) : load.data.length === 0 ? (
        <Empty>{tx("noFeatured")}</Empty>
      ) : (
        <div className="fxh-carousel">
          <button type="button" className="fxh-carousel__nav fxh-carousel__nav--prev" aria-label={tx("previous")} disabled={edges.start} onClick={() => go(-1)}>
            <ChevronLeft aria-hidden="true" />
          </button>
          <div
            className="fxh-carousel__track"
            ref={track}
            onScroll={measure}
            tabIndex={0}
            role="region"
            aria-roledescription="carousel"
            aria-label={tx("featuredMedia")}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight") (e.preventDefault(), go(1));
              if (e.key === "ArrowLeft") (e.preventDefault(), go(-1));
            }}
          >
            {load.data.map((m) => (
              <div className="fxh-carousel__slide" key={m.id}>
                <MediaCard m={m} compact />
              </div>
            ))}
          </div>
          <button type="button" className="fxh-carousel__nav fxh-carousel__nav--next" aria-label={tx("next")} disabled={edges.end} onClick={() => go(1)}>
            <ChevronRight aria-hidden="true" />
          </button>
          {edges.pages > 1 && (
            <div className="fxh-dots" aria-hidden="true">
              {Array.from({ length: edges.pages }).map((_, i) => (
                <span key={i} className={i === edges.page ? "is-on" : ""} />
              ))}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

/* ============================================================================
   Latest News & Stories
============================================================================ */

function NewsCard({ load, onRetry }: { load: Load<HomeNews[]>; onRetry: () => void }): React.JSX.Element {
  const { tx } = useOrgHomeText();
  const fmt = useDate();
  const navigate = useNavigate();
  const [saved, setSaved] = useState<Record<string, boolean>>({});
  const [flash, setFlash] = useFlash();
  const [idx, setIdx] = useState(0);

  const items = load.state === "ready" ? load.data : [];
  const a = items[Math.min(idx, Math.max(0, items.length - 1))];

  const save = async (n: HomeNews) => {
    if (!getAuthToken()) {
      navigate(`/login?returnTo=${encodeURIComponent("/organizations")}`);
      return;
    }
    const on = !saved[n.id];
    try {
      const r = await newsApi.bookmark(n.id, on);
      setSaved((s) => ({ ...s, [n.id]: Boolean(r?.on ?? on) }));
    } catch {
      setFlash(tx("sectionError"));
    }
  };

  return (
    <Card icon={Newspaper} title={tx("latestNews")} action={<HeadLink to="/news">{tx("viewAllNews")}</HeadLink>} className="fxh-news">
      {load.state === "loading" ? (
        <Skeletons n={1} h={190} />
      ) : load.state === "error" ? (
        <SectionError onRetry={onRetry} />
      ) : !a ? (
        <Empty>{tx("noNews")}</Empty>
      ) : (
        <>
          <article className="fxh-news__lead">
            <Link to={a.url} className="fxh-news__img" aria-hidden="true" tabIndex={-1}>
              {a.imageUrl ? <img src={a.imageUrl} alt="" loading="lazy" decoding="async" /> : <Newspaper />}
            </Link>
            <div className="fxh-news__body">
              {a.category && <span className="fxh-tag">{a.category.replace(/_/g, " ")}</span>}
              <h3>
                <Link to={a.url}>{a.headline}</Link>
              </h3>
              <p className="fxh-news__meta">
                <span>{a.outlet.name}</span>
                {a.publishedAt && <span>· {fmt(a.publishedAt)}</span>}
                {a.views > 0 && (
                  <span>
                    · {a.views.toLocaleString()} {tx("views")}
                  </span>
                )}
              </p>
              <div className="fxh-news__actions">
                <Link to={a.url} className="fxh-btn fxh-btn--outline fxh-btn--sm">
                  {tx("readArticle")} <ArrowRight aria-hidden="true" />
                </Link>
                <button type="button" className="fxh-icon-btn" aria-pressed={Boolean(saved[a.id])} aria-label={saved[a.id] ? tx("saved") : tx("save")} onClick={() => save(a)}>
                  {saved[a.id] ? <BookmarkCheck aria-hidden="true" /> : <Bookmark aria-hidden="true" />}
                </button>
                <button
                  type="button"
                  className="fxh-icon-btn"
                  aria-label={tx("share")}
                  onClick={async () => (await shareLink(a.url, a.headline)) === "copied" && setFlash(tx("linkCopied"))}
                >
                  <Share2 aria-hidden="true" />
                </button>
                {flash && (
                  <span className="fxh-flash" role="status">
                    {flash}
                  </span>
                )}
              </div>
            </div>
          </article>
          {items.length > 1 && (
            <ul className="fxh-news__more" aria-label={tx("moreStories")}>
              {items.map((n, i) =>
                i === idx ? null : (
                  <li key={n.id}>
                    <button type="button" onClick={() => setIdx(i)} className="fxh-news__pick">
                      <span>{n.headline}</span>
                      <small>
                        {n.outlet.name}
                        {n.publishedAt ? ` · ${fmt(n.publishedAt, { month: "short", day: "numeric" })}` : ""}
                      </small>
                    </button>
                  </li>
                ),
              )}
            </ul>
          )}
        </>
      )}
    </Card>
  );
}

/* ============================================================================
   Find Your People
============================================================================ */

function OrgCard({ o, onFollow }: { o: HomeOrg; onFollow: (o: HomeOrg) => void }): React.JSX.Element {
  const { tx } = useOrgHomeText();
  const cat = categoryInfo(o.type);
  return (
    <article className="fxh-org">
      <OrgLogoBox name={o.name} url={o.logoUrl || null} icon={cat.icon} className="fxh-org__logo" />
      <h3 title={o.name}>{o.name}</h3>
      <small className="fxh-org__type">{typeLabel(o.type) || cat.label}</small>
      {o.location && (o.location.city || o.location.country) && (
        <small className="fxh-org__loc">
          <MapPin aria-hidden="true" /> {[o.location.city, o.location.country].filter(Boolean).join(", ")}
        </small>
      )}
      <div className="fxh-org__btns">
        <Link to={orgUrl(o.id)} className="fxh-btn fxh-btn--outline fxh-btn--xs">
          {tx("view")}
        </Link>
        <button type="button" className={"fxh-btn fxh-btn--xs " + (o.following ? "fxh-btn--soft" : "fxh-btn--outline")} aria-pressed={o.following} onClick={() => onFollow(o)}>
          {o.following ? tx("following") : tx("follow")}
        </button>
      </div>
    </article>
  );
}

function FindPeople({ load, onRetry }: { load: Load<OrgDirectory>; onRetry: () => void }): React.JSX.Element {
  const { tx } = useOrgHomeText();
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [result, setResult] = useState<Load<OrgDirectory>>(load);
  const [msg, setMsg] = useFlash();

  useEffect(() => setResult(load), [load]);

  useEffect(() => {
    const text = q.trim();
    if (!text) {
      setResult(load);
      return;
    }
    const c = new AbortController();
    const t = window.setTimeout(() => {
      setResult({ state: "loading" });
      searchOrgDirectory({ q: text }, c.signal)
        .then((r) => !c.signal.aborted && setResult({ state: "ready", data: r }))
        .catch(() => !c.signal.aborted && setResult({ state: "error" }));
    }, 300);
    return () => {
      window.clearTimeout(t);
      c.abort();
    };
  }, [q, load]);

  const follow = async (o: HomeOrg) => {
    if (!getAuthToken()) {
      setMsg(tx("signInToFollow"));
      navigate(`/login?returnTo=${encodeURIComponent("/organizations")}`);
      return;
    }
    const set = (following: boolean) =>
      setResult((r) => (r.state === "ready" ? { state: "ready", data: { ...r.data, items: r.data.items.map((x) => (x.id === o.id ? { ...x, following } : x)) } } : r));
    set(!o.following);
    try {
      const s = o.following ? await unfollowOrganization(o.id) : await followOrganization(o.id);
      set(Boolean(s.following));
    } catch {
      set(o.following);
      setMsg(tx("sectionError"));
    }
  };

  return (
    <Card
      icon={Users}
      title={tx("findPeople")}
      sub={tx("findPeopleSub")}
      action={<HeadLink to={q.trim() ? `/organizations/discover?search=${encodeURIComponent(q.trim())}` : "/organizations/discover"}>{tx("browseAll")}</HeadLink>}
      className="fxh-people"
    >
      <label className="fxh-search">
        <Search aria-hidden="true" />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tx("searchOrgs")} aria-label={tx("searchOrgs")} maxLength={80} />
      </label>
      {msg && (
        <p className="fxh-flash" role="status">
          {msg}
        </p>
      )}
      {result.state === "loading" ? (
        <Skeletons n={5} h={150} className="fxh-orgs" />
      ) : result.state === "error" ? (
        <SectionError onRetry={onRetry} />
      ) : result.data.items.length === 0 ? (
        <Empty>{tx("noOrgs")}</Empty>
      ) : (
        <div className="fxh-orgs">
          {result.data.items.slice(0, 5).map((o) => (
            <OrgCard key={o.id} o={o} onFollow={follow} />
          ))}
        </div>
      )}
    </Card>
  );
}

/* ============================================================================
   Upcoming Events
============================================================================ */

function eventWhen(e: HomeEvent, locale: string): string {
  if (!e.startDate) return "";
  try {
    const d = new Intl.DateTimeFormat(locale, { weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: e.timeZone || undefined, timeZoneName: "short" });
    return d.format(new Date(e.startDate));
  } catch {
    return new Date(e.startDate).toLocaleString();
  }
}

function Events({ load, onRetry }: { load: Load<HomeEvent[]>; onRetry: () => void }): React.JSX.Element {
  const { tx, locale } = useOrgHomeText();
  return (
    <Card icon={CalendarDays} title={tx("upcomingEvents")} action={<HeadLink to="/events">{tx("viewCalendar")}</HeadLink>} className="fxh-events">
      {load.state === "loading" ? (
        <Skeletons n={3} h={64} />
      ) : load.state === "error" ? (
        <SectionError onRetry={onRetry} />
      ) : load.data.length === 0 ? (
        <Empty>{tx("noEvents")}</Empty>
      ) : (
        <ul className="fxh-evlist">
          {load.data.map((e) => (
            <li key={e.id} className="fxh-ev">
              <Link to={`/events/${encodeURIComponent(e.id)}`} className="fxh-ev__img" tabIndex={-1} aria-hidden="true">
                {e.coverImageUrl ? <img src={assetUrl(e.coverImageUrl) ?? ""} alt="" loading="lazy" decoding="async" /> : <CalendarDays />}
              </Link>
              <div className="fxh-ev__body">
                <Link to={`/events/${encodeURIComponent(e.id)}`} className="fxh-ev__title">
                  {e.title}
                </Link>
                <small>
                  {[e.organization?.name, e.category].filter(Boolean).join(" · ")}
                  {e.registration && ` · ${e.registration === "paid" ? tx("paid") : tx("free")}`}
                </small>
                <small className="fxh-ev__when">
                  <CalendarDays aria-hidden="true" /> {eventWhen(e, locale)}
                </small>
                <small className="fxh-ev__where">
                  {e.isOnline ? <Video aria-hidden="true" /> : <MapPin aria-hidden="true" />} {e.isOnline ? tx("online") : e.location}
                </small>
              </div>
              {e.registration ? (
                <Link to={`/events/${encodeURIComponent(e.id)}/register`} className="fxh-btn fxh-btn--primary fxh-btn--sm">
                  {tx("register")}
                </Link>
              ) : (
                <Link to={`/events/${encodeURIComponent(e.id)}`} className="fxh-btn fxh-btn--outline fxh-btn--sm">
                  {tx("viewEvent")}
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/* ============================================================================
   Community Media & Resources
============================================================================ */

function CommunityMedia({ first, onShare }: { first: Load<MediaPage>; onShare: () => void }): React.JSX.Element {
  const { tx } = useOrgHomeText();
  const [tab, setTab] = useState("for_you");
  const [q, setQ] = useState("");
  const [load, setLoad] = useState<Load<MediaPage>>(first);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (tab === "for_you" && !q.trim() && nonce === 0) {
      setLoad(first);
      return;
    }
    const c = new AbortController();
    const t = window.setTimeout(
      () => {
        setLoad({ state: "loading" });
        getOrgHomeMedia({ filter: tab, q: q.trim() }, c.signal)
          .then((r) => !c.signal.aborted && setLoad({ state: "ready", data: r }))
          .catch(() => !c.signal.aborted && setLoad({ state: "error" }));
      },
      q.trim() ? 300 : 0,
    );
    return () => {
      window.clearTimeout(t);
      c.abort();
    };
  }, [tab, q, first, nonce]);

  const all = `/organizations/media?filter=${encodeURIComponent(tab)}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ""}`;

  return (
    <Card
      icon={PlayCircle}
      title={tx("communityMedia")}
      sub={tx("communityMediaSub")}
      action={
        <button type="button" className="fxh-btn fxh-btn--primary fxh-btn--sm" onClick={onShare}>
          + {tx("shareMedia")}
        </button>
      }
      className="fxh-community"
    >
      <div className="fxh-filters">
        <div className="fxh-tabs" role="tablist" aria-label={tx("communityMedia")}>
          {MEDIA_TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? "is-on" : ""} onClick={() => setTab(t.id)}>
              {tx(t.key)}
            </button>
          ))}
        </div>
        <label className="fxh-search fxh-search--sm">
          <Search aria-hidden="true" />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tx("searchMedia")} aria-label={tx("searchMedia")} maxLength={80} />
        </label>
      </div>
      {load.state === "loading" ? (
        <Skeletons n={4} h={210} className="fxh-mgrid" />
      ) : load.state === "error" ? (
        <SectionError onRetry={() => setNonce((n) => n + 1)} />
      ) : load.data.items.length === 0 ? (
        <Empty>{tx("noMedia")}</Empty>
      ) : (
        <div className="fxh-mgrid">
          {load.data.items.slice(0, 4).map((m) => (
            <MediaCard key={m.id} m={m} />
          ))}
        </div>
      )}
      <div className="fxh-center">
        <Link to={all} className="fxh-btn fxh-btn--outline fxh-btn--sm">
          {tx("exploreAll")} <ArrowRight aria-hidden="true" />
        </Link>
      </div>
    </Card>
  );
}

/* ============================================================================
   Live Now
============================================================================ */

function LiveNow({ items }: { items: HomeLive[] }): React.JSX.Element {
  const { tx } = useOrgHomeText();
  const [first, ...rest] = items;
  return (
    <Card icon={Radio} title={tx("liveNow")} className="fxh-live" id="live-now">
      <Link to={first.url} className="fxh-live__main">
        <span className="fxh-live__img">
          {first.thumbnailUrl ? <img src={assetUrl(first.thumbnailUrl) ?? ""} alt="" loading="lazy" decoding="async" /> : <Radio aria-hidden="true" />}
          <span className="fxh-live__badge">● LIVE</span>
          {first.viewers !== null && (
            <span className="fxh-live__viewers">
              <Eye aria-hidden="true" /> {first.viewers.toLocaleString()} <span className="fxh-sr">{tx("watching")}</span>
            </span>
          )}
        </span>
        <strong>{first.title}</strong>
        {first.organization && <small>{first.organization.name}</small>}
      </Link>
      {rest.map((l) => (
        <Link key={l.id} to={l.url} className="fxh-live__row">
          <span className="fxh-live__dot" aria-hidden="true" />
          <span>
            <strong>{l.title}</strong>
            {l.organization && <small>{l.organization.name}</small>}
          </span>
          <span className="fxh-live__watch">{tx("watchLive")}</span>
        </Link>
      ))}
    </Card>
  );
}

/* ============================================================================
   Page
============================================================================ */

export default function OrganizationsHomePage(): React.JSX.Element {
  useOrgFonts("#ffffff");
  const { tx, cat, language } = useOrgHomeText();
  const fmt = useDate();
  const online = useOnline();
  const [data, setData] = useState<OrgHomeResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [sharing, setSharing] = useState(false);
  const [support, setSupport] = useState<Availability | null>(null);

  useEffect(() => {
    const c = new AbortController();
    setFailed(false);
    getOrgHome(null, c.signal)
      .then((r) => !c.signal.aborted && setData(r))
      .catch(() => !c.signal.aborted && setFailed(true));
    return () => c.abort();
  }, [nonce]);

  useEffect(() => {
    let alive = true;
    ssApi
      .availability()
      .then((a) => alive && setSupport(a))
      .catch(() => alive && setSupport(null));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    document.title = "Fockis Organizations — Create, Manage, and Grow Your Organization";
  }, []);

  const retry = useCallback(() => {
    setData(null);
    setNonce((n) => n + 1);
  }, []);

  const section = useMemo(
    () =>
      function pick<T>(s: SectionResult<T> | undefined): Load<T> {
        if (failed) return { state: "error" };
        return fromSection(s);
      },
    [failed],
  );

  const featured = section(data?.featuredMedia);
  const news = section(data?.news);
  const orgs = section(data?.organizations);
  const events = section(data?.events);
  const media = section(data?.media);
  const live = data?.live.ok ? data.live.data : [];
  const ann = section<HomeAnnouncement[]>(data?.announcements);
  const lang = (["en", "fr", "ht", "es"].includes(language) ? language : "en") as "en" | "fr" | "ht" | "es";

  return (
    <div className="fo fol fxh">
      <OrgPublicHeader />

      {!online && (
        <div className="fxh-offline" role="status">
          <WifiOff aria-hidden="true" /> {tx("offline")}
        </div>
      )}

      {/* ------------------------------------------------ original banner */}
      <section className="fol-hero fxh-hero" aria-labelledby="fol-hero-title">
        <div className="fol-hero__canvas">
          <div className="fol-hero__text">
            <h1 id="fol-hero-title" className="fol-hero__logo">
              <FockisFMark className="fol-hero__f" size="100%" />
              <span className="fol-hero__word">Fockis</span>
              <span className="fol-hero__product">Organizations</span>
            </h1>
            <p className="fol-hero__tagline">
              Create, Manage, and Grow
              <br />
              Your Organization on Fockis.
            </p>
            <BrushUnderline />
          </div>

          <div className="fol-panels">
            <picture>
              <source srcSet={HERO_PANELS_WEBP} type="image/webp" />
              <img className="fol-panels__photo" src={HERO_PANELS} alt="" draggable={false} fetchPriority="high" width={1022} height={680} />
            </picture>
            {PANELS.map((p) => {
              const Icon = byId(p.id).icon;
              return (
                <Link key={p.id} to={discoverLink(p.id)} className="fol-band" style={{ clipPath: p.clip, WebkitClipPath: p.clip }} aria-label={cat(p.id)}>
                  <span className="fol-band__label" style={{ left: `${p.cx}%` }}>
                    <Icon className="fol-band__icon" aria-hidden="true" strokeWidth={1.6} />
                    <span>
                      <TwoLines text={cat(p.id)} />
                    </span>
                  </span>
                </Link>
              );
            })}
          </div>

          <Waves />
        </div>
      </section>

      <main className="fxh-main">
        {/* ------------------------------------ featured media + news */}
        <div className="fxh-wrap fxh-row fxh-row--60-40 fxh-row--lift">
          <FeaturedMedia load={featured} onRetry={retry} />
          <NewsCard load={news} onRetry={retry} />
        </div>

        {/* ------------------------------------------------ categories */}
        <nav className="fxh-wrap" aria-label={tx("categories")}>
          <ul className="fxh-cats">
            {PLATFORM_CATEGORIES.map((c) => (
              <li key={c.id}>
                <Link to={discoverLink(c.id)} className="fxh-cat">
                  <c.icon aria-hidden="true" strokeWidth={1.7} />
                  <span>
                    <TwoLines text={cat(c.id)} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        {/* ---------------------------------------- people + events */}
        <div className="fxh-wrap fxh-row fxh-row--66-34">
          <FindPeople load={orgs} onRetry={retry} />
          <Events load={events} onRetry={retry} />
        </div>

        {/* ---------------------------------------- media + live now */}
        <div className={"fxh-wrap fxh-row" + (live.length ? " fxh-row--66-34" : "")}>
          <CommunityMedia first={media} onShare={() => setSharing(true)} />
          {live.length > 0 && <LiveNow items={live} />}
        </div>

        {/* ------------------------------------------- announcements */}
        <div className="fxh-wrap">
          <Card icon={Megaphone} title={tx("announcements")} sub={tx("announcementsSub")} className="fxh-ann" id="announcements">
            {ann.state === "loading" ? (
              <Skeletons n={2} h={64} className="fxh-annlist" />
            ) : ann.state === "error" ? (
              <SectionError onRetry={retry} />
            ) : ann.data.length === 0 ? (
              <Empty>{tx("noAnnouncements")}</Empty>
            ) : (
              <ul className="fxh-annlist">
                {ann.data.map((a) => (
                  <li key={a.id}>
                    <Link to={a.url} className="fxh-annitem">
                      <OrgLogoBox name={a.organization?.name} url={a.organization?.logoUrl || null} icon={Megaphone} className="fxh-annitem__icon" />
                      <span>
                        <strong>{a.title}</strong>
                        <small>
                          {a.organization?.name}
                          {a.publishedAt ? ` · ${fmt(a.publishedAt)}` : ""}
                        </small>
                        {a.preview && <em>{a.preview}</em>}
                      </span>
                      <span className="fxh-annitem__more">{tx("viewDetails")}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        {/* ----------------------------- everything your organization needs */}
        <section className="fxh-wrap" aria-labelledby="fxh-needs">
          <div className="fxh-needs">
            <header className="fxh-needs__head">
              <ClipboardList className="fxh-needs__icon" aria-hidden="true" />
              <div>
                <h2 id="fxh-needs">{tx("everything")}</h2>
                <p>{tx("everythingSub")}</p>
              </div>
              <Link to="/organizations/new" className="fxh-btn fxh-btn--gold">
                {tx("createYourOrg")} <ArrowRight aria-hidden="true" />
              </Link>
            </header>
            <ul className="fxh-needs__grid">
              {TOOLS.map((t) => (
                <li key={t.key} className="fxh-tool">
                  <t.icon aria-hidden="true" />
                  <span>{t.label[lang]}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* ------------------------------- public presence + why fockis */}
        <div className="fxh-wrap">
          <div className="fxh-presence">
            <div className="fxh-presence__text">
              <h2>{tx("presence")}</h2>
              <p>{tx("presenceText")}</p>
              <div className="fxh-presence__btns">
                <Link to="/organizations/discover" className="fxh-btn fxh-btn--primary fxh-btn--sm">
                  {tx("explorePublic")} <ArrowRight aria-hidden="true" />
                </Link>
                <Link to="/organizations/showcase" className="fxh-btn fxh-btn--outline fxh-btn--sm">
                  {tx("seeModels")}
                </Link>
              </div>
            </div>
            <div className="fxh-browser" aria-hidden="true">
              <div className="fxh-browser__bar">
                <FockisFMark size={14} />
                <b>Your Organization</b>
                <span>yourname.fockis.com</span>
              </div>
              <div className="fxh-browser__hero">
                <strong>Welcome to Your Organization</strong>
                <small>Your mission, in one line.</small>
                <i>Join</i>
              </div>
              <div className="fxh-browser__tiles">
                <span>
                  <CalendarDays /> Events
                </span>
                <span>
                  <Network /> Groups
                </span>
                <span>
                  <ImageIcon /> Media
                </span>
                <span>
                  <Headphones /> Live
                </span>
              </div>
            </div>
            <div className="fxh-why">
              <h2>{tx("whyFockis")}</h2>
              <ul>
                {WHY[lang].map((w) => (
                  <li key={w}>
                    <CircleCheck aria-hidden="true" /> {w}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>

        {/* --------------------------------------------------- support */}
        <section className="fxh-wrap" aria-labelledby="fxh-help">
          <div className="fxh-help">
            <div className="fxh-help__text">
              <LifeBuoy className="fxh-help__icon" aria-hidden="true" />
              <div>
                <h2 id="fxh-help">{tx("helpTitle")}</h2>
                <p>
                  {tx("helpSub")}
                  {support?.enabled && support.label && (
                    <span className={`fxh-support fxh-support--${support.state}`}>
                      <BadgeCheck aria-hidden="true" /> {support.label}
                    </span>
                  )}
                </p>
              </div>
            </div>
            <Link to="/support/help-center" className="fxh-helpbtn">
              <HelpCircle aria-hidden="true" /> {tx("helpCenter")}
            </Link>
            <Link to="/support/request-service" className="fxh-helpbtn">
              <FileText aria-hidden="true" /> {tx("requestService")}
            </Link>
            <Link to="/support/contact" className="fxh-helpbtn">
              <Headphones aria-hidden="true" /> {tx("contactSupport")}
            </Link>
          </div>
        </section>
      </main>

      <OrgPublicFooter />

      {sharing && <ShareMediaDialog onClose={() => setSharing(false)} />}
    </div>
  );
}
