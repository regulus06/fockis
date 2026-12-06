/**
 * CategoryWebsite.tsx — the public website of a non-faith organization.
 *
 * One component, twelve layouts (business, nonprofit, sports, community,
 * civic, clubs, arts, health, youth, technology, environment, other). Every
 * layout is built from the organization's own data:
 *   - category records (services, campaigns, matches, players…) from
 *     /category-items, only the kinds whose tool is turned on;
 *   - events, announcements and public media from the existing Fockis modules;
 *   - the category profile saved at creation (industry, sport, mission…).
 * Empty sections are hidden; the navigation only lists pages that have
 * content (plus Contact).
 *
 * The Showcase renders the same component with fictional data and actions
 * that only show a confirmation (data.demo = true).
 *
 * Faith organizations keep ChurchWebsiteTemplate (the existing church site).
 */

import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  Code2,
  ExternalLink,
  FileText,
  Heart,
  Loader2,
  MapPin,
  Phone,
  Search,
  ShieldCheck,
  Star,
  Ticket,
  Users,
} from "lucide-react";

import { activeKinds, categoryDef, showValue, type KindDef, type OrgItem } from "./categoryConfig";
import "./categorySite.scss";

/* ============================================================================
   Data the website renders
============================================================================ */

export interface SiteOrg {
  id: string;
  name: string;
  initials: string;
  tagline: string;
  description: string;
  city: string;
  address?: string | null;
  logoUrl?: string | null;
  email?: string | null;
  phone?: string | null;
}

export interface SiteEvent {
  id: string;
  title: string;
  startsAt: string;
  location?: string | null;
}

export interface SiteNotice {
  id: string;
  title: string;
  body: string;
  date?: string | null;
}

export interface SiteMedia {
  id: string;
  title: string;
  thumb: string;
  type: string;
}

export interface SiteData {
  org: SiteOrg;
  category: string;
  features: string[];
  profile: Record<string, unknown>;
  items: OrgItem[];
  events: SiteEvent[];
  notices: SiteNotice[];
  media: SiteMedia[];
  color: string;
  colorDark: string;
  heroImage?: string | null;
  /** Online giving is set up (real) or simulated (demo). */
  giving: boolean;
  demo: boolean;
}

export type SiteRequestType = "general" | "meeting" | "volunteer" | "membership" | "assistance" | "other";

export interface SiteRequest {
  requestType: SiteRequestType;
  subject: string;
  name: string;
  email: string;
  phone?: string;
  message: string;
}

export interface SiteActions {
  /** Sends a request to the organization's Requests inbox. Resolves with the request number. */
  sendRequest: (r: SiteRequest) => Promise<string | null>;
  give?: () => void;
  openEvent: (e: SiteEvent) => void;
  openMedia: (m: SiteMedia) => void;
  openPortal: () => void;
  portalName: string;
}

/* ============================================================================
   Pages
============================================================================ */

export interface SitePage {
  key: string;
  label: string;
}

const EVENTS_LABEL: Record<string, string> = {
  business: "Workshops",
  sports: "Fixtures & tickets",
  civic: "Public meetings",
  clubs: "Meetings",
  arts: "Performances",
  youth: "Activities",
  technology: "Workshops",
  environment: "Activities",
  community: "Activities",
};
const NEWS_LABEL: Record<string, string> = { civic: "Notices", community: "News" };
const MEDIA_LABEL: Record<string, string> = { arts: "Gallery", business: "Gallery" };
const CONTACT_LABEL: Record<string, string> = {
  business: "Book",
  nonprofit: "Get involved",
  sports: "Join",
  community: "Join",
  civic: "Requests",
  clubs: "Apply",
  health: "Book",
  youth: "Register",
  technology: "Contact",
  environment: "Volunteer",
};

/** Kinds shown only on the home page (no page of their own). */
const HOME_ONLY = new Set(["impact"]);

export function sitePages(d: SiteData): SitePage[] {
  const def = categoryDef(d.category);
  const layout = def.layout;
  const pages: SitePage[] = [{ key: "home", label: "Home" }];
  const about = d.org.description || (layout === "nonprofit" && d.profile.missionStatement);
  if (about) pages.push({ key: "about", label: layout === "nonprofit" || layout === "environment" ? "Mission" : "About" });
  for (const k of activeKinds(d.category, d.features)) {
    if (HOME_ONLY.has(k.kind)) continue;
    if (!d.items.some((i) => i.kind === k.kind)) continue;
    if (k.kind === "page") {
      d.items.filter((i) => i.kind === "page").forEach((i) => pages.push({ key: `p:${i.id}`, label: i.title }));
      continue;
    }
    pages.push({ key: `k:${k.kind}`, label: k.plural });
  }
  if (d.events.length) pages.push({ key: "events", label: EVENTS_LABEL[layout] ?? "Events" });
  if (d.notices.length) pages.push({ key: "news", label: NEWS_LABEL[layout] ?? "Announcements" });
  if (d.media.length) pages.push({ key: "media", label: MEDIA_LABEL[layout] ?? "Media" });
  pages.push({ key: "contact", label: CONTACT_LABEL[layout] ?? "Contact" });
  return pages;
}

/* ============================================================================
   Kit
============================================================================ */

interface Ctx {
  d: SiteData;
  a: SiteActions;
  go: (page: string) => void;
  kinds: KindDef[];
  of: (kind: string) => OrgItem[];
  kind: (kind: string) => KindDef | undefined;
}

const str = (v: unknown) => (v === undefined || v === null ? "" : String(v));
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number.isFinite(Number(v)) && v !== "" && v !== null && v !== undefined ? Number(v) : null);

function Sec({ title, sub, children, tone = "", action }: { title?: string; sub?: string; children: ReactNode; tone?: string; action?: ReactNode }) {
  return (
    <section className={`fkds-sec ${tone ? `fkds-sec--${tone}` : ""}`}>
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

function More({ c, page, label }: { c: Ctx; page: string; label: string }) {
  return (
    <button type="button" className="fkds-link" onClick={() => c.go(page)}>
      {label} <ArrowRight aria-hidden="true" />
    </button>
  );
}

/** An image, or the organization's colors when there is none (never a stock photo). */
function Pic({ src, seed = 0, className = "" }: { src?: unknown; seed?: number; className?: string }) {
  const url = str(src);
  if (url) return <img src={url} alt="" loading="lazy" className={"fkds-pic " + className} />;
  return <span className={`fkds-pic fkds-pic--blank fkds-pic--${seed % 4} ${className}`} aria-hidden="true" />;
}

function PageHead({ c, title, sub }: { c: Ctx; title: string; sub?: string }) {
  return (
    <div className="fkds-pagehead">
      <div className="fkds-wrap">
        <small>{c.d.org.name}</small>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
    </div>
  );
}

/** Secondary line of a record: its most useful fields. */
function metaOf(k: KindDef | undefined, it: OrgItem): string {
  if (!k) return "";
  const keys = ["price", "duration", "schedule", "ages", "status", "location", "client", "specialty", "discipline", "employment", "coach", "ageGroup", "opensOn", "endsOn", "role"];
  return keys
    .map((key) => {
      const f = k.fields.find((x) => x.key === key);
      const v = f ? showValue(f, it.fields[key]) : "";
      if (!v) return "";
      if (key === "ages") return `Ages ${v}`;
      if (key === "price") return str(it.fields.period) ? `${v} / ${str(it.fields.period).toLowerCase()}` : `From ${v}`;
      if (key === "opensOn") return `Opens ${v}`;
      if (key === "endsOn") return `Until ${v}`;
      return v;
    })
    .filter(Boolean)
    .slice(0, 3)
    .join(" · ");
}

function Cards({ c, kind, items, cols = 3, pics = true, action, onAction }: { c: Ctx; kind: string; items?: OrgItem[]; cols?: number; pics?: boolean; action?: string; onAction?: (it: OrgItem) => void }) {
  const k = c.kind(kind);
  const list = items ?? c.of(kind);
  return (
    <div className={`fkds-cards fkds-cards--${cols}`}>
      {list.map((it, i) => (
        <article key={it.id} className="fkds-card">
          {pics && <Pic src={it.fields.imageUrl} seed={i} className="fkds-card__art" />}
          <div className="fkds-card__body">
            {metaOf(k, it) && <small>{metaOf(k, it)}</small>}
            <h3>{it.title}</h3>
            {str(it.fields.summary) && <p>{str(it.fields.summary)}</p>}
            {str(it.fields.url) && (
              <a className="fkds-link" href={str(it.fields.url)} target="_blank" rel="noopener noreferrer">
                Open <ExternalLink aria-hidden="true" />
              </a>
            )}
            {action && onAction && (
              <button type="button" className="fkds-link" onClick={() => onAction(it)}>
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
  if (!items.length) return null;
  return (
    <div className={"fkds-stats" + (light ? " fkds-stats--light" : "")}>
      {items.map(([v, l], i) => (
        <div key={l + i}>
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
              {r.map((cell, j) => (
                <td key={j}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Progress({ raised, goal }: { raised: number; goal: number }) {
  const pct = goal > 0 ? Math.min(100, Math.round((raised / goal) * 100)) : 0;
  return (
    <div className="fkds-progress" role="img" aria-label={`${pct}% of goal`}>
      <span style={{ width: `${pct}%` }} />
      <small>
        ${raised.toLocaleString()} raised of ${goal.toLocaleString()} · {pct}%
      </small>
    </div>
  );
}

function EventsList({ c, limit, action = "Details" }: { c: Ctx; limit?: number; action?: string }) {
  const list = limit ? c.d.events.slice(0, limit) : c.d.events;
  return (
    <ul className="fkds-events">
      {list.map((e) => {
        const d = new Date(e.startsAt);
        return (
          <li key={e.id}>
            <span className="fkds-date">
              <b>{Number.isNaN(d.getTime()) ? "" : d.getDate()}</b>
              {Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { month: "short" })}
            </span>
            <span>
              <strong>{e.title}</strong>
              <small>
                {Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}
                {e.location ? ` · ${e.location}` : ""}
              </small>
            </span>
            <button type="button" className="fkds-btn fkds-btn--sm" onClick={() => c.a.openEvent(e)}>
              {action}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function Notices({ c, limit }: { c: Ctx; limit?: number }) {
  const list = limit ? c.d.notices.slice(0, limit) : c.d.notices;
  return (
    <div className="fkds-cards fkds-cards--3">
      {list.map((n) => (
        <article key={n.id} className="fkds-card">
          <div className="fkds-card__body">
            {n.date && <small>{new Date(n.date).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</small>}
            <h3>{n.title}</h3>
            <p>{n.body.length > 220 ? n.body.slice(0, 220) + "…" : n.body}</p>
          </div>
        </article>
      ))}
    </div>
  );
}

function Gallery({ c, limit }: { c: Ctx; limit?: number }) {
  const list = limit ? c.d.media.slice(0, limit) : c.d.media;
  return (
    <div className="fkds-gallery">
      {list.map((m, i) => (
        <button key={m.id} type="button" className={`fkds-gallery__item fkds-gallery__item--${i % 5}`} onClick={() => c.a.openMedia(m)} aria-label={m.title}>
          <Pic src={m.thumb} seed={i} />
        </button>
      ))}
    </div>
  );
}

function PortalTeaser({ c }: { c: Ctx }) {
  return (
    <div className="fkds-portal">
      <div>
        <ShieldCheck aria-hidden="true" />
        <strong>{c.a.portalName}</strong>
        <p>For members of {c.d.org.name}: your activity, registrations and updates in one place.</p>
      </div>
      <button type="button" className="fkds-btn fkds-btn--light" onClick={c.a.openPortal}>
        Open {c.a.portalName}
      </button>
    </div>
  );
}

/* ------------------------------------------------------------- requests */

function RequestForm({
  c,
  title,
  type,
  subject,
  choose,
  date = false,
  submit,
  note,
  messageLabel = "Message",
  extra,
}: {
  c: Ctx;
  title: string;
  type: SiteRequestType;
  subject: string;
  choose?: { label: string; options: string[]; initial?: string };
  date?: boolean;
  submit: string;
  note?: string;
  messageLabel?: string;
  extra?: string;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [pick, setPick] = useState(choose?.initial ?? "");
  const [when, setWhen] = useState("");
  const [message, setMessage] = useState("");
  const [state, setState] = useState<{ busy?: boolean; done?: string; error?: string }>({});
  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !/^\S+@\S+\.\S+$/.test(email)) return setState({ error: "Please enter your name and a valid email." });
    setState({ busy: true });
    const lines = [choose && pick ? `${choose.label}: ${pick}` : "", date && when ? `Preferred date: ${when}` : "", extra ?? "", message.trim()].filter(Boolean);
    try {
      const ref = await c.a.sendRequest({ requestType: type, subject: pick ? `${subject}: ${pick}` : subject, name: name.trim(), email: email.trim(), phone: phone.trim() || undefined, message: lines.join("\n") || subject });
      setState({ done: ref ?? "" });
      setName("");
      setEmail("");
      setPhone("");
      setMessage("");
      setWhen("");
    } catch (err) {
      setState({ error: err instanceof Error ? err.message : "The request could not be sent." });
    }
  };
  return (
    <form className="fkds-form" onSubmit={send} noValidate>
      <h3>{title}</h3>
      {state.done !== undefined ? (
        <div className="fkds-sent" role="status">
          <CheckCircle2 aria-hidden="true" />
          <span>
            <strong>{c.d.demo ? "Demonstration — nothing was sent." : "Request sent."}</strong>
            <small>{c.d.demo ? "In a real organization this request goes to its Requests inbox." : `${c.d.org.name} will reply by email.${state.done ? ` Reference ${state.done}.` : ""}`}</small>
          </span>
          <button type="button" className="fkds-link" onClick={() => setState({})}>
            Send another
          </button>
        </div>
      ) : (
        <>
          <div className="fkds-form__grid">
            <label>
              <span>Name *</span>
              <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={120} />
            </label>
            <label>
              <span>Email *</span>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" maxLength={200} />
            </label>
            <label>
              <span>Phone</span>
              <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" maxLength={40} />
            </label>
            {choose && choose.options.length > 0 && (
              <label>
                <span>{choose.label}</span>
                <select value={pick} onChange={(e) => setPick(e.target.value)}>
                  <option value="">—</option>
                  {choose.options.map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </select>
              </label>
            )}
            {date && (
              <label>
                <span>Preferred date</span>
                <input type="date" value={when} onChange={(e) => setWhen(e.target.value)} />
              </label>
            )}
            <label className="fkds-form__wide">
              <span>{messageLabel}</span>
              <textarea rows={3} value={message} onChange={(e) => setMessage(e.target.value)} maxLength={3000} />
            </label>
          </div>
          {state.error && (
            <p className="fkds-form__error" role="alert">
              {state.error}
            </p>
          )}
          <button type="submit" className="fkds-btn" disabled={state.busy}>
            {state.busy && <Loader2 className="fkds-spin" aria-hidden="true" />} {submit}
          </button>
          <small className="fkds-form__note">{note ?? (c.d.demo ? "Demonstration form — nothing is sent." : "Your request goes to the organization's team. We only use your details to reply.")}</small>
        </>
      )}
    </form>
  );
}

/* ------------------------------------------------------------- kind views */

function CampaignCards({ c, kind = "campaign", limit }: { c: Ctx; kind?: string; limit?: number }) {
  const list = c.of(kind).slice(0, limit ?? 99);
  return (
    <div className="fkds-cards fkds-cards--3">
      {list.map((it, i) => {
        const goal = num(it.fields.goal);
        const raised = num(it.fields.raised) ?? 0;
        return (
          <article key={it.id} className="fkds-card">
            <Pic src={it.fields.imageUrl} seed={i + 1} className="fkds-card__art" />
            <div className="fkds-card__body">
              {str(it.fields.endsOn) && <small>Until {showValue({ key: "d", label: "", type: "date" }, it.fields.endsOn)}</small>}
              <h3>{it.title}</h3>
              {str(it.fields.summary) && <p>{str(it.fields.summary)}</p>}
              {goal ? <Progress raised={raised} goal={goal} /> : null}
              {c.d.giving && c.a.give && (
                <button type="button" className="fkds-btn fkds-btn--sm" onClick={c.a.give}>
                  <Heart aria-hidden="true" /> Give
                </button>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}

function ImpactStats({ c, light = false }: { c: Ctx; light?: boolean }) {
  return <Stats light={light} items={c.of("impact").map((i) => [str(i.fields.value), i.title] as [string, string])} />;
}

function JobsList({ c, kind = "job" }: { c: Ctx; kind?: string }) {
  const [applying, setApplying] = useState<string | null>(null);
  return (
    <>
      <ul className="fkds-jobs">
        {c.of(kind).map((j) => (
          <li key={j.id}>
            <span>
              <strong>{j.title}</strong>
              <small>{[str(j.fields.location), str(j.fields.employment)].filter(Boolean).join(" · ")}</small>
            </span>
            <button type="button" className="fkds-btn fkds-btn--sm" onClick={() => setApplying(j.title)}>
              Apply
            </button>
          </li>
        ))}
      </ul>
      {applying && <RequestForm key={applying} c={c} title={`Apply: ${applying}`} type="general" subject={`Job application: ${applying}`} submit="Send application" messageLabel="About you (experience, links)" />}
    </>
  );
}

function DocsList({ c, kind }: { c: Ctx; kind: string }) {
  return (
    <ul className="fkds-docs">
      {c.of(kind).map((d) => (
        <li key={d.id}>
          {kind === "doc" ? <BookOpen aria-hidden="true" /> : <FileText aria-hidden="true" />}
          <span>
            <strong>{d.title}</strong>
            <small>{[str(d.fields.summary), str(d.fields.publishedOn)].filter(Boolean).join(" · ")}</small>
          </span>
          {str(d.fields.fileUrl || d.fields.url) && (
            <a className="fkds-link" href={str(d.fields.fileUrl || d.fields.url)} target="_blank" rel="noopener noreferrer">
              Open <ExternalLink aria-hidden="true" />
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}

function Players({ c }: { c: Ctx }) {
  return (
    <div className="fkds-players">
      {c.of("player").map((p, i) => (
        <div key={p.id}>
          <Pic src={p.fields.imageUrl} seed={i} />
          {num(p.fields.number) !== null && <b>#{num(p.fields.number)}</b>}
          <strong>{p.title}</strong>
          <small>{[str(p.fields.position), str(p.fields.team)].filter(Boolean).join(" · ")}</small>
        </div>
      ))}
    </div>
  );
}

const matchTime = (m: OrgItem) => new Date(str(m.fields.startsAt)).getTime() || 0;

function matchRows(c: Ctx, list: OrgItem[]): string[][] {
  const us = c.d.org.name;
  return list.map((m) => {
    const home = str(m.fields.homeAway) !== "Away";
    const sf = num(m.fields.scoreFor);
    const sa = num(m.fields.scoreAgainst);
    const score = sf !== null && sa !== null ? (home ? `${sf} – ${sa}` : `${sa} – ${sf}`) : str(m.fields.status) || "vs";
    const date = new Date(matchTime(m)).toLocaleDateString(undefined, { month: "short", day: "numeric" });
    return [date, home ? us : m.title, score, home ? m.title : us, str(m.fields.competition)];
  });
}

function Scoreboard({ c }: { c: Ctx }) {
  const matches = [...c.of("match")].sort((x, y) => matchTime(x) - matchTime(y));
  const now = Date.now();
  const live = matches.find((m) => str(m.fields.status) === "Live");
  const next = live ?? matches.find((m) => matchTime(m) >= now && str(m.fields.status) !== "Final" && str(m.fields.status) !== "Postponed");
  const last = [...matches].reverse().find((m) => str(m.fields.status) === "Final");
  if (!next && !last) return null;
  const left = next ? Math.max(0, matchTime(next) - now) : 0;
  const initials = (s: string) => s.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  return (
    <div className="fkds-score">
      {next ? (
        <div>
          <small>
            {live ? "LIVE NOW" : "Next match"} · {new Date(matchTime(next)).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
            {str(next.fields.venue) ? ` · ${str(next.fields.venue)}` : ""}
          </small>
          <div className="fkds-score__teams">
            <span>
              <b className="fkds-crest">{c.d.org.initials}</b>
              {c.d.org.name}
            </span>
            <em>{live && num(next.fields.scoreFor) !== null ? `${num(next.fields.scoreFor)} – ${num(next.fields.scoreAgainst) ?? 0}` : "VS"}</em>
            <span>
              <b className="fkds-crest fkds-crest--b">{initials(next.title)}</b>
              {next.title}
            </span>
          </div>
          {!live && (
            <div className="fkds-score__count">
              {[
                [Math.floor(left / 864e5), "days"],
                [Math.floor((left % 864e5) / 36e5), "hours"],
                [Math.floor((left % 36e5) / 6e4), "min"],
              ].map(([n, l]) => (
                <span key={l}>
                  <b>{String(n).padStart(2, "0")}</b>
                  {l}
                </span>
              ))}
            </div>
          )}
          {c.d.events.length > 0 && (
            <button type="button" className="fkds-btn fkds-btn--gold" onClick={() => c.go("events")}>
              <Ticket aria-hidden="true" /> Tickets & events
            </button>
          )}
        </div>
      ) : (
        <div>
          <small>No upcoming match scheduled</small>
        </div>
      )}
      {last && (
        <div className="fkds-score__last">
          <small>Last result</small>
          <strong>
            {num(last.fields.scoreFor) ?? "–"} – {num(last.fields.scoreAgainst) ?? "–"}
          </strong>
          <span>vs. {last.title} · Final</span>
        </div>
      )}
    </div>
  );
}

function StandingsTable({ c }: { c: Ctx }) {
  const rows = [...c.of("standing")].sort((a, b) => (num(b.fields.points) ?? 0) - (num(a.fields.points) ?? 0));
  return <Rows head={["#", "Team", "P", "W", "D", "L", "Pts"]} rows={rows.map((r, i) => [String(i + 1), r.title, str(r.fields.played), str(r.fields.won), str(r.fields.drawn), str(r.fields.lost), str(r.fields.points)])} />;
}

function Levels({ c }: { c: Ctx }) {
  const list = c.of("level");
  return (
    <div className="fkds-levels">
      {list.map((l, i) => (
        <div key={l.id} className={list.length > 2 && i === 1 ? "is-featured" : ""}>
          <h3>{l.title}</h3>
          <strong>
            {showValue({ key: "p", label: "", type: "money" }, l.fields.price)}
            {str(l.fields.period) && <small>/{str(l.fields.period).toLowerCase()}</small>}
          </strong>
          <ul>
            {str(l.fields.benefits)
              .split("\n")
              .map((x) => x.trim())
              .filter(Boolean)
              .map((x) => (
                <li key={x}>
                  <Check aria-hidden="true" /> {x}
                </li>
              ))}
          </ul>
          <button type="button" className="fkds-btn" onClick={() => c.go("contact")}>
            Choose {l.title}
          </button>
        </div>
      ))}
    </div>
  );
}

function Highlights({ c }: { c: Ctx }) {
  return (
    <div className="fkds-quotes">
      {c.of("highlight").map((h) => (
        <blockquote key={h.id}>
          <Star aria-hidden="true" />“{str(h.fields.quote)}”<cite>— {h.title}{str(h.fields.role) ? `, ${str(h.fields.role)}` : ""}</cite>
        </blockquote>
      ))}
    </div>
  );
}

function ProjectMap({ c }: { c: Ctx }) {
  const pins = c.of("project").filter((p) => num(p.fields.lat) !== null && num(p.fields.lng) !== null);
  const [sel, setSel] = useState(0);
  if (!pins.length) return null;
  const lats = pins.map((p) => num(p.fields.lat) as number);
  const lngs = pins.map((p) => num(p.fields.lng) as number);
  const [minLat, maxLat, minLng, maxLng] = [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)];
  const x = (lng: number) => (maxLng === minLng ? 50 : 10 + ((lng - minLng) / (maxLng - minLng)) * 80);
  const y = (lat: number) => (maxLat === minLat ? 35 : 60 - ((lat - minLat) / (maxLat - minLat)) * 50);
  const cur = pins[Math.min(sel, pins.length - 1)];
  return (
    <div className="fkds-map">
      <svg viewBox="0 0 100 70" role="group" aria-label="Project locations (relative positions)">
        <rect x="1" y="1" width="98" height="68" rx="4" fill="#e6f2ea" stroke="#b9d8c3" />
        {[20, 40, 60, 80].map((g) => (
          <line key={g} x1={g} y1="2" x2={g} y2="68" stroke="#d3e7da" strokeWidth="0.3" />
        ))}
        {pins.map((p, i) => (
          <g key={p.id} onClick={() => setSel(i)} style={{ cursor: "pointer" }} role="button" tabIndex={0} aria-label={p.title} onKeyDown={(e) => e.key === "Enter" && setSel(i)}>
            <circle cx={x(num(p.fields.lng) as number)} cy={y(num(p.fields.lat) as number)} r={i === sel ? 3.4 : 2.6} fill={i === sel ? "#ca8a04" : "#15803d"} stroke="#fff" strokeWidth="0.8" />
          </g>
        ))}
      </svg>
      <div className="fkds-map__info">
        <MapPin aria-hidden="true" />
        <strong>{cur.title}</strong>
        <small>
          {[str(cur.fields.location), num(cur.fields.progress) !== null ? `${num(cur.fields.progress)}% complete` : ""].filter(Boolean).join(" · ")}
        </small>
        <a className="fkds-link" href={`https://www.openstreetmap.org/?mlat=${num(cur.fields.lat)}&mlon=${num(cur.fields.lng)}#map=12/${num(cur.fields.lat)}/${num(cur.fields.lng)}`} target="_blank" rel="noopener noreferrer">
          Open map <ExternalLink aria-hidden="true" />
        </a>
      </div>
    </div>
  );
}

function ProgramFinder({ c }: { c: Ctx }) {
  const list = c.of("program");
  const ages = Array.from(new Set(list.map((p) => str(p.fields.ages)).filter(Boolean)));
  const [age, setAge] = useState("All");
  const [reg, setReg] = useState<string | null>(null);
  const shown = list.filter((p) => age === "All" || str(p.fields.ages) === age);
  return (
    <>
      {ages.length > 1 && (
        <div className="fkds-chips">
          {["All", ...ages].map((a) => (
            <button key={a} type="button" className={age === a ? "is-on" : ""} aria-pressed={age === a} onClick={() => setAge(a)}>
              {a}
            </button>
          ))}
        </div>
      )}
      <div className="fkds-cards fkds-cards--3">
        {shown.map((p, i) => (
          <article key={p.id} className="fkds-card">
            <Pic seed={i} className="fkds-card__art" />
            <div className="fkds-card__body">
              <small>{[str(p.fields.ages) && `Ages ${str(p.fields.ages)}`, str(p.fields.schedule)].filter(Boolean).join(" · ")}</small>
              <h3>{p.title}</h3>
              {str(p.fields.summary) && <p>{str(p.fields.summary)}</p>}
              {num(p.fields.spots) !== null && <p>{num(p.fields.spots) ? `${num(p.fields.spots)} spots available` : "Waitlist"}</p>}
              <button type="button" className="fkds-btn fkds-btn--sm" onClick={() => setReg(p.title)}>
                Register
              </button>
            </div>
          </article>
        ))}
      </div>
      {reg && <YouthRegistration key={reg} c={c} program={reg} />}
    </>
  );
}

function YouthRegistration({ c, program }: { c: Ctx; program?: string }) {
  const consent = str(c.d.profile.guardianConsent) !== "Not required";
  return (
    <RequestForm
      c={c}
      title="Program registration"
      type="membership"
      subject="Program registration"
      choose={{ label: "Program", options: c.of("program").map((p) => p.title), initial: program }}
      submit="Register"
      messageLabel="Child's first name and age, anything we should know"
      extra={consent ? "Submitted by a parent or guardian." : undefined}
      note={consent ? "Registrations for minors are made by a parent or guardian. Do not include medical details here." : undefined}
    />
  );
}

/** A record kind on its own page (used by every layout). */
function KindPage({ c, kind }: { c: Ctx; kind: string }) {
  switch (kind) {
    case "campaign":
      return <CampaignCards c={c} />;
    case "match":
      return (
        <>
          <Scoreboard c={c} />
          <Rows head={["Date", "Home", "Score", "Away", "Competition"]} rows={matchRows(c, [...c.of("match")].sort((x, y) => matchTime(x) - matchTime(y)))} />
        </>
      );
    case "standing":
      return <StandingsTable c={c} />;
    case "player":
      return <Players c={c} />;
    case "level":
      return <Levels c={c} />;
    case "highlight":
      return <Highlights c={c} />;
    case "document":
    case "doc":
      return <DocsList c={c} kind={kind} />;
    case "directory":
      return <Rows head={["Service", "Contact", "Hours"]} rows={c.of("directory").map((r) => [r.title, str(r.fields.contact), str(r.fields.hours)])} />;
    case "job":
      return <JobsList c={c} />;
    case "program":
      return c.d.category === "youth" ? <ProgramFinder c={c} /> : <Cards c={c} kind={kind} pics={false} />;
    case "project":
      return (
        <>
          {c.d.category === "environment" && <ProjectMap c={c} />}
          <Cards c={c} kind={kind} />
        </>
      );
    case "partner":
      return (
        <div className="fkds-partners">
          {c.of("partner").map((p) =>
            str(p.fields.url) ? (
              <a key={p.id} href={str(p.fields.url)} target="_blank" rel="noopener noreferrer">
                {p.title}
              </a>
            ) : (
              <span key={p.id}>{p.title}</span>
            ),
          )}
        </div>
      );
    case "service":
    case "solution":
    case "resource":
    case "opportunity":
    case "initiative":
      return <Cards c={c} kind={kind} pics={false} cols={kind === "service" ? 4 : 3} action={kind === "opportunity" ? "Sign up" : undefined} onAction={kind === "opportunity" ? () => c.go("contact") : undefined} />;
    default:
      return <Cards c={c} kind={kind} />;
  }
}

/* ============================================================================
   Contact page per category
============================================================================ */

function ContactBlock({ c, initial }: { c: Ctx; initial?: string }) {
  const L = categoryDef(c.d.category).layout;
  const titles = (k: string) => c.of(k).map((i) => i.title);
  switch (L) {
    case "business":
      return (
        <div className="fkds-split">
          {c.d.features.includes("appointments") && <RequestForm c={c} title="Book an appointment" type="meeting" subject="Appointment request" choose={{ label: "Service", options: titles("service"), initial }} date submit="Request appointment" />}
          {c.d.features.includes("quotes") && <RequestForm c={c} title="Request a quote" type="general" subject="Quote request" choose={{ label: "Product or service", options: [...titles("product"), ...titles("service")], initial }} submit="Send request" messageLabel="Project details" />}
          {!c.d.features.includes("appointments") && !c.d.features.includes("quotes") && <RequestForm c={c} title="Contact us" type="general" subject="Contact" submit="Send message" />}
        </div>
      );
    case "nonprofit":
      return (
        <div className="fkds-split">
          <RequestForm c={c} title="Volunteer with us" type="volunteer" subject="Volunteer" choose={{ label: "Opportunity", options: titles("opportunity"), initial }} submit="Sign up" />
          <RequestForm c={c} title="Contact us" type="general" subject="Contact" submit="Send message" />
        </div>
      );
    case "sports":
      return <RequestForm c={c} title="Player registration" type="membership" subject="Player registration" choose={{ label: "Team", options: titles("team"), initial }} submit="Register" messageLabel="Player name, date of birth, position (a parent or guardian registers minors)" />;
    case "community":
      return <RequestForm c={c} title="Become a member" type="membership" subject="Membership" choose={{ label: "Interested in", options: (c.d.profile.interests as string[] | undefined) ?? [] }} submit="Join the community" />;
    case "civic":
      return <RequestForm c={c} title="Submit a community request" type="assistance" subject="Community request" choose={{ label: "Topic", options: [...titles("initiative"), "Other"] }} submit="Submit request" messageLabel="Describe the request" />;
    case "clubs":
      return <RequestForm c={c} title="Membership application" type="membership" subject="Membership application" choose={{ label: "Level", options: titles("level"), initial }} submit="Apply" messageLabel="Class / profession and why you want to join" />;
    case "health":
      return <RequestForm c={c} title="Request an appointment" type="meeting" subject="Appointment request" choose={{ label: "Service", options: titles("service"), initial }} date submit="Request appointment" note="Please don't include medical details. The team will contact you to confirm a time." />;
    case "youth":
      return <YouthRegistration c={c} program={initial} />;
    case "technology":
      return <RequestForm c={c} title="Book a demo" type="meeting" subject="Product demo" choose={{ label: "Product", options: [...titles("product"), ...titles("solution")], initial }} submit="Request demo" />;
    case "environment":
      return <RequestForm c={c} title="Volunteer" type="volunteer" subject="Volunteer" choose={{ label: "Project", options: titles("project"), initial }} submit="Sign up" />;
    default:
      return <RequestForm c={c} title="Contact us" type="general" subject="Contact" choose={{ label: "About", options: titles("service"), initial }} submit="Send message" />;
  }
}

/* ============================================================================
   Home pages — one per layout
============================================================================ */

function Hero({ c, variant, children, side }: { c: Ctx; variant: string; children: ReactNode; side?: ReactNode }) {
  const img = c.d.heroImage;
  if (side)
    return (
      <div className={`fkds-hero fkds-hero--split ${variant.split(" ").map((v) => (v.startsWith("fkds-") ? v : `fkds-hero--${v}`)).join(" ")}`}>
        <div className="fkds-hero__text">{children}</div>
        {side}
      </div>
    );
  return (
    <div className={`fkds-hero fkds-hero--${variant}`}>
      {img && <img src={img} alt="" className="fkds-hero__bg" />}
      <div className="fkds-wrap fkds-hero__content fkds-hero__content--left">{children}</div>
    </div>
  );
}

const hours = (p: Record<string, unknown>) => (str(p.opens) && str(p.closes) ? `${str(p.opens)} – ${str(p.closes)}` : "");

function Home({ c }: { c: Ctx }) {
  const { d } = c;
  const L = categoryDef(d.category).layout;
  const has = (k: string) => c.of(k).length > 0;
  const tagline = d.org.tagline || d.org.description;
  const portal = (
    <Sec>
      <PortalTeaser c={c} />
    </Sec>
  );
  const events = (title: string, tone = "", action = "Details") =>
    d.events.length > 0 && (
      <Sec title={title} tone={tone} action={<More c={c} page="events" label="All" />}>
        <EventsList c={c} limit={3} action={action} />
      </Sec>
    );
  const news = (tone = "") =>
    d.notices.length > 0 && (
      <Sec title={NEWS_LABEL[L] ?? "Announcements"} tone={tone}>
        <Notices c={c} limit={3} />
      </Sec>
    );

  switch (L) {
    case "business":
      return (
        <>
          <Hero c={c} variant="biz" side={<Pic src={d.heroImage} className="fkds-hero__side" />}>
            <small>{[str(d.profile.industry), d.org.city].filter(Boolean).join(" · ")}</small>
            <h1>{tagline || d.org.name}</h1>
            <div className="fkds-hero__btns">
              {d.features.includes("appointments") && (
                <button type="button" className="fkds-btn" onClick={() => c.go("contact")}>
                  Book an appointment
                </button>
              )}
              {d.features.includes("quotes") && (
                <button type="button" className="fkds-btn fkds-btn--outline" onClick={() => c.go("contact")}>
                  Request a quote
                </button>
              )}
            </div>
            {hours(d.profile) && (
              <p className="fkds-hero__hours">
                <Clock aria-hidden="true" /> Open {hours(d.profile)}
                {str(d.profile.appointments) ? ` · Appointments: ${str(d.profile.appointments)}` : ""}
              </p>
            )}
          </Hero>
          {has("service") && <Sec title="Services"><KindPage c={c} kind="service" /></Sec>}
          {has("product") && <Sec title="Products" tone="tint"><Cards c={c} kind="product" action="Ask for a quote" onAction={() => c.go("contact")} /></Sec>}
          {has("portfolio") && <Sec title="Recent work" action={<More c={c} page="k:portfolio" label="Portfolio" />}><Cards c={c} kind="portfolio" items={c.of("portfolio").slice(0, 3)} /></Sec>}
          {events("Workshops", "tint", "Register")}
          {has("job") && <Sec title="Careers"><JobsList c={c} /></Sec>}
          {news("tint")}
          {portal}
        </>
      );

    case "nonprofit": {
      const featured = c.of("campaign")[0];
      return (
        <>
          <div className="fkds-hero fkds-hero--campaign">
            {d.heroImage && <img src={d.heroImage} alt="" className="fkds-hero__bg" />}
            <div className="fkds-wrap fkds-hero__grid">
              <div>
                <small>{featured ? "Featured campaign" : str(d.profile.nonprofitType)}</small>
                <h1>{featured ? featured.title : d.org.name}</h1>
                <p>{featured ? str(featured.fields.summary) : str(d.profile.missionStatement) || tagline}</p>
                {featured && num(featured.fields.goal) ? <Progress raised={num(featured.fields.raised) ?? 0} goal={num(featured.fields.goal) as number} /> : null}
              </div>
              <div className="fkds-donate">
                <h3>{d.giving ? "Make a gift" : "Get involved"}</h3>
                {d.giving && c.a.give ? (
                  <button type="button" className="fkds-btn fkds-btn--gold" onClick={c.a.give}>
                    <Heart aria-hidden="true" /> Donate
                  </button>
                ) : null}
                <button type="button" className="fkds-btn fkds-btn--light" onClick={() => c.go("contact")}>
                  <Users aria-hidden="true" /> Volunteer
                </button>
              </div>
            </div>
          </div>
          {has("impact") && <Sec tone="tint"><ImpactStats c={c} /></Sec>}
          {has("campaign") && <Sec title="Campaigns" action={<More c={c} page="k:campaign" label="All campaigns" />}><CampaignCards c={c} limit={3} /></Sec>}
          {has("project") && <Sec title="Projects" tone="tint"><Cards c={c} kind="project" items={c.of("project").slice(0, 3)} /></Sec>}
          {has("opportunity") && <Sec title="Volunteer with us"><KindPage c={c} kind="opportunity" /></Sec>}
          {events("Events", "tint", "Register")}
          {has("partner") && <Sec title="Partners"><KindPage c={c} kind="partner" /></Sec>}
          {news()}
          {portal}
        </>
      );
    }

    case "sports":
      return (
        <>
          <div className="fkds-hero fkds-hero--sports">
            <div className="fkds-wrap">
              {has("match") ? (
                <Scoreboard c={c} />
              ) : (
                <div className="fkds-hero__content fkds-hero__content--left">
                  <small>{[str(d.profile.sport), str(d.profile.level)].filter(Boolean).join(" · ")}</small>
                  <h1>{d.org.name}</h1>
                  <p>{tagline}</p>
                </div>
              )}
            </div>
          </div>
          {(has("match") || has("standing")) && (
            <Sec>
              <div className="fkds-split fkds-split--60">
                {has("match") && (
                  <div>
                    <h3>Results & fixtures</h3>
                    <Rows rows={matchRows(c, [...c.of("match")].sort((x, y) => matchTime(y) - matchTime(x)).slice(0, 5)).map((r) => r.slice(1, 4))} />
                  </div>
                )}
                {has("standing") && (
                  <div>
                    <h3>Standings</h3>
                    <StandingsTable c={c} />
                  </div>
                )}
              </div>
            </Sec>
          )}
          {has("player") && <Sec title="Squad" tone="dark"><Players c={c} /></Sec>}
          {has("team") && <Sec title="Teams"><Cards c={c} kind="team" cols={4} /></Sec>}
          {events("Fixtures & tickets", "tint", "Tickets")}
          {d.features.includes("registration") && <Sec><ContactBlock c={c} /></Sec>}
          {portal}
        </>
      );

    case "community":
      return (
        <>
          <div className="fkds-hero fkds-hero--slim">
            <div className="fkds-wrap">
              <h1>{d.org.name}</h1>
              <p>{[tagline, str(d.profile.areaServed)].filter(Boolean).join(" · ")}</p>
            </div>
          </div>
          <div className="fkds-wrap fkds-3col">
            <aside className="fkds-side">
              {Array.isArray(d.profile.interests) && (d.profile.interests as string[]).length > 0 && (
                <div>
                  <h3>Groups</h3>
                  {(d.profile.interests as string[]).map((g) => (
                    <button key={g} type="button" onClick={() => c.go("contact")}>
                      <Users aria-hidden="true" /> {g}
                    </button>
                  ))}
                </div>
              )}
              {str(d.profile.meetingRhythm) && (
                <div>
                  <h3>We meet</h3>
                  <p>{str(d.profile.meetingRhythm)}</p>
                </div>
              )}
            </aside>
            <div className="fkds-feed">
              {d.notices.length === 0 && <p className="fkds-empty">No posts yet.</p>}
              {d.notices.map((n) => (
                <article key={n.id} className="fkds-post">
                  <header>
                    <span className="fkds-avatar">{d.org.initials[0]}</span>
                    <span>
                      <strong>{d.org.name}</strong>
                      <small>{n.date ? new Date(n.date).toLocaleDateString() : ""}</small>
                    </span>
                  </header>
                  <h3>{n.title}</h3>
                  <p>{n.body}</p>
                </article>
              ))}
            </div>
            <aside className="fkds-side">
              {d.events.length > 0 && (
                <div>
                  <h3>Coming up</h3>
                  <EventsList c={c} limit={3} />
                </div>
              )}
              {has("project") && (
                <div>
                  <h3>Projects</h3>
                  {c.of("project").slice(0, 4).map((p) => (
                    <p key={p.id}>
                      {p.title}
                      {str(p.fields.status) ? ` · ${str(p.fields.status)}` : ""}
                    </p>
                  ))}
                </div>
              )}
            </aside>
          </div>
          <Sec tone="tint"><ContactBlock c={c} /></Sec>
          {portal}
        </>
      );

    case "civic":
      return (
        <>
          <div className="fkds-hero fkds-hero--formal">
            <div className="fkds-wrap fkds-hero__grid">
              <div>
                <small>{[str(d.profile.civicType), str(d.profile.jurisdiction)].filter(Boolean).join(" · ")}</small>
                <h1>{d.org.name}</h1>
                <p>{tagline}</p>
                {str(d.profile.chair) && <p>Chair: {str(d.profile.chair)}</p>}
              </div>
              {d.notices.length > 0 && (
                <div className="fkds-notice">
                  <h3>Public notices</h3>
                  {d.notices.slice(0, 3).map((n) => (
                    <p key={n.id}>
                      {n.title}
                      <small>{n.date ? new Date(n.date).toLocaleDateString() : ""}</small>
                    </p>
                  ))}
                </div>
              )}
            </div>
          </div>
          {has("initiative") && <Sec title="Initiatives"><KindPage c={c} kind="initiative" /></Sec>}
          {events("Upcoming public meetings", "tint")}
          {(has("document") || has("directory")) && (
            <Sec>
              <div className="fkds-split">
                {has("document") && (
                  <div>
                    <h3>Documents</h3>
                    <DocsList c={c} kind="document" />
                  </div>
                )}
                {has("directory") && (
                  <div>
                    <h3>Service directory</h3>
                    <KindPage c={c} kind="directory" />
                  </div>
                )}
              </div>
            </Sec>
          )}
          {d.features.includes("requests") && <Sec tone="tint"><ContactBlock c={c} /></Sec>}
          {portal}
        </>
      );

    case "clubs":
      return (
        <>
          <Hero c={c} variant="rev" side={<Pic src={d.heroImage} className="fkds-hero__side" />}>
            <small>{str(d.profile.clubType)}</small>
            <h1>{tagline || d.org.name}</h1>
            <button type="button" className="fkds-btn fkds-btn--gold" onClick={() => c.go("contact")}>
              Become a member
            </button>
          </Hero>
          {has("level") && <Sec title="Membership levels" tone="tint"><Levels c={c} /></Sec>}
          {events("Coming up")}
          {has("highlight") && <Sec title="Member highlights" tone="tint"><Highlights c={c} /></Sec>}
          {Array.isArray(d.profile.committees) && (d.profile.committees as string[]).length > 0 && d.features.includes("committees") && (
            <Sec title="Committees">
              <div className="fkds-chips">
                {(d.profile.committees as string[]).map((x) => (
                  <span key={x}>{x}</span>
                ))}
              </div>
            </Sec>
          )}
          {news()}
          {portal}
        </>
      );

    case "arts":
      return (
        <>
          <div className="fkds-mag">
            <div className="fkds-wrap fkds-mag__grid">
              <div className="fkds-mag__text">
                <small>{[str(d.profile.season), str(d.profile.venue)].filter(Boolean).join(" · ") || str(d.profile.artsType)}</small>
                <h1>{tagline || d.org.name}</h1>
                {has("exhibition") && (
                  <button type="button" className="fkds-btn fkds-btn--light" onClick={() => c.go("k:exhibition")}>
                    See exhibitions
                  </button>
                )}
              </div>
              <Pic src={d.heroImage ?? c.of("exhibition")[0]?.fields.imageUrl} className="fkds-mag__img" />
            </div>
          </div>
          {d.media.length > 0 && <Sec title="Gallery" action={<More c={c} page="media" label="All" />}><Gallery c={c} limit={7} /></Sec>}
          {has("exhibition") && <Sec title="Exhibitions" tone="tint"><Cards c={c} kind="exhibition" cols={2} /></Sec>}
          {has("artist") && (
            <Sec title="Artists">
              <div className="fkds-artists">
                {c.of("artist").map((x, i) => (
                  <div key={x.id}>
                    <Pic src={x.fields.imageUrl} seed={i} />
                    <strong>{x.title}</strong>
                    <small>{str(x.fields.discipline)}</small>
                  </div>
                ))}
              </div>
            </Sec>
          )}
          {events("Performances", "tint", "Tickets")}
          {portal}
        </>
      );

    case "health":
      return <HealthHome c={c} portal={portal} />;

    case "youth":
      return (
        <>
          <Hero c={c} variant="bright" side={<Pic src={d.heroImage} className="fkds-hero__side fkds-hero__side--round" />}>
            <small>{Array.isArray(d.profile.ageGroups) ? `For ages ${(d.profile.ageGroups as string[]).join(", ")}` : str(d.profile.youthType)}</small>
            <h1>{tagline || d.org.name}</h1>
            <button type="button" className="fkds-btn fkds-btn--gold" onClick={() => c.go("contact")}>
              Register a child
            </button>
          </Hero>
          {has("program") && <Sec title="Find a program"><ProgramFinder c={c} /></Sec>}
          {events("Family activities", "tint", "Details")}
          {has("resource") && <Sec title="Family resources"><KindPage c={c} kind="resource" /></Sec>}
          {portal}
        </>
      );

    case "technology":
      return (
        <>
          <div className="fkds-hero fkds-hero--tech">
            <div className="fkds-wrap fkds-hero__grid">
              <div>
                <small>
                  <Code2 aria-hidden="true" /> {Array.isArray(d.profile.focus) ? (d.profile.focus as string[]).join(" · ") : str(d.profile.techType)}
                </small>
                <h1>{tagline || d.org.name}</h1>
                <div className="fkds-hero__btns">
                  {(has("doc") || str(d.profile.docsUrl)) && (
                    <button type="button" className="fkds-btn" onClick={() => (has("doc") ? c.go("k:doc") : window.open(str(d.profile.docsUrl), "_blank", "noopener"))}>
                      Read the docs
                    </button>
                  )}
                  <button type="button" className="fkds-btn fkds-btn--outline" onClick={() => c.go("contact")}>
                    Book a demo
                  </button>
                </div>
              </div>
              {has("product") && (
                <ul className="fkds-code" aria-label="Products">
                  {c.of("product").slice(0, 4).map((p) => (
                    <li key={p.id}>
                      <b>{p.title}</b> {str(p.fields.summary)}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
          {has("solution") && <Sec title="Solutions"><KindPage c={c} kind="solution" /></Sec>}
          {has("product") && <Sec title="Products" tone="tint"><Cards c={c} kind="product" action="Request demo" onAction={() => c.go("contact")} /></Sec>}
          {has("project") && <Sec title="Projects"><Cards c={c} kind="project" items={c.of("project").slice(0, 3)} /></Sec>}
          {events("Workshops", "tint", "Register")}
          {has("job") && <Sec title="Careers"><JobsList c={c} /></Sec>}
          {portal}
        </>
      );

    case "environment":
      return (
        <>
          <div className="fkds-hero fkds-hero--nature">
            {d.heroImage && <img src={d.heroImage} alt="" className="fkds-hero__bg" />}
            <div className="fkds-wrap fkds-hero__content fkds-hero__content--left">
              <small>{Array.isArray(d.profile.focusAreas) ? (d.profile.focusAreas as string[]).join(" · ") : str(d.profile.envType)}</small>
              <h1>{tagline || d.org.name}</h1>
              <button type="button" className="fkds-btn fkds-btn--gold" onClick={() => c.go("contact")}>
                Volunteer
              </button>
            </div>
          </div>
          {has("impact") && <Sec><ImpactStats c={c} /></Sec>}
          {has("project") && (
            <Sec title="Where we work" tone="tint">
              <ProjectMap c={c} />
            </Sec>
          )}
          {has("campaign") && <Sec title="Campaigns"><CampaignCards c={c} limit={3} /></Sec>}
          {events("Activities", "tint", "Join")}
          {news()}
          {portal}
        </>
      );

    default: {
      const tiles: [string, string, string][] = [];
      for (const k of c.kinds) if (has(k.kind) && k.kind !== "page") tiles.push([`k:${k.kind}`, k.plural, `${c.of(k.kind).length}`]);
      c.of("page").forEach((p) => tiles.push([`p:${p.id}`, p.title, "Page"]));
      if (d.events.length) tiles.push(["events", "Events", `${d.events.length} upcoming`]);
      if (d.media.length) tiles.push(["media", "Media", `${d.media.length} items`]);
      if (d.notices.length) tiles.push(["news", "Announcements", `${d.notices.length}`]);
      tiles.push(["contact", "Contact", "Send a message"]);
      return (
        <>
          <div className="fkds-hero fkds-hero--slim">
            <div className="fkds-wrap">
              <h1>{d.org.name}</h1>
              <p>{tagline || str(d.profile.focus)}</p>
            </div>
          </div>
          <div className="fkds-wrap fkds-modules">
            {tiles.map(([key, t, s], i) => (
              <button key={key} type="button" className="fkds-module" onClick={() => c.go(key)}>
                <Pic seed={i} />
                <strong>{t}</strong>
                <small>{s}</small>
              </button>
            ))}
          </div>
          <Sec tone="tint"><ContactBlock c={c} /></Sec>
          {portal}
        </>
      );
    }
  }
}

function HealthHome({ c, portal }: { c: Ctx; portal: ReactNode }) {
  const { d } = c;
  const [q, setQ] = useState("");
  const services = c.of("service");
  const found = services.filter((s) => s.title.toLowerCase().includes(q.toLowerCase()));
  const [pick, setPick] = useState<string | undefined>(undefined);
  return (
    <>
      <div className="fkds-hero fkds-hero--book">
        <div className="fkds-wrap fkds-hero__grid">
          <div>
            <small>
              {d.org.phone ? (
                <>
                  <Phone aria-hidden="true" /> {d.org.phone}
                </>
              ) : (
                str(d.profile.healthType)
              )}
            </small>
            <h1>{d.org.tagline || d.org.name}</h1>
            {hours(d.profile) && (
              <p>
                <Clock aria-hidden="true" /> Open {hours(d.profile)}
              </p>
            )}
            {services.length > 0 && (
              <div className="fkds-search">
                <label>
                  <Search aria-hidden="true" />
                  <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search services" aria-label="Search services" />
                </label>
                <div className="fkds-chips">
                  {found.map((s) => (
                    <button key={s.id} type="button" className={pick === s.title ? "is-on" : ""} onClick={() => setPick(s.title)}>
                      {s.title}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
          {d.features.includes("appointments") && str(d.profile.booking) !== "Phone only" ? (
            <div className="fkds-book">
              <ContactBlock key={pick ?? ""} c={c} initial={pick} />
            </div>
          ) : null}
        </div>
      </div>
      {c.of("specialist").length > 0 && (
        <Sec title="Specialists">
          <Cards c={c} kind="specialist" cols={4} />
        </Sec>
      )}
      {(services.length > 0 || c.of("program").length > 0) && (
        <Sec tone="tint">
          <div className="fkds-split">
            {services.length > 0 && (
              <div>
                <h3>Services</h3>
                <Rows head={["Service", "Duration", "Price"]} rows={services.map((s) => [s.title, str(s.fields.duration), showValue({ key: "p", label: "", type: "money" }, s.fields.price)])} />
              </div>
            )}
            {c.of("program").length > 0 && (
              <div>
                <h3>Wellness programs</h3>
                <Cards c={c} kind="program" pics={false} cols={1} />
              </div>
            )}
          </div>
        </Sec>
      )}
      {c.of("resource").length > 0 && <Sec title="Resources"><KindPage c={c} kind="resource" /></Sec>}
      {d.events.length > 0 && (
        <Sec title="Events">
          <EventsList c={c} limit={3} />
        </Sec>
      )}
      {portal}
    </>
  );
}

/* ============================================================================
   Entry
============================================================================ */

const HEADER: Record<string, string> = {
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

export default function CategoryWebsite({ data, actions, page, go }: { data: SiteData; actions: SiteActions; page: string; go: (page: string) => void }): React.JSX.Element {
  const def = categoryDef(data.category);
  const pages = useMemo(() => sitePages(data), [data]);
  const kinds = useMemo(() => activeKinds(data.category, data.features), [data.category, data.features]);
  const c: Ctx = useMemo(
    () => ({
      d: data,
      a: actions,
      go,
      kinds,
      of: (k: string) => data.items.filter((i) => i.kind === k && kinds.some((x) => x.kind === k)),
      kind: (k: string) => kinds.find((x) => x.kind === k),
    }),
    [data, actions, go, kinds],
  );
  const [open, setOpen] = useState(false);
  const current = pages.find((p) => p.key === page) ?? pages[0];
  const style = { ["--a" as string]: data.color, ["--b" as string]: data.colorDark };

  let body: ReactNode;
  if (current.key === "home") body = <Home c={c} />;
  else if (current.key === "about")
    body = (
      <>
        <PageHead c={c} title={current.label} />
        <Sec>
          <p className="fkds-lead">{str(data.profile.missionStatement) || data.org.description}</p>
          {c.of("impact").length > 0 && <ImpactStats c={c} />}
          <AboutFacts c={c} />
        </Sec>
      </>
    );
  else if (current.key.startsWith("k:")) {
    const kind = current.key.slice(2);
    body = (
      <>
        <PageHead c={c} title={current.label} />
        <Sec>
          <KindPage c={c} kind={kind} />
        </Sec>
      </>
    );
  } else if (current.key.startsWith("p:")) {
    const it = data.items.find((i) => `p:${i.id}` === current.key);
    body = (
      <>
        <PageHead c={c} title={current.label} />
        <Sec>
          <div className="fkds-prose">
            {str(it?.fields.body)
              .split(/\n{2,}/)
              .map((para, i) => (
                <p key={i}>{para}</p>
              ))}
          </div>
        </Sec>
      </>
    );
  } else if (current.key === "events")
    body = (
      <>
        <PageHead c={c} title={current.label} />
        <Sec>
          <EventsList c={c} action={def.layout === "sports" || def.layout === "arts" ? "Tickets" : "Details"} />
        </Sec>
      </>
    );
  else if (current.key === "news")
    body = (
      <>
        <PageHead c={c} title={current.label} />
        <Sec>
          <Notices c={c} />
        </Sec>
      </>
    );
  else if (current.key === "media")
    body = (
      <>
        <PageHead c={c} title={current.label} />
        <Sec>
          <Gallery c={c} />
        </Sec>
      </>
    );
  else
    body = (
      <>
        <PageHead c={c} title={current.label} sub={data.org.address || data.org.city || undefined} />
        <Sec>
          <ContactBlock c={c} />
        </Sec>
      </>
    );

  return (
    <div className={`fkds fkds--${def.layout}`} style={style}>
      <header className={`fkds-head fkds-head--${HEADER[def.layout] ?? "clean"}`}>
        <div className="fkds-wrap fkds-head__inner">
          <button type="button" className="fkds-brand" onClick={() => go("home")}>
            {data.org.logoUrl ? <img className="fkds-logo" src={data.org.logoUrl} alt="" /> : <span className="fkds-logo">{data.org.initials}</span>}
            <span>
              <strong>{data.org.name}</strong>
              {data.org.city && <small>{data.org.city}</small>}
            </span>
          </button>
          <button type="button" className="fkds-head__toggle" aria-expanded={open} aria-label="Menu" onClick={() => setOpen((v) => !v)}>
            ☰
          </button>
          <nav className={"fkds-head__nav" + (open ? " is-open" : "")} aria-label={data.org.name}>
            {pages.map((p) => (
              <button key={p.key} type="button" className={p.key === current.key ? "is-on" : ""} aria-current={p.key === current.key ? "page" : undefined} onClick={() => (go(p.key), setOpen(false))}>
                {p.label}
              </button>
            ))}
          </nav>
        </div>
      </header>
      <main>{body}</main>
      <footer className="fkds-foot">
        <div className="fkds-wrap fkds-foot__grid">
          <div>
            <strong>{data.org.name}</strong>
            <p>{data.org.tagline}</p>
          </div>
          {(data.org.email || data.org.phone || data.org.address || data.org.city) && (
            <div>
              <strong>Contact</strong>
              <p>
                {[data.org.email, data.org.phone, data.org.address || data.org.city].filter(Boolean).map((x, i) => (
                  <span key={i}>
                    {x}
                    <br />
                  </span>
                ))}
              </p>
            </div>
          )}
          <div>
            <strong>Powered by Fockis Organizations</strong>
            <p>{data.demo ? "Fictional demonstration organization." : "Organization website"}</p>
          </div>
        </div>
      </footer>
    </div>
  );
}

function AboutFacts({ c }: { c: Ctx }) {
  const def = categoryDef(c.d.category);
  const rows = def.profile
    .filter((f) => !f.private && f.type !== "textarea")
    .map((f) => [f.label, showValue(f, c.d.profile[f.key])])
    .filter(([, v]) => v);
  if (!rows.length) return null;
  return <Rows rows={rows} />;
}
