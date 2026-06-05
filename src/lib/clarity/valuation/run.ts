// Run a valuation method in E2B: inject the inputs, append the shared Python lib +
// the method's call line, execute, and parse the single JSON result line.

import { runPythonJson } from "@/lib/clarity/e2b";
import { CALLS, PY_LIB } from "./templates";

export async function runValuation(
  method: string,
  inputs: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const call = CALLS[method];
  if (!call) throw new Error(`Unknown valuation method: ${method}`);
  // Pass inputs as base64'd JSON and json.loads them in Python — injecting the raw
  // JSON as a Python literal breaks on false/true/null (Python needs False/True/None).
  const payload = Buffer.from(JSON.stringify(inputs)).toString("base64");
  const code = `import json, base64\nINPUTS = json.loads(base64.b64decode("${payload}").decode())\n${PY_LIB}\n${call}`;
  // numpy/scipy ship in the default template; numpy_financial is imported lazily
  // (try/except) and not yet required, so skip the pip install for speed.
  return runPythonJson<Record<string, unknown>>(code);
}
