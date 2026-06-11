"use client";

// The Clarity -> Pulse promotion affordance. One-way and explicit: the partner
// clicks, the deal becomes a portfolio company (and leaves Flow scoring), and
// the button becomes a read-only link. No un-promotion exists.

import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { monoFont } from "@/lib/brand-styles";
import { promoteToPortfolio } from "@/lib/pulse/actions";

export function TrackInPulse({
  profileId,
  pulseCompanyId,
  dealStatus,
}: {
  profileId: string;
  pulseCompanyId: string | null;
  dealStatus: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  if (pulseCompanyId || dealStatus === "in_portfolio") {
    return (
      <Link
        href={pulseCompanyId ? `/pulse/${pulseCompanyId}` : "/pulse"}
        className="inline-flex items-center gap-1 text-[10px] uppercase tracking-[0.2em] text-black/45 transition-colors hover:text-black"
        style={monoFont}
      >
        Tracked in Pulse
        <ArrowRight size={12} strokeWidth={1.5} aria-hidden="true" />
      </Link>
    );
  }
  if (dealStatus !== "diligence") return null;

  return (
    <Button
      variant="secondary"
      loading={busy}
      className="h-9 px-4 text-xs"
      onClick={async () => {
        setBusy(true);
        const res = await promoteToPortfolio(profileId);
        setBusy(false);
        if (res.ok) {
          toast.success("Tracked in Pulse. Founder updates will build its ledger.");
          router.push(`/pulse/${res.data}`);
        } else {
          toast.error(res.error);
        }
      }}
    >
      Track in Pulse
    </Button>
  );
}
