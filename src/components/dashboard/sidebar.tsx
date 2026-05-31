"use client";

import { PanelLeftClose, PanelLeftOpen, Settings } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { monoFont } from "@/lib/brand-styles";
import { isActivePath, PRODUCTS, TOOLS } from "./nav-config";
import { NavLink } from "./nav-link";

export function Sidebar() {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);

  return (
    <aside
      className={`hidden shrink-0 flex-col overflow-hidden border-r border-dashed border-black/25 bg-background px-3 py-5 transition-[width] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] lg:flex ${
        collapsed ? "w-16" : "w-60"
      }`}
    >
      <Link
        href="/"
        aria-label="VCOS home"
        className={`mb-6 flex h-8 items-center px-2 ${collapsed ? "justify-center" : "gap-2.5"}`}
      >
        <Image
          src="/images/brand/icon.png"
          alt="VCOS"
          width={32}
          height={32}
          className="h-8 w-8 shrink-0 object-contain"
          priority
        />
        {collapsed ? null : (
          <span className="whitespace-nowrap font-semibold text-lg text-black tracking-tight">
            VCOS
          </span>
        )}
      </Link>

      <nav className="flex flex-1 flex-col">
        {collapsed ? (
          <div className="pt-2" />
        ) : (
          <p
            className="px-2 pt-3 pb-2 text-[10px] uppercase tracking-[0.25em] text-black/45"
            style={monoFont}
          >
            Products
          </p>
        )}
        {PRODUCTS.map((item) => (
          <NavLink
            key={item.href}
            item={item}
            active={isActivePath(pathname, item.href)}
            collapsed={collapsed}
          />
        ))}

        {collapsed ? (
          <div className="mx-2 my-3 border-black/15 border-t border-dashed" />
        ) : (
          <p
            className="px-2 pt-5 pb-2 text-[10px] uppercase tracking-[0.25em] text-black/45"
            style={monoFont}
          >
            Tools
          </p>
        )}
        {TOOLS.map((item) => (
          <NavLink
            key={item.href}
            item={item}
            active={isActivePath(pathname, item.href)}
            collapsed={collapsed}
          />
        ))}
      </nav>

      <Link
        href="/settings"
        aria-label="Settings"
        title="Settings"
        className={`mb-1 flex h-9 items-center px-2 text-sm outline-none transition-colors hover:bg-black/[0.04] active:scale-[0.98] ${
          isActivePath(pathname, "/settings") ? "text-black" : "text-black/55 hover:text-black"
        } ${collapsed ? "justify-center" : "gap-2.5"}`}
      >
        <Settings size={16} strokeWidth={1.5} className="shrink-0" />
        {collapsed ? null : <span className="whitespace-nowrap">Settings</span>}
      </Link>

      <button
        type="button"
        onClick={() => setCollapsed((value) => !value)}
        aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        className={`flex h-9 items-center px-2 text-black/55 text-sm outline-none transition-colors hover:bg-black/[0.04] hover:text-black active:scale-[0.98] ${
          collapsed ? "justify-center" : "gap-2.5"
        }`}
      >
        {collapsed ? (
          <PanelLeftOpen size={16} strokeWidth={1.5} className="shrink-0" />
        ) : (
          <PanelLeftClose size={16} strokeWidth={1.5} className="shrink-0" />
        )}
        {collapsed ? null : <span className="whitespace-nowrap">Collapse</span>}
      </button>
    </aside>
  );
}
