"use client";

import { X } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { useScrollLockEscape } from "@/hooks/use-scroll-lock-escape";
import { monoFont } from "@/lib/brand-styles";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  eyebrow?: string;
  figure?: string;
  // Tailwind max-width for the panel. Defaults to a compact dialog; wider surfaces
  // (e.g. the integration guide with code blocks) pass their own.
  widthClassName?: string;
  // Optional action rendered at the extreme right of the title row (e.g. a
  // "Copy AI prompt" button on the integration guide).
  headerAction?: ReactNode;
  children: ReactNode;
}

// Centered dialog on a near-black scrim. Sharp corners, dashed frame, no shadow.
export function Modal({
  open,
  onClose,
  title,
  eyebrow = "VCOS",
  figure,
  widthClassName = "max-w-md",
  headerAction,
  children,
}: ModalProps) {
  const titleId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  // Without this the panel below cannot be wheel-scrolled when opened from the Flow drawer.
  useScrollLockEscape(rootRef);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    // Restore what was there rather than clearing: opened from inside an already
    // scroll-locked surface (the Flow drawer), clearing unlocks the page behind it.
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    // pointer-events-auto and the capture-phase stop are what make this usable from
    // inside a vaul drawer. vaul's Drawer.Root defaults to modal=true, so Radix sets
    // `pointer-events: none` on <body> and this portal inherits it: every control in
    // here stops being a hit target, the click lands on the page behind, and Radix's
    // outside-dismiss closes the DRAWER while this dialog stays open. That was live on
    // the Flow drawer's delete confirm, where Cancel did nothing and left an orphaned
    // "Delete this deal?" on screen. Stopping pointerdown in capture keeps the drawer
    // from dismissing underneath a click that belongs to this dialog.
    <div
      ref={rootRef}
      className="pointer-events-auto fixed inset-0 z-[60] flex items-center justify-center p-4"
      onPointerDownCapture={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        aria-label="Close dialog"
        className="absolute inset-0 cursor-default bg-black/40"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`relative max-h-[90dvh] w-full overflow-y-auto border border-dashed border-black/25 bg-background p-6 sm:p-8 ${widthClassName}`}
      >
        <div className="mb-5 flex items-start justify-between gap-4">
          <div className="flex items-center gap-2">
            <span
              className="text-[10px] uppercase tracking-[0.25em] text-black/45"
              style={monoFont}
            >
              {eyebrow}
            </span>
            {figure ? (
              <span
                className="text-[10px] uppercase tracking-[0.25em] text-black/30"
                style={monoFont}
              >
                fig. {figure}
              </span>
            ) : null}
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="-mt-1 -mr-1 inline-flex h-8 w-8 items-center justify-center rounded-md text-black/45 transition-colors hover:bg-black/5 hover:text-black"
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>
        <div className="mb-5 flex items-start justify-between gap-4">
          <h2 id={titleId} className="text-2xl font-medium tracking-tight text-black">
            {title}
          </h2>
          {headerAction ? <div className="shrink-0">{headerAction}</div> : null}
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}
