"use client";

import { Check, Copy, KeyRound, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FormError } from "@/components/ui/form-error";
import { Modal } from "@/components/ui/modal";
import { TextField } from "@/components/ui/text-field";
import { monoFont } from "@/lib/brand-styles";
import { formatDate } from "@/lib/format";
import { createApiKey, revokeApiKey } from "@/lib/inbound/api-key-actions";
import type { ApiKeyRow } from "@/lib/inbound/api-keys";
import {
  buildAiPrompt,
  CopyAiPromptButton,
  GuideBody,
  IntegrationGuide,
} from "./integration-guide";
import { SettingCard } from "./setting-card";

// API keys + integration guide for the active scope. Companies can submit pitches
// to a website form that posts to the public intake endpoint authenticated by a key.
export function ApiKeysCard({
  apiKeys,
  scope,
}: {
  apiKeys: ApiKeyRow[];
  scope: "personal" | "fund";
}) {
  const [createOpen, setCreateOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  // Set after a successful create: the raw token (shown once) + the guide.
  const [createdToken, setCreatedToken] = useState<string | null>(null);

  const destination = scope === "fund" ? "this fund's Flow" : "your Flow";

  return (
    <>
      <SettingCard
        title="API & integrations"
        description={`Add a form to your website so companies can submit pitches straight into ${destination}.`}
        footer={
          <div className="flex items-center gap-2">
            <Button type="button" variant="ghost" onClick={() => setGuideOpen(true)}>
              View integration guide
            </Button>
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(true)}>
              <Plus size={16} strokeWidth={1.5} aria-hidden="true" />
              Create key
            </Button>
          </div>
        }
      >
        {apiKeys.length === 0 ? (
          <div className="flex flex-col items-center gap-3 border border-black/20 border-dashed px-6 py-10 text-center">
            <KeyRound size={22} strokeWidth={1.5} className="text-black/30" aria-hidden="true" />
            <p className="text-sm text-black/55">
              No API keys yet. Create one to wire up a submission form.
            </p>
          </div>
        ) : (
          <ul className="flex flex-col">
            {apiKeys.map((key) => (
              <ApiKeyRowItem key={key.id} apiKey={key} />
            ))}
          </ul>
        )}
      </SettingCard>

      <CreateKeyModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(token) => {
          setCreateOpen(false);
          setCreatedToken(token);
        }}
      />

      <TokenRevealModal token={createdToken} scope={scope} onClose={() => setCreatedToken(null)} />

      <IntegrationGuide open={guideOpen} onClose={() => setGuideOpen(false)} scope={scope} />
    </>
  );
}

function ApiKeyRowItem({ apiKey }: { apiKey: ApiKeyRow }) {
  const router = useRouter();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const revoked = apiKey.revokedAt !== null;

  function revoke() {
    startTransition(async () => {
      const result = await revokeApiKey(apiKey.id);
      setConfirmOpen(false);
      if (result.ok) {
        toast("Key revoked");
        router.refresh();
      } else {
        toast(result.error);
      }
    });
  }

  const meta = revoked
    ? `Revoked ${formatDate(apiKey.revokedAt as string)}`
    : apiKey.lastUsedAt
      ? `Last used ${formatDate(apiKey.lastUsedAt)}`
      : "Never used";

  return (
    <li className="flex items-center gap-3 border-black/10 border-b border-dashed py-3 last:border-0">
      <div className="flex min-w-0 flex-1 flex-col leading-tight">
        <span className="flex flex-wrap items-center gap-2">
          <span
            className={`text-sm ${revoked ? "text-black/35 line-through decoration-black/30" : "text-black/80"}`}
            style={monoFont}
          >
            {apiKey.tokenPrefix}…
          </span>
          {apiKey.label ? (
            <span className={`truncate text-sm ${revoked ? "text-black/35" : "text-black/60"}`}>
              {apiKey.label}
            </span>
          ) : null}
        </span>
        <span className="text-[10px] uppercase tracking-[0.2em] text-black/40" style={monoFont}>
          Created {formatDate(apiKey.createdAt)} · {meta}
        </span>
      </div>

      {revoked ? (
        <span
          className="shrink-0 rounded-full border border-black/15 px-2 py-0.5 text-[9px] uppercase tracking-[0.15em] text-black/35"
          style={monoFont}
        >
          Revoked
        </span>
      ) : (
        <Button
          type="button"
          variant="ghost"
          className="h-8 px-3 text-xs"
          onClick={() => setConfirmOpen(true)}
          disabled={pending}
        >
          Revoke
        </Button>
      )}

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={revoke}
        pending={pending}
        danger
        title="Revoke this key?"
        body="Any form or script using this key will stop working immediately. This cannot be undone."
        confirmLabel="Revoke key"
      />
    </li>
  );
}

function CreateKeyModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (token: string) => void;
}) {
  const router = useRouter();
  const [label, setLabel] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function close() {
    if (pending) return;
    setLabel("");
    setError(null);
    onClose();
  }

  function create() {
    setError(null);
    startTransition(async () => {
      const result = await createApiKey(label);
      if (result.ok) {
        setLabel("");
        onCreated(result.data.token);
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <Modal open={open} onClose={close} title="Create API key" eyebrow="VCOS / API">
      <div className="flex flex-col gap-5">
        <TextField
          label="Label"
          hint="Optional. A name to recognize this key by, e.g. Website form."
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          maxLength={80}
          placeholder="Website form"
        />
        {error ? <FormError>{error}</FormError> : null}
        <div className="flex items-center justify-end gap-2">
          <Button type="button" variant="secondary" onClick={close} disabled={pending}>
            Cancel
          </Button>
          <Button type="button" onClick={create} loading={pending}>
            Create key
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function TokenRevealModal({
  token,
  scope,
  onClose,
}: {
  token: string | null;
  scope: "personal" | "fund";
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    if (!token) return;
    try {
      await navigator.clipboard.writeText(token);
      setCopied(true);
      toast("Key copied");
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Couldn't copy. Select and copy manually.");
    }
  }

  function close() {
    setCopied(false);
    onClose();
  }

  return (
    <Modal
      open={token !== null}
      onClose={close}
      title="Your new API key"
      eyebrow="VCOS / API"
      widthClassName="max-w-4xl"
      headerAction={<CopyAiPromptButton prompt={buildAiPrompt(token ?? "YOUR_API_KEY")} />}
    >
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <span className="text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
            Secret key
          </span>
          <div className="flex items-stretch gap-2">
            <div
              className="flex h-11 min-w-0 flex-1 items-center overflow-x-auto border border-black/25 border-dashed bg-black/[0.02] px-3 text-sm text-black/80"
              style={monoFont}
            >
              <span className="whitespace-nowrap">{token}</span>
            </div>
            <Button type="button" variant="secondary" onClick={copy} className="shrink-0 px-3">
              {copied ? (
                <Check size={16} strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <Copy size={16} strokeWidth={1.5} aria-hidden="true" />
              )}
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
          <p className="text-xs leading-snug text-black/55">
            Copy it now. For your security, you won't be able to see this key again.
          </p>
        </div>

        <div className="border-black/15 border-t border-dashed pt-6">
          <GuideBody apiKey={token ?? undefined} scope={scope} />
        </div>

        <div className="flex items-center justify-end">
          <Button type="button" onClick={close}>
            Done
          </Button>
        </div>
      </div>
    </Modal>
  );
}
