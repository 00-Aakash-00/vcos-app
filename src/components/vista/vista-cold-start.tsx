import Link from "next/link";
import { monoFont, serifFont } from "@/lib/brand-styles";

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
      {children}
    </p>
  );
}

// First run: no fund on record yet. A single dashed frame that explains the
// quarter-close loop and points at setup.
export function VistaColdStart() {
  return (
    <div className="flex min-h-[80vh] flex-col justify-center px-4 py-6 md:px-6">
      <div className="vcos-rise w-full border border-dashed border-black/25 p-6 sm:p-10 md:p-14">
        <div className="flex items-center justify-between">
          <SectionLabel>VCOS / Vista</SectionLabel>
          <span className="text-[10px] uppercase tracking-[0.25em] text-black/30" style={monoFont}>
            fig. 004
          </span>
        </div>

        <h1 className="mt-8 max-w-2xl text-3xl font-medium leading-[1.05] tracking-tight text-black md:text-5xl">
          Three days of Excel,{" "}
          <span className="font-semibold italic" style={serifFont}>
            retired.
          </span>
        </h1>
        <p className="mt-4 max-w-xl text-sm leading-snug text-black/60 md:text-base">
          Your LPA becomes a register of terms you confirm. The quarter&apos;s numbers are computed
          in code, not pasted between sheets. The LP letter arrives drafted, ready for your edit.
        </p>
        <p className="mt-6 text-[11px] text-black/45" style={monoFont}>
          Every figure is computed in code. Every claim shows its source.
        </p>

        <div className="mt-8 flex flex-wrap items-center gap-2">
          <Link
            href="/vista/setup"
            className="inline-flex h-11 items-center justify-center rounded-md bg-black px-5 text-sm font-medium text-white transition-[transform,background-color] hover:bg-black/85 active:scale-[0.98]"
          >
            Set up your fund
          </Link>
          <Link
            href="/pulse"
            className="inline-flex h-11 items-center justify-center rounded-md border border-black/15 bg-transparent px-5 text-sm font-medium text-black transition-[transform,background-color] hover:bg-black/5 active:scale-[0.98]"
          >
            Open Pulse
          </Link>
        </div>
      </div>
    </div>
  );
}
