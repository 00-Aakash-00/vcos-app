"use client";

import { usePathname } from "next/navigation";
import { monoFont } from "@/lib/brand-styles";
import { isActivePath, PRODUCTS, TOOLS } from "./nav-config";

// Routes outside the product/tools nav (e.g. /settings) get their label from the
// first path segment, so the breadcrumb never falls back to the wrong product.
function fallbackLabel(pathname: string): string {
  if (pathname === "/") return "Flow";
  const seg = pathname.split("/").filter(Boolean)[0];
  return seg ? seg.charAt(0).toUpperCase() + seg.slice(1) : "Flow";
}

export function PageTitle() {
  const pathname = usePathname();
  const active = [...PRODUCTS, ...TOOLS].find((item) => isActivePath(pathname, item.href));
  const label = active?.label ?? fallbackLabel(pathname);

  return (
    <span
      className="flex items-center gap-2 text-[11px] uppercase tracking-[0.25em] text-black/45"
      style={monoFont}
    >
      <span aria-hidden="true" className="text-black/25">
        /
      </span>
      <span className="text-black/55">{label}</span>
    </span>
  );
}
