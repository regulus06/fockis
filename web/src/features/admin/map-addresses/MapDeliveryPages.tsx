import { useState } from "react";
import { Link, Route, Routes, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, Bike, Camera, FileText, MapPinned, Package, Plus, Save, ShieldCheck } from "lucide-react";

import { useAdminNotificationStore } from "../store/adminNotificationStore";
import { Card, Pager, Pill, SmEmpty, SmError, SmLoading, formatDateTime, timeAgo, useAdminQuery, type Tone } from "../support/components/SmParts";
import { adminError } from "../support/supportAdminApi";
import { deliveryAdminApi, type AdminCourier, type AdminOrder, type DeliveryZone, type FaceSettings, type OrderFaces, type ZoneKind, type ZonesResponse } from "./mapDeliveryAdminApi";

/* ============================================================================
   ADMIN · FOCKIS DELIVERY
   /admin/map/delivery                 orders (open first), with real counts
   /admin/map/delivery/orders/:id      one delivery: confirm, assign, cancel…
   /admin/map/delivery/zones           zones, pricing, hours, activation
   /admin/map/delivery/couriers(/:id)  applications, documents, review
   /admin/map/delivery/security        face photo rules and retention period
============================================================================ */

const ORDER_TONE: Record<string, Tone> = {
  requested: "gray",
  awaiting_confirmation: "amber",
  confirmed: "amber",
  courier_assigned: "blue",
  approaching_pickup: "blue",
  picked_up: "purple",
  in_transit: "purple",
  approaching_destination: "purple",
  delivered: "green",
  failed: "red",
  cancelled: "gray",
  returned: "gray",
};
const COURIER_TONE: Record<string, Tone> = { submitted: "amber", under_review: "purple", needs_info: "amber", approved: "green", rejected: "gray", suspended: "red", deactivated: "gray", draft: "gray" };
const ORDER_TABS: Array<[string, string]> = [
  ["open", "Open"],
  ["awaiting_confirmation", "To confirm"],
  ["failed", "Failed"],
  ["delivered", "Delivered"],
  ["cancelled", "Cancelled"],
  ["all", "All"],
];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DEPARTMENTS = ["Ouest", "Nord", "Nord-Est", "Nord-Ouest", "Artibonite", "Centre", "Sud", "Sud-Est", "Grand'Anse", "Nippes"];
const money = (v: number | undefined, c: string) => (v === undefined || v === null ? "—" : `${v.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${c}`);
const sums = (r: Record<string, number>) => (Object.keys(r).length ? Object.entries(r).map(([c, v]) => money(v, c)).join(" · ") : "0");

function Tabs() {
  return (
    <nav className="fksm-tabs fkdl-nav" aria-label="Delivery">
      <Link to="/admin/map/delivery">Deliveries</Link>
      <Link to="/admin/map/delivery/zones">Zones &amp; pricing</Link>
      <Link to="/admin/map/delivery/couriers">Couriers</Link>
      <Link to="/admin/map/delivery/security">Security photos</Link>
    </nav>
  );
}

/* ---------------------------------------------------------------- orders */

function OrdersPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const status = params.get("status") ?? "open";
  const page = Number(params.get("page")) || 1;
  const term = params.get("q") ?? "";
  const list = useAdminQuery(() => deliveryAdminApi.orders({ status: status === "all" ? "" : status, page, q: term }), [status, page, term]);
  const set = (k: string, v: string | null) => {
    const next = new URLSearchParams(params);
    if (!v) next.delete(k);
    else next.set(k, v);
    if (k !== "page") next.delete("page");
    setParams(next, { replace: true });
  };
  const s = list.data?.stats;
  return (
    <div className="fksm-stack">
      <Tabs />
      {s && (
        <div className="fkmo-stats">
          {(
            [
              ["Open deliveries", s.active, "amber"],
              ["Delivered", s.delivered, "green"],
              ["Failed or returned", s.failed, "red"],
              ["Cancelled", s.cancelled, "gray"],
              ["Active zones", s.zonesActive, "blue"],
              ["Approved couriers", s.couriersApproved, "teal"],
              ["Couriers online now", s.couriersOnline, "green"],
              ["Applications waiting", s.applicationsPending, "amber"],
            ] as Array<[string, number, Tone]>
          ).map(([label, v, tone]) => (
            <div key={label} className={`fkmo-stat fkmo-stat--${tone}`}>
              <b>{v.toLocaleString()}</b>
              <span>{label}</span>
            </div>
          ))}
          <div className="fkmo-stat fkmo-stat--blue">
            <b>{sums(s.revenue)}</b>
            <span>Collected on delivered orders</span>
          </div>
          <div className="fkmo-stat fkmo-stat--purple">
            <b>{sums(s.platformIncome)}</b>
            <span>Fockis commission + service fees</span>
          </div>
        </div>
      )}
      <Card title="Deliveries" icon={<Package size={20} />}>
        <div className="fksm-tabs" role="tablist" aria-label="Status">
          {ORDER_TABS.map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={status === k} className={status === k ? "is-active" : ""} onClick={() => set("status", k === "open" ? null : k)}>
              {label}
            </button>
          ))}
        </div>
        <input className="fksm-input fkdl-search" placeholder="Search a reference (FD-HT-…)" defaultValue={term} onKeyDown={(e) => e.key === "Enter" && set("q", (e.target as HTMLInputElement).value.trim() || null)} />
        {list.loading && !list.data ? (
          <SmLoading />
        ) : list.error ? (
          <SmError message={list.error} onRetry={list.refetch} />
        ) : !list.data?.items.length ? (
          <SmEmpty icon={<Package size={24} />} title="No deliveries here" />
        ) : (
          <>
            <div className="fksm-table-wrap">
              <table className="fksm-table fksm-table--cards">
                <thead>
                  <tr>
                    <th>Reference</th>
                    <th>Zone</th>
                    <th>Total</th>
                    <th>Requested</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {list.data.items.map((o) => (
                    <tr key={o.id} className="is-clickable" onClick={() => navigate(`/admin/map/delivery/orders/${o.id}`)}>
                      <td>
                        <span className="fksm-subject">
                          <strong>{o.reference}</strong>
                          <span>
                            {o.serviceLabel}
                            {o.courier ? " · courier assigned" : ""}
                          </span>
                        </span>
                      </td>
                      <td>{o.zone || "—"}</td>
                      <td>{money(o.total, o.currency)}</td>
                      <td className="fksm-date">{timeAgo(o.createdAt)}</td>
                      <td>
                        <Pill tone={ORDER_TONE[o.status] ?? "gray"}>{o.statusLabel}</Pill>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={list.data.page} hasMore={list.data.page * list.data.pageSize < list.data.total} total={list.data.total} onPage={(p) => set("page", String(p))} />
          </>
        )}
      </Card>
    </div>
  );
}

const stopText = (s: AdminOrder["pickup"]) => [s.address, s.landmark, s.fockisId].filter(Boolean).join(" · ") || `${s.lat.toFixed(5)}, ${s.lon.toFixed(5)}`;

function OrderPage() {
  const { id = "" } = useParams();
  const q = useAdminQuery(() => deliveryAdminApi.order(id), [id]);
  const toast = useAdminNotificationStore((s) => s.pushToast);
  const [o, setO] = useState<AdminOrder | null>(null);
  const [note, setNote] = useState("");
  const [courierId, setCourierId] = useState("");
  const [busy, setBusy] = useState("");
  const d = o ?? q.data;
  if (q.loading && !d) return <SmLoading />;
  if (q.error) return <SmError message={q.error} onRetry={q.refetch} />;
  if (!d) return null;
  const act = async (action: string, extra: Record<string, string> = {}) => {
    setBusy(action);
    try {
      setO(await deliveryAdminApi.orderAction(d.id, { action, note: note.trim() || undefined, ...extra }));
      setNote("");
      toast("success", "Saved.");
    } catch (e) {
      toast("error", adminError(e, "That didn't work."));
    } finally {
      setBusy("");
    }
  };
  const photo = async () => {
    try {
      window.open((await deliveryAdminApi.proofPhoto(d.id)).url, "_blank", "noopener");
    } catch (e) {
      toast("error", adminError(e, "Couldn't open the photo."));
    }
  };
  const st = d.status;
  const assignable = ["awaiting_confirmation", "confirmed"].includes(st);
  return (
    <div className="fksm-stack">
      <Link to="/admin/map/delivery" className="fksm-link">
        <ArrowLeft size={16} /> All deliveries
      </Link>
      <Card title={`Delivery ${d.reference}`} icon={<Package size={20} />} action={<Pill tone={ORDER_TONE[st] ?? "gray"}>{d.statusLabel}</Pill>}>
        <dl className="fkmo-facts">
          <dt>Zone</dt>
          <dd>{d.zone.name}</dd>
          <dt>Service</dt>
          <dd>
            {d.serviceLabel} · {d.vehicle}
          </dd>
          <dt>Pickup</dt>
          <dd>
            {d.pickup.name} {d.pickup.phone && <a href={`tel:${d.pickup.phone}`}>{d.pickup.phone}</a>}
            <br />
            <span className="fksm-muted">{stopText(d.pickup)}</span>
          </dd>
          <dt>Drop-off</dt>
          <dd>
            {d.dropoff.name} {d.dropoff.phone && <a href={`tel:${d.dropoff.phone}`}>{d.dropoff.phone}</a>}
            <br />
            <span className="fksm-muted">{stopText(d.dropoff)}</span>
          </dd>
          <dt>Package</dt>
          <dd>
            {d.package.label}
            {d.package.weightKg ? ` · ${d.package.weightKg} kg` : ""}
            {d.package.description ? ` · ${d.package.description}` : ""}
          </dd>
          {d.scheduledFor && (
            <>
              <dt>Scheduled</dt>
              <dd>{formatDateTime(d.scheduledFor)}</dd>
            </>
          )}
          <dt>Price</dt>
          <dd>
            {d.price.distanceKm} km · delivery {money(d.price.deliveryFee, d.price.currency)} · service {money(d.price.serviceFee, d.price.currency)} · tax {money(d.price.tax, d.price.currency)} · <b>total {money(d.price.total, d.price.currency)}</b>
            <br />
            <span className="fksm-muted">
              Courier earns {money(d.price.courierEarnings, d.price.currency)} · Fockis commission {money(d.price.platformCommission, d.price.currency)}
            </span>
          </dd>
          <dt>Payment</dt>
          <dd>Cash on delivery · {d.payment.status}</dd>
          <dt>Courier</dt>
          <dd>{d.courier ? <Link to={`/admin/map/delivery/couriers/${d.courier.id}`}>{d.courier.name}</Link> : "Not assigned"}</dd>
          {d.proof && (
            <>
              <dt>Proof</dt>
              <dd>
                {d.proof.codeVerified ? "Recipient code verified" : "Code not verified"}
                {d.proof.signatureName ? ` · received by ${d.proof.signatureName}` : ""}
                {d.proof.at ? ` · ${formatDateTime(d.proof.at)}` : ""}
                {d.proof.photo && (
                  <>
                    {" · "}
                    <button type="button" className="fksm-link" onClick={() => void photo()}>
                      Open photo
                    </button>
                  </>
                )}
              </dd>
            </>
          )}
          {(d.failureReason || d.cancelReason) && (
            <>
              <dt>Reason</dt>
              <dd>{d.failureReason || d.cancelReason}</dd>
            </>
          )}
        </dl>
      </Card>
      {d.canManage ? (
        <Card title="Dispatch">
          <div className="fksm-stack">
            {assignable && (
              <div className="fksm-row">
                <select className="fksm-select" value={courierId} onChange={(e) => setCourierId(e.target.value)} aria-label="Courier">
                  <option value="">Choose a courier of this zone…</option>
                  {d.candidates.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                      {c.online ? " (online)" : ""}
                    </option>
                  ))}
                </select>
                <button type="button" className="fksm-btn fksm-btn--primary" disabled={!courierId || Boolean(busy)} onClick={() => void act("assign", { courierId })}>
                  Assign
                </button>
              </div>
            )}
            {assignable && !d.candidates.length && <p className="fksm-muted">No approved courier with a {d.vehicle} works in this zone.</p>}
            <label className="fksm-field">
              <span>Note (sent to the customer when cancelling)</span>
              <textarea className="fksm-input" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
            <div className="fksm-row">
              {st === "awaiting_confirmation" && (
                <button type="button" className="fksm-btn fksm-btn--primary" disabled={Boolean(busy)} onClick={() => void act("confirm")}>
                  Confirm request
                </button>
              )}
              {["courier_assigned", "approaching_pickup"].includes(st) && (
                <button type="button" className="fksm-btn fksm-btn--secondary" disabled={Boolean(busy)} onClick={() => void act("unassign")}>
                  Take back from courier
                </button>
              )}
              {st === "failed" && (
                <button type="button" className="fksm-btn fksm-btn--secondary" disabled={Boolean(busy)} onClick={() => void act("returned")}>
                  Mark returned to sender
                </button>
              )}
              {d.payment.status === "collected" && (
                <button type="button" className="fksm-btn fksm-btn--secondary" disabled={Boolean(busy) || note.trim().length < 3} onClick={() => void act("refund")}>
                  Record cash refund
                </button>
              )}
              {(d.canCancel || st === "picked_up") && (
                <button type="button" className="fksm-btn fksm-btn--danger-ghost" disabled={Boolean(busy) || note.trim().length < 3} onClick={() => void act("cancel")}>
                  Cancel delivery
                </button>
              )}
            </div>
          </div>
        </Card>
      ) : (
        <p className="fksm-muted">You can view deliveries but not dispatch them (needs “Manage Deliveries”).</p>
      )}
      <OrderFacesCard orderId={d.id} />
      <Card title="History">
        <ul className="fkmo-history">
          {d.fullHistory.map((h, i) => (
            <li key={i}>
              <b>{h.action.replace(/_/g, " ")}</b> <span className="fksm-muted">{formatDateTime(h.at)}</span>
              {h.role && <span className="fksm-muted"> · {h.role}</span>}
              {h.note && <div>{h.note}</div>}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

function OrderFacesCard({ orderId }: { orderId: string }) {
  const q = useAdminQuery(() => deliveryAdminApi.orderFaces(orderId), [orderId]);
  const toast = useAdminNotificationStore((s) => s.pushToast);
  const [data, setData] = useState<OrderFaces | null>(null);
  const [note, setNote] = useState("");
  const d = data ?? q.data;
  if (q.error) return null;
  if (!d) return null;
  const open = async (pid: string) => {
    try {
      window.open((await deliveryAdminApi.openFace(orderId, pid)).url, "_blank", "noopener");
      setData(await deliveryAdminApi.orderFaces(orderId));
    } catch (e) {
      toast("error", adminError(e, "Couldn't open the photo."));
    }
  };
  const hold = async (pid: string, on: boolean) => {
    try {
      setData(await deliveryAdminApi.holdFace(orderId, pid, { hold: on, note: note.trim() || undefined }));
      setNote("");
      toast("success", on ? "The photo will be kept until you release it." : "Released — it will be deleted at the end of the retention period.");
    } catch (e) {
      toast("error", adminError(e, "That didn't work."));
    }
  };
  return (
    <Card title="Security photos" icon={<Camera size={20} />}>
      <p className="fksm-muted fkav-intro">
        Face photos taken during this delivery. Deleted automatically after {d.retentionDays} days unless kept for an investigation.
        {d.canView ? " Every time you open one, it is recorded." : " Opening them needs the “View Delivery Face Photos” permission."}
      </p>
      {!d.items.length ? (
        <p className="fksm-muted">No photos for this delivery.</p>
      ) : (
        <>
          <ul className="fkdl-docs">
            {d.items.map((p) => (
              <li key={p.id}>
                <span>
                  <b>{p.stepLabel}</b> <span className="fksm-muted">· {formatDateTime(p.takenAt)}</span>
                  <br />
                  <span className="fksm-muted">
                    {p.deleted
                      ? `Deleted ${formatDateTime(p.deletedAt)}`
                      : p.held
                        ? `Kept for investigation: ${p.holdNote}`
                        : `Will be deleted on ${formatDateTime(p.deletesAt)}`}
                    {p.views ? ` · opened ${p.views}×` : ""}
                  </span>
                </span>
                {d.canView && !p.deleted && (
                  <span className="fksm-row">
                    <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" onClick={() => void open(p.id)}>
                      Open
                    </button>
                    {p.held ? (
                      <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" onClick={() => void hold(p.id, false)}>
                        Release
                      </button>
                    ) : (
                      <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" disabled={note.trim().length < 3} onClick={() => void hold(p.id, true)}>
                        Keep
                      </button>
                    )}
                  </span>
                )}
              </li>
            ))}
          </ul>
          {d.canView && d.items.some((p) => !p.deleted && !p.held) && (
            <label className="fksm-field">
              <span>Reason to keep a photo past the retention period (e.g. complaint or police request)</span>
              <input className="fksm-input" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
          )}
        </>
      )}
    </Card>
  );
}

/* ---------------------------------------------------------------- security settings */

function SecurityPage() {
  const q = useAdminQuery(() => deliveryAdminApi.faceSettings(), []);
  const toast = useAdminNotificationStore((s) => s.pushToast);
  const [form, setForm] = useState<FaceSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const f = form ?? q.data;
  if (q.loading && !f) return <SmLoading />;
  if (q.error) return <SmError message={q.error} onRetry={q.refetch} />;
  if (!f) return null;
  const set = (patch: Partial<FaceSettings>) => setForm({ ...f, ...patch });
  const save = async () => {
    setBusy(true);
    try {
      setForm(await deliveryAdminApi.saveFaceSettings({ enabled: f.enabled, customerOnOrder: f.customerOnOrder, courierSteps: f.courierSteps, retentionDays: f.retentionDays }));
      toast("success", "Saved. The new retention period applies to all stored photos.");
    } catch (e) {
      toast("error", adminError(e, "Couldn't save."));
    } finally {
      setBusy(false);
    }
  };
  const dis = !f.canManage;
  return (
    <div className="fksm-stack">
      <Tabs />
      <Card title="Security photos" icon={<ShieldCheck size={20} />}>
        <p className="fksm-muted fkav-intro">
          Customers and couriers take a live face photo at the steps below. Photos are private: never shown to the other person, opened only by staff with “View Delivery Face Photos”, and every view
          is recorded. Fockis doesn't compare faces automatically. Photos older than the retention period are deleted every hour, except those kept for an investigation.
        </p>
        <div className="fkmo-stats">
          <div className="fkmo-stat fkmo-stat--blue">
            <b>{f.stored.toLocaleString()}</b>
            <span>Photos stored now</span>
          </div>
          <div className="fkmo-stat fkmo-stat--amber">
            <b>{f.held.toLocaleString()}</b>
            <span>Kept for an investigation</span>
          </div>
        </div>
        <div className="fkdl-form fkdl-form--spaced">
          <label className="fksm-check fkdl-wide">
            <input type="checkbox" checked={f.enabled} disabled={dis} onChange={(e) => set({ enabled: e.target.checked })} /> Require security photos
          </label>
          <fieldset className="fkdl-wide fkdl-checks">
            <legend>When</legend>
            <label className="fksm-check">
              <input type="checkbox" checked={f.customerOnOrder} disabled={dis || !f.enabled} onChange={(e) => set({ customerOnOrder: e.target.checked })} /> Customer — placing the order
            </label>
            {f.steps
              .filter((s) => s.value !== "order")
              .map((s) => (
                <label key={s.value} className="fksm-check">
                  <input
                    type="checkbox"
                    checked={f.courierSteps.includes(s.value)}
                    disabled={dis || !f.enabled}
                    onChange={() => set({ courierSteps: f.courierSteps.includes(s.value) ? f.courierSteps.filter((x) => x !== s.value) : [...f.courierSteps, s.value] })}
                  />{" "}
                  {s.label}
                </label>
              ))}
          </fieldset>
          <label className="fksm-field">
            <span>
              Keep photos for (days, {f.limits.min}–{f.limits.max})
            </span>
            <input className="fksm-input" type="number" min={f.limits.min} max={f.limits.max} step={1} disabled={dis} value={f.retentionDays} onChange={(e) => set({ retentionDays: Number(e.target.value) })} />
          </label>
        </div>
        {f.canManage ? (
          <button type="button" className="fksm-btn fksm-btn--primary" onClick={() => void save()} disabled={busy}>
            <Save size={16} /> Save
          </button>
        ) : (
          <p className="fksm-muted">Only staff with “Manage Deliveries” can change these settings.</p>
        )}
        {f.updatedAt && <p className="fksm-muted">Last changed {formatDateTime(f.updatedAt)}.</p>}
      </Card>
      <Card title={`Notice people accept (version ${f.consentVersion})`}>
        <p>{f.consentText}</p>
      </Card>
    </div>
  );
}

/* ---------------------------------------------------------------- zones */

type ZoneForm = Omit<DeliveryZone, "id" | "couriers" | "online" | "open">;
const blankZone = (): ZoneForm => ({
  name: "",
  countryCode: "HT",
  kind: "commune",
  department: "",
  commune: "",
  center: null,
  radiusKm: null,
  polygon: [],
  active: false,
  closure: { closed: false, message: "", until: null },
  services: ["package", "document"],
  vehicles: ["motorcycle"],
  currency: "HTG",
  pricing: { baseFee: 0, perKm: 0, minFee: 0, maxDistanceKm: 15, serviceFeePct: 0, commissionPct: 0, taxPct: 0, vehicleMultiplier: { motorcycle: 1, bicycle: 1, car: 1 } },
  hours: [],
  timeZone: "America/Port-au-Prince",
  autoConfirm: true,
  restrictions: "",
});

function ZonesPage() {
  const q = useAdminQuery(() => deliveryAdminApi.zones(), []);
  const [data, setData] = useState<ZonesResponse | null>(null);
  const [edit, setEdit] = useState<{ id: string | null; form: ZoneForm } | null>(null);
  const d = data ?? q.data;
  if (q.loading && !d) return <SmLoading />;
  if (q.error) return <SmError message={q.error} onRetry={q.refetch} />;
  if (!d) return null;
  return (
    <div className="fksm-stack">
      <Tabs />
      {edit ? (
        <ZoneEditor d={d} id={edit.id} initial={edit.form} onDone={(next) => (next && setData(next), setEdit(null))} />
      ) : (
        <Card
          title="Delivery zones"
          icon={<MapPinned size={20} />}
          action={
            d.canManage ? (
              <button type="button" className="fksm-btn fksm-btn--primary fksm-btn--sm" onClick={() => setEdit({ id: null, form: blankZone() })}>
                <Plus size={16} /> New zone
              </button>
            ) : null
          }
        >
          <p className="fksm-muted fkav-intro">
            Customers can only request deliveries with both points inside one active zone. New zones start inactive; a zone can be activated once it has delivery hours and at least one approved courier. Delivery also has to be turned on for the area in Feature
            availability.
          </p>
          {!d.items.length ? (
            <SmEmpty icon={<MapPinned size={24} />} title="No zones yet" text={d.canManage ? "Create the first zone, e.g. one commune." : undefined} />
          ) : (
            <div className="fksm-table-wrap">
              <table className="fksm-table fksm-table--cards">
                <thead>
                  <tr>
                    <th>Zone</th>
                    <th>Pricing</th>
                    <th>Couriers</th>
                    <th>Open orders</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {d.items.map((z) => (
                    <tr
                      key={z.id}
                      className={d.canManage ? "is-clickable" : ""}
                      onClick={() => {
                        if (!d.canManage) return;
                        const { id, couriers: _c, online: _o, open: _p, ...form } = z;
                        setEdit({ id, form: { ...blankZone(), ...form, closure: form.closure ?? blankZone().closure } });
                      }}
                    >
                      <td>
                        <span className="fksm-subject">
                          <strong>{z.name}</strong>
                          <span>{z.kind === "radius" ? `${z.radiusKm} km around ${z.center?.lat.toFixed(3)}, ${z.center?.lon.toFixed(3)}` : z.kind === "polygon" ? `Polygon (${z.polygon.length} points)` : [z.commune, z.department, z.countryCode].filter(Boolean).join(", ")}</span>
                        </span>
                      </td>
                      <td>
                        {money(z.pricing.baseFee, z.currency)} + {money(z.pricing.perKm, z.currency)}/km (min {money(z.pricing.minFee, z.currency)})
                      </td>
                      <td>
                        {z.couriers ?? 0} approved · <span className="fksm-muted">{z.online ?? 0} online</span>
                      </td>
                      <td>{z.open ?? 0} open</td>
                      <td>{z.closure?.closed ? <Pill tone="red">Closed</Pill> : <Pill tone={z.active ? "green" : "gray"}>{z.active ? "Active" : "Inactive"}</Pill>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

function ZoneEditor({ d, id, initial, onDone }: { d: ZonesResponse; id: string | null; initial: ZoneForm; onDone: (next: ZonesResponse | null) => void }) {
  const toast = useAdminNotificationStore((s) => s.pushToast);
  const [f, setF] = useState<ZoneForm>(initial);
  const [polygonText, setPolygonText] = useState(initial.polygon.length ? JSON.stringify(initial.polygon) : "");
  const [busy, setBusy] = useState(false);
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const p = f.pricing;
  const setP = (k: keyof ZonePricing, v: string) => setF({ ...f, pricing: { ...p, [k]: Number(v) } });
  const save = async () => {
    setBusy(true);
    try {
      let polygon = f.polygon;
      if (f.kind === "polygon") {
        try {
          polygon = JSON.parse(polygonText || "[]");
        } catch {
          throw new Error("The polygon must be a JSON list of [longitude, latitude] points.");
        }
      }
      const body = { ...f, polygon };
      const next = id ? await deliveryAdminApi.updateZone(id, body) : await deliveryAdminApi.createZone(body);
      toast("success", id ? "Zone saved." : "Zone created (inactive).");
      onDone(next);
    } catch (e) {
      toast("error", e instanceof Error && !("isAxiosError" in e) ? e.message : adminError(e, "Couldn't save the zone."));
    } finally {
      setBusy(false);
    }
  };
  const hour = (day: number) => f.hours.find((h) => h.day === day);
  const setHour = (day: number, patch: Partial<{ open: string; close: string }> | null) => {
    const rest = f.hours.filter((h) => h.day !== day);
    if (!patch) return setF({ ...f, hours: rest });
    const cur = hour(day) ?? { day, open: "08:00", close: "18:00" };
    setF({ ...f, hours: [...rest, { ...cur, ...patch }].sort((a, b) => a.day - b.day) });
  };
  return (
    <Card title={id ? `Edit ${initial.name}` : "New delivery zone"} icon={<MapPinned size={20} />}>
      <div className="fkdl-form">
        <label className="fksm-field">
          <span>Name</span>
          <input className="fksm-input" maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Ouanaminthe" />
        </label>
        <label className="fksm-field">
          <span>Area defined by</span>
          <select className="fksm-select" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as ZoneKind })}>
            <option value="commune">Commune / city</option>
            <option value="department">Department / state</option>
            <option value="radius">Distance around a point</option>
            <option value="polygon">Drawn polygon (coordinates)</option>
            <option value="country">Whole country</option>
          </select>
        </label>
        <label className="fksm-field">
          <span>Country code</span>
          <input className="fksm-input" maxLength={2} value={f.countryCode} onChange={(e) => setF({ ...f, countryCode: e.target.value.toUpperCase().replace(/[^A-Z]/g, "") })} />
        </label>
        {(f.kind === "department" || f.kind === "commune") && (
          <label className="fksm-field">
            <span>{f.countryCode === "HT" ? "Department" : "State / region"}</span>
            {f.countryCode === "HT" ? (
              <select className="fksm-select" value={f.department} onChange={(e) => setF({ ...f, department: e.target.value })}>
                <option value="">{f.kind === "commune" ? "Any" : "Choose…"}</option>
                {DEPARTMENTS.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            ) : (
              <input className="fksm-input" maxLength={80} value={f.department} onChange={(e) => setF({ ...f, department: e.target.value })} placeholder="Florida" />
            )}
          </label>
        )}
        {f.kind === "commune" && (
          <label className="fksm-field">
            <span>{f.countryCode === "HT" ? "Commune" : "City"}</span>
            <input className="fksm-input" maxLength={80} value={f.commune} onChange={(e) => setF({ ...f, commune: e.target.value })} />
          </label>
        )}
        {f.kind === "radius" && (
          <>
            <label className="fksm-field">
              <span>Center latitude</span>
              <input className="fksm-input" type="number" step="0.000001" value={f.center?.lat ?? ""} onChange={(e) => setF({ ...f, center: { lat: Number(e.target.value), lon: f.center?.lon ?? 0 } })} />
            </label>
            <label className="fksm-field">
              <span>Center longitude</span>
              <input className="fksm-input" type="number" step="0.000001" value={f.center?.lon ?? ""} onChange={(e) => setF({ ...f, center: { lat: f.center?.lat ?? 0, lon: Number(e.target.value) } })} />
            </label>
            <label className="fksm-field">
              <span>Radius (km)</span>
              <input className="fksm-input" type="number" min={0.2} max={200} step="0.1" value={f.radiusKm ?? ""} onChange={(e) => setF({ ...f, radiusKm: Number(e.target.value) })} />
            </label>
          </>
        )}
        {f.kind === "polygon" && (
          <label className="fksm-field fkdl-wide">
            <span>Polygon — JSON list of [longitude, latitude] points</span>
            <textarea className="fksm-input" rows={3} value={polygonText} onChange={(e) => setPolygonText(e.target.value)} placeholder="[[-71.74,19.54],[-71.70,19.54],[-71.70,19.57],[-71.74,19.57]]" />
          </label>
        )}
        {f.kind === "country" && <p className="fksm-muted fkdl-wide">A whole-country zone still needs hours, couriers and the Delivery feature turned on before anyone can order.</p>}

        <fieldset className="fkdl-wide fkdl-checks">
          <legend>Services</legend>
          {(d.options.services ?? []).map((o) => (
            <label key={o.value} className="fksm-check">
              <input type="checkbox" checked={f.services.includes(o.value)} onChange={() => setF({ ...f, services: toggle(f.services, o.value) })} /> {o.label}
            </label>
          ))}
        </fieldset>
        <fieldset className="fkdl-wide fkdl-checks">
          <legend>Vehicles and price factor</legend>
          {(d.options.vehicles ?? []).map((o) => (
            <label key={o.value} className="fksm-check">
              <input type="checkbox" checked={f.vehicles.includes(o.value)} onChange={() => setF({ ...f, vehicles: toggle(f.vehicles, o.value) })} /> {o.label} (≤ {o.maxKg} kg) ×
              <input
                className="fksm-input fkdl-num"
                type="number"
                min={0.1}
                max={10}
                step="0.1"
                aria-label={`${o.label} price factor`}
                value={p.vehicleMultiplier?.[o.value] ?? 1}
                onChange={(e) => setF({ ...f, pricing: { ...p, vehicleMultiplier: { ...p.vehicleMultiplier, [o.value]: Number(e.target.value) } } })}
              />
            </label>
          ))}
        </fieldset>

        <label className="fksm-field">
          <span>Time zone (for delivery hours)</span>
          <input className="fksm-input" maxLength={60} value={f.timeZone} onChange={(e) => setF({ ...f, timeZone: e.target.value.trim() })} placeholder="America/New_York" list="fkdl-tz" />
          <datalist id="fkdl-tz">
            {["America/Port-au-Prince", "America/Santo_Domingo", "America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "America/Toronto", "Europe/Paris"].map((z) => (
              <option key={z} value={z} />
            ))}
          </datalist>
        </label>
        <label className="fksm-field">
          <span>Currency</span>
          <select className="fksm-select" value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })}>
            <option value="HTG">HTG</option>
            <option value="USD">USD</option>
          </select>
        </label>
        {(
          [
            ["baseFee", "Base fee"],
            ["perKm", "Price per km"],
            ["minFee", "Minimum fee"],
            ["maxDistanceKm", "Maximum road distance (km)"],
            ["serviceFeePct", "Service fee (%)"],
            ["commissionPct", "Fockis commission on the delivery fee (%)"],
            ["taxPct", "Tax (%)"],
          ] as Array<[keyof ZonePricing, string]>
        ).map(([k, label]) => (
          <label key={k} className="fksm-field">
            <span>{label}</span>
            <input className="fksm-input" type="number" min={0} step="0.01" value={String(p[k] ?? 0)} onChange={(e) => setP(k, e.target.value)} />
          </label>
        ))}

        <fieldset className="fkdl-wide fkdl-hours">
          <legend>Delivery hours ({f.timeZone})</legend>
          {DAYS.map((label, day) => {
            const h = hour(day);
            return (
              <div key={day} className="fkdl-hour">
                <label className="fksm-check">
                  <input type="checkbox" checked={Boolean(h)} onChange={(e) => setHour(day, e.target.checked ? {} : null)} /> {label}
                </label>
                {h ? (
                  <>
                    <input className="fksm-input" type="time" value={h.open} aria-label={`${label} opens`} onChange={(e) => setHour(day, { open: e.target.value })} />
                    <span>–</span>
                    <input className="fksm-input" type="time" value={h.close} aria-label={`${label} closes`} onChange={(e) => setHour(day, { close: e.target.value })} />
                  </>
                ) : (
                  <span className="fksm-muted">Closed</span>
                )}
              </div>
            );
          })}
        </fieldset>

        <label className="fksm-check fkdl-wide">
          <input type="checkbox" checked={f.autoConfirm} onChange={(e) => setF({ ...f, autoConfirm: e.target.checked })} /> Confirm requests automatically (otherwise a dispatcher confirms each one)
        </label>
        <label className="fksm-field fkdl-wide">
          <span>Restrictions shown to customers (optional)</span>
          <textarea className="fksm-input" rows={2} maxLength={500} value={f.restrictions} onChange={(e) => setF({ ...f, restrictions: e.target.value })} />
        </label>
        <label className="fksm-check fkdl-wide">
          <input type="checkbox" checked={f.closure.closed} onChange={(e) => setF({ ...f, closure: { ...f.closure, closed: e.target.checked } })} /> Temporarily closed (weather, security…)
        </label>
        {f.closure.closed && (
          <label className="fksm-field fkdl-wide">
            <span>Message to customers</span>
            <input className="fksm-input" maxLength={300} value={f.closure.message} onChange={(e) => setF({ ...f, closure: { ...f.closure, message: e.target.value } })} />
          </label>
        )}
        <label className="fksm-check fkdl-wide">
          <input type="checkbox" checked={f.active} disabled={!id} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Zone active {!id && <span className="fksm-muted">(save it and approve couriers first)</span>}
        </label>
      </div>
      <div className="fksm-row">
        <button type="button" className="fksm-btn fksm-btn--secondary" onClick={() => onDone(null)} disabled={busy}>
          Cancel
        </button>
        <button type="button" className="fksm-btn fksm-btn--primary" onClick={() => void save()} disabled={busy}>
          <Save size={16} /> Save zone
        </button>
      </div>
    </Card>
  );
}
type ZonePricing = DeliveryZone["pricing"];

/* ---------------------------------------------------------------- couriers */

const COURIER_TABS: Array<[string, string]> = [
  ["pending", "To review"],
  ["needs_info", "Needs info"],
  ["approved", "Approved"],
  ["suspended", "Suspended"],
  ["rejected", "Rejected"],
  ["all", "All"],
];

function CouriersPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const status = params.get("status") ?? "pending";
  const list = useAdminQuery(() => deliveryAdminApi.couriers({ status: status === "all" ? "" : status }), [status]);
  const c = list.data?.counts as Record<string, number> | undefined;
  return (
    <div className="fksm-stack">
      <Tabs />
      <Card title="Couriers" icon={<Bike size={20} />}>
        <p className="fksm-muted fkav-intro">Applications with identity and vehicle documents. Documents are private and open through 15-minute links. Approving a courier needs at least one delivery zone.</p>
        <div className="fksm-tabs" role="tablist" aria-label="Status">
          {COURIER_TABS.map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={status === k} className={status === k ? "is-active" : ""} onClick={() => setParams(k === "pending" ? {} : { status: k }, { replace: true })}>
              {label}
              {c?.[k] !== undefined && <span className={`fkav-count${k === "pending" && c[k] ? " is-hot" : ""}`}>{c[k].toLocaleString()}</span>}
            </button>
          ))}
        </div>
        {list.loading && !list.data ? (
          <SmLoading />
        ) : list.error ? (
          <SmError message={list.error} onRetry={list.refetch} />
        ) : !list.data?.items.length ? (
          <SmEmpty icon={<Bike size={24} />} title="No couriers here" />
        ) : (
          <div className="fksm-table-wrap">
            <table className="fksm-table fksm-table--cards">
              <thead>
                <tr>
                  <th>Courier</th>
                  <th>Vehicle</th>
                  <th>Zones</th>
                  <th>Submitted</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {list.data.items.map((r) => (
                  <tr key={r.id} className="is-clickable" onClick={() => navigate(`/admin/map/delivery/couriers/${r.id}`)}>
                    <td>
                      <span className="fksm-subject">
                        <strong>{r.name}</strong>
                        <span>{r.area}</span>
                      </span>
                    </td>
                    <td>{r.vehicle}</td>
                    <td>{r.zones.map((z) => z.name).join(", ") || "—"}</td>
                    <td className="fksm-date">{timeAgo(r.submittedAt)}</td>
                    <td>
                      <Pill tone={COURIER_TONE[r.status] ?? "gray"}>{r.statusLabel}</Pill> {r.online && <Pill tone="green">Online</Pill>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function CourierPage() {
  const { id = "" } = useParams();
  const q = useAdminQuery(() => deliveryAdminApi.courier(id), [id]);
  const toast = useAdminNotificationStore((s) => s.pushToast);
  const [c, setC] = useState<AdminCourier | null>(null);
  const [note, setNote] = useState("");
  const [zones, setZones] = useState<string[] | null>(null);
  const [busy, setBusy] = useState("");
  const d = c ?? q.data;
  if (q.loading && !d) return <SmLoading />;
  if (q.error) return <SmError message={q.error} onRetry={q.refetch} />;
  if (!d) return null;
  const picked = zones ?? d.zones.map((z) => z.id);
  const act = async (action: string) => {
    setBusy(action);
    try {
      const next = await deliveryAdminApi.review(d.id, { action, note: note.trim() || undefined, zoneIds: ["approve", "zones", "reactivate"].includes(action) ? picked : undefined });
      setC(next);
      setNote("");
      setZones(null);
      toast("success", "Saved — the courier was notified.");
    } catch (e) {
      toast("error", adminError(e, "That didn't work."));
    } finally {
      setBusy("");
    }
  };
  const open = async (key: string) => {
    try {
      window.open((await deliveryAdminApi.document(d.id, key)).url, "_blank", "noopener");
    } catch (e) {
      toast("error", adminError(e, "Couldn't open the document."));
    }
  };
  const s = d.status;
  const reviewing = ["submitted", "under_review"].includes(s);
  return (
    <div className="fksm-stack">
      <Link to="/admin/map/delivery/couriers" className="fksm-link">
        <ArrowLeft size={16} /> All couriers
      </Link>
      <Card title={`${d.firstName} ${d.lastName}`} icon={<Bike size={20} />} action={<Pill tone={COURIER_TONE[s] ?? "gray"}>{d.statusLabel}</Pill>}>
        <dl className="fkmo-facts">
          <dt>Phone</dt>
          <dd>{d.phone}</dd>
          {d.email && (
            <>
              <dt>Email</dt>
              <dd>{d.email}</dd>
            </>
          )}
          <dt>Area</dt>
          <dd>{[d.commune, d.department, d.countryCode].filter(Boolean).join(", ")}</dd>
          <dt>Vehicle</dt>
          <dd>{[d.vehicle.type, d.vehicle.model, d.vehicle.color, d.vehicle.plate && `plate ${d.vehicle.plate}`].filter(Boolean).join(" · ")}</dd>
          <dt>Emergency contact</dt>
          <dd>
            {d.emergencyContact.name} {d.emergencyContact.phone}
          </dd>
          {d.availability && (
            <>
              <dt>Availability</dt>
              <dd>{d.availability}</dd>
            </>
          )}
          <dt>Payout</dt>
          <dd>{d.payoutMethod}</dd>
          <dt>Zones</dt>
          <dd>{d.zones.map((z) => z.name).join(", ") || "—"}</dd>
          <dt>Deliveries</dt>
          <dd>{d.delivered} completed</dd>
          {d.reviewNote && (
            <>
              <dt>Last note</dt>
              <dd>{d.reviewNote}</dd>
            </>
          )}
        </dl>
      </Card>
      <Card title="Documents" icon={<FileText size={20} />}>
        {!d.documents.length ? (
          <p className="fksm-muted">No documents uploaded.</p>
        ) : (
          <ul className="fkdl-docs">
            {d.documents.map((doc) => (
              <li key={doc.key}>
                <span>
                  <b>{doc.label}</b> <span className="fksm-muted">· {doc.name} · {formatDateTime(doc.at)}</span>
                </span>
                {d.canReview && (
                  <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" onClick={() => void open(doc.key)}>
                    Open
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
      {d.canReview ? (
        <Card title="Review" icon={<ShieldCheck size={20} />}>
          <div className="fksm-stack">
            {(reviewing || ["approved", "suspended", "deactivated"].includes(s)) && (
              <fieldset className="fkdl-checks">
                <legend>Delivery zones for this courier</legend>
                {!d.allZones.length && <p className="fksm-muted">Create a delivery zone for {d.countryCode} first.</p>}
                {d.allZones.map((z) => (
                  <label key={z.id} className="fksm-check">
                    <input type="checkbox" checked={picked.includes(z.id)} onChange={() => setZones(picked.includes(z.id) ? picked.filter((x) => x !== z.id) : [...picked, z.id])} /> {z.name}
                    {!z.active && <span className="fksm-muted"> (inactive)</span>}
                  </label>
                ))}
              </fieldset>
            )}
            <label className="fksm-field">
              <span>Note to the courier (required to ask for info, reject or suspend)</span>
              <textarea className="fksm-input" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
            <div className="fksm-row">
              {s === "submitted" && (
                <button type="button" className="fksm-btn fksm-btn--secondary" disabled={Boolean(busy)} onClick={() => void act("start_review")}>
                  Start review
                </button>
              )}
              {reviewing && (
                <>
                  <button type="button" className="fksm-btn fksm-btn--success" disabled={Boolean(busy) || !picked.length} onClick={() => void act("approve")}>
                    Approve
                  </button>
                  <button type="button" className="fksm-btn fksm-btn--secondary" disabled={Boolean(busy) || note.trim().length < 3} onClick={() => void act("needs_info")}>
                    Ask for more info
                  </button>
                </>
              )}
              {(reviewing || s === "needs_info") && (
                <button type="button" className="fksm-btn fksm-btn--danger-ghost" disabled={Boolean(busy) || note.trim().length < 3} onClick={() => void act("reject")}>
                  Reject
                </button>
              )}
              {s === "approved" && (
                <>
                  <button type="button" className="fksm-btn fksm-btn--primary" disabled={Boolean(busy) || !picked.length} onClick={() => void act("zones")}>
                    Save zones
                  </button>
                  <button type="button" className="fksm-btn fksm-btn--danger-ghost" disabled={Boolean(busy) || note.trim().length < 3} onClick={() => void act("suspend")}>
                    Suspend
                  </button>
                </>
              )}
              {["approved", "suspended"].includes(s) && (
                <button type="button" className="fksm-btn fksm-btn--danger-ghost" disabled={Boolean(busy) || note.trim().length < 3} onClick={() => void act("deactivate")}>
                  Deactivate
                </button>
              )}
              {["suspended", "deactivated"].includes(s) && (
                <button type="button" className="fksm-btn fksm-btn--success" disabled={Boolean(busy) || !picked.length} onClick={() => void act("reactivate")}>
                  Reactivate
                </button>
              )}
            </div>
          </div>
        </Card>
      ) : (
        <p className="fksm-muted">You can view couriers but not review them (needs “Review Couriers”).</p>
      )}
      <Card title="History">
        <ul className="fkmo-history">
          {d.history.map((h, i) => (
            <li key={i}>
              <b>{h.action.replace(/_/g, " ")}</b> <span className="fksm-muted">{formatDateTime(h.at)}</span>
              {h.note && <div>{h.note}</div>}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

export default function MapDeliveryRoutes() {
  return (
    <Routes>
      <Route index element={<OrdersPage />} />
      <Route path="orders/:id" element={<OrderPage />} />
      <Route path="zones" element={<ZonesPage />} />
      <Route path="couriers" element={<CouriersPage />} />
      <Route path="couriers/:id" element={<CourierPage />} />
      <Route path="security" element={<SecurityPage />} />
    </Routes>
  );
}
