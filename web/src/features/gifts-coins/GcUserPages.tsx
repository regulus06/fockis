import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CardElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { Check, ChevronLeft, ChevronRight, Coins, Gift, Info, Loader2, Lock, ShieldCheck } from "lucide-react";

import StripeProvider from "../payments/StripeProvider";
import { SettingsNav } from "./GiftsCoinsSettingsPage";
import { coins, errText, gcApi, inNativeApp, money, type CoinPackage, type Lean, type Summary } from "./gcApi";
import "./gc.scss";

const FEATURE_NAME: Record<string, string> = { home: "Home (Feed)", waves: "Waves", live: "Live", music: "Music", news: "News & Media", profile: "Profile", messages: "Messages", academy: "Academy", events: "Events", portfolio: "Portfolio", groups: "Groups" };
const STATUS: Record<string, string> = { completed: "Completed", failed: "Not sent", pending: "Processing", reversed: "Reversed" };

function Shell({ title, intro, children }: { title: string; intro?: string; children: ReactNode }) {
  return (
    <div className="gc-page">
      <div className="gc-layout gc-layout--two">
        <SettingsNav />
        <main className="gc-main">
          <header className="gc-head gc-head--plain">
            <div>
              <h1>{title}</h1>
              {intro && <p>{intro}</p>}
            </div>
          </header>
          {children}
        </main>
      </div>
    </div>
  );
}

function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) {
  if (pages <= 1) return null;
  return (
    <nav className="gc-pager" aria-label="Pages">
      <button type="button" className="gc-btn gc-btn--outline gc-btn--sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        <ChevronLeft size={16} aria-hidden="true" /> Previous
      </button>
      <span>
        Page {page} of {pages}
      </span>
      <button type="button" className="gc-btn gc-btn--outline gc-btn--sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        Next <ChevronRight size={16} aria-hidden="true" />
      </button>
    </nav>
  );
}

const when = (d: string) => new Date(d).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/* ================================================================ /gifts/history */

export function GiftHistoryPage() {
  const [params, setParams] = useSearchParams();
  const tab = ["sent", "received"].includes(params.get("tab") ?? "") ? (params.get("tab") as string) : "all";
  const [data, setData] = useState<Lean | null>(null);
  const [error, setError] = useState("");
  const q = Object.fromEntries(params.entries());
  const page = Number(q.page) || 1;

  useEffect(() => {
    setData(null);
    setError("");
    gcApi.history({ ...q, tab, page }).then(setData, (e) => setError(errText(e, "Gift history couldn't be loaded.")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  const setQ = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    if (k !== "page") next.delete("page");
    setParams(next);
  };

  return (
    <Shell title="Gift History" intro="Gifts you sent and received. History is kept even if gifting is turned off or the content is removed.">
      <div className="gc-tabs gc-tabs--page" role="tablist" aria-label="Gift history">
        {(
          [
            ["all", "All Activity"],
            ["sent", "Sent Gifts"],
            ["received", "Received Gifts"],
          ] as const
        ).map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "is-on" : ""} onClick={() => setQ("tab", k === "all" ? "" : k)}>
            {label}
          </button>
        ))}
      </div>
      <div className="gc-filters">
        <label>
          <span>From</span>
          <input type="date" value={q.from ?? ""} onChange={(e) => setQ("from", e.target.value)} />
        </label>
        <label>
          <span>To</span>
          <input type="date" value={q.to ?? ""} onChange={(e) => setQ("to", e.target.value)} />
        </label>
        <label>
          <span>Feature</span>
          <select value={q.feature ?? ""} onChange={(e) => setQ("feature", e.target.value)}>
            <option value="">All features</option>
            {Object.entries(FEATURE_NAME).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Status</span>
          <select value={q.status ?? ""} onChange={(e) => setQ("status", e.target.value)}>
            <option value="">Any status</option>
            <option value="completed">Completed</option>
            <option value="failed">Not sent</option>
            <option value="reversed">Reversed</option>
          </select>
        </label>
      </div>
      {error && (
        <p className="gc-error" role="alert">
          {error}
        </p>
      )}
      {!data && !error && (
        <p className="gc-muted gc-center">
          <Loader2 size={18} className="gc-spin" aria-hidden="true" /> Loading…
        </p>
      )}
      {data && !data.items.length && (
        <div className="gc-empty">
          <Gift size={28} aria-hidden="true" />
          <strong>No gifts yet.</strong>
          <span className="gc-muted">{tab === "received" ? "Gifts people send you will appear here." : "Gifts you send will appear here."}</span>
        </div>
      )}
      {data && data.items.length > 0 && (
        <ul className="gc-history">
          {data.items.map((r: Lean) => (
            <li key={r.id}>
              <span className="gc-art gc-art--emoji" aria-hidden="true">
                {r.emoji || "🎁"}
              </span>
              <div className="gc-history__main">
                <strong>
                  {r.quantity > 1 ? `${r.quantity} × ` : ""}
                  {r.giftName}
                </strong>
                <span>
                  {r.direction === "sent" ? "To" : "From"} {r.person.name}
                  {r.person.username && <span className="gc-muted"> @{r.person.username}</span>}
                </span>
                <span className="gc-muted gc-small">
                  {[r.feature ? FEATURE_NAME[r.feature] ?? r.feature : null, when(r.createdAt), r.reference].filter(Boolean).join(" · ")}
                </span>
                {r.content && (r.feature === "waves" || r.content.type === "live") && (
                  <Link className="gc-small" to={r.content.type === "live" ? `/live/${r.content.id}` : `/waves/${r.content.id}`}>
                    View content
                  </Link>
                )}
              </div>
              <div className="gc-history__end">
                <strong className={r.direction === "sent" ? "" : "gc-ok"}>
                  {r.direction === "sent" ? "−" : "+"}
                  {coins(r.coins)}
                </strong>
                <span className={`gc-tag${r.status === "completed" ? " gc-tag--ok" : ""}`}>{STATUS[r.status] ?? r.status}</span>
                {r.failureReason === "insufficient_balance" && <span className="gc-muted gc-small">No coins were taken.</span>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {data && <Pager page={data.page} pages={data.pages} onPage={(p) => setQ("page", String(p))} />}
    </Shell>
  );
}

/* ================================================================ /wallet/transactions */

const TYPE_LABEL: Record<string, string> = { PURCHASE: "Coin purchase", GIFT_SENT: "Gift sent", GIFT_RECEIVED: "Gift coins received (before December 2026)", REFUND: "Coins returned", BONUS: "Bonus coins", CONTENT_PURCHASE: "Content purchase", CONTENT_REVENUE: "Content revenue" };

export function WalletTransactionsPage() {
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<Lean | null>(null);
  const [error, setError] = useState("");
  const type = params.get("type") ?? "";
  const page = Number(params.get("page")) || 1;
  useEffect(() => {
    setData(null);
    gcApi.walletHistory({ type: type || undefined, page }).then(setData, (e) => setError(errText(e, "Transactions couldn't be loaded.")));
  }, [type, page]);
  return (
    <Shell title="Transaction History" intro="Coin purchases, gifts and returned coins. Card details are never shown here.">
      <div className="gc-filters">
        <label>
          <span>Type</span>
          <select value={type} onChange={(e) => setParams(e.target.value ? { type: e.target.value } : {})}>
            <option value="">All</option>
            <option value="PURCHASE">Coin purchases</option>
            <option value="GIFT_SENT">Gifts sent</option>
            <option value="REFUND">Coins returned</option>
            <option value="BONUS">Bonus coins</option>
          </select>
        </label>
      </div>
      {error && <p className="gc-error">{error}</p>}
      {!data && !error && <p className="gc-muted gc-center">Loading…</p>}
      {data && !data.items.length && <p className="gc-empty gc-muted">No transactions yet.</p>}
      {data && data.items.length > 0 && (
        <div className="gc-tablewrap">
          <table className="gc-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Type</th>
                <th>Details</th>
                <th>Reference</th>
                <th className="gc-num">Coins</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((r: Lean) => (
                <tr key={r.id}>
                  <td>{when(r.createdAt)}</td>
                  <td>{TYPE_LABEL[r.type] ?? r.type}</td>
                  <td>{r.description}</td>
                  <td className="gc-mono">{r.reference || "—"}</td>
                  <td className={`gc-num${r.amount > 0 ? " gc-ok" : ""}`}>
                    {r.amount > 0 ? "+" : "−"}
                    {Math.abs(r.amount).toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && <Pager page={data.page} pages={data.pages} onPage={(p) => setParams({ ...(type ? { type } : {}), page: String(p) })} />}
    </Shell>
  );
}

/* ================================================================ /wallet/spending-limits */

export function SpendingLimitsPage() {
  const [data, setData] = useState<Summary | null>(null);
  const [form, setForm] = useState<Lean>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    gcApi.summary(30).then(
      (s) => {
        setData(s);
        setForm({ dailyLimit: s.prefs.dailyLimit ?? "", weeklyLimit: s.prefs.weeklyLimit ?? "", monthlyLimit: s.prefs.monthlyLimit ?? "", maxGiftCoins: s.prefs.maxGiftCoins ?? "", confirmGifts: s.prefs.confirmGifts, pausedUntil: s.prefs.pausedUntil ? s.prefs.pausedUntil.slice(0, 10) : "" });
      },
      (e) => setMsg({ ok: false, text: errText(e) }),
    );
  }, []);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const num = (v: unknown) => (v === "" || v === null || v === undefined ? null : Number(v));
    try {
      const s = await gcApi.savePrefs({ dailyLimit: num(form.dailyLimit), weeklyLimit: num(form.weeklyLimit), monthlyLimit: num(form.monthlyLimit), maxGiftCoins: num(form.maxGiftCoins), pausedUntil: form.pausedUntil ? new Date(`${form.pausedUntil}T23:59:59`).toISOString() : null } as never);
      setData(s);
      setMsg({ ok: true, text: "Your spending limits were saved." });
    } catch (err) {
      setMsg({ ok: false, text: errText(err) });
    } finally {
      setBusy(false);
    }
  };
  if (data?.eligibility.minor)
    return (
      <Shell title="Spending Limits">
        <p className="gc-note">Gifts and coins are available to members 18 and older.</p>
      </Shell>
    );
  return (
    <Shell title="Spending Limits" intro="Optional limits on how many coins you can spend on gifts. Fockis may set lower limits; yours can only be stricter.">
      {!data ? (
        <p className="gc-muted gc-center">Loading…</p>
      ) : (
        <form className="gc-card gc-form" onSubmit={(e) => void save(e)}>
          {(
            [
              ["dailyLimit", "Daily limit (coins)"],
              ["weeklyLimit", "Weekly limit (coins)"],
              ["monthlyLimit", "Monthly limit (coins)"],
              ["maxGiftCoins", "Largest single gift (coins)"],
            ] as const
          ).map(([k, label]) => (
            <label key={k} className="gc-field">
              <span>{label}</span>
              <input type="number" min={1} step={1} inputMode="numeric" placeholder="No limit" value={form[k] ?? ""} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
            </label>
          ))}
          <label className="gc-field">
            <span>Pause gift spending until</span>
            <input type="date" value={form.pausedUntil ?? ""} min={new Date().toISOString().slice(0, 10)} onChange={(e) => setForm({ ...form, pausedUntil: e.target.value })} />
            <small className="gc-muted">Leave empty to allow spending. You can't send gifts until this date.</small>
          </label>
          <p className="gc-muted gc-small">
            <ShieldCheck size={14} aria-hidden="true" /> Every gift already asks you to confirm before coins are used.
          </p>
          {msg && (
            <p className={msg.ok ? "gc-ok" : "gc-error"} role="status">
              {msg.text}
            </p>
          )}
          <div className="gc-actions gc-actions--start">
            <button type="submit" className="gc-btn gc-btn--primary" disabled={busy}>
              {busy && <Loader2 size={16} className="gc-spin" aria-hidden="true" />} Save limits
            </button>
          </div>
        </form>
      )}
    </Shell>
  );
}

/* ================================================================ /wallet/buy-coins */

function PayForm({ pkg, onDone, onCancel }: { pkg: CoinPackage; onDone: (r: Lean) => void; onCancel: () => void }) {
  const stripe = useStripe();
  const elements = useElements();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pay = async (e: FormEvent) => {
    e.preventDefault();
    if (!stripe || !elements || busy) return;
    const card = elements.getElement(CardElement);
    if (!card) return;
    setBusy(true);
    setError("");
    try {
      const intent = await gcApi.createPurchase(pkg.id);
      const r = await stripe.confirmCardPayment(intent.clientSecret, { payment_method: { card } });
      if (r.error) throw new Error(r.error.message ?? "Your payment wasn't completed.");
      if (r.paymentIntent?.status !== "succeeded") throw new Error("Your payment is still processing. Your coins will arrive when it completes.");
      // Coins are credited by the server after it checks the payment with Stripe (once, even if this is retried).
      onDone(await gcApi.confirmPurchase(r.paymentIntent.id));
    } catch (err) {
      setError(err instanceof Error && !(err as Lean).response ? err.message : errText(err, "Your payment couldn't be completed. You weren't charged twice."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="gc-card gc-pay" onSubmit={(e) => void pay(e)}>
      <h2>
        {coins(pkg.totalCoins)} for {money(pkg.priceCents, pkg.currency)}
      </h2>
      <label className="gc-field">
        <span>Card</span>
        <div className="gc-cardinput">
          <CardElement options={{ hidePostalCode: false, style: { base: { fontSize: "16px", color: "#111827" } } }} />
        </div>
      </label>
      <p className="gc-muted gc-small">
        <Lock size={14} aria-hidden="true" /> Payments are processed by Stripe. Fockis never sees or stores your card number.
      </p>
      {error && (
        <p className="gc-error" role="alert">
          {error}
        </p>
      )}
      <div className="gc-actions">
        <button type="button" className="gc-btn gc-btn--outline" onClick={onCancel} disabled={busy}>
          Back
        </button>
        <button type="submit" className="gc-btn gc-btn--primary" disabled={!stripe || busy}>
          {busy && <Loader2 size={16} className="gc-spin" aria-hidden="true" />} Pay {money(pkg.priceCents, pkg.currency)}
        </button>
      </div>
    </form>
  );
}

export function BuyCoinsPage() {
  const [params] = useSearchParams();
  const returnTo = params.get("returnTo") ?? "";
  const safeReturn = returnTo.startsWith("/") && !returnTo.startsWith("//") ? returnTo : "";
  const [packages, setPackages] = useState<CoinPackage[] | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<CoinPackage | null>(null);
  const [paying, setPaying] = useState(false);
  const [done, setDone] = useState<Lean | null>(null);
  useEffect(() => {
    gcApi.packages().then(setPackages, (e) => setError(errText(e, "Coin packages couldn't be loaded.")));
    gcApi.summary(30).then(setSummary, () => undefined);
  }, []);

  if (inNativeApp())
    return (
      <Shell title="Buy Coins">
        <div className="gc-card">
          <p>
            <Info size={16} aria-hidden="true" /> Coins can't be bought inside the Fockis app yet. Visit <strong>fockis.com/wallet</strong> in your browser to buy coins; they appear in your app right away.
          </p>
          {summary && <p>Your balance: {coins(summary.wallet.coins)}</p>}
        </div>
      </Shell>
    );

  if (summary?.eligibility.minor)
    return (
      <Shell title="Buy Coins">
        <p className="gc-note">Coins are available to members 18 and older.</p>
      </Shell>
    );

  return (
    <Shell title="Buy Coins" intro="Coins are used to send virtual gifts. They aren't cash, can't be withdrawn and aren't charitable donations.">
      {summary && (
        <p className="gc-balance gc-balance--inline">
          <Coins size={18} aria-hidden="true" /> Your balance: <strong>{coins(summary.wallet.coins)}</strong>
        </p>
      )}
      {summary && !summary.platform.purchases && <p className="gc-note">Coin purchases are paused on Fockis right now.</p>}
      {error && <p className="gc-error">{error}</p>}
      {done ? (
        <div className="gc-card gc-done">
          <span className="gc-ok-icon">
            <Check size={24} />
          </span>
          <h2>{done.alreadyProcessed ? "This purchase was already added." : `${coins(done.addedCoins ?? 0)} added.`}</h2>
          <p>New balance: {coins(done.balance ?? done.coins ?? 0)}</p>
          <div className="gc-actions gc-actions--start">
            {safeReturn && (
              <Link className="gc-btn gc-btn--primary" to={safeReturn}>
                Go back — your gift is still selected
              </Link>
            )}
            <Link className="gc-btn gc-btn--outline" to="/wallet/transactions">
              View transactions
            </Link>
          </div>
        </div>
      ) : paying && selected ? (
        <StripeProvider>
          <PayForm pkg={selected} onDone={setDone} onCancel={() => setPaying(false)} />
        </StripeProvider>
      ) : !packages ? (
        !error && <p className="gc-muted gc-center">Loading…</p>
      ) : !packages.length ? (
        <p className="gc-muted">No coin packages are available right now.</p>
      ) : (
        <>
          <div className="gc-packages" role="radiogroup" aria-label="Coin packages">
            {packages.map((p) => (
              <button key={p.id} type="button" role="radio" aria-checked={selected?.id === p.id} className={`gc-package${selected?.id === p.id ? " is-on" : ""}`} onClick={() => setSelected(p)}>
                {p.popular && <span className="gc-tag gc-tag--gold">Popular</span>}
                <Coins size={26} className="gc-gold" aria-hidden="true" />
                <strong>{coins(p.totalCoins)}</strong>
                {p.bonus > 0 && (
                  <span className="gc-muted gc-small">
                    {p.coins.toLocaleString()} + {p.bonus.toLocaleString()} bonus
                  </span>
                )}
                <span className="gc-price">{money(p.priceCents, p.currency)}</span>
              </button>
            ))}
          </div>
          <div className="gc-actions gc-actions--start">
            <button type="button" className="gc-btn gc-btn--primary" disabled={!selected || summary?.platform.purchases === false} onClick={() => setPaying(true)}>
              Continue to payment
            </button>
          </div>
        </>
      )}
    </Shell>
  );
}
