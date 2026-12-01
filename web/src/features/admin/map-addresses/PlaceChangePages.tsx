import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, Check, ClipboardList, History, Inbox, Pencil, Play, Save, X } from "lucide-react";

import { useAdminNotificationStore } from "../store/adminNotificationStore";
import { useAdminAccess } from "../permissions/adminAccess";
import { PERMISSIONS } from "../permissions/permission.constants";
import { Card, Pill, SmEmpty, SmError, SmLoading, formatDateTime, timeAgo, useAdminQuery, type Tone } from "../support/components/SmParts";
import { adminError } from "../support/supportAdminApi";
import { categoryLabel, PUBLIC_CATEGORIES } from "../../../map/maps/mapsApi";
import AddressReviewMap from "./AddressReviewMap";
import { publicPlacesAdminApi, type ChangeStatus, type PlaceChangeDetail, type PlaceFields, type PublicPlaceDetail } from "./publicPlacesAdminApi";

/* ============================================================================
   ADMIN · MAPS · CHANGE REQUESTS FOR PLACES ON THE MAP
   /admin/map/places/changes       queue (open first, oldest first)
   /admin/map/places/changes/:id   receive → in progress → apply / decline
   The person who asked follows each step in "Places I added".
   Also: StaffEditCard — staff correct a place directly (reason required).
============================================================================ */

const TONE: Record<ChangeStatus, Tone> = { submitted: "amber", received: "blue", in_progress: "purple", applied: "green", declined: "red", cancelled: "gray" };
const TABS: Array<[string, string]> = [
  ["open", "Open"],
  ["applied", "Done"],
  ["declined", "Declined"],
  ["cancelled", "Cancelled"],
];
const LABEL: Record<keyof PlaceFields, string> = {
  name: "Name",
  category: "Category",
  description: "Description",
  phone: "Phone",
  website: "Website",
  openingHours: "Opening hours",
  addressText: "Address",
  department: "Department / state",
  commune: "Commune / city",
  neighborhood: "Neighbourhood",
  latitude: "Latitude",
  longitude: "Longitude",
};
const TEXT_FIELDS: Array<keyof PlaceFields> = ["name", "category", "addressText", "department", "commune", "neighborhood", "phone", "openingHours", "website", "description"];
const show = (k: keyof PlaceFields, v: unknown) => (v === undefined || v === null || v === "" ? "—" : k === "category" ? categoryLabel(String(v) as never) : String(v));

function metres(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) {
  const R = 6371000;
  const r = (d: number) => (d * Math.PI) / 180;
  const dLat = r(b.latitude - a.latitude);
  const dLon = r(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.latitude)) * Math.cos(r(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

export function ChangeQueuePage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const status = params.get("status") ?? "open";
  const list = useAdminQuery(() => publicPlacesAdminApi.changes(status), [status]);
  const counts = list.data?.counts;
  return (
    <div className="fksm fkav">
      <Link to="/admin/map/places" className="fksm-back">
        <ArrowLeft size={16} /> Places added
      </Link>
      <Card title="Change requests" icon={<ClipboardList size={20} />}>
        <p className="fksm-muted fkav-intro">
          Places already on the map can't be changed by the person who added them. They send a request here. Mark it received, work on it, then apply it (you can adjust the values first)
          or decline it with a reason. The person sees every step.
        </p>
        <div className="fksm-tabs" role="tablist" aria-label="Status">
          {TABS.map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={status === k} className={status === k ? "is-active" : ""} onClick={() => setParams(k === "open" ? {} : { status: k }, { replace: true })}>
              {label}
              {counts && <span className={`fkav-count${k === "open" && counts.open ? " is-hot" : ""}`}>{(counts[k as keyof typeof counts] ?? 0).toLocaleString()}</span>}
            </button>
          ))}
        </div>
        {list.loading && !list.data ? (
          <SmLoading />
        ) : list.error ? (
          <SmError message={list.error} onRetry={list.refetch} />
        ) : !list.data?.items.length ? (
          <SmEmpty icon={<Inbox size={24} />} title="No change requests here" />
        ) : (
          <div className="fksm-table-wrap">
            <table className="fksm-table fksm-table--cards">
              <thead>
                <tr>
                  <th>Request</th>
                  <th>Place</th>
                  <th>Changes</th>
                  <th>Sent</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {list.data.items.map((r) => (
                  <tr key={r.id} className="is-clickable" onClick={() => navigate(`/admin/map/places/changes/${r.id}`)}>
                    <td>
                      <strong>{r.reference}</strong>
                    </td>
                    <td>{r.placeName || "—"}</td>
                    <td>{r.kind === "remove" ? "Remove from the map" : r.fields}</td>
                    <td className="fksm-date">{timeAgo(r.createdAt)}</td>
                    <td>
                      <Pill tone={TONE[r.status]}>{r.statusLabel}</Pill>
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

export function ChangeDetailPage() {
  const { id = "" } = useParams();
  const q = useAdminQuery(() => publicPlacesAdminApi.change(id), [id]);
  const toast = useAdminNotificationStore((s) => s.pushToast);
  const { can } = useAdminAccess();
  const canAct = can([PERMISSIONS.MAP_ADDRESSES_VERIFY]);
  const [data, setData] = useState<PlaceChangeDetail | null>(null);
  const [values, setValues] = useState<Partial<PlaceFields>>({});
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState("");
  const d = data ?? q.data;
  useEffect(() => {
    if (d) setValues(d.changes);
  }, [d?.id, d?.status]); // eslint-disable-line react-hooks/exhaustive-deps
  if (q.loading && !d) return <SmLoading />;
  if (q.error) return <SmError message={q.error} onRetry={q.refetch} />;
  if (!d) return null;
  const act = async (action: "receive" | "start" | "apply" | "decline") => {
    if (action === "apply" && !window.confirm(d.kind === "remove" ? "Remove this place from the map?" : "Apply these values to the place on the map?")) return;
    setBusy(action);
    try {
      setData(await publicPlacesAdminApi.actOnChange(d.id, { action, note: note.trim() || undefined, changes: action === "apply" && d.kind === "change" ? values : undefined }));
      setNote("");
      toast("success", "Saved — the person was notified.");
    } catch (e) {
      toast("error", adminError(e, "That didn't work."));
    } finally {
      setBusy("");
    }
  };
  const keys = (Object.keys(d.changes) as Array<keyof PlaceFields>).filter((k) => k !== "longitude");
  const moved = d.current && d.changes.latitude !== undefined;
  const target = { latitude: Number(values.latitude ?? d.current?.latitude ?? 0), longitude: Number(values.longitude ?? d.current?.longitude ?? 0) };
  return (
    <div className="fksm fkav">
      <Link to="/admin/map/places/changes" className="fksm-back">
        <ArrowLeft size={16} /> Change requests
      </Link>
      <div className="fksm-stack">
        <Card
          title={`${d.reference} · ${d.placeName || "Place"}`}
          icon={<ClipboardList size={20} />}
          action={<Pill tone={TONE[d.status]}>{d.statusLabel}</Pill>}
        >
          <p>
            <b>{d.kind === "remove" ? "Asks to remove the place from the map." : `Asks to change: ${d.fields}.`}</b>
          </p>
          <blockquote className="fkpc-quote">{d.message}</blockquote>
          <p className="fksm-muted">
            Sent {formatDateTime(d.createdAt)} · place is {d.placeStatus === "approved" ? "on the map" : d.placeStatus} ·{" "}
            <Link className="fksm-link" to={`/admin/map/places/${d.placeId}`}>
              Open the place
            </Link>
          </p>
        </Card>
        {d.kind === "change" && d.current && (
          <Card title="Current → requested" icon={<Pencil size={18} />}>
            <div className="fksm-table-wrap">
              <table className="fksm-table fkpc-diff">
                <thead>
                  <tr>
                    <th>Field</th>
                    <th>On the map now</th>
                    <th>Requested{d.open && canAct ? " (you can adjust)" : ""}</th>
                  </tr>
                </thead>
                <tbody>
                  {keys.map((k) => (
                    <tr key={k}>
                      <td>{k === "latitude" ? "Location" : LABEL[k]}</td>
                      <td>{k === "latitude" ? `${d.current!.latitude.toFixed(6)}, ${d.current!.longitude.toFixed(6)}` : show(k, d.current![k])}</td>
                      <td>
                        {k === "latitude" ? (
                          d.open && canAct ? (
                            <span className="fksm-row">
                              <input className="fksm-input fkpc-num" type="number" step="0.000001" value={String(values.latitude ?? "")} onChange={(e) => setValues({ ...values, latitude: Number(e.target.value) })} aria-label="Latitude" />
                              <input className="fksm-input fkpc-num" type="number" step="0.000001" value={String(values.longitude ?? "")} onChange={(e) => setValues({ ...values, longitude: Number(e.target.value) })} aria-label="Longitude" />
                            </span>
                          ) : (
                            `${Number(d.changes.latitude).toFixed(6)}, ${Number(d.changes.longitude).toFixed(6)}`
                          )
                        ) : d.open && canAct ? (
                          k === "category" ? (
                            <select className="fksm-select" value={String(values.category ?? "")} onChange={(e) => setValues({ ...values, category: e.target.value })}>
                              {PUBLIC_CATEGORIES.map(([c, label]) => (
                                <option key={c} value={c}>
                                  {label}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input className="fksm-input" value={String(values[k] ?? "")} onChange={(e) => setValues({ ...values, [k]: e.target.value })} />
                          )
                        ) : (
                          show(k, d.changes[k])
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {moved && (
              <>
                <p className="fksm-muted">
                  The requested pin is {metres(d.current!, target)} m from the current one. The large pin is the requested location; the current pin shows as a small dot when it is in view.
                </p>
                <AddressReviewMap address={{ label: "Requested location", latitude: target.latitude, longitude: target.longitude, nearby: [{ latitude: d.current!.latitude, longitude: d.current!.longitude, status: "approved", distanceM: metres(d.current!, target), label: "Current pin" }] }} />
              </>
            )}
          </Card>
        )}
        {d.open &&
          (canAct ? (
            <Card title="Answer">
              <label className="fksm-field">
                <span>Message to the person (required to decline)</span>
                <textarea className="fksm-input" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
              </label>
              <div className="fksm-row">
                {d.status === "submitted" && (
                  <button type="button" className="fksm-btn fksm-btn--secondary" disabled={Boolean(busy)} onClick={() => void act("receive")}>
                    <Inbox size={16} /> Mark received
                  </button>
                )}
                {d.status !== "in_progress" && (
                  <button type="button" className="fksm-btn fksm-btn--secondary" disabled={Boolean(busy)} onClick={() => void act("start")}>
                    <Play size={16} /> Start working on it
                  </button>
                )}
                <button type="button" className="fksm-btn fksm-btn--success" disabled={Boolean(busy)} onClick={() => void act("apply")}>
                  <Check size={16} /> {d.kind === "remove" ? "Remove the place" : "Apply to the map"}
                </button>
                <button type="button" className="fksm-btn fksm-btn--danger-ghost" disabled={Boolean(busy) || note.trim().length < 3} onClick={() => void act("decline")}>
                  <X size={16} /> Decline
                </button>
              </div>
            </Card>
          ) : (
            <p className="fksm-muted">You can view requests but not answer them (needs “Verify Addresses”).</p>
          ))}
        <Card title="History" icon={<History size={18} />}>
          <ul className="fkmo-history">
            {d.history.map((h, i) => (
              <li key={i}>
                <b>{h.label}</b> <span className="fksm-muted">{formatDateTime(h.at)}</span>
                {h.note && <div>{h.note}</div>}
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}

/** Staff correct a place directly (approved or waiting). The person who added it is told what changed. */
export function StaffEditCard({ place, onSaved }: { place: PublicPlaceDetail; onSaved: () => void }) {
  const toast = useAdminNotificationStore((s) => s.pushToast);
  const { can } = useAdminAccess();
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<PlaceFields>(() => pick(place));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => setValues(pick(place)), [place]);
  if (!can([PERMISSIONS.MAP_ADDRESSES_VERIFY]) || place.status === "removed") return null;
  const save = async () => {
    setBusy(true);
    try {
      const r = await publicPlacesAdminApi.staffEdit(place.id, { changes: values, note: note.trim() });
      toast("success", `Saved (${r.changed.length} field${r.changed.length > 1 ? "s" : ""}). The person who added it was notified.`);
      setOpen(false);
      setNote("");
      onSaved();
    } catch (e) {
      toast("error", adminError(e, "Couldn't save."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card
      title="Correct this place"
      icon={<Pencil size={18} />}
      action={
        !open ? (
          <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" onClick={() => setOpen(true)}>
            Edit
          </button>
        ) : null
      }
    >
      {!open ? (
        <p className="fksm-muted">Fix a mistake directly. The change is recorded with your name and the person who added the place is notified.</p>
      ) : (
        <div className="fksm-stack">
          <div className="fkdl-form">
            {TEXT_FIELDS.map((k) => (
              <label key={k} className={`fksm-field${k === "description" ? " fkdl-wide" : ""}`}>
                <span>{LABEL[k]}</span>
                {k === "category" ? (
                  <select className="fksm-select" value={values.category} onChange={(e) => setValues({ ...values, category: e.target.value })}>
                    {PUBLIC_CATEGORIES.map(([c, label]) => (
                      <option key={c} value={c}>
                        {label}
                      </option>
                    ))}
                  </select>
                ) : k === "description" ? (
                  <textarea className="fksm-input" rows={2} maxLength={600} value={values.description} onChange={(e) => setValues({ ...values, description: e.target.value })} />
                ) : (
                  <input className="fksm-input" value={String(values[k] ?? "")} onChange={(e) => setValues({ ...values, [k]: e.target.value })} />
                )}
              </label>
            ))}
            <label className="fksm-field">
              <span>Latitude</span>
              <input className="fksm-input" type="number" step="0.000001" value={values.latitude} onChange={(e) => setValues({ ...values, latitude: Number(e.target.value) })} />
            </label>
            <label className="fksm-field">
              <span>Longitude</span>
              <input className="fksm-input" type="number" step="0.000001" value={values.longitude} onChange={(e) => setValues({ ...values, longitude: Number(e.target.value) })} />
            </label>
            <label className="fksm-field fkdl-wide">
              <span>Reason (sent to the person who added it)</span>
              <input className="fksm-input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="The pin was on the wrong street." />
            </label>
          </div>
          <div className="fksm-row">
            <button type="button" className="fksm-btn fksm-btn--secondary" onClick={() => (setOpen(false), setValues(pick(place)))} disabled={busy}>
              Cancel
            </button>
            <button type="button" className="fksm-btn fksm-btn--primary" onClick={() => void save()} disabled={busy || note.trim().length < 3}>
              <Save size={16} /> Save correction
            </button>
          </div>
        </div>
      )}
    </Card>
  );
}

function pick(p: PublicPlaceDetail): PlaceFields {
  return {
    name: p.name,
    category: p.category,
    description: p.description,
    phone: p.phone,
    website: p.website,
    openingHours: p.openingHours,
    addressText: p.addressText,
    department: p.department,
    commune: p.commune,
    neighborhood: p.neighborhood,
    latitude: p.latitude,
    longitude: p.longitude,
  };
}
