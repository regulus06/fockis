/**
 * SsPageView — renders the official Fockis Services & Support page from its
 * configuration (the published one, or the editor's draft). Every text,
 * image, color, icon and link comes from the configuration; nothing here is
 * HTML from the database. In the editor, clicking a section selects it.
 */

import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ChevronDown, ChevronRight, Headset, Pencil, Search, Settings, ShieldCheck, UserRound, Briefcase } from "lucide-react";

import type { Cfg, SsFaq, SsService } from "../ssApi";
import { FockisMark, SsIcon } from "../ssIcons";
import { AvailabilityStrip } from "./SsBooking";
import "./ssPublic.scss";

export interface ViewProps {
  config: Cfg;
  services: SsService[];
  faqs: SsFaq[];
  canEdit?: boolean;
  signedIn?: boolean;
  /** Editor: highlight + click to select a section. */
  editor?: { selected: string; onSelect: (id: string) => void };
  onSearch?: (q: string) => void;
  /** Sub-pages show only the navigation + footer around their own content. */
  children?: React.ReactNode;
}

function cssVars(a: Cfg): React.CSSProperties {
  return {
    ["--ss-primary" as string]: a.primary,
    ["--ss-primary-dark" as string]: a.primaryDark,
    ["--ss-navy" as string]: a.navy,
    ["--ss-gold" as string]: a.gold,
    ["--ss-bg" as string]: a.pageBg,
    ["--ss-heading" as string]: a.heading,
    ["--ss-text" as string]: a.text,
    ["--ss-border" as string]: a.cardBorder,
    ["--ss-blue-soft" as string]: a.blueSoft,
    ["--ss-gold-soft" as string]: a.goldSoft,
    ["--ss-radius" as string]: `${a.radius}px`,
    ["--ss-max" as string]: `${a.maxWidth}px`,
    ["--ss-gap" as string]: `${a.spacing}px`,
    fontFamily: `${a.font === "system-ui" ? "system-ui" : `"${a.font}"`}, "Segoe UI", system-ui, sans-serif`,
  } as React.CSSProperties;
}

/** Links inside the editor preview do nothing (the click selects the section). */
function Go({ to, className, children, editor, ...rest }: { to: string; className?: string; children: React.ReactNode; editor?: boolean } & Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "href">) {
  if (editor) return <span className={className}>{children}</span>;
  return (
    <Link to={to} className={className} {...rest}>
      {children}
    </Link>
  );
}

export function SsToolbar({ config, editor }: { config: Cfg; editor?: boolean }) {
  return (
    <div className="ss-toolbar" role="region" aria-label="Page editing">
      <div className="ss-wrap ss-toolbar__in">
        <Settings className="ss-toolbar__gear" aria-hidden="true" />
        <b>{config.toolbar?.label}</b>
        <span>{config.toolbar?.text}</span>
        <Go to="/admin/services-support/page-editor" className="ss-toolbar__btn" editor={editor}>
          <Pencil aria-hidden="true" /> Edit This Page
        </Go>
      </div>
    </div>
  );
}

export function SsNav({ config, services, signedIn, editor }: { config: Cfg; services: SsService[]; signedIn?: boolean; editor?: boolean }) {
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  const items = (config.nav?.items ?? []).filter((i: Cfg) => i.visible !== false);
  return (
    <header className="ss-nav">
      <div className="ss-wrap ss-nav__in">
        <Go to="/support" className="ss-brand" editor={editor} aria-label="Fockis Services & Support home">
          <FockisMark size={36} src={config.logoUrl || undefined} />
          <b className="ss-brand__name">Fockis</b>
          <span className="ss-brand__sep" aria-hidden="true" />
          <span className="ss-brand__title">{config.nav?.title}</span>
        </Go>
        <button type="button" className="ss-nav__burger" aria-expanded={menu} aria-label="Menu" onClick={() => setMenu(!menu)}>
          <span />
          <span />
          <span />
        </button>
        <nav className={`ss-nav__links${menu ? " is-open" : ""}`} aria-label="Fockis Services & Support">
          <ul>
            {items.map((i: Cfg) =>
              i.id === "services" ? (
                <li key={i.id} ref={ref} className="ss-nav__dd">
                  <button type="button" aria-expanded={open} aria-haspopup="true" onClick={() => !editor && setOpen(!open)}>
                    {i.label} <ChevronDown aria-hidden="true" />
                  </button>
                  {open && (
                    <div className="ss-nav__menu" role="menu">
                      {services.slice(0, 12).map((s) => (
                        <Link key={s.id} role="menuitem" to={`/support/request-service?service=${s.id}`} onClick={() => setOpen(false)}>
                          <SsIcon name={s.icon} size={16} /> {s.name}
                        </Link>
                      ))}
                      <Link role="menuitem" to={i.to} className="ss-nav__all" onClick={() => setOpen(false)}>
                        All services <ArrowRight aria-hidden="true" />
                      </Link>
                    </div>
                  )}
                </li>
              ) : (
                <li key={i.id}>
                  <Go to={i.to} editor={editor}>
                    {i.label}
                  </Go>
                </li>
              ),
            )}
          </ul>
          {signedIn ? (
            <Go to="/support/my-requests" className="ss-signin" editor={editor}>
              <UserRound aria-hidden="true" /> My Services &amp; Support
            </Go>
          ) : (
            <Go to={`/login?returnTo=${encodeURIComponent("/support")}`} className="ss-signin" editor={editor}>
              <UserRound aria-hidden="true" /> {config.nav?.signIn || "Sign In"}
            </Go>
          )}
        </nav>
      </div>
    </header>
  );
}

function Social({ platform }: { platform: string }) {
  const p: Record<string, React.ReactNode> = {
    facebook: <path d="M14 8h2V5h-2c-2.2 0-4 1.8-4 4v2H8v3h2v6h3v-6h2.2l.5-3H13V9c0-.6.4-1 1-1z" />,
    youtube: <path d="M21 8.2c-.2-1.3-1.2-2.2-2.5-2.3C16.6 5.7 12 5.7 12 5.7s-4.6 0-6.5.2C4.2 6 3.2 6.9 3 8.2 2.8 9.4 2.8 12 2.8 12s0 2.6.2 3.8c.2 1.3 1.2 2.2 2.5 2.3 1.9.2 6.5.2 6.5.2s4.6 0 6.5-.2c1.3-.1 2.3-1 2.5-2.3.2-1.2.2-3.8.2-3.8s0-2.6-.2-3.8zM10.2 14.8V9.2l4.8 2.8-4.8 2.8z" />,
    x: <path d="M17.5 4h2.8l-6.1 7 7.2 9h-5.6l-4.4-5.6L6.3 20H3.5l6.5-7.5L3.1 4h5.7l4 5.2L17.5 4zm-1 14.4h1.6L8 5.5H6.3l10.2 12.9z" />,
    instagram: <path d="M12 7.3A4.7 4.7 0 1 0 12 16.7 4.7 4.7 0 0 0 12 7.3zm0 7.7a3 3 0 1 1 0-6 3 3 0 0 1 0 6zm6-7.9a1.1 1.1 0 1 1-2.2 0 1.1 1.1 0 0 1 2.2 0zM16.5 3h-9A4.5 4.5 0 0 0 3 7.5v9A4.5 4.5 0 0 0 7.5 21h9a4.5 4.5 0 0 0 4.5-4.5v-9A4.5 4.5 0 0 0 16.5 3zm2.8 13.5a2.8 2.8 0 0 1-2.8 2.8h-9a2.8 2.8 0 0 1-2.8-2.8v-9a2.8 2.8 0 0 1 2.8-2.8h9a2.8 2.8 0 0 1 2.8 2.8v9z" />,
    linkedin: <path d="M5 3.5a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM3.3 9h3.4v11H3.3V9zm5.6 0h3.3v1.5c.5-.9 1.6-1.8 3.3-1.8 3.5 0 4.2 2.3 4.2 5.3v6H16.3v-5.3c0-1.3 0-2.9-1.8-2.9s-2 1.4-2 2.8V20H9V9z" />,
    tiktok: <path d="M16.6 3c.3 2.2 1.6 3.6 3.9 3.8v3.1c-1.4.1-2.7-.3-3.9-1v5.9c0 6.3-6.9 8.3-9.6 3.8-1.8-2.9-.7-8 5.2-8.2v3.3c-.4.1-.9.2-1.3.3-1.3.4-2 1.2-1.8 2.7.4 2.8 5.5 3.6 5.1-1.8V3h2.4z" />,
    whatsapp: <path d="M12 3a9 9 0 0 0-7.8 13.4L3 21l4.7-1.2A9 9 0 1 0 12 3zm0 16.4a7.4 7.4 0 0 1-3.8-1l-.3-.2-2.8.7.8-2.7-.2-.3A7.4 7.4 0 1 1 12 19.4zm4.1-5.5c-.2-.1-1.3-.7-1.5-.7-.2-.1-.4-.1-.5.1l-.7.9c-.1.2-.3.2-.5.1-.2-.1-1-.4-1.9-1.2-.7-.6-1.2-1.4-1.3-1.6-.1-.2 0-.4.1-.5l.4-.4.2-.4v-.4l-.7-1.6c-.2-.4-.4-.4-.5-.4h-.4c-.2 0-.4.1-.6.3-.2.2-.8.8-.8 1.9s.8 2.2.9 2.4c.1.2 1.6 2.5 4 3.5 2 .8 2.4.6 2.8.6.4 0 1.3-.5 1.5-1.1.2-.5.2-1 .1-1.1l-.4-.3z" />,
  };
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">
      {p[platform] ?? <circle cx="12" cy="12" r="8" />}
    </svg>
  );
}

export function SsFooter({ config, editor }: { config: Cfg; editor?: boolean }) {
  const f = config.footer ?? {};
  return (
    <footer className="ss-footer">
      <div className="ss-wrap">
        <div className="ss-footer__top">
          <div className="ss-footer__brand">
            <FockisMark size={30} src={config.logoUrl || undefined} />
            <b>Fockis</b>
            <span className="ss-brand__sep" aria-hidden="true" />
            <span>{f.text}</span>
          </div>
          <nav className="ss-footer__links" aria-label="Fockis">
            {(f.links ?? []).map((l: Cfg) => (
              <Go key={l.label + l.to} to={l.to} editor={editor}>
                {l.label}
              </Go>
            ))}
          </nav>
          {(f.social ?? []).length > 0 && (
            <div className="ss-footer__social">
              {(f.social ?? []).map((s: Cfg) =>
                editor ? (
                  <span key={s.url} aria-label={s.platform}>
                    <Social platform={s.platform} />
                  </span>
                ) : (
                  <a key={s.url} href={s.url} target="_blank" rel="noopener noreferrer" aria-label={s.platform}>
                    <Social platform={s.platform} />
                  </a>
                ),
              )}
            </div>
          )}
        </div>
        <p className="ss-footer__copy">
          © {new Date().getFullYear()} {f.company || "Fockis LLC"}. All rights reserved.
        </p>
      </div>
    </footer>
  );
}

function Faq({ faq, open, onToggle }: { faq: SsFaq; open: boolean; onToggle: () => void }) {
  const id = `ss-faq-${faq.id}`;
  return (
    <div className={`ss-faq__item${open ? " is-open" : ""}`}>
      <h3>
        <button type="button" aria-expanded={open} aria-controls={id} onClick={onToggle}>
          <span>{faq.question}</span>
          <ChevronDown aria-hidden="true" />
        </button>
      </h3>
      <div id={id} role="region" hidden={!open} className="ss-faq__answer">
        <p>{faq.answer}</p>
      </div>
    </div>
  );
}

function HeroSearch({ s, onSearch, editor }: { s: Cfg; onSearch?: (q: string) => void; editor?: boolean }) {
  const [q, setQ] = useState("");
  return (
    <form
      className="ss-search"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        if (!editor && q.trim().length >= 2) onSearch?.(q.trim());
      }}
    >
      <Search className="ss-search__icon" aria-hidden="true" />
      <label className="ss-sr" htmlFor="ss-search-input">
        Search Fockis services and support
      </label>
      <input id="ss-search-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={s.searchPlaceholder} readOnly={editor} autoComplete="off" />
      <button type="submit">{s.searchButton || "Search"}</button>
    </form>
  );
}

function Section({ s, props }: { s: Cfg; props: ViewProps }) {
  const ed = Boolean(props.editor);
  const [openFaq, setOpenFaq] = useState<string | null>(null);
  switch (s.type) {
    case "hero":
      return (
        <>
        <section className="ss-hero" style={{ minHeight: s.height, background: `linear-gradient(100deg, ${s.gradientFrom} 0%, ${s.gradientTo} 100%)` }} aria-label="Welcome">
          {s.backgroundUrl && <div className="ss-hero__bg" style={{ backgroundImage: `url("${s.backgroundUrl}")` }} aria-hidden="true" />}
          {s.curves && (
            <svg className="ss-hero__curves" viewBox="0 0 1536 190" preserveAspectRatio="none" aria-hidden="true">
              <path d="M0 120 C 120 150 210 175 300 190 L 0 190 Z" fill="var(--ss-gold)" />
              <path d="M0 95 C 150 135 230 170 270 190 L 300 190 C 210 175 120 150 0 120 Z" fill="#ffffff" opacity="0.35" />
              <path d="M1536 40 C 1440 120 1340 165 1240 190 L 1536 190 Z" fill="var(--ss-primary-dark)" opacity="0.65" />
              <path d="M1536 120 C 1490 160 1450 180 1400 190 L 1536 190 Z" fill="var(--ss-gold)" />
            </svg>
          )}
          <div className={`ss-wrap ss-hero__in ss-hero__in--${s.imagePosition}`}>
            <div className="ss-hero__text">
              <p className="ss-hero__eyebrow">
                <ShieldCheck aria-hidden="true" /> {s.eyebrow}
              </p>
              <h1>{s.heading}</h1>
              {s.description && <p className="ss-hero__desc">{s.description}</p>}
              <HeroSearch s={s} onSearch={props.onSearch} editor={ed} />
            </div>
            {s.imagePosition !== "hidden" && s.imageUrl && <img className="ss-hero__img" src={s.imageUrl} alt={s.imageAlt || ""} loading="eager" />}
          </div>
        </section>
        {/* Live availability from the administrators' settings (hidden while online booking is off). */}
        {!ed && <AvailabilityStrip />}
        </>
      );
    case "primary_cards":
      return (
        <section className="ss-wrap ss-primary" aria-label="Get help">
          {(s.cards ?? [])
            .filter((c: Cfg) => c.visible !== false)
            .map((c: Cfg) => (
              <article key={c.id} className={`ss-pcard ss-pcard--${c.tone}`}>
                <div className="ss-pcard__icon">
                  <SsIcon name={c.icon} size={44} strokeWidth={2.1} />
                </div>
                <div className="ss-pcard__body">
                  <h2>{c.title}</h2>
                  <p>{c.text}</p>
                  <Go to={c.to} className="ss-btn ss-btn--primary" editor={ed}>
                    {c.button} <ArrowRight aria-hidden="true" />
                  </Go>
                </div>
              </article>
            ))}
        </section>
      );
    case "secondary_cards":
      return (
        <section className="ss-wrap ss-secondary" aria-label="More ways to get help">
          {(s.cards ?? [])
            .filter((c: Cfg) => c.visible !== false)
            .map((c: Cfg) => (
              <Go key={c.id} to={c.to} className="ss-scard" editor={ed}>
                <span className="ss-scard__icon">
                  <SsIcon name={c.icon} size={34} strokeWidth={1.8} />
                </span>
                <span className="ss-scard__body">
                  <b>{c.title}</b>
                  <span>{c.text}</span>
                </span>
                <ChevronRight className="ss-scard__arrow" aria-hidden="true" />
              </Go>
            ))}
        </section>
      );
    case "org_banner":
      return (
        <section className="ss-wrap" aria-label="Organization and business support">
          <div className="ss-org" style={{ background: s.background }}>
            <span className="ss-org__icon">
              <SsIcon name={s.icon} size={34} strokeWidth={1.9} />
              <b aria-hidden="true">+</b>
            </span>
            <h2>{s.heading}</h2>
            <span className="ss-org__sep" aria-hidden="true" />
            <p>{s.text}</p>
            <Go to={s.to} className="ss-btn ss-btn--outline" editor={ed}>
              {s.button} <ArrowRight aria-hidden="true" />
            </Go>
          </div>
        </section>
      );
    case "services_faq":
      return (
        <section className="ss-wrap ss-sf">
          <div className="ss-sf__services">
            <h2 className="ss-h2">{s.servicesHeading}</h2>
            <p className="ss-sub">
              <span className="ss-bar" aria-hidden="true" />
              {s.servicesText}
            </p>
            <div className="ss-grid">
              {props.services.map((x) => (
                <Go key={x.id} to={`/support/request-service?service=${x.id}`} className={`ss-svc${x.available ? "" : " is-off"}`} editor={ed} title={x.summary}>
                  <SsIcon name={x.icon} size={30} strokeWidth={1.8} />
                  <b>{x.name}</b>
                </Go>
              ))}
            </div>
          </div>
          <div className="ss-sf__faq">
            <h2 className="ss-h2">{s.faqHeading}</h2>
            <span className="ss-bar ss-bar--block" aria-hidden="true" />
            <div className="ss-faq">
              {props.faqs.map((f) => (
                <Faq key={f.id} faq={f} open={openFaq === f.id} onToggle={() => setOpenFaq(openFaq === f.id ? null : f.id)} />
              ))}
              {!props.faqs.length && <p className="ss-muted">No questions published yet.</p>}
            </div>
          </div>
        </section>
      );
    case "how_it_works":
      return (
        <section className="ss-wrap ss-wrap--wide" aria-label={s.heading}>
          <div className="ss-how" style={{ background: s.background }}>
            <h2 className="ss-h2 ss-how__title">
              {s.heading}
              <span className="ss-bar ss-bar--block" aria-hidden="true" />
            </h2>
            <ol className="ss-how__steps">
              {(s.steps ?? []).map((st: Cfg, i: number) => (
                <li key={st.id}>
                  <span className="ss-how__num">{i + 1}</span>
                  <SsIcon name={st.icon} size={34} className="ss-how__icon" strokeWidth={1.8} />
                  <span className="ss-how__txt">
                    <b>{st.title}</b>
                    <span>{st.text}</span>
                  </span>
                  {i < s.steps.length - 1 && <ArrowRight className="ss-how__arrow" aria-hidden="true" />}
                </li>
              ))}
            </ol>
          </div>
        </section>
      );
    case "cta":
      return (
        <section className="ss-wrap ss-wrap--wide" aria-label={s.heading}>
          <div className="ss-cta" style={{ background: `linear-gradient(100deg, ${s.gradientFrom}, ${s.gradientTo})` }}>
            <svg className="ss-cta__curve" viewBox="0 0 200 80" preserveAspectRatio="none" aria-hidden="true">
              <path d="M200 0 C 180 40 140 70 60 80 L 200 80 Z" fill="var(--ss-gold)" />
            </svg>
            {s.imageUrl && <img className="ss-cta__img" src={s.imageUrl} alt="" loading="lazy" />}
            <div className="ss-cta__text">
              <h2>{s.heading}</h2>
              <p>{s.text}</p>
            </div>
            <div className="ss-cta__btns">
              <Go to={s.primaryTo} className="ss-btn ss-btn--gold" editor={ed}>
                <Briefcase aria-hidden="true" /> {s.primaryButton}
              </Go>
              <Go to={s.secondaryTo} className="ss-btn ss-btn--white" editor={ed}>
                <Headset aria-hidden="true" /> {s.secondaryButton}
              </Go>
            </div>
          </div>
        </section>
      );
    case "text":
      return (
        <section className="ss-wrap" aria-label={s.heading}>
          <div className="ss-textsec" style={{ background: s.background }}>
            {s.heading && <h2 className="ss-h2">{s.heading}</h2>}
            {String(s.body ?? "")
              .split(/\n{2,}/)
              .map((p: string, i: number) => (
                <p key={i}>{p}</p>
              ))}
          </div>
        </section>
      );
  }
  return null;
}

export default function SsPageView(props: ViewProps) {
  const { config } = props;
  const ed = props.editor;
  return (
    <div className="ss" style={cssVars(config.appearance ?? {})}>
      {props.canEdit && <SsToolbar config={config} editor={Boolean(ed)} />}
      <SsNav config={config} services={props.services} signedIn={props.signedIn} editor={Boolean(ed)} />
      {props.children ? (
        <main className="ss-main ss-main--sub">{props.children}</main>
      ) : (
        <main className="ss-main">
          {(config.sections ?? [])
            .filter((s: Cfg) => s.visible !== false || ed)
            .map((s: Cfg) =>
              ed ? (
                <div
                  key={s.id}
                  className={`ss-edit${ed.selected === s.id ? " is-selected" : ""}${s.visible === false ? " is-hidden" : ""}`}
                  onClick={(e) => {
                    e.preventDefault();
                    ed.onSelect(s.id);
                  }}
                  role="button"
                  tabIndex={0}
                  aria-label={`Edit section ${s.type}`}
                  onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && ed.onSelect(s.id)}
                >
                  <Section s={s} props={props} />
                </div>
              ) : (
                <Section key={s.id} s={s} props={props} />
              ),
            )}
        </main>
      )}
      <SsFooter config={config} editor={Boolean(ed)} />
    </div>
  );
}
