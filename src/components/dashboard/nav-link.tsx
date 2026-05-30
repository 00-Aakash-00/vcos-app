import Link from "next/link";
import type { NavItem } from "./nav-config";

export function NavLink({
  item,
  active,
  collapsed = false,
  onNavigate,
}: {
  item: NavItem;
  active: boolean;
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const { icon: Icon } = item;
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      title={collapsed ? item.label : undefined}
      onClick={onNavigate}
      className={`group relative flex h-10 items-center px-2 text-sm outline-none active:scale-[0.98] sm:h-9 ${
        collapsed ? "justify-center" : "gap-2.5"
      } ${
        active
          ? "font-medium text-black"
          : "text-black/60 transition-colors hover:bg-black/[0.04] hover:text-black"
      }`}
    >
      {active ? (
        <span
          aria-hidden="true"
          className="absolute top-1 bottom-1 left-0 w-[2px] bg-brand-orange"
        />
      ) : null}
      <Icon
        size={16}
        strokeWidth={1.5}
        className={`shrink-0 ${active ? "text-black" : "text-black/50 group-hover:text-black/80"}`}
      />
      {collapsed ? null : <span className="whitespace-nowrap">{item.label}</span>}
    </Link>
  );
}
