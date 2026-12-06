/**
 * CategoryItemsManager.tsx — manage one kind of category record (services,
 * products, campaigns, matches, players, programs…): list, add, edit,
 * publish / draft, public / members only, delete.
 *
 * Works through an ItemsAdapter: the API (admin page) or local memory
 * (Showcase demonstrations — nothing leaves the browser). The API validates
 * every field again and refuses kinds whose tool is turned off.
 */

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Eye, EyeOff, Loader2, Pencil, Plus, Trash2, X } from "lucide-react";

import CategoryFields from "./CategoryFields";
import { missingRequired, showValue, type ItemsAdapter, type KindDef, type OrgItem } from "./categoryConfig";
import { Alert, EmptyState, errorMessage } from "../ui/orgUi";
import "./categoryAdmin.scss";

interface Draft {
  id?: string;
  title: string;
  fields: Record<string, unknown>;
  status: "published" | "draft";
  visibility: "public" | "members";
}

export default function CategoryItemsManager({ kind, adapter, onChanged }: { kind: KindDef; adapter: ItemsAdapter; onChanged?: () => void }): React.JSX.Element {
  const [rows, setRows] = useState<OrgItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    adapter
      .list(kind.kind)
      .then(setRows)
      .catch((e) => {
        setRows([]);
        setError(errorMessage(e, `${kind.plural} could not be loaded.`));
      });
  }, [adapter, kind]);
  useEffect(load, [load]);

  const cols = kind.fields.filter((f) => f.type !== "textarea" && f.type !== "url").slice(0, 3);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    if (!draft.title.trim()) return setError(`Enter the ${kind.titleLabel.toLowerCase()}.`);
    const missing = missingRequired(kind.fields, draft.fields);
    if (missing.length) return setError(`Fill in: ${missing.map((f) => f.label).join(", ")}.`);
    setBusy(true);
    setError(null);
    try {
      const body = { title: draft.title.trim(), fields: draft.fields, status: draft.status, visibility: draft.visibility };
      if (draft.id) await adapter.update(draft.id, body);
      else await adapter.create({ ...body, kind: kind.kind });
      setNotice(draft.id ? `${kind.label} updated.` : `${kind.label} added.`);
      setDraft(null);
      load();
      onChanged?.();
    } catch (err) {
      setError(errorMessage(err, `The ${kind.label.toLowerCase()} could not be saved.`));
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    setBusy(true);
    try {
      await adapter.remove(id);
      setConfirm(null);
      setNotice(`${kind.label} deleted.`);
      load();
      onChanged?.();
    } catch (err) {
      setError(errorMessage(err, "It could not be deleted."));
    } finally {
      setBusy(false);
    }
  }

  async function toggle(r: OrgItem, patch: Partial<Pick<OrgItem, "status" | "visibility">>) {
    try {
      await adapter.update(r.id, patch);
      load();
      onChanged?.();
    } catch (err) {
      setError(errorMessage(err, "The change could not be saved."));
    }
  }

  return (
    <div className="fkim">
      <div className="fo-pagehead">
        <div>
          <h1>{kind.plural}</h1>
          <p>
            {rows ? `${rows.length} ${rows.length === 1 ? kind.label.toLowerCase() : kind.plural.toLowerCase()}` : "Loading…"} · published ones appear on your website
            {kind.publicDefault ? "" : " (members only by default)"}.
          </p>
        </div>
        <div className="fo-pagehead__actions">
          <button type="button" className="fo-btn fo-btn--primary" onClick={() => (setError(null), setDraft({ title: "", fields: {}, status: "published", visibility: kind.publicDefault ? "public" : "members" }))}>
            <Plus aria-hidden="true" /> Add {kind.label.toLowerCase()}
          </button>
        </div>
      </div>

      {notice && (
        <Alert tone="ok">
          {notice}{" "}
          <button type="button" className="fkim__x" onClick={() => setNotice(null)} aria-label="Dismiss">
            <X aria-hidden="true" />
          </button>
        </Alert>
      )}
      {error && !draft && <Alert>{error}</Alert>}

      {draft && (
        <form className="fo-card fkim__form" onSubmit={save} noValidate>
          <div className="fkim__form-head">
            <h2>{draft.id ? `Edit ${kind.label.toLowerCase()}` : `New ${kind.label.toLowerCase()}`}</h2>
            <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" onClick={() => (setDraft(null), setError(null))}>
              Cancel
            </button>
          </div>
          {error && <Alert>{error}</Alert>}
          <label className="fkcf__field fkim__title">
            <span className="fkcf__label">{kind.titleLabel} *</span>
            <input value={draft.title} maxLength={160} onChange={(e) => setDraft({ ...draft, title: e.target.value })} autoFocus />
          </label>
          <CategoryFields fields={kind.fields} values={draft.fields} onChange={(fields) => setDraft({ ...draft, fields })} idPrefix={`fkim-${kind.kind}`} />
          <div className="fkim__opts">
            <label className="fo-check">
              <input type="checkbox" checked={draft.status === "published"} onChange={(e) => setDraft({ ...draft, status: e.target.checked ? "published" : "draft" })} />
              Published
            </label>
            <label className="fo-check">
              <input type="checkbox" checked={draft.visibility === "members"} onChange={(e) => setDraft({ ...draft, visibility: e.target.checked ? "members" : "public" })} />
              Members only
            </label>
          </div>
          <button type="submit" className="fo-btn fo-btn--primary" disabled={busy}>
            {busy && <Loader2 className="fo-spin" aria-hidden="true" />} Save
          </button>
        </form>
      )}

      {rows && rows.length === 0 && !draft ? (
        <div className="fo-card">
          <EmptyState icon={Plus} title={`No ${kind.plural.toLowerCase()} yet`} text="Add the first one — it appears on your website once published." />
        </div>
      ) : rows && rows.length > 0 ? (
        <div className="fo-card fo-tablewrap">
          <table className="fo-table">
            <thead>
              <tr>
                <th>{kind.titleLabel}</th>
                {cols.map((c) => (
                  <th key={c.key}>{c.label}</th>
                ))}
                <th>Status</th>
                <th>
                  <span className="fo-sr">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <strong>{r.title}</strong>
                  </td>
                  {cols.map((c) => (
                    <td key={c.key}>{showValue(c, r.fields[c.key]) || "—"}</td>
                  ))}
                  <td>
                    <button type="button" className={"fo-badge " + (r.status === "published" ? "fo-badge--ok" : "fo-badge--muted")} onClick={() => toggle(r, { status: r.status === "published" ? "draft" : "published" })} title="Publish / unpublish">
                      {r.status === "published" ? "Published" : "Draft"}
                    </button>{" "}
                    <button type="button" className="fo-badge fo-badge--muted" onClick={() => toggle(r, { visibility: r.visibility === "public" ? "members" : "public" })} title="Public / members only">
                      {r.visibility === "public" ? <Eye aria-hidden="true" /> : <EyeOff aria-hidden="true" />} {r.visibility === "public" ? "Public" : "Members"}
                    </button>
                  </td>
                  <td className="fkim__actions">
                    {confirm === r.id ? (
                      <>
                        <button type="button" className="fo-btn fo-btn--danger fo-btn--sm" disabled={busy} onClick={() => remove(r.id)}>
                          Delete
                        </button>
                        <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" onClick={() => setConfirm(null)}>
                          Keep
                        </button>
                      </>
                    ) : (
                      <>
                        <button type="button" className="fo-iconbtn" aria-label={`Edit ${r.title}`} onClick={() => (setError(null), setDraft({ id: r.id, title: r.title, fields: { ...r.fields }, status: r.status, visibility: r.visibility }))}>
                          <Pencil aria-hidden="true" />
                        </button>
                        <button type="button" className="fo-iconbtn" aria-label={`Delete ${r.title}`} onClick={() => setConfirm(r.id)}>
                          <Trash2 aria-hidden="true" />
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
