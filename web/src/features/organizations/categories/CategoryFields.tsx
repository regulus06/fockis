/**
 * CategoryFields.tsx — renders the fields of the category configuration
 * (creation fields, record fields). Used by the creation wizard, Website &
 * features settings, the records manager and the Showcase demos.
 */

import { Check } from "lucide-react";
import type { FieldDef } from "./categoryConfig";
import "./categoryFields.scss";

function toLocalInput(v: unknown): string {
  if (!v) return "";
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export default function CategoryFields({
  fields,
  values,
  onChange,
  disabled = false,
  idPrefix = "cf",
}: {
  fields: FieldDef[];
  values: Record<string, unknown>;
  onChange: (next: Record<string, unknown>) => void;
  disabled?: boolean;
  idPrefix?: string;
}): React.JSX.Element {
  const set = (k: string, v: unknown) => onChange({ ...values, [k]: v });
  return (
    <div className="fkcf">
      {fields.map((f) => {
        const id = `${idPrefix}-${f.key}`;
        const v = values[f.key];
        const label = (
          <span className="fkcf__label">
            {f.label}
            {f.required ? " *" : ""}
            {f.private && <small> · private (not shown on your website)</small>}
          </span>
        );
        if (f.type === "multi") {
          const cur = Array.isArray(v) ? (v as string[]) : [];
          return (
            <fieldset key={f.key} className="fkcf__field fkcf__field--wide">
              <legend>{label}</legend>
              <div className="fkcf__chips">
                {f.options?.map((o) => {
                  const on = cur.includes(o);
                  return (
                    <button key={o} type="button" disabled={disabled} aria-pressed={on} className={on ? "is-on" : ""} onClick={() => set(f.key, on ? cur.filter((x) => x !== o) : [...cur, o])}>
                      {on && <Check aria-hidden="true" />} {o}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          );
        }
        return (
          <label key={f.key} htmlFor={id} className={"fkcf__field" + (f.type === "textarea" ? " fkcf__field--wide" : "")}>
            {label}
            {f.type === "select" ? (
              <select id={id} disabled={disabled} required={f.required} value={String(v ?? "")} onChange={(e) => set(f.key, e.target.value || undefined)}>
                <option value="">—</option>
                {f.options?.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            ) : f.type === "textarea" ? (
              <textarea id={id} rows={4} disabled={disabled} required={f.required} maxLength={f.max} placeholder={f.placeholder} value={String(v ?? "")} onChange={(e) => set(f.key, e.target.value)} />
            ) : (
              <input
                id={id}
                disabled={disabled}
                required={f.required}
                type={f.type === "money" || f.type === "number" ? "number" : f.type === "datetime" ? "datetime-local" : f.type === "url" ? "url" : f.type === "date" ? "date" : f.type === "time" ? "time" : "text"}
                step={f.type === "money" ? "0.01" : f.type === "number" ? "any" : undefined}
                min={f.type === "money" ? 0 : undefined}
                maxLength={f.type === "text" || f.type === "url" ? f.max : undefined}
                placeholder={f.placeholder ?? (f.type === "url" ? "https://" : undefined)}
                value={f.type === "datetime" ? toLocalInput(v) : String(v ?? "")}
                onChange={(e) => {
                  const raw = e.target.value;
                  if (f.type === "datetime") set(f.key, raw ? new Date(raw).toISOString() : undefined);
                  else if (f.type === "number" || f.type === "money") set(f.key, raw === "" ? undefined : Number(raw));
                  else set(f.key, raw);
                }}
              />
            )}
          </label>
        );
      })}
    </div>
  );
}
