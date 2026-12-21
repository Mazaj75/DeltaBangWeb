import { useEffect, type ReactNode } from "react";

/** A pop-up over the page. Escape or a click on the dimmed backdrop closes it. */
export function Overlay({ title, onClose, children, width = 520, titleColor, closeLabel = "Close" }: {
  title: ReactNode;
  onClose?: () => void;
  children: ReactNode;
  width?: number;
  titleColor?: string;
  closeLabel?: string;
}) {
  useEffect(() => {
    if (!onClose) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [onClose]);

  return (
    <div className="overlay-dim" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="overlay" style={{ maxWidth: width }} role="dialog" aria-modal="true">
        <div className="overlay-head">
          <h2 style={titleColor ? { color: titleColor } : undefined}>{title}</h2>
          {onClose ? (
            <button className="btn ghost" onClick={onClose}>
              {closeLabel}
            </button>
          ) : null}
        </div>
        <div className="overlay-body">{children}</div>
      </div>
    </div>
  );
}
