import { Bell, Search } from "lucide-react";
import { monoFont } from "@/lib/brand-styles";
import { MobileNav } from "./mobile-nav";
import { PageTitle } from "./page-title";

// Top chrome bar. Search + notifications are visual placeholders for v1 (no wiring yet).
export function TopNav() {
  return (
    <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-dashed border-black/25 bg-background px-4 md:px-6">
      <div className="flex min-w-0 items-center gap-2">
        <MobileNav />
        <PageTitle />
      </div>

      <div className="flex items-center gap-2 sm:gap-3">
        <div className="relative hidden md:block">
          <Search
            size={16}
            strokeWidth={1.5}
            aria-hidden="true"
            className="-translate-y-1/2 pointer-events-none absolute top-1/2 left-3 text-black/40"
          />
          <input
            type="search"
            aria-label="Search deals, founders, sectors"
            placeholder="Search deals, founders, sectors"
            className="h-9 w-64 border border-dashed border-black/25 bg-transparent pr-3 pl-9 text-sm text-black outline-none transition-colors placeholder:text-black/40 focus:border-black/40"
          />
        </div>

        <button
          type="button"
          aria-label="Notifications"
          className="inline-flex h-9 w-9 items-center justify-center rounded-md text-black/55 transition-colors hover:bg-black/5 hover:text-black active:scale-[0.97]"
        >
          <Bell size={16} strokeWidth={1.5} />
        </button>

        <div className="flex items-center gap-2.5 border-l border-dashed border-black/25 pl-3">
          <span className="flex h-8 w-8 items-center justify-center rounded-md bg-[#0a0a0a] text-[11px] font-medium text-white">
            AH
          </span>
          <div className="hidden flex-col leading-tight lg:flex">
            <span className="text-sm font-medium text-black">Aakash Harish</span>
            <span className="text-[10px] uppercase tracking-[0.2em] text-black/45" style={monoFont}>
              General Partner
            </span>
          </div>
        </div>
      </div>
    </header>
  );
}
