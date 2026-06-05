"use client";

import { BookText, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { monoFont } from "@/lib/brand-styles";
import type { CompanyWikiView } from "@/lib/clarity/wiki/queries";
import { Markdown } from "./markdown";

// Relative timestamp for the "updated" caption (client-side, refreshes on render).
function timeAgo(iso: string): string {
  const sec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (sec < 45) return "just now";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  if (day < 30) return `${day}d ago`;
  return new Date(iso).toLocaleDateString();
}

function Frame({ children }: { children: React.ReactNode }) {
  return <div className="border border-dashed border-black/25">{children}</div>;
}

function EmptyState({ icon, title, body }: { icon: React.ReactNode; title: string; body: string }) {
  return (
    <Frame>
      <div className="px-5 py-12 text-center">
        <span className="mx-auto block w-fit text-black/30">{icon}</span>
        <p className="mt-3 text-sm font-medium text-black/70">{title}</p>
        <p className="mx-auto mt-1.5 max-w-md text-sm text-black/50">{body}</p>
      </div>
    </Frame>
  );
}

// The compounding per-company knowledge base, compiled by the AI from the data room.
// Read-only: it rebuilds automatically as documents are added, removed, or retyped.
export function CompanyWikiPanel({
  wiki,
  docCount,
  docsWorking,
}: {
  wiki: CompanyWikiView | null;
  docCount: number;
  /** True while any document is still parsing/analyzing (a rebuild is coming). */
  docsWorking: boolean;
}) {
  const router = useRouter();

  // The wiki compiles in the background; poll while it is building/refreshing, while a
  // document is still being processed (a rebuild is imminent), or before the first
  // build with documents present, so it appears and updates without a manual refresh.
  const refreshing = wiki?.status === "building" || docsWorking;
  const polling = refreshing || (!wiki && docCount > 0);
  useEffect(() => {
    if (!polling) return;
    const t = setInterval(() => router.refresh(), 4000);
    return () => clearInterval(t);
  }, [polling, router]);

  const hasMarkdown = (wiki?.markdown ?? "").trim().length > 0;

  // Show the live wiki whenever there is content, even while a rebuild is in flight
  // (the caption flips to "updating" rather than blanking to a building state).
  if (hasMarkdown && wiki) {
    return (
      <Frame>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-black/25 px-5 py-4">
          <p className="text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
            Company wiki
          </p>
          <p className="text-[10px] text-black/40 tabular-nums" style={monoFont}>
            Compiled from {docCount} {docCount === 1 ? "document" : "documents"} ·{" "}
            {refreshing ? "updating" : `updated ${timeAgo(wiki.updatedAt)}`}
          </p>
        </div>
        <div className="px-5 py-5 sm:px-6">
          <div className="mx-auto max-w-3xl">
            <Markdown>{wiki.markdown ?? ""}</Markdown>
          </div>
        </div>
      </Frame>
    );
  }

  // First build (no content yet): show the building state.
  if (polling) {
    return (
      <EmptyState
        icon={<Loader2 size={26} strokeWidth={1.5} className="animate-spin" aria-hidden="true" />}
        title="Compiling the company wiki"
        body="The AI is reading your data room and writing a single knowledge base for this company. It updates automatically as documents finish processing."
      />
    );
  }

  return (
    <EmptyState
      icon={<BookText size={28} strokeWidth={1.5} aria-hidden="true" />}
      title="No company wiki yet"
      body="Upload documents to the data room and the AI compiles a living knowledge base for this company: what it does, what the data room says, the open questions, and the flags."
    />
  );
}
