import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { Sidebar } from "@/components/dashboard/sidebar";
import { TopNav } from "@/components/dashboard/top-nav";
import { OnboardingController } from "@/components/thesis/onboarding-controller";
import { Toaster } from "@/components/ui/toaster";
import { getMyProfile } from "@/lib/auth/queries";
import { getActiveContext } from "@/lib/funds/context";
import { getPersonalThesis } from "@/lib/thesis/queries";

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  // The proxy gates unauthenticated requests; this is a defensive fallback and
  // gives the top-nav a guaranteed profile.
  const profile = await getMyProfile();
  if (!profile) redirect("/login");

  const { context, memberships } = await getActiveContext();
  const personalThesis = await getPersonalThesis();

  return (
    <div className="flex h-dvh w-full overflow-hidden">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopNav profile={profile} context={context} memberships={memberships} />
        <main className="flex-1 overflow-y-auto">{children}</main>
      </div>
      <Toaster />
      <OnboardingController
        personalThesis={personalThesis}
        funds={memberships.map((m) => ({ id: m.fund.id, name: m.fund.name }))}
      />
    </div>
  );
}
