import { createContext, useContext, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, Loader2, RotateCcw, Upload, X } from "lucide-react";

import { bytes, errorText, portfolioApi, type Lean, type MeResponse, type OwnerPortfolio, type PFile } from "./portfolioApi";

export interface StudioCtx {
  me: MeResponse;
  p: OwnerPortfolio;
  setMe: (m: MeResponse) => void;
  refresh: () => Promise<void>;
}

export const StudioContext = createContext<StudioCtx | null>(null);
export function useStudio(): StudioCtx {
  const c = useContext(StudioContext);
  if (!c) throw new Error("Portfolio Studio context missing");
  return c;
}

export const LABEL = {
  type: {
    practical_lab: "Practical lab",
    academic: "Academic",
    personal: "Personal",
    professional: "Professional",
    research: "Research",
    capstone: "Capstone",
    internship: "Internship",
    team: "Team",
    other: "Other",
  } as Record<string, string>,
  difficulty: { beginner: "Beginner", intermediate: "Intermediate", advanced: "Advanced", expert: "Expert" } as Record<string, string>,
  status: { draft: "Draft", in_progress: "In progress", completed: "Completed", archived: "Archived" } as Record<string, string>,
  eduStatus: { enrolled: "Enrolled", completed: "Completed", graduated: "Graduated", on_hold: "On hold" } as Record<string, string>,
  eduLevel: { high_school: "High school", certificate: "Certificate", associate: "Associate", bachelor: "Bachelor's", master: "Master's", doctorate: "Doctorate", bootcamp: "Bootcamp", other: "Other" } as Record<string, string>,
  expType: { employment: "Employment", internship: "Internship", volunteer: "Volunteer", freelance: "Freelance", independent: "Independent", research: "Research" } as Record<string, string>,
  skillGroup: {
    technical: "Technical",
    professional: "Professional",
    programming: "Programming",
    networking: "Networking",
    cybersecurity: "Cybersecurity",
    operating_systems: "Operating systems",
    software_tools: "Software & tools",
    communication: "Communication",
    languages: "Languages",
    other: "Other",
  } as Record<string, string>,
  section: {
    projects: "Projects",
    labs: "Labs",
    about: "About",
    skills: "Skills",
    certificates: "Certificates",
    education: "Education",
    experience: "Experience",
    internships: "Internships",
    research: "Research",
    resume: "Résumé",
    links: "Links",
    contact: "Contact",
  } as Record<string, string>,
  fileCategory: {
    project_report: "Project report",
    lab_file: "Lab file",
    configuration: "Configuration",
    screenshot: "Screenshot",
    video: "Video",
    source_code: "Source code",
    topology: "Topology",
    presentation: "Presentation",
    documentation: "Documentation",
    certificate: "Certificate",
    resume: "Résumé",
    profile_photo: "Profile photo",
    cover: "Cover",
  } as Record<string, string>,
};

export function Select({ label, value, options, onChange, blank }: { label: string; value: string; options: Record<string, string>; onChange: (v: string) => void; blank?: string }) {
  return (
    <label className="pf-field-row">
      <span>{label}</span>
      <select value={value ?? ""} onChange={(e) => onChange(e.target.value)}>
        {blank !== undefined && <option value="">{blank}</option>}
        {Object.entries(options).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Text({ label, value, onChange, max = 200, type = "text", placeholder, hint }: { label: string; value: string; onChange: (v: string) => void; max?: number; type?: string; placeholder?: string; hint?: string }) {
  return (
    <label className="pf-field-row">
      <span>{label}</span>
      <input type={type} value={value ?? ""} maxLength={max} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      {hint && <small className="pf-muted">{hint}</small>}
    </label>
  );
}

export function Area({ label, value, onChange, max = 20000, rows = 5, hint, mono }: { label: string; value: string; onChange: (v: string) => void; max?: number; rows?: number; hint?: string; mono?: boolean }) {
  return (
    <label className="pf-field-row">
      <span>{label}</span>
      <textarea value={value ?? ""} maxLength={max} rows={rows} className={mono ? "pf-mono" : undefined} onChange={(e) => onChange(e.target.value)} />
      {hint && <small className="pf-muted">{hint}</small>}
    </label>
  );
}

export function Toggle({ label, checked, onChange, hint, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string; disabled?: boolean }) {
  return (
    <label className={`pf-toggle${disabled ? " is-disabled" : ""}`}>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="pf-toggle__track" aria-hidden="true" />
      <span>
        <strong>{label}</strong>
        {hint && <small className="pf-muted">{hint}</small>}
      </span>
    </label>
  );
}

export function Confirm({
  title,
  children,
  confirmLabel,
  cancelLabel = "Cancel",
  danger,
  busy,
  disabled,
  onConfirm,
  onClose,
}: {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  disabled?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <div className="pf-modal" role="dialog" aria-modal="true" aria-labelledby="pf-confirm-t" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="pf-modal__box">
        <button type="button" className="pf-icon-btn pf-modal__x" aria-label="Close" onClick={onClose} disabled={busy}>
          <X size={18} />
        </button>
        <h2 id="pf-confirm-t">{title}</h2>
        <div className="pf-modal__body">{children}</div>
        <div className="pf-actions">
          <button type="button" className="pf-btn pf-btn--outline" onClick={onClose} disabled={busy}>
            {cancelLabel}
          </button>
          <button type="button" className={`pf-btn ${danger ? "pf-btn--danger" : "pf-btn--primary"}`} onClick={onConfirm} disabled={busy || disabled}>
            {busy && <Loader2 size={16} className="pf-spin" aria-hidden="true" />} {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function SecretsWarning() {
  return (
    <p className="pf-warn" role="note">
      <AlertTriangle size={16} aria-hidden="true" /> Don't upload or paste passwords, private keys, API tokens, real customer data or internal company addresses. Remove them from configurations and screenshots first.
    </p>
  );
}

type Job = { key: string; file: File; pct: number; state: "uploading" | "error" | "done"; error?: string; ctrl: AbortController };

const ACCEPT = ".pdf,.png,.jpg,.jpeg,.webp,.txt,.md,.cfg,.conf,.log,.csv,.json,.yaml,.yml,.pkt,.pka,.zip,.docx,.pptx,.xlsx,.mp4,.py,.js,.ts,.sh,.ps1";

/** Upload with progress, cancel and retry. Images are re-encoded by the server; other files stay owner-only until scanning exists. */
export function FileUploader({ meta, onUploaded, accept = ACCEPT, label = "Upload files", multiple = true }: { meta: Lean; onUploaded: (f: PFile) => void; accept?: string; label?: string; multiple?: boolean }) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const input = useRef<HTMLInputElement | null>(null);
  const patch = (key: string, p: Partial<Job>) => setJobs((js) => js.map((j) => (j.key === key ? { ...j, ...p } : j)));
  const run = (file: File, key = `${file.name}-${file.size}-${Date.now()}-${Math.random()}`) => {
    const ctrl = new AbortController();
    setJobs((js) => [...js.filter((j) => j.key !== key), { key, file, pct: 0, state: "uploading", ctrl }]);
    portfolioApi
      .upload(file, meta, (pct) => patch(key, { pct }), ctrl.signal)
      .then((f) => {
        setJobs((js) => js.filter((j) => j.key !== key));
        onUploaded(f);
      })
      .catch((e) => {
        if (ctrl.signal.aborted) setJobs((js) => js.filter((j) => j.key !== key));
        else patch(key, { state: "error", error: errorText(e, "Upload failed.") });
      });
  };
  return (
    <div className="pf-uploader">
      <button type="button" className="pf-btn pf-btn--outline" onClick={() => input.current?.click()}>
        <Upload size={16} aria-hidden="true" /> {label}
      </button>
      <input
        ref={input}
        type="file"
        hidden
        multiple={multiple}
        accept={accept}
        onChange={(e) => {
          for (const f of Array.from(e.target.files ?? [])) run(f);
          e.target.value = "";
        }}
      />
      {jobs.length > 0 && (
        <ul className="pf-jobs">
          {jobs.map((j) => (
            <li key={j.key}>
              <span className="pf-jobs__name">
                {j.file.name} <small className="pf-muted">{bytes(j.file.size)}</small>
              </span>
              {j.state === "uploading" ? (
                <>
                  <progress max={100} value={j.pct} aria-label={`Uploading ${j.file.name}`} />
                  <button type="button" className="pf-link" onClick={() => j.ctrl.abort()}>
                    Cancel
                  </button>
                </>
              ) : (
                <>
                  <span className="pf-error">{j.error}</span>
                  <button type="button" className="pf-link" onClick={() => run(j.file, j.key)}>
                    <RotateCcw size={14} aria-hidden="true" /> Retry
                  </button>
                  <button type="button" className="pf-link" onClick={() => setJobs((js) => js.filter((x) => x.key !== j.key))}>
                    Dismiss
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ScanTag({ f }: { f: PFile }) {
  if (f.scanStatus === "sanitized" || f.scanStatus === "clean") return f.visibility === "public" ? <span className="pf-tag pf-tag--ok">Can be shown</span> : <span className="pf-tag">Private</span>;
  if (f.scanStatus === "rejected") return <span className="pf-tag pf-tag--bad">Blocked</span>;
  return (
    <span className="pf-tag pf-tag--draft" title="Visitors can't open this file until Fockis's security check is available.">
      Only you · awaiting security check
    </span>
  );
}

/** Comma list ↔ array. */
export const csv = (v: unknown) => (Array.isArray(v) ? v.join(", ") : String(v ?? ""));
export const fromCsv = (s: string) =>
  s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
