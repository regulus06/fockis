import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Loader2, RefreshCw, ShieldCheck, X } from "lucide-react";

import { deliveryApi, type FaceStatus, type FaceStep } from "../mapsApi";

/* ============================================================================
   FACE PHOTO FOR DELIVERY SECURITY
   When Fockis requires it (Admin → Maps → Delivery settings), the customer
   takes a live photo before ordering and the courier before accepting,
   picking up and delivering. First use shows the notice to accept. The photo
   goes straight to private storage; nobody else in the delivery sees it.
   Only the live camera is accepted: no gallery or file picker. The server
   also refuses photos with gallery metadata (EXIF), photos sent more than
   2 minutes after the camera opened, and pictures sent before.
============================================================================ */

export class FaceCancelled extends Error {
  constructor() {
    super("cancelled");
  }
}

const STEP_TEXT: Record<FaceStep, string> = {
  order: "Before we send your request, take a quick photo of your face.",
  accept: "Take a photo of your face to accept this job.",
  pickup: "Take a photo of your face to confirm the pickup.",
  deliver: "Take a photo of your face to confirm the delivery.",
};

type Pending = { step: FaceStep; status: FaceStatus; resolve: (id: string) => void; reject: (e: Error) => void };

/** `ensure(step)` resolves with a photo id (or undefined when no photo is needed). */
export function useFaceCheck() {
  const [pending, setPending] = useState<Pending | null>(null);
  const ensure = useCallback(async (step: FaceStep): Promise<string | undefined> => {
    const status = await deliveryApi.face();
    if (!status.required[step]) return undefined;
    return new Promise<string>((resolve, reject) => setPending({ step, status, resolve, reject }));
  }, []);
  const element = pending ? (
    <FaceDialog
      key={pending.step + pending.status.consentVersion}
      pending={pending}
      onDone={(id) => (setPending(null), pending.resolve(id))}
      onCancel={() => (setPending(null), pending.reject(new FaceCancelled()))}
    />
  ) : null;
  return { ensure, element };
}

function FaceDialog({ pending, onDone, onCancel }: { pending: Pending; onDone: (id: string) => void; onCancel: () => void }) {
  const [status, setStatus] = useState(pending.status);
  const [stage, setStage] = useState<"consent" | "camera" | "preview">(pending.status.consented ? "camera" : "consent");
  const [camError, setCamError] = useState("");
  const [camTry, setCamTry] = useState(0);
  const challenge = useRef<string>("");
  const [ready, setReady] = useState(false);
  const [shot, setShot] = useState<{ blob: Blob; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);

  const stop = () => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  };

  useEffect(() => {
    if (stage !== "camera") return;
    let gone = false;
    setCamError("");
    challenge.current = "";
    setReady(false);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCamError("This browser can't open the camera. Open Fockis in Chrome or Safari, or update the Fockis app. Photos from the gallery aren't accepted.");
      return;
    }
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "user", width: { ideal: 720 }, height: { ideal: 720 } }, audio: false })
      .then(async (s) => {
        if (gone) return s.getTracks().forEach((t) => t.stop());
        stream.current = s;
        if (video.current) {
          video.current.srcObject = s;
          void video.current.play().catch(() => undefined);
        }
        // Tell Fockis the camera is open: the photo must be sent within 2 minutes.
        try {
          challenge.current = (await deliveryApi.faceStart(pending.step)).challengeId;
          if (!gone) setReady(true);
        } catch (e) {
          setCamError(e instanceof Error ? e.message : "Couldn't start the camera session.");
        }
      })
      .catch(() => setCamError("The camera isn't available. Allow camera access for Fockis in your phone settings, then tap Try again. Photos from the gallery aren't accepted."));
    return () => {
      gone = true;
      stop();
    };
  }, [stage, camTry, pending.step]);

  useEffect(() => () => (shot ? URL.revokeObjectURL(shot.url) : undefined), [shot]);

  const accept = async () => {
    setBusy(true);
    setErr("");
    try {
      setStatus(await deliveryApi.faceConsent(status.consentVersion));
      setStage("camera");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't save your choice.");
    } finally {
      setBusy(false);
    }
  };

  const take = () => {
    const v = video.current;
    if (!v || !v.videoWidth || !challenge.current) return;
    const size = Math.min(v.videoWidth, v.videoHeight);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = Math.min(size, 720);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(v, (v.videoWidth - size) / 2, (v.videoHeight - size) / 2, size, size, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((b) => {
      if (!b) return;
      stop();
      setShot({ blob: b, url: URL.createObjectURL(b) });
      setStage("preview");
    }, "image/jpeg", 0.85);
  };

  const send = async () => {
    if (!shot) return;
    setBusy(true);
    setErr("");
    try {
      const r = await deliveryApi.faceCapture(pending.step, challenge.current, shot.blob);
      onDone(r.photoId);
    } catch (e) {
      setErr(`${e instanceof Error ? e.message : "The photo couldn't be saved."} Tap Retake.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fkm-face" role="dialog" aria-modal="true" aria-label="Face photo">
      <div className="fkm-face__card">
        <header>
          <ShieldCheck size={20} className="fkm-accent" />
          <h3>Security photo</h3>
          <button type="button" className="fkm-icon" onClick={() => (stop(), onCancel())} aria-label="Cancel">
            <X size={20} />
          </button>
        </header>
        {stage === "consent" ? (
          <>
            <p className="fkm-face__notice">{status.consentText}</p>
            <p className="fkm-muted fkm-small">Photos are kept for {status.retentionDays} days.</p>
            {err && <p className="fkm-error">{err}</p>}
            <div className="fkm-row">
              <button type="button" className="fkm-btn fkm-btn--outline" onClick={onCancel}>
                Not now
              </button>
              <button type="button" className="fkm-btn fkm-btn--primary" onClick={() => void accept()} disabled={busy}>
                {busy && <Loader2 size={16} className="fkm-spin" />} I agree
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="fkm-muted">{STEP_TEXT[pending.step]} Face the camera in good light, without sunglasses or a mask.</p>
            <div className="fkm-face__frame">
              {stage === "preview" && shot ? <img src={shot.url} alt="Your photo" /> : <video ref={video} playsInline muted aria-label="Camera" />}
            </div>
            {camError && <p className="fkm-error">{camError}</p>}
            {err && <p className="fkm-error">{err}</p>}
            {stage === "camera" ? (
              <div className="fkm-row">
                {camError ? (
                  <button type="button" className="fkm-btn fkm-btn--primary" onClick={() => setCamTry((n) => n + 1)}>
                    <RefreshCw size={18} /> Try again
                  </button>
                ) : (
                  <button type="button" className="fkm-btn fkm-btn--primary" onClick={take} disabled={!ready}>
                    {ready ? <Camera size={18} /> : <Loader2 size={18} className="fkm-spin" />} Take photo
                  </button>
                )}
              </div>
            ) : (
              <div className="fkm-row">
                <button type="button" className="fkm-btn fkm-btn--outline" onClick={() => (setShot(null), setErr(""), setStage("camera"), setCamTry((n) => n + 1))} disabled={busy}>
                  <RefreshCw size={16} /> Retake
                </button>
                <button type="button" className="fkm-btn fkm-btn--primary" onClick={() => void send()} disabled={busy}>
                  {busy && <Loader2 size={16} className="fkm-spin" />} Use this photo
                </button>
              </div>
            )}
            <p className="fkm-muted fkm-small">Live camera only — photos from the gallery aren't accepted. Private: only authorised Fockis security staff can see it. Kept {status.retentionDays} days.</p>
          </>
        )}
      </div>
    </div>
  );
}
