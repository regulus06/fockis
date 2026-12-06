/**
 * WorkspaceLayout.tsx — Personal Workspace shell: navy sidebar (collapsible on
 * tablets, a drawer on phones), header with breadcrumb, notifications and the
 * user's name. Loads the access summary once and shares it with every page.
 * Features an administrator hid are not shown in the menu.
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { Archive, Bell, CalendarDays, CheckSquare, ChevronDown, ChevronRight, FileText, Folder, Home, Mail, Menu, NotebookPen, Settings, Users, UserRound, X, Send } from "lucide-react";

import { wsApi, wsError, type AccessSummary } from "./wsApi";
import "./workspace.scss";

interface Ctx {
  access: AccessSummary | null;
  reload: () => Promise<void>;
  can: (feature: string, write?: boolean) => boolean;
  shown: (feature: string) => boolean;
}

const WsCtx = createContext<Ctx>({ access: null, reload: async () => undefined, can: () => false, shown: () => true });
export const useWs = () => useContext(WsCtx);

const NAV: { to: string; label: string; icon: typeof Home; feature?: string; end?: boolean }[] = [
  { to: "/workspace", label: "Overview", icon: Home, end: true },
  { to: "/workspace/notes", label: "My Notes", icon: NotebookPen, feature: "notes" },
  { to: "/workspace/meetings", label: "My Meetings", icon: Users, feature: "meetings" },
  { to: "/workspace/tasks", label: "My Tasks", icon: CheckSquare, feature: "tasks" },
  { to: "/workspace/calendar", label: "My Calendar", icon: CalendarDays, feature: "calendar" },
  { to: "/workspace/reminders", label: "Reminders", icon: Bell, feature: "reminders" },
  { to: "/workspace/emails", label: "Scheduled Emails", icon: Mail, feature: "scheduled_emails" },
  { to: "/workspace/contacts", label: "My Contacts", icon: UserRound, feature: "contacts" },
];

/** Shown under the main menu only when the feature is actually usable. */
const EXTRA: { to: string; label: string; icon: typeof Home; feature?: string }[] = [
  { to: "/workspace/documents", label: "My Documents", icon: Folder, feature: "documents" },
  { to: "/workspace/archive", label: "Archive", icon: Archive },
];

const SETTINGS: { to: string; label: string; icon: typeof Home }[] = [
  { to: "/workspace/settings/email-templates", label: "Email Templates", icon: Mail },
  { to: "/workspace/settings/signature", label: "My Signature", icon: NotebookPen },
  { to: "/workspace/settings/notifications", label: "Notifications", icon: Bell },
  { to: "/workspace/settings/preferences", label: "Preferences", icon: Settings },
  { to: "/workspace/settings/lists", label: "Selection Lists", icon: CheckSquare },
  { to: "/workspace/settings/privacy", label: "Privacy & Security", icon: FileText },
  { to: "/workspace/settings/subscription", label: "Subscription & Usage", icon: Send },
];

const CRUMBS: [RegExp, string][] = [
  [/^\/workspace\/meetings\/new/, ""],
  [/^\/workspace\/meetings\/[^/]+/, "Meeting Details"],
  [/^\/workspace\/meetings/, "My Meetings"],
  [/^\/workspace\/notes/, "My Notes"],
  [/^\/workspace\/tasks/, "My Tasks"],
  [/^\/workspace\/calendar/, "My Calendar"],
  [/^\/workspace\/reminders/, "Reminders"],
  [/^\/workspace\/emails\/history/, "Email History"],
  [/^\/workspace\/emails/, "Scheduled Emails"],
  [/^\/workspace\/contacts/, "My Contacts"],
  [/^\/workspace\/documents/, "My Documents"],
  [/^\/workspace\/archive/, "Archive"],
  [/^\/workspace\/settings\/email-templates/, "Email Templates"],
  [/^\/workspace\/settings\/signature/, "My Signature"],
  [/^\/workspace\/settings\/notifications/, "Notifications"],
  [/^\/workspace\/settings\/preferences/, "Preferences"],
  [/^\/workspace\/settings\/lists/, "Selection Lists"],
  [/^\/workspace\/settings\/privacy/, "Privacy & Security"],
  [/^\/workspace\/settings\/subscription/, "Subscription & Usage"],
];

export function FockisMark({ size = 34 }: { size?: number }) {
  return (
    <span className="wsx-logo" style={{ fontSize: size }}>
      Fockis
      <svg viewBox="0 0 120 16" aria-hidden="true">
        <path d="M4 12 C 40 2, 80 2, 116 9" fill="none" stroke="#f5c518" strokeWidth="4" strokeLinecap="round" />
      </svg>
    </span>
  );
}

export default function WorkspaceLayout(): React.JSX.Element {
  const [access, setAccess] = useState<AccessSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(true);
  const loc = useLocation();
  const navigate = useNavigate();

  const reload = useCallback(async () => {
    try {
      setAccess(await wsApi.access());
      setError(null);
    } catch (e) {
      const err = wsError(e);
      if (err.status === 401) navigate(`/login?returnTo=${encodeURIComponent(loc.pathname + loc.search)}`);
      else setError(err.message);
    }
  }, [navigate, loc.pathname, loc.search]);

  useEffect(() => {
    void reload();
  }, [reload]);
  useEffect(() => setOpen(false), [loc.pathname]);

  const ctx = useMemo<Ctx>(
    () => ({
      access,
      reload,
      can: (f, write = true) => Boolean(access?.features[f]?.[write ? "canWrite" : "canView"]),
      shown: (f) => {
        const s = access?.features[f];
        return !s || s.canView || s.visibility !== "hidden";
      },
    }),
    [access, reload],
  );

  const crumb = CRUMBS.find(([rx]) => rx.test(loc.pathname))?.[1];
  const name = access?.me?.name ?? "";

  return (
    <WsCtx.Provider value={ctx}>
      <div className={"wsx" + (open ? " is-open" : "")}>
        <aside className="wsx-side" aria-label="Personal Workspace">
          <div className="wsx-side__brand">
            <Link to="/" aria-label="Fockis home">
              <FockisMark />
            </Link>
            <strong>Personal Workspace</strong>
            <button type="button" className="wsx-side__close" onClick={() => setOpen(false)} aria-label="Close menu">
              <X />
            </button>
          </div>
          <nav className="wsx-nav">
            {NAV.filter((n) => !n.feature || ctx.shown(n.feature)).map((n) => (
              <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => "wsx-nav__item" + (isActive ? " is-on" : "")}>
                <n.icon aria-hidden="true" />
                <span>{n.label}</span>
              </NavLink>
            ))}
            {EXTRA.filter((n) => !n.feature || ctx.can(n.feature, false)).map((n) => (
              <NavLink key={n.to} to={n.to} className={({ isActive }) => "wsx-nav__item wsx-nav__item--minor" + (isActive ? " is-on" : "")}>
                <n.icon aria-hidden="true" />
                <span>{n.label}</span>
              </NavLink>
            ))}
            <div className="wsx-nav__sep" />
            <button type="button" className={"wsx-nav__item" + (loc.pathname.startsWith("/workspace/settings") ? " is-section" : "")} onClick={() => setSettingsOpen((v) => !v)} aria-expanded={settingsOpen}>
              <Settings aria-hidden="true" />
              <span>Settings</span>
              <ChevronDown className={"wsx-nav__chev" + (settingsOpen ? " is-open" : "")} aria-hidden="true" />
            </button>
            {settingsOpen &&
              SETTINGS.map((n) => (
                <NavLink key={n.to} to={n.to} className={({ isActive }) => "wsx-nav__item wsx-nav__item--sub" + (isActive ? " is-gold" : "")}>
                  <n.icon aria-hidden="true" />
                  <span>{n.label}</span>
                </NavLink>
              ))}
          </nav>
          <svg className="wsx-side__swoosh" viewBox="0 0 260 120" preserveAspectRatio="none" aria-hidden="true">
            <path d="M-10 40 C 80 110, 170 120, 270 95" fill="none" stroke="#f5c518" strokeWidth="10" strokeLinecap="round" />
          </svg>
        </aside>
        <div className="wsx-scrim" onClick={() => setOpen(false)} aria-hidden="true" />

        <div className="wsx-main">
          <header className="wsx-top">
            <button type="button" className="wsx-top__menu" onClick={() => setOpen(true)} aria-label="Open menu">
              <Menu />
            </button>
            <div className={"wsx-top__crumb" + (crumb ? " has-crumb" : "")}>
              <Link to="/workspace">Personal Workspace</Link>
              {crumb && (
                <>
                  <ChevronRight aria-hidden="true" />
                  <span>{crumb}</span>
                </>
              )}
            </div>
            <div className="wsx-top__right">
              <Link to="/notifications" className="wsx-top__bell" aria-label="Notifications">
                <Bell />
              </Link>
              <span className="wsx-top__user">
                <span className="wsx-top__avatar" aria-hidden="true">
                  <UserRound />
                </span>
                <span className="wsx-top__name">{name}</span>
              </span>
            </div>
          </header>

          {error && (
            <div className="wsx-banner wsx-banner--error" role="alert">
              {error}{" "}
              <button type="button" onClick={() => void reload()}>
                Try again
              </button>
            </div>
          )}
          {access && !access.entry.allowed ? (
            <EntryBlocked access={access} />
          ) : (
            <>
              {access?.notice && <div className="wsx-banner wsx-banner--info">{access.notice}</div>}
              <main className="wsx-content">{access ? <Outlet /> : !error && <div className="wsx-loading">Loading your workspace…</div>}</main>
            </>
          )}
        </div>
      </div>
    </WsCtx.Provider>
  );
}

function EntryBlocked({ access }: { access: AccessSummary }) {
  return (
    <main className="wsx-content">
      <div className="wsx-card wsx-blocked">
        <h1>Personal Workspace</h1>
        <p>{access.entry.message}</p>
        {access.entry.code === "SUBSCRIPTION_REQUIRED" && (
          <Link className="wsx-btn wsx-btn--primary" to="/subscriptions/plans?returnTo=/workspace">
            View Subscription Plans
          </Link>
        )}
      </div>
    </main>
  );
}

/* ------------------------------------------------------------- shared UI */

export function PageHead({ icon: Icon, title, sub, actions }: { icon: typeof Home; title: string; sub?: string; actions?: ReactNode }) {
  return (
    <div className="wsx-head">
      <span className="wsx-head__icon" aria-hidden="true">
        <Icon />
      </span>
      <div className="wsx-head__text">
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {actions && <div className="wsx-head__actions">{actions}</div>}
    </div>
  );
}

/** Shown instead of a feature an administrator turned off or locked. */
export function FeatureGate({ feature, children }: { feature: string; children: ReactNode }) {
  const { access } = useWs();
  const f = access?.features[feature];
  if (!f || f.canView) return <>{children}</>;
  return (
    <div className="wsx-card wsx-blocked">
      <h2>{f.label}</h2>
      <p>{f.message || "This feature is not available on your account."}</p>
      {f.subscriptionRequired && (
        <Link className="wsx-btn wsx-btn--primary" to="/workspace/settings/subscription">
          See subscription options
        </Link>
      )}
    </div>
  );
}

export function Empty({ title, text, action }: { title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="wsx-empty">
      <strong>{title}</strong>
      {text && <p>{text}</p>}
      {action}
    </div>
  );
}

export function Toast({ text, tone = "ok", onClose }: { text: string; tone?: "ok" | "error" | "info"; onClose?: () => void }) {
  useEffect(() => {
    if (!onClose || tone === "error") return;
    const t = window.setTimeout(onClose, 4500);
    return () => window.clearTimeout(t);
  }, [onClose, tone]);
  return (
    <div className={`wsx-toast wsx-toast--${tone}`} role={tone === "error" ? "alert" : "status"}>
      <span>{text}</span>
      {onClose && (
        <button type="button" onClick={onClose} aria-label="Dismiss">
          <X />
        </button>
      )}
    </div>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const s = String(status || "").toLowerCase();
  const tone = ["sent", "delivered", "completed", "done", "granted", "active", "scheduled"].includes(s) ? (s === "scheduled" || s === "active" ? "blue" : "green") : ["failed", "bounced", "overdue", "cancelled", "withdrawn"].includes(s) ? "red" : ["paused", "draft", "skipped", "waiting", "pending", "in_progress"].includes(s) ? "amber" : "gray";
  return <span className={`wsx-badge wsx-badge--${tone}`}>{s.replace(/_/g, " ")}</span>;
}
