import { Markdown } from "@/components/clarity/investment/markdown";
import { monoFont } from "@/lib/brand-styles";
import type { PackView } from "@/lib/quarter/queries";

type Sheet = PackView["tearSheets"][number];

// One position's tear sheet. The prose is the assembled markdown; when no
// confirmed founder data backed it this quarter the figures came from the
// position record alone, and we say so plainly.
export function TearSheet({ sheet }: { sheet: Sheet }) {
  // The mono caption owns the company name, so strip a leading markdown heading
  // (the assembled markdown carries `### Name` for the .docx export) to avoid
  // showing the name twice on screen.
  const body = sheet.markdown.replace(/^\s*#{1,3}\s.*(?:\n|$)/, "").trimStart();
  return (
    <div className="border border-dashed border-black/25 px-5 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
          {sheet.positionName}
        </span>
        {sheet.usedTemplate ? (
          <span className="text-[10px] text-black/40" style={monoFont}>
            Position figures only.
          </span>
        ) : null}
      </div>

      <div className="mt-2">
        <Markdown>{body}</Markdown>
      </div>
    </div>
  );
}
