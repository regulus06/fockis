import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { LockKeyhole, X } from "lucide-react";

import { useFockisTranslation } from "../../i18n/useFockisTranslation";
import { getToken } from "../../utils/auth";
import { errCode, errMessage, familyApi, type FamilyMe, type FeatureKey } from "./familyApi";
import { FAMILY_LOCALES, familyText, type FamilyText, type FT } from "./familyI18n";

export function useFamilyText() {
  const { language } = useFockisTranslation();
  const t = useMemo(() => familyText(language), [language]);
  const locale = FAMILY_LOCALES[language];
  const date = useCallback(
    (v: string | null | undefined, withTime = false) => {
      if (!v) return "";
      const d = new Date(v);
      return Number.isNaN(d.getTime()) ? "" : d.toLocaleString(locale, withTime ? { dateStyle: "medium", timeStyle: "short" } : { dateStyle: "medium" });
    },
    [locale],
  );
  return { t, date, language };
}

export const featureLabel = (t: FT, f: string) => t(`f_${f}` as keyof FamilyText);

/* ------------------------------------------------------------------ shared /family/me (one request for the card, the gate and the center) */

let cache: { at: number; data: FamilyMe | null } | null = null;
let inflight: Promise<FamilyMe | null> | null = null;
const listeners = new Set<(d: FamilyMe | null) => void>();

export function setFamilyMe(d: FamilyMe | null) {
  cache = { at: Date.now(), data: d };
  listeners.forEach((l) => l(d));
}

export async function loadFamilyMe(force = false): Promise<FamilyMe | null> {
  if (!getToken()) return null;
  if (!force && cache && Date.now() - cache.at < 60_000) return cache.data;
  if (!inflight) {
    inflight = familyApi
      .me()
      .then((d) => (setFamilyMe(d), d))
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

export function useFamilyMe() {
  const [data, setData] = useState<FamilyMe | null>(cache?.data ?? null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(!cache);
  const reload = useCallback(async (force = true) => {
    setLoading(true);
    setError(false);
    try {
      setData(await loadFamilyMe(force));
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    listeners.add(setData);
    void reload(false);
    return () => {
      listeners.delete(setData);
    };
  }, [reload]);
  return { data, error, loading, reload };
}

/* ------------------------------------------------------------------ password confirmation for sensitive guardian actions */

function ReauthDialog({ t, onDone, onCancel }: { t: FT; onDone: () => void; onCancel: () => void }) {
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const first = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    first.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onCancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onCancel]);
  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      await familyApi.reauthenticate(password, code || undefined);
      onDone();
    } catch {
      setError(t("ra_wrong"));
    } finally {
      setBusy(false);
    }
  };
  // Rendered at the end of <body> so it never sits inside another form.
  return createPortal(
    <div className="fk-fam-modal" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && !busy && onCancel()}>
      <form
        className="fk-fam-modal__box"
        role="dialog"
        aria-modal="true"
        aria-labelledby="fk-fam-ra-title"
        onSubmit={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (password && !busy) void submit();
        }}
      >
        <div className="fk-fam-modal__head">
          <h2 id="fk-fam-ra-title">
            <LockKeyhole size={18} aria-hidden="true" /> {t("ra_title")}
          </h2>
          <button type="button" className="fk-fam-icon" onClick={onCancel} aria-label={t("close")} disabled={busy}>
            <X size={18} />
          </button>
        </div>
        <p className="fk-fam-muted">{t("ra_text")}</p>
        <label className="fk-fam-field">
          <span>{t("ra_password")}</span>
          <input ref={first} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <label className="fk-fam-field">
          <span>{t("ra_code")}</span>
          <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
        </label>
        {error && (
          <p className="fk-fam-error" role="alert">
            {error}
          </p>
        )}
        <div className="fk-fam-actions">
          <button type="button" className="fk-fam-btn fk-fam-btn--ghost" onClick={onCancel} disabled={busy}>
            {t("cancel")}
          </button>
          <button type="submit" className="fk-fam-btn" disabled={busy || !password}>
            {busy ? t("saving") : t("confirm")}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}

/** Runs an action; if the server asks for a fresh password check, shows the dialog and retries once. */
export function useReauthRunner(t: FT) {
  const [pending, setPending] = useState<null | { run: () => Promise<void>; reject: (e: unknown) => void }>(null);
  const run = useCallback(
    (action: () => Promise<void>) =>
      new Promise<void>((resolve, reject) => {
        action().then(resolve, (e) => {
          if (errCode(e) === "REAUTH_REQUIRED") setPending({ run: () => action().then(resolve, reject), reject });
          else reject(e);
        });
      }),
    [],
  );
  const dialog = pending ? (
    <ReauthDialog
      t={t}
      onDone={() => {
        const p = pending;
        setPending(null);
        void p.run();
      }}
      onCancel={() => {
        pending.reject(Object.assign(new Error("cancelled"), { cancelled: true }));
        setPending(null);
      }}
    />
  ) : null;
  return { run, dialog };
}

/** Localised message for an API error (known codes), else the server's text. */
export function familyError(t: FT, e: unknown) {
  if ((e as { cancelled?: boolean })?.cancelled) return "";
  const code = errCode(e);
  if (code === "DOB_NEEDED") return t("unknownAge");
  if (code === "ADULTS_ONLY") return t("notEligible");
  if (code === "REAUTH_REQUIRED") return t("ra_text");
  return errMessage(e, t("failed"));
}

export function Notice({ kind, children }: { kind: "ok" | "error" | "info"; children: ReactNode }) {
  if (!children) return null;
  return (
    <p className={`fk-fam-notice fk-fam-notice--${kind}`} role={kind === "error" ? "alert" : "status"}>
      {children}
    </p>
  );
}

export type { FeatureKey };
