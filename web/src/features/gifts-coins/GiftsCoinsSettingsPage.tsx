import { useCallback, useEffect, useMemo, useState, type ComponentType, type MouseEvent as ReactMouseEvent } from "react";
import { Link, NavLink } from "react-router-dom";
import {
  BarChart3,
  Bell,
  Calendar,
  ChevronRight,
  CircleHelp,
  Clapperboard,
  Clock,
  Coins,
  Folder,
  Gift,
  GraduationCap,
  Headphones,
  Home,
  Info,
  Loader2,
  Lock,
  MessageSquare,
  Music,
  Newspaper,
  Palette,
  Send,
  Settings,
  ShieldCheck,
  Sparkles,
  User,
  UserX,
  Users,
  Video,
  Wallet,
  type LucideProps,
} from "lucide-react";

import { GiftArt } from "./SendGiftDialog";
import { clearGiftCache } from "./useCanGift";
import { coins, errText, gcApi, inNativeApp, money, type Audience, type FeatureKey, type Prefs, type Summary } from "./gcApi";
import "./gc.scss";

const FEATURE_ICON: Record<FeatureKey, ComponentType<LucideProps>> = {
  home: Home,
  waves: Clapperboard,
  live: Video,
  music: Music,
  news: Newspaper,
  profile: User,
  messages: MessageSquare,
  academy: GraduationCap,
  events: Calendar,
  portfolio: Folder,
  groups: Users,
};

/** Account Settings navigation: only pages that exist today. */
export const SETTINGS_NAV: { to: string; label: string; icon: ComponentType<LucideProps>; end?: boolean }[] = [
  { to: "/settings", label: "Profile Information", icon: User, end: true },
  { to: "/settings/account", label: "Account & Login", icon: Lock },
  { to: "/settings/appearance", label: "Appearance", icon: Palette },
  { to: "/notifications", label: "Notifications", icon: Bell },
  { to: "/settings/gifts-coins", label: "Gifts & Coins", icon: Gift },
  { to: "/wallet", label: "Wallet", icon: Wallet },
  { to: "/earnings", label: "Creator Earnings", icon: BarChart3 },
  { to: "/subscriptions", label: "Subscriptions", icon: Sparkles },
  { to: "/settings/family", label: "Parental Controls", icon: ShieldCheck },
  { to: "/friends/blocked", label: "Blocked Users", icon: UserX },
  { to: "/settings/age-assurance", label: "Age Assurance", icon: Settings },
];

export function SettingsNav() {
  return (
    <nav className="gc-setnav" aria-label="Account Settings">
      <h2>Account Settings</h2>
      {SETTINGS_NAV.map((n) => (
        <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => (isActive ? "is-active" : undefined)}>
          <n.icon size={18} aria-hidden="true" /> {n.label}
        </NavLink>
      ))}
    </nav>
  );
}

function Switch({ checked, onChange, label, disabled, describedBy }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean; describedBy?: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} aria-describedby={describedBy} disabled={disabled} className={`gc-switch${checked ? " is-on" : ""}`} onClick={() => onChange(!checked)}>
      <span />
    </button>
  );
}

const AUDIENCE: [Audience, string][] = [
  ["everyone", "Everyone eligible"],
  ["followers", "My followers"],
  ["friends", "Friends or approved connections"],
  ["nobody", "Nobody"],
];

const PERIODS = [7, 30, 90];

type Draft = Omit<Prefs, "saved">;

export default function GiftsCoinsSettingsPage() {
  const [data, setData] = useState<Summary | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [days, setDays] = useState(30);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async (d: number, resetDraft: boolean) => {
    setLoadError("");
    try {
      const s = await gcApi.summary(d);
      setData(s);
      if (resetDraft) {
        const { saved: _s, ...p } = s.prefs;
        setDraft(p);
      }
    } catch (e) {
      setLoadError(errText(e, "Gifts & Coins settings couldn't be loaded."));
    }
  }, []);

  useEffect(() => {
    void load(days, draft === null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days]);

  const savedPrefs = useMemo(() => {
    if (!data) return null;
    const { saved: _s, ...p } = data.prefs;
    return p;
  }, [data]);
  const dirty = Boolean(draft && savedPrefs && JSON.stringify(draft) !== JSON.stringify(savedPrefs));

  // Unsaved-change guard: links on this page ask first; closing the tab warns.
  const guardLinks = (e: ReactMouseEvent) => {
    if (!dirty) return;
    const a = (e.target as HTMLElement).closest("a");
    if (a && a.getAttribute("href") && !window.confirm("You have unsaved changes to your Gifts & Coins settings. Leave without saving?")) {
      e.preventDefault();
      e.stopPropagation();
    }
  };
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => {
    setDraft((d) => (d ? { ...d, [k]: v } : d));
    setSaveMsg(null);
  };

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    setSaveMsg(null);
    try {
      const s = await gcApi.savePrefs({
        receiving: draft.receiving,
        sending: draft.sending,
        features: draft.features,
        audience: draft.audience,
        showTotals: draft.showTotals,
        showSenders: draft.showSenders,
        showLeaderboard: draft.showLeaderboard,
        animations: draft.animations,
        sounds: draft.sounds,
        notifications: draft.notifications,
      });
      setData(s);
      const { saved: _s, ...p } = s.prefs;
      setDraft(p);
      clearGiftCache();
      setSaveMsg({ ok: true, text: "Your Gifts & Coins settings were saved." });
    } catch (e) {
      setSaveMsg({ ok: false, text: errText(e, "Your settings couldn't be saved. Check your connection and try again.") });
    } finally {
      setSaving(false);
    }
  };

  const native = inNativeApp();

  if (loadError && !data)
    return (
      <div className="gc-page">
        <div className="gc-layout">
          <SettingsNav />
          <main className="gc-main">
            <p className="gc-error" role="alert">
              {loadError}
            </p>
            <button type="button" className="gc-btn gc-btn--outline" onClick={() => void load(days, true)}>
              Try again
            </button>
          </main>
        </div>
      </div>
    );
  if (!data || !draft)
    return (
      <div className="gc-page">
        <p className="gc-muted gc-center">
          <Loader2 size={18} className="gc-spin" aria-hidden="true" /> Loading…
        </p>
      </div>
    );

  const el = data.eligibility;
  const receivingLocked = !data.platform.receiving || el.minor || el.receiveBlocked;
  const sendingLocked = !data.platform.sending || el.minor || el.sendBlocked;

  return (
    <div className="gc-page" onClickCapture={guardLinks}>
      <div className="gc-layout">
        <SettingsNav />

        <main className="gc-main" aria-labelledby="gc-title">
          <header className="gc-head">
            <span className="gc-head__icon" aria-hidden="true">
              <Gift size={34} strokeWidth={1.6} />
            </span>
            <div>
              <h1 id="gc-title">Gifts &amp; Coins Settings</h1>
              <p>Manage how you send and receive gifts on Fockis.</p>
            </div>
          </header>

          {el.message && (
            <p className="gc-note" role="note">
              <Info size={16} aria-hidden="true" /> {el.message}
            </p>
          )}
          {!data.platform.enabled && (
            <p className="gc-note" role="note">
              <Info size={16} aria-hidden="true" /> Gifts are paused on Fockis right now. Your settings are kept.
            </p>
          )}

          <section className="gc-card gc-master">
            <Gift size={22} aria-hidden="true" />
            <div>
              <strong id="gc-recv">Allow receiving gifts</strong>
              <span id="gc-recv-d">Let other eligible Fockis users send you virtual gifts.</span>
            </div>
            <Switch checked={draft.receiving} disabled={receivingLocked} onChange={(v) => set("receiving", v)} label="Allow receiving gifts" describedBy="gc-recv-d" />
          </section>
          <section className="gc-card gc-master">
            <Send size={22} aria-hidden="true" />
            <div>
              <strong>Allow sending gifts</strong>
              <span id="gc-send-d">Let you send virtual gifts to other eligible users.</span>
            </div>
            <Switch checked={draft.sending} disabled={sendingLocked} onChange={(v) => set("sending", v)} label="Allow sending gifts" describedBy="gc-send-d" />
          </section>

          <section className="gc-card gc-features" aria-labelledby="gc-feat-t">
            <h2 id="gc-feat-t">Manage gifts by feature</h2>
            <p className="gc-muted">Choose where other users can send you gifts.</p>
            <ul>
              {data.features.map((f) => {
                const Icon = FEATURE_ICON[f.key];
                const on = draft.features[f.key] !== false;
                const unavailable = !f.available;
                return (
                  <li key={f.key} className={unavailable || !draft.receiving ? "is-dim" : undefined}>
                    <Icon size={20} aria-hidden="true" />
                    <strong>{f.name}</strong>
                    <span className="gc-feat__desc">
                      {f.description}
                      {unavailable && <em className="gc-tag">Unavailable</em>}
                    </span>
                    <Switch checked={on && !unavailable} disabled={unavailable || !draft.receiving || receivingLocked} onChange={(v) => set("features", { ...draft.features, [f.key]: v })} label={`Gifts on ${f.name}`} />
                  </li>
                );
              })}
            </ul>
            {!draft.receiving && <p className="gc-muted gc-small">Turn on “Allow receiving gifts” to choose features. Your choices are kept.</p>}
          </section>

          <div className="gc-two">
            <section className="gc-card" aria-labelledby="gc-aud-t">
              <h2 id="gc-aud-t">Who can send you gifts?</h2>
              <div role="radiogroup" aria-labelledby="gc-aud-t" className="gc-radios">
                {AUDIENCE.map(([k, label]) => (
                  <label key={k}>
                    <input type="radio" name="gc-audience" checked={draft.audience === k} onChange={() => set("audience", k)} disabled={!draft.receiving} />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
              <p className="gc-muted gc-small">People you've blocked on Fockis can never send you gifts.</p>
            </section>
            <section className="gc-card" aria-labelledby="gc-more-t">
              <h2 id="gc-more-t">Additional preferences</h2>
              <ul className="gc-prefs">
                {(
                  [
                    ["notifications", "Gift notifications", Bell],
                    ["animations", "Show gift animations", Sparkles],
                    ["sounds", "Play gift sounds", Headphones],
                    ["showSenders", "Show sender names publicly", User],
                    ["showTotals", "Show received gift totals publicly", BarChart3],
                    ["showLeaderboard", "Show gift leaderboards", Users],
                  ] as [keyof Draft, string, ComponentType<LucideProps>][]
                ).map(([k, label, Icon]) => (
                  <li key={k}>
                    <Icon size={18} aria-hidden="true" />
                    <span>{label}</span>
                    <Switch checked={Boolean(draft[k])} onChange={(v) => set(k, v as never)} label={label} />
                  </li>
                ))}
              </ul>
              <p className="gc-muted gc-small">Hiding gifting activity never deletes your records.</p>
            </section>
          </div>

          <div className={`gc-savebar${dirty ? " is-dirty" : ""}`}>
            <p>
              <Info size={16} aria-hidden="true" /> Disabling gifts will not affect your existing coin balance, gift history or eligible earnings.
            </p>
            <span aria-live="polite" className={saveMsg ? (saveMsg.ok ? "gc-ok" : "gc-error") : "gc-muted"}>
              {saveMsg?.text ?? (dirty ? "Unsaved changes" : "")}
            </span>
            <button type="button" className="gc-btn gc-btn--primary" onClick={() => void save()} disabled={!dirty || saving}>
              {saving && <Loader2 size={16} className="gc-spin" aria-hidden="true" />} {saveMsg && !saveMsg.ok ? "Retry" : "Save Changes"}
            </button>
          </div>
        </main>

        <aside className="gc-side" aria-label="Wallet and shortcuts">
          <section className="gc-card gc-wallet">
            <header>
              <Coins size={24} className="gc-gold" aria-hidden="true" />
              <h2>My Wallet</h2>
            </header>
            <div className="gc-wallet__bal">
              <div>
                <span className="gc-muted">Available balance</span>
                <strong>{coins(data.wallet.coins)}</strong>
              </div>
              {!native && data.platform.purchases && !el.minor && (
                <Link to="/wallet/buy-coins" className="gc-btn gc-btn--primary">
                  Buy Coins
                </Link>
              )}
            </div>
            {native && <p className="gc-muted gc-small">Coins can be bought on fockis.com.</p>}
            <label className="gc-period">
              <span className="gc-muted gc-small">Period</span>
              <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
                {PERIODS.map((p) => (
                  <option key={p} value={p}>
                    Last {p} days
                  </option>
                ))}
              </select>
            </label>
            <ul className="gc-wallet__rows">
              <li>
                <Link to="/gifts/history?tab=received">
                  <Gift size={18} aria-hidden="true" /> Received gifts ({data.wallet.periodDays} days) <strong>{data.wallet.giftsReceived.toLocaleString()}</strong>
                  <ChevronRight size={16} aria-hidden="true" />
                </Link>
              </li>
              <li>
                <Link to="/gifts/history?tab=sent">
                  <Send size={18} aria-hidden="true" /> Sent gifts ({data.wallet.periodDays} days) <strong>{data.wallet.giftsSent.toLocaleString()}</strong>
                  <ChevronRight size={16} aria-hidden="true" />
                </Link>
              </li>
              <li>
                <Link to="/earnings">
                  <BarChart3 size={18} aria-hidden="true" /> Creator earnings <strong>{money(data.wallet.earnings.available + data.wallet.earnings.pending, data.wallet.earnings.currency)}</strong>
                  <ChevronRight size={16} aria-hidden="true" />
                </Link>
              </li>
            </ul>
            <p className="gc-muted gc-small">
              Earnings: {money(data.wallet.earnings.available, data.wallet.earnings.currency)} available, {money(data.wallet.earnings.pending, data.wallet.earnings.currency)} pending. Purchased coins aren't cash and can't be withdrawn.
            </p>
          </section>

          <section className="gc-card">
            <header className="gc-cardhead">
              <Gift size={22} className="gc-gold" aria-hidden="true" />
              <h2>
                Send a Gift <span className="gc-muted">(Preview)</span>
              </h2>
            </header>
            {data.catalog.length ? (
              <div className="gc-preview" aria-label="Gift catalog preview">
                {data.catalog.map((g) => (
                  <div key={g.id} className="gc-preview__item">
                    <GiftArt gift={g} size={34} />
                    <strong>{g.name}</strong>
                    <span>{coins(g.coinPrice)}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="gc-muted">No gifts are available right now.</p>
            )}
            <p className="gc-muted gc-small">Preview only — nothing is sent from here.</p>
          </section>

          <section className="gc-card">
            <header className="gc-cardhead">
              <CircleHelp size={22} className="gc-gold" aria-hidden="true" />
              <h2>Quick Links</h2>
            </header>
            <ul className="gc-links">
              <li>
                <Link to="/gifts/history">
                  <Gift size={18} aria-hidden="true" /> Gift History <ChevronRight size={16} aria-hidden="true" />
                </Link>
              </li>
              <li>
                <Link to="/wallet/transactions">
                  <Clock size={18} aria-hidden="true" /> Transaction History <ChevronRight size={16} aria-hidden="true" />
                </Link>
              </li>
              <li>
                <Link to="/wallet/spending-limits">
                  <ShieldCheck size={18} aria-hidden="true" /> Spending Limits <ChevronRight size={16} aria-hidden="true" />
                </Link>
              </li>
              <li>
                <Link to="/earnings">
                  <BarChart3 size={18} aria-hidden="true" /> Creator Earnings <ChevronRight size={16} aria-hidden="true" />
                </Link>
              </li>
              {!native && (
                <li>
                  <Link to="/wallet/buy-coins">
                    <Coins size={18} aria-hidden="true" /> Buy Coins <ChevronRight size={16} aria-hidden="true" />
                  </Link>
                </li>
              )}
              <li>
                <Link to="/earnings/cash-out">
                  <Wallet size={18} aria-hidden="true" /> Payout Settings <ChevronRight size={16} aria-hidden="true" />
                </Link>
              </li>
              <li>
                <Link to="/help/articles/gifts-coins">
                  <CircleHelp size={18} aria-hidden="true" /> Help: Gifts and Coins <ChevronRight size={16} aria-hidden="true" />
                </Link>
              </li>
              <li>
                <Link to="/support/submit-ticket">
                  <Headphones size={18} aria-hidden="true" /> Contact Support <ChevronRight size={16} aria-hidden="true" />
                </Link>
              </li>
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
