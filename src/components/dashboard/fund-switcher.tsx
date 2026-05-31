"use client";

import { Building2, Check, ChevronsUpDown, CircleUser, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Popover } from "@/components/ui/popover";
import { RoleBadge } from "@/components/ui/role-badge";
import { monoFont } from "@/lib/brand-styles";
import { switchFund } from "@/lib/funds/actions";
import type { ActiveContext, FundMembership } from "@/lib/funds/types";
import { NewFundDialog } from "./new-fund-dialog";

interface FundSwitcherProps {
  context: ActiveContext;
  memberships: FundMembership[];
}

export function FundSwitcher({ context, memberships }: FundSwitcherProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [showCreate, setShowCreate] = useState(false);

  const activeFundId = context.kind === "fund" ? context.fund.id : null;
  const label = context.kind === "fund" ? context.fund.name : "Personal";

  function choose(fundId: string | null, close: () => void) {
    close();
    if (fundId === activeFundId) return;
    startTransition(async () => {
      await switchFund(fundId);
      router.refresh();
    });
  }

  return (
    <>
      <Popover
        align="start"
        panelClassName="w-72 border border-dashed border-black/25 bg-background"
        renderTrigger={({ open, toggle }) => (
          <button
            type="button"
            onClick={toggle}
            aria-haspopup="menu"
            aria-expanded={open}
            disabled={pending}
            className="flex h-9 max-w-[200px] items-center gap-2 rounded-md px-2 text-sm outline-none transition-colors hover:bg-black/5 disabled:opacity-60"
          >
            {context.kind === "fund" ? (
              <Building2
                size={16}
                strokeWidth={1.5}
                className="shrink-0 text-black/55"
                aria-hidden="true"
              />
            ) : (
              <CircleUser
                size={16}
                strokeWidth={1.5}
                className="shrink-0 text-black/55"
                aria-hidden="true"
              />
            )}
            <span className="truncate font-medium text-black">{label}</span>
            <ChevronsUpDown
              size={14}
              strokeWidth={1.5}
              className="shrink-0 text-black/35"
              aria-hidden="true"
            />
          </button>
        )}
      >
        {({ close }) => (
          <div className="flex flex-col p-1.5">
            <p
              className="px-2 pt-2 pb-1.5 text-[10px] uppercase tracking-[0.25em] text-black/40"
              style={monoFont}
            >
              Workspace
            </p>

            <SwitcherItem
              icon={
                <CircleUser
                  size={16}
                  strokeWidth={1.5}
                  className="text-black/55"
                  aria-hidden="true"
                />
              }
              label="Personal"
              active={context.kind === "personal"}
              onClick={() => choose(null, close)}
            />

            {memberships.map((m) => (
              <SwitcherItem
                key={m.fund.id}
                icon={
                  <Building2
                    size={16}
                    strokeWidth={1.5}
                    className="text-black/55"
                    aria-hidden="true"
                  />
                }
                label={m.fund.name}
                trailing={<RoleBadge role={m.role} />}
                active={m.fund.id === activeFundId}
                onClick={() => choose(m.fund.id, close)}
              />
            ))}

            <div className="mx-2 my-1.5 border-black/15 border-t border-dashed" />

            <button
              type="button"
              onClick={() => {
                close();
                setShowCreate(true);
              }}
              className="flex h-9 items-center gap-2 rounded-md px-2 text-left text-sm text-black/70 outline-none transition-colors hover:bg-black/5 hover:text-black"
            >
              <Plus size={16} strokeWidth={1.5} aria-hidden="true" />
              <span className="font-medium">Create fund</span>
            </button>
          </div>
        )}
      </Popover>

      <NewFundDialog open={showCreate} onClose={() => setShowCreate(false)} />
    </>
  );
}

function SwitcherItem({
  icon,
  label,
  trailing,
  active,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  trailing?: React.ReactNode;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-9 w-full items-center gap-2 rounded-md px-2 text-left text-sm outline-none transition-colors hover:bg-black/5"
    >
      <span className="shrink-0">{icon}</span>
      <span className="min-w-0 flex-1 truncate font-medium text-black">{label}</span>
      {trailing}
      {active ? (
        <Check size={14} strokeWidth={2} className="shrink-0 text-black" aria-label="Active" />
      ) : (
        <span className="w-[14px] shrink-0" aria-hidden="true" />
      )}
    </button>
  );
}
