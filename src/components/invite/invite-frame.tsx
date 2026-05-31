import type { ReactNode } from "react";
import { monoFont } from "@/lib/brand-styles";

// Server-safe framed card used by every invite state. Dashed border, fig caption.
export function InviteFrame({
  figure = "00I",
  children,
}: {
  figure?: string;
  children: ReactNode;
}) {
  return (
    <div className="border border-black/25 border-dashed bg-background p-6 sm:p-8">
      <div className="flex items-center justify-between">
        <span className="text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
          VCOS / Invitation
        </span>
        <span className="text-[10px] uppercase tracking-[0.25em] text-black/30" style={monoFont}>
          fig. {figure}
        </span>
      </div>
      <div className="mt-7">{children}</div>
    </div>
  );
}
