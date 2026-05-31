"use client";

import { ChevronDown, LogOut, Settings } from "lucide-react";
import Link from "next/link";
import { Popover } from "@/components/ui/popover";
import { signout } from "@/lib/auth/actions";
import { monoFont } from "@/lib/brand-styles";
import { getInitials } from "@/lib/format";
import type { Profile } from "@/lib/funds/types";

export function UserMenu({ profile }: { profile: Profile }) {
  const initials = getInitials(profile.fullName, profile.email);
  const displayName = profile.fullName?.trim() || profile.email;

  return (
    <Popover
      align="end"
      panelClassName="w-64 border border-dashed border-black/25 bg-background"
      renderTrigger={({ open, toggle }) => (
        <button
          type="button"
          onClick={toggle}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label="Account menu"
          className="flex h-9 items-center gap-2 rounded-md pr-1.5 pl-1 outline-none transition-colors hover:bg-black/5"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-[#0a0a0a] text-[11px] font-medium text-white">
            {initials}
          </span>
          <span className="hidden max-w-[140px] truncate text-sm font-medium text-black lg:block">
            {displayName}
          </span>
          <ChevronDown
            size={14}
            strokeWidth={1.5}
            className="hidden text-black/35 lg:block"
            aria-hidden="true"
          />
        </button>
      )}
    >
      {({ close }) => (
        <div className="flex flex-col p-1.5">
          <div className="flex items-center gap-2.5 px-2 py-2">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-[#0a0a0a] text-xs font-medium text-white">
              {initials}
            </span>
            <div className="flex min-w-0 flex-col leading-tight">
              <span className="truncate text-sm font-medium text-black">{displayName}</span>
              <span
                className="truncate text-[10px] uppercase tracking-[0.15em] text-black/45"
                style={monoFont}
              >
                {profile.email}
              </span>
            </div>
          </div>

          <div className="mx-2 my-1 border-black/15 border-t border-dashed" />

          <Link
            href="/settings"
            onClick={close}
            className="flex h-9 items-center gap-2 rounded-md px-2 text-sm text-black/70 outline-none transition-colors hover:bg-black/5 hover:text-black"
          >
            <Settings size={16} strokeWidth={1.5} aria-hidden="true" />
            <span className="font-medium">Settings</span>
          </Link>

          <form action={signout}>
            <button
              type="submit"
              className="flex h-9 w-full items-center gap-2 rounded-md px-2 text-left text-sm text-black/70 outline-none transition-colors hover:bg-black/5 hover:text-black"
            >
              <LogOut size={16} strokeWidth={1.5} aria-hidden="true" />
              <span className="font-medium">Sign out</span>
            </button>
          </form>
        </div>
      )}
    </Popover>
  );
}
