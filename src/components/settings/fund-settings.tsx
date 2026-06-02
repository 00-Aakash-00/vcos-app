"use client";

import { Copy, Mail, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { ThesisEditor } from "@/components/thesis/thesis-editor";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FormError } from "@/components/ui/form-error";
import { RoleBadge } from "@/components/ui/role-badge";
import { SelectField } from "@/components/ui/select-field";
import { TextField } from "@/components/ui/text-field";
import { monoFont } from "@/lib/brand-styles";
import { expiresInLabel, formatDate, getInitials } from "@/lib/format";
import {
  changeMemberRole,
  deleteFund,
  inviteMember,
  leaveFund,
  removeMember,
  renameFund,
  revokeInvitation,
} from "@/lib/funds/actions";
import type { Fund, FundRole, Invitation, MemberWithProfile } from "@/lib/funds/types";
import type { ApiKeyRow } from "@/lib/inbound/api-keys";
import type { ThesisRecord } from "@/lib/thesis/types";
import { ApiKeysCard } from "./api-keys-card";
import { InboundAddressCard } from "./inbound-address-card";
import { SettingCard } from "./setting-card";
import { SettingsHeader } from "./settings-header";

const ROLE_OPTIONS = [
  { value: "viewer", label: "Viewer" },
  { value: "member", label: "Member" },
  { value: "admin", label: "Admin" },
];

interface FundSettingsProps {
  fund: Fund;
  role: FundRole;
  members: MemberWithProfile[];
  invitations: Invitation[];
  currentUserId: string;
  nowMs: number;
  thesis: ThesisRecord | null;
  inboundAddress: string | null;
  apiKeys: ApiKeyRow[];
}

export function FundSettings({
  fund,
  role,
  members,
  invitations,
  currentUserId,
  nowMs,
  thesis,
  inboundAddress,
  apiKeys,
}: FundSettingsProps) {
  const isAdmin = role === "admin";
  const [tab, setTab] = useState("general");

  const tabs = isAdmin
    ? [
        { id: "general", label: "General" },
        { id: "thesis", label: "Thesis" },
        { id: "members", label: "Members" },
        { id: "invitations", label: "Invitations" },
        { id: "danger", label: "Danger zone" },
      ]
    : [
        { id: "general", label: "General" },
        { id: "thesis", label: "Thesis" },
        { id: "members", label: "Members" },
        { id: "danger", label: "Danger zone" },
      ];

  return (
    <div className="flex flex-col">
      <SettingsHeader
        title={fund.name}
        subtitle="Manage this fund, its members, and invitations."
        tabs={tabs}
        active={tab}
        onChange={setTab}
      />
      <div className="px-6 py-8 md:px-8">
        <div className="max-w-2xl">
          {tab === "general" ? (
            <GeneralSection
              fund={fund}
              isAdmin={isAdmin}
              memberCount={members.length}
              inboundAddress={inboundAddress}
              apiKeys={apiKeys}
            />
          ) : null}
          {tab === "thesis" ? (
            <ThesisEditor scope="fund" fundId={fund.id} initial={thesis} canEdit={isAdmin} />
          ) : null}
          {tab === "members" ? (
            <MembersSection
              fundId={fund.id}
              members={members}
              isAdmin={isAdmin}
              currentUserId={currentUserId}
            />
          ) : null}
          {tab === "invitations" && isAdmin ? (
            <InvitationsSection fundId={fund.id} invitations={invitations} nowMs={nowMs} />
          ) : null}
          {tab === "danger" ? (
            <DangerSection fundId={fund.id} fundName={fund.name} isAdmin={isAdmin} />
          ) : null}
        </div>
      </div>
    </div>
  );
}

function GeneralSection({
  fund,
  isAdmin,
  memberCount,
  inboundAddress,
  apiKeys,
}: {
  fund: Fund;
  isAdmin: boolean;
  memberCount: number;
  inboundAddress: string | null;
  apiKeys: ApiKeyRow[];
}) {
  const router = useRouter();
  const [name, setName] = useState(fund.name);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const dirty = isAdmin && name.trim().length > 0 && name.trim() !== fund.name;

  function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await renameFund(fund.id, name);
      if (result.ok) {
        toast("Fund renamed");
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <div className="flex flex-col gap-6">
      {inboundAddress ? <InboundAddressCard address={inboundAddress} scope="fund" /> : null}

      <form onSubmit={save}>
        <SettingCard
          title="Fund name"
          description={
            isAdmin ? "Shown across VCOS and to your members." : "Only admins can rename this fund."
          }
          footer={
            isAdmin ? (
              <Button type="submit" loading={pending} disabled={!dirty}>
                Save
              </Button>
            ) : undefined
          }
        >
          <TextField
            label="Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={!isAdmin}
            maxLength={120}
          />
          {error ? (
            <div className="mt-3">
              <FormError>{error}</FormError>
            </div>
          ) : null}
        </SettingCard>
      </form>

      <SettingCard title="Details">
        <dl className="flex flex-col gap-3 text-sm">
          <DetailRow label="Created" value={formatDate(fund.createdAt)} />
          <DetailRow label="Members" value={String(memberCount)} />
          <DetailRow label="Fund ID" value={fund.id} mono />
        </dl>
      </SettingCard>

      <ApiKeysCard apiKeys={apiKeys} scope="fund" />
    </div>
  );
}

function DetailRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4 border-black/10 border-b border-dashed pb-3 last:border-0 last:pb-0">
      <dt className="text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
        {label}
      </dt>
      <dd
        className={`truncate text-black/70 ${mono ? "text-xs" : "text-sm"}`}
        style={mono ? monoFont : undefined}
      >
        {value}
      </dd>
    </div>
  );
}

function MembersSection({
  fundId,
  members,
  isAdmin,
  currentUserId,
}: {
  fundId: string;
  members: MemberWithProfile[];
  isAdmin: boolean;
  currentUserId: string;
}) {
  const adminCount = members.filter((m) => m.role === "admin").length;

  return (
    <SettingCard
      title="Members"
      description={`${members.length} ${members.length === 1 ? "person" : "people"} in this fund.`}
    >
      <ul className="flex flex-col">
        {members.map((member) => (
          <MemberRow
            key={member.userId}
            fundId={fundId}
            member={member}
            isAdmin={isAdmin}
            isSelf={member.userId === currentUserId}
            isLastAdmin={member.role === "admin" && adminCount <= 1}
          />
        ))}
      </ul>
    </SettingCard>
  );
}

function MemberRow({
  fundId,
  member,
  isAdmin,
  isSelf,
  isLastAdmin,
}: {
  fundId: string;
  member: MemberWithProfile;
  isAdmin: boolean;
  isSelf: boolean;
  isLastAdmin: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [confirmRemove, setConfirmRemove] = useState(false);
  const name = member.fullName?.trim() || member.email;

  function onRoleChange(e: React.ChangeEvent<HTMLSelectElement>) {
    const next = e.target.value as FundRole;
    startTransition(async () => {
      const result = await changeMemberRole(fundId, member.userId, next);
      if (result.ok) {
        toast("Role updated");
        router.refresh();
      } else {
        toast(result.error);
        router.refresh();
      }
    });
  }

  function remove() {
    startTransition(async () => {
      const result = await removeMember(fundId, member.userId);
      setConfirmRemove(false);
      if (result.ok) {
        toast("Member removed");
        router.refresh();
      } else {
        toast(result.error);
      }
    });
  }

  return (
    <li className="flex items-center gap-3 border-black/10 border-b border-dashed py-3 last:border-0">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#0a0a0a] text-[10px] font-medium text-white">
        {getInitials(member.fullName, member.email)}
      </span>
      <div className="flex min-w-0 flex-1 flex-col leading-tight">
        <span className="flex items-center gap-2 truncate text-sm font-medium text-black">
          {name}
          {isSelf ? (
            <span
              className="rounded-full border border-black/15 px-1.5 py-px text-[9px] uppercase tracking-[0.15em] text-black/45"
              style={monoFont}
            >
              You
            </span>
          ) : null}
        </span>
        <span className="truncate text-xs text-black/45" style={monoFont}>
          {member.email}
        </span>
      </div>

      {isAdmin ? (
        <div className="flex items-center gap-1.5">
          <select
            aria-label={`Role for ${name}`}
            value={member.role}
            onChange={onRoleChange}
            disabled={pending || isLastAdmin}
            title={isLastAdmin ? "This is the fund's only admin." : undefined}
            className="h-8 appearance-none rounded-md border border-black/15 bg-transparent pr-2 pl-2.5 text-xs text-black outline-none transition-colors hover:bg-black/[0.03] disabled:opacity-50"
          >
            {ROLE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            aria-label={`Remove ${name}`}
            onClick={() => setConfirmRemove(true)}
            disabled={pending || isSelf || isLastAdmin}
            title={
              isSelf
                ? "Use Danger zone to leave."
                : isLastAdmin
                  ? "This is the fund's only admin."
                  : "Remove member"
            }
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-black/45 transition-colors hover:bg-black/5 hover:text-black disabled:cursor-not-allowed disabled:opacity-30"
          >
            <Trash2 size={15} strokeWidth={1.5} />
          </button>
        </div>
      ) : (
        <RoleBadge role={member.role} />
      )}

      <ConfirmDialog
        open={confirmRemove}
        onClose={() => setConfirmRemove(false)}
        onConfirm={remove}
        pending={pending}
        danger
        title="Remove member?"
        body={`${name} will lose access to this fund. They can be invited again later.`}
        confirmLabel="Remove member"
      />
    </li>
  );
}

function InvitationsSection({
  fundId,
  invitations,
  nowMs,
}: {
  fundId: string;
  invitations: Invitation[];
  nowMs: number;
}) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<FundRole>("member");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function send(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await inviteMember(fundId, email, role);
      if (result.ok) {
        toast("Invitation sent", { description: email.trim() });
        setEmail("");
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <form onSubmit={send}>
        <SettingCard
          title="Invite a member"
          description="They'll get an email with a link to join this fund."
          footer={
            <Button type="submit" loading={pending} disabled={!email}>
              Send invite
            </Button>
          }
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
            <div className="flex-1">
              <TextField
                label="Email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="partner@fund.com"
              />
            </div>
            <div className="sm:w-44">
              <SelectField
                label="Role"
                value={role}
                onChange={(e) => setRole(e.target.value as FundRole)}
                options={ROLE_OPTIONS}
              />
            </div>
          </div>
          {error ? (
            <div className="mt-3">
              <FormError>{error}</FormError>
            </div>
          ) : null}
        </SettingCard>
      </form>

      <SettingCard
        title="Pending invitations"
        description="Invites that haven't been accepted yet."
      >
        {invitations.length === 0 ? (
          <div className="flex flex-col items-center gap-3 border border-black/20 border-dashed px-6 py-10 text-center">
            <Mail size={22} strokeWidth={1.5} className="text-black/30" aria-hidden="true" />
            <p className="text-sm text-black/55">No pending invitations.</p>
          </div>
        ) : (
          <ul className="flex flex-col">
            {invitations.map((inv) => (
              <PendingInviteRow key={inv.id} invitation={inv} nowMs={nowMs} />
            ))}
          </ul>
        )}
      </SettingCard>
    </div>
  );
}

function PendingInviteRow({ invitation, nowMs }: { invitation: Invitation; nowMs: number }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function copyLink() {
    const link = `${window.location.origin}/invite/${invitation.token}`;
    navigator.clipboard.writeText(link).then(
      () => toast("Invite link copied"),
      () => toast("Could not copy the link"),
    );
  }

  function revoke() {
    startTransition(async () => {
      const result = await revokeInvitation(invitation.id);
      if (result.ok) {
        toast("Invitation revoked");
        router.refresh();
      } else {
        toast(result.error);
      }
    });
  }

  return (
    <li className="flex items-center gap-3 border-black/10 border-b border-dashed py-3 last:border-0">
      <div className="flex min-w-0 flex-1 flex-col leading-tight">
        <span className="truncate text-sm font-medium text-black">{invitation.email}</span>
        <span className="text-xs text-black/45" style={monoFont}>
          {expiresInLabel(invitation.expiresAt, nowMs)}
        </span>
      </div>
      <RoleBadge role={invitation.role} />
      <button
        type="button"
        aria-label="Copy invite link"
        onClick={copyLink}
        title="Copy invite link"
        className="inline-flex h-8 w-8 items-center justify-center rounded-md text-black/45 transition-colors hover:bg-black/5 hover:text-black"
      >
        <Copy size={15} strokeWidth={1.5} />
      </button>
      <button
        type="button"
        aria-label="Revoke invitation"
        onClick={revoke}
        disabled={pending}
        title="Revoke invitation"
        className="inline-flex h-8 w-8 items-center justify-center rounded-md text-black/45 transition-colors hover:bg-black/5 hover:text-black disabled:opacity-40"
      >
        <X size={15} strokeWidth={1.5} />
      </button>
    </li>
  );
}

function DangerSection({
  fundId,
  fundName,
  isAdmin,
}: {
  fundId: string;
  fundName: string;
  isAdmin: boolean;
}) {
  const router = useRouter();
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  function leave() {
    startTransition(async () => {
      const result = await leaveFund(fundId);
      if (result.ok) {
        toast("You left the fund");
        router.push("/");
        router.refresh();
      } else {
        toast(result.error);
        setLeaveOpen(false);
      }
    });
  }

  function destroy() {
    startTransition(async () => {
      const result = await deleteFund(fundId);
      if (result.ok) {
        toast("Fund deleted");
        router.push("/");
        router.refresh();
      } else {
        toast(result.error);
        setDeleteOpen(false);
      }
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <SettingCard
        title="Leave fund"
        description="You'll lose access until someone invites you again."
        footer={
          <Button type="button" variant="danger" onClick={() => setLeaveOpen(true)}>
            Leave fund
          </Button>
        }
      >
        <p className="text-sm leading-snug text-black/55">
          Remove yourself from {fundName}. If you're the only admin, promote another member first.
        </p>
      </SettingCard>

      {isAdmin ? (
        <SettingCard
          title="Delete fund"
          description="Permanently delete this fund, its members, and invitations. This cannot be undone."
          footer={
            <Button type="button" variant="danger" onClick={() => setDeleteOpen(true)}>
              Delete fund
            </Button>
          }
        >
          <p className="text-sm leading-snug text-black/55">
            All membership and invitation records for {fundName} will be removed.
          </p>
        </SettingCard>
      ) : null}

      <ConfirmDialog
        open={leaveOpen}
        onClose={() => setLeaveOpen(false)}
        onConfirm={leave}
        pending={pending}
        danger
        title="Leave this fund?"
        body={`You'll lose access to ${fundName} until you're invited again.`}
        confirmLabel="Leave fund"
      />
      <ConfirmDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={destroy}
        pending={pending}
        danger
        title="Delete this fund?"
        body={`This permanently deletes ${fundName}, its members, and all invitations. This cannot be undone.`}
        confirmLabel="Delete fund"
      />
    </div>
  );
}
