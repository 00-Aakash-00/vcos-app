"use client";

import { Menu } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Drawer } from "vaul";
import { useIsBelowDesktop } from "@/hooks/use-mobile";
import { monoFont } from "@/lib/brand-styles";
import { isActivePath, PRODUCTS, TOOLS } from "./nav-config";
import { NavLink } from "./nav-link";

function SectionLabel({ children }: { children: string }) {
  return (
    <p
      className="px-2 pt-5 pb-2 text-[10px] uppercase tracking-[0.25em] text-black/45 first:pt-3"
      style={monoFont}
    >
      {children}
    </p>
  );
}

export function MobileNav() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const belowDesktop = useIsBelowDesktop();

  // Close on navigation and whenever the viewport grows to desktop (sidebar takes over).
  // biome-ignore lint/correctness/useExhaustiveDependencies: close only on route change
  useEffect(() => {
    setOpen(false);
  }, [pathname]);
  useEffect(() => {
    if (!belowDesktop) setOpen(false);
  }, [belowDesktop]);

  const close = () => setOpen(false);

  return (
    <Drawer.Root direction="left" open={open} onOpenChange={setOpen}>
      <Drawer.Trigger asChild>
        <button
          type="button"
          aria-label="Open navigation"
          className="-ml-1 inline-flex h-9 w-9 items-center justify-center rounded-md text-black/60 transition-colors hover:bg-black/5 hover:text-black active:scale-[0.97] lg:hidden"
        >
          <Menu size={18} strokeWidth={1.5} />
        </button>
      </Drawer.Trigger>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-40 bg-black/40 lg:hidden" />
        <Drawer.Content className="fixed top-0 bottom-0 left-0 z-50 flex w-64 max-w-[82vw] flex-col border-r border-dashed border-black/25 bg-background px-3 py-5 outline-none lg:hidden">
          <Drawer.Title className="sr-only">VCOS navigation</Drawer.Title>
          <Drawer.Description className="sr-only">Products and tools</Drawer.Description>

          <Link
            href="/"
            aria-label="VCOS home"
            onClick={close}
            className="mb-6 flex h-8 items-center gap-2.5 px-2"
          >
            <Image
              src="/images/brand/icon.png"
              alt="VCOS"
              width={32}
              height={32}
              className="h-8 w-8 shrink-0 object-contain"
            />
            <span className="font-semibold text-lg text-black tracking-tight">VCOS</span>
          </Link>

          <nav className="flex flex-1 flex-col">
            <SectionLabel>Products</SectionLabel>
            {PRODUCTS.map((item) => (
              <NavLink
                key={item.href}
                item={item}
                active={isActivePath(pathname, item.href)}
                onNavigate={close}
              />
            ))}
            <SectionLabel>Tools</SectionLabel>
            {TOOLS.map((item) => (
              <NavLink
                key={item.href}
                item={item}
                active={isActivePath(pathname, item.href)}
                onNavigate={close}
              />
            ))}
          </nav>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
