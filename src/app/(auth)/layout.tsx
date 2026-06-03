import Image from "next/image";
import type { ReactNode } from "react";
import { Toaster } from "@/components/ui/toaster";
import { gradientSerifAccentStyle, gradientTextClassName, monoFont } from "@/lib/brand-styles";

// Auth shell: a flat near-black brand panel (desktop) beside the off-white form
// column. No sidebar/top-nav. Stays within the Locked Brand Reference.
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh w-full">
      <aside className="relative hidden w-[44%] max-w-[600px] flex-col justify-between overflow-hidden bg-[#0a0a0a] p-12 lg:flex">
        <Image
          src="/images/brand/vcos-logo-white.png"
          alt="VCOS"
          width={132}
          height={32}
          className="h-7 w-auto object-contain"
          priority
        />

        <div className="max-w-md">
          <span className="text-[10px] uppercase tracking-[0.25em] text-white/45" style={monoFont}>
            the operating system
          </span>
          <h1 className="mt-5 text-4xl font-medium leading-[1.02] tracking-tight text-white xl:text-5xl">
            The operating system for AI-first venture{" "}
            <span
              className={`${gradientTextClassName} font-semibold italic`}
              style={gradientSerifAccentStyle}
            >
              capital.
            </span>
          </h1>
          <p className="mt-6 max-w-sm text-sm leading-relaxed text-white/65">
            Deal flow, diligence, and fund admin. One surface, run by software, built for partners.
          </p>
        </div>

        <div className="border-white/15 border-t border-dashed pt-5">
          <span className="text-[10px] uppercase tracking-[0.25em] text-white/35" style={monoFont}>
            conviction · signal · thesis
          </span>
        </div>
      </aside>

      <main className="flex flex-1 items-center justify-center px-6 py-12 sm:px-10">
        <div className="w-full max-w-sm">
          <Image
            src="/images/brand/icon.png"
            alt="VCOS"
            width={36}
            height={36}
            className="mb-8 h-9 w-9 object-contain lg:hidden"
            priority
          />
          {children}
        </div>
      </main>

      <Toaster />
    </div>
  );
}
