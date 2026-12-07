import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  BookOpen,
  Bug,
  CalendarDays,
  ChevronRight,
  CircleHelp,
  ClipboardList,
  Flame,
  Layers,
  Loader2,
  MessageCircleMore,
  Search,
  ShieldCheck,
  Ticket,
  type LucideIcon,
} from "lucide-react";

import HelpShell from "../components/HelpShell";
import { LiveChatPanel, SystemStatusPanel } from "../components/SupportPanels";
import { TOPIC_ICONS } from "../components/helpIcons";
import { HELP_TOPICS } from "../data/helpTopics";
import { useHelpQuery } from "../hooks/useHelpQuery";
import { useHelpUser } from "../hooks/useHelpUser";
import { supportApi } from "../services/supportApi";
import { ssApi, type HubData, type SearchResult } from "../../services-support/ssApi";
import { SsIcon } from "../../services-support/ssIcons";

/* ------------------------------------------------------------ availability */

const AVAIL_TONE: Record<string, "green" | "amber" | "red" | "blue" | "gray"> = {
  available_now: "green",
  closes_soon: "amber",
  opens_soon: "blue",
  by_appointment: "blue",
  fully_booked_today: "amber",
  temporarily_unavailable: "red",
  unavailable: "gray",
};

function availabilityText(a: NonNullable<HubData["availability"]>): string {
  switch (a.state) {
    case "available_now":
      return "Support open now";
    case "closes_soon":
      return a.label; // "Closes in 40 minutes"
    case "opens_soon":
      return a.label; // "Opens in 2 hours"
    case "temporarily_unavailable":
      return "Temporarily closed";
    case "by_appointment":
      return "Available by appointment";
    case "fully_booked_today":
      return "Fully booked today";
    default:
      return "Closed now";
  }
}

function AvailabilityCard({ hub }: { hub: HubData | null }) {
  const a = hub?.availability ?? null;
  if (!hub) {
    return (
      <div className="fk-hub-avail" aria-busy="true">
        <Loader2 className="fk-hub-spin" size={18} aria-hidden="true" /> Checking support hours…
      </div>
    );
  }
  // Hours not published by the team: no invented "open" status.
  if (!a || !a.enabled) {
    return (
      <div className="fk-hub-avail">
        <strong>Contact Fockis Support</strong>
        <span>Send us a message anytime — replies arrive in My Support Tickets.</span>
        <Link to="/help/contact" className="fk-hub-avail__link">
          Contact support <ArrowRight size={14} aria-hidden="true" />
        </Link>
      </div>
    );
  }
  const tone = AVAIL_TONE[a.state] ?? "gray";
  const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <div className="fk-hub-avail" role="status">
      <strong className={`fk-hub-avail__state fk-hub-avail__state--${tone}`}>
        <i aria-hidden="true" /> {availabilityText(a)}
      </strong>
      {a.state === "temporarily_unavailable" && a.message && <span>{a.message}</span>}
      {a.schedule.map((line) => (
        <span key={line}>
          {line} ({a.zone})
        </span>
      ))}
      {localZone !== a.timeZone && a.schedule.length > 0 && <small>Hours are shown in the support team's time zone ({a.timeZone.replace(/_/g, " ")}).</small>}
      <Link to="/help/contact" className="fk-hub-avail__link">
        Contact support <ArrowRight size={14} aria-hidden="true" />
      </Link>
    </div>
  );
}

/* ----------------------------------------------------------------- search */

function HubSearch() {
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [res, setRes] = useState<SearchResult[] | null>(null);
  const [busy, setBusy] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    window.clearTimeout(timer.current);
    const term = q.trim();
    if (term.length < 2) {
      setRes(null);
      return;
    }
    timer.current = window.setTimeout(() => {
      setBusy(true);
      ssApi
        .search(term)
        .then((r) => setRes(r.results.slice(0, 8)))
        .catch(() => setRes([]))
        .finally(() => setBusy(false));
    }, 300);
    return () => window.clearTimeout(timer.current);
  }, [q]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const term = q.trim();
    if (term) navigate(`/services?q=${encodeURIComponent(term)}`);
  };

  return (
    <div className="fk-hub-search-wrap">
      <form className="fk-hub-search" role="search" onSubmit={submit}>
        <Search size={20} aria-hidden="true" />
        <input type="search" value={q} maxLength={80} onChange={(e) => setQ(e.target.value)} placeholder="Search services, support and assistance…" aria-label="Search services, support and help articles" />
        <button type="submit">
          <Search size={17} aria-hidden="true" /> Search
        </button>
      </form>
      {q.trim().length >= 2 && (
        <div className="fk-hub-results" role="region" aria-live="polite" aria-label="Search results">
          {busy && !res && <p>Searching…</p>}
          {res && !res.length && (
            <p>
              Nothing found for “{q.trim()}”. <Link to={`/help/articles?q=${encodeURIComponent(q.trim())}`}>Search the Help Center</Link> or <Link to="/help/contact">contact support</Link>.
            </p>
          )}
          {res && res.length > 0 && (
            <ul>
              {res.map((r) => (
                <li key={`${r.type}-${r.id}`}>
                  <Link to={r.to}>
                    <span className="fk-hub-results__type">{r.type === "service" ? "Service" : r.type === "faq" ? "FAQ" : "Article"}</span>
                    <strong>{r.title}</strong>
                    {r.snippet && <span>{r.snippet}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ page */

interface QuickCard {
  to: string;
  title: string;
  icon: LucideIcon;
  tone: string;
  count?: number;
  countLabel?: string;
  /** Informational counts are blue; things needing attention are red. */
  info?: boolean;
  show: boolean;
}

const HELP_LINKS: { to: string; title: string; icon: LucideIcon }[] = [
  { to: "/help/articles", title: "Help Center", icon: BookOpen },
  { to: "/help/faq", title: "Frequently Asked Questions", icon: CircleHelp },
  { to: "/help/report-problem", title: "Report a Problem", icon: Bug },
  { to: "/help/safety", title: "Safety & Security", icon: ShieldCheck },
];

/** /help — Fockis Help & Support home. */
export default function HelpSupportPage() {
  const { user } = useHelpUser();
  const overview = useHelpQuery(() => supportApi.overview(), [user?.username], { enabled: Boolean(user) });
  const hubQ = useHelpQuery(() => ssApi.hub(), [user?.username]);
  const hub = hubQ.data;
  const unread = overview.data?.unreadTickets ?? 0;
  const mine = hub?.mine ?? null;
  const bookingOn = Boolean(hub?.availability?.enabled) && !["unavailable", "temporarily_unavailable"].includes(String(hub?.availability?.state));

  const quick: QuickCard[] = [
    { to: "/help/tickets", title: "My Support Tickets", icon: Ticket, tone: "purple", count: unread, countLabel: "new replies", show: true },
    { to: "/support/my-requests", title: "My Service Requests", icon: ClipboardList, tone: "blue", count: mine ? mine.awaitingYou + mine.unread : 0, countLabel: "need your attention", show: true },
    { to: "/support/consultations", title: "Book an Appointment", icon: CalendarDays, tone: "blue", count: mine?.upcomingAppointments ?? 0, countLabel: "upcoming", info: true, show: bookingOn },
    { to: "/help/chat", title: "Live Chat Support", icon: MessageCircleMore, tone: "green", show: true },
    { to: "/support/track", title: "Track a Request", icon: Search, tone: "amber", show: !user },
  ];

  return (
    <HelpShell>
      <div className="fk-hub">
        <section className="fk-hub-hero" aria-labelledby="hub-title">
          <svg className="fk-hub-hero__swoosh" viewBox="0 0 1200 200" preserveAspectRatio="none" aria-hidden="true">
            <path d="M1200 40 C 1000 170, 760 120, 520 200 L 1200 200 Z" fill="#f5b70f" opacity="0.9" />
            <path d="M1200 90 C 1040 190, 860 160, 700 200 L 1200 200 Z" fill="#ffffff" opacity="0.18" />
          </svg>
          <div className="fk-hub-hero__text">
            <h1 id="hub-title">Fockis Help &amp; Support</h1>
            <p>Professional assistance for individuals, businesses and organizations.</p>
            <HubSearch />
          </div>
          <AvailabilityCard hub={hub} />
        </section>

        <div className="fk-hub-grid">
          <div className="fk-hub-maincol">
            <nav className="fk-hub-quick" aria-label="Quick actions">
              {quick
                .filter((c) => c.show)
                .map((c) => (
                  <Link key={c.to} to={c.to} className="fk-hub-quick__card">
                    <span className={`fk-hub-quick__icon fk-hub-quick__icon--${c.tone}`}>
                      <c.icon size={28} strokeWidth={1.9} aria-hidden="true" />
                    </span>
                    <strong>{c.title}</strong>
                    {Boolean(c.count) && (
                      <span className={`fk-hub-count${c.info ? " fk-hub-count--info" : ""}`} aria-label={`${c.count} ${c.countLabel}`}>
                        {c.count}
                      </span>
                    )}
                  </Link>
                ))}
            </nav>

            <section className="fk-hub-panel" aria-labelledby="hub-services">
              <div className="fk-hub-panel__head">
                <h2 id="hub-services">
                  <Layers size={24} aria-hidden="true" /> Explore Our Services
                </h2>
                <Link to="/services" className="fk-help-link">
                  View All Services <ArrowRight size={16} aria-hidden="true" />
                </Link>
              </div>
              {!hub && !hubQ.error && <p className="fk-hub-muted">Loading services…</p>}
              {hubQ.error && <p className="fk-hub-muted">Services could not be loaded. <Link to="/services">Open the service catalog</Link>.</p>}
              {hub && (hub.categories.length > 0 || hub.uncategorized > 0) && (
                <div className="fk-hub-cats">
                  {hub.categories.map((c) => (
                    <Link key={c.id} to={`/services?category=${c.slug}`} className="fk-hub-cat">
                      <span className="fk-hub-cat__icon" aria-hidden="true">
                        <SsIcon name={c.icon} size={26} />
                      </span>
                      <span className="fk-hub-cat__text">
                        <strong>{c.name}</strong>
                        {c.description && <span>{c.description}</span>}
                      </span>
                      <ChevronRight size={20} aria-hidden="true" />
                    </Link>
                  ))}
                  {hub.uncategorized > 0 && (
                    <Link to="/services?category=other" className="fk-hub-cat">
                      <span className="fk-hub-cat__icon" aria-hidden="true">
                        <SsIcon name="grid" size={26} />
                      </span>
                      <span className="fk-hub-cat__text">
                        <strong>{hub.categories.length ? "More Services" : "Our Services"}</strong>
                        <span>
                          {hub.uncategorized} professional service{hub.uncategorized === 1 ? "" : "s"}
                        </span>
                      </span>
                      <ChevronRight size={20} aria-hidden="true" />
                    </Link>
                  )}
                </div>
              )}
              {hub && !hub.categories.length && !hub.uncategorized && <p className="fk-hub-muted">Our professional services will be listed here soon.</p>}
            </section>

            <section className="fk-hub-custom" aria-labelledby="hub-custom">
              <ShieldCheck className="fk-hub-custom__icon" size={40} aria-hidden="true" />
              <div>
                <h2 id="hub-custom">Need a Custom Service?</h2>
                <p>Can't find the service you need? Submit a request and our team will contact you.</p>
              </div>
              <Link to="/services/request?custom=1" className="fk-hub-custom__btn">
                + Request a Custom Service
              </Link>
            </section>

            <section className="fk-hub-panel" aria-labelledby="hub-topics">
              <div className="fk-hub-panel__head">
                <h2 id="hub-topics">
                  <BookOpen size={24} aria-hidden="true" /> Browse Help Topics
                </h2>
                <Link to="/help/topics" className="fk-help-link">
                  View All Topics <ArrowRight size={16} aria-hidden="true" />
                </Link>
              </div>
              <div className="fk-hub-links">
                {HELP_LINKS.map((l) => (
                  <Link key={l.to} to={l.to}>
                    <l.icon size={18} aria-hidden="true" /> {l.title}
                  </Link>
                ))}
              </div>
              <div className="fk-help-topics__grid">
                {HELP_TOPICS.map((topic) => {
                  const Icon = TOPIC_ICONS[topic.id];
                  return (
                    <Link key={topic.id} to={`/help/topics/${topic.id}`} className="fk-help-topic">
                      <span className="fk-help-topic__icon">
                        <Icon size={26} strokeWidth={1.9} />
                      </span>
                      <span className="fk-help-topic__text">
                        <strong>{topic.title}</strong>
                        <span>{topic.description}</span>
                      </span>
                      <ChevronRight className="fk-help-chevron" size={20} aria-hidden="true" />
                    </Link>
                  );
                })}
              </div>
            </section>
          </div>

          <aside className="fk-hub-side" aria-label="Your support">
            <section className="fk-hub-panel" aria-labelledby="hub-mine">
              <div className="fk-hub-panel__head">
                <h2 id="hub-mine">
                  <Ticket size={22} aria-hidden="true" /> My Requests
                </h2>
                {mine && mine.open > 0 && <span className="fk-hub-count fk-hub-count--blue">{mine.open}</span>}
              </div>
              {!user && (
                <p className="fk-hub-muted">
                  <Link to="/login?returnTo=%2Fhelp">Sign in</Link> to see your requests, or <Link to="/support/track">track a request</Link> with its reference number.
                </p>
              )}
              {user && mine && !mine.recent.length && <p className="fk-hub-muted">You have no service requests yet.</p>}
              {mine && mine.recent.length > 0 && (
                <ul className="fk-hub-mine">
                  {mine.recent.map((r) => (
                    <li key={r.id}>
                      <Link to={`/support/my-requests/${r.id}`}>
                        <b>{r.reference}</b>
                        <span>{r.title}</span>
                        <em className={`fk-hub-status fk-hub-status--${r.status}`}>{r.statusLabel}</em>
                        <ChevronRight size={16} aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              {user && (
                <div className="fk-hub-mine__links">
                  <Link to="/support/my-requests">All service requests</Link>
                  <Link to="/help/tickets">Support tickets{unread ? ` (${unread} new)` : ""}</Link>
                </div>
              )}
            </section>

            {hub && hub.popular.length > 0 && (
              <section className="fk-hub-panel" aria-labelledby="hub-popular">
                <div className="fk-hub-panel__head">
                  <h2 id="hub-popular">
                    <Flame size={22} aria-hidden="true" className="fk-hub-flame" /> Popular Services
                  </h2>
                </div>
                <ul className="fk-hub-popular">
                  {hub.popular.map((s) => (
                    <li key={s.id}>
                      <Link to={`/services/${s.slug}`}>
                        <SsIcon name={s.icon} size={18} /> <span>{s.name}</span>
                        <ChevronRight size={16} aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <LiveChatPanel overview={overview.data} signedIn={Boolean(user)} />
            <SystemStatusPanel />
          </aside>
        </div>
      </div>
    </HelpShell>
  );
}
