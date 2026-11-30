/**
 * Collect customer information (also during a physical visit, from a phone
 * or tablet), register service requests and tickets on behalf of
 * customers, and manage private customer records. Nothing here creates a
 * Fockis account, a business or an organization.
 */

import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Camera, Paperclip, Save, Send, Trash2, Users } from "lucide-react";

import { Card, SmEmpty, SmError, SmLoading, formatDateTime, useAdminQuery } from "../support/components/SmParts";
import { CATEGORIES, CUSTOMER_TYPES, PLATFORMS } from "../../services-support/public/SsForms";
import { errText, ssAdminApi, ssApi, type CaseKind, type SsService } from "../../services-support/ssApi";
import { BASE, CasesTable, useSsAdmin } from "./SsAdmin";

type F = Record<string, any>;
const SOURCES: [string, string][] = [
  ["physical_visit", "Physical visit"],
  ["telephone", "Telephone"],
  ["email", "Email"],
  ["whatsapp", "WhatsApp"],
  ["referral", "Referral"],
  ["admin_registration", "Administrative registration"],
  ["public_website", "Public website"],
  ["fockis_app", "Fockis application"],
  ["other", "Other"],
];

function In({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <label className={`fksm-field${wide ? " fkss-wide" : ""}`}>
      <span>{label}</span>
      {children}
    </label>
  );
}

function useStaff() {
  return useAdminQuery(() => ssAdminApi.cases({ pageSize: 10 }).then((r) => r.staff), []);
}

/** Photos from the camera or files from the device; kept in memory until saved. */
function FilePicker({ files, setFiles, label = "Photos & documents" }: { files: File[]; setFiles: (f: File[]) => void; label?: string }) {
  const cam = useRef<HTMLInputElement>(null);
  const pick = useRef<HTMLInputElement>(null);
  const add = (l: FileList | null) => setFiles([...files, ...Array.from(l ?? [])].slice(0, 8));
  return (
    <div className="fkss-files-pick">
      <span className="fksm-field">
        <span>{label}</span>
      </span>
      <div className="fksm-row">
        <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" onClick={() => cam.current?.click()}>
          <Camera size={15} aria-hidden="true" /> Take a photo
        </button>
        <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" onClick={() => pick.current?.click()}>
          <Paperclip size={15} aria-hidden="true" /> Upload files
        </button>
        <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={(e) => add(e.target.files)} />
        <input ref={pick} type="file" multiple accept="image/png,image/jpeg,image/gif,image/webp,application/pdf,video/mp4,video/webm,video/quicktime,text/plain" hidden onChange={(e) => add(e.target.files)} />
      </div>
      <small className="fksm-muted">Take photographs only with the customer's permission. Up to 8 files, 25 MB each; stored privately.</small>
      {files.length > 0 && (
        <ul className="fkss-mini">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`}>
              <span>{f.name}</span>
              <button type="button" className="fksm-icon-btn" aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}>
                <Trash2 size={14} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ContactFields({ f, set }: { f: F; set: (k: string, v: unknown) => void }) {
  return (
    <>
      <In label="First name">
        <input className="fksm-input" value={f.firstName ?? ""} onChange={(e) => set("firstName", e.target.value)} />
      </In>
      <In label="Last name">
        <input className="fksm-input" value={f.lastName ?? ""} onChange={(e) => set("lastName", e.target.value)} />
      </In>
      <In label="Email">
        <input className="fksm-input" type="email" value={f.email ?? ""} onChange={(e) => set("email", e.target.value)} />
      </In>
      <In label="Phone">
        <input className="fksm-input" type="tel" value={f.phone ?? ""} onChange={(e) => set("phone", e.target.value)} />
      </In>
      <In label="WhatsApp">
        <input className="fksm-input" type="tel" value={f.whatsapp ?? ""} onChange={(e) => set("whatsapp", e.target.value)} />
      </In>
      <In label="Preferred language">
        <select className="fksm-select" value={f.language ?? "en"} onChange={(e) => set("language", e.target.value)}>
          <option value="en">English</option>
          <option value="fr">Français</option>
          <option value="ht">Kreyòl ayisyen</option>
          <option value="es">Español</option>
        </select>
      </In>
      <In label="Customer type">
        <select className="fksm-select" value={f.customerType ?? "individual"} onChange={(e) => set("customerType", e.target.value)}>
          {CUSTOMER_TYPES.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </In>
      <In label="Business / organization name">
        <input className="fksm-input" value={f.entityName ?? f.name ?? ""} onChange={(e) => (set("entityName", e.target.value), set("name", e.target.value))} />
      </In>
      <In label="Representative">
        <input className="fksm-input" value={f.representative ?? ""} onChange={(e) => set("representative", e.target.value)} />
      </In>
      <In label="Position">
        <input className="fksm-input" value={f.position ?? ""} onChange={(e) => set("position", e.target.value)} />
      </In>
      <In label="Existing Fockis page">
        <input className="fksm-input" value={f.fockisPage ?? ""} onChange={(e) => set("fockisPage", e.target.value)} />
      </In>
      <In label="Website">
        <input className="fksm-input" value={f.website ?? ""} onChange={(e) => set("website", e.target.value)} />
      </In>
      <In label="Street address">
        <input className="fksm-input" value={f.street ?? ""} onChange={(e) => set("street", e.target.value)} />
      </In>
      <In label="City">
        <input className="fksm-input" value={f.city ?? ""} onChange={(e) => set("city", e.target.value)} />
      </In>
      <In label="State / region">
        <input className="fksm-input" value={f.region ?? ""} onChange={(e) => set("region", e.target.value)} />
      </In>
      <In label="Country">
        <input className="fksm-input" value={f.country ?? ""} onChange={(e) => set("country", e.target.value)} />
      </In>
    </>
  );
}

/* ================================================ new request / ticket */

export function SsNewCasePage() {
  const { kind = "service_request" } = useParams<{ kind: CaseKind }>();
  const navigate = useNavigate();
  const staff = useStaff();
  const [services, setServices] = useState<SsService[]>([]);
  const [customers, setCustomers] = useState<F[]>([]);
  const [f, setF] = useState<F>({ customerType: "individual", language: "en", source: "physical_visit", priority: "normal", serviceIds: [], platform: "other", category: "other", consent: false, visitDate: new Date().toISOString().slice(0, 10) });
  const [files, setFiles] = useState<File[]>([]);
  const [filesPrivate, setFilesPrivate] = useState(true);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [cq, setCq] = useState("");
  const set = (k: string, v: unknown) => setF((x) => ({ ...x, [k]: v }));
  useEffect(() => {
    ssApi.services().then(setServices).catch(() => undefined);
  }, []);
  useEffect(() => {
    if (cq.trim().length < 2) return setCustomers([]);
    const t = setTimeout(() => ssAdminApi.customers({ q: cq.trim() }).then((r) => setCustomers(r.items)).catch(() => undefined), 300);
    return () => clearTimeout(t);
  }, [cq]);

  async function pickCustomer(id: string) {
    const c = await ssAdminApi.customer(id);
    setF((x) => ({ ...x, customerId: id, ...c.contact, ...c.entity, entityName: c.entity?.name, consent: Boolean(c.consent?.contact) }));
    setCustomers([]);
    setCq("");
  }

  async function save(status: "draft" | "submit") {
    setBusy(true);
    setErr("");
    try {
      const body = { ...f, subject: f.title, status: status === "draft" ? "draft" : undefined, filesPrivate, followUpAt: f.followUpAt ? new Date(f.followUpAt).toISOString() : null };
      const r = await ssAdminApi.create(kind as CaseKind, body, files);
      navigate(`${BASE}/cases/${r.id}`);
    } catch (e) {
      setErr(errText(e, "The request could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  const isTicket = kind === "ticket";
  return (
    <Card title={isTicket ? "New Fockis support ticket (on behalf of a customer)" : "New service request — register customer information"}>
      <p className="fksm-muted">
        Collect everything during the visit or call. Saving does not create a Fockis account, a business or an organization. A confirmation email is sent only when the request is submitted and the customer agreed to be contacted.
      </p>
      {err && <p className="fksm-notice fksm-notice--error">{err}</p>}
      <div className="fkss-form">
        <In label="Existing customer record (optional)" wide>
          <input className="fksm-input" placeholder="Search by name, phone, email, organization" value={cq} onChange={(e) => setCq(e.target.value)} />
          {f.customerId && <small className="fksm-muted">Linked to a customer record.</small>}
          {customers.length > 0 && (
            <ul className="fkss-mini">
              {customers.map((c) => (
                <li key={c.id}>
                  <button type="button" onClick={() => void pickCustomer(c.id)}>
                    <b>{c.name || c.organization}</b> <span>{[c.organization, c.phone, c.email].filter(Boolean).join(" · ")}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </In>
        <ContactFields f={f} set={set} />
        {isTicket ? (
          <>
            <In label="Where is the problem?">
              <select className="fksm-select" value={f.platform} onChange={(e) => set("platform", e.target.value)}>
                {PLATFORMS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </In>
            <In label="Issue category">
              <select className="fksm-select" value={f.category} onChange={(e) => set("category", e.target.value)}>
                {CATEGORIES.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </In>
            <In label="Affected page address">
              <input className="fksm-input" value={f.pageUrl ?? ""} onChange={(e) => set("pageUrl", e.target.value)} />
            </In>
            <In label="Steps to reproduce">
              <textarea className="fksm-input" rows={2} value={f.steps ?? ""} onChange={(e) => set("steps", e.target.value)} />
            </In>
          </>
        ) : (
          <div className="fkss-wide">
            <span className="fksm-field">
              <span>Requested services</span>
            </span>
            <div className="fkss-chips">
              {services.map((s) => (
                <label key={s.id} className={(f.serviceIds ?? []).includes(s.id) ? "is-on" : ""}>
                  <input type="checkbox" checked={(f.serviceIds ?? []).includes(s.id)} onChange={(e) => set("serviceIds", e.target.checked ? [...f.serviceIds, s.id] : f.serviceIds.filter((x: string) => x !== s.id))} /> {s.name}
                </label>
              ))}
            </div>
          </div>
        )}
        <In label={isTicket ? "Subject" : "Request title"} wide>
          <input className="fksm-input" value={f.title ?? ""} onChange={(e) => set("title", e.target.value)} />
        </In>
        <In label={isTicket ? "Problem description" : "What the customer needs Fockis to do"} wide>
          <textarea className="fksm-input" rows={4} value={f.description ?? ""} onChange={(e) => set("description", e.target.value)} />
        </In>
        {!isTicket && (
          <>
            <In label="Existing problems">
              <textarea className="fksm-input" rows={2} value={f.problems ?? ""} onChange={(e) => set("problems", e.target.value)} />
            </In>
            <In label="Additional requirements">
              <textarea className="fksm-input" rows={2} value={f.requirements ?? ""} onChange={(e) => set("requirements", e.target.value)} />
            </In>
          </>
        )}
        <In label="Request source">
          <select className="fksm-select" value={f.source} onChange={(e) => set("source", e.target.value)}>
            {SOURCES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </In>
        <In label="Information collected on">
          <input className="fksm-input" type="date" value={f.visitDate ?? ""} onChange={(e) => set("visitDate", e.target.value)} />
        </In>
        <In label="Visit location">
          <input className="fksm-input" value={f.visitLocation ?? ""} onChange={(e) => set("visitLocation", e.target.value)} />
        </In>
        <In label="Assigned representative">
          <select className="fksm-select" value={f.assignedTo ?? ""} onChange={(e) => set("assignedTo", e.target.value)}>
            <option value="">Unassigned</option>
            {(staff.data ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </In>
        <In label="Internal priority">
          <select className="fksm-select" value={f.priority} onChange={(e) => set("priority", e.target.value)}>
            {["low", "normal", "high", "urgent"].map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </In>
        <In label="Follow-up">
          <input className="fksm-input" type="datetime-local" value={f.followUpAt ?? ""} onChange={(e) => set("followUpAt", e.target.value)} />
        </In>
        <In label="Private notes (staff only)" wide>
          <textarea className="fksm-input" rows={2} value={f.privateNote ?? ""} onChange={(e) => set("privateNote", e.target.value)} />
        </In>
        <div className="fkss-wide">
          <FilePicker files={files} setFiles={setFiles} />
          <label className="fksm-check">
            <input type="checkbox" checked={!filesPrivate} onChange={(e) => setFilesPrivate(!e.target.checked)} /> The customer may see these files on their tracking page
          </label>
        </div>
        <label className="fksm-check fkss-wide">
          <input type="checkbox" checked={Boolean(f.consent)} onChange={(e) => set("consent", e.target.checked)} /> The customer agreed to be contacted by Fockis about this request (recorded with the date)
        </label>
      </div>
      <div className="fksm-row fkss-actions">
        <button type="button" className="fksm-btn fksm-btn--secondary" disabled={busy} onClick={() => void save("draft")}>
          <Save size={15} aria-hidden="true" /> Save as draft
        </button>
        <button type="button" className="fksm-btn fksm-btn--primary" disabled={busy} onClick={() => void save("submit")}>
          <Send size={15} aria-hidden="true" /> {isTicket ? "Create ticket" : "Submit request on behalf of the customer"}
        </button>
        <Link to={`${BASE}/cases`} className="fksm-btn fksm-btn--secondary">
          Cancel
        </Link>
      </div>
    </Card>
  );
}

/* ============================================================ customers */

export function SsCustomersPage() {
  const navigate = useNavigate();
  const { perms } = useSsAdmin();
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const list = useAdminQuery(() => ssAdminApi.customers({ q: term }), [term]);
  return (
    <Card
      title="Customer records & field visits"
      action={
        perms.customers && (
          <Link to={`${BASE}/customers/new`} className="fksm-btn fksm-btn--primary fksm-btn--sm">
            Register customer information
          </Link>
        )
      }
    >
      <p className="fksm-muted">Private directory for the Fockis team only. It is never public.</p>
      <div className="fksm-filters">
        <input className="fksm-input fksm-search" placeholder="Name, phone, email, organization" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && setTerm(q)} aria-label="Search" />
      </div>
      {list.loading && !list.data ? (
        <SmLoading />
      ) : list.error ? (
        <SmError message={list.error} onRetry={list.refetch} />
      ) : !list.data?.items.length ? (
        <SmEmpty icon={<Users size={24} />} title="No customer record" text="Register customer information during a visit or a call." />
      ) : (
        <div className="fksm-table-wrap">
          <table className="fksm-table fksm-table--cards">
            <thead>
              <tr>
                <th>Customer</th>
                <th>Organization</th>
                <th>Contact</th>
                <th>Country</th>
                <th>Representative</th>
                <th>Visits</th>
                <th>Follow-up</th>
                <th>Updated</th>
              </tr>
            </thead>
            <tbody>
              {list.data.items.map((c) => (
                <tr key={c.id} className="is-clickable" onClick={() => navigate(`${BASE}/customers/${c.id}`)}>
                  <td>
                    <strong>{c.name || "—"}</strong>
                  </td>
                  <td>
                    {c.organization} <span className="fksm-muted">{c.customerType}</span>
                  </td>
                  <td>{[c.phone, c.email].filter(Boolean).join(" · ")}</td>
                  <td>{c.country}</td>
                  <td>{c.representative || "—"}</td>
                  <td>{c.visits}</td>
                  <td className="fksm-date">{c.followUpAt ? formatDateTime(c.followUpAt) : "—"}</td>
                  <td className="fksm-date">{formatDateTime(c.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export function SsCustomerPage() {
  const { id = "new" } = useParams<{ id: string }>();
  const isNew = id === "new";
  const navigate = useNavigate();
  const { perms } = useSsAdmin();
  const staff = useStaff();
  const rec = useAdminQuery(() => (isNew ? Promise.resolve(null) : ssAdminApi.customer(id)), [id]);
  const [services, setServices] = useState<SsService[]>([]);
  const [f, setF] = useState<F>({ customerType: "individual", language: "en", source: "physical_visit", serviceIds: [], consent: false, visitDate: new Date().toISOString().slice(0, 10) });
  const [files, setFiles] = useState<File[]>([]);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [dup, setDup] = useState("");
  const set = (k: string, v: unknown) => setF((x) => ({ ...x, [k]: v }));
  useEffect(() => {
    ssApi.services().then(setServices).catch(() => undefined);
  }, []);
  useEffect(() => {
    const c = rec.data;
    if (!c) return;
    setF({ ...c.contact, ...c.entity, entityName: c.entity?.name, needs: c.needs, source: c.source, representativeId: c.representativeId ?? "", followUpAt: c.followUpAt ? new Date(c.followUpAt).toISOString().slice(0, 16) : "", serviceIds: c.serviceIds, consent: Boolean(c.consent?.contact), social: (c.entity?.social ?? []).join(" ") });
  }, [rec.data]);

  async function save() {
    setBusy(true);
    setErr("");
    setMsg("");
    try {
      const r = await ssAdminApi.saveCustomer(isNew ? null : id, { ...f, followUpAt: f.followUpAt ? new Date(f.followUpAt).toISOString() : null }, files);
      setFiles([]);
      setF((x) => ({ ...x, visitSummary: "", visitLocation: "", privateNote: "" }));
      setMsg("Saved.");
      if (isNew) navigate(`${BASE}/customers/${r.id}`, { replace: true });
      else rec.setData(r);
    } catch (e) {
      setErr(errText(e, "The customer record could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  if (!isNew && rec.loading && !rec.data) return <SmLoading />;
  if (rec.error) return <SmError message={rec.error} onRetry={rec.refetch} />;
  const c = rec.data;
  const canEdit = perms.customers;
  return (
    <>
      <Link to={`${BASE}/customers`} className="fksm-back">
        ← Customer records
      </Link>
      <Card title={isNew ? "Register customer information" : `${[f.firstName, f.lastName].filter(Boolean).join(" ") || f.entityName || "Customer"}`}>
        {err && <p className="fksm-notice fksm-notice--error">{err}</p>}
        {msg && <p className="fksm-notice fksm-notice--ok">{msg}</p>}
        <fieldset className="fkss-form" disabled={!canEdit}>
          <ContactFields f={f} set={set} />
          <In label="What the customer needs" wide>
            <textarea className="fksm-input" rows={3} value={f.needs ?? ""} onChange={(e) => set("needs", e.target.value)} />
          </In>
          <div className="fkss-wide">
            <span className="fksm-field">
              <span>Services of interest</span>
            </span>
            <div className="fkss-chips">
              {services.map((s) => (
                <label key={s.id} className={(f.serviceIds ?? []).includes(s.id) ? "is-on" : ""}>
                  <input type="checkbox" checked={(f.serviceIds ?? []).includes(s.id)} onChange={(e) => set("serviceIds", e.target.checked ? [...(f.serviceIds ?? []), s.id] : (f.serviceIds ?? []).filter((x: string) => x !== s.id))} /> {s.name}
                </label>
              ))}
            </div>
          </div>
          <In label="Source">
            <select className="fksm-select" value={f.source} onChange={(e) => set("source", e.target.value)}>
              {SOURCES.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </In>
          <In label="Assigned representative">
            <select className="fksm-select" value={f.representativeId ?? ""} onChange={(e) => set("representativeId", e.target.value)}>
              <option value="">None</option>
              {(staff.data ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </In>
          <In label="Next follow-up">
            <input className="fksm-input" type="datetime-local" value={f.followUpAt ?? ""} onChange={(e) => set("followUpAt", e.target.value)} />
          </In>
          <In label="Link an existing Fockis account (user id, optional)">
            <input className="fksm-input" value={f.linkedUserId ?? (c?.linkedUser?.id ?? "")} onChange={(e) => set("linkedUserId", e.target.value)} />
          </In>
          <h3 className="fkss-h3 fkss-wide">{isNew ? "Visit" : "Record a new visit"}</h3>
          <In label="Date">
            <input className="fksm-input" type="date" value={f.visitDate ?? ""} onChange={(e) => set("visitDate", e.target.value)} />
          </In>
          <In label="Location">
            <input className="fksm-input" value={f.visitLocation ?? ""} onChange={(e) => set("visitLocation", e.target.value)} />
          </In>
          <In label="Visit summary" wide>
            <textarea className="fksm-input" rows={2} value={f.visitSummary ?? ""} onChange={(e) => set("visitSummary", e.target.value)} />
          </In>
          {perms.notes && (
            <In label="Private note (staff only)" wide>
              <textarea className="fksm-input" rows={2} value={f.privateNote ?? ""} onChange={(e) => set("privateNote", e.target.value)} />
            </In>
          )}
          <div className="fkss-wide">
            <FilePicker files={files} setFiles={setFiles} />
          </div>
          <label className="fksm-check fkss-wide">
            <input type="checkbox" checked={Boolean(f.consent)} onChange={(e) => set("consent", e.target.checked)} /> The customer agreed to be contacted by Fockis
          </label>
        </fieldset>
        {canEdit && (
          <div className="fksm-row fkss-actions">
            <button type="button" className="fksm-btn fksm-btn--primary" disabled={busy} onClick={() => void save()}>
              <Save size={15} aria-hidden="true" /> Save customer information
            </button>
            {!isNew && perms.manage && (
              <Link to={`${BASE}/new/service_request`} className="fksm-btn fksm-btn--secondary">
                New service request
              </Link>
            )}
          </div>
        )}
      </Card>
      {c && (
        <>
          <Card title="Requests & tickets">
            {c.cases.length ? <CasesTable rows={c.cases} onOpen={(cid) => navigate(`${BASE}/cases/${cid}`)} /> : <p className="fksm-muted">No request linked yet.</p>}
          </Card>
          <div className="fkss-two">
            <Card title="Visit history">
              {c.visits.length ? (
                <ol className="fksm-timeline">
                  {[...c.visits].reverse().map((v: F) => (
                    <li key={v.id}>
                      <b>
                        {v.date || formatDateTime(v.at)} {v.location && `· ${v.location}`}
                      </b>
                      <p>{v.summary}</p>
                      <span className="fksm-muted">{v.by}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="fksm-muted">No visit recorded.</p>
              )}
            </Card>
            <Card title="Documents & photos">
              {c.files.length ? (
                <ul className="fkss-files">
                  {c.files.map((fl: F) => (
                    <li key={fl.key}>
                      <button
                        type="button"
                        onClick={async () => {
                          const r = await ssAdminApi.customerFile(id, fl.key);
                          window.open(r.url, "_blank", "noopener,noreferrer");
                        }}
                      >
                        <Paperclip size={14} aria-hidden="true" /> {fl.name}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="fksm-muted">No file.</p>
              )}
            </Card>
            {c.notes && (
              <Card title="Private notes">
                <ul className="fksm-notes">
                  {c.notes.map((n: F) => (
                    <li key={n.id}>
                      <p>{n.body}</p>
                      <span className="fksm-muted">
                        {n.author} · {formatDateTime(n.createdAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
            {perms.customers && (
              <Card title="Merge a verified duplicate">
                <p className="fksm-muted">Moves the duplicate's visits, files, notes and requests here. The duplicate is kept but hidden.</p>
                <div className="fksm-row">
                  <input className="fksm-input" placeholder="Duplicate record id" value={dup} onChange={(e) => setDup(e.target.value.trim())} />
                  <button
                    type="button"
                    className="fksm-btn fksm-btn--secondary fksm-btn--sm"
                    disabled={!dup}
                    onClick={async () => {
                      if (!window.confirm("Merge this duplicate into the current record?")) return;
                      try {
                        rec.setData(await ssAdminApi.mergeCustomer(id, dup));
                        setDup("");
                        setMsg("Merged.");
                      } catch (e) {
                        setErr(errText(e, "Merge failed."));
                      }
                    }}
                  >
                    Merge
                  </button>
                </div>
              </Card>
            )}
          </div>
        </>
      )}
    </>
  );
}
