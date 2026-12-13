import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import { AlertCircle, ArrowLeft, Check, Coins, Gift, Loader2, Minus, Plus, X } from "lucide-react";

import api from "../../api/api";
import { coins, errData, errText, gcApi, inNativeApp, newKey, type CatalogGift, type Target } from "./gcApi";
import "./gc.scss";

export interface Recipient {
  id?: string;
  name: string;
  photo?: string;
}

type Step = "pick" | "confirm" | "sending" | "done" | "short" | "blocked";

const PENDING_KEY = "fockis:gc:pending-gift";

/** Remembers the chosen gift while the person buys coins; it is never sent automatically. */
function savePending(target: Target, giftId: string, quantity: number) {
  try {
    sessionStorage.setItem(PENDING_KEY, JSON.stringify({ target, giftId, quantity, at: Date.now() }));
  } catch {
    /* storage unavailable */
  }
}
function takePending(target: Target): { giftId: string; quantity: number } | null {
  try {
    const raw = sessionStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    if (Date.now() - p.at > 3_600_000 || JSON.stringify(p.target) !== JSON.stringify(target)) return null;
    sessionStorage.removeItem(PENDING_KEY);
    return { giftId: p.giftId, quantity: p.quantity };
  } catch {
    return null;
  }
}

export function GiftArt({ gift, size = 40 }: { gift: Pick<CatalogGift, "image" | "emoji" | "name">; size?: number }) {
  const [broken, setBroken] = useState(false);
  if (gift.image && !broken) return <img src={gift.image} alt="" width={size} height={size} className="gc-art" onError={() => setBroken(true)} />;
  return (
    <span className="gc-art gc-art--emoji" style={{ fontSize: size * 0.8, width: size, height: size }} aria-hidden="true">
      {gift.emoji || "🎁"}
    </span>
  );
}

/**
 * The one Send Gift panel used everywhere (feed, Waves, Live, profiles).
 * Coins are only taken after the person confirms; the server checks every
 * rule again at that moment, so a change made while the panel is open is
 * respected without taking any coins.
 */
export default function SendGiftDialog({ open, onClose, target, recipient, onSent }: { open: boolean; onClose: () => void; target: Target; recipient: Recipient; onSent?: (result: Record<string, any>) => void }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [step, setStep] = useState<Step>("pick");
  const [gifts, setGifts] = useState<CatalogGift[] | null>(null);
  const [categories, setCategories] = useState<{ key: string; name: string }[]>([]);
  const [cat, setCat] = useState("");
  const [balance, setBalance] = useState<number | null>(null);
  const [selected, setSelected] = useState<CatalogGift | null>(null);
  const [qty, setQty] = useState(1);
  const [maxQty, setMaxQty] = useState(99);
  const [blocked, setBlocked] = useState("");
  const [error, setError] = useState("");
  const [short, setShort] = useState<{ available: number; required: number; needed: number } | null>(null);
  const [highValue, setHighValue] = useState<number | null>(null);
  const [result, setResult] = useState<Record<string, any> | null>(null);
  const key = useRef(newKey());
  const inFlight = useRef(false);
  const box = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setStep("pick");
    setError("");
    setShort(null);
    setHighValue(null);
    setResult(null);
    setBlocked("");
    key.current = newKey();
    let live = true;
    (async () => {
      try {
        const [elig, catalog, bal] = await Promise.all([gcApi.eligibility(target), gcApi.catalog(target.feature), api.get("/wallet/balance").then((r: { data: { coins?: number } }) => Number(r.data?.coins ?? 0))]);
        if (!live) return;
        setBalance(bal);
        setGifts(catalog.gifts);
        setCategories(catalog.categories.filter((c) => catalog.gifts.some((g) => g.category === c.key)));
        if (!elig.allowed && elig.reason !== "balance") {
          setBlocked(elig.message ?? "Gifts aren't available here.");
          setStep("blocked");
          return;
        }
        const pending = takePending(target);
        const pre = pending ? catalog.gifts.find((g) => g.id === pending.giftId) : null;
        setSelected(pre ?? null);
        setQty(pending?.quantity ?? 1);
      } catch (e) {
        if (live) setError(errText(e, "Gifts couldn't be loaded."));
      }
    })();
    void gcApi
      .summary(1)
      .then((s) => live && setMaxQty(s.platform.maxQuantity))
      .catch(() => undefined);
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, JSON.stringify(target)]);

  // Escape closes (not while sending); focus moves into the panel.
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && step !== "sending" && onClose();
    document.addEventListener("keydown", esc);
    window.setTimeout(() => box.current?.focus(), 0);
    return () => document.removeEventListener("keydown", esc);
  }, [open, step, onClose]);

  const visible = useMemo(() => (gifts ?? []).filter((g) => !cat || g.category === cat), [gifts, cat]);
  const total = selected ? selected.coinPrice * qty : 0;
  const remaining = balance === null ? null : balance - total;

  if (!open) return null;

  const buyCoins = () => {
    if (selected) savePending(target, selected.id, qty);
    onClose();
    navigate(`/wallet/buy-coins?returnTo=${encodeURIComponent(location.pathname + location.search)}`);
  };

  const send = async (confirmHighValue = false) => {
    if (!selected || inFlight.current) return;
    inFlight.current = true;
    setStep("sending");
    setError("");
    try {
      const r = await gcApi.send({ ...target, giftId: selected.id, quantity: qty, idempotencyKey: key.current, confirmHighValue });
      setResult(r);
      setBalance(typeof r.remainingCoins === "number" ? r.remainingCoins : balance);
      setStep("done");
      key.current = newKey();
      onSent?.(r);
    } catch (e) {
      const d = errData(e);
      if (d.code === "INSUFFICIENT_BALANCE") {
        setShort({ available: d.available ?? 0, required: d.required ?? total, needed: d.needed ?? total });
        setBalance(d.available ?? balance);
        setStep("short");
      } else if (d.code === "CONFIRM_HIGH_VALUE") {
        setHighValue(d.required ?? total);
        setStep("confirm");
      } else if (d.code && /PREF_OFF|FEATURE|RESTRICTED|BLOCKED|AUDIENCE|MINOR|CONTENT|SYSTEM|SENDING_OFF|RECEIVING_OFF|REGION/.test(d.code)) {
        setBlocked(d.message ?? "This gift can't be sent.");
        setStep("blocked");
      } else {
        setError(errText(e, "The gift couldn't be sent. No coins were taken."));
        setStep("confirm");
      }
    } finally {
      inFlight.current = false;
    }
  };

  const native = inNativeApp();

  const body = (
    <div className="gc-dialog" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && step !== "sending" && onClose()}>
      <div className="gc-dialog__box" role="dialog" aria-modal="true" aria-labelledby="gc-dialog-title" tabIndex={-1} ref={box}>
        <header className="gc-dialog__head">
          {(step === "confirm" || step === "short") && (
            <button type="button" className="gc-icon-btn" aria-label="Back to gifts" onClick={() => setStep("pick")}>
              <ArrowLeft size={18} />
            </button>
          )}
          <div className="gc-dialog__who">
            {recipient.photo ? <img src={recipient.photo} alt="" className="gc-avatar" /> : <span className="gc-avatar gc-avatar--initial">{(recipient.name || "?").slice(0, 1).toUpperCase()}</span>}
            <div>
              <h2 id="gc-dialog-title">Send a gift</h2>
              <span>to {recipient.name}</span>
            </div>
          </div>
          <button type="button" className="gc-icon-btn" aria-label="Close" onClick={onClose} disabled={step === "sending"}>
            <X size={18} />
          </button>
        </header>

        <div className="gc-balance">
          <Coins size={18} aria-hidden="true" />
          <span>
            Balance: <strong>{balance === null ? "…" : coins(balance)}</strong>
          </span>
          {!native && (
            <button type="button" className="gc-btn gc-btn--outline gc-btn--sm" onClick={buyCoins}>
              Buy Coins
            </button>
          )}
        </div>

        {error && step !== "confirm" && (
          <p className="gc-error" role="alert">
            {error}
          </p>
        )}

        {step === "blocked" && (
          <div className="gc-dialog__state">
            <AlertCircle size={28} aria-hidden="true" />
            <p>{blocked}</p>
            <button type="button" className="gc-btn gc-btn--primary" onClick={onClose}>
              Close
            </button>
          </div>
        )}

        {step === "pick" && (
          <>
            {categories.length > 1 && (
              <div className="gc-tabs" role="tablist" aria-label="Gift categories">
                <button type="button" role="tab" aria-selected={!cat} className={!cat ? "is-on" : ""} onClick={() => setCat("")}>
                  All
                </button>
                {categories.map((c) => (
                  <button key={c.key} type="button" role="tab" aria-selected={cat === c.key} className={cat === c.key ? "is-on" : ""} onClick={() => setCat(c.key)}>
                    {c.name}
                  </button>
                ))}
              </div>
            )}
            {!gifts ? (
              <p className="gc-muted gc-center">
                <Loader2 size={18} className="gc-spin" aria-hidden="true" /> Loading gifts…
              </p>
            ) : !visible.length ? (
              <p className="gc-muted gc-center">No gifts are available here right now.</p>
            ) : (
              <div className="gc-grid" role="radiogroup" aria-label="Gifts">
                {visible.map((g) => (
                  <button key={g.id} type="button" role="radio" aria-checked={selected?.id === g.id} className={`gc-gift${selected?.id === g.id ? " is-on" : ""}`} onClick={() => setSelected(g)}>
                    <GiftArt gift={g} />
                    <strong>{g.name}</strong>
                    <span>{coins(g.coinPrice)}</span>
                  </button>
                ))}
              </div>
            )}
            <footer className="gc-dialog__foot">
              <div className="gc-qty" aria-label="Quantity">
                <button type="button" className="gc-icon-btn" aria-label="Fewer" disabled={qty <= 1} onClick={() => setQty(qty - 1)}>
                  <Minus size={16} />
                </button>
                <span aria-live="polite">{qty}</span>
                <button type="button" className="gc-icon-btn" aria-label="More" disabled={qty >= maxQty} onClick={() => setQty(qty + 1)}>
                  <Plus size={16} />
                </button>
              </div>
              <div className="gc-total">
                <span>Total</span>
                <strong>{selected ? coins(total) : "—"}</strong>
              </div>
              <button type="button" className="gc-btn gc-btn--primary" disabled={!selected || balance === null} onClick={() => (remaining !== null && remaining < 0 ? (setShort({ available: balance ?? 0, required: total, needed: total - (balance ?? 0) }), setStep("short")) : setStep("confirm"))}>
                Continue
              </button>
            </footer>
          </>
        )}

        {(step === "confirm" || step === "sending") && selected && (
          <div className="gc-confirm">
            <GiftArt gift={selected} size={64} />
            <p className="gc-confirm__what">
              {qty > 1 ? `${qty} × ` : ""}
              {selected.name} for {recipient.name}
            </p>
            <dl className="gc-sum">
              <div>
                <dt>Cost</dt>
                <dd>{coins(total)}</dd>
              </div>
              <div>
                <dt>Balance after</dt>
                <dd>{remaining === null ? "—" : coins(Math.max(0, remaining))}</dd>
              </div>
            </dl>
            {highValue !== null && (
              <p className="gc-warn" role="alert">
                This is a large gift ({coins(highValue)}). Confirm once more to send it.
              </p>
            )}
            {error && (
              <p className="gc-error" role="alert">
                {error}
              </p>
            )}
            <p className="gc-muted gc-small">Gifts are virtual items. They can't be refunded as cash and aren't charitable donations.</p>
            <div className="gc-actions">
              <button type="button" className="gc-btn gc-btn--outline" onClick={() => setStep("pick")} disabled={step === "sending"}>
                Cancel
              </button>
              <button type="button" className="gc-btn gc-btn--primary" onClick={() => void send(highValue !== null)} disabled={step === "sending"}>
                {step === "sending" ? <Loader2 size={16} className="gc-spin" aria-hidden="true" /> : <Gift size={16} aria-hidden="true" />}
                {highValue !== null ? "Yes, send this gift" : "Confirm and Send Gift"}
              </button>
            </div>
          </div>
        )}

        {step === "short" && short && (
          <div className="gc-confirm">
            <h3>Insufficient coin balance</h3>
            <dl className="gc-sum">
              <div>
                <dt>Available</dt>
                <dd>{coins(short.available)}</dd>
              </div>
              <div>
                <dt>Required</dt>
                <dd>{coins(short.required)}</dd>
              </div>
              <div>
                <dt>You need</dt>
                <dd>{coins(short.needed)}</dd>
              </div>
            </dl>
            {native && <p className="gc-muted">Coins can be bought on fockis.com.</p>}
            <div className="gc-actions">
              <button type="button" className="gc-btn gc-btn--outline" onClick={onClose}>
                Cancel
              </button>
              <button type="button" className="gc-btn gc-btn--outline" onClick={() => setStep("pick")}>
                Choose Another Gift
              </button>
              {!native && (
                <button type="button" className="gc-btn gc-btn--primary" onClick={buyCoins}>
                  Buy Coins
                </button>
              )}
            </div>
          </div>
        )}

        {step === "done" && (
          <div className="gc-dialog__state">
            <span className="gc-ok-icon">
              <Check size={24} />
            </span>
            <p>
              <strong>Gift sent.</strong> {recipient.name} received {Number(result?.quantity ?? 1) > 1 ? `${result?.quantity} × ` : ""}
              {result?.giftName ?? "your gift"}.
            </p>
            <p className="gc-muted gc-small">Reference {result?.reference}</p>
            <div className="gc-actions">
              <button type="button" className="gc-btn gc-btn--outline" onClick={() => setStep("pick")}>
                Send another
              </button>
              <button type="button" className="gc-btn gc-btn--primary" onClick={onClose}>
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  return createPortal(body, document.body);
}
