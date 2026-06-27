// Static, brand-locked loading shells for the Instant-Navigation Suspense
// fallbacks. They mirror each surface's own dashed-frame structure mid-load
// rather than showing a spinner. No pulse/shimmer: the Locked Brand Reference
// reserves animate-pulse for the live-status dot, so these stay still and quiet.

function Bar({ className = "" }: { className?: string }) {
  return <div className={`rounded-[2px] bg-black/[0.06] ${className}`} aria-hidden="true" />;
}

const HEAD_COLS = ["c1", "c2", "c3", "c4", "c5"];
const ROW_KEYS = ["r1", "r2", "r3", "r4", "r5", "r6", "r7", "r8"];
const SIDEBAR_PRODUCTS = ["p1", "p2", "p3", "p4", "p5"];

// Left-nav placeholder (w-60, dashed right border) shown while the client
// Sidebar — which reads usePathname for active state — streams in. Mirrors the
// real expanded sidebar's structure so there is no layout shift.
export function SidebarSkeleton() {
  return (
    <aside className="hidden w-60 shrink-0 flex-col overflow-hidden border-r border-dashed border-black/25 bg-background px-3 py-5 lg:flex">
      <div className="mb-6 flex h-8 items-center gap-2.5 px-2">
        <Bar className="h-8 w-8 rounded-md" />
        <Bar className="h-4 w-16" />
      </div>
      <div className="flex flex-1 flex-col">
        <Bar className="mx-2 mt-3 mb-3 h-2 w-16" />
        {SIDEBAR_PRODUCTS.map((p) => (
          <div key={p} className="flex h-9 items-center gap-2.5 px-2">
            <Bar className="h-4 w-4 rounded-[2px]" />
            <Bar className="h-3 w-20" />
          </div>
        ))}
        <Bar className="mx-2 mt-5 mb-3 h-2 w-12" />
        <div className="flex h-9 items-center gap-2.5 px-2">
          <Bar className="h-4 w-4 rounded-[2px]" />
          <Bar className="h-3 w-16" />
        </div>
      </div>
    </aside>
  );
}
const CELL_WIDTHS = ["w-40", "w-48", "w-32", "w-20", "w-16"];
const TABS = [
  { k: "t1", w: "w-16" },
  { k: "t2", w: "w-14" },
  { k: "t3", w: "w-20" },
  { k: "t4", w: "w-16" },
];

function PageHeaderSkeleton() {
  return (
    <div className="mb-6 border-b border-dashed border-black/25 pb-6">
      <Bar className="h-2.5 w-32" />
      <Bar className="mt-3 h-9 w-72 max-w-[70%]" />
    </div>
  );
}

// Top-nav chrome placeholder (h-16, dashed bottom) shown while profile/context load.
export function TopNavSkeleton() {
  return (
    <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-dashed border-black/25 bg-background px-4 md:px-6">
      <div className="flex items-center gap-3">
        <Bar className="h-5 w-28" />
        <Bar className="h-3 w-16" />
      </div>
      <div className="flex items-center gap-3">
        <Bar className="hidden h-9 w-64 md:block" />
        <Bar className="h-9 w-9 rounded-md" />
        <Bar className="h-6 w-24" />
      </div>
    </header>
  );
}

// List / table routes (Flow, Clarity, Pulse, Terms, Metrics).
export function TableSkeleton() {
  return (
    <div className="px-4 py-6 md:px-6">
      <PageHeaderSkeleton />
      <div className="border border-dashed border-black/20">
        <div className="flex items-center gap-6 border-b border-dashed border-black/15 px-4 py-3">
          {HEAD_COLS.map((c, i) => (
            <Bar key={c} className={`h-2.5 ${CELL_WIDTHS[i]}`} />
          ))}
        </div>
        {ROW_KEYS.map((r) => (
          <div
            key={r}
            className="flex items-center gap-6 border-b border-dashed border-black/10 px-4 py-4 last:border-b-0"
          >
            {CELL_WIDTHS.map((w, i) => (
              <Bar key={`${r}-${HEAD_COLS[i]}`} className={`h-3 ${w}`} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

// Detail / workspace / form routes (Clarity/Pulse/Terms detail, Vista, Settings).
export function WorkspaceSkeleton() {
  return (
    <div className="px-4 py-6 md:px-6">
      <PageHeaderSkeleton />
      <div className="flex gap-6 border-b border-dashed border-black/15 pb-3">
        {TABS.map((t) => (
          <Bar key={t.k} className={`h-3 ${t.w}`} />
        ))}
      </div>
      <div className="mt-6 space-y-3">
        <Bar className="h-3 w-full max-w-2xl" />
        <Bar className="h-3 w-full max-w-xl" />
        <Bar className="h-3 w-full max-w-lg" />
        <Bar className="mt-6 h-40 w-full border border-dashed border-black/15 bg-black/[0.02]" />
      </div>
    </div>
  );
}
