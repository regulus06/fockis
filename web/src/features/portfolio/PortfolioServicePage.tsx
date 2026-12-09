import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarDays, Check, LayoutTemplate, MessageSquare, Plus, Play } from "lucide-react";

import { getToken } from "../../utils/auth";
import { ssApi, type ServiceDetail } from "../services-support/ssApi";
import PortfolioHeader from "./PortfolioHeader";
import { PortfolioFooter, usePortfolioOwner } from "./PortfolioHome";
import "./Portfolio.scss";

const SLUG = "portfolio-career-development";

/**
 * /services/portfolio-career-development — two ways in: build it yourself (free)
 * or ask the Fockis team (through the existing Services & Support request form).
 * Text about the service comes from the administrator-managed catalog.
 */
export default function PortfolioServicePage() {
  const has = usePortfolioOwner();
  const [s, setS] = useState<ServiceDetail | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    ssApi.service(SLUG).then(setS, () => setFailed(true));
  }, []);
  useEffect(() => {
    const prev = document.title;
    document.title = "Portfolio & Career Development — Fockis";
    return () => {
      document.title = prev;
    };
  }, []);
  const start = !getToken() ? "/login?returnTo=%2Fportfolio%2Fcreate" : has ? "/portfolio/studio" : "/portfolio/create";
  const request = s ? `/support/request-service?service=${encodeURIComponent(s.id)}` : "/support/request-service";
  const book = s ? `/support/consultations?service=${encodeURIComponent(s.id)}` : "/support/consultations";
  const canRequest = !s || s.actions.includes("request");
  const canBook = Boolean(s?.actions.includes("book"));

  return (
    <div className="pf-page">
      <PortfolioHeader hasPortfolio={has} />
      <main className="pf-main">
        <nav className="pf-crumbs" aria-label="Breadcrumb">
          <Link to="/services">Services</Link>
          <span aria-hidden="true">/</span>
          <span>{s?.name ?? "Portfolio & Career Development"}</span>
        </nav>
        <section className="pf-section pf-svc-hero">
          <h1 className="pf-h1">{s?.name ?? "Portfolio & Career Development"}</h1>
          {s?.summary && <p className="pf-hero__lead">{s.summary}</p>}
          {s?.availability?.label && <span className="pf-tag">{s.availability.label}</span>}
          {failed && <p className="pf-muted">Service details couldn't be loaded. You can still create your portfolio or send a request.</p>}
        </section>

        <section className="pf-svc-options">
          <article className="pf-panel">
            <LayoutTemplate size={30} className="pf-gold" aria-hidden="true" />
            <h2>Build it yourself</h2>
            <p>Create your portfolio with Fockis Portfolio. It's free to start and private until you publish it.</p>
            <div className="pf-actions pf-actions--start">
              <Link to={start} className="pf-btn pf-btn--primary">
                <Plus size={18} aria-hidden="true" /> {has ? "Open Portfolio Studio" : "Create My Portfolio"}
              </Link>
              <Link to="/portfolio#pf-examples" className="pf-btn pf-btn--outline">
                <Play size={16} aria-hidden="true" /> View Examples
              </Link>
            </div>
          </article>
          <article className="pf-panel">
            <MessageSquare size={30} className="pf-gold" aria-hidden="true" />
            <h2>Professional assistance</h2>
            <p>{s?.description || "Ask the Fockis team to help with setup, redesign, project documentation or your résumé."}</p>
            {s?.pricing?.note && <p className="pf-muted">{s.pricing.label ? `${s.pricing.label} · ` : ""}{s.pricing.note}</p>}
            <div className="pf-actions pf-actions--start">
              {canRequest && (
                <Link to={request} className="pf-btn pf-btn--primary">
                  Request Assistance
                </Link>
              )}
              {canBook && (
                <Link to={book} className="pf-btn pf-btn--outline">
                  <CalendarDays size={16} aria-hidden="true" /> Book a consultation
                </Link>
              )}
            </div>
          </article>
        </section>

        {s && s.included.length > 0 && (
          <section className="pf-section">
            <h2>What the Fockis team can help with</h2>
            <ul className="pf-checklist">
              {s.included.map((x) => (
                <li key={x}>
                  <Check size={16} aria-hidden="true" /> {x}
                </li>
              ))}
            </ul>
          </section>
        )}
        {s && s.faqs.length > 0 && (
          <section className="pf-section">
            <h2>Questions</h2>
            <div className="pf-faq">
              {s.faqs.map((f) => (
                <div key={f.question} className="pf-faq__item is-open">
                  <strong>{f.question}</strong>
                  <p>{f.answer}</p>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
      <PortfolioFooter />
    </div>
  );
}
