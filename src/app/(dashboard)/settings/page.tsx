import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { WorkspaceSkeleton } from "@/components/dashboard/skeletons";
import { FundSettings } from "@/components/settings/fund-settings";
import { PersonalSettings } from "@/components/settings/personal-settings";
import { getCurrentUser, getMyProfile } from "@/lib/auth/queries";
import { getActiveContext } from "@/lib/funds/context";
import { getFundMembers, getPendingInvitations } from "@/lib/funds/queries";
import { listApiKeys } from "@/lib/inbound/api-keys";
import { getFundMailbox, getMyMailbox } from "@/lib/inbound/queries";
import { getFundThesis, getPersonalThesis } from "@/lib/thesis/queries";

export const metadata: Metadata = {
  title: "Settings",
  description: "Manage your account and funds.",
};

export default function SettingsPage() {
  return (
    <Suspense fallback={<WorkspaceSkeleton />}>
      <SettingsContent />
    </Suspense>
  );
}

async function SettingsContent() {
  const { context, memberships } = await getActiveContext();

  const apiKeys = await listApiKeys();

  if (context.kind === "personal") {
    const profile = await getMyProfile();
    if (!profile) redirect("/login");
    const thesis = await getPersonalThesis();
    const mailbox = await getMyMailbox();
    return (
      <PersonalSettings
        profile={profile}
        memberships={memberships}
        thesis={thesis}
        inboundAddress={mailbox?.address ?? null}
        apiKeys={apiKeys}
      />
    );
  }

  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const members = await getFundMembers(context.fund.id);
  const invitations = context.role === "admin" ? await getPendingInvitations(context.fund.id) : [];
  const thesis = await getFundThesis(context.fund.id);
  const mailbox = await getFundMailbox(context.fund.id);

  return (
    <FundSettings
      fund={context.fund}
      role={context.role}
      members={members}
      invitations={invitations}
      currentUserId={user.id}
      nowMs={Date.now()}
      thesis={thesis}
      inboundAddress={mailbox?.address ?? null}
      apiKeys={apiKeys}
    />
  );
}
