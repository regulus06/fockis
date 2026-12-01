import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowLeft, Bike, CheckCircle2, Copy, Crosshair, FileUp, KeyRound, Loader2, MapPin, Navigation, Package, Phone, Power, Send, ShieldCheck, Wallet, X } from "lucide-react";

import { deliveryApi, mapsApi, type CourierJob, type CourierProfile, type DeliveryOptions, type DeliveryOrder, type DeliveryQuote, type DeliveryStop, type DeliveryTracking, type OpenJob, type SavedLocation } from "../mapsApi";
import { getMap, useMaps } from "../mapsStore";
import { COUNTRIES } from "../geo";
import { FaceCancelled, useFaceCheck } from "./FaceCheck";
import { directionsTo, startGps } from "../navigation";

/* ============================================================================
   FOCKIS DELIVERY — customers (send, follow, cancel), couriers (apply, go
   online, accept, deliver with the recipient's code), public tracking links.
   Prices come from the server (zone pricing + real road distance). Payment is
   cash on delivery only until an online provider is approved.
============================================================================ */

const st = () => useMaps.getState();
const money = (v: number | undefined, c: string) => (v === undefined ? "—" : `${v.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${c}`);
const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");
const err = (e: unknown, f: string) => (e instanceof Error && e.message ? e.message : f);
const ACTIVE = ["courier_assigned", "approaching_pickup", "picked_up", "in_transit", "approaching_destination"];

type Pins = ReturnType<typeof st>["deliveryPins"];
/** Shows the delivery pins on the map and, the first time, frames them. */
function showPins(pins: Pins, frame: boolean): boolean {
  st().set({ deliveryPins: pins });
  const map = getMap();
  if (!frame || !map || !pins.length) return false;
  const fit = () => {
    const lats = pins.map((p) => p.lat);
    const lons = pins.map((p) => p.lon);
    // The map already keeps the search bar and the bottom sheet out of its padding.
    map.fitBounds(
      [
        [Math.min(...lons), Math.min(...lats)],
        [Math.max(...lons), Math.max(...lats)],
      ],
      { padding: 50, maxZoom: 16, duration: 600 },
    );
  };
  if (map.loaded()) fit();
  else map.once("idle", fit);
  return true;
}

function useOptions() {
  const [o, setO] = useState<DeliveryOptions | null>(null);
  useEffect(() => {
    deliveryApi.options().then(setO).catch(() => setO(null));
  }, []);
  return o;
}

function Head({ icon, title, onBack }: { icon: React.ReactNode; title: string; onBack?: () => void }) {
  return (
    <header className="fkm-card__head">
      {onBack ? (
        <button type="button" className="fkm-icon" onClick={onBack} aria-label="Back">
          <ArrowLeft size={20} />
        </button>
      ) : (
        icon
      )}
      <h2>{title}</h2>
      <button type="button" className="fkm-icon" onClick={() => st().set({ view: "map", deliveryPins: [] })} aria-label="Close">
        <X size={20} />
      </button>
    </header>
  );
}

function Err({ text }: { text: string }) {
  return text ? (
    <p className="fkm-error" role="alert">
      <AlertTriangle size={16} /> {text}
    </p>
  ) : null;
}

/* ============================================================ customers */

const EMPTY = {
  step: 1,
  pickup: null as DeliveryStop | null,
  dropoff: null as DeliveryStop | null,
  sender: { name: "", phone: "" },
  recipient: { name: "", phone: "" },
  service: "package",
  vehicle: "motorcycle",
  pkg: { category: "small_parcel", description: "", weightKg: "", lengthCm: "", widthCm: "", heightCm: "" },
  scheduled: "",
  prohibitedConfirmed: false,
  key: "",
};
type Draft = typeof EMPTY;

/** Puts the pickup / drop-off pin on the map; the side panel shows "Use this point". */
function pickOnMap(which: "pickup" | "dropoff", draft: Draft) {
  const map = getMap();
  const s = st();
  const at = (which === "pickup" ? draft.pickup : draft.dropoff) ?? (s.me ? { lat: s.me.lat, lon: s.me.lon } : map ? { lat: map.getCenter().lat, lon: map.getCenter().lng } : null);
  if (!at) return;
  s.set({ deliveryDraft: draft, editor: { purpose: which, lat: at.lat, lon: at.lon, captureMethod: "pin", accuracyM: 0 }, view: "map", mobileSheet: "half" });
  map?.flyTo({ center: [at.lon, at.lat], zoom: Math.max(16, map.getZoom()) });
}

export function DeliveryPinEditor() {
  const editor = useMaps((s) => s.editor)!;
  const which = editor.purpose as "pickup" | "dropoff";
  const done = () => {
    const draft = { ...(st().deliveryDraft as Draft) };
    const prev = draft[which] ?? ({} as DeliveryStop);
    draft[which] = { ...prev, lat: Number(editor.lat.toFixed(6)), lon: Number(editor.lon.toFixed(6)) };
    st().set({ editor: null, deliveryDraft: draft, view: "delivery" });
  };
  return (
    <section className="fkm-card fkm-editor" aria-label={which === "pickup" ? "Pickup point" : "Delivery point"}>
      <Head icon={<MapPin size={22} className="fkm-accent" />} title={which === "pickup" ? "Pickup point" : "Delivery point"} />
      <p className="fkm-muted">Tap the map or drag the pin to the exact door or gate.</p>
      <p className="fkm-small">
        {editor.lat.toFixed(5)}, {editor.lon.toFixed(5)}
      </p>
      <button type="button" className="fkm-btn fkm-btn--primary fkm-btn--block" onClick={done}>
        <CheckCircle2 size={18} /> Use this point
      </button>
      <button type="button" className="fkm-btn fkm-btn--outline fkm-btn--block" onClick={() => st().set({ editor: null, view: "delivery" })}>
        Cancel
      </button>
    </section>
  );
}

function StopPicker({ which, draft, setDraft, saved }: { which: "pickup" | "dropoff"; draft: Draft; setDraft: (d: Draft) => void; saved: SavedLocation[] }) {
  const stop = draft[which];
  const [locating, setLocating] = useState(false);
  const [e, setE] = useState("");
  const set = (patch: Partial<DeliveryStop>) => setDraft({ ...draft, [which]: { ...(stop ?? { lat: 0, lon: 0 }), ...patch } });
  const gps = async () => {
    setLocating(true);
    setE("");
    const ok = await startGps();
    setLocating(false);
    const me = st().me;
    if (!ok || !me) return setE(st().geoError || "Your location isn't available. Put the pin on the map.");
    set({ lat: Number(me.lat.toFixed(6)), lon: Number(me.lon.toFixed(6)) });
  };
  return (
    <div className="fkm-dstop">
      <div className="fkm-row">
        <button type="button" className="fkm-btn fkm-btn--outline fkm-btn--sm" onClick={() => void gps()} disabled={locating}>
          {locating ? <Loader2 size={16} className="fkm-spin" /> : <Crosshair size={16} />} My location
        </button>
        <button type="button" className="fkm-btn fkm-btn--outline fkm-btn--sm" onClick={() => pickOnMap(which, draft)}>
          <MapPin size={16} /> Pin on the map
        </button>
      </div>
      {saved.length > 0 && (
        <label className="fkm-field fkm-field--wide">
          Or a saved Fockis Address
          <select
            value=""
            onChange={(ev) => {
              const l = saved.find((x) => x.id === ev.target.value);
              if (l) set({ lat: l.latitude, lon: l.longitude, fockisId: l.smartAddressId, address: [l.label, l.neighborhood, l.commune].filter(Boolean).join(", ") });
            }}
          >
            <option value="">Choose…</option>
            {saved.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label} · {l.smartAddressId}
              </option>
            ))}
          </select>
        </label>
      )}
      <Err text={e} />
      {stop && stop.lat !== 0 ? (
        <p className="fkm-dstop__point">
          <MapPin size={14} /> {stop.fockisId ? `${stop.fockisId} · ` : ""}
          {stop.lat.toFixed(5)}, {stop.lon.toFixed(5)}
        </p>
      ) : (
        <p className="fkm-muted fkm-small">No point chosen yet.</p>
      )}
      <label className="fkm-field fkm-field--wide">
        Address or description <span className="fkm-optional">optional</span>
        <input value={stop?.address ?? ""} maxLength={200} onChange={(ev) => set({ address: ev.target.value })} placeholder="Rue du Marché, blue gate" />
      </label>
      <label className="fkm-field fkm-field--wide">
        Nearby landmark <span className="fkm-optional">optional</span>
        <input value={stop?.landmark ?? ""} maxLength={160} onChange={(ev) => set({ landmark: ev.target.value })} placeholder="Across from the church" />
      </label>
      <label className="fkm-field fkm-field--wide">
        {which === "pickup" ? "Pickup" : "Delivery"} instructions <span className="fkm-optional">optional</span>
        <textarea rows={2} value={stop?.instructions ?? ""} maxLength={400} onChange={(ev) => set({ instructions: ev.target.value })} />
      </label>
    </div>
  );
}

export function DeliveryPanel() {
  const options = useOptions();
  const features = useMaps((s) => s.features);
  const [tab, setTab] = useState<"send" | "mine">("send");
  const [openId, setOpenId] = useState<string>(() => st().deliveryOpen);
  useEffect(() => {
    if (st().deliveryOpen) st().set({ deliveryOpen: "" });
  }, []);
  const on = features?.delivery?.available !== false;
  if (openId) return <OrderView id={openId} onBack={() => setOpenId("")} />;
  return (
    <section className="fkm-card fkm-listpanel" aria-label="Delivery">
      <Head icon={<Package size={22} className="fkm-accent" />} title="Fockis Delivery" />
      <div className="fkm-seg" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "send"} className={tab === "send" ? "is-on" : ""} onClick={() => setTab("send")}>
          Send a package
        </button>
        <button type="button" role="tab" aria-selected={tab === "mine"} className={tab === "mine" ? "is-on" : ""} onClick={() => setTab("mine")}>
          My deliveries
        </button>
      </div>
      {tab === "mine" ? (
        <MyDeliveries onOpen={setOpenId} />
      ) : !on ? (
        <p className="fkm-muted">{features?.delivery?.message || "Fockis Delivery isn't available in this area yet."}</p>
      ) : !options ? (
        <Loader2 className="fkm-spin" size={20} />
      ) : (
        <SendForm options={options} onCreated={(id) => setOpenId(id)} />
      )}
    </section>
  );
}

function SendForm({ options, onCreated }: { options: DeliveryOptions; onCreated: (id: string) => void }) {
  const stored = useMaps((s) => s.deliveryDraft) as Draft | null;
  const [draft, setDraftState] = useState<Draft>(() => stored ?? { ...EMPTY, key: crypto.randomUUID() });
  const setDraft = useCallback((d: Draft) => {
    setDraftState(d);
    st().set({ deliveryDraft: d });
  }, []);
  const [saved, setSaved] = useState<SavedLocation[]>([]);
  const [quote, setQuote] = useState<DeliveryQuote | null>(null);
  const face = useFaceCheck();
  const [busy, setBusy] = useState(false);
  const [e, setE] = useState("");
  useEffect(() => {
    mapsApi.places().then(setSaved).catch(() => setSaved([]));
  }, []);
  useEffect(() => {
    if (stored) setDraftState(stored);
  }, [stored]);
  // Show the chosen points on the map.
  useEffect(() => {
    const pins: Pins = [];
    if (draft.pickup?.lat) pins.push({ kind: "pickup", lat: draft.pickup.lat, lon: draft.pickup.lon, label: "Pickup" });
    if (draft.dropoff?.lat) pins.push({ kind: "dropoff", lat: draft.dropoff.lat, lon: draft.dropoff.lon, label: "Delivery" });
    showPins(pins, pins.length === 2);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.pickup?.lat, draft.pickup?.lon, draft.dropoff?.lat, draft.dropoff?.lon]);

  const body = () => ({
    pickup: { ...draft.pickup, name: draft.sender.name, phone: draft.sender.phone },
    dropoff: { ...draft.dropoff, name: draft.recipient.name, phone: draft.recipient.phone },
    sender: draft.sender,
    recipient: draft.recipient,
    service: draft.service,
    vehicle: draft.vehicle,
    package: {
      category: draft.pkg.category,
      description: draft.pkg.description,
      weightKg: draft.pkg.weightKg || null,
      lengthCm: draft.pkg.lengthCm || null,
      widthCm: draft.pkg.widthCm || null,
      heightCm: draft.pkg.heightCm || null,
    },
    scheduledFor: draft.scheduled ? new Date(draft.scheduled).toISOString() : null,
    prohibitedConfirmed: draft.prohibitedConfirmed,
    payment: "cash",
    idempotencyKey: draft.key,
  });

  const next = (to: number) => {
    setE("");
    if (to === 2 && (!draft.pickup?.lat || !draft.sender.name || !draft.sender.phone)) return setE("Choose the pickup point and enter the sender's name and phone.");
    if (to === 3 && (!draft.dropoff?.lat || !draft.recipient.name || !draft.recipient.phone)) return setE("Choose the delivery point and enter the recipient's name and phone.");
    setQuote(null);
    setDraft({ ...draft, step: to });
  };

  const getQuote = async () => {
    setE("");
    if (!draft.prohibitedConfirmed) return setE("Confirm the package contains none of the prohibited items.");
    setBusy(true);
    try {
      setQuote(await deliveryApi.quote(body()));
      setDraft({ ...draft, step: 4 });
    } catch (x) {
      setE(err(x, "No price could be calculated."));
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!quote) return;
    setBusy(true);
    setE("");
    try {
      const facePhotoId = await face.ensure("order");
      const r = await deliveryApi.create({ ...body(), expectedTotal: quote.price.total, facePhotoId });
      if (r.trackToken) sessionStorage.setItem(`fkm-track-${r.order.id}`, r.trackToken);
      st().set({ deliveryDraft: null });
      st().toast(`Delivery ${r.order.reference} requested.`, "success");
      onCreated(r.order.id);
    } catch (x) {
      if (x instanceof FaceCancelled) return;
      setE(err(x, "The delivery couldn't be requested."));
      if (x instanceof Error && /price is now/i.test(x.message)) setQuote(null);
    } finally {
      setBusy(false);
    }
  };

  const vmax = options.vehicles.find((v) => v.value === draft.vehicle)?.maxKg;
  return (
    <div className="fkm-dform">
      {face.element}
      <ol className="fkm-dsteps" aria-label="Steps">
        {["Pickup", "Destination", "Package", "Confirm"].map((l, i) => (
          <li key={l} className={draft.step === i + 1 ? "is-on" : draft.step > i + 1 ? "is-done" : ""}>
            <b>{i + 1}</b> {l}
          </li>
        ))}
      </ol>
      {draft.step === 1 && (
        <>
          <h3 className="fkm-h3">Where do we pick it up?</h3>
          <StopPicker which="pickup" draft={draft} setDraft={setDraft} saved={saved} />
          <div className="fkm-fields">
            <label className="fkm-field">
              Sender's name
              <input value={draft.sender.name} maxLength={100} onChange={(ev) => setDraft({ ...draft, sender: { ...draft.sender, name: ev.target.value } })} />
            </label>
            <label className="fkm-field">
              Sender's phone
              <input type="tel" value={draft.sender.phone} maxLength={30} onChange={(ev) => setDraft({ ...draft, sender: { ...draft.sender, phone: ev.target.value } })} placeholder="+509 …" />
            </label>
          </div>
          <Err text={e} />
          <button type="button" className="fkm-btn fkm-btn--primary fkm-btn--block" onClick={() => next(2)}>
            Next
          </button>
        </>
      )}
      {draft.step === 2 && (
        <>
          <h3 className="fkm-h3">Where does it go?</h3>
          <StopPicker which="dropoff" draft={draft} setDraft={setDraft} saved={saved} />
          <div className="fkm-fields">
            <label className="fkm-field">
              Recipient's name
              <input value={draft.recipient.name} maxLength={100} onChange={(ev) => setDraft({ ...draft, recipient: { ...draft.recipient, name: ev.target.value } })} />
            </label>
            <label className="fkm-field">
              Recipient's phone
              <input type="tel" value={draft.recipient.phone} maxLength={30} onChange={(ev) => setDraft({ ...draft, recipient: { ...draft.recipient, phone: ev.target.value } })} placeholder="+509 …" />
            </label>
          </div>
          <Err text={e} />
          <div className="fkm-row">
            <button type="button" className="fkm-btn fkm-btn--outline" onClick={() => next(1)}>
              Back
            </button>
            <button type="button" className="fkm-btn fkm-btn--primary" onClick={() => next(3)}>
              Next
            </button>
          </div>
        </>
      )}
      {draft.step === 3 && (
        <>
          <h3 className="fkm-h3">What are you sending?</h3>
          <div className="fkm-fields">
            <label className="fkm-field">
              Service
              <select value={draft.service} onChange={(ev) => setDraft({ ...draft, service: ev.target.value })}>
                {options.services.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="fkm-field">
              Package
              <select value={draft.pkg.category} onChange={(ev) => setDraft({ ...draft, pkg: { ...draft.pkg, category: ev.target.value } })}>
                {options.categories.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="fkm-field">
              Vehicle
              <select value={draft.vehicle} onChange={(ev) => setDraft({ ...draft, vehicle: ev.target.value })}>
                {options.vehicles.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label} (up to {o.maxKg} kg)
                  </option>
                ))}
              </select>
            </label>
            <label className="fkm-field">
              Weight (kg) <span className="fkm-optional">optional</span>
              <input type="number" min={0.1} max={vmax} step={0.1} value={draft.pkg.weightKg} onChange={(ev) => setDraft({ ...draft, pkg: { ...draft.pkg, weightKg: ev.target.value } })} />
            </label>
            <label className="fkm-field fkm-field--wide">
              Size in cm (L × W × H) <span className="fkm-optional">optional</span>
              <span className="fkm-row">
                {(["lengthCm", "widthCm", "heightCm"] as const).map((k) => (
                  <input key={k} type="number" min={1} max={300} className="fkm-dim" aria-label={k} value={draft.pkg[k]} onChange={(ev) => setDraft({ ...draft, pkg: { ...draft.pkg, [k]: ev.target.value } })} />
                ))}
              </span>
            </label>
            <label className="fkm-field fkm-field--wide">
              Description <span className="fkm-optional">optional</span>
              <input value={draft.pkg.description} maxLength={300} onChange={(ev) => setDraft({ ...draft, pkg: { ...draft.pkg, description: ev.target.value } })} />
            </label>
            <label className="fkm-field fkm-field--wide">
              Schedule for later <span className="fkm-optional">optional</span>
              <input type="datetime-local" value={draft.scheduled} onChange={(ev) => setDraft({ ...draft, scheduled: ev.target.value })} />
            </label>
          </div>
          <div className="fkm-prohibited">
            <strong>Not accepted:</strong> {options.prohibited.map((p) => p.label).join(", ")}.
            <label className="fkm-checkline">
              <input type="checkbox" checked={draft.prohibitedConfirmed} onChange={(ev) => setDraft({ ...draft, prohibitedConfirmed: ev.target.checked })} /> My package contains none of these items.
            </label>
          </div>
          <Err text={e} />
          <div className="fkm-row">
            <button type="button" className="fkm-btn fkm-btn--outline" onClick={() => next(2)}>
              Back
            </button>
            <button type="button" className="fkm-btn fkm-btn--primary" onClick={() => void getQuote()} disabled={busy}>
              {busy && <Loader2 size={16} className="fkm-spin" />} See the price
            </button>
          </div>
        </>
      )}
      {draft.step === 4 && quote && (
        <>
          <h3 className="fkm-h3">Check and confirm</h3>
          <dl className="fkm-rfacts">
            <dt>Zone</dt>
            <dd>{quote.zone.name}</dd>
            <dt>Road distance</dt>
            <dd>{quote.price.distanceKm} km (about {quote.durationMin} min)</dd>
            <dt>Delivery fee</dt>
            <dd>{money(quote.price.deliveryFee, quote.price.currency)}</dd>
            {quote.price.serviceFee > 0 && (
              <>
                <dt>Service fee</dt>
                <dd>{money(quote.price.serviceFee, quote.price.currency)}</dd>
              </>
            )}
            {quote.price.tax > 0 && (
              <>
                <dt>Tax</dt>
                <dd>{money(quote.price.tax, quote.price.currency)}</dd>
              </>
            )}
            <dt>Total</dt>
            <dd className="fkm-total">{money(quote.price.total, quote.price.currency)}</dd>
            <dt>Payment</dt>
            <dd>Cash on delivery</dd>
            {quote.scheduledFor && (
              <>
                <dt>Scheduled</dt>
                <dd>{when(quote.scheduledFor)}</dd>
              </>
            )}
          </dl>
          {quote.zone.restrictions && <p className="fkm-muted fkm-small">{quote.zone.restrictions}</p>}
          <p className="fkm-muted fkm-small">{quote.zone.autoConfirm ? "Your request is confirmed right away and sent to couriers nearby." : "A dispatcher confirms your request before couriers see it."} The courier collects the total in cash.</p>
          <Err text={e} />
          <div className="fkm-row">
            <button type="button" className="fkm-btn fkm-btn--outline" onClick={() => next(3)}>
              Back
            </button>
            <button type="button" className="fkm-btn fkm-btn--primary" onClick={() => void confirm()} disabled={busy}>
              {busy ? <Loader2 size={16} className="fkm-spin" /> : <Send size={16} />} Request delivery
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function MyDeliveries({ onOpen }: { onOpen: (id: string) => void }) {
  const [items, setItems] = useState<DeliveryOrder[] | null>(null);
  const [e, setE] = useState("");
  useEffect(() => {
    deliveryApi
      .mine()
      .then((r) => setItems(r.items))
      .catch((x) => setE(err(x, "Couldn't load your deliveries.")));
  }, []);
  if (e) return <Err text={e} />;
  if (!items) return <Loader2 className="fkm-spin" size={20} />;
  if (!items.length) return <p className="fkm-muted">No deliveries yet.</p>;
  return (
    <ul className="fkm-list">
      {items.map((o) => (
        <li key={o.id}>
          <button type="button" className="fkm-list__item" onClick={() => onOpen(o.id)}>
            <span className="fkm-list__glyph" aria-hidden="true">
              <Package size={18} />
            </span>
            <span>
              <strong>{o.reference}</strong>
              <small>
                {o.statusLabel} · {money(o.price.total, o.price.currency)} · {when(o.createdAt)}
              </small>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function OrderView({ id, onBack }: { id: string; onBack: () => void }) {
  const framed = useRef(false);
  const [o, setO] = useState<DeliveryOrder | null>(null);
  const [e, setE] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      const x = await deliveryApi.get(id);
      setO(x);
      const pins: Pins = [
        { kind: "pickup", lat: x.pickup.lat, lon: x.pickup.lon, label: "Pickup" },
        { kind: "dropoff", lat: x.dropoff.lat, lon: x.dropoff.lon, label: "Delivery" },
      ];
      if (x.courierLocation) pins.push({ kind: "courier", lat: x.courierLocation.lat, lon: x.courierLocation.lon, label: "Courier" });
      if (showPins(pins, !framed.current)) framed.current = true;
    } catch (x) {
      setE(err(x, "Couldn't load this delivery."));
    }
  }, [id]);
  useEffect(() => {
    void load();
    const t = window.setInterval(() => void load(), 15_000);
    return () => window.clearInterval(t);
  }, [load]);
  const share = async () => {
    setBusy(true);
    try {
      const r = await deliveryApi.trackingLink(id);
      const url = `${window.location.origin}/map?track=${encodeURIComponent(r.token)}`;
      await navigator.clipboard?.writeText(url).catch(() => undefined);
      st().toast("Tracking link copied. It works until " + when(r.expiresAt) + ".", "success");
    } catch (x) {
      st().toast(err(x, "Couldn't create a link."), "error");
    } finally {
      setBusy(false);
    }
  };
  const cancel = async () => {
    if (!window.confirm("Cancel this delivery?")) return;
    setBusy(true);
    try {
      setO(await deliveryApi.cancel(id, ""));
    } catch (x) {
      st().toast(err(x, "Couldn't cancel."), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="fkm-card fkm-listpanel" aria-label="Delivery">
      <Head icon={<Package size={22} className="fkm-accent" />} title={o?.reference ?? "Delivery"} onBack={onBack} />
      <Err text={e} />
      {!o ? (
        <Loader2 className="fkm-spin" size={20} />
      ) : (
        <>
          <p>
            <span className={`fkm-vbadge ${o.status === "delivered" ? "is-verified" : "is-pending"}`}>{o.statusLabel}</span>
            {o.etaMin ? <span className="fkm-muted"> · about {o.etaMin} min</span> : null}
          </p>
          {o.code && !["delivered", "cancelled", "returned"].includes(o.status) && (
            <div className="fkm-dcode">
              <KeyRound size={18} />
              <div>
                <small>Delivery code — give it to the recipient</small>
                <strong>{o.code}</strong>
              </div>
            </div>
          )}
          <dl className="fkm-rfacts">
            <dt>From</dt>
            <dd>{o.pickup.address || o.pickup.landmark || `${o.pickup.lat.toFixed(4)}, ${o.pickup.lon.toFixed(4)}`}</dd>
            <dt>To</dt>
            <dd>{o.dropoff.address || o.dropoff.landmark || `${o.dropoff.lat.toFixed(4)}, ${o.dropoff.lon.toFixed(4)}`}</dd>
            <dt>Package</dt>
            <dd>{o.package.label}</dd>
            <dt>Total</dt>
            <dd>
              {money(o.price.total, o.price.currency)} · cash {o.payment.status === "collected" ? "paid" : o.payment.status === "refunded" ? "refunded" : "on delivery"}
            </dd>
          </dl>
          {o.cancelReason && <p className="fkm-muted">Reason: {o.cancelReason}</p>}
          {o.failureReason && <p className="fkm-muted">Reason: {o.failureReason}</p>}
          <ol className="fkm-timeline">
            {o.history.map((h, i) => (
              <li key={i}>
                <b>{h.label}</b> <span className="fkm-muted">{when(h.at)}</span>
              </li>
            ))}
          </ol>
          <div className="fkm-row">
            {!["delivered", "cancelled", "returned"].includes(o.status) && (
              <button type="button" className="fkm-btn fkm-btn--outline fkm-btn--sm" onClick={() => void share()} disabled={busy}>
                <Copy size={16} /> Copy tracking link
              </button>
            )}
            {o.canCancel && (
              <button type="button" className="fkm-btn fkm-btn--outline fkm-btn--sm" onClick={() => void cancel()} disabled={busy}>
                Cancel delivery
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}

/** Public tracking (/map?track=…): status, courier position while carrying the package, ETA. */
export function TrackPanel({ token }: { token: string }) {
  const framed = useRef(false);
  const [t, setT] = useState<DeliveryTracking | null>(null);
  const [e, setE] = useState("");
  const load = useCallback(async () => {
    try {
      const x = await deliveryApi.track(token);
      setT(x);
      const pins: Pins = [{ kind: "dropoff", lat: x.dropoff.lat, lon: x.dropoff.lon, label: "Delivery" }];
      if (x.courierLocation) pins.push({ kind: "courier", lat: x.courierLocation.lat, lon: x.courierLocation.lon, label: "Courier" });
      if (showPins(pins, !framed.current)) framed.current = true;
    } catch (x) {
      setE(err(x, "This tracking link isn't valid."));
    }
  }, [token]);
  useEffect(() => {
    void load();
    const i = window.setInterval(() => void load(), 15_000);
    return () => window.clearInterval(i);
  }, [load]);
  return (
    <section className="fkm-card fkm-listpanel" aria-label="Delivery tracking">
      <Head icon={<Package size={22} className="fkm-accent" />} title={t ? `Delivery ${t.reference}` : "Delivery tracking"} />
      <Err text={e} />
      {t && (
        <>
          <p>
            <span className={`fkm-vbadge ${t.status === "delivered" ? "is-verified" : "is-pending"}`}>{t.statusLabel}</span>
            {t.etaMin ? <span className="fkm-muted"> · arriving in about {t.etaMin} min</span> : null}
          </p>
          {t.courier && (
            <p className="fkm-muted">
              <Bike size={14} /> {t.courier.firstName} · {t.courier.vehicle}
            </p>
          )}
          {!t.courierLocation && ACTIVE.includes(t.status) && <p className="fkm-muted fkm-small">The courier's position isn't available right now (it's only shown while they share it, online).</p>}
          <ol className="fkm-timeline">
            {t.history.map((h, i) => (
              <li key={i}>
                <b>{h.label}</b> <span className="fkm-muted">{when(h.at)}</span>
              </li>
            ))}
          </ol>
          <p className="fkm-muted fkm-small">This link works until {when(t.expiresAt)}.</p>
        </>
      )}
    </section>
  );
}

/* ============================================================== couriers */

export function CourierPanel() {
  const features = useMaps((s) => s.features);
  const [me, setMe] = useState<CourierProfile | null | undefined>(undefined);
  const [e, setE] = useState("");
  const load = useCallback(() => {
    deliveryApi
      .courier()
      .then((r) => setMe(r.courier))
      .catch((x) => setE(err(x, "Couldn't load your courier profile.")));
  }, []);
  useEffect(load, [load]);
  return (
    <section className="fkm-card fkm-listpanel" aria-label="Couriers">
      <Head icon={<Bike size={22} className="fkm-accent" />} title="Fockis couriers" />
      <Err text={e} />
      {me === undefined && !e ? (
        <Loader2 className="fkm-spin" size={20} />
      ) : me && me.status === "approved" ? (
        <Workspace me={me} reload={load} />
      ) : me && !me.editable ? (
        <div className="fkm-stack">
          <p>
            <span className="fkm-vbadge is-pending">{me.statusLabel}</span>
          </p>
          <p className="fkm-muted">
            {me.status === "submitted" || me.status === "under_review"
              ? "Thank you. A Fockis reviewer is checking your application and documents. You'll get a notification."
              : me.status === "rejected"
                ? `Your application wasn't approved.${me.reviewNote ? ` ${me.reviewNote}` : ""}`
                : `Your courier account is ${me.statusLabel.toLowerCase()}.${me.reviewNote ? ` ${me.reviewNote}` : ""} Contact Fockis support for help.`}
          </p>
        </div>
      ) : features?.courier_registration?.available === false && !me ? (
        <p className="fkm-muted">{features.courier_registration.message || "Courier sign-up isn't open in this area yet."}</p>
      ) : (
        <Application me={me ?? null} onSaved={setMe} />
      )}
    </section>
  );
}

function Application({ me, onSaved }: { me: CourierProfile | null; onSaved: (c: CourierProfile | null) => void }) {
  const options = useOptions();
  const [f, setF] = useState(() => ({
    firstName: me?.firstName ?? "",
    lastName: me?.lastName ?? "",
    phone: me?.phone ?? "",
    email: me?.email ?? "",
    department: me?.department ?? "",
    commune: me?.commune ?? "",
    vehicle: { type: me?.vehicle?.type ?? "motorcycle", make: me?.vehicle?.make ?? "", model: me?.vehicle?.model ?? "", color: me?.vehicle?.color ?? "", plate: me?.vehicle?.plate ?? "" },
    emergencyContact: me?.emergencyContact ?? { name: "", phone: "" },
    availability: me?.availability ?? "",
    payoutMethod: me?.payoutMethod ?? "cash",
    countryCode: me?.countryCode || st().country || "HT",
  }));
  const haiti = f.countryCode === "HT";
  const [busy, setBusy] = useState("");
  const [e, setE] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState("id");
  const save = async () => {
    setBusy("save");
    setE("");
    try {
      onSaved((await deliveryApi.saveCourier(f)).courier);
      st().toast("Application saved.", "success");
    } catch (x) {
      setE(err(x, "Couldn't save."));
    } finally {
      setBusy("");
    }
  };
  const upload = async (file: File) => {
    setBusy("upload");
    setE("");
    try {
      if (!me) await deliveryApi.saveCourier(f);
      onSaved((await deliveryApi.uploadDocument(kind, file)).courier);
    } catch (x) {
      setE(err(x, "Couldn't upload the document."));
    } finally {
      setBusy("");
    }
  };
  const submit = async () => {
    setBusy("submit");
    setE("");
    try {
      await deliveryApi.saveCourier(f);
      onSaved((await deliveryApi.submitCourier()).courier);
      st().toast("Application sent for review.", "success");
    } catch (x) {
      setE(err(x, "Couldn't submit."));
    } finally {
      setBusy("");
    }
  };
  const bike = f.vehicle.type === "bicycle";
  return (
    <div className="fkm-stack">
      <p className="fkm-muted">Deliver packages in your area with your motorcycle, bicycle or car. Approved couriers choose when they're online and which jobs to accept.</p>
      {me?.status === "needs_info" && me.reviewNote && <p className="fkm-error">Reviewer: {me.reviewNote}</p>}
      <div className="fkm-fields">
        <label className="fkm-field">
          First name
          <input value={f.firstName} maxLength={60} onChange={(ev) => setF({ ...f, firstName: ev.target.value })} />
        </label>
        <label className="fkm-field">
          Last name
          <input value={f.lastName} maxLength={60} onChange={(ev) => setF({ ...f, lastName: ev.target.value })} />
        </label>
        <label className="fkm-field">
          Phone
          <input type="tel" value={f.phone} maxLength={30} onChange={(ev) => setF({ ...f, phone: ev.target.value })} placeholder="+509 …" />
        </label>
        <label className="fkm-field">
          Email <span className="fkm-optional">optional</span>
          <input type="email" value={f.email} maxLength={120} onChange={(ev) => setF({ ...f, email: ev.target.value })} />
        </label>
        <label className="fkm-field">
          Country
          <select value={f.countryCode} onChange={(ev) => setF({ ...f, countryCode: ev.target.value, department: "" })}>
            {COUNTRIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="fkm-field">
          {haiti ? "Department" : "State / region"}
          {haiti ? (
            <select value={f.department} onChange={(ev) => setF({ ...f, department: ev.target.value })}>
              <option value="">Choose…</option>
              {["Ouest", "Nord", "Nord-Est", "Nord-Ouest", "Artibonite", "Centre", "Sud", "Sud-Est", "Grand'Anse", "Nippes"].map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          ) : (
            <input value={f.department} maxLength={80} onChange={(ev) => setF({ ...f, department: ev.target.value })} placeholder="Florida" />
          )}
        </label>
        <label className="fkm-field">
          {haiti ? "Commune" : "City"}
          <input value={f.commune} maxLength={80} onChange={(ev) => setF({ ...f, commune: ev.target.value })} placeholder={haiti ? "Ouanaminthe" : "Miami"} />
        </label>
        <label className="fkm-field">
          Vehicle
          <select value={f.vehicle.type} onChange={(ev) => setF({ ...f, vehicle: { ...f.vehicle, type: ev.target.value } })}>
            {(options?.vehicles ?? [{ value: "motorcycle", label: "Motorcycle" }]).map((v) => (
              <option key={v.value} value={v.value}>
                {v.label}
              </option>
            ))}
          </select>
        </label>
        {!bike && (
          <label className="fkm-field">
            Plate number
            <input value={f.vehicle.plate} maxLength={20} onChange={(ev) => setF({ ...f, vehicle: { ...f.vehicle, plate: ev.target.value } })} />
          </label>
        )}
        <label className="fkm-field">
          Make / model <span className="fkm-optional">optional</span>
          <input value={f.vehicle.model} maxLength={40} onChange={(ev) => setF({ ...f, vehicle: { ...f.vehicle, model: ev.target.value } })} />
        </label>
        <label className="fkm-field">
          Emergency contact name
          <input value={f.emergencyContact.name} maxLength={100} onChange={(ev) => setF({ ...f, emergencyContact: { ...f.emergencyContact, name: ev.target.value } })} />
        </label>
        <label className="fkm-field">
          Emergency contact phone
          <input type="tel" value={f.emergencyContact.phone} maxLength={30} onChange={(ev) => setF({ ...f, emergencyContact: { ...f.emergencyContact, phone: ev.target.value } })} />
        </label>
        <label className="fkm-field fkm-field--wide">
          When are you usually available? <span className="fkm-optional">optional</span>
          <input value={f.availability} maxLength={300} onChange={(ev) => setF({ ...f, availability: ev.target.value })} placeholder="Weekdays 8 AM – 6 PM" />
        </label>
        <label className="fkm-field fkm-field--wide">
          How would you like to be paid?
          <select value={f.payoutMethod} onChange={(ev) => setF({ ...f, payoutMethod: ev.target.value })}>
            <option value="cash">Cash (settled with Fockis)</option>
            <option value="moncash">MonCash (once available)</option>
            <option value="natcash">NatCash (once available)</option>
            <option value="bank">Bank transfer (once available)</option>
          </select>
          <small className="fkm-muted">Don't enter account numbers here.</small>
        </label>
      </div>
      <h3 className="fkm-h3">Documents (private — only Fockis reviewers can open them)</h3>
      <ul className="fkm-doclist">
        {(options?.documents ?? []).filter((d) => !bike || ["id", "photo"].includes(d.value)).map((d) => {
          const has = me?.documents.find((x) => x.kind === d.value);
          return (
            <li key={d.value}>
              {has ? <CheckCircle2 size={16} className="fkm-ok" /> : <FileUp size={16} />} {d.label} {has && <span className="fkm-muted">· {has.name}</span>}
              <button
                type="button"
                className="fkm-btn fkm-btn--outline fkm-btn--sm"
                disabled={Boolean(busy)}
                onClick={() => {
                  setKind(d.value);
                  fileRef.current?.click();
                }}
              >
                {has ? "Replace" : "Upload"}
              </button>
            </li>
          );
        })}
      </ul>
      <input
        ref={fileRef}
        type="file"
        hidden
        accept="image/jpeg,image/png,image/webp,application/pdf"
        onChange={(ev) => {
          const file = ev.target.files?.[0];
          ev.target.value = "";
          if (file) void upload(file);
        }}
      />
      <Err text={e} />
      <div className="fkm-row">
        <button type="button" className="fkm-btn fkm-btn--outline" onClick={() => void save()} disabled={Boolean(busy)}>
          {busy === "save" && <Loader2 size={16} className="fkm-spin" />} Save draft
        </button>
        <button type="button" className="fkm-btn fkm-btn--primary" onClick={() => void submit()} disabled={Boolean(busy)}>
          {busy === "submit" ? <Loader2 size={16} className="fkm-spin" /> : <ShieldCheck size={16} />} Submit for review
        </button>
      </div>
    </div>
  );
}

function Workspace({ me, reload }: { me: CourierProfile; reload: () => void }) {
  const framed = useRef(false);
  const face = useFaceCheck();
  const [tab, setTab] = useState<"jobs" | "active" | "earnings">("active");
  const [online, setOnline] = useState(me.online);
  const [jobs, setJobs] = useState<OpenJob[]>([]);
  const [active, setActive] = useState<CourierJob[]>([]);
  const [earn, setEarn] = useState<Awaited<ReturnType<typeof deliveryApi.earnings>> | null>(null);
  const [busy, setBusy] = useState("");
  const [e, setE] = useState("");
  const refresh = useCallback(async () => {
    try {
      const [j, a] = await Promise.all([deliveryApi.jobs(), deliveryApi.active()]);
      setJobs(j.items);
      setActive(a.items);
      const job = a.items[0];
      const framedNow = showPins(
        job
          ? [
              { kind: "pickup", lat: job.pickup.lat, lon: job.pickup.lon, label: "Pickup" },
              { kind: "dropoff", lat: job.dropoff.lat, lon: job.dropoff.lon, label: "Delivery" },
            ]
          : [],
        Boolean(job) && !framed.current,
      );
      if (framedNow) framed.current = true;
    } catch (x) {
      setE(err(x, "Couldn't refresh."));
    }
  }, []);
  useEffect(() => {
    void refresh();
    const t = window.setInterval(() => void refresh(), 20_000);
    return () => window.clearInterval(t);
  }, [refresh]);
  useEffect(() => {
    if (tab === "earnings") deliveryApi.earnings().then(setEarn).catch(() => setEarn(null));
  }, [tab]);
  // Share the position only while carrying a package, online, with the app open.
  const carrying = active.some((j) => ACTIVE.includes(j.status));
  useEffect(() => {
    if (!carrying || !online || !("geolocation" in navigator)) return;
    const w = navigator.geolocation.watchPosition(
      (p) => void deliveryApi.location(p.coords.latitude, p.coords.longitude, p.coords.accuracy).catch(() => undefined),
      () => undefined,
      { enableHighAccuracy: true, maximumAge: 15_000 },
    );
    return () => navigator.geolocation.clearWatch(w);
  }, [carrying, online]);

  const toggle = async () => {
    setBusy("online");
    try {
      setOnline((await deliveryApi.setOnline(!online)).online);
      void refresh();
    } catch (x) {
      setE(err(x, "Couldn't change your status."));
    } finally {
      setBusy("");
    }
  };
  const act = async (fn: () => Promise<unknown>, ok: string): Promise<boolean> => {
    setBusy("act");
    setE("");
    try {
      await fn();
      st().toast(ok, "success");
      await refresh();
      return true;
    } catch (x) {
      if (!(x instanceof FaceCancelled)) setE(err(x, "That didn't work."));
      return false;
    } finally {
      setBusy("");
    }
  };
  return (
    <div className="fkm-stack">
      {face.element}
      <div className={`fkm-online ${online ? "is-on" : ""}`}>
        <Power size={18} />
        <div>
          <strong>{online ? "You're online" : "You're offline"}</strong>
          <small>{me.zones.map((z) => z.name).join(", ") || "No zone yet"}</small>
        </div>
        <button type="button" className={`fkm-btn ${online ? "fkm-btn--outline" : "fkm-btn--primary"} fkm-btn--sm`} onClick={() => void toggle()} disabled={busy === "online"}>
          {online ? "Go offline" : "Go online"}
        </button>
      </div>
      <p className="fkm-muted fkm-small">Live jobs and location sharing need internet. Your position is shared only while you carry a package and this screen is open.</p>
      <div className="fkm-seg" role="tablist">
        {(
          [
            ["active", `My deliveries${active.length ? ` (${active.length})` : ""}`],
            ["jobs", `Available jobs${jobs.length ? ` (${jobs.length})` : ""}`],
            ["earnings", "Earnings"],
          ] as const
        ).map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "is-on" : ""} onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
      </div>
      <Err text={e} />
      {tab === "jobs" &&
        (!online ? (
          <p className="fkm-muted">Go online to see jobs.</p>
        ) : !jobs.length ? (
          <p className="fkm-muted">No jobs right now. New jobs appear here automatically.</p>
        ) : (
          <ul className="fkm-jobs">
            {jobs.map((j) => (
              <li key={j.id}>
                <strong>
                  {j.reference} · {j.serviceLabel}
                </strong>
                <span>
                  {j.distanceKm} km · you earn <b>{money(j.earnings, j.currency)}</b>
                  {j.cashToCollect ? ` · collect ${money(j.cashToCollect, j.currency)} cash` : ""}
                </span>
                <small className="fkm-muted">
                  From {j.pickup.address || j.pickup.landmark || `${j.pickup.lat.toFixed(4)}, ${j.pickup.lon.toFixed(4)}`} → {j.dropoff.address || j.dropoff.landmark || "drop-off pin"} · {j.package.label}
                  {j.package.weightKg ? ` ${j.package.weightKg} kg` : ""}
                  {j.scheduledFor ? ` · ${when(j.scheduledFor)}` : ""}
                </small>
                <div className="fkm-row">
                  <button type="button" className="fkm-btn fkm-btn--primary fkm-btn--sm" disabled={Boolean(busy)} onClick={() => void act(async () => deliveryApi.accept(j.id, await face.ensure("accept")), "Job accepted.").then((ok) => ok && setTab("active"))}>
                    Accept
                  </button>
                  <button type="button" className="fkm-btn fkm-btn--outline fkm-btn--sm" disabled={Boolean(busy)} onClick={() => void act(() => deliveryApi.decline(j.id), "Job hidden.")}>
                    Decline
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ))}
      {tab === "active" && (!active.length ? <p className="fkm-muted">No delivery in progress.</p> : active.map((j) => <ActiveJob key={j.id} job={j} busy={Boolean(busy)} act={act} faceFor={face.ensure} />))}
      {tab === "earnings" &&
        (!earn ? (
          <Loader2 className="fkm-spin" size={20} />
        ) : (
          <div className="fkm-stack">
            {Object.entries(earn.totals).map(([c, t]) => (
              <p key={c} className="fkm-earn">
                <Wallet size={18} /> <b>{money(t.earnings, c)}</b> earned · {t.deliveries} deliveries · {money(t.cashCollected, c)} cash collected
              </p>
            ))}
            {!Object.keys(earn.totals).length && <p className="fkm-muted">No completed deliveries yet.</p>}
            <p className="fkm-muted fkm-small">{earn.payouts}</p>
            <ul className="fkm-list">
              {earn.history.map((h) => (
                <li key={h.id} className="fkm-earnrow">
                  <span>
                    {h.reference} · {h.statusLabel}
                  </span>
                  <span>{h.earnings ? money(h.earnings, h.currency) : "—"}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      <button type="button" className="fkm-btn fkm-btn--outline fkm-btn--sm" onClick={reload}>
        Refresh profile
      </button>
    </div>
  );
}

function ActiveJob({ job, busy, act, faceFor }: { job: CourierJob; busy: boolean; act: (fn: () => Promise<unknown>, ok: string) => Promise<boolean>; faceFor: (step: "pickup" | "deliver") => Promise<string | undefined> }) {
  const [code, setCode] = useState("");
  const [sign, setSign] = useState("");
  const [reason, setReason] = useState("");
  const photo = useRef<HTMLInputElement>(null);
  const toPickup = ["courier_assigned", "approaching_pickup"].includes(job.status);
  const target = toPickup ? job.pickup : job.dropoff;
  const canDeliver = job.next.includes("delivered");
  const step = useMemo(() => job.next.filter((n) => !["delivered", "failed"].includes(n)), [job.next]);
  const LABEL: Record<string, string> = { approaching_pickup: "On my way to pickup", picked_up: "Package picked up", in_transit: "In transit", approaching_destination: "Arriving at destination", returned: "Returned to sender" };
  return (
    <article className="fkm-job">
      <header>
        <strong>{job.reference}</strong> <span className="fkm-vbadge is-pending">{job.statusLabel}</span>
      </header>
      <p>
        <b>{toPickup ? "Pickup" : "Deliver to"}:</b> {target.name} · {target.address || target.landmark || `${target.lat.toFixed(5)}, ${target.lon.toFixed(5)}`}
      </p>
      {target.instructions && <p className="fkm-muted">{target.instructions}</p>}
      <div className="fkm-row">
        {target.phone && (
          <a className="fkm-btn fkm-btn--outline fkm-btn--sm" href={`tel:${target.phone.replace(/[^\d+]/g, "")}`}>
            <Phone size={16} /> Call {toPickup ? "sender" : "recipient"}
          </a>
        )}
        <button type="button" className="fkm-btn fkm-btn--outline fkm-btn--sm" onClick={() => directionsTo({ lat: target.lat, lon: target.lon, label: toPickup ? "Pickup" : "Delivery" })}>
          <Navigation size={16} /> Navigate
        </button>
      </div>
      <p className="fkm-muted fkm-small">
        {job.package.label}
        {job.package.weightKg ? ` · ${job.package.weightKg} kg` : ""} · you earn {money(job.earnings, job.currency)}
        {job.cashToCollect ? ` · collect ${money(job.cashToCollect, job.currency)} cash` : ""}
      </p>
      <div className="fkm-row">
        {step.map((n) => (
          <button key={n} type="button" className="fkm-btn fkm-btn--primary fkm-btn--sm" disabled={busy} onClick={() => void act(async () => deliveryApi.advance(job.id, { status: n, facePhotoId: n === "picked_up" ? await faceFor("pickup") : undefined }), LABEL[n] ?? "Updated.")}>
            {LABEL[n] ?? n}
          </button>
        ))}
      </div>
      {canDeliver && (
        <div className="fkm-deliver">
          <label className="fkm-field">
            Recipient's 6-digit code
            <input inputMode="numeric" maxLength={6} value={code} onChange={(ev) => setCode(ev.target.value.replace(/\D/g, ""))} />
          </label>
          <label className="fkm-field">
            Received by (name) <span className="fkm-optional">optional</span>
            <input value={sign} maxLength={100} onChange={(ev) => setSign(ev.target.value)} />
          </label>
          <div className="fkm-row">
            <button type="button" className="fkm-btn fkm-btn--outline fkm-btn--sm" disabled={busy} onClick={() => photo.current?.click()}>
              <FileUp size={16} /> Proof photo
            </button>
            <button
              type="button"
              className="fkm-btn fkm-btn--primary fkm-btn--sm"
              disabled={busy || code.length !== 6}
              onClick={() => void act(async () => deliveryApi.advance(job.id, { status: "delivered", code, signatureName: sign, lat: st().me?.lat, lon: st().me?.lon, facePhotoId: await faceFor("deliver") }), "Delivered. Thank you!")}
            >
              <CheckCircle2 size={16} /> Confirm delivery
            </button>
          </div>
          <input
            ref={photo}
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            onChange={(ev) => {
              const f = ev.target.files?.[0];
              ev.target.value = "";
              if (f) void act(() => deliveryApi.proof(job.id, f), "Photo saved.");
            }}
          />
          <details>
            <summary>Couldn't deliver?</summary>
            <label className="fkm-field">
              What happened?
              <input value={reason} maxLength={300} onChange={(ev) => setReason(ev.target.value)} placeholder="Recipient not reachable" />
            </label>
            <button type="button" className="fkm-btn fkm-btn--outline fkm-btn--sm" disabled={busy || reason.trim().length < 3} onClick={() => void act(() => deliveryApi.advance(job.id, { status: "failed", reason }), "Marked as failed. Fockis was notified.")}>
              Mark as failed
            </button>
          </details>
        </div>
      )}
    </article>
  );
}
