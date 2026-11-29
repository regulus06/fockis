/**
 * PublicVisitorButton — the "I'm Visiting" button on a public organization
 * page. It asks the server whether Fockis Connect is on, then opens the
 * visitor form in a side panel (full screen on phones). Renders nothing when
 * the organization has turned the form or the button off.
 *
 * placement="hero": a button inside the page's action row (only when the
 * organization chose the hero position). placement="floating": a fixed
 * button in the corner (only when the organization chose floating).
 */

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { UserPlus } from "lucide-react";

import { connectApi, type ConnectButton } from "./connectApi";
import VisitorRegistrationPanel from "./VisitorRegistrationPanel";
import "./connect.scss";

const HEX = /^#[0-9a-f]{6}$/i;

export function useConnectButton(organizationId: string | undefined): ConnectButton | null {
  const [button, setButton] = useState<ConnectButton | null>(null);
  useEffect(() => {
    if (!organizationId) return;
    const controller = new AbortController();
    connectApi
      .button(organizationId, controller.signal)
      .then((b) => !controller.signal.aborted && setButton(b))
      .catch(() => !controller.signal.aborted && setButton(null));
    return () => controller.abort();
  }, [organizationId]);
  return button;
}

export default function PublicVisitorButton({
  organizationId,
  button,
  placement,
  className,
}: {
  organizationId: string;
  button: ConnectButton | null;
  placement: "hero" | "floating";
  className?: string;
}): React.JSX.Element | null {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open]);

  if (!button || !button.enabled || !button.showButton || button.position !== placement) return null;
  const color = HEX.test(button.color) ? button.color : undefined;

  const trigger = (
      <button
        type="button"
        className={(placement === "floating" ? "fcn-fab" : className ?? "fcn-btn fcn-btn--primary") as string}
        style={color ? ({ "--fcn-accent": color, background: color, borderColor: color } as React.CSSProperties) : undefined}
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
      >
        <UserPlus aria-hidden="true" /> {button.label}
      </button>
  );
  // Portals keep the fixed button / side panel clear of any transformed or clipped parent.
  const portal = (node: React.ReactNode) => (typeof document === "undefined" ? node : createPortal(node, document.body));

  return (
    <>
      {placement === "floating" ? portal(trigger) : trigger}
      {open && portal(
        <div className="fcn-drawer" role="dialog" aria-modal="true" aria-label={button.label}>
          <button type="button" className="fcn-drawer__scrim" aria-label="Close" tabIndex={-1} onClick={() => setOpen(false)} />
          <div className="fcn-drawer__panel">
            <VisitorRegistrationPanel organizationId={organizationId} source="page" onClose={() => setOpen(false)} compact />
          </div>
        </div>,
      )}
    </>
  );
}

/**
 * Self-loading version: fetches the button settings and renders it where
 * the organization chose (in place for "hero", fixed corner for "floating").
 */
export function AutoVisitorButton({ organizationId, className }: { organizationId: string; className?: string }): React.JSX.Element | null {
  const button = useConnectButton(organizationId);
  if (!button) return null;
  return <PublicVisitorButton organizationId={organizationId} button={button} placement={button.position} className={className} />;
}
