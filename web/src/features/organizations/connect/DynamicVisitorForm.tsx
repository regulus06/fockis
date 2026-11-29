/**
 * DynamicVisitorForm — renders any Fockis Connect form from its field list
 * (text, email, phone, number, date, time, select, radio, checkboxes,
 * country, branch, service, consent, headings, info blocks, conditional
 * questions). Nothing here is specific to one kind of organization.
 */

import { useMemo } from "react";

import { countryOptions } from "../../events/utils/countries";
import type { ConnectField, ConnectForm } from "./connectApi";

export type Answers = Record<string, unknown>;

export function fieldShown(field: ConnectField, answers: Answers): boolean {
  if (field.mode === "hidden") return false;
  if (!field.showIf) return true;
  const v = answers[field.showIf.field];
  return Array.isArray(v) ? v.map(String).includes(field.showIf.value) : String(v ?? "") === field.showIf.value;
}

/** Client-side check (the server checks again). */
export function validateClient(form: ConnectForm, answers: Answers): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const f of form.fields) {
    if (!fieldShown(f, answers) || f.type === "info" || f.type === "heading") continue;
    const v = answers[f.id];
    const empty = v === undefined || v === "" || v === null || (Array.isArray(v) && v.length === 0) || (f.type === "consent" && v !== true);
    if (f.mode === "required" && empty) {
      errors[f.id] = f.type === "consent" ? "Please confirm." : `${f.label} is required.`;
      continue;
    }
    if (empty) continue;
    if (f.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v))) errors[f.id] = "Enter a valid email address.";
    if (f.type === "phone" && !/^\+?[0-9 ().-]{6,25}$/.test(String(v))) errors[f.id] = "Enter a valid phone number (include the country code).";
    if (f.type === "number") {
      const n = Number(v);
      if (!Number.isInteger(n) || (f.min !== undefined && n < f.min) || (f.max !== undefined && n > f.max)) errors[f.id] = `Enter a number${f.max !== undefined ? ` up to ${f.max}` : ""}.`;
    }
  }
  return errors;
}

interface Props {
  form: ConnectForm;
  answers: Answers;
  errors: Record<string, string>;
  onChange: (id: string, value: unknown) => void;
  disabled?: boolean;
}

/** Fields that sit side by side on wide screens. */
const HALF = new Set(["firstName", "lastName", "email", "phone", "country", "city", "visitDate", "branchId", "company", "jobTitle", "sport", "team"]);

export default function DynamicVisitorForm({ form, answers, errors, onChange, disabled }: Props) {
  const countries = useMemo(() => countryOptions(), []);
  const branchId = typeof answers.branchId === "string" ? answers.branchId : "";
  const services = useMemo(() => {
    const b = form.branches.find((x) => x.id === branchId);
    return b ? b.services : [...new Set(form.branches.flatMap((x) => x.services))];
  }, [form.branches, branchId]);

  return (
    <div className="fcn-fields">
      {form.fields.map((f) => {
        if (!fieldShown(f, answers)) return null;
        const id = `fcn-${f.id}`;
        const err = errors[f.id];
        const req = f.mode === "required";
        const describedBy = [f.help ? `${id}-help` : "", err ? `${id}-err` : ""].filter(Boolean).join(" ") || undefined;
        const label = (
          <span className="fcn-label">
            {f.label}
            {req && f.type !== "consent" && (
              <span className="fcn-req" aria-hidden="true">
                {" "}
                *
              </span>
            )}
          </span>
        );
        const after = (
          <>
            {f.help && f.type !== "info" && (
              <small id={`${id}-help`} className="fcn-help">
                {f.help}
              </small>
            )}
            {err && (
              <small id={`${id}-err`} className="fcn-err" role="alert">
                {err}
              </small>
            )}
          </>
        );
        const common = { id, disabled, "aria-invalid": err ? true : undefined, "aria-describedby": describedBy, required: req };
        const value = answers[f.id];

        switch (f.type) {
          case "heading":
            return (
              <h3 key={f.id} className="fcn-heading">
                {f.label}
              </h3>
            );
          case "info":
            return (
              <div key={f.id} className="fcn-info" role="note">
                <strong>{f.label}</strong>
                {f.help && <p>{f.help}</p>}
              </div>
            );
          case "textarea":
            return (
              <label key={f.id} className="fcn-field fcn-field--full" htmlFor={id}>
                {label}
                <textarea {...common} rows={3} maxLength={f.max ?? 1000} placeholder={f.placeholder} value={String(value ?? "")} onChange={(e) => onChange(f.id, e.target.value)} />
                {after}
              </label>
            );
          case "radio":
            return (
              <fieldset key={f.id} className="fcn-field fcn-field--full fcn-choices" aria-describedby={describedBy} aria-invalid={err ? true : undefined}>
                <legend>{label}</legend>
                {f.options?.map((o) => (
                  <label key={o.value} className="fcn-choice">
                    <input type="radio" name={id} value={o.value} checked={value === o.value} disabled={disabled} onChange={() => onChange(f.id, o.value)} />
                    <span>{o.label}</span>
                  </label>
                ))}
                {after}
              </fieldset>
            );
          case "checkboxes": {
            const list = Array.isArray(value) ? (value as string[]) : [];
            return (
              <fieldset key={f.id} className="fcn-field fcn-field--full fcn-choices fcn-choices--grid" aria-describedby={describedBy}>
                <legend>{label}</legend>
                {f.options?.map((o) => (
                  <label key={o.value} className="fcn-choice">
                    <input
                      type="checkbox"
                      value={o.value}
                      checked={list.includes(o.value)}
                      disabled={disabled}
                      onChange={(e) => onChange(f.id, e.target.checked ? [...list, o.value] : list.filter((x) => x !== o.value))}
                    />
                    <span>{o.label}</span>
                  </label>
                ))}
                {after}
              </fieldset>
            );
          }
          case "consent":
            return (
              <div key={f.id} className="fcn-field fcn-field--full">
                <label className="fcn-choice fcn-consent">
                  <input id={id} type="checkbox" checked={value === true} disabled={disabled} aria-describedby={describedBy} onChange={(e) => onChange(f.id, e.target.checked)} />
                  <span>{f.label}</span>
                </label>
                {after}
              </div>
            );
          case "select":
          case "country":
          case "branch":
          case "service": {
            const options =
              f.type === "select"
                ? (f.options ?? [])
                : f.type === "country"
                  ? countries.map((c) => ({ value: c.code, label: c.name }))
                  : f.type === "branch"
                    ? form.branches.map((b) => ({ value: b.id, label: b.name }))
                    : services.map((s) => ({ value: s, label: s }));
            return (
              <label key={f.id} className={`fcn-field ${HALF.has(f.id) ? "" : "fcn-field--full"}`} htmlFor={id}>
                {label}
                <select
                  {...common}
                  value={String(value ?? "")}
                  onChange={(e) => {
                    onChange(f.id, e.target.value);
                    // A different location may not hold the chosen service.
                    if (f.type === "branch" && answers.service) onChange("service", "");
                  }}
                >
                  <option value="">{f.type === "service" ? "Select a service" : f.type === "branch" ? "Select a location" : "Choose…"}</option>
                  {options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
                {after}
              </label>
            );
          }
          default: {
            const type = f.type === "phone" ? "tel" : f.type === "text" ? "text" : f.type;
            return (
              <label key={f.id} className={`fcn-field ${HALF.has(f.id) ? "" : "fcn-field--full"}`} htmlFor={id}>
                {label}
                <input
                  {...common}
                  type={type}
                  inputMode={f.type === "phone" ? "tel" : f.type === "number" ? "numeric" : undefined}
                  autoComplete={
                    f.id === "firstName" ? "given-name" : f.id === "lastName" ? "family-name" : f.type === "email" ? "email" : f.type === "phone" ? "tel" : f.id === "city" ? "address-level2" : "off"
                  }
                  maxLength={f.type === "number" || f.type === "date" ? undefined : (f.max ?? 120)}
                  min={f.type === "number" ? f.min : f.type === "date" && f.id === "visitDate" ? undefined : undefined}
                  max={f.type === "number" ? f.max : f.type === "date" && f.id === "visitDate" ? form.today : undefined}
                  placeholder={f.placeholder ?? (f.type === "phone" ? "+1 555 123 4567" : undefined)}
                  value={String(value ?? "")}
                  onChange={(e) => onChange(f.id, e.target.value)}
                />
                {after}
              </label>
            );
          }
        }
      })}
    </div>
  );
}
