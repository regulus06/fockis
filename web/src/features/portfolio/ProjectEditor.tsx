import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Check, Eye, ImageIcon, Loader2, Minus, Plus, Trash2 } from "lucide-react";

import { bytes, errorCode, errorText, portfolioApi, type Item, type Lean, type PFile } from "./portfolioApi";
import { Area, Confirm, FileUploader, LABEL, ScanTag, SecretsWarning, Select, Text, Toggle, useStudio } from "./studioShared";

const LIST_FIELDS = ["tools", "skills", "tags", "contributors"] as const;

/** Server data → editable form (comma lists as text so typing a comma isn't lost). */
function toForm(d: Lean): Lean {
  const f: Lean = { ...d };
  for (const k of LIST_FIELDS) f[k] = Array.isArray(d[k]) ? d[k].join(", ") : (d[k] ?? "");
  f.ipTable = Array.isArray(d.ipTable) && d.ipTable.length ? d.ipTable : [["Device", "Interface", "IP address", "Subnet mask", "Gateway"]];
  f.links = Array.isArray(d.links) ? d.links : [];
  f.customSections = Array.isArray(d.customSections) ? d.customSections : [];
  return f;
}

const DOC_FIELDS: [string, string, number][] = [
  ["description", "Overview", 6],
  ["objectives", "Objectives", 4],
  ["scenario", "Scenario", 4],
  ["environment", "Environment", 3],
  ["requirements", "Requirements", 3],
  ["implementation", "Implementation", 6],
  ["testing", "Testing and verification", 5],
  ["results", "Results", 4],
  ["troubleshooting", "Troubleshooting", 4],
  ["challenges", "Challenges", 3],
  ["lessons", "Lessons learned", 3],
  ["conclusion", "Conclusion", 3],
];
const LAB_FIELDS: [string, string, number][] = [
  ["topology", "Network topology", 4],
  ["vlans", "VLAN configuration", 4],
  ["deviceConfig", "Device configuration", 6],
  ["routing", "Routing", 4],
  ["firewallRules", "Firewall rules", 4],
  ["acls", "Access control lists", 4],
  ["findings", "Security findings", 4],
  ["remediation", "Remediation", 4],
  ["verification", "Final verification", 4],
];

/** /portfolio/studio/item/:id — project or lab, saved automatically. */
export default function ProjectEditor() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const { p, refresh } = useStudio();
  const [item, setItem] = useState<Item | null>(null);
  const [form, setForm] = useState<Lean | null>(null);
  const [files, setFiles] = useState<PFile[]>([]);
  const [loadError, setLoadError] = useState("");
  const [save, setSave] = useState<"saved" | "dirty" | "saving" | "error">("saved");
  const [saveError, setSaveError] = useState("");
  const [labOpen, setLabOpen] = useState(false);
  const [confirm, setConfirm] = useState<null | "publish" | "delete">(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const pending = useRef<Lean | null>(null);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    setItem(null);
    setForm(null);
    portfolioApi.item(id).then(
      (it) => {
        setItem(it);
        setForm(toForm(it.data));
        setLabOpen(it.kind === "lab" || LAB_FIELDS.some(([k]) => it.data[k]));
      },
      (e) => setLoadError(errorText(e, "This project couldn't be opened.")),
    );
    portfolioApi.files({ itemId: id }).then(setFiles, () => setFiles([]));
  }, [id]);

  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    const data = pending.current;
    if (!data) return true;
    pending.current = null;
    setSave("saving");
    try {
      const it = await portfolioApi.updateItem(id, { data });
      setItem(it);
      setSave(pending.current ? "dirty" : "saved");
      setSaveError("");
      return true;
    } catch (e) {
      pending.current = pending.current ?? data;
      setSave("error");
      setSaveError(errorText(e, "Couldn't save. Your changes are still here."));
      return false;
    }
  }, [id]);

  // Unsaved-change guard for closing or reloading the tab.
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (save !== "saved") {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [save]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const change = (patch: Lean) => {
    setForm((f) => {
      const next = { ...(f ?? {}), ...patch };
      pending.current = next;
      return next;
    });
    setSave("dirty");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), 1200);
  };
  const set = (k: string) => (v: unknown) => change({ [k]: v });

  const leave = async (to: string) => {
    if (save !== "saved" && !(await flush()) && !window.confirm("Your latest changes couldn't be saved. Leave anyway?")) return;
    navigate(to);
  };

  const meta = async (patch: Lean) => {
    setBusy(true);
    setActionError("");
    try {
      await flush();
      setItem(await portfolioApi.updateItem(id, patch));
      void refresh();
    } catch (e) {
      setActionError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const publish = async (confirmed: boolean) => {
    setBusy(true);
    setActionError("");
    try {
      await flush();
      setItem(await portfolioApi.publishItem(id, confirmed));
      setConfirm(null);
      void refresh();
    } catch (e) {
      if (errorCode(e) === "CONFIRM_REQUIRED") setConfirm("publish");
      else setActionError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const unpublish = async () => {
    setBusy(true);
    try {
      setItem(await portfolioApi.unpublishItem(id));
      void refresh();
    } catch (e) {
      setActionError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      window.clearTimeout(timer.current);
      pending.current = null;
      await portfolioApi.deleteItem(id);
      setSave("saved");
      void refresh();
      navigate(item?.kind === "lab" ? "/portfolio/studio/labs" : "/portfolio/studio/projects");
    } catch (e) {
      setActionError(errorText(e));
      setBusy(false);
    }
  };

  const updateFile = async (f: PFile, patch: Lean) => {
    try {
      const nf = await portfolioApi.updateFile(f.id, patch);
      setFiles((fs) => fs.map((x) => (x.id === f.id ? nf : x)));
    } catch (e) {
      setActionError(errorText(e));
    }
  };
  const deleteFile = async (f: PFile) => {
    if (!window.confirm(`Delete ${f.name}? This can't be undone.`)) return;
    try {
      await portfolioApi.deleteFile(f.id);
      setFiles((fs) => fs.filter((x) => x.id !== f.id));
      if (form?.coverFileId === f.id) change({ coverFileId: "" });
      void refresh();
    } catch (e) {
      setActionError(errorText(e));
    }
  };

  if (loadError)
    return (
      <div className="pf-studio__page">
        <p className="pf-error">{loadError}</p>
        <Link to="/portfolio/studio/projects" className="pf-link">
          Back to projects
        </Link>
      </div>
    );
  if (!item || !form) return <p className="pf-loading">Loading…</p>;

  const backTo = item.kind === "lab" ? "/portfolio/studio/labs" : "/portfolio/studio/projects";
  const images = files.filter((f) => /^image\//.test(f.mime));
  const table: string[][] = form.ipTable;
  const setCell = (r: number, c: number, v: string) => change({ ipTable: table.map((row, i) => (i === r ? row.map((x, j) => (j === c ? v : x)) : row)) });

  return (
    <div className="pf-studio__page pf-editor">
      <div className="pf-editor__bar">
        <button type="button" className="pf-link" onClick={() => void leave(backTo)}>
          <ArrowLeft size={16} aria-hidden="true" /> {item.kind === "lab" ? "Labs" : "Projects"}
        </button>
        <span className={`pf-savestate pf-savestate--${save}`} aria-live="polite">
          {save === "saving" ? (
            <>
              <Loader2 size={14} className="pf-spin" aria-hidden="true" /> Saving…
            </>
          ) : save === "dirty" ? (
            "Unsaved changes"
          ) : save === "error" ? (
            saveError
          ) : (
            <>
              <Check size={14} aria-hidden="true" /> Saved
            </>
          )}
        </span>
        {save === "error" && (
          <button type="button" className="pf-link" onClick={() => void flush()}>
            Retry
          </button>
        )}
        <span className="pf-grow" />
        <Link to={`/portfolio/${p.username}/projects/${item.slug}`} className="pf-btn pf-btn--outline pf-btn--sm" onClick={(e) => save !== "saved" && (e.preventDefault(), void leave(`/portfolio/${p.username}/projects/${item.slug}`))}>
          <Eye size={15} aria-hidden="true" /> View page
        </Link>
        {item.published ? (
          <>
            <button type="button" className="pf-btn pf-btn--outline pf-btn--sm" onClick={() => void unpublish()} disabled={busy}>
              Unpublish
            </button>
            {p.status === "published" && (
              <button type="button" className="pf-btn pf-btn--primary pf-btn--sm" onClick={() => setConfirm("publish")} disabled={busy}>
                Update public page
              </button>
            )}
          </>
        ) : (
          <button type="button" className="pf-btn pf-btn--primary pf-btn--sm" onClick={() => void publish(false)} disabled={busy || item.status === "archived"}>
            Publish
          </button>
        )}
      </div>
      <h1 className="pf-studio__title">{form.title || "Untitled"}</h1>
      <p className="pf-muted">
        {item.published ? (p.status === "published" ? "Published — visible on your portfolio." : "Marked to publish — visible once your portfolio is published.") : "Not published — only you can see it."}
        {item.published && p.status === "published" && " Edits here are saved privately; publish again to update the public page."}
      </p>
      {actionError && (
        <p className="pf-error" role="alert">
          {actionError}
        </p>
      )}

      <div className="pf-editor__grid">
        <div className="pf-editor__main">
          <section className="pf-panel">
            <h2>Basics</h2>
            <Text label="Title *" value={form.title} max={140} onChange={set("title")} />
            <Text label="Short summary" value={form.summary} max={300} onChange={set("summary")} hint="Shown on project cards (up to 300 characters)." />
            <div className="pf-form2">
              <Select label="Type" value={form.type} options={LABEL.type} onChange={set("type")} />
              <Select label="Difficulty" value={form.difficulty} options={LABEL.difficulty} onChange={set("difficulty")} blank="—" />
              <Text label="Start date" type="month" value={form.startDate?.slice(0, 7)} onChange={set("startDate")} />
              <Text label="Completion date" type="month" value={form.completionDate?.slice(0, 7)} onChange={set("completionDate")} />
              <Text label="Course or project number" value={form.number} max={30} onChange={set("number")} />
              <Text label="Category" value={form.category} max={80} onChange={set("category")} />
            </div>
            <Text label="Tools (comma separated)" value={form.tools} max={900} onChange={set("tools")} placeholder="Cisco Packet Tracer, Wireshark" />
            <Text label="Skills demonstrated (comma separated)" value={form.skills} max={900} onChange={set("skills")} />
            <Text label="Tags (comma separated)" value={form.tags} max={500} onChange={set("tags")} />
            <Text label="Team members (comma separated)" value={form.contributors} max={900} onChange={set("contributors")} />
          </section>

          <section className="pf-panel">
            <h2>Documentation</h2>
            <p className="pf-muted">
              Plain text. Use <code>## Heading</code>, <code>- list items</code>, <code>**bold**</code>, <code>`inline code`</code> and <code>```</code> fences for command blocks.
            </p>
            <SecretsWarning />
            {DOC_FIELDS.slice(0, 6).map(([k, label, rows]) => (
              <Area key={k} label={label} value={form[k]} rows={rows} onChange={set(k)} mono={false} />
            ))}
            <Area label="Configuration commands" value={form.commands} rows={8} onChange={set("commands")} mono hint="Remove passwords, secrets and keys before saving." />
            {DOC_FIELDS.slice(6).map(([k, label, rows]) => (
              <Area key={k} label={label} value={form[k]} rows={rows} onChange={set(k)} />
            ))}
          </section>

          <section className="pf-panel">
            <div className="pf-panel__head">
              <h2>Lab evidence</h2>
              <Toggle label="Show lab sections" checked={labOpen} onChange={setLabOpen} />
            </div>
            {labOpen && (
              <>
                {LAB_FIELDS.map(([k, label, rows]) => (
                  <Area key={k} label={label} value={form[k]} rows={rows} onChange={set(k)} mono={k === "deviceConfig" || k === "acls" || k === "firewallRules"} />
                ))}
                <h3>IP addressing table</h3>
                <div className="pf-tablewrap">
                  <table className="pf-table pf-table--edit">
                    <tbody>
                      {table.map((row, r) => (
                        <tr key={r}>
                          {row.map((c, j) => (
                            <td key={j}>
                              <input value={c} maxLength={120} aria-label={r === 0 ? `Column ${j + 1} heading` : `Row ${r} column ${j + 1}`} onChange={(e) => setCell(r, j, e.target.value)} className={r === 0 ? "is-head" : undefined} />
                            </td>
                          ))}
                          <td>
                            {r > 0 && (
                              <button type="button" className="pf-icon-btn" aria-label={`Remove row ${r}`} onClick={() => change({ ipTable: table.filter((_, i) => i !== r) })}>
                                <Minus size={15} />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="pf-actions pf-actions--start">
                  <button type="button" className="pf-btn pf-btn--outline pf-btn--sm" disabled={table.length >= 60} onClick={() => change({ ipTable: [...table, table[0].map(() => "")] })}>
                    <Plus size={15} aria-hidden="true" /> Add row
                  </button>
                  <button type="button" className="pf-btn pf-btn--outline pf-btn--sm" disabled={table[0].length >= 6} onClick={() => change({ ipTable: table.map((r, i) => [...r, i === 0 ? "Column" : ""]) })}>
                    <Plus size={15} aria-hidden="true" /> Add column
                  </button>
                  <button type="button" className="pf-btn pf-btn--outline pf-btn--sm" disabled={table[0].length <= 1} onClick={() => change({ ipTable: table.map((r) => r.slice(0, -1)) })}>
                    <Minus size={15} aria-hidden="true" /> Remove last column
                  </button>
                </div>
              </>
            )}
          </section>

          <section className="pf-panel">
            <h2>Custom sections</h2>
            {(form.customSections as Lean[]).map((s, i) => (
              <div key={i} className="pf-subcard">
                <Text label="Heading" value={s.title} max={80} onChange={(v) => change({ customSections: form.customSections.map((x: Lean, j: number) => (j === i ? { ...x, title: v } : x)) })} />
                <Area label="Text" value={s.body} rows={4} onChange={(v) => change({ customSections: form.customSections.map((x: Lean, j: number) => (j === i ? { ...x, body: v } : x)) })} />
                <button type="button" className="pf-link pf-link--danger" onClick={() => change({ customSections: form.customSections.filter((_: Lean, j: number) => j !== i) })}>
                  <Trash2 size={14} aria-hidden="true" /> Remove section
                </button>
              </div>
            ))}
            <button type="button" className="pf-btn pf-btn--outline pf-btn--sm" disabled={form.customSections.length >= 10} onClick={() => change({ customSections: [...form.customSections, { title: "", body: "" }] })}>
              <Plus size={15} aria-hidden="true" /> Add section
            </button>
            <p className="pf-muted">A section needs a heading and text to be saved.</p>
          </section>
        </div>

        <aside className="pf-editor__side">
          <section className="pf-panel">
            <h2>Status</h2>
            <Select label="Progress" value={item.status} options={LABEL.status} onChange={(v) => void meta({ status: v })} />
            <Toggle
              label="Visible on portfolio"
              checked={item.visibility === "public"}
              onChange={(v) => void meta({ visibility: v ? "public" : "private" })}
              hint="Turning this off hides the project immediately, even if published."
              disabled={busy}
            />
          </section>

          <section className="pf-panel">
            <h2>Files</h2>
            <p className="pf-muted">Images are re-encoded by Fockis and can be shown publicly. Other files stay visible only to you until Fockis's security check is available.</p>
            <FileUploader meta={{ itemId: id, category: item.kind === "lab" ? "lab_file" : "documentation", visibility: "public" }} onUploaded={(f) => setFiles((fs) => [f, ...fs])} />
            <ul className="pf-filelist">
              {files.map((f) => (
                <li key={f.id}>
                  <div className="pf-filelist__top">
                    <strong title={f.name}>{f.name}</strong>
                    <small className="pf-muted">{bytes(f.size)}</small>
                  </div>
                  <ScanTag f={f} />
                  <input aria-label={`Description for ${f.name}`} placeholder="Description" defaultValue={f.description} maxLength={300} onBlur={(e) => e.target.value !== f.description && void updateFile(f, { description: e.target.value })} />
                  <div className="pf-filelist__row">
                    <select aria-label={`Category for ${f.name}`} value={f.category} onChange={(e) => void updateFile(f, { category: e.target.value })}>
                      {Object.entries(LABEL.fileCategory).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                    <Toggle label="Public" checked={f.visibility === "public"} onChange={(v) => void updateFile(f, { visibility: v ? "public" : "private" })} />
                    <Toggle label="Download" checked={f.allowDownload} onChange={(v) => void updateFile(f, { allowDownload: v })} />
                    <button type="button" className="pf-icon-btn" aria-label={`Delete ${f.name}`} onClick={() => void deleteFile(f)}>
                      <Trash2 size={16} />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
            {!files.length && <p className="pf-muted">No files yet.</p>}
          </section>

          <section className="pf-panel">
            <h2>Cover image</h2>
            <p className="pf-muted">Shown on your project card and at the top of the project page. Without a choice, your first image is used.</p>
            <FileUploader
              meta={{ itemId: id, category: "cover", visibility: "public" }}
              accept=".png,.jpg,.jpeg,.webp"
              label="Upload cover image"
              multiple={false}
              onUploaded={(f) => {
                setFiles((fs) => [f, ...fs]);
                change({ coverFileId: f.id });
              }}
            />
            {images.length > 0 && (
              <div className="pf-coverpick" role="radiogroup" aria-label="Cover image">
                <button type="button" role="radio" aria-checked={!form.coverFileId} className={!form.coverFileId ? "is-on" : undefined} onClick={() => change({ coverFileId: "" })}>
                  <span className="pf-coverpick__auto" aria-hidden="true">
                    <ImageIcon size={18} />
                  </span>
                  Automatic
                </button>
                {images.map((f) => (
                  <button key={f.id} type="button" role="radio" aria-checked={form.coverFileId === f.id} className={form.coverFileId === f.id ? "is-on" : undefined} onClick={() => change({ coverFileId: f.id })} title={f.name}>
                    <CoverThumb file={f} />
                    <span>{f.name}</span>
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="pf-panel">
            <h2>Links</h2>
            {(form.links as Lean[]).map((l, i) => (
              <div key={i} className="pf-linkrow">
                <input aria-label="Link label" placeholder="Label" value={l.label} maxLength={60} onChange={(e) => change({ links: form.links.map((x: Lean, j: number) => (j === i ? { ...x, label: e.target.value } : x)) })} />
                <input aria-label="Link address" placeholder="https://" value={l.url} maxLength={500} onChange={(e) => change({ links: form.links.map((x: Lean, j: number) => (j === i ? { ...x, url: e.target.value } : x)) })} />
                <button type="button" className="pf-icon-btn" aria-label="Remove link" onClick={() => change({ links: form.links.filter((_: Lean, j: number) => j !== i) })}>
                  <Minus size={15} />
                </button>
              </div>
            ))}
            <button type="button" className="pf-btn pf-btn--outline pf-btn--sm" disabled={form.links.length >= 10} onClick={() => change({ links: [...form.links, { label: "", url: "" }] })}>
              <Plus size={15} aria-hidden="true" /> Add link
            </button>
            <Text label="YouTube demonstration" value={form.videoUrl} max={500} onChange={set("videoUrl")} placeholder="https://www.youtube.com/watch?v=…" hint="Only YouTube links are embedded." />
          </section>

          <section className="pf-panel pf-panel--danger">
            <h2>Delete</h2>
            <button type="button" className="pf-btn pf-btn--danger pf-btn--sm" onClick={() => setConfirm("delete")}>
              <Trash2 size={15} aria-hidden="true" /> Delete {item.kind === "lab" ? "lab" : "project"}
            </button>
          </section>
        </aside>
      </div>

      {confirm === "publish" && (
        <Confirm title={item.published ? "Update the public page?" : "Publish this project?"} confirmLabel={item.published ? "Update" : "Publish"} busy={busy} onClose={() => setConfirm(null)} onConfirm={() => void publish(true)}>
          <p>“{form.title}” and its public files will be visible on your portfolio at fockis.com/portfolio/{p.username}.</p>
        </Confirm>
      )}
      {confirm === "delete" && (
        <Confirm title="Delete this project?" confirmLabel="Delete" danger busy={busy} onClose={() => setConfirm(null)} onConfirm={() => void remove()}>
          <p>“{form.title}” will be removed from your portfolio. Its files stay in your Media Library. This can't be undone.</p>
        </Confirm>
      )}
    </div>
  );
}

/** Small preview of an uploaded image (owner-only signed link). */
function CoverThumb({ file }: { file: PFile }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let live = true;
    portfolioApi.fileUrl(file.id).then(
      (r) => live && setSrc(r.url),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [file.id]);
  return src ? <img src={src} alt="" className="pf-coverpick__thumb" /> : <span className="pf-coverpick__thumb" aria-hidden="true" />;
}
