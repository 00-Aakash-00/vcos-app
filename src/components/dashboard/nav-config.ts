import {
  Activity,
  FileSignature,
  Inbox,
  LayoutDashboard,
  type LucideIcon,
  ScanSearch,
  Wrench,
} from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  tagline: string;
  icon: LucideIcon;
  /** Editorial figure number used by placeholder pages. */
  figure: string;
}

export const PRODUCTS: NavItem[] = [
  {
    href: "/",
    label: "Flow",
    tagline: "Inbound pitches, scored and routed.",
    icon: Inbox,
    figure: "001",
  },
  {
    href: "/clarity",
    label: "Clarity",
    tagline: "Diligence on autopilot.",
    icon: ScanSearch,
    figure: "002",
  },
  {
    href: "/pulse",
    label: "Pulse",
    tagline: "Every founder update, on the record.",
    icon: Activity,
    figure: "003",
  },
  {
    href: "/vista",
    label: "Vista",
    tagline: "The quarter, closed. LPs included.",
    icon: LayoutDashboard,
    figure: "004",
  },
  {
    href: "/terms",
    label: "Terms",
    tagline: "From conviction to close.",
    icon: FileSignature,
    figure: "005",
  },
];

export const TOOLS: NavItem[] = [
  {
    href: "/tools",
    label: "Tools",
    tagline: "Fund admin utilities, consolidated.",
    icon: Wrench,
    figure: "006",
  },
];

export function isActivePath(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname.startsWith(href);
}
