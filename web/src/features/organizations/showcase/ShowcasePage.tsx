/**
 * ShowcasePage.tsx
 *   /organizations/showcase            Showcase & Demo Center (landing)
 *   /organizations/showcase/:slug      category details
 *
 * Presentation pages for the 13 website models. Opening a model loads only
 * that demo (DemoCenter is code-split in App.tsx).
 */

import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowRight, Check, ChevronLeft, ChevronRight, Clock, FileText, Layers, LayoutDashboard, Maximize, MonitorPlay, Play, Plus, CalendarCheck, RotateCcw, Users, Globe, X } from "lucide-react";

import { useOrgFonts } from "../ui/orgUi";
import { DEMO_MODELS, SHARED_FEATURES, demoPageKey, modelBySlug, type DemoModel } from "./showcaseData";
import { Cover, Devices, MiniSite, Modal, ShowcaseHeader, photoUrl, useShowcasePhotos, useShowcaseSeo } from "./ShowcaseParts";
import DemoRequestDialog from "./DemoRequestDialog";
import { useShowcaseText } from "./showcaseText";
import { useOrgHomeText } from "../home/orgHomeText";
import { OrgPublicFooter } from "../home/OrgPublicChrome";
import "../ui/fockisOrgTheme.scss";
import "../styles/OrganizationsCommunityHome.scss";
import "./showcase.scss";

const demoUrl = (slug: string, view?: string) => `/organizations/demo/${slug}${view ? `?view=${view}` : ""}`;
/** Optional overview video, set in the hosting environment (mp4/webm URL or a YouTube link). */
const OVERVIEW = String(import.meta.env.VITE_SHOWCASE_OVERVIEW_URL ?? "").trim();

function youtubeEmbed(url: string): string | null {
  const m = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([\w-]{11})/);
  return m ? `https://www.youtube-nocookie.com/embed/${m[1]}?rel=0` : null;
}

/* ============================================================================
   Guided tour
============================================================================ */

function Tour({ onClose }: { onClose: () => void }): React.JSX.Element {
  const { tx, tour } = useShowcaseText();
  const { cat } = useOrgHomeText();
  const [slug, setSlug] = useState<string>("church");
  const [i, setI] = useState(0);
  const m = modelBySlug(slug) as DemoModel;
  const [title, text] = tour[i];
  const view = [null, null, "create", "create", "site", "create", "admin", "portal", "site", "features", "admin", "features", null][i];

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === "SELECT") return;
      if (e.key === "ArrowRight") setI((x) => Math.min(tour.length - 1, x + 1));
      if (e.key === "ArrowLeft") setI((x) => Math.max(0, x - 1));
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [tour.length]);

  const full = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      /* not allowed */
    }
  };

  return (
    <Modal title={tx("tourTitle")} onClose={onClose} wide>
      <div className="fksc-tour">
        <label className="fksc-tour__pick">
          <span>{tx("tourPick")}</span>
          <select value={slug} onChange={(e) => setSlug(e.target.value)}>
            {DEMO_MODELS.map((x) => (
              <option key={x.slug} value={x.slug}>
                {cat(x.category)}
              </option>
            ))}
          </select>
        </label>
        <div className="fksc-tour__progress" role="progressbar" aria-valuemin={1} aria-valuemax={tour.length} aria-valuenow={i + 1} aria-label={tx("stepOf", { n: i + 1, t: tour.length })}>
          {tour.map((_, n) => (
            <button key={n} type="button" className={n <= i ? "is-on" : ""} aria-label={`${n + 1}`} onClick={() => setI(n)} />
          ))}
        </div>
        <div className="fksc-tour__slide">
          <div>
            <small>{tx("stepOf", { n: i + 1, t: tour.length })}</small>
            <h3>{title}</h3>
            <p>{text}</p>
            {i === 1 ? (
              <ul className="fksc-tour__cats">
                {DEMO_MODELS.map((x) => (
                  <li key={x.slug}>
                    <x.icon aria-hidden="true" /> {cat(x.category)}
                  </li>
                ))}
              </ul>
            ) : i === 3 ? (
              <ul className="fksc-tour__list">
                {m.create.flatMap((s) => s.fields).slice(0, 6).map((f) => (
                  <li key={f.key}>
                    <Check aria-hidden="true" /> {f.label}
                  </li>
                ))}
              </ul>
            ) : i === 6 ? (
              <ul className="fksc-tour__list">
                {m.admin.modules.slice(0, 7).map((x) => (
                  <li key={x}>
                    <Check aria-hidden="true" /> {x}
                  </li>
                ))}
              </ul>
            ) : null}
            {view && (
              <Link to={demoUrl(m.slug, view === "site" ? undefined : view)} className="fksc-btn fksc-btn--primary fksc-btn--sm">
                {tx("openDemo")} <ArrowRight aria-hidden="true" />
              </Link>
            )}
            {i === tour.length - 1 && (
              <div className="fksc-row">
                <Link to="/organizations/new" className="fksc-btn fksc-btn--gold">
                  {tx("createMine")}
                </Link>
              </div>
            )}
          </div>
          <div className="fksc-tour__visual">
            <MiniSite m={m} />
          </div>
        </div>
        <div className="fksc-tour__nav">
          <button type="button" className="fksc-btn fksc-btn--ghost fksc-btn--sm" onClick={() => setI(0)}>
            <RotateCcw aria-hidden="true" /> {tx("restart")}
          </button>
          <button type="button" className="fksc-btn fksc-btn--ghost fksc-btn--sm" onClick={full}>
            <Maximize aria-hidden="true" /> {tx("fullscreen")}
          </button>
          <span className="fksc-grow" />
          <button type="button" className="fksc-btn fksc-btn--ghost fksc-btn--sm" onClick={onClose}>
            {i < tour.length - 1 ? tx("skip") : tx("exitTour")}
          </button>
          <button type="button" className="fksc-btn fksc-btn--ghost fksc-btn--sm" disabled={i === 0} onClick={() => setI(i - 1)}>
            <ChevronLeft aria-hidden="true" /> {tx("previous")}
          </button>
          {i < tour.length - 1 ? (
            <button type="button" className="fksc-btn fksc-btn--primary fksc-btn--sm" onClick={() => setI(i + 1)}>
              {tx("next")} <ChevronRight aria-hidden="true" />
            </button>
          ) : (
            <button type="button" className="fksc-btn fksc-btn--primary fksc-btn--sm" onClick={onClose}>
              <X aria-hidden="true" /> {tx("exitTour")}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}

function Overview({ onClose, onTour }: { onClose: () => void; onTour: () => void }): React.JSX.Element {
  const { tx } = useShowcaseText();
  const yt = OVERVIEW ? youtubeEmbed(OVERVIEW) : null;
  const safeVideo = OVERVIEW && !yt && /^https:\/\/.+\.(mp4|webm)(\?.*)?$/i.test(OVERVIEW) ? OVERVIEW : null;
  return (
    <Modal title={tx("watchOverview")} onClose={onClose} wide>
      {yt ? (
        <div className="fksc-video">
          <iframe src={yt} title={tx("watchOverview")} allow="encrypted-media; fullscreen; picture-in-picture" allowFullScreen />
        </div>
      ) : safeVideo ? (
        <video className="fksc-video" src={safeVideo} controls playsInline preload="metadata" />
      ) : (
        <div className="fksc-nooverview">
          <MonitorPlay aria-hidden="true" />
          <p>{tx("overviewMissing")}</p>
          <button type="button" className="fksc-btn fksc-btn--gold" onClick={onTour}>
            <Play aria-hidden="true" /> {tx("startTour")}
          </button>
        </div>
      )}
    </Modal>
  );
}

/* ============================================================================
   Landing
============================================================================ */

export function ShowcasePage(): React.JSX.Element {
  useOrgFonts("#ffffff");
  const { tx, desc } = useShowcaseText();
  const { cat } = useOrgHomeText();
  const photos = useShowcasePhotos();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const dialog = params.get("open");
  const open = (d: string | null) => {
    const n = new URLSearchParams(params);
    if (d) n.set("open", d);
    else n.delete("open");
    setParams(n, { replace: true });
  };

  useShowcaseSeo({ title: tx("title"), description: tx("metaDescription"), path: "/organizations/showcase", index: true });

  const ex: { icon: typeof Globe; t: "exWebsite" | "exCreate" | "exAdmin" | "exPortal" | "exFeatures"; s: "exWebsiteText" | "exCreateText" | "exAdminText" | "exPortalText" | "exFeaturesText"; view?: string }[] = [
    { icon: Globe, t: "exWebsite", s: "exWebsiteText" },
    { icon: FileText, t: "exCreate", s: "exCreateText", view: "create" },
    { icon: LayoutDashboard, t: "exAdmin", s: "exAdminText", view: "admin" },
    { icon: Users, t: "exPortal", s: "exPortalText", view: "portal" },
    { icon: Layers, t: "exFeatures", s: "exFeaturesText", view: "features" },
  ];

  return (
    <div className="fo fksc">
      <ShowcaseHeader />
      <section className="fksc-hero" aria-labelledby="fksc-title">
        <div className="fksc-wrap fksc-hero__grid">
          <div className="fksc-hero__text">
            <small className="fksc-eyebrow">{tx("eyebrow")}</small>
            <h1 id="fksc-title">{tx("heroTitle")}</h1>
            <h2>{tx("heroSub")}</h2>
            <p>{tx("heroText")}</p>
            <div className="fksc-row">
              <button type="button" className="fksc-btn fksc-btn--gold fksc-btn--lg" onClick={() => open("tour")}>
                <Play aria-hidden="true" className="fksc-fill" /> {tx("startTour")}
              </button>
              <button type="button" className="fksc-btn fksc-btn--outline-light fksc-btn--lg" onClick={() => open("overview")}>
                <MonitorPlay aria-hidden="true" /> {tx("watchOverview")}
              </button>
            </div>
          </div>
          {photoUrl(photos, "hero") ? (
            <img className="fksc-hero__photo" src={photoUrl(photos, "hero") as string} alt="Fockis organization website on laptop, tablet and phone" />
          ) : (
            <Devices a={DEMO_MODELS[12]} b={DEMO_MODELS[11]} c={DEMO_MODELS[0]} />
          )}
        </div>
        <svg className="fksc-hero__swoosh" viewBox="0 0 1440 90" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 70 C 380 20, 900 100, 1440 30 L1440 90 L0 90 Z" fill="#f4f7fb" />
          <path d="M0 64 C 380 14, 900 94, 1440 24" fill="none" stroke="#ffcc22" strokeWidth="5" />
        </svg>
      </section>

      <main className="fksc-main">
        <section className="fksc-wrap" aria-labelledby="fksc-gallery">
          <header className="fksc-sechead">
            <h2 id="fksc-gallery">
              <span aria-hidden="true" /> {tx("galleryTitle")} <span aria-hidden="true" />
            </h2>
            <p>{tx("gallerySub")}</p>
          </header>
          <div className="fksc-grid">
            {DEMO_MODELS.map((m) => (
              <article key={m.slug} className="fksc-card">
                <Link to={demoUrl(m.slug)} className="fksc-card__img" tabIndex={-1} aria-hidden="true">
                  <Cover m={m} photos={photos} />
                </Link>
                <div className="fksc-card__body">
                  <m.icon className="fksc-card__icon" aria-hidden="true" strokeWidth={1.6} />
                  <div>
                    <h3>{cat(m.category)}</h3>
                    <p>{desc(m.slug)}</p>
                  </div>
                </div>
                <div className="fksc-card__btns">
                  <Link to={demoUrl(m.slug)} className="fksc-btn fksc-btn--primary fksc-btn--sm">
                    {tx("viewDemo")} <ChevronRight aria-hidden="true" />
                  </Link>
                  <Link to={`/organizations/showcase/${m.slug}`} className="fksc-btn fksc-btn--ghost fksc-btn--sm">
                    {tx("viewDetails")}
                  </Link>
                </div>
              </article>
            ))}
            <section className="fksc-explore" id="fksc-explore" aria-labelledby="fksc-explore-h">
              <h2 id="fksc-explore-h">{tx("exploreTitle")}</h2>
              <div className="fksc-explore__grid">
                {ex.map((x) => (
                  <button key={x.t} type="button" className="fksc-explore__item" onClick={() => navigate(demoUrl("church", x.view))}>
                    <x.icon aria-hidden="true" strokeWidth={1.6} />
                    <strong>{tx(x.t)}</strong>
                    <span>{tx(x.s)}</span>
                  </button>
                ))}
              </div>
            </section>
          </div>
        </section>

        <section className="fksc-wrap" id="fksc-cta" aria-labelledby="fksc-cta-h">
          <div className="fksc-cta">
            <h2 id="fksc-cta-h">{tx("ctaTitle")}</h2>
            <p>{tx("ctaText")}</p>
            <div className="fksc-row">
              <Link to="/organizations/new" className="fksc-btn fksc-btn--gold fksc-btn--lg">
                <Plus aria-hidden="true" /> {tx("createMine")}
              </Link>
              <button type="button" className="fksc-btn fksc-btn--outline-light fksc-btn--lg" onClick={() => open("request")}>
                <CalendarCheck aria-hidden="true" /> {tx("requestDemo")}
              </button>
            </div>
          </div>
        </section>
      </main>

      <OrgPublicFooter />

      {dialog === "tour" && <Tour onClose={() => open(null)} />}
      {dialog === "overview" && <Overview onClose={() => open(null)} onTour={() => open("tour")} />}
      {dialog === "request" && <DemoRequestDialog onClose={() => open(null)} />}
    </div>
  );
}

/* ============================================================================
   Details
============================================================================ */

export function ShowcaseDetailsPage(): React.JSX.Element {
  useOrgFonts("#ffffff");
  const { slug } = useParams();
  const m = modelBySlug(slug);
  const { tx, desc } = useShowcaseText();
  const { cat } = useOrgHomeText();
  const photos = useShowcasePhotos();
  const [params, setParams] = useSearchParams();
  const dialog = params.get("open");
  const open = (d: string | null) => {
    const n = new URLSearchParams(params);
    if (d) n.set("open", d);
    else n.delete("open");
    setParams(n, { replace: true });
  };
  useShowcaseSeo({ title: m ? `${cat(m.category)} — ${tx("title")}` : tx("title"), description: m ? desc(m.slug) : tx("metaDescription"), path: `/organizations/showcase/${slug ?? ""}`, index: true });
  if (!m) return <Navigate to="/organizations/showcase" replace />;
  const i = DEMO_MODELS.indexOf(m);
  const prev = DEMO_MODELS[(i + 12) % 13];
  const next = DEMO_MODELS[(i + 1) % 13];

  return (
    <div className="fo fksc">
      <ShowcaseHeader />
      <section className="fksc-dhero">
        <div className="fksc-wrap fksc-dhero__grid">
          <div>
            <Link to="/organizations/showcase" className="fksc-back">
              <ChevronLeft aria-hidden="true" /> {tx("showcase")}
            </Link>
            <h1>
              <m.icon aria-hidden="true" /> {cat(m.category)}
            </h1>
            <p>{desc(m.slug)}</p>
            <p className="fksc-dhero__layout">
              {tx("layout")}: <b>{m.layoutName}</b>
            </p>
            <div className="fksc-row">
              <Link to={demoUrl(m.slug)} className="fksc-btn fksc-btn--gold">
                {tx("viewDemo")} <ChevronRight aria-hidden="true" />
              </Link>
              <button type="button" className="fksc-btn fksc-btn--outline-light" onClick={() => open("tour")}>
                <Play aria-hidden="true" /> {tx("startTour")}
              </button>
            </div>
          </div>
          <div className="fksc-dhero__img">
            <Cover m={m} photos={photos} />
          </div>
        </div>
      </section>

      <main className="fksc-main fksc-wrap fksc-details">
        <section className="fksc-dcard">
          <h2>{tx("supportedTypes")}</h2>
          <div className="fksc-tags">
            {m.types.map((t) => (
              <span key={t}>{t}</span>
            ))}
          </div>
          <h2>{tx("publicPages")}</h2>
          <div className="fksc-tags">
            {m.pages.map((p) => (
              <Link key={p} to={`${demoUrl(m.slug)}${demoPageKey(m, p) ? `?page=${encodeURIComponent(demoPageKey(m, p) as string)}` : ""}`}>
                {p}
              </Link>
            ))}
          </div>
        </section>

        <section className="fksc-dcard fksc-dcard--previews">
          <div>
            <small>{tx("desktop")}</small>
            <div className="fksc-pv fksc-pv--desktop">
              <MiniSite m={m} />
            </div>
          </div>
          <div>
            <small>{tx("tablet")}</small>
            <div className="fksc-pv fksc-pv--tablet">
              <MiniSite m={m} compact />
            </div>
          </div>
          <div>
            <small>{tx("mobile")}</small>
            <div className="fksc-pv fksc-pv--mobile">
              <MiniSite m={m} compact />
            </div>
          </div>
        </section>

        <div className="fksc-dcols">
          <section className="fksc-dcard">
            <h2>{tx("creationForm")}</h2>
            <ul className="fksc-ticks">
              {m.create.flatMap((s) => s.fields).slice(0, 8).map((f) => (
                <li key={f.key}>
                  <Check aria-hidden="true" /> {f.label}
                </li>
              ))}
            </ul>
            <Link to={demoUrl(m.slug, "create")} className="fksc-link">
              {tx("creationForm")} <ArrowRight aria-hidden="true" />
            </Link>
          </section>
          <section className="fksc-dcard">
            <h2>{tx("adminFeatures")}</h2>
            <ul className="fksc-ticks">
              {m.admin.modules.map((x) => (
                <li key={x}>
                  <Check aria-hidden="true" /> {x}
                </li>
              ))}
            </ul>
            <Link to={demoUrl(m.slug, "admin")} className="fksc-link">
              {tx("adminDashboard")} <ArrowRight aria-hidden="true" />
            </Link>
          </section>
          <section className="fksc-dcard">
            <h2>
              {tx("portalFeatures")}: {m.portalName}
            </h2>
            <ul className="fksc-ticks">
              {m.portal.cards.map((c) => (
                <li key={c.title}>
                  <Check aria-hidden="true" /> {c.title}
                </li>
              ))}
            </ul>
            <Link to={demoUrl(m.slug, "portal")} className="fksc-link">
              {m.portalName} <ArrowRight aria-hidden="true" />
            </Link>
          </section>
        </div>

        <div className="fksc-dcols fksc-dcols--2">
          <section className="fksc-dcard">
            <h2>{tx("benefits")}</h2>
            <ul className="fksc-ticks">
              {m.features.available.map((x) => (
                <li key={x}>
                  <Check aria-hidden="true" /> {x}
                </li>
              ))}
            </ul>
            {m.features.planned.length > 0 && (
              <>
                <h3>{tx("planned")}</h3>
                <ul className="fksc-ticks fksc-ticks--planned">
                  {m.features.planned.map((x) => (
                    <li key={x}>
                      <Clock aria-hidden="true" /> {x}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
          <section className="fksc-dcard">
            <h2>{tx("shared")}</h2>
            <ul className="fksc-ticks fksc-ticks--cols">
              {SHARED_FEATURES.map((x) => (
                <li key={x}>
                  <Check aria-hidden="true" /> {x}
                </li>
              ))}
            </ul>
          </section>
        </div>

        <section className="fksc-cta fksc-cta--slim">
          <h2>{tx("ctaTitle")}</h2>
          <div className="fksc-row">
            <Link to={demoUrl(m.slug)} className="fksc-btn fksc-btn--light">
              {tx("viewDemo")}
            </Link>
            <Link to="/organizations/new" className="fksc-btn fksc-btn--gold">
              {tx("createOrg")}
            </Link>
            <button type="button" className="fksc-btn fksc-btn--outline-light" onClick={() => open("request")}>
              {tx("requestDemo")}
            </button>
          </div>
        </section>

        <nav className="fksc-pager" aria-label={tx("category")}>
          <Link to={`/organizations/showcase/${prev.slug}`}>
            <ChevronLeft aria-hidden="true" /> {cat(prev.category)}
          </Link>
          <Link to={`/organizations/showcase/${next.slug}`}>
            {cat(next.category)} <ChevronRight aria-hidden="true" />
          </Link>
        </nav>
      </main>
      <OrgPublicFooter />
      {dialog === "tour" && <Tour onClose={() => open(null)} />}
      {dialog === "request" && <DemoRequestDialog category={m.category} onClose={() => open(null)} />}
    </div>
  );
}
