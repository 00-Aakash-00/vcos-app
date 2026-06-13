import { EvidenceReveal } from "@/components/ui/evidence-reveal";
import { monoFont } from "@/lib/brand-styles";
import type { RegisterEntry } from "@/lib/quarter/queries";

// The confirmed register, grouped in a fixed order with display labels. The
// `group` keys come straight from the LPA norms (lowercase, snake_case).
const GROUP_ORDER: { key: string; label: string }[] = [
  { key: "economics", label: "Economics" },
  { key: "carry", label: "Carry" },
  { key: "capital", label: "Capital" },
  { key: "governance", label: "Governance" },
  { key: "reporting", label: "Reporting" },
  { key: "side_letter", label: "Side letters" },
];

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
      {children}
    </p>
  );
}

// One confirmed term: label, plain-English value, a 6px green confirmed dot
// (the brand's only green), and the verbatim evidence behind a reveal.
function ConfirmedRow({ entry }: { entry: RegisterEntry }) {
  return (
    <div className="flex flex-col gap-1.5 border-b border-dashed border-black/15 px-4 py-3 last:border-b-0">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#00c758]" aria-hidden="true" />
        <span className="text-sm font-medium text-black">{entry.label}</span>
        {entry.lpId ? (
          <span
            className="inline-flex h-4 shrink-0 items-center rounded-full border border-black/30 px-1.5 text-[9px] uppercase tracking-[0.15em] text-black/55"
            style={monoFont}
          >
            Side letter{entry.lpName ? `: ${entry.lpName}` : ""}
          </span>
        ) : null}
        <span className="flex-1" />
        <span className="text-sm text-black tabular-nums" style={monoFont}>
          {entry.display}
        </span>
      </div>
      {entry.evidence ? <EvidenceReveal quote={entry.evidence} /> : null}
    </div>
  );
}

// Read-only view of every confirmed term, grouped. Empty groups are skipped.
export function RegisterPanel({ entries }: { entries: RegisterEntry[] }) {
  if (entries.length === 0) {
    return (
      <div className="flex flex-col items-center gap-1.5 border border-dashed border-black/25 px-6 py-10 text-center">
        <p className="text-sm font-medium text-black">No terms confirmed yet.</p>
        <p className="text-[10px] uppercase tracking-[0.25em] text-black/40" style={monoFont}>
          Confirm a term above and it lands here
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {GROUP_ORDER.map((group) => {
        const rows = entries.filter((e) => e.group === group.key);
        if (rows.length === 0) return null;
        return (
          <div key={group.key}>
            <div className="mb-2">
              <SectionLabel>{group.label}</SectionLabel>
            </div>
            <div className="border border-dashed border-black/25">
              {rows.map((entry) => (
                <ConfirmedRow key={entry.id} entry={entry} />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
