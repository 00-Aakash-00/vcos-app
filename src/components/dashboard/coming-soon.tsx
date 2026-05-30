import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { monoFont } from "@/lib/brand-styles";

interface ComingSoonProps {
  product: string;
  tagline: string;
  body: string;
  icon: LucideIcon;
  figure: string;
}

// Shared, on-brand empty state for products not yet built (Clarity / Pulse / Vista / Tools).
export function ComingSoon({ product, tagline, body, icon: Icon, figure }: ComingSoonProps) {
  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center px-6">
      <div className="flex w-full max-w-md flex-col items-center gap-6 border border-dashed border-black/25 p-6 text-center sm:p-10">
        <div className="flex w-full items-center justify-between">
          <span className="text-[10px] uppercase tracking-[0.25em] text-black/40" style={monoFont}>
            VCOS / {product}
          </span>
          <span className="text-[10px] uppercase tracking-[0.25em] text-black/40" style={monoFont}>
            fig. {figure}
          </span>
        </div>

        <Icon size={28} strokeWidth={1.5} className="text-black/30" aria-hidden="true" />

        <div className="flex flex-col gap-2">
          <h1 className="text-2xl font-medium tracking-tight text-black md:text-3xl">{tagline}</h1>
          <p className="text-sm leading-snug text-black/60">{body}</p>
        </div>

        <span className="text-[10px] uppercase tracking-[0.25em] text-black/40" style={monoFont}>
          In private build · Flow is live today
        </span>

        <Link
          href="/"
          className="inline-flex h-9 items-center justify-center rounded-md border border-black/25 bg-transparent px-4 text-sm font-medium text-black transition-colors hover:bg-black/5"
        >
          Back to deal flow
        </Link>
      </div>
    </div>
  );
}
