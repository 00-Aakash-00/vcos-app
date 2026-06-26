"use client";

// The Clarity -> Vista promotion affordance. Mirrors Track in Pulse: the
// partner clicks, the funded deal becomes a Quarter Close position (no re-entry
// of the company), and the button becomes a read-only link to Vista.

import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { monoFont } from "@/lib/brand-styles";
import { promoteToQuarterClose } from "@/lib/quarter/actions";

export function TrackInVista({
  profileId,
  qcPositionId,
  dealStatus,
}: {
  profileId: string;
  qcPositionId: string | null;
  dealStatus: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  if (qcPositionId) {
    return (
      <Link
        href="/vista"
        className="inline-flex items-center gap-1 text-[10px] uppercase tracking-[0.2em] text-black/45 transition-colors hover:text-black"
        style={monoFont}
      >
        Tracked in Vista
        <ArrowRight size={12} strokeWidth={1.5} aria-hidden="true" />
      </Link>
    );
  }
  if (dealStatus !== "diligence" && dealStatus !== "in_portfolio") return null;

  return (
    <Button
      variant="secondary"
      loading={busy}
      className="h-9 px-4 text-xs"
      onClick={async () => {
        setBusy(true);
        const res = await promoteToQuarterClose(profileId);
        setBusy(false);
        if (res.ok) {
          toast.success("Added to the fund in Vista.");
          router.push("/vista");
        } else {
          toast.error(res.error);
        }
      }}
    >
      Track in Vista
    </Button>
  );
}
