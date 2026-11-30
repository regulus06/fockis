/**
 * InviteLandingPage — /invite/:token (public, no account needed).
 *
 * The guest sees the organization, who invited them, what they are invited to
 * and can accept, register quickly, register as a visitor (Connect), go to the
 * event's own registration, or decline. Opening the page is only a link open:
 * never an invitation, a visit or attendance. Everything here is served and
 * enforced by the API (state of the event, field rules, attribution).
 */

import { useEffect, useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  Baby,
  BookOpen,
  CalendarDays,
  Car,
  Check,
  ChevronDown,
  CircleHelp,
  CirclePlay,
  ClipboardList,
  Clock,
  Coffee,
  Dumbbell,
  ExternalLink,
  GraduationCap,
  HandHeart,
  Handshake,
  Headphones,
  Heart,
  Info,
  LayoutGrid,
  Loader2,
  Mail,
  Map as MapIcon,
  MapPin,
  MessageCircle,
  Monitor,
  Music,
  Phone,
  Presentation,
  Radio,
  Smile,
  Ticket,
  Trophy,
  UserPlus,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";

import { ChurchApiError } from "../api/organizationApi";
import FockisFMark from "../ui/FockisFMark";
import { invitationsApi, rememberInvite, type PublicInvitePage, type RespondResult } from "./invitationsApi";
import InviteConfirmation from "./public/InviteConfirmation";
import InviteForm from "./public/InviteForm";
import { PublicOrganizationOpeningStatus, PublicScheduleProvider } from "../schedules/public/PublicScheduleParts";
import { formatDay, formatTimeRange } from "./public/inviteCalendar";
import { LANGS, LOCALE, initialLang, saveLang, translator, type Key, type Lang, type T } from "./public/inviteI18n";
import "./invite.scss";

const ICONS: Record<string, LucideIcon> = {
  music: Music,
  book: BookOpen,
  users: Users,
  coffee: Coffee,
  baby: Baby,
  car: Car,
  map: MapIcon,
  cap: GraduationCap,
  help: CircleHelp,
  handshake: Handshake,
  presentation: Presentation,
  chat: MessageCircle,
  monitor: Monitor,
  heart: Heart,
  hands: HandHeart,
  dumbbell: Dumbbell,
  smile: Smile,
  info: Info,
  trophy: Trophy,
};

const TOKEN_RE = /^[A-Za-z0-9_-]{8,64}$/;

type Failure = { reason: "invalid" | "expired" | "revoked" | "organization" | "disabled" | "error"; organizationId?: string };

function failureOf(e: unknown): Failure {
  if (e instanceof ChurchApiError && e.status === 404) {
    const d = (e.details ?? {}) as { reason?: string; organizationId?: string };
    const reason = ["expired", "revoked", "organization", "disabled"].includes(String(d.reason)) ? (d.reason as Failure["reason"]) : "invalid";
    return { reason, organizationId: typeof d.organizationId === "string" ? d.organizationId : undefined };
  }
  return { reason: "error" };
}

const FAILURE_KEY: Record<Failure["reason"], Key> = { invalid: "invalid", expired: "expired", revoked: "revoked", organization: "orgUnavailable", disabled: "disabledInvites", error: "error" };
const STATE_KEY: Record<string, Key> = { cancelled: "eventCancelled", ended: "eventEnded", full: "eventFull", closed: "eventClosed", not_open: "eventNotOpen" };

/* ------------------------------------------------------------------ shell */

function GoldWave(): React.JSX.Element {
  return (
    <svg className="fiv-wave" viewBox="0 0 1440 120" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 70 C 360 130 700 -10 1080 40 C 1250 62 1360 40 1440 20 L1440 120 L0 120 Z" fill="#f4f7fc" />
      <path d="M0 62 C 360 120 700 -18 1080 32 C 1250 54 1360 32 1440 12" fill="none" stroke="url(#fivGold)" strokeWidth="9" strokeLinecap="round" />
      <defs>
        <linearGradient id="fivGold" x1="0" x2="1">
          <stop offset="0" stopColor="#f6d77a" />
          <stop offset="0.5" stopColor="#d4a11e" />
          <stop offset="1" stopColor="#f3c84b" />
        </linearGradient>
      </defs>
    </svg>
  );
}

function TopBar({ lang, setLang, t }: { lang: Lang; setLang: (l: Lang) => void; t: T }): React.JSX.Element {
  return (
    <div className="fiv-top">
      <Link to="/organizations" className="fiv-brand" aria-label="Fockis Organizations">
        <FockisFMark size={34} />
        <span>
          <strong>Fockis</strong>
          <small>Organizations</small>
        </span>
      </Link>
      <label className="fiv-lang">
        <span className="fiv-sr">{t("language")}</span>
        <select value={lang} onChange={(e) => setLang(e.target.value as Lang)}>
          {LANGS.map((l) => (
            <option key={l.code} value={l.code} title={l.name}>
              {l.label}
            </option>
          ))}
        </select>
        <ChevronDown aria-hidden="true" />
      </label>
    </div>
  );
}

function Hero({ page, lang, setLang, t }: { page: PublicInvitePage | null; lang: Lang; setLang: (l: Lang) => void; t: T }): React.JSX.Element {
  const org = page?.organization;
  const tagline = (org?.tagline ?? "")
    .split(/\s*[•·|]\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
  return (
    <header className={`fiv-hero${org?.coverUrl ? " fiv-hero--photo" : ""}`} style={org?.coverUrl ? { backgroundImage: `url("${org.coverUrl.replace(/"/g, "%22")}")` } : undefined}>
      <div className="fiv-hero__shade" aria-hidden="true" />
      <TopBar lang={lang} setLang={setLang} t={t} />
      {org && (
        <Link to={org.path} className="fiv-hero__org">
          {org.logoUrl ? <img src={org.logoUrl} alt="" /> : <span className="fiv-hero__initial">{org.name.charAt(0)}</span>}
          <span>
            <strong>{org.name}</strong>
            {tagline.length > 0 && (
              <span className="fiv-hero__tag">
                {tagline.map((x, i) => (
                  <span key={i}>{x}</span>
                ))}
              </span>
            )}
          </span>
        </Link>
      )}
      <GoldWave />
    </header>
  );
}

/* --------------------------------------------------------------- the page */

export default function InviteLandingPage(): React.JSX.Element {
  const { token = "" } = useParams<{ token: string }>();
  const [params] = useSearchParams();
  const rParam = params.get("r") ?? undefined;
  const r = rParam && /^[A-Za-z0-9_-]{16,64}$/.test(rParam) ? rParam : undefined;

  const [lang, setLangState] = useState<Lang>(initialLang);
  const t = useMemo(() => translator(lang), [lang]);
  const locale = LOCALE[lang];
  const setLang = (l: Lang) => {
    setLangState(l);
    saveLang(l);
  };

  const [page, setPage] = useState<PublicInvitePage | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState<RespondResult | null>(null);
  const [dialog, setDialog] = useState<"accept" | "decline" | null>(null);
  const [declined, setDeclined] = useState(false);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    if (!TOKEN_RE.test(token)) {
      setFailure({ reason: "invalid" });
      return;
    }
    const c = new AbortController();
    setFailure(null);
    invitationsApi
      .page(token, r, c.signal)
      .then((d) => {
        if (c.signal.aborted) return;
        setPage(d);
        setDeclined(Boolean(d.personal?.declined));
        rememberInvite(d.organization.id, token, r);
        void invitationsApi.open(token, r).catch(() => undefined);
        document.title = `${d.inviter ? `${d.inviter.name} — ` : ""}${d.organization.name} · Fockis`;
      })
      .catch((e) => {
        if (!c.signal.aborted) setFailure(failureOf(e));
      });
    return () => c.abort();
  }, [token, r, reload]);

  /* ---------- unavailable */
  if (failure) {
    return (
      <div className="fiv-page">
        <Hero page={null} lang={lang} setLang={setLang} t={t} />
        <main className="fiv-narrow">
          <section className="fiv-card fiv-state" role="alert">
            <span className="fiv-state__icon" aria-hidden="true">
              <Info />
            </span>
            <h1>{t("unavailable")}</h1>
            <p>{t(FAILURE_KEY[failure.reason])}</p>
            <div className="fiv-state__actions">
              {failure.reason === "error" && (
                <button type="button" className="fiv-btn fiv-btn--primary" onClick={() => setReload((x) => x + 1)}>
                  {t("tryAgain")}
                </button>
              )}
              {failure.organizationId && (
                <Link className="fiv-btn fiv-btn--primary" to={`/organizations/${encodeURIComponent(failure.organizationId)}`}>
                  {t("backToOrg")}
                </Link>
              )}
              <Link className="fiv-btn fiv-btn--ghost" to="/organizations/discover">
                {t("discover")}
              </Link>
            </div>
          </section>
        </main>
      </div>
    );
  }

  /* ---------- loading */
  if (!page) {
    return (
      <div className="fiv-page">
        <Hero page={null} lang={lang} setLang={setLang} t={t} />
        <main className="fiv-narrow">
          <div className="fiv-card fiv-loading" aria-busy="true">
            <Loader2 className="fiv-spin" aria-hidden="true" /> {t("loading")}
          </div>
        </main>
      </div>
    );
  }

  /* ---------- confirmation */
  if (result) {
    return (
      <div className="fiv-page">
        <Hero page={page} lang={lang} setLang={setLang} t={t} />
        <main className="fiv-narrow">
          <InviteConfirmation page={page} result={result} t={t} locale={locale} />
        </main>
        <Footer t={t} />
      </div>
    );
  }

  const org = page.organization;
  const dest = page.destination;
  const acts = page.actions;
  const isEvent = dest.type === "event";
  const open = dest.type !== "unavailable" && (dest.state ?? "open") === "open";
  const responded = Boolean(page.personal?.responded);
  const acceptLabel = t((page.actions.acceptKey as Key) in LOCALE_KEYS ? (page.actions.acceptKey as Key) : "accept");

  /* Accept: the event's own registration when it needs one; an outside page; or our dialog. */
  let acceptButton: React.ReactNode = null;
  if (open && !declined && !responded) {
    if (acts.external) {
      acceptButton = (
        <a className="fiv-btn fiv-btn--primary fiv-btn--lg" href={acts.external.url} rel="noopener noreferrer">
          <Check aria-hidden="true" /> {t("continueExternal", { host: acts.external.host })} <ExternalLink aria-hidden="true" />
        </a>
      );
    } else if (isEvent && dest.registration?.required && dest.registerPath) {
      acceptButton = (
        <Link className="fiv-btn fiv-btn--primary fiv-btn--lg" to={dest.registerPath}>
          <Ticket aria-hidden="true" /> {acceptLabel}
        </Link>
      );
    } else {
      acceptButton = (
        <button type="button" className="fiv-btn fiv-btn--primary fiv-btn--lg" onClick={() => setDialog("accept")}>
          <Check aria-hidden="true" /> {acceptLabel}
        </button>
      );
    }
  }

  const quote = page.personal?.note || page.campaign?.description || t("defaultMessage", { org: org.name });
  const cover = dest.coverUrl || page.campaign?.coverUrl || org.coverUrl;
  const heading = dest.title ? t("joinUsFor", { title: dest.title }) : t("visitUs", { org: org.name });
  const coverTitle = dest.title || page.campaign?.name || org.name;
  const where = [dest.location || dest.branch, dest.address].filter(Boolean);
  const reg = dest.registration;
  const currency = (n: number) => {
    try {
      return new Intl.NumberFormat(locale, { style: "currency", currency: reg?.currency || "USD" }).format(n);
    } catch {
      return String(n);
    }
  };
  const showQuick = acts.quickRegistration && open && !declined && !responded && !acts.external;
  const exploreTiles = [
    page.explore.events && { to: page.explore.events, icon: CalendarDays, label: t("upcomingEvents") },
    page.explore.programs && { to: page.explore.programs, icon: Users, label: t("ourPrograms") },
    page.explore.membership && { to: page.explore.membership, icon: UserPlus, label: t("membershipApp") },
    dest.online && { to: `${org.path}/live`, icon: CirclePlay, label: t("watchOnline") },
  ].filter(Boolean) as { to: string; icon: LucideIcon; label: string }[];
  const c = page.contact;
  const hasContact = Boolean(c.phone || c.email || c.address);

  return (
    <div className="fiv-page">
      <Hero page={page} lang={lang} setLang={setLang} t={t} />

      <div className="fiv-layout">
        <main className="fiv-main">
          {/* You're invited */}
          <section className="fiv-card fiv-invited" aria-labelledby="fiv-invited-title">
            <div className="fiv-invited__who">
              {page.inviter ? (
                page.inviter.photoUrl ? (
                  <img className="fiv-avatar" src={page.inviter.photoUrl} alt="" />
                ) : (
                  <span className="fiv-avatar fiv-avatar--initials" aria-hidden="true">
                    {page.inviter.name.charAt(0)}
                  </span>
                )
              ) : org.logoUrl ? (
                <img className="fiv-avatar fiv-avatar--logo" src={org.logoUrl} alt="" />
              ) : (
                <span className="fiv-avatar fiv-avatar--initials" aria-hidden="true">
                  {org.name.charAt(0)}
                </span>
              )}
              <div>
                <h1 id="fiv-invited-title">{t("youreInvited")}</h1>
                {page.inviter ? (
                  <>
                    <p className="fiv-invited__by">
                      {t("by")} <strong>{page.inviter.name}</strong>
                    </p>
                    <p className="fiv-invited__member">{t("memberAt", { org: org.name })}</p>
                  </>
                ) : (
                  <p className="fiv-invited__member">{t("invitedByOrg", { org: org.name })}</p>
                )}
              </div>
            </div>
            <blockquote className="fiv-quote">
              <p>{quote}</p>
            </blockquote>
          </section>

          {/* What they're invited to */}
          {dest.type !== "unavailable" && (
            <section className="fiv-card fiv-details" aria-labelledby="fiv-details-title">
              <div className={`fiv-details__cover${cover ? "" : " fiv-details__cover--plain"}`} style={cover ? { backgroundImage: `url("${cover.replace(/"/g, "%22")}")` } : undefined}>
                <div className="fiv-details__overlay">
                  {isEvent ? <CalendarDays aria-hidden="true" /> : <MapPin aria-hidden="true" />}
                  <strong>{coverTitle}</strong>
                </div>
                <GoldWave />
              </div>
              <div className="fiv-details__body">
                <h2 id="fiv-details-title">{heading}</h2>
                {(dest.description || (!isEvent && org.mission)) && <p className="fiv-details__desc">{dest.description || org.mission}</p>}
                <ul className="fiv-facts">
                  {dest.startDate && (
                    <>
                      <li>
                        <CalendarDays aria-hidden="true" />
                        <strong>{formatDay(dest.startDate, dest.timeZone, locale)}</strong>
                      </li>
                      <li>
                        <Clock aria-hidden="true" />
                        <strong>{formatTimeRange(dest.startDate, dest.endDate, dest.timeZone, locale)}</strong>
                      </li>
                    </>
                  )}
                  {!dest.startDate && (dest.hours?.length ?? 0) > 0 && (
                    <li>
                      <Clock aria-hidden="true" />
                      <span>
                        <strong>{t("visitingHours")}</strong>
                        {dest.hours!.slice(0, 6).map((h) => (
                          <span key={h}>{h}</span>
                        ))}
                      </span>
                    </li>
                  )}
                  {dest.inPerson !== false && where.length > 0 && (
                    <li>
                      <MapPin aria-hidden="true" />
                      <span>
                        <strong>{where[0]}</strong>
                        {where[1] && <span>{where[1]}</span>}
                      </span>
                    </li>
                  )}
                  {dest.online && (
                    <li>
                      <Radio aria-hidden="true" />
                      <strong>{dest.inPerson ? t("onlineAvailable") : t("onlineOnly")}</strong>
                    </li>
                  )}
                  {reg?.required && (
                    <li>
                      <Ticket aria-hidden="true" />
                      <span>
                        <strong>
                          {t("registrationRequired")} · {reg.paid ? t("from", { price: currency(reg.minPrice) }) : t("free")}
                        </strong>
                        {reg.remaining !== null && reg.remaining > 0 && <span>{t("placesLeft", { n: reg.remaining })}</span>}
                        {reg.remaining === 0 && reg.waitlist && <span>{t("waitlist")}</span>}
                        {reg.closesAt && open && <span>{t("closesOn", { date: formatDay(reg.closesAt, dest.timeZone, locale) })}</span>}
                      </span>
                    </li>
                  )}
                </ul>
              </div>
            </section>
          )}

          {!open && (
            <div className="fiv-banner fiv-banner--warn" role="status">
              <Info aria-hidden="true" />
              <span>{dest.type === "unavailable" ? t("unavailable") : t(STATE_KEY[dest.state ?? ""] ?? "unavailable")}</span>
              {page.explore.events && (
                <Link to={page.explore.events}>
                  {t("otherEvents")} <ArrowRight aria-hidden="true" />
                </Link>
              )}
            </div>
          )}

          {declined ? (
            <div className="fiv-banner" role="status">
              <Heart aria-hidden="true" /> <span>{t("declined")}</span>
            </div>
          ) : responded ? (
            <div className="fiv-banner fiv-banner--ok" role="status">
              <Check aria-hidden="true" /> <span>{t("already")}</span>
            </div>
          ) : (
            <>
              <div className="fiv-actions">
                {acceptButton}
                {acts.visitorForm && (
                  <Link className="fiv-btn fiv-btn--outline fiv-btn--lg" to={acts.visitorPath}>
                    <UserPlus aria-hidden="true" /> {t("registerVisitor")}
                  </Link>
                )}
                <button type="button" className="fiv-btn fiv-btn--danger fiv-btn--lg" onClick={() => setDialog("decline")}>
                  <X aria-hidden="true" /> {t("decline")}
                </button>
              </div>
              <p className="fiv-banner fiv-banner--info">
                <Info aria-hidden="true" /> <span>{t("noAccount")}</span>
              </p>
            </>
          )}

          {page.whatToExpect.length > 0 && (
            <section className="fiv-card fiv-expect" aria-labelledby="fiv-expect-title">
              <h2 id="fiv-expect-title">
                <Users aria-hidden="true" /> {t("whatToExpect")}
              </h2>
              <ul>
                {page.whatToExpect.map((x, i) => {
                  const Icon = ICONS[x.icon] ?? Smile;
                  return (
                    <li key={i} title={x.description || undefined}>
                      <Icon aria-hidden="true" />
                      <strong>{x.title}</strong>
                      {x.description && <span>{x.description}</span>}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {(org.description || org.mission) && (
            <section className="fiv-card fiv-about" aria-labelledby="fiv-about-title">
              {org.coverUrl && <img src={org.coverUrl} alt="" />}
              <div>
                <h2 id="fiv-about-title">
                  <Info aria-hidden="true" /> {t("aboutOrg")}
                </h2>
                <p>{org.description || org.mission}</p>
                <Link to={org.path} className="fiv-more">
                  {t("learnMore")} <ArrowRight aria-hidden="true" />
                </Link>
              </div>
            </section>
          )}

          <p className="fiv-notice">
            {page.notice} <span>{t("attributionNote")}</span>{" "}
            <span className="fiv-code">
              {t("code_label")} <strong>{page.code}</strong>
            </span>
          </p>
        </main>

        <aside className="fiv-side">
          {showQuick && (
            <section className="fiv-card fiv-quick" aria-labelledby="fiv-quick-title">
              <h2 id="fiv-quick-title">
                <ClipboardList aria-hidden="true" />
                <span>
                  {t("quickRegistration")} <small>{t("optional")}</small>
                </span>
              </h2>
              <p>{t("quickIntro")}</p>
              <InviteForm token={token} r={r} page={page} mode="register" t={t} submitLabel={t("registerNow")} onDone={setResult} />
            </section>
          )}

          {exploreTiles.length > 0 && (
            <section className="fiv-card fiv-explore" aria-labelledby="fiv-explore-title">
              <h2 id="fiv-explore-title">
                <LayoutGrid aria-hidden="true" /> {t("exploreMore")}
              </h2>
              <ul>
                {exploreTiles.map((x) => (
                  <li key={x.label}>
                    <Link to={x.to}>
                      <x.icon aria-hidden="true" />
                      <span>{x.label}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {hasContact && (
            <section className="fiv-card fiv-help" aria-labelledby="fiv-help-title">
              <h2 id="fiv-help-title">
                <Headphones aria-hidden="true" /> {t("needHelp")}
              </h2>
              <PublicScheduleProvider organizationId={org.id}>
                <PublicOrganizationOpeningStatus compact className="fiv-open" />
              </PublicScheduleProvider>
              <ul>
                {c.phone && (
                  <li>
                    <Phone aria-hidden="true" />
                    <a href={`tel:${c.phone.replace(/[^\d+]/g, "")}`}>{c.phone}</a>
                  </li>
                )}
                {c.email && (
                  <li>
                    <Mail aria-hidden="true" />
                    <a href={`mailto:${c.email}`}>{c.email}</a>
                  </li>
                )}
                {c.address && (
                  <li>
                    <MapPin aria-hidden="true" />
                    <span>{c.address}</span>
                  </li>
                )}
              </ul>
              {c.directions && (
                <a className="fiv-btn fiv-btn--outline fiv-btn--block" href={c.directions} target="_blank" rel="noopener noreferrer">
                  <MapIcon aria-hidden="true" /> {t("directions")}
                </a>
              )}
            </section>
          )}
        </aside>
      </div>

      <Footer t={t} />

      {dialog === "accept" && (
        <Dialog title={acceptLabel} onClose={() => setDialog(null)} t={t}>
          <p className="fiv-dialog__intro">{t("quickIntro")}</p>
          <InviteForm
            token={token}
            r={r}
            page={page}
            mode="accept"
            t={t}
            compact
            submitLabel={t("acceptNow")}
            onDone={(res) => {
              setDialog(null);
              setResult(res);
            }}
          />
        </Dialog>
      )}
      {dialog === "decline" && (
        <DeclineDialog
          token={token}
          r={r}
          t={t}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            setDeclined(true);
          }}
        />
      )}
    </div>
  );
}

/** Translation keys a server action key may map to. */
const LOCALE_KEYS: Record<string, true> = { accept: true, join_online: true, reserve: true, register_event: true, rsvp: true, register_service: true, campus_tour: true, join_program: true };

function Footer({ t }: { t: T }): React.JSX.Element {
  return (
    <footer className="fiv-footer">
      {t("poweredBy")} <strong>Fockis</strong>
    </footer>
  );
}

function Dialog({ title, onClose, children, t }: { title: string; onClose: () => void; children: React.ReactNode; t: T }): React.JSX.Element {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);
  return (
    <div className="fiv-dialog" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="fiv-dialog__panel" role="dialog" aria-modal="true" aria-labelledby="fiv-dialog-title">
        <header>
          <h2 id="fiv-dialog-title">{title}</h2>
          <button type="button" className="fiv-icon-btn" onClick={onClose} aria-label={t("cancel")}>
            <X aria-hidden="true" />
          </button>
        </header>
        {children}
      </div>
    </div>
  );
}

function DeclineDialog({ token, r, t, onClose, onDone }: { token: string; r?: string; t: T; onClose: () => void; onDone: () => void }): React.JSX.Element {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState("");
  async function send() {
    setBusy(true);
    setFail("");
    try {
      await invitationsApi.decline(token, { r, reason: reason.trim() || undefined });
      onDone();
    } catch (e) {
      setFail(e instanceof ChurchApiError && e.message ? e.message : t("error"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title={t("declineTitle")} onClose={onClose} t={t}>
      <label className="fiv-input" htmlFor="fiv-decline-reason">
        <span className="fiv-label">{t("declineReason")}</span>
        <textarea id="fiv-decline-reason" rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
      {fail && (
        <p className="fiv-alert" role="alert">
          {fail}
        </p>
      )}
      <div className="fiv-dialog__actions">
        <button type="button" className="fiv-btn fiv-btn--ghost" onClick={onClose}>
          {t("cancel")}
        </button>
        <button type="button" className="fiv-btn fiv-btn--danger-solid" disabled={busy} onClick={() => void send()}>
          {busy && <Loader2 className="fiv-spin" aria-hidden="true" />} {t("declineConfirm")}
        </button>
      </div>
    </Dialog>
  );
}
