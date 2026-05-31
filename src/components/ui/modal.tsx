"use client";

import { X } from "lucide-react";
import { type ReactNode, useEffect } from "react";
import { createPortal } from "react-dom";
import { monoFont } from "@/lib/brand-styles";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  eyebrow?: string;
  figure?: string;
  children: ReactNode;
}

// Centered dialog on a near-black scrim. Sharp corners, dashed frame, no shadow.
export function Modal({ open, onClose, title, eyebrow = "VCOS", figure, children }: ModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Close dialog"
        className="absolute inset-0 cursor-default bg-black/40"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        className="relative w-full max-w-md border border-dashed border-black/25 bg-background p-6 sm:p-8"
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
        <h2 className="mb-5 text-2xl font-medium tracking-tight text-black">{title}</h2>
        {children}
      </div>
    </div>,
    document.body,
  );
}
