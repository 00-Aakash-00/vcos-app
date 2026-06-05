"use client";

import { cellText, DRAWER_FIELDS, statusBadge } from "@/components/flow/inbound-format";
import { monoFont } from "@/lib/brand-styles";
import type { InboundDeal } from "@/lib/inbound/deals";
import type { Cell } from "@/lib/inbound/types";

function FieldCell({ label, cell }: { label: string; cell: Cell<unknown> | undefined }) {
  const value = cellText(cell);
  const inferred = cell?.status === "inferred";
  const badge = statusBadge(cell?.status);
  return (
    <div className="flex flex-col gap-1.5 border-black/15 border-b px-5 py-3 [&:nth-child(odd)]:border-r">
      <span className="text-[10px] uppercase tracking-[0.2em] text-black/45" style={monoFont}>
        {label}
      </span>
      {value == null ? (
        <span
          className="inline-flex h-5 w-fit items-center rounded-full border border-black/15 px-2 text-[10px] uppercase tracking-[0.15em] text-black/35"
          style={monoFont}
        >
          Unknown
        </span>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`text-sm text-black ${inferred ? "italic" : ""}`}
            title={cell?.evidence ?? undefined}
          >
            {value}
          </span>
          {badge ? (
            <span
              className={`inline-flex h-4 items-center rounded-full border px-1.5 text-[9px] uppercase tracking-[0.15em] ${badge.className}`}
              style={monoFont}
            >
              {badge.label}
            </span>
          ) : null}
        </div>
      )}
    </div>
  );
}

export function OverviewPanel({ deal }: { deal: InboundDeal }) {
  const cells = deal.cells;
  const pitch = deal.elevatorPitch ?? deal.description;

  return (
    <div className="border border-dashed border-black/25">
      <div className="border-b border-dashed border-black/25 px-5 py-5">
        <p className="mb-2 text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
          Elevator pitch
        </p>
        {pitch ? (
          <p className="text-base leading-snug text-black">{pitch}</p>
        ) : (
          <p className="text-sm text-black/40">No elevator pitch yet.</p>
        )}
      </div>

      <dl className="grid grid-cols-1 sm:grid-cols-2">
        {DRAWER_FIELDS.map((field) => (
          <FieldCell key={field.key} label={field.label} cell={cells?.[field.key]} />
        ))}
      </dl>

      {deal.people.length > 0 ? (
        <div className="px-5 py-5">
          <p
            className="mb-3 text-[10px] uppercase tracking-[0.25em] text-black/45"
            style={monoFont}
          >
            Team
          </p>
          <ul className="flex flex-col gap-2">
            {deal.people.map((person, i) => (
              <li
                // biome-ignore lint/suspicious/noArrayIndexKey: people may share names; position is stable
                key={`${person.name}-${i}`}
                className="text-sm text-black"
                title={person.evidence ?? undefined}
              >
                <span className="font-medium">{person.name}</span>
                {person.role ? <span className="text-black/55"> . {person.role}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
