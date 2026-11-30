/**
 * Track My Fockis Request (guests: reference + email + emailed code, or the
 * secure link from the confirmation email) and My Services & Support for
 * signed-in customers. Both show the same customer view: status, history,
 * the conversation with the Fockis team and customer-visible files — never
 * internal notes.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { AlertTriangle, CheckCircle2, ClipboardList, Loader2, Paperclip, RotateCcw, Send, Star, XCircle } from "lucide-react";

import { KIND_LABEL, errText, ssApi, type CustomerCase, type MineList } from "../ssApi";
import { AppointmentCard, useAvailability } from "./SsBooking";
import { SsShell } from "./SsPublicPages";

/* ---------------------------------------------------------- case view */

function CaseView({ c, onReply, onAction, onFile }: { c: CustomerCase; onReply: (body: string, files: File[]) => Promise<void>; onAction: (a: string, data?: Record<string, unknown>) => Promise<void>; onFile: (key: string) => Promise<void> }) {
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [reason, setReason] = useState("");
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  const avail = useAvailability();
  useEffect(() => {
    if (window.location.hash === "#appointment") document.getElementById("appointment")?.scrollIntoView({ behavior: "smooth" });
  }, []);
  const run = async (key: string, f: () => Promise<void>) => {
    setBusy(key);
    setErr("");
    try {
      await f();
    } catch (e) {
      setErr(errText(e, "That did not work. Try again."));
    } finally {
      setBusy("");
    }
  };
  return (
    <div className="ss-case">
      <header className="ss-case__head">
        <div>
          <p className="ss-case__ref">
            {c.reference} · {KIND_LABEL[c.kind]} · {c.provider}
          </p>
          <h1 className="ss-h1">{c.title}</h1>
          {c.services.length > 0 && <p className="ss-muted">Services: {c.services.join(", ")}</p>}
          <p className="ss-muted">Submitted {new Date(c.createdAt).toLocaleString()}</p>
        </div>
        <span className={`ss-status${c.awaitingCustomer ? " ss-status--you" : c.final ? " ss-status--done" : ""}`}>{c.statusLabel}</span>
      </header>
      {c.awaitingCustomer && (
        <p className="ss-note">
          <AlertTriangle aria-hidden="true" /> The Fockis team is waiting for information from you. Reply below.
        </p>
      )}
      {c.appointment && (
        <div id="appointment">
          <AppointmentCard a={c.appointment} onAction={onAction} methods={avail?.methods} />
        </div>
      )}
      {!c.appointment && c.consultation?.startsAt && (
        <p className="ss-note">
          <CheckCircle2 aria-hidden="true" /> Appointment: {new Date(c.consultation.startsAt).toLocaleString()} ({c.consultation.durationMinutes} min){c.consultation.meetingLink ? " · " : ""}
          {c.consultation.meetingLink && (
            <a href={c.consultation.meetingLink} target="_blank" rel="noopener noreferrer">
              Join
            </a>
          )}
          {c.consultation.location && ` · ${c.consultation.location}`}
        </p>
      )}
      {err && (
        <p className="ss-error" role="alert">
          <AlertTriangle aria-hidden="true" /> {err}
        </p>
      )}
      <div className="ss-case__grid">
        <section className="ss-case__thread" aria-label="Conversation">
          <div className="ss-msg ss-msg--customer">
            <b>You</b>
            <p>{c.description}</p>
            {c.attachments.length > 0 && (
              <ul className="ss-filelinks">
                {c.attachments.map((a) => (
                  <li key={a.key}>
                    <button type="button" onClick={() => void run(`f${a.key}`, () => onFile(a.key))}>
                      <Paperclip aria-hidden="true" /> {a.name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {c.messages.map((m) => (
            <div key={m.id} className={`ss-msg ss-msg--${m.author}`}>
              <b>
                {m.name} <time>{new Date(m.createdAt).toLocaleString()}</time>
              </b>
              {m.body && <p>{m.body}</p>}
              {m.attachments.length > 0 && (
                <ul className="ss-filelinks">
                  {m.attachments.map((a) => (
                    <li key={a.key}>
                      <button type="button" onClick={() => void run(`f${a.key}`, () => onFile(a.key))}>
                        <Paperclip aria-hidden="true" /> {a.name}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
          {!["cancelled", "closed"].includes(c.status) && (
            <form
              className="ss-reply"
              onSubmit={(e) => {
                e.preventDefault();
                void run("reply", async () => {
                  await onReply(body, files);
                  setBody("");
                  setFiles([]);
                });
              }}
            >
              <label className="ss-sr" htmlFor="ss-reply">
                Message to the Fockis team
              </label>
              <textarea id="ss-reply" rows={3} maxLength={5000} placeholder="Write to the Fockis team or add information…" value={body} onChange={(e) => setBody(e.target.value)} />
              <input ref={ref} type="file" multiple hidden accept="image/png,image/jpeg,image/gif,image/webp,video/mp4,video/webm,video/quicktime,application/pdf,text/plain" onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, 8))} />
              <div className="ss-reply__foot">
                <button type="button" className="ss-btn ss-btn--outline" onClick={() => ref.current?.click()}>
                  <Paperclip aria-hidden="true" /> {files.length ? `${files.length} file(s)` : "Attach"}
                </button>
                <button type="submit" className="ss-btn ss-btn--primary" disabled={busy === "reply" || (!body.trim() && !files.length)}>
                  {busy === "reply" ? <Loader2 className="ss-spin" aria-hidden="true" /> : <Send aria-hidden="true" />} Send
                </button>
              </div>
            </form>
          )}
        </section>
        <aside className="ss-case__side">
          <h2>Status history</h2>
          <ol className="ss-timeline">
            {c.history.map((h, i) => (
              <li key={i}>
                <b>{h.label}</b>
                <time>{new Date(h.at).toLocaleString()}</time>
                {h.note && <p>{h.note}</p>}
              </li>
            ))}
          </ol>
          {c.canConfirm && (
            <div className="ss-side-box">
              <p>Is the problem solved?</p>
              <button type="button" className="ss-btn ss-btn--primary" disabled={Boolean(busy)} onClick={() => void run("confirm", () => onAction("confirm"))}>
                <CheckCircle2 aria-hidden="true" /> Yes, it is solved
              </button>
            </div>
          )}
          {c.canReopen && (
            <div className="ss-side-box">
              <p>The problem continues?</p>
              <textarea rows={2} maxLength={1000} placeholder="What still does not work?" value={reason} onChange={(e) => setReason(e.target.value)} />
              <button type="button" className="ss-btn ss-btn--outline" disabled={Boolean(busy) || reason.trim().length < 5} onClick={() => void run("reopen", () => onAction("reopen", { reason }))}>
                <RotateCcw aria-hidden="true" /> Reopen the ticket
              </button>
            </div>
          )}
          {c.canCancel && (
            <div className="ss-side-box">
              <button
                type="button"
                className="ss-btn ss-btn--link"
                disabled={Boolean(busy)}
                onClick={() => window.confirm("Cancel this request?") && void run("cancel", () => onAction("cancel"))}
              >
                <XCircle aria-hidden="true" /> Cancel this request
              </button>
            </div>
          )}
          {c.final && !c.feedback && (
            <div className="ss-side-box">
              <p>How was our help?</p>
              <div className="ss-stars" role="radiogroup" aria-label="Rating">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} of 5`} className={n <= rating ? "is-on" : ""} onClick={() => setRating(n)}>
                    <Star aria-hidden="true" />
                  </button>
                ))}
              </div>
              <textarea rows={2} maxLength={1000} placeholder="Comment (optional)" value={comment} onChange={(e) => setComment(e.target.value)} />
              <button type="button" className="ss-btn ss-btn--primary" disabled={!rating || Boolean(busy)} onClick={() => void run("fb", () => onAction("feedback", { rating, comment }))}>
                Send feedback
              </button>
            </div>
          )}
          {c.feedback && <p className="ss-muted">Thank you for your feedback ({c.feedback.rating}/5).</p>}
        </aside>
      </div>
    </div>
  );
}

async function openUrl(p: Promise<{ url: string }>) {
  const { url } = await p;
  window.open(url, "_blank", "noopener,noreferrer");
}

/* ------------------------------------------------------------- tracking */

export function SsTrackPage() {
  const [params, setParams] = useSearchParams();
  const [token, setToken] = useState(params.get("token") ?? "");
  const [c, setC] = useState<CustomerCase | null>(null);
  const [step, setStep] = useState<"ask" | "code">("ask");
  const [ref, setRef] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (t: string) => {
    try {
      setC(await ssApi.tracked(t));
      setErr("");
    } catch (e) {
      setC(null);
      setToken("");
      setErr(errText(e, "This link has expired. Verify your email to continue."));
    }
  }, []);
  useEffect(() => {
    if (!token) return;
    void load(token);
    // Keep the token out of the address bar (and of shared screenshots).
    if (params.get("token")) setParams({}, { replace: true });
  }, [token, load, params, setParams]);

  if (c && token) {
    return (
      <SsShell title={`${c.reference}`} noindex>
        <CaseView
          c={c}
          onReply={async (b, f) => setC(await ssApi.trackedReply(token, b, f))}
          onAction={async (a, d) => setC(await ssApi.trackedAction(token, a, d))}
          onFile={(k) => openUrl(ssApi.trackedFile(token, k))}
        />
      </SsShell>
    );
  }
  return (
    <SsShell title="Track My Fockis Request" noindex>
      <div className="ss-narrow">
        <h1 className="ss-h1">Track My Fockis Request</h1>
        <p className="ss-lead">
          Enter the reference from your confirmation email (for example FK-SR-000128) and the email address you used. We send a verification code to that email.{" "}
          <Link to="/support/my-requests">Signed in? See all your requests.</Link>
        </p>
        {err && <p className="ss-error">{err}</p>}
        {msg && <p className="ss-note">{msg}</p>}
        {step === "ask" ? (
          <form
            className="ss-form ss-form--small"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setErr("");
              try {
                const r = await ssApi.trackRequest(ref.trim(), email.trim());
                setMsg(r.message);
                setStep("code");
              } catch (x) {
                setErr(errText(x, "Please try again in a few minutes."));
              } finally {
                setBusy(false);
              }
            }}
          >
            <label className="ss-field">
              <span>Reference number</span>
              <input required value={ref} onChange={(e) => setRef(e.target.value.toUpperCase())} placeholder="FK-SR-000000" pattern="FK-(SR|ST|CS|CI)-[0-9]{6}" />
            </label>
            <label className="ss-field">
              <span>Email address</span>
              <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <button type="submit" className="ss-btn ss-btn--primary" disabled={busy}>
              {busy && <Loader2 className="ss-spin" aria-hidden="true" />} Send me a code
            </button>
          </form>
        ) : (
          <form
            className="ss-form ss-form--small"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setErr("");
              try {
                const r = await ssApi.trackVerify(ref.trim(), email.trim(), code.trim());
                setToken(r.token);
              } catch (x) {
                setErr(errText(x, "That code is not valid."));
              } finally {
                setBusy(false);
              }
            }}
          >
            <label className="ss-field">
              <span>6-digit code</span>
              <input required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
            </label>
            <button type="submit" className="ss-btn ss-btn--primary" disabled={busy || code.length !== 6}>
              {busy && <Loader2 className="ss-spin" aria-hidden="true" />} View my request
            </button>
            <button type="button" className="ss-btn ss-btn--link" onClick={() => setStep("ask")}>
              Use another reference or email
            </button>
          </form>
        )}
      </div>
    </SsShell>
  );
}

/* ------------------------------------------------ My Services & Support */

export function SsMyRequestsPage() {
  const navigate = useNavigate();
  const [data, setData] = useState<MineList | null>(null);
  const [err, setErr] = useState("");
  const [kind, setKind] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    let alive = true;
    ssApi
      .mine({ kind: kind || undefined, q: q || undefined })
      .then((d) => alive && setData(d))
      .catch((e) => {
        if (!alive) return;
        if ((e as { response?: { status?: number } })?.response?.status === 401) navigate(`/login?returnTo=${encodeURIComponent("/support/my-requests")}`, { replace: true });
        else setErr(errText(e, "Your requests could not be loaded."));
      });
    return () => {
      alive = false;
    };
  }, [kind, q, navigate]);
  return (
    <SsShell title="My Services & Support" noindex>
      <h1 className="ss-h1">My Fockis Services &amp; Support</h1>
      <p className="ss-lead">
        Your requests to Fockis LLC. Support from an organization, church or business you belong to is handled on its own page.{" "}
        <Link to="/support/request-service">New service request</Link> · <Link to="/support/submit-ticket">New support ticket</Link> · <Link to="/support/help-center">Help Center</Link>
      </p>
      {err && <p className="ss-error">{err}</p>}
      {data && (
        <>
          <div className="ss-statrow">
            {(
              [
                ["Total", data.stats.total],
                ["Open", data.stats.open],
                ["In progress", data.stats.inProgress],
                ["Waiting for you", data.stats.awaitingYou],
                ["Completed services", data.stats.completed],
                ["Resolved tickets", data.stats.resolved],
              ] as const
            ).map(([l, v]) => (
              <div key={l} className="ss-stat">
                <b>{v}</b>
                <span>{l}</span>
              </div>
            ))}
          </div>
          <div className="ss-filters">
            <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Type">
              <option value="">All</option>
              <option value="service_request">Professional service requests</option>
              <option value="ticket">Support tickets</option>
              <option value="consultation">Consultations</option>
              <option value="contact">Contact inquiries</option>
            </select>
            <input type="search" placeholder="Search by reference or title" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
          </div>
          {!data.items.length ? (
            <div className="ss-empty">
              <ClipboardList aria-hidden="true" />
              <p>No requests yet.</p>
            </div>
          ) : (
            <ul className="ss-mylist">
              {data.items.map((i) => (
                <li key={i.id}>
                  <Link to={`/support/my-requests/${i.id}`}>
                    <span className="ss-mylist__ref">{i.reference}</span>
                    <b>
                      {i.unread && <span className="ss-dot" aria-label="New reply" />}
                      {i.title}
                    </b>
                    <span className="ss-muted">{KIND_LABEL[i.kind]}</span>
                    <span className="ss-status">{i.statusLabel}</span>
                    <time className="ss-muted">{new Date(i.lastActivityAt).toLocaleDateString()}</time>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {!data && !err && (
        <p className="ss-loading">
          <Loader2 className="ss-spin" aria-hidden="true" /> Loading…
        </p>
      )}
    </SsShell>
  );
}

export function SsMyRequestPage() {
  const { id = "" } = useParams<{ id: string }>();
  const [c, setC] = useState<CustomerCase | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    ssApi
      .mineOne(id)
      .then(setC)
      .catch((e) => setErr(errText(e, "This request was not found.")));
  }, [id]);
  return (
    <SsShell title={c?.reference ?? "My request"} noindex>
      <p>
        <Link to="/support/my-requests">← My Services &amp; Support</Link>
      </p>
      {err && <p className="ss-error">{err}</p>}
      {c && (
        <CaseView
          c={c}
          onReply={async (b, f) => setC(await ssApi.mineReply(id, b, f))}
          onAction={async (a, d) => setC(await ssApi.mineAction(id, a, d))}
          onFile={(k) => openUrl(ssApi.mineFile(id, k))}
        />
      )}
    </SsShell>
  );
}
