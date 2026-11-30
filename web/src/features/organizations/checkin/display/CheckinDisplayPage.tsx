/**
 * CheckinDisplayPage — /organizations/:organizationId/smart-check-in/display/:token
 *
 * The reusable presentation link opened on a TV, a computer or a tablet.
 * It needs no sign-in and has no admin powers. It follows the sessions
 * scheduled for this screen, gets changes instantly (Server-Sent Events)
 * with polling as a fallback, refreshes the rotating QR code before it
 * expires, keeps the screen awake where the browser allows it, and hides
 * its controls when the mouse is still.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { Expand, Minimize, MonitorOff, RefreshCw } from "lucide-react";

import { checkinApi, type ScreenStateData } from "../checkinApi";
import DisplayCanvas, { useNow } from "./DisplayCanvas";
import "./checkinDisplay.scss";

type Wake = { release: () => Promise<void>; addEventListener?: (t: string, f: () => void) => void };

export default function CheckinDisplayPage(): React.JSX.Element {
  const { organizationId = "", token = "" } = useParams<{ organizationId: string; token: string }>();
  const [data, setData] = useState<ScreenStateData | null>(null);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState<"invalid" | null>(null);
  const [connection, setConnection] = useState<"live" | "polling" | "lost">("polling");
  const [idle, setIdle] = useState(false);
  const [full, setFull] = useState(false);
  const [wakeNote, setWakeNote] = useState("");
  const failures = useRef(0);
  const sseOpen = useRef(false);
  const loading = useRef(false);
  const now = useNow(offset, 1000);

  const load = useCallback(async () => {
    if (loading.current) return;
    loading.current = true;
    try {
      const d = await checkinApi.screen(token, organizationId);
      setData(d);
      setOffset(new Date(d.serverTime).getTime() - Date.now());
      setError(null);
      failures.current = 0;
      setConnection(sseOpen.current ? "live" : "polling");
    } catch (e) {
      const status = (e as { status?: number })?.status;
      if (status === 404) setError("invalid");
      failures.current += 1;
      if (failures.current >= 2) setConnection("lost");
    } finally {
      loading.current = false;
    }
  }, [token, organizationId]);

  // First load + polling (faster while the live stream is not connected).
  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), sseOpen.current ? 20000 : 5000);
    return () => clearInterval(id);
  }, [load, connection]);

  // Live updates.
  useEffect(() => {
    if (typeof EventSource === "undefined" || error) return;
    let es: EventSource | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let closed = false;
    const connect = () => {
      es = new EventSource(checkinApi.streamUrl(token));
      es.onopen = () => {
        sseOpen.current = true;
        setConnection("live");
      };
      es.onmessage = (ev) => {
        try {
          const m = JSON.parse(ev.data) as { type: string; command?: string };
          if (m.type === "command" && m.command === "reload") window.location.reload();
          else if (m.type !== "ping") void load();
        } catch {
          /* ignore */
        }
      };
      es.onerror = () => {
        sseOpen.current = false;
        es?.close();
        setConnection((c) => (c === "lost" ? c : "polling"));
        if (!closed) retry = setTimeout(connect, 5000); // reconnect
      };
    };
    connect();
    return () => {
      closed = true;
      if (retry) clearTimeout(retry);
      es?.close();
      sseOpen.current = false;
    };
  }, [token, load, error]);

  // Refresh just before the QR code expires, and when a countdown ends.
  useEffect(() => {
    if (!data) return;
    const due: number[] = [];
    if (data.qr) due.push(new Date(data.qr.expiresAt).getTime() - offset - Date.now() - 1500);
    if (data.session && data.state === "upcoming") due.push(new Date(data.session.opensAt).getTime() - offset - Date.now() + 500);
    if (data.session && (data.state === "open" || data.state === "closing_soon")) due.push(new Date(data.session.closesAt).getTime() - offset - Date.now() + 500);
    const ms = Math.min(...due.filter((x) => x > -60000), 60000);
    const id = setTimeout(() => void load(), Math.max(250, ms));
    return () => clearTimeout(id);
  }, [data, offset, load]);

  // Keep the screen awake.
  useEffect(() => {
    let lock: Wake | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<Wake> } };
    const request = async () => {
      if (!nav.wakeLock) {
        setWakeNote("This browser cannot keep the screen awake: turn off sleep / screen saver in the device settings.");
        return;
      }
      try {
        lock = await nav.wakeLock.request("screen");
        setWakeNote("");
      } catch {
        setWakeNote("Tap the screen once to keep it awake.");
      }
    };
    void request();
    const vis = () => document.visibilityState === "visible" && void request();
    document.addEventListener("visibilitychange", vis);
    const tap = () => !lock && void request();
    window.addEventListener("pointerdown", tap);
    return () => {
      document.removeEventListener("visibilitychange", vis);
      window.removeEventListener("pointerdown", tap);
      void lock?.release().catch(() => undefined);
    };
  }, []);

  // Hide the controls and the cursor when nobody is touching the screen.
  useEffect(() => {
    let id: ReturnType<typeof setTimeout>;
    const wake = () => {
      setIdle(false);
      clearTimeout(id);
      id = setTimeout(() => setIdle(true), 4000);
    };
    wake();
    window.addEventListener("mousemove", wake);
    window.addEventListener("pointerdown", wake);
    window.addEventListener("keydown", wake);
    return () => {
      clearTimeout(id);
      window.removeEventListener("mousemove", wake);
      window.removeEventListener("pointerdown", wake);
      window.removeEventListener("keydown", wake);
    };
  }, []);

  useEffect(() => {
    const f = () => setFull(Boolean(document.fullscreenElement || (document as Document & { webkitFullscreenElement?: Element }).webkitFullscreenElement));
    document.addEventListener("fullscreenchange", f);
    document.addEventListener("webkitfullscreenchange", f);
    return () => {
      document.removeEventListener("fullscreenchange", f);
      document.removeEventListener("webkitfullscreenchange", f);
    };
  }, []);

  useEffect(() => {
    document.title = data ? `${data.organization.name} · Smart Check-in` : "Smart Check-in";
  }, [data]);

  async function toggleFull() {
    const d = document as Document & { webkitExitFullscreen?: () => Promise<void> };
    const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> };
    try {
      if (full) await (document.exitFullscreen?.() ?? d.webkitExitFullscreen?.());
      else await (el.requestFullscreen?.() ?? el.webkitRequestFullscreen?.());
    } catch {
      /* the browser refused (e.g. iPhone): the page still fills the screen */
    }
  }

  if (error === "invalid") {
    return (
      <div className="fcd-message">
        <div>
          <MonitorOff size={56} aria-hidden="true" />
          <h1>This screen link is no longer valid</h1>
          <p>It was replaced or revoked. Ask an administrator for the current link in Smart Check-in → Display Management.</p>
        </div>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="fcd-message">
        <div>
          <RefreshCw size={40} className="fcd-spin" aria-hidden="true" />
          <p>{connection === "lost" ? "Cannot reach Fockis. Retrying…" : "Loading…"}</p>
        </div>
      </div>
    );
  }

  const qrUrl = data.qr ? `${window.location.origin}${data.qr.path}` : null;
  return (
    <div className={`fcd-page${idle ? " is-idle" : ""}`}>
      <DisplayCanvas data={data} settings={data.settings} now={now} qrUrl={qrUrl} connection={connection} />
      <div className={`fcd-controls${idle ? " is-hidden" : ""}`}>
        {wakeNote && <button type="button" onClick={() => setWakeNote("")}>{wakeNote}</button>}
        <button type="button" onClick={() => void load()}>
          <RefreshCw aria-hidden="true" /> Refresh
        </button>
        <button type="button" onClick={() => void toggleFull()}>
          {full ? <Minimize aria-hidden="true" /> : <Expand aria-hidden="true" />} {full ? "Exit full screen" : "Full screen"}
        </button>
      </div>
    </div>
  );
}
