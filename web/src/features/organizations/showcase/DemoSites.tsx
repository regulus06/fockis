/**
 * DemoSites.tsx — the Faith & Religion demonstration website (fictional
 * church). Real faith organizations use ChurchWebsiteTemplate; the 12 other
 * categories are demonstrated with the real CategoryWebsite (DemoReal.tsx).
 * Nothing here calls the Fockis API; forms only show a simulated confirmation.
 */

import { useMemo, useState, type ReactNode } from "react";
import {
  ArrowRight,
  Clock,
  Heart,
  Play,
  ShieldCheck,
} from "lucide-react";

import type { DemoModel } from "./showcaseData";
import { Art } from "./ShowcaseParts";
import { useShowcaseText } from "./showcaseText";

export interface DemoCtx {
  m: DemoModel;
  page: string;
  go: (page: string) => void;
  /** Shows the "simulated, nothing was sent" confirmation. */
  simulate: (what: string) => void;
}

/* ============================================================================
   Kit
============================================================================ */

function Sec({ id, title, sub, children, tone = "", action }: { id?: string; title?: string; sub?: string; children: ReactNode; tone?: string; action?: ReactNode }) {
  return (
    <section className={`fkds-sec ${tone ? `fkds-sec--${tone}` : ""}`} id={id}>
      <div className="fkds-wrap">
        {(title || action) && (
          <header className="fkds-sec__head">
            <div>
              {title && <h2>{title}</h2>}
              {sub && <p>{sub}</p>}
            </div>
            {action}
          </header>
        )}
        {children}
      </div>
    </section>
  );
}

function Cards({ m, items, cols = 3, art = true, onAction, action }: { m: DemoModel; items: { title: string; text: string; meta?: string }[]; cols?: number; art?: boolean; onAction?: (t: string) => void; action?: string }) {
  return (
    <div className={`fkds-cards fkds-cards--${cols}`}>
      {items.map((c, i) => (
        <article key={c.title} className="fkds-card">
          {art && <Art m={m} seed={i + 11} className="fkds-card__art" />}
          <div className="fkds-card__body">
            {c.meta && <small>{c.meta}</small>}
            <h3>{c.title}</h3>
            <p>{c.text}</p>
            {action && onAction && (
              <button type="button" className="fkds-link" onClick={() => onAction(c.title)}>
                {action} <ArrowRight aria-hidden="true" />
              </button>
            )}
          </div>
        </article>
      ))}
    </div>
  );
}

function Stats({ items, light = false }: { items: [string, string][]; light?: boolean }) {
  return (
    <div className={"fkds-stats" + (light ? " fkds-stats--light" : "")}>
      {items.map(([v, l]) => (
        <div key={l}>
          <strong>{v}</strong>
          <span>{l}</span>
        </div>
      ))}
    </div>
  );
}

function Rows({ rows, head }: { rows: string[][]; head?: string[] }) {
  return (
    <div className="fkds-table">
      <table>
        {head && (
          <thead>
            <tr>
              {head.map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SimForm({ ctx, title, fields, submit, note }: { ctx: DemoCtx; title: string; fields: { label: string; type?: string; options?: string[] }[]; submit: string; note?: string }) {
  const [vals, setVals] = useState<Record<string, string>>({});
  return (
    <form
      className="fkds-form"
      onSubmit={(e) => {
        e.preventDefault();
        ctx.simulate(title);
        setVals({});
      }}
    >
      <h3>{title}</h3>
      <div className="fkds-form__grid">
        {fields.map((f) => (
          <label key={f.label} className={f.type === "textarea" ? "fkds-form__wide" : ""}>
            <span>{f.label}</span>
            {f.type === "textarea" ? (
              <textarea rows={3} value={vals[f.label] ?? ""} onChange={(e) => setVals({ ...vals, [f.label]: e.target.value })} />
            ) : f.options ? (
              <select value={vals[f.label] ?? ""} onChange={(e) => setVals({ ...vals, [f.label]: e.target.value })}>
                <option value="">—</option>
                {f.options.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            ) : (
              <input type={f.type ?? "text"} value={vals[f.label] ?? ""} onChange={(e) => setVals({ ...vals, [f.label]: e.target.value })} />
            )}
          </label>
        ))}
      </div>
      <button type="submit" className="fkds-btn">
        {submit}
      </button>
      <small className="fkds-form__note">{note ?? "Demo form — nothing is sent."}</small>
    </form>
  );
}



function SiteHeader({ ctx, variant }: { ctx: DemoCtx; variant: string }) {
  const { m, page, go } = ctx;
  const [open, setOpen] = useState(false);
  return (
    <header className={`fkds-head fkds-head--${variant}`}>
      <div className="fkds-wrap fkds-head__inner">
        <button type="button" className="fkds-brand" onClick={() => go("Home")}>
          <span className="fkds-logo">{m.org.initials}</span>
          <span>
            <strong>{m.org.name}</strong>
            <small>{m.org.city}</small>
          </span>
        </button>
        <button type="button" className="fkds-head__toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          ☰
        </button>
        <nav className={"fkds-head__nav" + (open ? " is-open" : "")} aria-label={`${m.org.name} (demo)`}>
          {m.pages.map((p) => (
            <button key={p} type="button" className={p === page ? "is-on" : ""} onClick={() => (go(p), setOpen(false))}>
              {p}
            </button>
          ))}
        </nav>
      </div>
    </header>
  );
}

function SiteFooter({ m }: { m: DemoModel }) {
  const { tx } = useShowcaseText();
  return (
    <footer className="fkds-foot">
      <div className="fkds-wrap fkds-foot__grid">
        <div>
          <strong>{m.org.name}</strong>
          <p>{m.org.tagline}</p>
        </div>
        <div>
          <strong>Contact (fictional)</strong>
          <p>
            demo@example.org
            <br />
            +1 (555) 010-0100
            <br />
            {m.org.city}
          </p>
        </div>
        <div>
          <strong>Powered by Fockis Organizations</strong>
          <p>{tx("fictional")}</p>
        </div>
      </div>
    </footer>
  );
}

function PageHead({ ctx, title, sub }: { ctx: DemoCtx; title: string; sub?: string }) {
  return (
    <div className="fkds-pagehead" style={{ ["--a" as string]: ctx.m.color, ["--b" as string]: ctx.m.colorDark }}>
      <div className="fkds-wrap">
        <small>{ctx.m.org.name}</small>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
    </div>
  );
}

function PortalTeaser({ ctx, open }: { ctx: DemoCtx; open: () => void }) {
  return (
    <div className="fkds-portal">
      <div>
        <ShieldCheck aria-hidden="true" />
        <strong>{ctx.m.portalName}</strong>
        <p>{ctx.m.portal.cards.map((c) => c.title).join(" · ")}</p>
      </div>
      <button type="button" className="fkds-btn fkds-btn--light" onClick={open}>
        Open {ctx.m.portalName}
      </button>
    </div>
  );
}

/* ============================================================================
   1. Faith & Religion — the church website design
============================================================================ */

function ChurchSite({ ctx, openPortal }: SiteProps) {
  const { m, page, go, simulate } = ctx;
  const services = [["Sunday", "Worship Service", "9:00 AM"], ["Sunday", "Kids Church", "9:00 AM"], ["Wednesday", "Bible Study", "6:30 PM"], ["Friday", "Youth Night", "7:00 PM"]];
  const ministries = [
    { title: "Youth Ministry", text: "Friday nights, mentoring and summer camp for ages 12–18." },
    { title: "Women of Grace", text: "Prayer breakfasts, Bible study and community outreach." },
    { title: "Worship & Choir", text: "Singers and musicians leading Sunday worship." },
    { title: "Children's Ministry", text: "Safe, joyful classes during every Sunday service." },
    { title: "Evangelism", text: "Sharing hope through neighborhood visits and events." },
    { title: "Prayer Team", text: "Praying with and for anyone who asks." },
  ];
  const sermons = [
    { title: "Faith That Moves Forward", text: "Rev. Daniel Pierre · Hebrews 11", meta: "Nov 30" },
    { title: "Light in Every Season", text: "Pastor Ruth Alexis · John 1", meta: "Nov 23" },
    { title: "Grace for Today", text: "Rev. Daniel Pierre · Ephesians 2", meta: "Nov 16" },
  ];
  const visitor = <SimForm ctx={ctx} title="Plan your visit" fields={[{ label: "Name" }, { label: "Email", type: "email" }, { label: "Which service?", options: ["Sunday 9:00 AM", "Wednesday 6:30 PM"] }, { label: "Anything we should know?", type: "textarea" }]} submit="Plan my visit" />;
  const prayer = <SimForm ctx={ctx} title="Prayer request" fields={[{ label: "Name (optional)" }, { label: "Request", type: "textarea" }, { label: "Share with", options: ["Pastors only", "Prayer team"] }]} submit="Send prayer request" />;
  const give = (
    <div className="fkds-give">
      <Heart aria-hidden="true" />
      <div>
        <strong>Give online</strong>
        <p>Tithes, offerings and missions — in a few taps.</p>
      </div>
      <button type="button" className="fkds-btn fkds-btn--gold" onClick={() => simulate("Donation")}>
        Give now
      </button>
    </div>
  );
  if (page === "About") return <><PageHead ctx={ctx} title="About us" sub={m.org.tagline} /><Sec title="Our story"><p className="fkds-lead">Grace Harbor Church began as a small prayer group in 1998 and today welcomes families from across the city. We believe in faith that serves — in worship, in families and in the neighborhood.</p><Stats items={[["1998", "Founded"], ["412", "Members"], ["6", "Ministries"], ["3", "Services weekly"]]} /></Sec><Sec title="Leadership"><Cards m={m} items={[{ title: "Rev. Daniel Pierre", text: "Senior Pastor" }, { title: "Pastor Ruth Alexis", text: "Associate Pastor" }, { title: "Deacon Marc Joseph", text: "Head Deacon" }]} /></Sec></>;
  if (page === "Services") return <><PageHead ctx={ctx} title="Service times" /><Sec><Rows head={["Day", "Service", "Time"]} rows={services} /></Sec></>;
  if (page === "Ministries") return <><PageHead ctx={ctx} title="Ministries" /><Sec><Cards m={m} items={ministries} action="Join" onAction={(t) => simulate(`Join ${t}`)} /></Sec></>;
  if (page === "Sermons") return <><PageHead ctx={ctx} title="Sermons" /><Sec><Cards m={m} items={sermons} action="Watch" onAction={() => simulate("Play sermon")} /></Sec></>;
  if (page === "Events") return <><PageHead ctx={ctx} title="Events" /><Sec><EventsList ctx={ctx} items={[["Dec 14", "Christmas Concert", "Choir & orchestra · 6:00 PM"], ["Dec 24", "Candlelight Service", "All ages · 7:00 PM"], ["Jan 4", "New Year Prayer", "Sanctuary · 9:00 AM"]]} /></Sec></>;
  if (page === "Give") return <><PageHead ctx={ctx} title="Give" /><Sec>{give}</Sec></>;
  if (page === "Visit") return <><PageHead ctx={ctx} title="Plan a visit" /><Sec><div className="fkds-split">{visitor}{prayer}</div></Sec></>;
  return (
    <>
      <div className="fkds-hero fkds-hero--center" style={{ ["--a" as string]: m.color, ["--b" as string]: m.colorDark }}>
        <Art m={m} seed={1} className="fkds-hero__bg" />
        <div className="fkds-wrap fkds-hero__content">
          <small>Welcome home</small>
          <h1>{m.org.name}</h1>
          <p>{m.org.tagline}</p>
          <div className="fkds-hero__btns">
            <button type="button" className="fkds-btn fkds-btn--gold" onClick={() => go("Visit")}>
              Plan a visit
            </button>
            <button type="button" className="fkds-btn fkds-btn--light" onClick={() => go("Sermons")}>
              <Play aria-hidden="true" /> Watch online
            </button>
          </div>
          <div className="fkds-next">
            <Clock aria-hidden="true" />
            <span>
              <strong>Next service: Sunday 9:00 AM</strong>
              <small>Sanctuary · 12 Rue de la Paix (fictional address)</small>
            </span>
          </div>
        </div>
      </div>
      <Sec title="Service times" tone="tint">
        <div className="fkds-times">
          {services.map(([d, s, t]) => (
            <div key={d + s}>
              <small>{d}</small>
              <strong>{s}</strong>
              <span>{t}</span>
            </div>
          ))}
        </div>
      </Sec>
      <Sec title="Ministries" sub="Find your place to serve and grow." action={<button type="button" className="fkds-link" onClick={() => go("Ministries")}>All ministries <ArrowRight aria-hidden="true" /></button>}>
        <Cards m={m} items={ministries.slice(0, 3)} />
      </Sec>
      <Sec title="Latest sermons" tone="tint">
        <Cards m={m} items={sermons} action="Watch" onAction={() => simulate("Play sermon")} />
      </Sec>
      <Sec>{give}</Sec>
      <Sec title="Upcoming events" tone="tint">
        <EventsList ctx={ctx} items={[["Dec 14", "Christmas Concert", "Choir & orchestra · 6:00 PM"], ["Dec 24", "Candlelight Service", "All ages · 7:00 PM"]]} />
      </Sec>
      <Sec title="New here?">
        <div className="fkds-split">
          {visitor}
          {prayer}
        </div>
      </Sec>
      <Sec>
        <PortalTeaser ctx={ctx} open={openPortal} />
      </Sec>
    </>
  );
}

function EventsList({ ctx, items }: { ctx: DemoCtx; items: [string, string, string][] }) {
  return (
    <ul className="fkds-events">
      {items.map(([d, t, s]) => (
        <li key={t}>
          <span className="fkds-date">
            <b>{d.split(" ")[1]}</b>
            {d.split(" ")[0]}
          </span>
          <span>
            <strong>{t}</strong>
            <small>{s}</small>
          </span>
          <button type="button" className="fkds-btn fkds-btn--sm" onClick={() => ctx.simulate(`Registration: ${t}`)}>
            Register
          </button>
        </li>
      ))}
    </ul>
  );
}

/* ============================================================================
   Entry
============================================================================ */

interface SiteProps {
  ctx: DemoCtx;
  openPortal: () => void;
}

const SITES: Record<string, (p: SiteProps) => React.JSX.Element> = {
  church: ChurchSite,
};

const HEADER: Record<string, string> = {
  church: "classic",
  business: "split",
  nonprofit: "warm",
  sports: "dark",
  community: "soft",
  civic: "formal",
  clubs: "classic",
  arts: "editorial",
  health: "clean",
  youth: "bright",
  technology: "dark",
  environment: "editorial",
  other: "clean",
};

export default function DemoWebsite({ ctx, openPortal }: SiteProps): React.JSX.Element {
  const Site = SITES[ctx.m.slug];
  const style = useMemo(() => ({ ["--a" as string]: ctx.m.color, ["--b" as string]: ctx.m.colorDark }), [ctx.m]);
  return (
    <div className={`fkds fkds--${ctx.m.slug}`} style={style}>
      <SiteHeader ctx={ctx} variant={HEADER[ctx.m.slug]} />
      <main>
        <Site ctx={ctx} openPortal={openPortal} />
      </main>
      <SiteFooter m={ctx.m} />
    </div>
  );
}
