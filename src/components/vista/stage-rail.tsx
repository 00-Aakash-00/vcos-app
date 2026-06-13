import { Fragment } from "react";
import { monoFont } from "@/lib/brand-styles";

// The close pipeline, left to right. Done stages carry a small black dot;
// the CURRENT stage reads in black ink with an underline (the orange accent is
// ceded to the stage body below, so each screen keeps one orange); future
// stages sit quiet at black/30. The middle dots are decorative separators only.
export type Stage = "marks" | "assemble" | "tie-out" | "letter" | "sent";

const STAGES: { key: Stage; label: string }[] = [
  { key: "marks", label: "Marks" },
  { key: "assemble", label: "Assemble" },
  { key: "tie-out", label: "Tie-out" },
  { key: "letter", label: "Letter" },
  { key: "sent", label: "Sent" },
];

export function StageRail({ current }: { current: Stage }) {
  const currentIndex = STAGES.findIndex((s) => s.key === current);

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5" style={monoFont}>
      {STAGES.map((stage, i) => {
        const done = i < currentIndex;
        const active = i === currentIndex;
        return (
          <Fragment key={stage.key}>
            {i > 0 ? (
              <span aria-hidden="true" className="text-[11px] text-black/20">
                ·
              </span>
            ) : null}
            <span
              className={`inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.25em] ${
                active
                  ? "text-black underline decoration-black underline-offset-4"
                  : done
                    ? "text-black/55"
                    : "text-black/30"
              }`}
              aria-current={active ? "step" : undefined}
            >
              {done ? <span aria-hidden="true" className="h-1 w-1 rounded-full bg-black" /> : null}
              {stage.label}
            </span>
          </Fragment>
        );
      })}
    </div>
  );
}
