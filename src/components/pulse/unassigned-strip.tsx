"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { formatReceived } from "@/components/flow/inbound-format";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { SelectField } from "@/components/ui/select-field";
import { monoFont } from "@/lib/brand-styles";
import { assignUpdateToCompany, sendUpdateToFlow } from "@/lib/pulse/actions";
import type { UpdateView } from "@/lib/pulse/queries";

interface CompanyOption {
  id: string;
  name: string;
}

// One email Pulse could not place: the partner names the company (teaching the
// sender for next time) or sends it to Flow because it is really a pitch.
function UnassignedRow({ update, companies }: { update: UpdateView; companies: CompanyOption[] }) {
  const router = useRouter();
  const [companyId, setCompanyId] = useState("");
  const [filing, setFiling] = useState(false);
  const [dealOpen, setDealOpen] = useState(false);
  const [dealPending, setDealPending] = useState(false);

  async function file() {
    if (!companyId || filing) return;
    setFiling(true);
    try {
      const result = await assignUpdateToCompany(update.id, companyId);
      if (result.ok) {
        toast("Filed. Pulse is reading it now.");
        router.refresh();
      } else {
        toast.error(result.error);
      }
    } finally {
      setFiling(false);
    }
  }

  async function sendToFlow() {
    if (dealPending) return;
    setDealPending(true);
    try {
      const result = await sendUpdateToFlow(update.id);
      if (result.ok) {
        toast("Sent to Flow.");
        setDealOpen(false);
        router.refresh();
      } else {
        toast.error(result.error);
      }
    } finally {
      setDealPending(false);
    }
  }

  const sender = update.senderName ?? update.senderEmail ?? "Unknown sender";

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border border-dashed border-black/25 px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-black">
          {update.subject?.trim() || "Untitled update"}
        </p>
        <p className="mt-0.5 truncate text-[10px] text-black/45 tabular-nums" style={monoFont}>
          {sender} · {formatReceived(update.createdAt)}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-48">
          <SelectField
            aria-label={`Choose the company for "${update.subject ?? "this update"}"`}
            options={[
              { value: "", label: "Choose a company" },
              ...companies.map((c) => ({ value: c.id, label: c.name })),
            ]}
            value={companyId}
            onChange={(e) => setCompanyId(e.target.value)}
            disabled={filing}
          />
        </div>
        <button
          type="button"
          disabled={!companyId || filing}
          onClick={file}
          className="inline-flex h-9 items-center justify-center rounded-md bg-black px-3.5 text-sm font-medium text-white transition-[transform,background-color] hover:bg-black/85 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
        >
          {filing ? "Filing" : "File"}
        </button>
        <button
          type="button"
          disabled={dealPending}
          onClick={() => setDealOpen(true)}
          className="inline-flex h-9 items-center justify-center rounded-md px-2.5 text-sm font-medium text-black/55 transition-[transform,color,background-color] hover:bg-black/5 hover:text-black active:scale-[0.98] disabled:opacity-45"
        >
          This is a deal
        </button>
      </div>

      <ConfirmDialog
        open={dealOpen}
        onClose={() => {
          if (!dealPending) setDealOpen(false);
        }}
        onConfirm={sendToFlow}
        pending={dealPending}
        title="Send this to Flow?"
        body="It leaves Pulse and lands in Flow as a pitch, read and routed like any other deal."
        confirmLabel="Send to Flow"
      />
    </div>
  );
}

// Unassigned updates, one dashed row each. Rendered above the review queue in
// the "Needs your review" zone.
export function UnassignedStrip({
  updates,
  companies,
}: {
  updates: UpdateView[];
  companies: CompanyOption[];
}) {
  if (updates.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      {updates.map((update) => (
        <UnassignedRow key={update.id} update={update} companies={companies} />
      ))}
    </div>
  );
}
