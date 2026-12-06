/**
 * ShowcaseParts.tsx — shared pieces of the Showcase & Demo Center: header,
 * category covers, sample artwork, device mockups, simulation notice.
 */

import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import { ChevronDown, Menu, Search, X } from "lucide-react";

import LanguageSelector from "../../../i18n/components/LanguageSelector";
import { getAuthToken } from "../api/organizationApi";
import FockisFMark from "../ui/FockisFMark";
import type { DemoModel } from "./showcaseData";
import { useShowcaseText } from "./showcaseText";

/* ------------------------------------------------------------- photos */

/**
 * Optional category photos: put <slug>.jpg (or .webp) in
 * web/public/organizations/showcase/ and list them in manifest.json
 * ({"church":"church.jpg", ...}). Without a photo the illustrated cover is used.
 */
let manifest: Promise<Record<string, string>> | null = null;
const BASE = (import.meta.env.BASE_URL || "/").replace(/\/?$/, "/");
export function useShowcasePhotos(): Record<string, string> {
  const [photos, setPhotos] = useState<Record<string, string>>({});
  useEffect(() => {
    manifest ??= fetch(`${BASE}organizations/showcase/manifest.json`, { cache: "no-cache" })
      .then((r) => (r.ok ? r.json() : {}))
      .then((j) => (j && typeof j === "object" ? (j as Record<string, string>) : {}))
      .catch(() => ({}));
    let alive = true;
    void manifest.then((p) => alive && setPhotos(p));
    return () => {
      alive = false;
    };
  }, []);
  return photos;
}

export function photoUrl(photos: Record<string, string>, slug: string): string | null {
  const f = photos[slug];
  return f && /^[\w.-]+\.(jpe?g|png|webp|avif)$/i.test(f) ? `${BASE}organizations/showcase/${f}` : null;
}

/* ------------------------------------------------------------- artwork */

/** Illustrated sample image: the model's colors, soft shapes and its icon. No stock photos. */
export function Art({ m, seed = 0, label, className = "" }: { m: DemoModel; seed?: number; label?: string; className?: string }): React.JSX.Element {
  const Icon = m.icon;
  const r = (n: number) => ((seed * 9301 + n * 49297) % 233280) / 233280;
  const hue = `hsl(${Math.round(r(1) * 40 - 20)}deg 0% 100% / .14)`;
  return (
    <div className={`fksc-art ${className}`} style={{ ["--a" as string]: m.color, ["--b" as string]: m.colorDark }} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <svg className="fksc-art__bg" viewBox="0 0 400 225" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <circle cx={60 + r(2) * 280} cy={40 + r(3) * 140} r={60 + r(4) * 70} fill={hue} />
        <circle cx={40 + r(5) * 320} cy={60 + r(6) * 120} r={30 + r(7) * 50} fill="rgba(255,255,255,.08)" />
        <path d={`M0 ${170 + r(8) * 30} C 120 ${140 + r(9) * 40}, 260 ${200 - r(10) * 40}, 400 ${150 + r(11) * 30} L400 225 L0 225 Z`} fill="rgba(0,0,0,.18)" />
        <path d={`M0 ${195 + r(12) * 15} C 150 ${175 + r(13) * 30}, 250 ${215 - r(14) * 20}, 400 ${190 + r(15) * 20} L400 225 L0 225 Z`} fill="rgba(255,255,255,.10)" />
      </svg>
      <Icon className="fksc-art__icon" aria-hidden="true" strokeWidth={1.3} />
    </div>
  );
}

export function Cover({ m, photos }: { m: DemoModel; photos: Record<string, string> }): React.JSX.Element {
  const src = photoUrl(photos, m.slug);
  if (src) return <img className="fksc-cover" src={src} alt="" loading="lazy" decoding="async" />;
  return <Art m={m} seed={m.slug.length * 7} className="fksc-cover" />;
}

/* ------------------------------------------------------------- header */

export function ShowcaseHeader(): React.JSX.Element {
  const { tx } = useShowcaseText();
  const [open, setOpen] = useState(false);
  const signedIn = Boolean(getAuthToken());
  const links = (
    <>
      <NavLink to="/organizations" end>
        {tx("home")}
      </NavLink>
      <NavLink to="/organizations/discover">
        {tx("organizations")} <ChevronDown aria-hidden="true" className="fksc-nav__chev" />
      </NavLink>
      <NavLink to="/organizations/showcase" className={({ isActive }) => (isActive ? "active" : "")} end={false}>
        {tx("showcase")}
      </NavLink>
      <a href="#fksc-explore">{tx("features")}</a>
      <a href="#fksc-cta">{tx("pricing")}</a>
      <NavLink to="/support">{tx("support")}</NavLink>
    </>
  );
  return (
    <header className="fksc-nav">
      <div className="fksc-nav__inner">
        <Link to="/organizations" className="fksc-nav__brand" aria-label="Fockis Organizations">
          <FockisFMark size={30} />
          <span>Fockis</span>
        </Link>
        <nav className="fksc-nav__links" aria-label="Fockis">
          {links}
        </nav>
        <div className="fksc-nav__tools">
          <Link to="/organizations/discover" className="fksc-iconbtn" aria-label={tx("search")}>
            <Search aria-hidden="true" />
          </Link>
          <span className="fksc-nav__lang">
            <LanguageSelector />
          </span>
          {!signedIn && (
            <Link to={`/login?returnTo=${encodeURIComponent("/organizations/showcase")}`} className="fksc-btn fksc-btn--ghost fksc-btn--sm fksc-nav__wide">
              {tx("signIn")}
            </Link>
          )}
          <Link to="/organizations/new" className="fksc-btn fksc-btn--gold fksc-btn--sm fksc-nav__wide">
            {tx("createOrg")}
          </Link>
          <button type="button" className="fksc-iconbtn fksc-nav__toggle" aria-expanded={open} aria-label={tx("menu")} onClick={() => setOpen((v) => !v)}>
            {open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
          </button>
        </div>
      </div>
      {open && (
        <div className="fksc-drawer" onClick={(e) => (e.target as HTMLElement).closest("a") && setOpen(false)}>
          {links}
          <div className="fksc-drawer__lang">
            <LanguageSelector />
          </div>
          {!signedIn && (
            <Link to={`/login?returnTo=${encodeURIComponent("/organizations/showcase")}`} className="fksc-btn fksc-btn--ghost">
              {tx("signIn")}
            </Link>
          )}
          <Link to="/organizations/new" className="fksc-btn fksc-btn--gold">
            {tx("createOrg")}
          </Link>
        </div>
      )}
    </header>
  );
}

/* ------------------------------------------------------------- devices */

/** Small, static rendering of a demo site homepage for the device mockups. */
export function MiniSite({ m, compact = false }: { m: DemoModel; compact?: boolean }): React.JSX.Element {
  return (
    <div className="fksc-mini" style={{ ["--a" as string]: m.color, ["--b" as string]: m.colorDark }}>
      <div className="fksc-mini__bar">
        <FockisFMark size={compact ? 8 : 11} />
        <b>{m.org.name}</b>
        {!compact && (
          <span>
            {m.pages.slice(0, 5).map((p) => (
              <i key={p}>{p}</i>
            ))}
          </span>
        )}
      </div>
      <div className="fksc-mini__hero">
        <Art m={m} seed={3} />
        <strong>{compact ? m.org.name : "Create, Manage and Grow Your Organization Online"}</strong>
      </div>
      <div className="fksc-mini__tiles">
        {(compact ? ["Events", "Media", "Give"] : ["Website", "Members", "Events", "Payments", "Analytics"]).map((t) => (
          <span key={t}>
            <m.icon aria-hidden="true" />
            {t}
          </span>
        ))}
      </div>
    </div>
  );
}

export function Devices({ a, b, c }: { a: DemoModel; b: DemoModel; c: DemoModel }): React.JSX.Element {
  return (
    <div className="fksc-devices" aria-hidden="true">
      <div className="fksc-laptop">
        <div className="fksc-laptop__screen">
          <MiniSite m={a} />
        </div>
        <div className="fksc-laptop__base" />
      </div>
      <div className="fksc-tablet">
        <MiniSite m={b} compact />
      </div>
      <div className="fksc-phone">
        <MiniSite m={c} compact />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------- dialogs */

export function Modal({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }): React.JSX.Element {
  const { tx } = useShowcaseText();
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", esc);
      document.body.style.overflow = prev;
    };
  }, [onClose]);
  return (
    <div className="fksc-modal" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={"fksc-modal__box" + (wide ? " fksc-modal__box--wide" : "")} role="dialog" aria-modal="true" aria-label={title}>
        <header className="fksc-modal__head">
          <h2>{title}</h2>
          <button type="button" className="fksc-iconbtn" aria-label={tx("close")} onClick={onClose}>
            <X aria-hidden="true" />
          </button>
        </header>
        <div className="fksc-modal__body">{children}</div>
      </div>
    </div>
  );
}

/** Sets title, description, canonical, Open Graph and robots for a showcase page; restores them on leave. */
export function useShowcaseSeo(opts: { title: string; description: string; path: string; index: boolean }) {
  useEffect(() => {
    const prevTitle = document.title;
    document.title = opts.title;
    const made: Element[] = [];
    const set = (sel: string, make: () => HTMLElement, attr: string, value: string) => {
      let el = document.head.querySelector(sel) as HTMLElement | null;
      const old = el?.getAttribute(attr) ?? null;
      if (!el) {
        el = make();
        document.head.appendChild(el);
        made.push(el);
      }
      el.setAttribute(attr, value);
      return () => (old === null ? undefined : el!.setAttribute(attr, old));
    };
    const meta = (key: string, name: string) => () => {
      const m = document.createElement("meta");
      m.setAttribute(key, name);
      return m;
    };
    const url = `${window.location.origin}${opts.path}`;
    const undo = [
      set('meta[name="description"]', meta("name", "description"), "content", opts.description),
      set('meta[name="robots"]', meta("name", "robots"), "content", opts.index ? "index,follow" : "noindex,nofollow"),
      set('meta[property="og:title"]', meta("property", "og:title"), "content", opts.title),
      set('meta[property="og:description"]', meta("property", "og:description"), "content", opts.description),
      set('meta[property="og:url"]', meta("property", "og:url"), "content", url),
      set('meta[property="og:image"]', meta("property", "og:image"), "content", `${window.location.origin}${BASE}organizations/hero-panels.jpg`),
      set('link[rel="canonical"]', () => Object.assign(document.createElement("link"), { rel: "canonical" }), "href", url),
    ];
    return () => {
      document.title = prevTitle;
      undo.forEach((f) => f?.());
      made.forEach((e) => e.remove());
    };
  }, [opts.title, opts.description, opts.path, opts.index]);
}
