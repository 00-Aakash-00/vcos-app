// Execute the grid in E2B and persist it (one row per sheet per kind). The
// stored outputs are the single source of truth the UI scrubs; nothing is
// recomputed client-side beyond lookups.

import { runPythonJson } from "@/lib/clarity/e2b";
import type { Json } from "@/lib/supabase/database.types";
import { createServiceClient } from "@/lib/supabase/service";
import { SIM_PY } from "./py";
import type { ComboResult, SimInput, SimOutput } from "./types";

export async function computeWaterfallGrid(input: SimInput): Promise<SimOutput> {
  const payload = Buffer.from(JSON.stringify(input), "utf8").toString("base64");
  const code = `import sys\nsys.argv = ["sim", "${payload}"]\n${SIM_PY}`;
  const result = await runPythonJson<{ combos: ComboResult[] }>(code, { timeoutMs: 120_000 });
  return { combos: result.combos, inputs: input };
}

export async function persistSimulation(
  termSheetId: string,
  createdBy: string | null,
  output: SimOutput,
  narrativeTemplates: Record<string, unknown>,
): Promise<void> {
  const svc = createServiceClient();
  const { error } = await svc.from("term_simulations").upsert(
    {
      term_sheet_id: termSheetId,
      kind: "waterfall_grid",
      inputs: output.inputs as unknown as Json,
      outputs: { combos: output.combos } as unknown as Json,
      narrative_templates: narrativeTemplates as unknown as Json,
      created_by: createdBy,
      error: null,
    },
    { onConflict: "term_sheet_id,kind" },
  );
  if (error) throw error;
}
