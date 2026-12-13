import { useState } from "react";
import { Link, NavLink, Navigate, Outlet, Route, Routes, useOutletContext } from "react-router-dom";
import {
  Boxes,
  ClipboardList,
  Coins,
  Download,
  FileSearch,
  FolderTree,
  Gift,
  LayoutDashboard,
  Lock,
  Scale,
  Settings,
  ShieldAlert,
  ToggleLeft,
  Users,
} from "lucide-react";

import { adminGcApi, errText } from "../../gifts-coins/gcApi";
import { Bars, ConfirmReason, State, Toggle, download, n, usd, useLoad, when, type Lean } from "./GcAdminParts";
import { AuditPage, CatalogPage, CategoriesPage, PackagesPage, ReconciliationPage, RiskPage, TransactionsPage, UsersPage } from "./GcAdminPages2";
import "./gca.scss";

type Perms = Record<string, boolean>;
export const usePerms = () => useOutletContext<{ perms: Perms }>().perms;

const NAV: { to: string; label: string; icon: typeof Gift; perm: string; end?: boolean }[] = [
  { to: "", label: "Overview", icon: LayoutDashboard, perm: "view", end: true },
  { to: "features", label: "Feature Availability", icon: ToggleLeft, perm: "view" },
  { to: "catalog", label: "Gift Catalog", icon: Gift, perm: "view" },
  { to: "categories", label: "Gift Categories", icon: FolderTree, perm: "view" },
  { to: "packages", label: "Coin Packages", icon: Boxes, perm: "view" },
  { to: "users", label: "Users & Wallets", icon: Users, perm: "wallets" },
  { to: "transactions", label: "Transactions", icon: ClipboardList, perm: "transactions" },
  { to: "reconciliation", label: "Reconciliation", icon: Scale, perm: "reconciliation" },
  { to: "risk", label: "Fraud & Risk", icon: ShieldAlert, perm: "risk" },
  { to: "settings", label: "Settings & Commissions", icon: Settings, perm: "view" },
  { to: "audit", label: "Audit Logs", icon: FileSearch, perm: "audit" },
];

function Layout() {
  const me = useLoad(() => adminGcApi.me(), []);
  if (me.loading || me.error) return <State loading={me.loading} error={me.error} onRetry={me.refetch} />;
  const perms = me.data ?? {};
  if (!Object.values(perms).some(Boolean))
    return (
      <div className="gca">
        <div className="gca-state">
          <Lock size={24} aria-hidden="true" />
          <p>Gifts &amp; Coins Management needs a gifts.* permission. Ask a Super Admin.</p>
        </div>
      </div>
    );
  return (
    <div className="gca">
      <header className="gca-banner">
        <Coins size={30} className="gca-gold" aria-hidden="true" />
        <div>
          <h1>Gifts &amp; Coins Management</h1>
          <p>Manage virtual gifts, coin purchases, creator monetization and platform-wide gifting activity.</p>
        </div>
      </header>
      <div className="gca-body">
        <nav className="gca-subnav" aria-label="Gifts & Coins">
          {NAV.filter((x) => perms[x.perm]).map((x) => (
            <NavLink key={x.to} to={x.to ? `/admin/gifts-coins/${x.to}` : "/admin/gifts-coins"} end={x.end} className={({ isActive }) => (isActive ? "is-active" : undefined)}>
              <x.icon size={17} aria-hidden="true" /> {x.label}
            </NavLink>
          ))}
        </nav>
        <main className="gca-main">
          <Outlet context={{ perms }} />
        </main>
      </div>
    </div>
  );
}

/* ================================================================ overview */

function Overview() {
  const perms = usePerms();
  const [days, setDays] = useState(30);
  const q = useLoad(() => adminGcApi.overview(days), [days]);
  const d = q.data as Lean | null;
  const [exporting, setExporting] = useState(false);
  const exportGifts = async () => {
    setExporting(true);
    try {
      const from = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
      download(await adminGcApi.exportCsv("gifts", { from }), `fockis-gifts-${from}.csv`);
    } catch (e) {
      alert(errText(e, "Export failed."));
    } finally {
      setExporting(false);
    }
  };
  const a = d?.availability;
  return (
    <>
      <div className="gca-toolbar">
        <label>
          <span className="gca-sr">Period</span>
          <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
            <option value={365}>Last 12 months</option>
          </select>
        </label>
        {a && (
          <span className={`gca-status${a.enabled ? " is-on" : ""}`} role="status">
            {a.enabled ? "Gifts & Coins is on" : "Gifts & Coins is paused"}
            {a.enabled && (!a.purchases || !a.sending || !a.receiving || !a.payouts) && " · some functions paused"}
          </span>
        )}
        <span className="gca-grow" />
        {perms.export && (
          <button type="button" className="gca-btn gca-btn--outline" onClick={() => void exportGifts()} disabled={exporting}>
            <Download size={16} aria-hidden="true" /> Export Reports
          </button>
        )}
        <Link to="/admin/gifts-coins/settings" className="gca-btn gca-btn--outline">
          <Settings size={16} aria-hidden="true" /> Settings
        </Link>
      </div>
      <State loading={q.loading && !d} error={q.error} onRetry={q.refetch}>
        {d && (
          <>
            <div className="gca-stats">
              <Stat label="Coins purchased" value={n(d.totals.coinsPurchased)} sub={`${n(d.totals.purchases)} purchases`} />
              <Stat label="Gross coin sales" value={usd(d.totals.grossSalesCents)} sub={d.totals.purchasesWithoutPrice ? `${n(d.totals.purchasesWithoutPrice)} older purchases without a recorded price` : "Card payments recorded"} />
              <Stat label="Coins spent on gifts" value={n(d.totals.coinsSpent)} />
              <Stat label="Outstanding coin balances" value={n(d.totals.outstandingCoins)} sub="Liability: unspent coins, all time" />
              <Stat label="Gifts sent" value={n(d.totals.giftsSent)} />
              <Stat label="Creators receiving gifts" value={n(d.totals.activeCreators)} />
              <Stat label="Creator earnings" value={usd(d.totals.creatorEarningsCents)} sub="Recorded, pending or available" />
              <Stat label="Platform revenue (recognized)" value={usd(d.totals.platformRevenueCents)} sub="Platform share of gifts under the commission policy" />
              <Stat label="Pending payouts" value={n(d.totals.pendingPayouts)} sub={usd(d.totals.pendingPayoutAmount)} />
              <Stat label="Flagged transactions" value={n(d.totals.flagged)} link={perms.risk ? "/admin/gifts-coins/risk" : undefined} />
            </div>

            <div className="gca-grid2">
              <section className="gca-card">
                <h2>Coin purchases over time</h2>
                <Bars rows={d.series.purchases.map((r: Lean) => ({ key: r.day, value: r.coins }))} label="Coins purchased per day" valueLabel="coins" />
              </section>
              <section className="gca-card">
                <h2>Gifts sent over time</h2>
                <Bars rows={d.series.gifts.map((r: Lean) => ({ key: r.day, value: r.coins }))} label="Coins spent on gifts per day" valueLabel="coins" />
              </section>
            </div>

            <div className="gca-grid2">
              <section className="gca-card">
                <h2>Gifts by feature</h2>
                <table className="gca-table">
                  <thead>
                    <tr>
                      <th>Feature</th>
                      <th className="gca-num">Gifts</th>
                      <th className="gca-num">Coins</th>
                      <th className="gca-num">Platform share</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.byFeature.map((r: Lean) => (
                      <tr key={r.feature}>
                        <td>{r.name}</td>
                        <td className="gca-num">{n(r.count)}</td>
                        <td className="gca-num">{n(r.coins)}</td>
                        <td className="gca-num">{usd(r.platformCents)}</td>
                      </tr>
                    ))}
                    {!d.byFeature.length && (
                      <tr>
                        <td colSpan={4} className="gca-muted">
                          No gifts in this period.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </section>
              <section className="gca-card">
                <h2>Feature availability</h2>
                <ul className="gca-featlist">
                  {d.features.map((f: Lean) => (
                    <li key={f.key}>
                      <span>{f.name}</span>
                      <span className={`gca-pill${f.sendEnabled && f.receiveEnabled ? " is-on" : ""}`}>{f.sendEnabled && f.receiveEnabled ? "On" : "Off"}</span>
                    </li>
                  ))}
                </ul>
              </section>
            </div>

            <section className="gca-card">
              <h2>Recent gift transactions</h2>
              <div className="gca-tablewrap">
                <table className="gca-table">
                  <thead>
                    <tr>
                      <th>Reference</th>
                      <th>Sender → Recipient</th>
                      <th>Gift</th>
                      <th className="gca-num">Coins</th>
                      <th>Status</th>
                      <th>Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.recentGifts.map((g: Lean) => (
                      <tr key={g.id}>
                        <td className="gca-mono">{g.reference}</td>
                        <td>
                          @{g.sender.username || g.sender.name} → @{g.recipient.username || g.recipient.name}
                        </td>
                        <td>
                          {g.emoji} {g.quantity > 1 ? `${g.quantity} × ` : ""}
                          {g.giftName}
                        </td>
                        <td className="gca-num">{n(g.coins)}</td>
                        <td>{g.status}</td>
                        <td>{when(g.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!d.recentGifts.length && <p className="gca-muted">No gifts yet.</p>}
            </section>

            <div className="gca-grid2">
              <section className="gca-card">
                <h2>Recent coin purchases</h2>
                <ul className="gca-rows">
                  {d.recentPurchases.map((p: Lean) => (
                    <li key={p.id}>
                      <span>
                        @{p.user?.username ?? "unknown"} · {n(p.coins)} coins
                      </span>
                      <span className="gca-muted">
                        {usd(p.priceCents)} · {when(p.createdAt)}
                      </span>
                    </li>
                  ))}
                  {!d.recentPurchases.length && <li className="gca-muted">No purchases yet.</li>}
                </ul>
              </section>
              <section className="gca-card">
                <h2>Pending creator payouts</h2>
                <ul className="gca-rows">
                  {d.pendingPayoutRows.map((p: Lean) => (
                    <li key={p.id}>
                      <span>
                        @{p.user?.username ?? "unknown"} · {usd(p.amountCents, p.currency)}
                      </span>
                      <span className="gca-muted">
                        {p.status} · {when(p.createdAt)}
                      </span>
                    </li>
                  ))}
                  {!d.pendingPayoutRows.length && <li className="gca-muted">No pending payouts.</li>}
                </ul>
                <p className="gca-muted gca-small">Payouts are paid through Stripe Connect; status updates come from Stripe.</p>
              </section>
            </div>
          </>
        )}
      </State>
    </>
  );
}

function Stat({ label, value, sub, link }: { label: string; value: string; sub?: string; link?: string }) {
  const inner = (
    <>
      <span>{label}</span>
      <strong>{value}</strong>
      {sub && <small>{sub}</small>}
    </>
  );
  return link ? (
    <Link to={link} className="gca-stat">
      {inner}
    </Link>
  ) : (
    <div className="gca-stat">{inner}</div>
  );
}

/* ================================================================ features */

function Features() {
  const perms = usePerms();
  const q = useLoad(() => adminGcApi.features(), []);
  const [pending, setPending] = useState<{ key: string; field: string; name: string } | null>(null);
  const [error, setError] = useState("");
  const change = async (key: string, field: string, value: boolean, name: string) => {
    setError("");
    if (!value) return setPending({ key, field, name });
    try {
      q.setData(await adminGcApi.setFeature(key, { [field]: value }));
    } catch (e) {
      setError(errText(e));
    }
  };
  return (
    <>
      <h2 className="gca-title">Manage Gifting Availability</h2>
      <p className="gca-muted">Turn gifting on or off per feature without a deployment. Turning a feature off never changes people's own preferences or past gifts. Features marked “not wired yet” have no gift button in the app in this release.</p>
      {error && <p className="gca-error">{error}</p>}
      <State loading={q.loading && !q.data} error={q.error} onRetry={q.refetch}>
        <div className="gca-tablewrap">
          <table className="gca-table">
            <thead>
              <tr>
                <th>Feature</th>
                <th>Status</th>
                <th>Sending</th>
                <th>Receiving</th>
                <th>Blocked regions</th>
                <th>Last modified</th>
              </tr>
            </thead>
            <tbody>
              {((q.data as Lean[]) ?? []).map((f) => (
                <tr key={f.key}>
                  <td>
                    <strong>{f.name}</strong>
                    {!f.wired && <div className="gca-muted gca-small">Not wired yet</div>}
                  </td>
                  <td>
                    <span className={`gca-pill${f.sendEnabled && f.receiveEnabled ? " is-on" : ""}`}>{f.sendEnabled && f.receiveEnabled ? "Available" : "Unavailable"}</span>
                  </td>
                  <td>
                    <Toggle checked={f.sendEnabled} disabled={!perms.features} label={`Sending in ${f.name}`} onChange={(v) => void change(f.key, "sendEnabled", v, f.name)} />
                  </td>
                  <td>
                    <Toggle checked={f.receiveEnabled} disabled={!perms.features} label={`Receiving in ${f.name}`} onChange={(v) => void change(f.key, "receiveEnabled", v, f.name)} />
                  </td>
                  <td>
                    <input
                      className="gca-input-sm"
                      aria-label={`Blocked countries for ${f.name}`}
                      placeholder="e.g. FR, DE"
                      defaultValue={(f.blockedCountries ?? []).join(", ")}
                      disabled={!perms.features}
                      onBlur={(e) => {
                        const list = e.target.value.split(",").map((s) => s.trim().toUpperCase()).filter(Boolean);
                        if (list.join(",") !== (f.blockedCountries ?? []).join(",")) void adminGcApi.setFeature(f.key, { blockedCountries: list }).then(q.setData, (err) => setError(errText(err)));
                      }}
                    />
                  </td>
                  <td className="gca-small">
                    {when(f.updatedAt)}
                    {f.updatedBy && <div className="gca-muted">by {f.updatedBy}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </State>
      {pending && (
        <ConfirmReason
          title={`Turn off gifts in ${pending.name}?`}
          text="New gifts here will stop immediately. Balances, history and earnings are kept, and people's own settings are not changed."
          confirmLabel="Turn off"
          danger
          onClose={() => setPending(null)}
          onConfirm={async (reason) => {
            q.setData(await adminGcApi.setFeature(pending.key, { [pending.field]: false, confirm: true, reason }));
          }}
        />
      )}
    </>
  );
}

/* ================================================================ settings & commissions */

const GLOBAL_TOGGLES: [string, string, string][] = [
  ["enabled", "Enable Gifts & Coins system", "Master switch. Off pauses all gifting; nothing is deleted."],
  ["purchasesEnabled", "Allow new coin purchases", ""],
  ["sendingEnabled", "Allow sending gifts", ""],
  ["receivingEnabled", "Allow receiving gifts", ""],
  ["monetizationEnabled", "Allow creator monetization", "Off also pauses receiving, so no gift arrives without earnings."],
  ["payoutRequestsEnabled", "Allow new payout requests", "Earnings stay recorded while paused."],
  ["animationsEnabled", "Allow gift animations", ""],
];

function SettingsPage() {
  const perms = usePerms();
  const q = useLoad(() => adminGcApi.settings(), []);
  const c = q.data as Lean | null;
  const [pending, setPending] = useState<string | null>(null);
  const [form, setForm] = useState<Lean | null>(null);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const f = form ?? c;
  const toggle = async (k: string, v: boolean) => {
    setError("");
    if (!v && k !== "animationsEnabled") return setPending(k);
    try {
      q.setData(await adminGcApi.saveSettings({ [k]: v }));
    } catch (e) {
      setError(errText(e));
    }
  };
  const saveLimits = async () => {
    if (!form) return;
    setError("");
    setMsg("");
    const num = (v: unknown) => (v === "" || v === null || v === undefined ? null : Number(v));
    try {
      q.setData(
        await adminGcApi.saveSettings({
          holdDays: Number(form.holdDays),
          highValueCoins: Number(form.highValueCoins),
          maxQuantity: Number(form.maxQuantity),
          dailyCoinsMax: num(form.dailyCoinsMax),
          weeklyCoinsMax: num(form.weeklyCoinsMax),
          monthlyCoinsMax: num(form.monthlyCoinsMax),
          maxGiftCoins: num(form.maxGiftCoins),
          unknownAge: form.unknownAge,
          blockedCountries: String(form.blockedCountriesText ?? (form.blockedCountries ?? []).join(", ")).split(",").map((s: string) => s.trim().toUpperCase()).filter(Boolean),
        }),
      );
      setForm(null);
      setMsg("Saved.");
    } catch (e) {
      setError(errText(e));
    }
  };
  return (
    <>
      <h2 className="gca-title">Global Gifts &amp; Coins Controls</h2>
      {error && <p className="gca-error">{error}</p>}
      <State loading={q.loading && !c} error={q.error} onRetry={q.refetch}>
        {c && f && (
          <>
            <section className="gca-card">
              <ul className="gca-toggles">
                {GLOBAL_TOGGLES.map(([k, label, hint]) => (
                  <li key={k}>
                    <div>
                      <strong>{label}</strong>
                      {hint && <span className="gca-muted gca-small">{hint}</span>}
                    </div>
                    <Toggle checked={c[k] !== false} disabled={!perms.settings} label={label} onChange={(v) => void toggle(k, v)} />
                  </li>
                ))}
              </ul>
            </section>

            <section className="gca-card">
              <h2>Limits and safeguards</h2>
              <div className="gca-form2">
                {(
                  [
                    ["holdDays", "Earnings holding period (days)", "Before gift earnings can be paid out."],
                    ["highValueCoins", "Second confirmation from (coins)", ""],
                    ["maxQuantity", "Most gifts per send", ""],
                    ["maxGiftCoins", "Largest single gift (coins)", "Empty = no platform cap"],
                    ["dailyCoinsMax", "Daily spending cap (coins)", ""],
                    ["weeklyCoinsMax", "Weekly spending cap (coins)", ""],
                    ["monthlyCoinsMax", "Monthly spending cap (coins)", ""],
                  ] as const
                ).map(([k, label, hint]) => (
                  <label key={k} className="gca-field">
                    <span>{label}</span>
                    <input type="number" min={0} disabled={!perms.settings} value={f[k] ?? ""} onChange={(e) => setForm({ ...f, [k]: e.target.value })} />
                    {hint && <small className="gca-muted">{hint}</small>}
                  </label>
                ))}
                <label className="gca-field">
                  <span>Accounts without a date of birth</span>
                  <select disabled={!perms.settings} value={f.unknownAge} onChange={(e) => setForm({ ...f, unknownAge: e.target.value })}>
                    <option value="allow">Allow (current behaviour)</option>
                    <option value="block">Require a date of birth</option>
                  </select>
                  <small className="gca-muted">Members under 18 can never buy, send or receive gifts.</small>
                </label>
                <label className="gca-field">
                  <span>Countries where gifting isn't offered</span>
                  <input disabled={!perms.settings} value={f.blockedCountriesText ?? (f.blockedCountries ?? []).join(", ")} placeholder="ISO codes, e.g. FR, DE" onChange={(e) => setForm({ ...f, blockedCountriesText: e.target.value })} />
                </label>
              </div>
              {msg && <p className="gca-ok">{msg}</p>}
              {perms.settings && (
                <div className="gca-actions">
                  <button type="button" className="gca-btn gca-btn--primary" disabled={!form} onClick={() => void saveLimits()}>
                    Save
                  </button>
                </div>
              )}
            </section>

            <Commissions canEdit={Boolean(perms.commissions)} />
          </>
        )}
      </State>
      {pending && (
        <ConfirmReason
          title="Confirm platform-wide restriction"
          text={`${GLOBAL_TOGGLES.find((t) => t[0] === pending)?.[1]} will be turned off for everyone. Balances, transactions, earnings and history are kept.`}
          confirmLabel="Turn off"
          danger
          onClose={() => setPending(null)}
          onConfirm={async (reason) => {
            q.setData(await adminGcApi.saveSettings({ [pending]: false, confirm: true, reason }));
          }}
        />
      )}
    </>
  );
}

function Commissions({ canEdit }: { canEdit: boolean }) {
  const q = useLoad(() => adminGcApi.commissions(), []);
  const [form, setForm] = useState({ centsPer100Coins: "", sharePct: "", note: "" });
  const [preview, setPreview] = useState<Lean | null>(null);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const body = () => ({ centsPer100Coins: Number(form.centsPer100Coins), creatorShareBps: Math.round(Number(form.sharePct) * 100), note: form.note });
  const c = q.data as Lean | null;
  return (
    <section className="gca-card">
      <h2>Platform Commissions</h2>
      <p className="gca-muted gca-small">Every gift stores the policy version used. A new policy only applies to gifts sent after it takes effect; finalized transactions never change.</p>
      <State loading={q.loading && !c} error={q.error} onRetry={q.refetch}>
        {c && (
          <>
            <p>
              Current policy <strong>v{c.current.version}</strong>: 100 coins = {usd(c.current.centsPer100Coins)}, creator share {(c.current.creatorShareBps / 100).toFixed(2)}%.
            </p>
            {canEdit && (
              <div className="gca-form2">
                <label className="gca-field">
                  <span>Value of 100 coins (cents)</span>
                  <input type="number" min={0} value={form.centsPer100Coins} onChange={(e) => (setForm({ ...form, centsPer100Coins: e.target.value }), setPreview(null))} />
                </label>
                <label className="gca-field">
                  <span>Creator share (%)</span>
                  <input type="number" min={0} max={100} step={0.01} value={form.sharePct} onChange={(e) => (setForm({ ...form, sharePct: e.target.value }), setPreview(null))} />
                </label>
                <label className="gca-field gca-span2">
                  <span>Note</span>
                  <input value={form.note} maxLength={300} onChange={(e) => setForm({ ...form, note: e.target.value })} />
                </label>
              </div>
            )}
            {error && <p className="gca-error">{error}</p>}
            {preview && (
              <table className="gca-table">
                <thead>
                  <tr>
                    <th className="gca-num">Coins</th>
                    <th className="gca-num">Gross</th>
                    <th className="gca-num">Creator</th>
                    <th className="gca-num">Fockis</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.examples.map((x: Lean) => (
                    <tr key={x.coins}>
                      <td className="gca-num">{n(x.coins)}</td>
                      <td className="gca-num">{usd(x.grossCents)}</td>
                      <td className="gca-num">{usd(x.creatorCents)}</td>
                      <td className="gca-num">{usd(x.platformCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {canEdit && (
              <div className="gca-actions">
                <button type="button" className="gca-btn gca-btn--outline" disabled={!form.centsPer100Coins || form.sharePct === ""} onClick={() => adminGcApi.previewCommission(body()).then(setPreview, (e) => setError(errText(e)))}>
                  Preview calculation
                </button>
                <button type="button" className="gca-btn gca-btn--primary" disabled={!preview} onClick={() => setConfirming(true)}>
                  Publish policy
                </button>
              </div>
            )}
            <details className="gca-details">
              <summary>Version history ({c.versions.length})</summary>
              <ul className="gca-rows">
                {c.versions.map((v: Lean) => (
                  <li key={v.version}>
                    <span>
                      v{v.version}: 100 coins = {usd(v.centsPer100Coins)}, creator {(v.creatorShareBps / 100).toFixed(2)}%
                    </span>
                    <span className="gca-muted">
                      from {when(v.effectiveAt)} {v.note && `· ${v.note}`}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          </>
        )}
      </State>
      {confirming && (
        <ConfirmReason
          title="Publish commission policy?"
          text="It applies to gifts sent from now on. Past gifts keep the policy they were sent under."
          confirmLabel="Publish"
          onClose={() => setConfirming(false)}
          onConfirm={async (reason) => {
            q.setData(await adminGcApi.publishCommission({ ...body(), note: form.note || reason, confirm: true }));
            setPreview(null);
            setForm({ centsPer100Coins: "", sharePct: "", note: "" });
          }}
        />
      )}
    </section>
  );
}

/** Admin Center → Gifts & Coins Management (mounted at /admin/gifts-coins/*). Every page is also checked on the server. */
export default function GiftsCoinsAdminRoutes() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Overview />} />
        <Route path="features" element={<Features />} />
        <Route path="catalog" element={<CatalogPage />} />
        <Route path="categories" element={<CategoriesPage />} />
        <Route path="packages" element={<PackagesPage />} />
        <Route path="users" element={<UsersPage />} />
        <Route path="users/:id" element={<UsersPage />} />
        <Route path="transactions" element={<TransactionsPage />} />
        <Route path="reconciliation" element={<ReconciliationPage />} />
        <Route path="risk" element={<RiskPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="audit" element={<AuditPage />} />
        <Route path="*" element={<Navigate to="/admin/gifts-coins" replace />} />
      </Route>
    </Routes>
  );
}

