import { useEffect, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Calendar, ExternalLink, Gauge, Play, Wrench } from "lucide-react";

import { Initials } from "./PortfolioHeader";
import PortfolioView, { CoverArt, FileButton, monthLabel, ProjectCard, ProjectCover, RichText, useFileSrc, type ViewMode } from "./PortfolioView";
import { errorText, portfolioApi, type Lean, type PublicResponse, type PublicView } from "./portfolioApi";
import { EXAMPLES } from "./portfolioExamples";
import "./Portfolio.scss";

/** Search engines: only public portfolios whose owner allowed indexing. */
function useRobots(index: boolean, title: string, description: string) {
  useEffect(() => {
    const meta = (name: string, content: string, attr = "name") => {
      let el = document.head.querySelector(`meta[${attr}="${name}"]`) as HTMLMetaElement | null;
      if (!el) {
        el = document.createElement("meta");
        el.setAttribute(attr, name);
        el.dataset.pf = "1";
        document.head.appendChild(el);
      }
      el.content = content;
    };
    const prevTitle = document.title;
    document.title = title;
    meta("robots", index ? "index, follow" : "noindex, nofollow");
    meta("description", description.slice(0, 160));
    meta("og:title", title, "property");
    meta("og:description", description.slice(0, 160), "property");
    return () => {
      document.title = prevTitle;
      document.head.querySelectorAll('meta[data-pf="1"]').forEach((m) => m.remove());
    };
  }, [index, title, description]);
}

function Notice({ res }: { res: PublicResponse | null }) {
  if (!res?.owner || !res.notPublic) return null;
  return (
    <div className="pf-ownerbar" role="status">
      <strong>Only you can see this page.</strong> Your portfolio is {res.visibility === "private" ? "private" : "not published"}.{" "}
      <Link to="/portfolio/studio/settings">Publish settings</Link>
    </div>
  );
}

function NotFound({ text }: { text: string }) {
  return (
    <div className="pf-empty-page">
      <Initials name="?" size={64} />
      <h1>{text}</h1>
      <p className="pf-muted">It may be private, unpublished or removed.</p>
      <Link to="/portfolio" className="pf-btn pf-btn--primary">
        Go to Fockis Portfolio
      </Link>
    </div>
  );
}

function usePublic(username: string) {
  const [res, setRes] = useState<PublicResponse | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    setRes(null);
    setError("");
    portfolioApi.publicView(username).then(setRes, (e) => setError(errorText(e, "This portfolio isn't available.")));
  }, [username]);
  return { res, error };
}

/** /portfolio/:username */
export function PublicPortfolioPage() {
  const { username = "" } = useParams();
  const { res, error } = usePublic(username);
  useEffect(() => {
    if (res && !res.owner) portfolioApi.track(username, "portfolio");
  }, [res, username]);
  useRobots(Boolean(res?.view?.searchIndexing), res ? `${res.view.profile.fullName} — Portfolio` : "Fockis Portfolio", res?.view?.profile?.bio ?? "");
  if (error) return <NotFound text="This portfolio isn't available." />;
  if (!res) return <p className="pf-loading">Loading…</p>;
  return (
    <>
      <Notice res={res} />
      <PortfolioView view={res.view} username={res.username} mode={res.notPublic ? "preview" : "public"} owner={res.owner} basePath={`/portfolio/${res.username}`} />
    </>
  );
}

/** /portfolio/:username/projects */
export function PublicProjectsPage() {
  const { username = "" } = useParams();
  const { res, error } = usePublic(username);
  useRobots(Boolean(res?.view?.searchIndexing), res ? `Projects — ${res.view.profile.fullName}` : "Projects", "");
  if (error) return <NotFound text="This portfolio isn't available." />;
  if (!res) return <p className="pf-loading">Loading…</p>;
  const mode: ViewMode = res.notPublic ? "preview" : "public";
  return <ProjectsList view={res.view} username={res.username} mode={mode} base={`/portfolio/${res.username}`} notice={<Notice res={res} />} />;
}

function ProjectsList({ view, username, mode, base, notice }: { view: PublicView; username: string; mode: ViewMode; base: string; notice?: ReactNode }) {
  const [filter, setFilter] = useState<"all" | "project" | "lab">("all");
  const all = [...view.projects, ...view.labs].filter((x) => filter === "all" || x.kind === filter);
  return (
    <div className="pf-site">
      {notice}
      <div className="pf-detail">
        <Link to={base} className="pf-link">
          <ArrowLeft size={16} aria-hidden="true" /> Back to Portfolio
        </Link>
        <h1>Projects &amp; Labs — {view.profile.fullName}</h1>
        <div className="pf-chips" role="radiogroup" aria-label="Filter">
          {(["all", "project", "lab"] as const).map((f) => (
            <button key={f} type="button" role="radio" aria-checked={filter === f} className={`pf-chip${filter === f ? " is-on" : ""}`} onClick={() => setFilter(f)}>
              {f === "all" ? "All" : f === "project" ? "Projects" : "Labs"}
            </button>
          ))}
        </div>
        <div className="pf-grid3">
          {all.map((x) => (
            <ProjectCard key={x.id} p={x} username={username} mode={mode} base={base} />
          ))}
        </div>
        {!all.length && <p className="pf-muted">Nothing here yet.</p>}
      </div>
    </div>
  );
}

/** One project, documented. */
export function ProjectDetail({ project: x, profile, related, username, mode, base }: { project: Lean; profile: Lean; related: Lean[]; username: string; mode: ViewMode; base: string }) {
  const yt = (() => {
    try {
      const u = new URL(x.videoUrl ?? "");
      const id = u.hostname.includes("youtu.be") ? u.pathname.slice(1) : u.searchParams.get("v") ?? u.pathname.split("/").pop();
      return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : "";
    } catch {
      return "";
    }
  })();
  const docs: [string, string][] = [
    ["Overview", x.description],
    ["Objectives", x.objectives],
    ["Scenario", x.scenario],
    ["Environment", x.environment],
    ["Requirements", x.requirements],
    ["Network Topology", x.topology],
    ["VLAN Configuration", x.vlans],
    ["Device Configuration", x.deviceConfig],
    ["Routing", x.routing],
    ["Firewall Rules", x.firewallRules],
    ["Access Control Lists", x.acls],
    ["Implementation", x.implementation],
    ["Configuration Commands", x.commands],
    ["Testing and Verification", x.testing],
    ["Security Findings", x.findings],
    ["Remediation", x.remediation],
    ["Final Verification", x.verification],
    ["Results", x.results],
    ["Troubleshooting", x.troubleshooting],
    ["Challenges", x.challenges],
    ["Lessons Learned", x.lessons],
    ["Conclusion", x.conclusion],
  ];
  const files: Lean[] = x.files ?? [];
  const shots = files.filter((f) => /^image\//.test(f.mime ?? "") && (f.ready || mode === "preview"));
  // Visitors only get files that passed the safety check; the owner preview shows every file with its status.
  const others = files.filter((f) => !/^image\//.test(f.mime ?? "") && (f.ready || mode === "preview"));
  return (
    <div className="pf-detail">
      <nav className="pf-crumbs" aria-label="Breadcrumb">
        <Link to={base}>
          <ArrowLeft size={15} aria-hidden="true" /> Back to Portfolio
        </Link>
        <span aria-hidden="true">/</span>
        <Link to={`${base}/projects`}>Projects</Link>
        <span aria-hidden="true">/</span>
        <span>{x.title}</span>
      </nav>
      {x.draft && <p className="pf-ownerbar">Only you can see this project — it isn't published.</p>}
      <h1>{x.title}</h1>
      <p className="pf-detail__meta">
        <span>{profile?.fullName}</span>
        {x.completionDate && (
          <span>
            <Calendar size={15} aria-hidden="true" /> {monthLabel(x.completionDate)}
          </span>
        )}
        {x.difficulty && (
          <span>
            <Gauge size={15} aria-hidden="true" /> {x.difficulty[0].toUpperCase() + x.difficulty.slice(1)}
          </span>
        )}
        {(x.tools ?? []).length > 0 && (
          <span>
            <Wrench size={15} aria-hidden="true" /> {x.tools.join(", ")}
          </span>
        )}
      </p>
      <div className="pf-detail__cover">{x.cover || !x.coverArt ? <ProjectCover p={x} username={username} mode={mode} /> : <div className="pf-cover"><CoverArt kind={x.coverArt} /></div>}</div>
      {x.summary && <p className="pf-detail__lead">{x.summary}</p>}

      <div className="pf-detail__grid">
        <article>
          {docs.map(([h, t]) =>
            t ? (
              <section key={h}>
                <h2>{h}</h2>
                <RichText text={t} />
              </section>
            ) : null,
          )}
          {(x.ipTable ?? []).length > 0 && (
            <section>
              <h2>IP Addressing Table</h2>
              <div className="pf-tablewrap">
                <table className="pf-table">
                  <tbody>
                    {x.ipTable.map((r: string[], i: number) => (
                      <tr key={i}>{r.map((c, j) => (i === 0 ? <th key={j}>{c}</th> : <td key={j}>{c}</td>))}</tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
          {(x.customSections ?? []).map((s: Lean) => (
            <section key={s.title}>
              <h2>{s.title}</h2>
              <RichText text={s.body} />
            </section>
          ))}
          {shots.length > 0 && (
            <section>
              <h2>Screenshots</h2>
              <div className="pf-shots">
                {shots.map((f) => (
                  <Shot key={f.id} f={f} username={username} mode={mode} />
                ))}
              </div>
            </section>
          )}
          {yt && (
            <section>
              <h2>Demonstration Video</h2>
              <div className="pf-video">
                <iframe src={`https://www.youtube-nocookie.com/embed/${yt}`} title={`${x.title} demonstration`} allow="encrypted-media; picture-in-picture" allowFullScreen loading="lazy" />
              </div>
            </section>
          )}
        </article>
        <aside className="pf-resources">
          <h2>Project Resources</h2>
          {others.map((f) => (
            <FileButton key={f.id} f={f} username={username} mode={mode} label={labelFor(f)} />
          ))}
          {(x.links ?? []).map((l: Lean) => (
            <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer nofollow" className="pf-btn pf-btn--outline">
              <ExternalLink size={16} aria-hidden="true" /> {l.label || "Open link"}
            </a>
          ))}
          {yt && (
            <a href={`https://www.youtube.com/watch?v=${yt}`} target="_blank" rel="noopener noreferrer" className="pf-btn pf-btn--outline">
              <Play size={16} aria-hidden="true" /> Watch Demonstration
            </a>
          )}
          {!others.length && !(x.links ?? []).length && !yt && <p className="pf-muted">No downloadable resources.</p>}
          {(x.skills ?? []).length > 0 && (
            <>
              <h3>Skills demonstrated</h3>
              <div className="pf-chips">
                {x.skills.map((s: string) => (
                  <span key={s} className="pf-tag">
                    {s}
                  </span>
                ))}
              </div>
            </>
          )}
        </aside>
      </div>
      {related.length > 0 && (
        <section className="pf-psec">
          <h2>Related Projects</h2>
          <div className="pf-grid3">
            {related.map((r) => (
              <ProjectCard key={r.id} p={r} username={username} mode={mode} base={base} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function labelFor(f: Lean) {
  const n = String(f.name ?? "");
  if (/\.pdf$/i.test(n)) return `Download PDF — ${n}`;
  if (/\.(pkt|pka)$/i.test(n)) return `Download Packet Tracer File — ${n}`;
  return n;
}

function Shot({ f, username, mode }: { f: Lean; username: string; mode: ViewMode }) {
  const src = useFileSrc(f, username, mode);
  return (
    <figure>
      {src ? <img src={src} alt={f.description || f.name} loading="lazy" /> : <div className="pf-shot-ph" aria-hidden="true" />}
      {f.description && <figcaption>{f.description}</figcaption>}
    </figure>
  );
}

/** /portfolio/:username/projects/:slug */
export function PublicProjectPage() {
  const { username = "", slug = "" } = useParams();
  const [res, setRes] = useState<Lean | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    portfolioApi.publicProject(username, slug).then(
      (r) => {
        setRes(r);
        if (!r.owner) portfolioApi.track(username, "project");
      },
      (e) => setError(errorText(e, "This project isn't available.")),
    );
  }, [username, slug]);
  useRobots(false, res ? `${res.project.title} — ${res.profile?.fullName}` : "Project", res?.project?.summary ?? "");
  if (error) return <NotFound text="This project isn't available." />;
  if (!res) return <p className="pf-loading">Loading…</p>;
  return (
    <div className="pf-site">
      <ProjectDetail project={res.project} profile={res.profile} related={res.related ?? []} username={res.username} mode={res.notPublic ? "preview" : "public"} base={`/portfolio/${res.username}`} />
    </div>
  );
}

/** /portfolio/:username/resume — résumé generated from the published portfolio (no file needed). */
export function PublicResumePage() {
  const { username = "" } = useParams();
  const { res, error } = usePublic(username);
  useRobots(false, res ? `Résumé — ${res.view.profile.fullName}` : "Résumé", "");
  if (error) return <NotFound text="This résumé isn't available." />;
  if (!res) return <p className="pf-loading">Loading…</p>;
  if (!res.view.resume || res.view.resume.mode !== "generated") return <NotFound text="This résumé isn't available." />;
  const v = res.view;
  return (
    <div className="pf-resume">
      <div className="pf-resume__bar">
        <Link to={`/portfolio/${res.username}`} className="pf-link">
          <ArrowLeft size={16} aria-hidden="true" /> Back to Portfolio
        </Link>
        <button type="button" className="pf-btn pf-btn--primary" onClick={() => window.print()}>
          Print / Save as PDF
        </button>
      </div>
      <article className="pf-resume__page">
        <h1>{v.profile.fullName}</h1>
        <p>{[v.profile.title, v.profile.location].filter(Boolean).join(" · ")}</p>
        <p className="pf-muted">fockis.com/portfolio/{res.username}</p>
        {v.profile.bio && <p>{v.profile.bio}</p>}
        {v.experience.length > 0 && <h2>Experience</h2>}
        {v.experience.map((x) => (
          <div key={x.id} className="pf-resume__row">
            <strong>
              {x.position}, {x.organization}
            </strong>
            <span>{[monthLabel(x.startDate), x.current ? "Present" : monthLabel(x.endDate)].filter(Boolean).join(" – ")}</span>
            <RichText text={x.responsibilities || x.description} />
          </div>
        ))}
        {v.internships.length > 0 && <h2>Internships</h2>}
        {v.internships.map((x) => (
          <div key={x.id} className="pf-resume__row">
            <strong>
              {x.position}, {x.organization}
            </strong>
            <span>{[monthLabel(x.startDate), x.current ? "Present" : monthLabel(x.endDate)].filter(Boolean).join(" – ")}</span>
          </div>
        ))}
        {v.education.length > 0 && <h2>Education</h2>}
        {v.education.map((x) => (
          <div key={x.id} className="pf-resume__row">
            <strong>{x.school}</strong>
            <span>{[x.degree, x.program, x.graduationDate ? monthLabel(x.graduationDate) : x.expectedGraduation ? `Expected ${monthLabel(x.expectedGraduation)}` : ""].filter(Boolean).join(" · ")}</span>
          </div>
        ))}
        {[...v.projects, ...v.labs].length > 0 && <h2>Projects</h2>}
        {[...v.projects, ...v.labs].slice(0, 8).map((x) => (
          <div key={x.id} className="pf-resume__row">
            <strong>{x.title}</strong>
            <span>{(x.tools ?? []).join(", ")}</span>
            {x.summary && <p>{x.summary}</p>}
          </div>
        ))}
        {v.certificates.length > 0 && <h2>Certificates</h2>}
        {v.certificates.map((x) => (
          <div key={x.id} className="pf-resume__row">
            <strong>{x.title}</strong>
            <span>{[x.issuer, monthLabel(x.issueDate)].filter(Boolean).join(" · ")}</span>
          </div>
        ))}
        {v.skills.length > 0 && (
          <>
            <h2>Skills</h2>
            <p>{v.skills.map((s) => s.name).join(" · ")}</p>
          </>
        )}
      </article>
    </div>
  );
}

/** /portfolio/examples/:key — Fockis example portfolios, clearly labelled. */
export function ExamplePortfolioPage() {
  const { key = "", slug } = useParams();
  const ex = EXAMPLES.find((e) => e.key === key);
  useRobots(false, "Example portfolio — Fockis", "");
  if (!ex) return <NotFound text="This example doesn't exist." />;
  const base = `/portfolio/examples/${ex.key}`;
  const banner = (
    <div className="pf-ownerbar pf-ownerbar--example" role="note">
      <strong>Example portfolio.</strong> Made by Fockis to show what a portfolio can look like — not a real person. <Link to="/portfolio/create">Create yours</Link>
    </div>
  );
  if (slug) {
    const all = [...ex.view.projects, ...ex.view.labs, ...ex.view.featured];
    const p = all.find((x) => x.slug === slug);
    if (!p) return <NotFound text="This project doesn't exist." />;
    return (
      <div className="pf-site">
        {banner}
        <ProjectDetail project={p} profile={ex.view.profile} related={[]} username={ex.key} mode="example" base={base} />
      </div>
    );
  }
  return (
    <>
      {banner}
      <PortfolioView view={ex.view} username={ex.key} mode="example" basePath={base} />
    </>
  );
}

/** /portfolio/examples/:key/projects */
export function ExampleProjectsPage() {
  const { key = "" } = useParams();
  const ex = EXAMPLES.find((e) => e.key === key);
  if (!ex) return <NotFound text="This example doesn't exist." />;
  return <ProjectsList view={ex.view} username={ex.key} mode="example" base={`/portfolio/examples/${ex.key}`} />;
}
