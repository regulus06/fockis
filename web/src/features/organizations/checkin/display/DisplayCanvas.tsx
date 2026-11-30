/**
 * DisplayCanvas — the Smart Check-in presentation screen itself. It measures
 * its own box (so the same component fills a TV, a phone, or a small
 * preview frame in the admin) and lays itself out for landscape or portrait
 * and for the Standard, Long-Distance and Maximum modes.
 *
 * It shows only what the server sent: a QR code exists only while
 * attendance is open and disappears as soon as it expires.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Clock, MapPin, QrCode, UserRound, Users, WifiOff } from "lucide-react";

import FockisFMark from "../../ui/FockisFMark";
import { qrMatrix, qrSvgPath } from "../../badges/qr";
import type { DisplaySettings, ScreenStateData } from "../checkinApi";
import { fmtCountdown, fmtDate, fmtTime, t } from "../checkinText";
import "./checkinDisplay.scss";

export interface CanvasProps {
  data: Pick<ScreenStateData, "organization" | "state" | "session" | "next" | "qr">;
  settings: DisplaySettings;
  /** Current time, already corrected to server time. */
  now: number;
  /** Absolute URL encoded in the QR code (only when data.qr is set). */
  qrUrl?: string | null;
  connection?: "live" | "polling" | "lost";
  /** Admin preview of the open layout: a placeholder instead of a real code. */
  placeholderQr?: boolean;
}

function useBox<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [box, setBox] = useState({ w: 1280, h: 720 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const set = () => setBox({ w: Math.max(1, el.clientWidth), h: Math.max(1, el.clientHeight) });
    set();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", set);
      return () => window.removeEventListener("resize", set);
    }
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, box] as const;
}

function QrImage({ text, logoUrl, padding, label }: { text: string; logoUrl?: string | null; padding: number; label: string }) {
  const m = useMemo(() => {
    try {
      return qrMatrix(text);
    } catch {
      return null;
    }
  }, [text]);
  if (!m) return null;
  const size = m.length + padding * 2;
  return (
    <svg viewBox={`0 0 ${size} ${size}`} className="fcd-qr__svg" role="img" aria-label={label} shapeRendering="crispEdges">
      <rect width={size} height={size} fill="#fff" />
      <path d={qrSvgPath(m, padding)} fill="#000" />
      {logoUrl && (
        <g>
          {/* Small centre logo (≈4% of the code) — error correction keeps the code readable. */}
          <rect x={size / 2 - size * 0.1} y={size / 2 - size * 0.1} width={size * 0.2} height={size * 0.2} rx={size * 0.03} fill="#fff" />
          <image href={logoUrl} x={size / 2 - size * 0.085} y={size / 2 - size * 0.085} width={size * 0.17} height={size * 0.17} preserveAspectRatio="xMidYMid meet" />
        </g>
      )}
    </svg>
  );
}

export default function DisplayCanvas({ data, settings: s, now, qrUrl, connection = "live", placeholderQr = false }: CanvasProps): React.JSX.Element {
  const [ref, { w, h }] = useBox<HTMLDivElement>();
  const lang = s.language;
  const session = data.session;
  const tz = session?.timeZone ?? "UTC";
  const portrait = h > w * 1.05;
  const mode = s.mode;
  const u = (Math.min(w, h) / 100) * (s.scale / 100);

  // A code is shown only while the server says attendance is open and it has not expired.
  const qrValid = Boolean(data.qr && qrUrl && new Date(data.qr.expiresAt).getTime() > now);
  const showQr = qrValid || placeholderQr;
  const open = data.state === "open" || data.state === "closing_soon";

  const header = mode === "standard" ? 8 * u : mode === "long_distance" ? 6 * u : 0;
  const footer = mode === "maximum" ? 6 * u : 8 * u;
  const availH = h - header - footer - 4 * u;
  const pct = s.qrSize / 100;
  const sideInfo = !portrait && s.qrPosition !== "center" && mode !== "maximum";
  const maxW = sideInfo ? w * (mode === "standard" ? 0.5 : 0.6) : w * 0.92;
  let side = Math.max(80, Math.min(h * pct, maxW, availH * (sideInfo || mode === "maximum" ? 1 : portrait ? 0.62 : 0.72)));
  // Maximum: beside the text when the screen is wide enough, otherwise above it (text space reserved).
  const maxRow = mode === "maximum" && !portrait && w - Math.min(h * pct, availH) > 38 * u;
  if (mode === "maximum") side = Math.max(80, maxRow ? Math.min(h * pct, availH, w * 0.62) : Math.min(h * pct, w * 0.94, availH - 13 * u));

  const bg = s.showBackground && mode === "standard" ? s.backgroundUrl || data.organization.coverUrl : null;
  const style = {
    ["--u" as string]: `${u}px`,
    ["--p" as string]: s.primaryColor,
    ["--a" as string]: s.secondaryColor,
    ["--bg" as string]: s.backgroundColor,
    ["--tx" as string]: s.textColor,
    ["--name" as string]: String(s.nameSize / 100),
    ["--title" as string]: String(s.titleSize / 100),
    ["--text" as string]: String(s.textSize / 100),
  } as React.CSSProperties;

  const stateLabel =
    data.state === "open"
      ? t(lang, "open")
      : data.state === "closing_soon"
        ? t(lang, "closingSoon")
        : data.state === "closed"
          ? t(lang, "closed")
          : data.state === "upcoming"
            ? t(lang, "upcoming")
            : data.state === "cancelled"
              ? t(lang, "cancelled")
              : data.state === "disabled"
                ? t(lang, "disabled")
                : t(lang, "noSession");

  const next = data.state === "closed" || data.state === "cancelled" || data.state === "no_session" ? data.next[0] : null;
  const upcomingMs = session && data.state === "upcoming" ? new Date(session.opensAt).getTime() - now : 0;

  const qrBox = (
    <div className={`fcd-qr${showQr ? "" : " fcd-qr--state"} fcd-qr--${data.state}`} style={{ width: side, height: side }}>
      {qrValid && qrUrl ? (
        <QrImage text={qrUrl} logoUrl={s.qrLogo ? data.organization.logoUrl : null} padding={s.qrPadding} label={t(lang, "scan")} />
      ) : placeholderQr ? (
        <div className="fcd-qr__placeholder">
          <QrCode aria-hidden="true" />
          <span>QR code appears here while attendance is open</span>
        </div>
      ) : (
        <div className="fcd-qr__statebox">
          {data.state === "upcoming" ? <Clock aria-hidden="true" /> : data.state === "open" || data.state === "closing_soon" ? <QrCode aria-hidden="true" /> : <CheckCircle2 aria-hidden="true" />}
          <b>{open && !qrValid ? t(lang, "codeRefreshing") : stateLabel}</b>
          {data.state === "upcoming" && session && (
            <span>
              {upcomingMs < 48 * 3600_000 ? `${t(lang, "opensIn")} ${fmtCountdown(upcomingMs)}` : `${t(lang, "opensAt")} ${fmtDate(session.opensAt, tz, s)} ${fmtTime(session.opensAt, tz, s)}`}
            </span>
          )}
          {next && (
            <span>
              {t(lang, "next")}: {next.name} · {fmtDate(next.startsAt, next.timeZone, { ...s, dateFormat: "short" })} {fmtTime(next.startsAt, next.timeZone, s)}
            </span>
          )}
          {data.state === "cancelled" && session?.cancelReason && <span>{session.cancelReason}</span>}
        </div>
      )}
    </div>
  );

  const status = (
    <div className={`fcd-status fcd-status--${data.state}`}>
      <span className="fcd-status__dot" aria-hidden="true" />
      <b>{stateLabel}</b>
    </div>
  );
  const closing = open && session ? (
    <span className="fcd-closes">
      {t(lang, "closesAt")} {fmtTime(session.closesAt, tz, s)}
      {data.state === "closing_soon" ? ` · ${fmtCountdown(new Date(session.closesAt).getTime() - now)}` : ""}
    </span>
  ) : null;

  const orgBlock =
    mode === "maximum" ? null : (
      <div className="fcd-orgblock">
        {data.organization.logoUrl && <img src={data.organization.logoUrl} alt="" />}
        <div>
          <h1>{data.organization.name}</h1>
          {s.showLocation && data.organization.location && (
            <span>
              <MapPin aria-hidden="true" /> {data.organization.location}
            </span>
          )}
        </div>
      </div>
    );
  const infoTop = session ? (
    <>
      {orgBlock}
      {mode !== "maximum" && s.welcome && <p className="fcd-welcome">{s.welcome}</p>}
      <h2 className="fcd-title">{session.name}</h2>
      {mode !== "maximum" && (
        <p className="fcd-when">
          {fmtDate(session.startsAt, tz, s)} · {fmtTime(session.startsAt, tz, s)} – {fmtTime(session.endsAt, tz, s)}
        </p>
      )}
    </>
  ) : (
    orgBlock
  );
  const infoBottom =
    session && showQr ? (
      <>
        <p className="fcd-scan">{t(lang, "scan")}</p>
        {mode !== "maximum" && (
          <>
            {mode === "standard" && <p className="fcd-help">{s.instructions || t(lang, "scanHelp")}</p>}
            <div className="fcd-options">
              {session.members && (
                <div className="fcd-option">
                  <UserRound aria-hidden="true" />
                  <div>
                    <b>{t(lang, "members")}</b>
                    <span>{t(lang, "submitPresence")}</span>
                  </div>
                </div>
              )}
              {session.visitors && (
                <div className="fcd-option">
                  <Users aria-hidden="true" />
                  <div>
                    <b>{t(lang, "visitors")}</b>
                    <span>{t(lang, "registerVisit")}</span>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </>
    ) : null;

  const layout = mode === "maximum" ? (maxRow ? "left" : "max") : sideInfo ? (s.qrPosition === "right" ? "right" : "left") : "stack";

  return (
    <div ref={ref} className={`fcd fcd--${mode}${portrait ? " fcd--portrait" : ""}${s.gradient ? " fcd--gradient" : ""}`} style={style}>
      {bg && <div className="fcd-bg" style={{ backgroundImage: `url("${bg.replace(/"/g, "%22")}")`, backgroundPosition: s.imagePosition, opacity: s.backgroundOpacity / 100 }} aria-hidden="true" />}
      <div className="fcd-shade" aria-hidden="true" />

      {mode !== "maximum" && (
        <header className="fcd-head" style={{ height: header }}>
          <div className="fcd-brand">
            <FockisFMark size={Math.round(4.6 * u)} />
            <b>Fockis Organizations</b>
          </div>
          {mode === "standard" && (
            <span className="fcd-badge">
              <QrCode aria-hidden="true" /> {t(lang, "smartCheckIn")}
            </span>
          )}
        </header>
      )}

      <main className={`fcd-main fcd-main--${layout}`}>
        {layout === "left" || layout === "right" ? (
          <>
            {layout === "left" && qrBox}
            <div className="fcd-info">
              {infoTop}
              {infoBottom}
            </div>
            {layout === "right" && qrBox}
          </>
        ) : (
          <>
            {/* Portrait / centred: branding and session above, the code in the middle, instructions below. */}
            <div className="fcd-info">{infoTop}</div>
            {qrBox}
            {infoBottom && <div className="fcd-info">{infoBottom}</div>}
          </>
        )}
      </main>

      <footer className="fcd-foot" style={{ minHeight: footer }}>
        <div className="fcd-foot__status">
          {status}
          {closing}
        </div>
        {mode === "maximum" && <b className="fcd-foot__org">{data.organization.name}</b>}
        <span className="fcd-foot__by">
          <FockisFMark size={Math.round(2.4 * u)} /> {s.footer || t(lang, "poweredBy")}
        </span>
      </footer>

      {connection === "lost" && (
        <div className="fcd-lost" role="status">
          <WifiOff aria-hidden="true" /> {t(lang, "reconnecting")}
        </div>
      )}
    </div>
  );
}

/** Re-renders every second (countdowns, expiry). */
export function useNow(offsetMs = 0, everyMs = 1000): number {
  const [now, setNow] = useState(() => Date.now() + offsetMs);
  useEffect(() => {
    setNow(Date.now() + offsetMs);
    const id = setInterval(() => setNow(Date.now() + offsetMs), everyMs);
    return () => clearInterval(id);
  }, [offsetMs, everyMs]);
  return now;
}
