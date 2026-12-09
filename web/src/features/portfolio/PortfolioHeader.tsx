import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { Bell, ChevronDown, LayoutGrid, Menu, MessageSquare, PenSquare, Search, X } from "lucide-react";

import api from "../../api/api";
import { getToken } from "../../utils/auth";
import { portfolioApi, type Lean } from "./portfolioApi";

const NAV = [
  { to: "/portfolio", label: "Portfolio", end: true },
  { to: "/portfolio/explore", label: "Explore" },
  { to: "/portfolio/templates", label: "Templates" },
  { to: "/portfolio/students", label: "Students" },
  { to: "/portfolio/employers", label: "Employers" },
  { to: "/portfolio/help", label: "Help" },
];

let meCache: Promise<Lean | null> | null = null;
export function currentUser(): Promise<Lean | null> {
  if (!getToken()) return Promise.resolve(null);
  if (!meCache) meCache = api.get("/users/me").then((r: { data: Lean }) => r.data?.user ?? r.data, () => null);
  return meCache;
}

export function Initials({ name, size = 36 }: { name: string; size?: number }) {
  const ini = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");
  return (
    <span className="pf-initials" style={{ width: size, height: size, fontSize: size * 0.38 }} aria-hidden="true">
      {ini || "F"}
    </span>
  );
}

export function FockisMark({ label = "Fockis" }: { label?: string }) {
  return (
    <Link to="/portfolio" className="pf-logo" aria-label="Fockis Portfolio home">
      <img src="/brand/fockis-icon-96.png" alt="" width={32} height={32} />
      <span>{label}</span>
    </Link>
  );
}

function timeLabel(v: string) {
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return "";
  const diff = Date.now() - d.getTime();
  if (diff < 86_400_000 && d.getDate() === new Date().getDate()) return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (diff < 2 * 86_400_000) return "Yesterday";
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}

/** The real Fockis conversations (existing Messages); nothing here is sample data. */
export function MessagesMenu() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Lean[] | null>(null);
  const [failed, setFailed] = useState(false);
  const box = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    portfolioApi.conversations().then(setRows, () => setFailed(true));
  }, []);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  const unread = (rows ?? []).reduce((s, c) => s + Number(c.unreadCount ?? 0) + (c.markedUnread ? 1 : 0), 0);
  const recent = (rows ?? []).filter((c) => !c.archived).slice(0, 5);
  return (
    <div className="pf-msg" ref={box}>
      <button type="button" className="pf-icon-btn" aria-label={unread ? `Messages, ${unread} unread` : "Messages"} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <MessageSquare size={21} />
        {unread > 0 && <span className="pf-badge">{unread > 99 ? "99+" : unread}</span>}
      </button>
      {open && (
        <div className="pf-msg__panel" role="dialog" aria-label="Messages">
          <div className="pf-msg__head">
            <strong>Messages</strong>
            <Link to="/messages" onClick={() => setOpen(false)}>
              View All →
            </Link>
          </div>
          {failed ? (
            <p className="pf-muted">Messages couldn't be loaded.</p>
          ) : !rows ? (
            <p className="pf-muted">Loading…</p>
          ) : !recent.length ? (
            <p className="pf-muted">No conversations yet.</p>
          ) : (
            <ul className="pf-msg__list">
              {recent.map((c) => {
                const name = c.isGroup ? c.groupName || c.name || "Group" : c.otherUser?.name || [c.otherUser?.firstName, c.otherUser?.lastName].filter(Boolean).join(" ") || c.otherUser?.username || c.name || "Conversation";
                const avatar = c.isGroup ? c.groupAvatar || c.avatar : c.otherUser?.avatar || c.otherUser?.profilePicture;
                const n = Number(c.unreadCount ?? 0);
                return (
                  <li key={c.id ?? c._id}>
                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        navigate(`/messages?c=${encodeURIComponent(String(c.id ?? c._id))}`);
                      }}
                    >
                      {avatar ? <img src={avatar} alt="" className="pf-avatar" /> : <Initials name={name} />}
                      <span className="pf-msg__body">
                        <strong>{name}</strong>
                        <span>{c.lastMessage?.text || c.lastMessage?.preview || c.lastMessage?.content || ""}</span>
                      </span>
                      <span className="pf-msg__meta">
                        <time>{timeLabel(c.lastMessage?.createdAt || c.updatedAt)}</time>
                        {n > 0 && <span className="pf-badge pf-badge--inline">{n}</span>}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <button
            type="button"
            className="pf-btn pf-btn--outline pf-btn--block"
            onClick={() => {
              setOpen(false);
              navigate("/messages");
            }}
          >
            <PenSquare size={16} aria-hidden="true" /> New Message
          </button>
        </div>
      )}
    </div>
  );
}

/** Fockis Portfolio header: navigation with a gold underline, search, notifications, messages, launcher, account. */
export default function PortfolioHeader({ hasPortfolio }: { hasPortfolio?: boolean | null }) {
  const signedIn = Boolean(getToken());
  const [user, setUser] = useState<Lean | null>(null);
  const [drawer, setDrawer] = useState(false);
  const navigate = useNavigate();
  useEffect(() => {
    void currentUser().then(setUser);
  }, []);
  const name = [user?.firstName, user?.lastName].filter(Boolean).join(" ") || user?.username || "";
  return (
    <header className="pf-header">
      <button type="button" className="pf-icon-btn pf-header__menu" aria-label="Open menu" aria-expanded={drawer} onClick={() => setDrawer(true)}>
        <Menu size={22} />
      </button>
      <FockisMark />
      <nav className="pf-nav" aria-label="Fockis Portfolio">
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => (isActive ? "is-active" : undefined)}>
            {n.label}
          </NavLink>
        ))}
      </nav>
      <div className="pf-header__end">
        <button type="button" className="pf-icon-btn" aria-label="Search portfolios" onClick={() => navigate("/portfolio/explore")}>
          <Search size={21} />
        </button>
        {signedIn ? (
          <>
            <button type="button" className="pf-icon-btn" aria-label="Notifications" onClick={() => navigate("/notifications")}>
              <Bell size={21} />
            </button>
            <MessagesMenu />
            <button type="button" className="pf-icon-btn pf-hide-sm" aria-label="Fockis apps" onClick={() => navigate("/")}>
              <LayoutGrid size={21} />
            </button>
            <button type="button" className="pf-user" aria-label="Account" onClick={() => navigate(hasPortfolio ? "/portfolio/studio" : "/settings")}>
              {user?.profilePicture ? <img src={user.profilePicture} alt="" className="pf-avatar" /> : <Initials name={name} />}
              <ChevronDown size={16} className="pf-hide-sm" aria-hidden="true" />
            </button>
          </>
        ) : (
          <>
            <Link className="pf-btn pf-btn--ghost pf-hide-sm" to="/login?returnTo=%2Fportfolio">
              Sign In
            </Link>
            <Link className="pf-btn pf-btn--primary" to="/register?returnTo=%2Fportfolio%2Fcreate">
              Create Account
            </Link>
          </>
        )}
      </div>
      {drawer && (
        <div className="pf-drawer" role="dialog" aria-modal="true" aria-label="Menu" onMouseDown={(e) => e.target === e.currentTarget && setDrawer(false)}>
          <div className="pf-drawer__panel">
            <div className="pf-drawer__head">
              <FockisMark />
              <button type="button" className="pf-icon-btn" aria-label="Close menu" onClick={() => setDrawer(false)}>
                <X size={22} />
              </button>
            </div>
            <nav aria-label="Fockis Portfolio">
              {NAV.map((n) => (
                <NavLink key={n.to} to={n.to} end={n.end} onClick={() => setDrawer(false)} className={({ isActive }) => (isActive ? "is-active" : undefined)}>
                  {n.label}
                </NavLink>
              ))}
              {signedIn && (
                <NavLink to={hasPortfolio ? "/portfolio/studio" : "/portfolio/create"} onClick={() => setDrawer(false)}>
                  {hasPortfolio ? "Portfolio Studio" : "Create My Portfolio"}
                </NavLink>
              )}
              {!signedIn && (
                <NavLink to="/login?returnTo=%2Fportfolio" onClick={() => setDrawer(false)}>
                  Sign In
                </NavLink>
              )}
            </nav>
          </div>
        </div>
      )}
    </header>
  );
}
