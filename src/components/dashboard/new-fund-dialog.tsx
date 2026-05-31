"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/form-error";
import { Modal } from "@/components/ui/modal";
import { TextField } from "@/components/ui/text-field";
import { createFund } from "@/lib/funds/actions";

interface NewFundDialogProps {
  open: boolean;
  onClose: () => void;
}

export function NewFundDialog({ open, onClose }: NewFundDialogProps) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function close() {
    if (pending) return;
    setName("");
    setError(null);
    onClose();
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await createFund(name);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setName("");
      onClose();
      // Open the thesis survey for the new fund (handled by OnboardingController).
      if (result.data?.fundId) router.push(`/?onboard_fund=${result.data.fundId}`);
      else router.refresh();
    });
  }

  return (
    <Modal open={open} onClose={close} title="Create a fund" eyebrow="VCOS / New fund" figure="00F">
      <form onSubmit={submit} className="flex flex-col gap-5">
        <TextField
          label="Fund name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="AH Capital"
          autoFocus
          maxLength={120}
          required
        />
        <p className="-mt-2 text-xs leading-snug text-black/45">
          You'll be the admin. Invite partners and set their roles once it's created.
        </p>
        {error ? <FormError>{error}</FormError> : null}
        <div className="flex items-center justify-end gap-2">
          <Button type="button" variant="secondary" onClick={close} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" loading={pending}>
            Create fund
          </Button>
        </div>
      </form>
    </Modal>
  );
}
