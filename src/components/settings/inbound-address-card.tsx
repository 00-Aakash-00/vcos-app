"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { monoFont } from "@/lib/brand-styles";
import { SettingCard } from "./setting-card";

// Read-only display of the inbound address with a copy action. Personal and fund
// settings both use it; the copy is a tiny, reversible micro-interaction (icon
// swaps to a check for ~1.5s) that stays within the brand's restrained motion.
export function InboundAddressCard({
  address,
  scope,
}: {
  address: string;
  scope: "personal" | "fund";
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      toast("Address copied");
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Couldn't copy. Select and copy manually.");
    }
  }

  const description =
    scope === "fund"
      ? "Forward pitch decks, intros, and links here. Everything that lands is read by the analyzer and routed to Flow for the whole fund."
      : "Forward pitch decks, intros, and links here. Everything that lands is read by the analyzer and routed to your Flow.";

  return (
    <SettingCard title="Inbound address" description={description}>
      <div className="flex items-stretch gap-2">
        <div
          className="flex h-11 min-w-0 flex-1 items-center border border-black/25 border-dashed bg-black/[0.02] px-3 text-sm text-black/70"
          style={monoFont}
        >
          <span className="truncate">{address}</span>
        </div>
        <Button
          type="button"
          variant="secondary"
          onClick={copy}
          className="shrink-0 px-3"
          aria-label="Copy inbound address"
        >
          {copied ? (
            <Check size={16} strokeWidth={1.5} aria-hidden="true" />
          ) : (
            <Copy size={16} strokeWidth={1.5} aria-hidden="true" />
          )}
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
    </SettingCard>
  );
}
