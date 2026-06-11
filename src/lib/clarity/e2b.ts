// Server-only E2B sandbox runner. One place that creates a Code Interpreter
// sandbox, runs Python, and tears it down — shared by the `run_python` agent tool
// and the valuation engine. Node runtime only (the SDK is a network client; do not
// use it on the Edge runtime). E2B_API_KEY is read from the environment.

import { Sandbox } from "@e2b/code-interpreter";

export interface PythonResult {
  stdout: string;
  stderr: string;
  /** Rich display values (json/text) from the Jupyter kernel, if any. */
  results: unknown[];
  /** Python exception (name: value) if the user code raised — does NOT throw. */
  error: string | null;
}

// numpy / pandas / scipy / matplotlib ship in the default template; numpy-financial
// does not, so install it once when a calc needs it.
const ENSURE_NUMPY_FINANCIAL = `
import importlib.util, subprocess, sys
if importlib.util.find_spec("numpy_financial") is None:
    subprocess.run([sys.executable, "-m", "pip", "install", "-q", "numpy-financial"], check=False)
`.trim();

export interface RunPythonOptions {
  /** Sandbox lifetime + per-exec ceiling (ms). Default 120s. */
  timeoutMs?: number;
  /** pip-install numpy-financial before running (valuation calcs). */
  ensureNumpyFinancial?: boolean;
}

// Create a sandbox, run `code`, and always kill it (billing is by uptime). Python
// exceptions surface on `.error` (no throw); infra/timeout errors throw.
export async function runPython(code: string, opts: RunPythonOptions = {}): Promise<PythonResult> {
  const timeoutMs = opts.timeoutMs ?? 120_000;
  let sbx: Sandbox;
  try {
    sbx = await Sandbox.create({ apiKey: process.env.E2B_API_KEY, timeoutMs });
  } catch (e) {
    // Creation failed: there is no sandbox handle to clean up. Re-throw as a
    // clean, identifiable infra error (callers treat infra throws as failed,
    // resumable work — never as a Python result).
    throw new Error(`E2B sandbox creation failed: ${e instanceof Error ? e.message : String(e)}`);
  }
  try {
    if (opts.ensureNumpyFinancial) await sbx.runCode(ENSURE_NUMPY_FINANCIAL);
    const ex = await sbx.runCode(code, { timeoutMs });
    return {
      stdout: ex.logs.stdout.join("\n"),
      stderr: ex.logs.stderr.join("\n"),
      results: ex.results.map((r) => r.json ?? r.text ?? null),
      error: ex.error ? `${ex.error.name}: ${ex.error.value}` : null,
    };
  } finally {
    // Best-effort teardown: a throw here would mask the try block's result or
    // real error. The sandbox self-expires at timeoutMs even if the kill fails.
    await sbx.kill().catch((e) => console.error("[e2b] sandbox kill failed:", e));
  }
}

// Convenience for deterministic calc templates: run code that prints exactly one
// JSON line, parse it. Throws if the code errored or printed no parseable JSON.
export async function runPythonJson<T = Record<string, unknown>>(
  code: string,
  opts: RunPythonOptions = {},
): Promise<T> {
  const ex = await runPython(code, opts);
  if (ex.error) throw new Error(`Python error: ${ex.error}\n${ex.stderr}`);
  const out = ex.stdout.trim();
  // Parse the last non-empty line as JSON (templates print the result line last).
  const line =
    out
      .split("\n")
      .filter((l) => l.trim())
      .at(-1) ?? "";
  try {
    return JSON.parse(line) as T;
  } catch {
    throw new Error(`Expected a JSON line on stdout, got:\n${out.slice(0, 500)}`);
  }
}
