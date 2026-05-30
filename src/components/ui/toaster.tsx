"use client";

import { Toaster as SonnerToaster } from "sonner";

// Branded sonner Toaster. Near-black inverted surface so toasts read as the system
// speaking and separate cleanly from the warm off-white app without a shadow (shadows
// are banned by the brand). No close button by design.
export function Toaster() {
  return (
    <SonnerToaster
      position="bottom-right"
      duration={4000}
      visibleToasts={3}
      gap={8}
      offset={24}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast:
            "w-[calc(100vw-2rem)] max-w-[360px] flex items-start gap-3 border border-dashed border-white/25 bg-[#0a0a0a] px-4 py-3 text-white",
          title: "text-sm font-medium leading-snug text-white",
          description: "mt-0.5 text-xs leading-snug text-white/70",
          icon: "mt-0.5 shrink-0 [&>svg]:h-4 [&>svg]:w-4 [&>svg]:stroke-[1.5] text-white/80",
          actionButton:
            "ml-auto shrink-0 inline-flex h-7 items-center rounded-md border border-white/25 bg-transparent px-2.5 text-xs font-medium text-white transition-colors hover:bg-white/10",
          cancelButton:
            "shrink-0 inline-flex h-7 items-center rounded-md px-2.5 text-xs text-white/60 transition-colors hover:text-white",
        },
      }}
    />
  );
}
