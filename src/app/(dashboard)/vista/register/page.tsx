import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { WorkspaceSkeleton } from "@/components/dashboard/skeletons";
import { RegisterPanel } from "@/components/vista/register-panel";
import { RegisterQueue } from "@/components/vista/register-queue";
import { monoFont, serifFont } from "@/lib/brand-styles";
import { getRegister, getVehicle } from "@/lib/quarter/queries";

export const metadata: Metadata = {
  title: "Fund Terms Register · Vista",
  description: "The terms, confirmed.",
};

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
      {children}
    </p>
  );
}

export default function VistaRegisterPage() {
  return (
    <Suspense fallback={<WorkspaceSkeleton />}>
      <VistaRegisterContent />
    </Suspense>
  );
}

async function VistaRegisterContent() {
  const vehicle = await getVehicle();
  if (!vehicle) redirect("/vista");

  const register = await getRegister(vehicle.id);

  return (
    <div className="clarity-fade-in px-4 py-6 md:px-6">
      {/* Header */}
      <div className="mb-8 border-b border-dashed border-black/25 pb-6">
        <SectionLabel>VCOS / Vista. Fund Terms Register</SectionLabel>
        <h1 className="mt-2 font-medium text-3xl text-black tracking-tight md:text-4xl">
          The terms,{" "}
          <span className="font-semibold italic" style={serifFont}>
            confirmed.
          </span>
        </h1>
        <p className="mt-2 text-black/50 text-xs" style={monoFont}>
          {vehicle.name}
        </p>
      </div>

      {register.proposed.length > 0 ? (
        <section className="mb-10">
          <div className="mb-3">
            <SectionLabel>Needs your confirmation</SectionLabel>
            <p className="mt-1 text-sm leading-snug text-black/60">
              Nothing enters the math unconfirmed.
            </p>
          </div>
          <RegisterQueue entries={register.proposed} />
        </section>
      ) : null}

      <section>
        <div className="mb-3">
          <SectionLabel>Confirmed</SectionLabel>
        </div>
        <RegisterPanel entries={register.confirmed} />
      </section>

      <p
        className="mt-8 border-t border-dashed border-black/25 pt-4 text-[11px] leading-snug text-black/45"
        style={monoFont}
      >
        Every term waits for your confirmation. Nothing enters the math unconfirmed.
      </p>
    </div>
  );
}
