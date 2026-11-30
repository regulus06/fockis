/**
 * Admin Center → New Service Request (/admin/services-support/requests/new)
 * and New Support Ticket (/admin/services-support/tickets/new).
 *
 * Four steps with a horizontal progress indicator, drafts (manual and
 * automatic), file uploads with progress and previews, customer / account
 * search, assignment with real workload, and a review step. Every field is
 * sent to the API, which validates and authorizes again. Nothing here creates
 * a Fockis account, a page or an entity.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Briefcase,
  Building2,
  Camera,
  Check,
  ChevronRight,
  FileText,
  Headset,
  Image as ImageIcon,
  Paperclip,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  UserRound,
  Users,
  Video,
  X,
} from "lucide-react";

import { SmError, SmLoading, formatDateTime, timeAgo } from "../support/components/SmParts";
import { ReauthDialog } from "../security/components/SecurityControls";
import { needsReauth, reauthHeaders } from "../security/securityAdminApi";
import { errText, ssDeskApi, type AccountHit, type Cfg, type CustomerHit, type DeskKind, type DeskOptions, type DraftOut, type StaffMember } from "../../services-support/ssApi";
import { BASE, useSsAdmin } from "./SsAdmin";

/* ================================================================ files */

const OK_TYPES: Record<string, string> = {
  "image/png": "image",
  "image/jpeg": "image",
  "image/gif": "image",
  "image/webp": "image",
  "video/mp4": "video",
  "video/webm": "video",
  "video/quicktime": "video",
  "application/pdf": "pdf",
  "text/plain": "text",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "word",
  "application/msword": "word",
};
const MAX_BYTES = 25 * 1024 * 1024;
const MAX_FILES = 8;
const size = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

interface Pending {
  id: string;
  file: File;
  url: string | null;
}

function Files({
  pending,
  setPending,
  saved,
  setSaved,
  progress,
  visible,
  setVisible,
  hint,
}: {
  pending: Pending[];
  setPending: (p: Pending[]) => void;
  saved: DraftOut["files"];
  setSaved: (f: DraftOut["files"]) => void;
  progress: number | null;
  visible: boolean;
  setVisible: (v: boolean) => void;
  hint: string;
}) {
  const pick = useRef<HTMLInputElement>(null);
  const cam = useRef<HTMLInputElement>(null);
  const [err, setErr] = useState("");
  const [over, setOver] = useState(false);
  const add = (list: FileList | File[] | null) => {
    const files = Array.from(list ?? []);
    const bad = files.find((f) => !OK_TYPES[f.type]);
    const big = files.find((f) => f.size > MAX_BYTES);
    if (bad) setErr(`${bad.name}: this type is not accepted. Use images, videos, PDF, Word or text files.`);
    else if (big) setErr(`${big.name} is larger than 25 MB.`);
    else setErr("");
    const ok = files.filter((f) => OK_TYPES[f.type] && f.size <= MAX_BYTES);
    const room = MAX_FILES - saved.length - pending.length;
    if (ok.length > room) setErr(`Up to ${MAX_FILES} files per request.`);
    setPending([...pending, ...ok.slice(0, Math.max(0, room)).map((file) => ({ id: `${file.name}-${file.size}-${Math.random()}`, file, url: file.type.startsWith("image/") ? URL.createObjectURL(file) : null }))]);
  };
  useEffect(() => () => pending.forEach((p) => p.url && URL.revokeObjectURL(p.url)), []); // eslint-disable-line react-hooks/exhaustive-deps
  const icon = (t: string) => (t.startsWith("image/") ? <ImageIcon size={18} /> : t.startsWith("video/") ? <Video size={18} /> : <FileText size={18} />);
  return (
    <div className="fkss-wz-files">
      <div
        className={`fkss-wz-drop${over ? " is-over" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          add(e.dataTransfer.files);
        }}
      >
        <Paperclip size={22} aria-hidden="true" />
        <p>
          <b>Drag files here</b> or choose them. {hint}
        </p>
        <small>Images, videos, PDF, Word and text files · up to 25 MB each · {MAX_FILES} files</small>
        <div className="fksm-row">
          <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" onClick={() => pick.current?.click()}>
            <Paperclip size={15} aria-hidden="true" /> Choose files
          </button>
          <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" onClick={() => cam.current?.click()}>
            <Camera size={15} aria-hidden="true" /> Take a photo
          </button>
        </div>
        <input ref={pick} type="file" multiple hidden accept={Object.keys(OK_TYPES).join(",")} onChange={(e) => (add(e.target.files), (e.target.value = ""))} />
        <input ref={cam} type="file" hidden accept="image/*" capture="environment" onChange={(e) => (add(e.target.files), (e.target.value = ""))} />
      </div>
      {err && <p className="fksm-notice fksm-notice--error">{err}</p>}
      {(saved.length > 0 || pending.length > 0) && (
        <ul className="fkss-wz-filelist">
          {saved.map((f) => (
            <li key={f.key}>
              {icon(f.mimeType)}
              <span>
                <b>{f.name}</b>
                <small>
                  {size(f.size)} · saved{f.visibleToCustomer ? "" : " · staff only"}
                </small>
              </span>
              <button type="button" className="fksm-icon-btn" aria-label={`Remove ${f.name}`} onClick={() => setSaved(saved.filter((x) => x.key !== f.key))}>
                <Trash2 size={15} />
              </button>
            </li>
          ))}
          {pending.map((p) => (
            <li key={p.id}>
              {p.url ? <img src={p.url} alt="" /> : icon(p.file.type)}
              <span>
                <b>{p.file.name}</b>
                <small>
                  {size(p.file.size)} · {progress === null ? "ready to upload" : `uploading ${progress}%`}
                </small>
                {progress !== null && (
                  <span className="fkss-wz-bar" aria-hidden="true">
                    <i style={{ width: `${progress}%` }} />
                  </span>
                )}
              </span>
              <button type="button" className="fksm-icon-btn" aria-label={`Remove ${p.file.name}`} onClick={() => (p.url && URL.revokeObjectURL(p.url), setPending(pending.filter((x) => x.id !== p.id)))}>
                <X size={15} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <label className="fksm-check">
        <input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} /> The customer may see these files when tracking the request
      </label>
    </div>
  );
}

/* ============================================================ small parts */

function F({ label, req, children, wide, hint }: { label: string; req?: boolean; children: React.ReactNode; wide?: boolean; hint?: string }) {
  return (
    <label className={`fksm-field${wide ? " fkss-wide" : ""}`}>
      <span>
        {label}
        {req && <em className="fkss-req"> *</em>}
      </span>
      {children}
      {hint && <small className="fksm-muted">{hint}</small>}
    </label>
  );
}
type Setter = (patch: Cfg) => void;
const inp = (f: Cfg, set: Setter, k: string, max = 200, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
  <input className="fksm-input" maxLength={max} value={f[k] ?? ""} onChange={(e) => set({ [k]: e.target.value })} {...extra} />
);
const area = (f: Cfg, set: Setter, k: string, max = 3000, rows = 3, ph = "") => <textarea className="fksm-input" rows={rows} maxLength={max} placeholder={ph} value={f[k] ?? ""} onChange={(e) => set({ [k]: e.target.value })} />;
const sel = (f: Cfg, set: Setter, k: string, opts: { id: string; label: string }[], empty?: string) => (
  <select className="fksm-select" value={f[k] ?? ""} onChange={(e) => set({ [k]: e.target.value })}>
    {empty !== undefined && <option value="">{empty}</option>}
    {opts.map((o) => (
      <option key={o.id} value={o.id}>
        {o.label}
      </option>
    ))}
  </select>
);

function Priority({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="fkss-wz-seg" role="radiogroup" aria-label="Priority">
      {["low", "normal", "high", "urgent"].map((p) => (
        <button key={p} type="button" role="radio" aria-checked={value === p} className={`${value === p ? "is-on" : ""} fkss-wz-seg--${p}`} onClick={() => onChange(p)}>
          {p[0].toUpperCase() + p.slice(1)}
        </button>
      ))}
    </div>
  );
}

function Avatar({ name, photo, online }: { name: string; photo?: string | null; online?: boolean }) {
  return (
    <span className="fkss-av">
      {photo ? <img src={photo} alt="" /> : <span>{name.split(/\s+/).map((x) => x[0]).slice(0, 2).join("").toUpperCase()}</span>}
      {online !== undefined && <i className={online ? "is-on" : ""} aria-label={online ? "Online" : "Offline"} />}
    </span>
  );
}

function StaffPicker({ staff, value, onChange, label }: { staff: StaffMember[]; value: string; onChange: (id: string) => void; label: string }) {
  return (
    <div className="fkss-wz-staff" role="radiogroup" aria-label={label}>
      {staff.map((s) => (
        <button key={s.id} type="button" role="radio" aria-checked={value === s.id} className={value === s.id ? "is-on" : ""} onClick={() => onChange(s.id)}>
          <Avatar name={s.name} photo={s.photo} online={s.online} />
          <span>
            <b>{s.name}</b>
            <small>
              {s.online ? "Online" : s.lastSeen ? `Seen ${timeAgo(s.lastSeen)}` : "Offline"} · {s.active} active
              {s.superAdmin ? " · Super Admin" : ""}
            </small>
          </span>
        </button>
      ))}
      {!staff.length && <p className="fksm-muted">No support team member found.</p>}
    </div>
  );
}

/** Customer-record search (name, email, phone, Fockis ID, record reference, business). */
function CustomerSearch({ onPick }: { onPick: (c: CustomerHit) => void }) {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<CustomerHit[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    if (q.trim().length < 2) return setItems(null);
    const t = setTimeout(() => {
      ssDeskApi
        .customers(q.trim())
        .then((r) => (setItems(r), setErr("")))
        .catch((e) => setErr(errText(e, "Search failed.")));
    }, 300);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <div className="fkss-wz-search">
      <div className="fkss-wz-searchbox">
        <Search size={16} aria-hidden="true" />
        <input className="fksm-input" placeholder="Name, email, telephone, Fockis ID, record reference, business or organization" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {err && <p className="fksm-notice fksm-notice--error">{err}</p>}
      {items && (
        <ul className="fkss-wz-hits">
          {items.map((c) => (
            <li key={c.id}>
              <button type="button" onClick={() => onPick(c)}>
                <Avatar name={c.name} />
                <span>
                  <b>{c.name}</b>
                  <small>{[c.reference, c.organization, c.email, c.phone].filter(Boolean).join(" · ")}</small>
                </span>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
          {!items.length && <li className="fksm-muted">No customer record matches.</li>}
        </ul>
      )}
    </div>
  );
}

/** Authorized Fockis account / entity search. Selecting grants nothing. */
function AccountSearch({ type, onPick, placeholder }: { type: string; onPick: (a: AccountHit) => void; placeholder: string }) {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<AccountHit[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    if (q.trim().length < 2) return setItems(null);
    const t = setTimeout(() => {
      ssDeskApi
        .accounts(q.trim(), type)
        .then((r) => (setItems(r), setErr("")))
        .catch((e) => setErr(errText(e, "Search failed.")));
    }, 350);
    return () => clearTimeout(t);
  }, [q, type]);
  return (
    <div className="fkss-wz-search">
      <div className="fkss-wz-searchbox">
        <Search size={16} aria-hidden="true" />
        <input className="fksm-input" placeholder={placeholder} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {err && <p className="fksm-notice fksm-notice--error">{err}</p>}
      {items && (
        <ul className="fkss-wz-hits">
          {items.map((a) => (
            <li key={`${a.refType}-${a.id}`}>
              <button type="button" onClick={() => onPick(a)}>
                <Avatar name={a.name} photo={a.photo} />
                <span>
                  <b>{a.name}</b>
                  <small>{[a.type, a.ref, a.email, a.status !== "active" ? a.status : ""].filter(Boolean).join(" · ")}</small>
                </span>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
          {!items.length && <li className="fksm-muted">No account matches.</li>}
        </ul>
      )}
    </div>
  );
}

function Picked({ title, lines, photo, onClear }: { title: string; lines: string[]; photo?: string | null; onClear: () => void }) {
  return (
    <div className="fkss-wz-picked">
      <Avatar name={title} photo={photo} />
      <span>
        <b>{title}</b>
        {lines.filter(Boolean).map((l) => (
          <small key={l}>{l}</small>
        ))}
      </span>
      <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" onClick={onClear}>
        Change
      </button>
    </div>
  );
}

const BUSINESS_TYPES = new Set(["business", "church", "organization", "school", "academy", "nonprofit", "seller", "employer"]);

function ContactFields({ f, set, o, entity }: { f: Cfg; set: Setter; o: DeskOptions; entity: boolean }) {
  return (
    <div className="fkss-form">
      <F label="First name" req>
        {inp(f, set, "firstName", 80, { autoComplete: "off" })}
      </F>
      <F label="Last name">{inp(f, set, "lastName", 80, { autoComplete: "off" })}</F>
      <F label="Email address" hint="Needed for the confirmation email and secure tracking.">
        {inp(f, set, "email", 200, { type: "email", autoComplete: "off" })}
      </F>
      <F label="Telephone number">{inp(f, set, "phone", 40, { type: "tel" })}</F>
      <F label="WhatsApp number (optional)">{inp(f, set, "whatsapp", 40, { type: "tel" })}</F>
      <F label="Preferred language">{sel(f, set, "language", o.languages)}</F>
      <F label="Preferred contact method">{sel(f, set, "contactMethod", o.contactMethods)}</F>
      <F label="Preferred contact time">{inp(f, set, "contactTime", 80, { placeholder: "e.g. Weekdays after 3 PM" })}</F>
      <F label="Customer type" req>
        {sel(f, set, "customerType", o.customerTypes)}
      </F>
      {entity && BUSINESS_TYPES.has(f.customerType) && (
        <>
          <F label="Business or organization name" req>
            {inp(f, set, "name", 160)}
          </F>
          <F label="Representative name">{inp(f, set, "representative", 120)}</F>
          <F label="Representative position">{inp(f, set, "position", 80)}</F>
          <F label="Category">{inp(f, set, "category", 80, { placeholder: "e.g. Restaurant, Baptist church" })}</F>
          <F label="Existing Fockis page URL">{inp(f, set, "fockisPage", 300, { placeholder: "https://fockis.com/…" })}</F>
          <F label="Existing website URL">{inp(f, set, "website", 300, { placeholder: "https://…" })}</F>
          <F label="Social media links" wide hint="Separate links with spaces or commas.">
            {inp(f, set, "social", 600)}
          </F>
          <F label="Street address">{inp(f, set, "street", 200)}</F>
          <F label="City">{inp(f, set, "city", 100)}</F>
          <F label="State or region">{inp(f, set, "region", 100)}</F>
          <F label="Postal code">{inp(f, set, "postalCode", 20)}</F>
          <F label="Country">{inp(f, set, "country", 80)}</F>
        </>
      )}
    </div>
  );
}

/* ================================================================ wizard */

const SR_STEPS = ["Request Details", "Customer Information", "Requirements & Assignment", "Review & Submit"];
const TK_STEPS = ["Issue Details", "Affected Account", "Attachments & Assignment", "Review & Submit"];

const blank = (kind: DeskKind, tz: string): Cfg => ({
  serviceIds: [],
  customService: "",
  title: "",
  description: "",
  objectives: "",
  priority: "normal",
  expectedDate: "",
  budget: "",
  currency: "USD",
  source: "admin_registration",
  customerMode: kind === "ticket" ? "account" : "new",
  customerId: null,
  customerName: "",
  requesterUserId: null,
  registerCustomer: true,
  firstName: "",
  lastName: "",
  email: "",
  phone: "",
  whatsapp: "",
  language: "en",
  contactMethod: "email",
  contactTime: "",
  customerType: "individual",
  name: "",
  representative: "",
  position: "",
  category: kind === "ticket" ? "" : "",
  fockisPage: "",
  website: "",
  social: "",
  street: "",
  city: "",
  region: "",
  postalCode: "",
  country: "",
  consent: false,
  requirements: "",
  details: { features: "", design: "", colors: "", existingWebsite: "", existingPage: "", instructions: "", deliveryDate: "" },
  privateNote: "",
  assignMode: "unassigned",
  assignedTo: "",
  department: "",
  followUpDate: "",
  followUpTime: "09:00",
  followUpTimeZone: tz,
  followUpMethod: "phone",
  followUpResponsibleId: "",
  followUpReminder: true,
  consultationRequired: false,
  notify: { email: true, inApp: true, assignee: true, team: true, superAdmin: false, display: true },
  // ticket
  subject: "",
  module: "",
  affectedPage: "",
  pageUrl: "",
  startedOn: "",
  steps: "",
  expected: "",
  actual: "",
  errorMessage: "",
  impact: "none",
  frequency: "unknown",
  device: "desktop",
  os: "",
  browser: "",
  appVersion: "",
  accountType: "personal",
  affected: null as AccountHit | null,
  affectedResource: "",
  internal: false,
  technical: { observations: "", troubleshooting: "", investigation: "" },
  specialistRequested: false,
  access: null as Cfg | null,
});

/** Draft from the API → form state. */
function fromDraft(d: DraftOut, base: Cfg): Cfg {
  const x = d.data;
  const fu = x.followUpAt ? new Date(x.followUpAt) : null;
  return {
    ...base,
    ...x.contact,
    ...x.entity,
    social: (x.entity?.social ?? []).join(" "),
    serviceIds: x.serviceIds ?? [],
    customService: x.customService ?? "",
    title: x.title ?? "",
    subject: x.title ?? "",
    description: x.description ?? "",
    objectives: x.objectives ?? "",
    requirements: x.requirements ?? "",
    expectedDate: x.expectedDate ?? "",
    budget: x.budget ?? "",
    currency: x.currency ?? "USD",
    priority: x.priority ?? "normal",
    source: x.source ?? "admin_registration",
    details: { ...base.details, ...(x.details ?? {}) },
    consent: x.consent,
    customerId: x.customerId,
    customerName: x.customerName,
    customerMode: x.customerId ? "existing" : x.requesterUserId ? "account" : base.customerMode,
    requesterUserId: x.requesterUserId,
    registerCustomer: !x.customerId,
    assignMode: x.assignMode ?? "unassigned",
    assignedTo: x.assignedTo ?? "",
    department: x.department ?? "",
    specialistRequested: x.specialistRequested,
    followUpDate: fu ? fu.toISOString().slice(0, 10) : "",
    followUpTime: fu ? fu.toISOString().slice(11, 16) : "09:00",
    followUpTimeZone: x.followUp?.timeZone || base.followUpTimeZone,
    followUpMethod: x.followUp?.method || "phone",
    followUpResponsibleId: x.followUp?.responsibleId ?? "",
    followUpReminder: x.followUp?.reminder !== false,
    consultationRequired: Boolean(x.followUp?.consultationRequired),
    notify: { ...base.notify, ...(x.notify ?? {}) },
    category: d.kind === "ticket" ? x.ticket?.category ?? "" : x.entity?.category ?? "",
    module: x.ticket?.module ?? "",
    affectedPage: x.ticket?.affectedPage ?? "",
    pageUrl: x.ticket?.pageUrl ?? "",
    startedOn: x.ticket?.startedOn ?? "",
    steps: x.ticket?.steps ?? "",
    expected: x.ticket?.expected ?? "",
    actual: x.ticket?.actual ?? "",
    errorMessage: x.ticket?.errorMessage ?? "",
    impact: x.ticket?.impact || "none",
    frequency: x.ticket?.frequency || "unknown",
    device: x.ticket?.device || "desktop",
    os: x.ticket?.os ?? "",
    browser: x.ticket?.browser ?? "",
    appVersion: x.ticket?.appVersion ?? "",
    accountType: x.affectedAccount?.type || base.accountType,
    affected: x.affectedAccount?.refId ? { refType: x.affectedAccount.refType, id: x.affectedAccount.refId, name: x.affectedAccount.name, ref: x.affectedAccount.ref, type: x.affectedAccount.type, photo: null, status: "", contact: null } : null,
    affectedResource: x.affectedAccount?.resource ?? "",
    internal: x.internal,
    technical: { ...base.technical, ...(x.technical ?? {}) },
    privateNote: x.privateNote ?? "",
  };
}

/** Form state → API body (the API validates every field). */
function toBody(kind: DeskKind, f: Cfg, step: number): Cfg {
  const common = {
    priority: f.priority,
    source: f.source,
    firstName: f.firstName,
    lastName: f.lastName,
    email: f.email,
    phone: f.phone,
    whatsapp: f.whatsapp,
    language: f.language,
    contactMethod: f.contactMethod,
    contactTime: f.contactTime,
    customerType: f.customerType,
    name: f.name,
    representative: f.representative,
    position: f.position,
    fockisPage: f.fockisPage,
    website: f.website,
    social: f.social,
    street: f.street,
    city: f.city,
    region: f.region,
    postalCode: f.postalCode,
    country: f.country,
    consent: f.consent,
    customerId: f.customerMode === "existing" ? f.customerId : null,
    requesterUserId: f.requesterUserId,
    registerCustomer: f.customerMode === "new" && f.registerCustomer,
    privateNote: f.privateNote,
    assignMode: f.assignMode,
    assignedTo: f.assignedTo || null,
    department: f.department,
    followUpDate: f.followUpDate,
    followUpTime: f.followUpTime,
    followUpTimeZone: f.followUpTimeZone,
    followUpMethod: f.followUpMethod,
    followUpResponsibleId: f.followUpResponsibleId || null,
    followUpReminder: f.followUpReminder,
    consultationRequired: f.consultationRequired,
    notify: f.notify,
    draftStep: step,
  };
  if (kind === "service_request") {
    return { ...common, serviceIds: f.serviceIds, customService: f.customService, title: f.title, description: f.description, objectives: f.objectives, expectedDate: f.expectedDate, budget: f.budget, currency: f.currency, requirements: f.requirements, details: f.details, category: f.category };
  }
  return {
    ...common,
    subject: f.subject,
    title: f.subject,
    description: f.description,
    category: f.category,
    module: f.module,
    affectedPage: f.affectedPage,
    pageUrl: f.pageUrl,
    startedOn: f.startedOn,
    steps: f.steps,
    expected: f.expected,
    actual: f.actual,
    errorMessage: f.errorMessage,
    impact: f.impact,
    frequency: f.frequency,
    device: f.device,
    os: f.os,
    browser: f.browser,
    appVersion: f.appVersion,
    accountType: f.accountType,
    affected: f.affected ? { refType: f.affected.refType, refId: f.affected.id } : null,
    affectedResource: f.affectedResource,
    internal: f.internal,
    technical: f.technical,
    specialistRequested: f.specialistRequested,
  };
}

/** Client-side checks per step (the server checks again). Returns the first problem. */
function stepProblem(kind: DeskKind, step: number, f: Cfg, o: DeskOptions): string {
  if (kind === "service_request") {
    if (step === 1) {
      if (!f.serviceIds.length) return "Choose at least one service.";
      const other = o.services.find((s) => f.serviceIds.includes(s.id) && s.slug.startsWith("other"));
      if (other && f.customService.trim().length < 5) return "Describe the custom service.";
      if (f.description.trim().length < 10) return "Describe the work the customer needs (at least a sentence).";
    }
    if (step === 2) {
      if (f.customerMode === "existing" && !f.customerId) return "Select the customer record.";
      if (f.customerMode === "account" && !f.requesterUserId) return "Select the Fockis account.";
      if (!f.firstName.trim() && !f.lastName.trim()) return "Enter the customer's name.";
      if (!f.email.trim() && !f.phone.trim() && !f.whatsapp.trim()) return "Enter an email address or a telephone number.";
      if (f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email.trim())) return "Enter a valid email address.";
      if (BUSINESS_TYPES.has(f.customerType) && !f.name.trim()) return "Enter the business or organization name.";
    }
  } else {
    if (step === 1) {
      if (!f.category) return "Choose the issue category.";
      if (f.subject.trim().length < 4) return "Enter the ticket subject.";
      if (f.description.trim().length < 10) return "Describe the problem (at least a sentence).";
    }
    if (step === 2) {
      if (!f.internal && !f.affected && !f.email.trim() && !f.phone.trim() && !f.customerId) return "Select the affected account, link a customer, register a contact, or mark it as an internal platform problem.";
      if (f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email.trim())) return "Enter a valid email address.";
    }
  }
  if (step === 3) {
    if (f.assignMode === "staff" && !f.assignedTo) return "Choose the representative.";
    if (f.access && kind === "ticket") {
      if (!f.access.specialistId) return "Choose the specialist for the delegated access.";
      if ((f.access.reason ?? "").trim().length < 10) return "Describe the reason for access.";
      if (!(f.access.permissions ?? []).length) return "Choose at least one access permission.";
    }
  }
  return "";
}

const newKey = () => (crypto?.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`);

function Wizard({ kind }: { kind: DeskKind }) {
  const navigate = useNavigate();
  const { perms } = useSsAdmin();
  const [params, setParams] = useSearchParams();
  const tz = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone || "", []);
  const [o, setO] = useState<DeskOptions | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const [f, setF] = useState<Cfg>(() => blank(kind, tz));
  const [step, setStep] = useState(1);
  const [maxStep, setMaxStep] = useState(1);
  const [draftId, setDraftId] = useState<string | null>(params.get("draft"));
  const [draftInfo, setDraftInfo] = useState<{ reference: string; createdAt: string; updatedAt: string } | null>(null);
  const [saved, setSaved] = useState<DraftOut["files"]>([]);
  const [pending, setPending] = useState<Pending[]>([]);
  const [visible, setVisible] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<"" | "save" | "auto" | "submit">("");
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [reauth, setReauth] = useState<null | { id: string; run: () => void }>(null);
  const submitKey = useRef(newKey());
  const top = useRef<HTMLDivElement>(null);
  const isReq = kind === "service_request";
  const STEPS = isReq ? SR_STEPS : TK_STEPS;

  useEffect(() => {
    ssDeskApi
      .options()
      .then(setO)
      .catch((e) => setLoadErr(errText(e, "The form could not be loaded.")));
  }, []);
  useEffect(() => {
    const id = params.get("draft");
    if (!id) return;
    ssDeskApi
      .draft(id)
      .then((d) => {
        if (d.kind !== kind) return navigate(`${BASE}/${d.kind === "ticket" ? "tickets" : "requests"}/new?draft=${d.id}`, { replace: true });
        setF(fromDraft(d, blank(kind, tz)));
        setSaved(d.files);
        setStep(d.draftStep || 1);
        setMaxStep(4);
        setDraftId(d.id);
        setDraftInfo({ reference: d.reference, createdAt: d.createdAt, updatedAt: d.updatedAt });
      })
      .catch((e) => setLoadErr(errText(e, "The draft could not be opened.")));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Warn before leaving with unsaved changes.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty || pending.length) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, pending.length]);

  const set: Setter = useCallback((patch) => {
    setF((x) => ({ ...x, ...patch }));
    setDirty(true);
  }, []);
  const setIn = (key: string) => (patch: Cfg) => set({ [key]: { ...f[key], ...patch } });

  const save = useCallback(
    async (auto = false) => {
      setBusy(auto ? "auto" : "save");
      setErr("");
      try {
        setProgress(pending.length ? 0 : null);
        const d = await ssDeskApi.saveDraft(kind, draftId, { ...toBody(kind, f, step), keepFiles: saved.map((x) => x.key), filesPrivate: !visible }, pending.map((p) => p.file), setProgress);
        pending.forEach((p) => p.url && URL.revokeObjectURL(p.url));
        setPending([]);
        setSaved(d.files);
        setDraftId(d.id);
        setDraftInfo({ reference: d.reference, createdAt: d.createdAt, updatedAt: d.updatedAt });
        if (params.get("draft") !== d.id) setParams({ draft: d.id }, { replace: true });
        setDirty(false);
        setMsg(auto ? `Draft saved automatically at ${new Date().toLocaleTimeString()}.` : `Draft ${d.reference} saved. It is not submitted and notifies nobody.`);
      } catch (e) {
        setErr(errText(e, "The draft could not be saved."));
      } finally {
        setBusy("");
        setProgress(null);
      }
    },
    [kind, draftId, f, step, saved, pending, visible, params, setParams],
  );

  // Automatic draft saving once there is something worth keeping.
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    if (!dirty || busy) return;
    const meaningful = isReq ? f.serviceIds.length || f.title || f.description || f.firstName : f.subject || f.description;
    if (!meaningful) return;
    const t = setTimeout(() => void saveRef.current(true), 30000);
    return () => clearTimeout(t);
  }, [dirty, busy, f, isReq]);

  if (loadErr) return <SmError message={loadErr} />;
  if (!o) return <SmLoading />;
  const allowed = isReq ? o.can.createRequest : o.can.createTicket;
  if (!allowed) return <SmError message={`You need the ${isReq ? "Create Service Requests" : "Create Support Tickets"} permission.`} />;

  const go = (n: number) => {
    setStep(n);
    setErr("");
    top.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const next = () => {
    const p = stepProblem(kind, step, f, o);
    if (p) return setErr(p);
    setMaxStep(Math.max(maxStep, step + 1));
    go(step + 1);
  };
  const cancel = () => {
    if ((dirty || pending.length) && !window.confirm("Leave without saving your changes?")) return;
    setDirty(false);
    navigate(BASE);
  };

  async function submit() {
    for (const s of [1, 2, 3]) {
      const p = stepProblem(kind, s, f, o!);
      if (p) {
        go(s);
        return setErr(p);
      }
    }
    setBusy("submit");
    setErr("");
    try {
      setProgress(pending.length ? 0 : null);
      const r = await ssDeskApi.submit(kind, { ...toBody(kind, f, 4), submissionKey: submitKey.current, draftId, keepFiles: saved.map((x) => x.key), filesPrivate: !visible }, pending.map((p) => p.file), setProgress);
      setDirty(false);
      setPending([]);
      // Super Admin: apply the delegated access configured in step 3 (needs password + two-factor).
      if (!isReq && f.access && o!.can.grantAccess) {
        const grant = async () => {
          try {
            await ssDeskApi.grant(r.id, f.access!, reauthHeaders());
            navigate(`${BASE}/cases/${r.id}/created?access=granted`);
          } catch (e) {
            if (needsReauth(e)) return setReauth({ id: r.id, run: () => void grant() });
            navigate(`${BASE}/cases/${r.id}/created?access=failed`);
          }
        };
        await grant();
        return;
      }
      navigate(`${BASE}/cases/${r.id}/created`);
    } catch (e) {
      setErr(errText(e, "The request could not be submitted. Nothing was sent twice — try again."));
    } finally {
      setBusy("");
      setProgress(null);
    }
  }

  const other = o.services.find((s) => f.serviceIds.includes(s.id) && s.slug.startsWith("other"));
  const staffName = (id: string) => o.staff.find((s) => s.id === id)?.name ?? "";
  const opt = (list: { id: string; label: string }[], id: string) => list.find((x) => x.id === id)?.label ?? id;

  /* --------------------------------------------------------------- steps */

  const step1Req = (
    <>
      <section className="fkss-wz-card">
        <h3>Service type</h3>
        <p className="fksm-muted">Choose one or more services from the Service Catalog.</p>
        <div className="fkss-wz-services">
          {o.services.map((s) => {
            const on = f.serviceIds.includes(s.id);
            return (
              <button key={s.id} type="button" aria-pressed={on} className={on ? "is-on" : ""} disabled={!s.available && !on} onClick={() => set({ serviceIds: on ? f.serviceIds.filter((x: string) => x !== s.id) : [...f.serviceIds, s.id] })}>
                {on && <Check size={14} aria-hidden="true" />} {s.name}
                {!s.available && <small> (unavailable)</small>}
              </button>
            );
          })}
        </div>
        {other && (
          <F label="Custom service description" req wide>
            {area(f, set, "customService", 500, 2, "Describe the service the customer needs.")}
          </F>
        )}
        {perms.catalog && (
          <p className="fksm-muted">
            Missing a service? Add it in the <Link to={`${BASE}/services`}>Service Catalog</Link>.
          </p>
        )}
      </section>
      <section className="fkss-wz-card">
        <h3>Request</h3>
        <div className="fkss-form">
          <F label="Request title" wide hint="Defaults to the selected services.">
            {inp(f, set, "title", 160, { placeholder: "e.g. Church website with Smart Check-in" })}
          </F>
          <F label="Detailed description" req wide>
            {area(f, set, "description", 5000, 4)}
          </F>
          <F label="Customer objectives" wide>
            {area(f, set, "objectives", 3000, 2)}
          </F>
          <F label="Priority">
            <Priority value={f.priority} onChange={(v) => set({ priority: v })} />
          </F>
          <F label="Requested completion date">{inp(f, set, "expectedDate", 10, { type: "date", min: new Date().toISOString().slice(0, 10) })}</F>
          <F label="Estimated budget (optional)">{inp(f, set, "budget", 80, { inputMode: "decimal" })}</F>
          <F label="Currency">{sel(f, set, "currency", o.currencies)}</F>
          <F label="Request source">{sel(f, set, "source", o.sources)}</F>
          <F label="Created by">
            <input className="fksm-input" value={o.me.name} readOnly aria-readonly="true" />
          </F>
        </div>
      </section>
    </>
  );

  const customerModes: [string, string, React.ReactNode, boolean][] = [
    ["existing", "Existing customer", <Users key="u" size={18} />, true],
    ["new", "Register a new customer", <UserRound key="r" size={18} />, true],
    ["account", "Existing Fockis account", <ShieldCheck key="s" size={18} />, o.can.searchAccounts],
    ["entity", "Existing Fockis entity", <Building2 key="b" size={18} />, o.can.searchAccounts],
  ];
  const step2Req = (
    <section className="fkss-wz-card">
      <h3>Who is the customer?</h3>
      <div className="fkss-wz-modes" role="radiogroup">
        {customerModes
          .filter(([, , , ok]) => ok)
          .map(([id, l, ic]) => (
            <button key={id} type="button" role="radio" aria-checked={f.customerMode === id} className={f.customerMode === id ? "is-on" : ""} onClick={() => set({ customerMode: id })}>
              {ic} {l}
            </button>
          ))}
      </div>
      {f.customerMode === "existing" &&
        (f.customerId ? (
          <Picked title={f.customerName || "Customer"} lines={[f.email, f.phone, f.name]} onClear={() => set({ customerId: null, customerName: "" })} />
        ) : (
          <CustomerSearch
            onPick={(c) =>
              set({
                customerId: c.id,
                customerName: c.name,
                ...c.contact,
                ...c.entity,
                social: (c.entity?.social ?? []).join(" "),
                requesterUserId: c.linkedUserId,
                consent: Boolean((c as Cfg).consent?.contact) || f.consent,
              })
            }
          />
        ))}
      {f.customerMode === "account" &&
        (f.requesterUserId ? (
          <Picked title={f.customerName || `${f.firstName} ${f.lastName}`} lines={["Fockis account — linked for in-app notifications", f.email]} onClear={() => set({ requesterUserId: null, customerName: "" })} />
        ) : (
          <AccountSearch type="personal" placeholder="Name, email, username, Fockis ID or user ID" onPick={(a) => set({ requesterUserId: a.id, customerName: a.name, ...(a.contact ?? {}) })} />
        ))}
      {f.customerMode === "entity" &&
        (f.affected ? (
          <Picked title={f.affected.name} photo={f.affected.photo} lines={[`${f.affected.type} · ${f.affected.ref}`, "Reference only — selecting it grants no access."]} onClear={() => set({ affected: null })} />
        ) : (
          <AccountSearch
            type=""
            placeholder="Organization or business name, entity ID or page URL"
            onPick={(a) => set({ affected: a, name: a.name, customerType: ["church", "school", "academy", "business", "organization"].includes(a.type) ? a.type : "organization", fockisPage: a.refType === "organization" ? `/organizations/${a.id}` : a.refType === "business" ? `/businesses/${a.id}` : f.fockisPage })}
          />
        ))}
      <h3 className="fkss-wz-sub">Customer information</h3>
      <ContactFields f={f} set={set} o={o} entity />
      <div className="fkss-wz-consent">
        <label className="fksm-check">
          <input type="checkbox" checked={f.consent} onChange={(e) => set({ consent: e.target.checked })} /> The customer agreed to be contacted by Fockis about this request (required for emails).
        </label>
        {f.customerMode === "new" && o.can.customers && (
          <label className="fksm-check">
            <input type="checkbox" checked={f.registerCustomer} onChange={(e) => set({ registerCustomer: e.target.checked })} /> Save this information as a customer record for future work
          </label>
        )}
        <p className="fksm-muted">Registering customer information never creates a Fockis login, business, organization, church, school or public page.</p>
      </div>
    </section>
  );

  const assignment = (
    <section className="fkss-wz-card">
      <h3>Assignment</h3>
      <div className="fkss-wz-modes" role="radiogroup">
        {(
          [
            ["unassigned", "Leave unassigned", true],
            ["me", "Assign to myself", true],
            ["staff", isReq ? "Assign to another representative" : "Assign to another administrator", o.can.assign],
            ["department", isReq ? "Assign to a department" : "Assign to a technical department", o.can.assign],
            ["specialist", isReq ? "Request specialist assistance" : "Assign to a specialist", true],
            ...(!isReq ? ([["super_admin", "Escalate to Super Admin", true]] as const) : []),
          ] as [string, string, boolean][]
        )
          .filter(([, , ok]) => ok)
          .map(([id, l]) => (
            <button key={id} type="button" role="radio" aria-checked={f.assignMode === id} className={f.assignMode === id ? "is-on" : ""} onClick={() => set({ assignMode: id, ...(id === "me" ? { assignedTo: o.me.id } : id === "unassigned" ? { assignedTo: "" } : {}) })}>
              {l}
            </button>
          ))}
      </div>
      {(f.assignMode === "staff" || (f.assignMode === "specialist" && o.can.assign)) && <StaffPicker staff={o.staff.filter((s) => s.id !== o.me.id || f.assignMode === "specialist")} value={f.assignedTo} onChange={(id) => set({ assignedTo: id })} label="Representative" />}
      {f.assignMode === "specialist" && <p className="fksm-muted">{o.can.assign ? "Optionally choose the specialist now; the team is asked for specialist assistance either way." : "Your request for specialist assistance goes to the people who assign work."}</p>}
      {f.assignMode === "department" && <F label="Department">{sel(f, set, "department", o.departments, "Choose…")}</F>}
      {f.assignMode === "super_admin" && <p className="fksm-muted">Super Admins are notified when the ticket is submitted.</p>}
      <p className="fksm-muted">Assignment is optional — the request can be submitted unassigned.</p>
    </section>
  );

  const followUp = (
    <section className="fkss-wz-card">
      <h3>Follow-up</h3>
      <div className="fkss-form">
        <F label="Follow-up date">{inp(f, set, "followUpDate", 10, { type: "date" })}</F>
        <F label="Follow-up time">{inp(f, set, "followUpTime", 5, { type: "time" })}</F>
        <F label="Time zone">{inp(f, set, "followUpTimeZone", 60, { list: "fkss-tz" })}</F>
        <F label="Contact method">{sel(f, set, "followUpMethod", o.contactMethods)}</F>
        <F label="Responsible representative">{sel(f, set, "followUpResponsibleId", o.staff.map((s) => ({ id: s.id, label: s.name })), "Same as the assignee")}</F>
        <div className="fkss-wide fkss-wz-checks">
          <label className="fksm-check">
            <input type="checkbox" checked={f.followUpReminder} onChange={(e) => set({ followUpReminder: e.target.checked })} /> Send me a reminder when the follow-up is due
          </label>
          <label className="fksm-check">
            <input type="checkbox" checked={f.consultationRequired} onChange={(e) => set({ consultationRequired: e.target.checked })} /> A consultation is required
          </label>
        </div>
      </div>
      <datalist id="fkss-tz">
        {[tz, "America/New_York", "America/Port-au-Prince", "America/Chicago", "America/Los_Angeles", "America/Toronto", "America/Santo_Domingo", "Europe/Paris", "UTC"].filter(Boolean).map((z) => (
          <option key={z} value={z} />
        ))}
      </datalist>
    </section>
  );

  const files = (
    <section className="fkss-wz-card">
      <h3>{isReq ? "Supporting files" : "Attachments"}</h3>
      <Files pending={pending} setPending={(p) => (setPending(p), setDirty(true))} saved={saved} setSaved={(s) => (setSaved(s), setDirty(true))} progress={progress} visible={visible} setVisible={setVisible} hint={isReq ? "Logos, cover photographs, business or organization photographs, screenshots, PDF or Word documents, videos." : "Error screenshots, screen recordings, PDF documents, photographs, technical logs (text). Passwords and tokens are removed from logs automatically."} />
    </section>
  );

  const step3Req = (
    <>
      <section className="fkss-wz-card">
        <h3>Project requirements</h3>
        <div className="fkss-form">
          <F label="Customer requirements" wide>
            {area(f, set, "requirements", 3000, 3)}
          </F>
          <F label="Requested features" wide>
            {area({ v: f.details.features }, (p) => setIn("details")({ features: p.v }), "v", 3000, 2)}
          </F>
          <F label="Design preferences">{area({ v: f.details.design }, (p) => setIn("details")({ design: p.v }), "v", 2000, 2)}</F>
          <F label="Preferred colors">{inp({ v: f.details.colors }, (p) => setIn("details")({ colors: p.v }), "v", 200, { placeholder: "e.g. Royal blue and gold" })}</F>
          <F label="Existing website">{inp({ v: f.details.existingWebsite }, (p) => setIn("details")({ existingWebsite: p.v }), "v", 300, { placeholder: "https://…" })}</F>
          <F label="Existing Fockis page">{inp({ v: f.details.existingPage }, (p) => setIn("details")({ existingPage: p.v }), "v", 300, { placeholder: "https://fockis.com/…" })}</F>
          <F label="Additional instructions" wide>
            {area({ v: f.details.instructions }, (p) => setIn("details")({ instructions: p.v }), "v", 3000, 2)}
          </F>
          <F label="Expected delivery date">{inp({ v: f.details.deliveryDate }, (p) => setIn("details")({ deliveryDate: p.v }), "v", 10, { type: "date" })}</F>
          <F label="Estimated budget">{inp(f, set, "budget", 80, { inputMode: "decimal" })}</F>
          {o.can.notes && (
            <F label="Private administrative notes" wide hint="Never shown, emailed or notified to the customer.">
              {area(f, set, "privateNote", 3000, 2)}
            </F>
          )}
        </div>
      </section>
      {files}
      {assignment}
      {followUp}
    </>
  );

  /* -------------------------------------------------------- ticket steps */

  const step1Tk = (
    <section className="fkss-wz-card">
      <h3>The problem</h3>
      <div className="fkss-form">
        <F label="Issue category" req>
          {sel(f, set, "category", o.categories, "Choose…")}
        </F>
        <F label="Priority">
          <Priority value={f.priority} onChange={(v) => set({ priority: v })} />
        </F>
        <F label="Ticket subject" req wide>
          {inp(f, set, "subject", 160, { placeholder: "e.g. Organization website not loading" })}
        </F>
        <F label="Detailed problem description" req wide>
          {area(f, set, "description", 5000, 4)}
        </F>
        <F label="Affected module">{sel(f, set, "module", o.modules, "Choose…")}</F>
        <F label="Affected page">{inp(f, set, "affectedPage", 200, { placeholder: "e.g. Members list" })}</F>
        <F label="Affected page URL" hint="Sign-in codes and tokens are removed automatically.">
          {inp(f, set, "pageUrl", 500, { placeholder: "https://fockis.com/…" })}
        </F>
        <F label="Date the problem started">{inp(f, set, "startedOn", 10, { type: "date", max: new Date().toISOString().slice(0, 10) })}</F>
        <F label="Steps to reproduce" wide>
          {area(f, set, "steps", 3000, 3, "1. Open…\n2. Click…")}
        </F>
        <F label="Expected behavior">{area(f, set, "expected", 2000, 2)}</F>
        <F label="Actual behavior">{area(f, set, "actual", 2000, 2)}</F>
        <F label="Error message" wide>
          {area(f, set, "errorMessage", 2000, 2)}
        </F>
        <F label="Business impact">{sel(f, set, "impact", o.impacts)}</F>
        <F label="Problem frequency">{sel(f, set, "frequency", o.frequencies)}</F>
        <F label="Affected device">{sel(f, set, "device", o.devices)}</F>
        <F label="Operating system (optional)">{inp(f, set, "os", 80, { placeholder: "e.g. iOS 18, Windows 11" })}</F>
        <F label="Browser (optional)">{inp(f, set, "browser", 120, { placeholder: "e.g. Chrome 131" })}</F>
        <F label="Application version (optional)">{inp(f, set, "appVersion", 40)}</F>
        <F label="Request source">{sel(f, set, "source", o.sources)}</F>
      </div>
    </section>
  );

  const entityTypes = new Set(["business", "church", "organization", "school", "academy", "public_page"]);
  const step2Tk = (
    <>
      <section className="fkss-wz-card">
        <h3>Affected account</h3>
        <div className="fkss-form">
          <F label="Account type">{sel(f, set, "accountType", o.accountTypes)}</F>
          <div className="fkss-wz-checks">
            <label className="fksm-check">
              <input type="checkbox" checked={f.internal} onChange={(e) => set({ internal: e.target.checked, ...(e.target.checked ? { accountType: f.accountType === "personal" ? "platform" : f.accountType } : {}) })} /> Internal platform problem (no customer — no customer email is sent)
            </label>
          </div>
        </div>
        {f.accountType !== "platform" &&
          (f.affected ? (
            <Picked title={f.affected.name} photo={f.affected.photo} lines={[`${f.affected.type}${f.affected.status ? ` · ${f.affected.status}` : ""}`, f.affected.ref, "Selecting an account grants no access to its private information."]} onClear={() => set({ affected: null })} />
          ) : o.can.searchAccounts ? (
            <AccountSearch
              type={entityTypes.has(f.accountType) ? (f.accountType === "public_page" ? "" : f.accountType === "business" ? "business" : "organization") : f.accountType}
              placeholder="Customer name, email, Fockis ID, user ID, organization or business name, entity ID or page URL"
              onPick={(a) => set({ affected: a, ...(a.contact && !f.email ? a.contact : {}), accountType: a.refType === "user" ? (f.accountType === "personal" || entityTypes.has(f.accountType) ? "personal" : f.accountType) : entityTypes.has(f.accountType) ? f.accountType : a.type === "business" ? "business" : "organization" })}
            />
          ) : (
            <p className="fksm-notice fksm-notice--info">Searching Fockis accounts needs the Search Fockis Accounts permission. Register the contact below instead.</p>
          ))}
        <div className="fkss-form">
          <F label="Affected resource" wide hint="e.g. the event, product, page section or file involved.">
            {inp(f, set, "affectedResource", 300)}
          </F>
        </div>
      </section>
      {!f.internal && (
        <section className="fkss-wz-card">
          <h3>Customer</h3>
          <div className="fkss-wz-modes" role="radiogroup">
            {(
              [
                ["account", "Contact from the selected account"],
                ["existing", "Link an existing customer record"],
                ["new", "Register a guest customer"],
              ] as [string, string][]
            ).map(([id, l]) => (
              <button key={id} type="button" role="radio" aria-checked={f.customerMode === id} className={f.customerMode === id ? "is-on" : ""} onClick={() => set({ customerMode: id })}>
                {l}
              </button>
            ))}
          </div>
          {f.customerMode === "existing" &&
            (f.customerId ? (
              <Picked title={f.customerName || "Customer"} lines={[f.email, f.phone]} onClear={() => set({ customerId: null, customerName: "" })} />
            ) : (
              <CustomerSearch onPick={(c) => set({ customerId: c.id, customerName: c.name, ...c.contact, ...c.entity, social: (c.entity?.social ?? []).join(" ") })} />
            ))}
          <h3 className="fkss-wz-sub">Contact person</h3>
          <ContactFields f={f} set={set} o={o} entity={f.customerMode === "new"} />
          <label className="fksm-check">
            <input type="checkbox" checked={f.consent} onChange={(e) => set({ consent: e.target.checked })} /> The customer agreed to be contacted about this ticket (required for emails).
          </label>
          {f.customerMode === "new" && o.can.customers && (
            <label className="fksm-check">
              <input type="checkbox" checked={f.registerCustomer} onChange={(e) => set({ registerCustomer: e.target.checked })} /> Save as a customer record (no Fockis account is created)
            </label>
          )}
        </section>
      )}
    </>
  );

  const access = f.access as Cfg | null;
  const setAccess = (patch: Cfg) => set({ access: { ...(access ?? {}), ...patch } });
  const sensitive = access && (access.duration === "custom" || Number(access.duration) > o.access.approvalMinutes || access.mode === "module_admin");
  const step3Tk = (
    <>
      {files}
      <section className="fkss-wz-card">
        <h3>Technical information</h3>
        <p className="fksm-muted">Never paste passwords, sign-in codes, tokens or two-factor secrets — they are removed automatically if found.</p>
        <div className="fkss-form">
          <F label="Technical observations" wide>
            {area({ v: f.technical.observations }, (p) => setIn("technical")({ observations: p.v }), "v", 4000, 2)}
          </F>
          <F label="Troubleshooting already performed" wide>
            {area({ v: f.technical.troubleshooting }, (p) => setIn("technical")({ troubleshooting: p.v }), "v", 4000, 2)}
          </F>
          <F label="Additional investigation requirements" wide>
            {area({ v: f.technical.investigation }, (p) => setIn("technical")({ investigation: p.v }), "v", 4000, 2)}
          </F>
          {o.can.notes && (
            <F label="Private administrative notes" wide hint="Never shown to the customer.">
              {area(f, set, "privateNote", 3000, 2)}
            </F>
          )}
        </div>
      </section>
      {assignment}
      <section className="fkss-wz-card">
        <h3>Specialist access</h3>
        {o.can.grantAccess ? (
          <>
            <div className="fkss-wz-modes" role="radiogroup">
              <button type="button" role="radio" aria-checked={!access} className={!access ? "is-on" : ""} onClick={() => set({ access: null })}>
                Assign without account access
              </button>
              <button type="button" role="radio" aria-checked={Boolean(access)} className={access ? "is-on" : ""} onClick={() => set({ access: access ?? { mode: "view_only", permissions: ["view_page"], duration: 60, specialistId: f.assignMode === "specialist" ? f.assignedTo : "" } })}>
                <ShieldCheck size={16} aria-hidden="true" /> Grant temporary problem-specific access
              </button>
            </div>
            {access && (
              <div className="fkss-wz-access">
                <p className="fksm-notice fksm-notice--info">
                  Applied right after submission, after you confirm your password and two-factor code. Limited to this ticket{f.affected ? ` and ${f.affected.name}` : ""}; never full Super Admin rights. Every use is recorded in the security audit log.
                </p>
                <F label="Selected specialist" req>
                  {sel(access, setAccess, "specialistId", o.staff.filter((s) => s.id !== o.me.id).map((s) => ({ id: s.id, label: `${s.name} — ${s.active} active${s.online ? " · online" : ""}` })), "Choose…")}
                </F>
                <div className="fkss-form">
                  <F label="Affected account">
                    <input className="fksm-input" readOnly value={f.affected ? `${f.affected.name} (${f.affected.ref})` : f.accountType === "platform" ? "Entire Fockis platform" : "Select it in step 2"} />
                  </F>
                  <F label="Affected module">
                    <input className="fksm-input" readOnly value={opt(o.modules, f.module) || "—"} />
                  </F>
                  <F label="Affected page or resource" wide>
                    {inp(access, setAccess, "resource", 300, { placeholder: f.affectedResource || f.affectedPage || "" })}
                  </F>
                  <F label="Reason for access" req wide>
                    {area(access, setAccess, "reason", 1000, 2)}
                  </F>
                  <F label="Assignment instructions" wide>
                    {area(access, setAccess, "instructions", 2000, 2)}
                  </F>
                  <F label="Access mode">{sel({ v: access.mode }, (p) => setAccess({ mode: p.v, permissions: p.v === "view_only" ? (access.permissions ?? []).filter((x: string) => o.access.viewOnly.includes(x)) : access.permissions }), "v", o.access.modes)}</F>
                  <F label="Access duration">
                    <select className="fksm-select" value={String(access.duration)} onChange={(e) => setAccess({ duration: e.target.value === "custom" ? "custom" : Number(e.target.value) })}>
                      {o.access.durations.map((m) => (
                        <option key={m} value={m}>
                          {m < 60 ? `${m} minutes` : `${m / 60} hour${m > 60 ? "s" : ""}`}
                        </option>
                      ))}
                      <option value="custom">Custom approved duration</option>
                    </select>
                  </F>
                  {access.duration === "custom" && <F label="Custom duration (minutes)">{inp(access, setAccess, "customMinutes", 5, { type: "number", min: 15, max: o.access.maxMinutes })}</F>}
                </div>
                <fieldset className="fkss-wz-perms">
                  <legend>Granted permissions</legend>
                  {o.access.permissions.map((p) => {
                    const disabled = access.mode === "view_only" && !o.access.viewOnly.includes(p.id);
                    const on = (access.permissions ?? []).includes(p.id);
                    return (
                      <label key={p.id} className={`fksm-check${disabled ? " is-disabled" : ""}`}>
                        <input type="checkbox" disabled={disabled} checked={on && !disabled} onChange={(e) => setAccess({ permissions: e.target.checked ? [...(access.permissions ?? []), p.id] : access.permissions.filter((x: string) => x !== p.id) })} /> {p.label}
                      </label>
                    );
                  })}
                </fieldset>
                {sensitive && (
                  <F label="Justification (extended or administrative access)" req wide hint="A second Super Admin must approve before this access starts.">
                    {area(access, setAccess, "justification", 1000, 2)}
                  </F>
                )}
              </div>
            )}
          </>
        ) : (
          <>
            <label className="fksm-check">
              <input type="checkbox" checked={f.specialistRequested} onChange={(e) => set({ specialistRequested: e.target.checked })} /> Request privileged assistance (a Super Admin decides on any account access)
            </label>
            <p className="fksm-muted">Support representatives can ask for privileged help but cannot grant account access themselves.</p>
          </>
        )}
      </section>
    </>
  );

  /* -------------------------------------------------------------- review */

  const row = (l: string, v: React.ReactNode): [string, React.ReactNode] | null => (v ? [l, v] : null);
  const Sum = ({ title, s, rows }: { title: string; s: number; rows: ([string, React.ReactNode] | null)[] }) => (
    <section className="fkss-wz-card fkss-wz-sum">
      <header>
        <h3>{title}</h3>
        <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" onClick={() => go(s)}>
          Edit
        </button>
      </header>
      <dl className="fkss-facts">
        {rows.filter(Boolean).map((r) => (
          <div key={r![0]}>
            <dt>{r![0]}</dt>
            <dd>{r![1]}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
  const followText = f.followUpDate ? `${f.followUpDate} ${f.followUpTime} ${f.followUpTimeZone} · ${opt(o.contactMethods, f.followUpMethod)}${f.followUpResponsibleId ? ` · ${staffName(f.followUpResponsibleId)}` : ""}${f.consultationRequired ? " · consultation required" : ""}` : "";
  const assignText =
    f.assignMode === "unassigned" ? "Unassigned" : f.assignMode === "me" ? `${o.me.name} (me)` : f.assignMode === "department" ? `${opt(o.departments, f.department)} (department)` : f.assignMode === "super_admin" ? "Escalated to Super Admin" : f.assignMode === "specialist" ? `Specialist assistance${f.assignedTo ? ` — ${staffName(f.assignedTo)}` : " requested"}` : staffName(f.assignedTo);
  const customerText = [`${f.firstName} ${f.lastName}`.trim(), f.email, f.phone, f.whatsapp && `WhatsApp ${f.whatsapp}`].filter(Boolean).join(" · ");
  const filesText = saved.length + pending.length ? `${[...saved.map((x) => x.name), ...pending.map((p) => p.file.name)].join(", ")}${visible ? " (visible to the customer)" : " (staff only)"}` : "";
  const notifyRows: [string, string, boolean][] = isReq
    ? [
        ["email", "Send confirmation email to the customer", Boolean(f.email && f.consent)],
        ["inApp", "Send in-app notification (customer has a Fockis account)", Boolean(f.requesterUserId)],
        ["assignee", "Notify the assigned representative", Boolean(f.assignedTo && f.assignedTo !== o.me.id)],
        ["team", "Notify the authorized support team", true],
      ]
    : [
        ["email", "Notify the customer (confirmation email)", Boolean(f.email && f.consent && !f.internal)],
        ["assignee", "Notify the assigned representative", Boolean(f.assignedTo && f.assignedTo !== o.me.id)],
        ["team", "Notify the technical support team", true],
        ["superAdmin", "Notify Super Admin", true],
        ["display", "Show a safe ticket summary on the Live Operations Display", true],
      ];
  const step4 = (
    <>
      {isReq ? (
        <>
          <Sum
            title="Request details"
            s={1}
            rows={[
              row("Services", o.services.filter((s) => f.serviceIds.includes(s.id)).map((s) => s.name).join(", ")),
              row("Custom service", f.customService),
              row("Request title", f.title || "(the selected services)"),
              row("Description", f.description),
              row("Objectives", f.objectives),
              row("Priority", f.priority),
              row("Requested completion", f.expectedDate),
              row("Budget", f.budget && `${f.budget} ${f.currency}`),
              row("Source", opt(o.sources, f.source)),
            ]}
          />
          <Sum
            title="Customer"
            s={2}
            rows={[
              row("Customer", customerText),
              row("Record", f.customerMode === "existing" ? f.customerName : f.customerMode === "new" && f.registerCustomer ? "A new customer record will be saved" : ""),
              row("Fockis account", f.requesterUserId ? "Linked" : ""),
              row("Customer type", opt(o.customerTypes, f.customerType)),
              row("Business / organization", BUSINESS_TYPES.has(f.customerType) && [f.name, f.representative && `${f.representative}${f.position ? `, ${f.position}` : ""}`, [f.city, f.region, f.country].filter(Boolean).join(", ")].filter(Boolean).join(" · ")),
              row("Language / contact", `${opt(o.languages, f.language)} · ${opt(o.contactMethods, f.contactMethod)}${f.contactTime ? ` · ${f.contactTime}` : ""}`),
              row("Consent to contact", f.consent ? "Yes" : "No — no email will be sent"),
            ]}
          />
          <Sum
            title="Requirements & assignment"
            s={3}
            rows={[
              row("Requirements", f.requirements),
              row("Features", f.details.features),
              row("Design", [f.details.design, f.details.colors].filter(Boolean).join(" · ")),
              row("Existing website / page", [f.details.existingWebsite, f.details.existingPage].filter(Boolean).join(" · ")),
              row("Instructions", f.details.instructions),
              row("Expected delivery", f.details.deliveryDate),
              row("Supporting files", filesText),
              row("Assigned representative", assignText),
              row("Follow-up", followText),
              row("Private note", f.privateNote && "Added (staff only)"),
            ]}
          />
        </>
      ) : (
        <>
          <Sum
            title="Issue"
            s={1}
            rows={[
              row("Subject", f.subject),
              row("Category", opt(o.categories, f.category)),
              row("Description", f.description),
              row("Module", opt(o.modules, f.module)),
              row("Page", [f.affectedPage, f.pageUrl].filter(Boolean).join(" · ")),
              row("Started", f.startedOn),
              row("Priority", f.priority),
              row("Impact / frequency", `${opt(o.impacts, f.impact)} · ${opt(o.frequencies, f.frequency)}`),
              row("Device", [opt(o.devices, f.device), f.os, f.browser, f.appVersion].filter(Boolean).join(" · ")),
            ]}
          />
          <Sum
            title="Affected account"
            s={2}
            rows={[
              row("Account", f.internal ? "Internal platform problem" : f.affected ? `${f.affected.name} · ${f.affected.ref}` : opt(o.accountTypes, f.accountType)),
              row("Account type", opt(o.accountTypes, f.accountType)),
              row("Resource", f.affectedResource),
              row("Customer", !f.internal && customerText),
              row("Consent to contact", !f.internal && (f.consent ? "Yes" : "No — no email will be sent")),
            ]}
          />
          <Sum
            title="Attachments & assignment"
            s={3}
            rows={[
              row("Supporting files", filesText),
              row("Technical instructions", [f.technical.observations, f.technical.troubleshooting, f.technical.investigation].filter(Boolean).join(" · ")),
              row("Assigned", assignText),
              row("Specialist assistance", f.specialistRequested ? "Requested" : ""),
              row(
                "Proposed delegated access",
                access && `${opt(o.access.modes, access.mode)} for ${access.duration === "custom" ? `${access.customMinutes} min` : `${access.duration} min`} · ${staffName(access.specialistId)} · ${(access.permissions ?? []).map((p: string) => opt(o.access.permissions, p)).join(", ")}${sensitive ? " · needs a second Super Admin" : ""}`,
              ),
              row("Private note", f.privateNote && "Added (staff only)"),
            ]}
          />
        </>
      )}
      <section className="fkss-wz-card">
        <h3>Communication</h3>
        {notifyRows.map(([k, l, possible]) => (
          <label key={k} className={`fksm-check${possible ? "" : " is-disabled"}`}>
            <input type="checkbox" disabled={!possible} checked={possible && f.notify[k] !== false} onChange={(e) => set({ notify: { ...f.notify, [k]: e.target.checked } })} /> {l}
            {!possible && k === "email" && <small className="fksm-muted"> — needs an email address and the customer's consent{f.internal ? " (internal tickets never email)" : ""}</small>}
          </label>
        ))}
      </section>
    </>
  );

  const body = isReq ? [step1Req, step2Req, step3Req, step4][step - 1] : [step1Tk, step2Tk, step3Tk, step4][step - 1];

  return (
    <div className={`fkss-wz fkss-wz--${isReq ? "req" : "tk"}`} ref={top}>
      <nav className="fkss-crumbs" aria-label="Breadcrumb">
        <Link to={BASE} onClick={(e) => ((dirty || pending.length) && !window.confirm("Leave without saving your changes?") ? e.preventDefault() : setDirty(false))}>
          Dashboard
        </Link>
        <ChevronRight size={14} aria-hidden="true" />
        <Link to={`${BASE}/cases?kind=${kind}`}>{isReq ? "Service Requests" : "Support Tickets"}</Link>
        <ChevronRight size={14} aria-hidden="true" />
        <span aria-current="page">{isReq ? "New Request" : "New Ticket"}</span>
      </nav>
      <header className="fkss-wz-head">
        <span className={`fkss-wz-icon fkss-wz-icon--${isReq ? "blue" : "gold"}`} aria-hidden="true">
          {isReq ? <Briefcase size={30} /> : <Headset size={30} />}
        </span>
        <div>
          <h1>{isReq ? "New Service Request" : "New Support Ticket"}</h1>
          <p>{isReq ? "Create a professional service request on behalf of a customer, business, organization, or individual." : "Report and investigate a technical problem with the Fockis platform, an account, an organization, or a page."}</p>
        </div>
        {draftInfo && (
          <span className="fkss-wz-draftinfo">
            Draft {draftInfo.reference}
            <small>
              Created {formatDateTime(draftInfo.createdAt)} · saved {timeAgo(draftInfo.updatedAt)}
            </small>
          </span>
        )}
      </header>

      <ol className="fkss-steps" aria-label="Progress">
        {STEPS.map((l, i) => {
          const n = i + 1;
          const state = n === step ? "is-current" : n < step || n <= maxStep ? "is-done" : "";
          return (
            <li key={l} className={state} aria-current={n === step ? "step" : undefined}>
              <button type="button" disabled={n > maxStep} onClick={() => go(n)}>
                <span className="fkss-steps__n">{n < step ? <Check size={16} /> : n}</span>
                <span className="fkss-steps__l">{l}</span>
              </button>
            </li>
          );
        })}
      </ol>

      {err && (
        <p className="fksm-notice fksm-notice--error" role="alert">
          <AlertTriangle size={15} aria-hidden="true" /> {err}
        </p>
      )}
      {msg && !err && <p className="fksm-notice fksm-notice--ok">{msg}</p>}

      <div className="fkss-wz-body">{body}</div>

      <footer className="fkss-wz-actions">
        {step === 1 ? (
          <button type="button" className="fksm-btn fksm-btn--secondary" onClick={cancel}>
            Cancel
          </button>
        ) : (
          <button type="button" className="fksm-btn fksm-btn--secondary" onClick={() => go(step - 1)}>
            <ArrowLeft size={16} aria-hidden="true" /> Back
          </button>
        )}
        <span className="fkss-wz-actions__right">
          <button type="button" className="fksm-btn fksm-btn--secondary" disabled={Boolean(busy)} onClick={() => void save(false)}>
            <Save size={16} aria-hidden="true" /> {busy === "save" || busy === "auto" ? "Saving…" : "Save Draft"}
          </button>
          {step < 4 ? (
            <button type="button" className="fksm-btn fksm-btn--primary" onClick={next}>
              Next <ArrowRight size={16} aria-hidden="true" />
            </button>
          ) : (
            <button type="button" className="fksm-btn fksm-btn--primary" disabled={Boolean(busy)} onClick={() => void submit()}>
              {busy === "submit" ? "Submitting…" : isReq ? "Submit Service Request" : "Submit Support Ticket"}
            </button>
          )}
        </span>
      </footer>
      {reauth && (
        <ReauthDialog
          reason="Confirm your password and two-factor code to grant the specialist access."
          onCancel={() => {
            const id = reauth.id;
            setReauth(null);
            navigate(`${BASE}/cases/${id}/created?access=failed`);
          }}
          onDone={() => {
            const fn = reauth.run;
            setReauth(null);
            fn();
          }}
        />
      )}
    </div>
  );
}

export function SsNewRequestPage() {
  return <Wizard kind="service_request" />;
}
export function SsNewTicketPage() {
  return <Wizard kind="ticket" />;
}

/* ========================================================= confirmation */

export function SsCreatedPage() {
  const { id = "" } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { perms } = useSsAdmin();
  const [c, setC] = useState<Cfg | null>(null);
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  useEffect(() => {
    ssDeskApi
      .confirmation(id)
      .then(setC)
      .catch((e) => setErr(errText(e, "The request could not be loaded.")));
  }, [id]);
  if (err) return <SmError message={err} />;
  if (!c) return <SmLoading />;
  const isReq = c.kind === "service_request";
  const mail: Record<string, string> = {
    sent: "Delivered to the mail provider",
    pending: "Queued — retrying automatically",
    failed: `Failed after ${c.email.attempts} attempts${c.email.error ? ` (${c.email.error})` : ""}`,
    no_email: "No email address",
    no_consent: "Not sent — no consent to contact",
    not_requested: "Not requested",
    not_applicable: "Not applicable (internal ticket)",
    not_sent: "Not sent",
  };
  const facts: [string, React.ReactNode][] = isReq
    ? [
        ["Request reference", <b key="r">{c.reference}</b>],
        ["Customer name", c.customer],
        ["Requested services", c.services.join(", ") || c.title],
        ["Current status", c.statusLabel],
        ["Assigned representative", c.assigned || "Unassigned"],
        ["Submission date", formatDateTime(c.submittedAt)],
        ["Follow-up date", c.followUpAt ? formatDateTime(c.followUpAt) : "—"],
        ["Email delivery status", mail[c.email.status] ?? c.email.status],
      ]
    : [
        ["Ticket reference", <b key="r">{c.reference}</b>],
        ["Reported problem", c.title],
        ["Affected account", c.affectedAccount || "—"],
        ["Priority", c.priority],
        ["Status", c.statusLabel],
        ["Assigned representative", c.assigned || "Unassigned"],
        ["Submission date", formatDateTime(c.submittedAt)],
        ["Acknowledgment status", c.acknowledged ? `Acknowledged by ${c.acknowledged.by} ${timeAgo(c.acknowledged.at)}` : "Awaiting acknowledgment"],
        ["Email delivery status", mail[c.email.status] ?? c.email.status],
      ];
  return (
    <div className="fkss-done">
      <div className="fkss-done__head">
        <span className="fkss-done__check" aria-hidden="true">
          <Check size={34} />
        </span>
        <h1>{isReq ? "Service request successfully created." : "Support ticket successfully created."}</h1>
        <p>It is in the shared support queue now. The support team sees it on their dashboards and the operations display without refreshing.</p>
      </div>
      {params.get("access") === "granted" && <p className="fksm-notice fksm-notice--ok">The delegated specialist access was recorded. Its status (active, or waiting for a second Super Admin) is on the ticket page.</p>}
      {params.get("access") === "failed" && <p className="fksm-notice fksm-notice--error">The ticket was created, but the delegated access was not granted. Grant it from the ticket page.</p>}
      {note && <p className="fksm-notice fksm-notice--ok">{note}</p>}
      <dl className="fkss-facts fkss-done__facts">
        {facts.map(([l, v]) => (
          <div key={l}>
            <dt>{l}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <div className="fkss-done__actions">
        <button type="button" className="fksm-btn fksm-btn--primary" onClick={() => navigate(`${BASE}/cases/${c.id}`)}>
          {isReq ? "View Service Request" : "View Support Ticket"}
        </button>
        {isReq ? (
          <>
            <button type="button" className="fksm-btn fksm-btn--secondary" onClick={() => navigate(`${BASE}/cases/${c.id}#handling`)}>
              Assign Representative
            </button>
            <button type="button" className="fksm-btn fksm-btn--secondary" onClick={() => navigate(`${BASE}/new/consultation`)}>
              Schedule Consultation
            </button>
            <button type="button" className="fksm-btn fksm-btn--secondary" onClick={() => navigate(`${BASE}/requests/new`)}>
              Register Another Request
            </button>
          </>
        ) : (
          <>
            {c.hasAccount && (perms.account_inspect || perms.access_grant) && (
              <button type="button" className="fksm-btn fksm-btn--secondary" onClick={() => navigate(`${BASE}/cases/${c.id}#account`)}>
                Inspect Affected Account
              </button>
            )}
            <button type="button" className="fksm-btn fksm-btn--secondary" onClick={() => navigate(`${BASE}/cases/${c.id}#access`)}>
              Assign Specialist
            </button>
            <button
              type="button"
              className="fksm-btn fksm-btn--secondary"
              onClick={() =>
                void ssDeskApi
                  .notifyTeam(c.id, {})
                  .then(() => setNote("The support team was notified."))
                  .catch((e) => setNote(errText(e, "The team could not be notified.")))
              }
            >
              Notify Support Team
            </button>
            <button type="button" className="fksm-btn fksm-btn--secondary" onClick={() => navigate(`${BASE}/tickets/new`)}>
              Create Another Ticket
            </button>
          </>
        )}
        <button type="button" className="fksm-btn fksm-btn--secondary" onClick={() => navigate(BASE)}>
          Return to Dashboard
        </button>
      </div>
    </div>
  );
}

/* ================================================================= drafts */

export function SsDraftsPage() {
  const navigate = useNavigate();
  const { perms } = useSsAdmin();
  const [all, setAll] = useState(false);
  const [items, setItems] = useState<Cfg[] | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(() => {
    ssDeskApi
      .drafts(all ? { all: "1" } : {})
      .then(setItems)
      .catch((e) => setErr(errText(e, "Drafts could not be loaded.")));
  }, [all]);
  useEffect(load, [load]);
  if (err) return <SmError message={err} onRetry={load} />;
  if (!items) return <SmLoading />;
  return (
    <section className="fksm-card">
      <div className="fksm-card__head">
        <h2>Drafts</h2>
        {perms.manage && (
          <label className="fksm-check">
            <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Show the whole team's drafts
          </label>
        )}
      </div>
      <p className="fksm-muted">Drafts notify nobody, never appear in the queue or on the operations display, and never activate any access.</p>
      {items.length ? (
        <div className="fksm-table-wrap">
          <table className="fksm-table">
            <thead>
              <tr>
                <th>Draft</th>
                <th>Type</th>
                <th>Customer</th>
                <th>Step</th>
                <th>Created</th>
                <th>Last saved</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {items.map((d) => (
                <tr key={d.id}>
                  <td>
                    <b>{d.reference}</b>
                    <div className="fksm-muted">{d.title}</div>
                  </td>
                  <td>{d.kind === "ticket" ? "Support ticket" : "Service request"}</td>
                  <td>{d.customer || "—"}</td>
                  <td>{d.step}/4</td>
                  <td>{formatDateTime(d.createdAt)}</td>
                  <td>
                    {formatDateTime(d.updatedAt)}
                    {!d.mine && <div className="fksm-muted">by {d.by}</div>}
                  </td>
                  <td>
                    <span className="fksm-row">
                      <button type="button" className="fksm-btn fksm-btn--primary fksm-btn--sm" onClick={() => navigate(`${BASE}/${d.kind === "ticket" ? "tickets" : "requests"}/new?draft=${d.id}`)}>
                        Resume
                      </button>
                      {d.mine && (
                        <button
                          type="button"
                          className="fksm-btn fksm-btn--danger-ghost fksm-btn--sm"
                          onClick={() =>
                            window.confirm(`Delete draft ${d.reference}? Its files are deleted too.`) &&
                            void ssDeskApi
                              .deleteDraft(d.id)
                              .then(load)
                              .catch((e) => setErr(errText(e, "The draft could not be deleted.")))
                          }
                        >
                          Delete
                        </button>
                      )}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="fksm-muted">No draft.</p>
      )}
    </section>
  );
}
