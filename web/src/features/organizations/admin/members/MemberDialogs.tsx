/**
 * Dialogs for member management: confirm (with an optional reason),
 * member ID, and role change. Every action is checked again by the server.
 */

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Copy, X } from "lucide-react";

import { MEMBER_ROLE_LABELS, MemberRole, type Member } from "../../types/organization.types";

function Dialog({ title, onClose, children, labelId }: { title: string; onClose: () => void; children: ReactNode; labelId: string }) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    boxRef.current?.querySelector<HTMLElement>("textarea, select, input, button")?.focus();
    return () => previous?.focus?.();
  }, []);
  return (
    <div className="fmm-dialog" role="dialog" aria-modal="true" aria-labelledby={labelId} onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div className="fmm-dialog__box" ref={boxRef}>
        <header>
          <h2 id={labelId}>{title}</h2>
          <button type="button" className="fmm-icon" onClick={onClose} aria-label="Close">
            <X aria-hidden="true" />
          </button>
        </header>
        {children}
      </div>
    </div>
  );
}

export interface ConfirmSpec {
  title: string;
  body: ReactNode;
  confirmLabel: string;
  tone?: "danger" | "primary";
  /** Ask for a reason (kept on the membership and in the audit log). */
  reason?: "optional" | "required";
  /** Make the administrator type this text to confirm (permanent actions). */
  typeToConfirm?: string;
  run: (reason: string) => Promise<void>;
}

export function ConfirmDialog({ spec, onClose }: { spec: ConfirmSpec; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const needsReason = spec.reason === "required" && !reason.trim();
  const needsTyping = Boolean(spec.typeToConfirm) && typed.trim() !== spec.typeToConfirm;

  async function confirm() {
    setBusy(true);
    setError("");
    try {
      await spec.run(reason.trim());
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't work.");
      setBusy(false);
    }
  }

  return (
    <Dialog title={spec.title} onClose={busy ? () => undefined : onClose} labelId="fmm-confirm-title">
      <div className="fmm-dialog__body">{spec.body}</div>
      {spec.reason && (
        <label className="fmm-field">
          <span>Reason {spec.reason === "optional" ? "(optional)" : ""}</span>
          <textarea rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Recorded with the change and in the audit log" />
        </label>
      )}
      {spec.typeToConfirm && (
        <label className="fmm-field">
          <span>
            Type <strong>{spec.typeToConfirm}</strong> to confirm
          </span>
          <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
        </label>
      )}
      {error && (
        <p className="fmm-error" role="alert">
          {error}
        </p>
      )}
      <div className="fmm-dialog__actions">
        <button type="button" className="fo-btn fo-btn--secondary" onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button
          type="button"
          className={`fo-btn ${spec.tone === "danger" ? "fo-btn--danger" : "fo-btn--primary"}`}
          onClick={() => void confirm()}
          disabled={busy || needsReason || needsTyping}
        >
          {busy ? "Working…" : spec.confirmLabel}
        </button>
      </div>
    </Dialog>
  );
}

export function MemberIdDialog({ member, onClose }: { member: Member; onClose: () => void }) {
  const [copied, setCopied] = useState<string | null>(null);
  const rows: [string, string | null | undefined][] = [
    ["Member ID", member.memberNumber],
    ["Fockis domain", member.domain],
    ["Membership record", member.id],
  ];
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(value);
      window.setTimeout(() => setCopied(null), 1500);
    } catch {
      /* the value is visible and selectable */
    }
  }
  return (
    <Dialog title={`${member.profile?.displayName ?? "Member"} — identifiers`} onClose={onClose} labelId="fmm-id-title">
      <dl className="fmm-ids">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              {value ? (
                <>
                  <code>{value}</code>
                  <button type="button" className="fmm-icon" onClick={() => void copy(value)} aria-label={`Copy ${label}`}>
                    {copied === value ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                  </button>
                </>
              ) : (
                <span className="fmm-muted">{label === "Member ID" ? "Issued with the member's badge (not issued yet)" : "Not assigned"}</span>
              )}
            </dd>
          </div>
        ))}
      </dl>
      <div className="fmm-dialog__actions">
        <button type="button" className="fo-btn fo-btn--secondary" onClick={onClose}>
          Close
        </button>
      </div>
    </Dialog>
  );
}

export function RoleDialog({
  member,
  canManageAdmins,
  onSave,
  onClose,
}: {
  member: Member;
  canManageAdmins: boolean;
  onSave: (role: MemberRole) => Promise<void>;
  onClose: () => void;
}) {
  const [role, setRole] = useState<MemberRole>(member.role);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const adminRoles = new Set<string>([MemberRole.Administrator, MemberRole.PastorDirector]);
  const options = Object.values(MemberRole).filter((r) => canManageAdmins || !adminRoles.has(r) || r === member.role);

  async function save() {
    setBusy(true);
    setError("");
    try {
      await onSave(role);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The role couldn't be changed.");
      setBusy(false);
    }
  }

  return (
    <Dialog title={`Role for ${member.profile?.displayName ?? "member"}`} onClose={busy ? () => undefined : onClose} labelId="fmm-role-title">
      <label className="fmm-field">
        <span>Role</span>
        <select value={role} onChange={(e) => setRole(e.target.value as MemberRole)}>
          {options.map((r) => (
            <option key={r} value={r}>
              {MEMBER_ROLE_LABELS[r]}
            </option>
          ))}
        </select>
      </label>
      {!canManageAdmins && <p className="fmm-muted">Administrator roles can only be given by people who manage administrators.</p>}
      {error && (
        <p className="fmm-error" role="alert">
          {error}
        </p>
      )}
      <div className="fmm-dialog__actions">
        <button type="button" className="fo-btn fo-btn--secondary" onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button type="button" className="fo-btn fo-btn--primary" onClick={() => void save()} disabled={busy || role === member.role}>
          {busy ? "Saving…" : "Save role"}
        </button>
      </div>
    </Dialog>
  );
}

export function DepartmentDialog({
  member,
  departments,
  departmentWord,
  onSave,
  onClose,
}: {
  member: Member;
  departments: { id: string; name: string }[];
  departmentWord: string;
  onSave: (departmentId: string) => Promise<void>;
  onClose: () => void;
}) {
  const available = departments.filter((d) => !(member.departmentIds ?? []).includes(d.id));
  const [departmentId, setDepartmentId] = useState(available[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    setBusy(true);
    setError("");
    try {
      await onSave(departmentId);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't work.");
      setBusy(false);
    }
  }

  return (
    <Dialog title={`Add ${member.profile?.displayName ?? "member"} to a ${departmentWord.toLowerCase()}`} onClose={busy ? () => undefined : onClose} labelId="fmm-dept-title">
      {available.length ? (
        <label className="fmm-field">
          <span>{departmentWord}</span>
          <select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
            {available.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p className="fmm-muted">Already in every {departmentWord.toLowerCase()}.</p>
      )}
      {error && (
        <p className="fmm-error" role="alert">
          {error}
        </p>
      )}
      <div className="fmm-dialog__actions">
        <button type="button" className="fo-btn fo-btn--secondary" onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button type="button" className="fo-btn fo-btn--primary" onClick={() => void save()} disabled={busy || !departmentId}>
          {busy ? "Adding…" : "Add"}
        </button>
      </div>
    </Dialog>
  );
}
