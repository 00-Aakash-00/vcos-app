"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";

interface PopoverProps {
  // Render the trigger button yourself so it can be any styled element.
  renderTrigger: (args: { open: boolean; toggle: () => void }) => ReactNode;
  children: (args: { close: () => void }) => ReactNode;
  align?: "start" | "end";
  panelClassName?: string;
}

// Headless click-outside / Escape popover. No portal: the panel is positioned
// relative to the trigger. Used by the fund switcher and the user menu.
export function Popover({
  renderTrigger,
  children,
  align = "start",
  panelClassName = "",
}: PopoverProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className="relative">
      {renderTrigger({ open, toggle: () => setOpen((v) => !v) })}
      {open ? (
        <div
          className={`absolute z-50 mt-2 ${align === "end" ? "right-0" : "left-0"} ${panelClassName}`}
        >
          {children({ close: () => setOpen(false) })}
        </div>
      ) : null}
    </div>
  );
}
