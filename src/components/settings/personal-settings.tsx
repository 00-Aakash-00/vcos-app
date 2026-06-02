"use client";

import { Building2, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { NewFundDialog } from "@/components/dashboard/new-fund-dialog";
import { ThesisEditor } from "@/components/thesis/thesis-editor";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/form-error";
import { RoleBadge } from "@/components/ui/role-badge";
import { TextField } from "@/components/ui/text-field";
import { monoFont } from "@/lib/brand-styles";
import { changePassword, switchFund, updateProfile } from "@/lib/funds/actions";
import type { FundMembership, Profile } from "@/lib/funds/types";
import type { ApiKeyRow } from "@/lib/inbound/api-keys";
import type { ThesisRecord } from "@/lib/thesis/types";
import { ApiKeysCard } from "./api-keys-card";
import { InboundAddressCard } from "./inbound-address-card";
import { SettingCard } from "./setting-card";
import { SettingsHeader } from "./settings-header";

const TABS = [
  { id: "profile", label: "Profile" },
  { id: "thesis", label: "Thesis" },
  { id: "account", label: "Account" },
  { id: "funds", label: "Your funds" },
];

export function PersonalSettings({
  profile,
  memberships,
  thesis,
  inboundAddress,
  apiKeys,
}: {
  profile: Profile;
  memberships: FundMembership[];
  thesis: ThesisRecord | null;
  inboundAddress: string | null;
  apiKeys: ApiKeyRow[];
}) {
  const [tab, setTab] = useState("profile");

  return (
    <div className="flex flex-col">
      <SettingsHeader
        title="Personal"
        subtitle="Manage your profile, account, thesis, and the funds you belong to."
        tabs={TABS}
        active={tab}
        onChange={setTab}
      />
      <div className="px-6 py-8 md:px-8">
        <div className="max-w-2xl">
          {tab === "profile" ? <ProfileSection initialName={profile.fullName} /> : null}
          {tab === "thesis" ? <ThesisEditor scope="personal" initial={thesis} canEdit /> : null}
          {tab === "account" ? (
            <AccountSection
              email={profile.email}
              inboundAddress={inboundAddress}
              apiKeys={apiKeys}
            />
          ) : null}
          {tab === "funds" ? <YourFundsSection memberships={memberships} /> : null}
        </div>
      </div>
    </div>
  );
}

function ProfileSection({ initialName }: { initialName: string | null }) {
  const router = useRouter();
  const [name, setName] = useState(initialName ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const dirty = name.trim().length > 0 && name.trim() !== (initialName ?? "").trim();

  function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await updateProfile(name);
      if (result.ok) {
        toast("Profile updated");
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <form onSubmit={save}>
      <SettingCard
        title="Display name"
        description="The name shown to members across your funds."
        footer={
          <Button type="submit" loading={pending} disabled={!dirty}>
            Save
          </Button>
        }
      >
        <TextField
          label="Full name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={120}
          required
        />
        {error ? (
          <div className="mt-3">
            <FormError>{error}</FormError>
          </div>
        ) : null}
      </SettingCard>
    </form>
  );
}

function AccountSection({
  email,
  inboundAddress,
  apiKeys,
}: {
  email: string;
  inboundAddress: string | null;
  apiKeys: ApiKeyRow[];
}) {
  const [pw, setPw] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (pw !== confirm) {
      setError("Passwords don't match.");
      return;
    }
    startTransition(async () => {
      const result = await changePassword(pw);
      if (result.ok) {
        toast("Password updated");
        setPw("");
        setConfirm("");
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <div className="flex flex-col gap-6">
      {inboundAddress ? <InboundAddressCard address={inboundAddress} scope="personal" /> : null}

      <SettingCard title="Email" description="Your sign-in address.">
        <div
          className="flex h-11 items-center border border-black/25 border-dashed bg-black/[0.02] px-3 text-sm text-black/70"
          style={monoFont}
        >
          {email}
        </div>
      </SettingCard>

      <form onSubmit={save}>
        <SettingCard
          title="Password"
          description="Use at least 8 characters."
          footer={
            <Button type="submit" loading={pending} disabled={!pw || !confirm}>
              Update password
            </Button>
          }
        >
          <div className="flex flex-col gap-4">
            <TextField
              label="New password"
              type="password"
              autoComplete="new-password"
              value={pw}
              onChange={(e) => setPw(e.target.value)}
              placeholder="At least 8 characters"
            />
            <TextField
              label="Confirm password"
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              placeholder="Re-enter password"
            />
          </div>
          {error ? (
            <div className="mt-3">
              <FormError>{error}</FormError>
            </div>
          ) : null}
        </SettingCard>
      </form>

      <ApiKeysCard apiKeys={apiKeys} scope="personal" />
    </div>
  );
}

function YourFundsSection({ memberships }: { memberships: FundMembership[] }) {
  const router = useRouter();
  const [showCreate, setShowCreate] = useState(false);
  const [pending, startTransition] = useTransition();

  function open(fundId: string) {
    startTransition(async () => {
      await switchFund(fundId);
      router.refresh();
    });
  }

  return (
    <>
      <SettingCard
        title="Your funds"
        description="Funds you belong to. Open one to manage its members and settings."
        footer={
          <Button type="button" variant="secondary" onClick={() => setShowCreate(true)}>
            <Plus size={16} strokeWidth={1.5} aria-hidden="true" />
            Create fund
          </Button>
        }
      >
        {memberships.length === 0 ? (
          <div className="flex flex-col items-center gap-3 border border-black/20 border-dashed px-6 py-10 text-center">
            <Building2 size={24} strokeWidth={1.5} className="text-black/30" aria-hidden="true" />
            <p className="text-sm text-black/55">
              You don't belong to any funds yet. Create one to invite your partners.
            </p>
          </div>
        ) : (
          <ul className="flex flex-col">
            {memberships.map((m) => (
              <li
                key={m.fund.id}
                className="flex items-center gap-3 border-black/10 border-b border-dashed py-3 last:border-0"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-black/15 text-black/55">
                  <Building2 size={15} strokeWidth={1.5} aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-black">
                  {m.fund.name}
                </span>
                <RoleBadge role={m.role} />
                <Button
                  type="button"
                  variant="ghost"
                  className="h-8 px-3 text-xs"
                  onClick={() => open(m.fund.id)}
                  disabled={pending}
                >
                  Open
                </Button>
              </li>
            ))}
          </ul>
        )}
      </SettingCard>

      <NewFundDialog open={showCreate} onClose={() => setShowCreate(false)} />
    </>
  );
}
