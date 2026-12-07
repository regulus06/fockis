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
  KeyRound,
  Loader2,
  MessageCircleMore,
  Monitor,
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
import { useFockisTranslation } from "../../../i18n/useFockisTranslation";
import RemoteAssistCard from "../remote/RemoteAssistCard";
import { remoteApi } from "../remote/remoteApi";
import { remoteText, type RT } from "../remote/remoteI18n";
import "../styles/RemoteAssist.scss";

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

function availabilityText(a: NonNullable<HubData["availability"]>, t: RT): string {
  switch (a.state) {
    case "available_now":
      return t("openNow");
    case "closes_soon":
      return a.label; // "Closes in 40 minutes"
    case "opens_soon":
      return a.label; // "Opens in 2 hours"
    case "temporarily_unavailable":
      return t("tempClosed");
    case "by_appointment":
      return t("byAppt");
    case "fully_booked_today":
      return t("fullyBooked");
    default:
      return t("closedNow");
  }
}

function AvailabilityCard({ hub, t }: { hub: HubData | null; t: RT }) {
  const a = hub?.availability ?? null;
  if (!hub) {
    return (
      <div className="fk-hub-avail" aria-busy="true">
        <Loader2 className="fk-hub-spin" size={18} aria-hidden="true" /> {t("checkingHours")}
      </div>
    );
  }
  // Hours not published by the team: no invented "open" status.
  if (!a || !a.enabled) {
    return (
      <div className="fk-hub-avail">
        <strong>{t("contactTitle")}</strong>
        <span>{t("contactText")}</span>
        <Link to="/help/contact" className="fk-hub-avail__link">
          {t("contactLink")} <ArrowRight size={14} aria-hidden="true" />
        </Link>
      </div>
    );
  }
  const tone = AVAIL_TONE[a.state] ?? "gray";
  const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <div className="fk-hub-avail" role="status">
      <strong className={`fk-hub-avail__state fk-hub-avail__state--${tone}`}>
        <i aria-hidden="true" /> {availabilityText(a, t)}
      </strong>
      {a.state === "temporarily_unavailable" && a.message && <span>{a.message}</span>}
      {a.schedule.map((line) => (
        <span key={line}>
          {line} ({a.zone})
        </span>
      ))}
      {localZone !== a.timeZone && a.schedule.length > 0 && <small>{t("hoursZoneNote", { zone: a.timeZone.replace(/_/g, " ") })}</small>}
      <Link to="/help/contact" className="fk-hub-avail__link">
        {t("contactLink")} <ArrowRight size={14} aria-hidden="true" />
      </Link>
    </div>
  );
}

/* ----------------------------------------------------------------- search */

function HubSearch({ t }: { t: RT }) {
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
        <input type="search" value={q} maxLength={80} onChange={(e) => setQ(e.target.value)} placeholder={t("searchPh")} aria-label={t("searchPh")} />
        <button type="submit">
          <Search size={17} aria-hidden="true" /> {t("searchBtn")}
        </button>
      </form>
      {q.trim().length >= 2 && (
        <div className="fk-hub-results" role="region" aria-live="polite" aria-label="Search results">
          {busy && !res && <p>{t("searching")}</p>}
          {res && !res.length && (
            <p>
              {t("nothingFound", { q: q.trim() })} <Link to={`/help/articles?q=${encodeURIComponent(q.trim())}`}>{t("searchHelpCenter")}</Link> · <Link to="/help/contact">{t("contactLink")}</Link>
            </p>
          )}
          {res && res.length > 0 && (
            <ul>
              {res.map((r) => (
                <li key={`${r.type}-${r.id}`}>
                  <Link to={r.to}>
                    <span className="fk-hub-results__type">{r.type === "service" ? t("typeService") : r.type === "faq" ? t("typeFaq") : t("typeArticle")}</span>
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

const HELP_LINKS: { to: string; key: "linkHelpCenter" | "linkFaq" | "linkReport" | "linkSafety"; icon: LucideIcon }[] = [
  { to: "/help/articles", key: "linkHelpCenter", icon: BookOpen },
  { to: "/help/faq", key: "linkFaq", icon: CircleHelp },
  { to: "/help/report-problem", key: "linkReport", icon: Bug },
  { to: "/help/safety", key: "linkSafety", icon: ShieldCheck },
];

/** /help — Fockis Help & Support home. */
export default function HelpSupportPage() {
  const { user } = useHelpUser();
  const { language } = useFockisTranslation();
  const t = remoteText(language);
  const remoteQ = useHelpQuery(() => remoteApi.info(), [user?.username]);
  const remote = remoteQ.data;
  const overview = useHelpQuery(() => supportApi.overview(), [user?.username], { enabled: Boolean(user) });
  const hubQ = useHelpQuery(() => ssApi.hub(), [user?.username]);
  const hub = hubQ.data;
  const unread = overview.data?.unreadTickets ?? 0;
  const mine = hub?.mine ?? null;
  const bookingOn = Boolean(hub?.availability?.enabled) && !["unavailable", "temporarily_unavailable"].includes(String(hub?.availability?.state));

  const quick: QuickCard[] = [
    { to: "/help/tickets", title: t("quickTickets"), icon: Ticket, tone: "purple", count: unread, countLabel: t("newReplies"), show: true },
    { to: "/support/my-requests", title: t("quickRequests"), icon: ClipboardList, tone: "blue", count: mine ? mine.awaitingYou + mine.unread : 0, countLabel: t("needAttention"), show: true },
    { to: "/help/devices", title: t("quickDevices"), icon: Monitor, tone: "blue", show: Boolean(user) },
    { to: "/help/access-requests", title: t("quickAccess"), icon: KeyRound, tone: "amber", count: remote?.counts.pendingRequests ?? 0, countLabel: t("pendingCount"), show: Boolean(user) },
    { to: "/support/consultations", title: t("quickBook"), icon: CalendarDays, tone: "blue", count: mine?.upcomingAppointments ?? 0, countLabel: t("upcoming"), info: true, show: bookingOn },
    { to: "/help/chat", title: t("quickChat"), icon: MessageCircleMore, tone: "green", show: true },
    { to: "/support/track", title: t("quickTrack"), icon: Search, tone: "amber", show: !user },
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
            <h1 id="hub-title">{t("heroTitle")}</h1>
            <p>{t("heroSub")}</p>
            <HubSearch t={t} />
          </div>
          <AvailabilityCard hub={hub} t={t} />
        </section>

        <div className="fk-hub-grid">
          <div className="fk-hub-maincol">
            {/* Smaller screens: Remote Assist sits near the top instead of at the end of the side column. */}
            <RemoteAssistCard info={remote ?? null} t={t} signedIn={Boolean(user)} placement="inline" />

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
                  <Layers size={24} aria-hidden="true" /> {t("explore")}
                </h2>
                <Link to="/services" className="fk-help-link">
                  {t("viewAll")} <ArrowRight size={16} aria-hidden="true" />
                </Link>
              </div>
              {!hub && !hubQ.error && <p className="fk-hub-muted">{t("loadingServices")}</p>}
              {hubQ.error && (
                <p className="fk-hub-muted">
                  {t("servicesError")} <Link to="/services">{t("openCatalog")}</Link>
                </p>
              )}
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
                        <strong>{hub.categories.length ? t("moreServices") : t("ourServices")}</strong>
                        <span>{t("nServices", { n: hub.uncategorized })}</span>
                      </span>
                      <ChevronRight size={20} aria-hidden="true" />
                    </Link>
                  )}
                </div>
              )}
              {hub && !hub.categories.length && !hub.uncategorized && <p className="fk-hub-muted">{t("servicesSoon")}</p>}
            </section>

            <section className="fk-hub-custom" aria-labelledby="hub-custom">
              <ShieldCheck className="fk-hub-custom__icon" size={40} aria-hidden="true" />
              <div>
                <h2 id="hub-custom">{t("customTitle")}</h2>
                <p>{t("customText")}</p>
              </div>
              <Link to="/services/request?custom=1" className="fk-hub-custom__btn">
                + {t("customBtn")}
              </Link>
            </section>

            <section className="fk-hub-panel" aria-labelledby="hub-topics">
              <div className="fk-hub-panel__head">
                <h2 id="hub-topics">
                  <BookOpen size={24} aria-hidden="true" /> {t("topics")}
                </h2>
                <Link to="/help/topics" className="fk-help-link">
                  {t("viewTopics")} <ArrowRight size={16} aria-hidden="true" />
                </Link>
              </div>
              <div className="fk-hub-links">
                {HELP_LINKS.map((l) => (
                  <Link key={l.to} to={l.to}>
                    <l.icon size={18} aria-hidden="true" /> {t(l.key)}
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

          <aside className="fk-hub-side" aria-label={t("myRequests")}>
            <RemoteAssistCard info={remote ?? null} t={t} signedIn={Boolean(user)} />

            <section className="fk-hub-panel" aria-labelledby="hub-mine">
              <div className="fk-hub-panel__head">
                <h2 id="hub-mine">
                  <Ticket size={22} aria-hidden="true" /> {t("myRequests")}
                </h2>
                {mine && mine.open > 0 && <span className="fk-hub-count fk-hub-count--blue">{mine.open}</span>}
              </div>
              {!user && (
                <p className="fk-hub-muted">
                  {t("signInToSee")} <Link to="/login?returnTo=%2Fhelp">{t("signIn")}</Link> · <Link to="/support/track">{t("quickTrack")}</Link>
                </p>
              )}
              {user && mine && !mine.recent.length && <p className="fk-hub-muted">{t("noRequests")}</p>}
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
                  <Link to="/support/my-requests">{t("allRequests")}</Link>
                  <Link to="/help/tickets">
                    {t("supportTickets")}
                    {unread ? ` (${unread})` : ""}
                  </Link>
                </div>
              )}
            </section>

            {hub && hub.popular.length > 0 && (
              <section className="fk-hub-panel" aria-labelledby="hub-popular">
                <div className="fk-hub-panel__head">
                  <h2 id="hub-popular">
                    <Flame size={22} aria-hidden="true" className="fk-hub-flame" /> {t("popular")}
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
