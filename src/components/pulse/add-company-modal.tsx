"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { TextField } from "@/components/ui/text-field";
import { Textarea } from "@/components/ui/textarea";
import { addPulseCompany } from "@/lib/pulse/actions";

// Add a portfolio company to Pulse by hand. Founder emails teach the router:
// future updates from those senders file themselves.
export function AddCompanyModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [domain, setDomain] = useState("");
  const [emails, setEmails] = useState("");
  const [pending, setPending] = useState(false);

  function close() {
    if (pending) return;
    onClose();
  }

  async function submit() {
    if (!name.trim() || pending) return;
    setPending(true);
    try {
      const result = await addPulseCompany({
        name: name.trim(),
        domain: domain.trim() || null,
        founderEmails: emails
          .split("\n")
          .map((e) => e.trim())
          .filter(Boolean),
      });
      if (result.ok) {
        toast("Company added.");
        setName("");
        setDomain("");
        setEmails("");
        onClose();
        router.refresh();
      } else {
        toast.error(result.error);
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <Modal open={open} onClose={close} title="Add a company" eyebrow="VCOS / Pulse">
      <div className="flex flex-col gap-5">
        <TextField
          label="Company name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={120}
          autoFocus
        />
        <TextField
          label="Domain"
          hint="Optional."
          value={domain}
          onChange={(e) => setDomain(e.target.value)}
          placeholder="company.com"
          maxLength={120}
        />
        <Textarea
          label="Founder emails"
          hint="One per line. Updates from these senders file themselves."
          rows={3}
          value={emails}
          onChange={(e) => setEmails(e.target.value)}
        />
        <div className="flex items-center justify-end gap-2">
          <Button type="button" variant="secondary" onClick={close} disabled={pending}>
            Cancel
          </Button>
          <Button type="button" onClick={submit} loading={pending} disabled={!name.trim()}>
            Add company
          </Button>
        </div>
      </div>
    </Modal>
  );
}
