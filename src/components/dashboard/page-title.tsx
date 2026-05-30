"use client";

import { usePathname } from "next/navigation";
import { monoFont } from "@/lib/brand-styles";
import { isActivePath, PRODUCTS, TOOLS } from "./nav-config";

export function PageTitle() {
  const pathname = usePathname();
  const active = [...PRODUCTS, ...TOOLS].find((item) => isActivePath(pathname, item.href));
  const label = active?.label ?? "Flow";

  return (
    <span className="text-[11px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
      VCOS / <span className="text-black">{label}</span>
    </span>
  );
}
