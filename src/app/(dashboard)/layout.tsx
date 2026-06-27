import { redirect } from "next/navigation";
import { type ReactNode, Suspense } from "react";
import { Sidebar } from "@/components/dashboard/sidebar";
import { SidebarSkeleton, TopNavSkeleton } from "@/components/dashboard/skeletons";
import { TopNav } from "@/components/dashboard/top-nav";
import { OnboardingController } from "@/components/thesis/onboarding-controller";
import { Toaster } from "@/components/ui/toaster";
import { getMyProfile } from "@/lib/auth/queries";
import { getActiveContext } from "@/lib/funds/context";
import { getPersonalThesis } from "@/lib/thesis/queries";

// The shared shell is static so navigations paint instantly; the per-user
// chrome (top nav + onboarding) streams in behind a Suspense boundary, which is
// what makes every in-app route instant under cacheComponents.
export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-dvh w-full overflow-hidden">
      <Suspense fallback={<SidebarSkeleton />}>
        <Sidebar />
      </Suspense>
      <div className="flex min-w-0 flex-1 flex-col">
        <Suspense fallback={<TopNavSkeleton />}>
          <DashboardChrome />
        </Suspense>
        <main className="flex-1 overflow-y-auto">{children}</main>
      </div>
      <Toaster />
    </div>
  );
}

async function DashboardChrome() {
  // The proxy gates unauthenticated requests; this is a defensive fallback and
  // gives the top-nav a guaranteed profile.
  const profile = await getMyProfile();
  if (!profile) redirect("/login");

  const { context, memberships } = await getActiveContext();
  const personalThesis = await getPersonalThesis();

  return (
    <>
      <TopNav profile={profile} context={context} memberships={memberships} />
      <OnboardingController
        personalThesis={personalThesis}
        funds={memberships.map((m) => ({ id: m.fund.id, name: m.fund.name }))}
      />
    </>
  );
}
