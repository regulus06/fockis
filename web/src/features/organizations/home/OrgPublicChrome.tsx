/**
 * OrgPublicChrome.tsx — the public header and footer of Fockis Organizations
 * (homepage, Media and media detail pages). The header adapts to the visitor:
 * Sign In / Create Account for guests; notifications, avatar and My Portal for
 * signed-in people. On phones the links move into a drawer (the desktop links
 * are not rendered behind it).
 */

import { useEffect, useState } from "react";
import { Link, NavLink } from "react-router-dom";
import { ArrowRight, Menu, X } from "lucide-react";

import api from "../../../api/api";
import LanguageSelector from "../../../i18n/components/LanguageSelector";
import NotificationBell from "../../notifications/components/NotificationBell";
import { getAuthToken } from "../api/organizationApi";
import FockisFMark from "../ui/FockisFMark";
import { useOrgHomeText } from "./orgHomeText";

interface Me {
  name: string;
  avatarUrl: string;
}

function useMe(signedIn: boolean): Me | null {
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    if (!signedIn) return;
    let alive = true;
    api
      .get("/users/me")
      .then((r) => {
        if (!alive) return;
        const u = (r.data?.user ?? r.data ?? {}) as Record<string, string | undefined>;
        const name = [u.firstName, u.lastName].filter(Boolean).join(" ") || u.username || u.name || "";
        setMe({ name, avatarUrl: u.profilePicture || u.avatarUrl || u.avatar || "" });
      })
      .catch(() => alive && setMe(null));
    return () => {
      alive = false;
    };
  }, [signedIn]);
  return me;
}

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase())
      .join("") || "•"
  );
}

export function OrgPublicHeader({ returnTo = "/organizations" }: { returnTo?: string }): React.JSX.Element {
  const { tx } = useOrgHomeText();
  const signedIn = Boolean(getAuthToken());
  const me = useMe(signedIn);
  const [open, setOpen] = useState(false);
  const login = `/login?returnTo=${encodeURIComponent(returnTo)}`;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const links = (
    <>
      <NavLink to="/organizations" end>
        {tx("home")}
      </NavLink>
      <NavLink to="/organizations/discover">{tx("discover")}</NavLink>
      <NavLink to="/organizations/media" end>
        {tx("media")}
      </NavLink>
      <NavLink to="/events">{tx("events")}</NavLink>
      <NavLink to="/organization/me">{tx("myOrgs")}</NavLink>
      <NavLink to="/organizations/showcase">{tx("showcase")}</NavLink>
      <NavLink to="/organizations/new">{tx("createOrg")}</NavLink>
    </>
  );

  return (
    <header className="fxh-nav">
      <div className="fxh-nav__inner">
        <Link to="/organizations" className="fxh-nav__brand" aria-label="Fockis Organizations">
          <FockisFMark size={34} />
          <span>
            <strong>Fockis</strong>
            <em>Organizations</em>
          </span>
        </Link>

        <nav className="fxh-nav__links" aria-label="Fockis Organizations">
          {links}
        </nav>

        <div className="fxh-nav__tools">
          <span className="fxh-nav__lang">
            <LanguageSelector />
          </span>
          {signedIn ? (
            <>
              <span className="fxh-nav__bell">
                <NotificationBell />
              </span>
              <Link to="/profile" className="fxh-avatar" title={me?.name || ""} aria-label={me?.name || "Profile"}>
                {me?.avatarUrl ? <img src={me.avatarUrl} alt="" /> : <span>{initials(me?.name || "")}</span>}
              </Link>
              <Link to="/organization/me" className="fxh-btn fxh-btn--primary fxh-nav__portal">
                {tx("myPortal")}
              </Link>
            </>
          ) : (
            <>
              <Link to={login} className="fxh-btn fxh-btn--ghost fxh-nav__auth">
                {tx("signIn")}
              </Link>
              <Link to="/register" className="fxh-btn fxh-btn--primary fxh-nav__auth">
                {tx("createAccount")}
              </Link>
            </>
          )}
          <button
            type="button"
            className="fxh-nav__toggle"
            aria-expanded={open}
            aria-controls="fxh-drawer"
            aria-label={open ? tx("closeMenu") : tx("openMenu")}
            onClick={() => setOpen((v) => !v)}
          >
            {open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
          </button>
        </div>
      </div>

      {open && (
        <div className="fxh-drawer" id="fxh-drawer" onClick={(e) => e.target === e.currentTarget && setOpen(false)}>
          <nav className="fxh-drawer__panel" aria-label="Fockis Organizations" onClick={(e) => (e.target as HTMLElement).closest("a") && setOpen(false)}>
            {links}
            <div className="fxh-drawer__lang">
              <LanguageSelector />
            </div>
            {signedIn ? (
              <Link to="/organization/me" className="fxh-btn fxh-btn--primary">
                {tx("myPortal")}
              </Link>
            ) : (
              <>
                <Link to={login} className="fxh-btn fxh-btn--ghost">
                  {tx("signIn")}
                </Link>
                <Link to="/register" className="fxh-btn fxh-btn--primary">
                  {tx("createAccount")}
                </Link>
              </>
            )}
          </nav>
        </div>
      )}
    </header>
  );
}

export function OrgPublicFooter(): React.JSX.Element {
  const { tx } = useOrgHomeText();
  return (
    <footer className="fxh-footer">
      <div className="fxh-wrap fxh-footer__grid">
        <div className="fxh-footer__brand">
          <Link to="/organizations" className="fxh-footer__logo" aria-label="Fockis Organizations">
            <FockisFMark size={34} />
            <span>
              <strong>Fockis</strong>
              <em>Organizations</em>
            </span>
          </Link>
          <p>{tx("footerText")}</p>
        </div>
        <nav aria-label={tx("organizations")}>
          <h3>{tx("organizations")}</h3>
          <Link to="/organizations/discover">{tx("discover")}</Link>
          <Link to="/organizations/new">{tx("createOrg")}</Link>
          <Link to="/organization/me">{tx("myOrgs")}</Link>
          <Link to="/organization/member-portal">{tx("memberPortal")}</Link>
          <Link to="/organizations/showcase">{tx("showcase")}</Link>
        </nav>
        <nav aria-label={tx("community")}>
          <h3>{tx("community")}</h3>
          <Link to="/organizations/media">{tx("exploreMedia")}</Link>
          <Link to="/organizations/media?share=1">{tx("shareMedia")}</Link>
          <Link to="/news">{tx("latestNewsLink")}</Link>
          <Link to="/events">{tx("upcomingEvents")}</Link>
          <Link to="/organizations#live-now">{tx("liveStreams")}</Link>
          <Link to="/organizations#announcements">{tx("announcements")}</Link>
        </nav>
        <nav aria-label={tx("resources")}>
          <h3>{tx("resources")}</h3>
          <Link to="/support/help-center">{tx("helpCenter")}</Link>
          <Link to="/support/request-service">{tx("requestService")}</Link>
          <Link to="/support/contact">{tx("contactSupport")}</Link>
          <Link to="/community-guidelines">{tx("guidelines")}</Link>
          <Link to="/support/submit-ticket">{tx("reportContent")}</Link>
          <Link to="/copyright">{tx("copyright")}</Link>
        </nav>
      </div>
      <div className="fxh-wrap fxh-footer__bottom">
        <span className="fxh-footer__lang">
          <LanguageSelector />
        </span>
        <span>
          © {new Date().getFullYear()} Fockis. {tx("rights")}
        </span>
        <span className="fxh-footer__legal">
          <Link to="/privacy">{tx("privacy")}</Link>
          <Link to="/terms">{tx("terms")}</Link>
          <Link to="/community-guidelines">{tx("contentPolicy")}</Link>
        </span>
      </div>
    </footer>
  );
}

/** Small gold-arrow link used in section headers ("View All Media →"). */
export function HeadLink({ to, children }: { to: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <Link to={to} className="fxh-headlink">
      {children} <ArrowRight aria-hidden="true" />
    </Link>
  );
}
