import type { Metadata } from "next";
import { Suspense } from "react";
import { TableSkeleton } from "@/components/dashboard/skeletons";
import type { AssignableMember } from "@/components/flow/fit-panel";
import { InboundView } from "@/components/flow/inbound-view";
import { usableThesis } from "@/lib/flow/score/run";
import { getActiveContext } from "@/lib/funds/context";
import { getFundMembers } from "@/lib/funds/queries";
import { getInboundDeals } from "@/lib/inbound/deals";
import { getFundThesis, getPersonalThesis } from "@/lib/thesis/queries";

export const metadata: Metadata = {
  title: "Flow",
  description: "Inbound pitches, scored and routed.",
};

export default function FlowPage() {
  return (
    <Suspense fallback={<TableSkeleton />}>
      <FlowContent />
    </Suspense>
  );
}

async function FlowContent() {
  const [{ context }, deals] = await Promise.all([getActiveContext(), getInboundDeals()]);

  // Does the active scope have a thesis the scorer can use? Drives the ranked
  // sort, the no-thesis banner, and the drawer's fit panel state.
  const thesis =
    context.kind === "fund" ? await getFundThesis(context.fund.id) : await getPersonalThesis();
  const thesisReady = !!thesis && usableThesis(thesis.fields, thesis.rawThesis);

  // Fund context: members for the manual routing select.
  let members: AssignableMember[] = [];
  if (context.kind === "fund") {
    members = (await getFundMembers(context.fund.id)).map((m) => ({
      userId: m.userId,
      name: m.fullName ?? m.email,
    }));
  }

  return <InboundView deals={deals} thesisReady={thesisReady} members={members} />;
}
