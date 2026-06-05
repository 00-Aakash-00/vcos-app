// Deterministic spreadsheet extraction in E2B. Real data-room spreadsheets have no
// consistent structure: title banners, merged headers, multiple tables per sheet,
// blank separators, hidden model sheets, formulas, and percent/currency/date formats.
// So we read them faithfully with the right tool per format instead of flattening
// them with a vision parser:
//   .xlsx/.xlsm -> openpyxl, data_only (computed formula values, falling back to the
//                  formula text), merged cells unmerged, number formats honored
//                  (0.583 as a percent -> "58.3%"), every sheet incl. hidden.
//   .xls        -> xlrd.
//   .csv/.tsv   -> pandas with delimiter sniffing + encoding fallback.
// An engine cascade handles mislabeled files (a CSV named .xlsx, etc.). Output is
// per-sheet Markdown (grounding + read_document) plus the exact cells in `structured`
// (read_table tool + stored on the row). Row/col/size capped so a huge export cannot
// blow the DB column or the agent context. Reuses the base64-inject + E2B patterns.

import { runPythonJson } from "@/lib/clarity/e2b";

export interface TabularSheet {
  name: string;
  hidden: boolean;
  n_rows: number;
  n_cols: number;
  rows: string[][];
  truncated: boolean;
}

export interface TabularStructured {
  kind: "tabular";
  sheets: TabularSheet[];
}

export interface TabularResult {
  markdown: string;
  structured: TabularStructured;
}

interface PyOut {
  ok: boolean;
  error: string | null;
  markdown: string;
  structured: TabularStructured;
}

function extOf(filename: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(filename.trim());
  return m ? m[1].toLowerCase() : "csv";
}

const PY = String.raw`
import json, base64, io, math, datetime, importlib.util, subprocess, sys

DATA = base64.b64decode("__FILE_B64__")
EXT = "__EXT__"
MAX_ROWS = 500      # rows kept per sheet in the output
MAX_COLS = 80       # cols kept per sheet in the output
SCAN_ROWS = 3000    # how far we look for content
SCAN_COLS = 120
SIZE_CAP = 500000   # serialized cap on the structured payload

def ensure(pkg):
    if importlib.util.find_spec(pkg) is None:
        subprocess.run([sys.executable, "-m", "pip", "install", "-q", pkg], check=False)

def num_str(x):
    try:
        xf = float(x)
    except Exception:
        return str(x)
    if math.isnan(xf) or math.isinf(xf):
        return ""
    if xf.is_integer():
        return str(int(xf))
    return ("%.6f" % xf).rstrip("0").rstrip(".")  # never scientific notation

def fmt_cell(v, number_format=""):
    if v is None:
        return ""
    if isinstance(v, bool):
        return "TRUE" if v else "FALSE"
    if isinstance(v, (datetime.datetime, datetime.date, datetime.time)):
        try:
            if isinstance(v, datetime.datetime) and (v.hour, v.minute, v.second) == (0, 0, 0):
                return v.date().isoformat()
            return v.isoformat()
        except Exception:
            return str(v)
    if isinstance(v, (int, float)):
        if "%" in (number_format or ""):
            return num_str(v * 100) + "%"
        return num_str(v)
    return str(v).strip()

def esc(c):
    return c.replace("|", "\\|").replace("\n", " ").replace("\r", " ")

def trim(matrix):
    rows = [list(r) for r in matrix]
    while rows and all(c == "" for c in rows[-1]):
        rows.pop()
    while rows and all(c == "" for c in rows[0]):
        rows.pop(0)
    if not rows:
        return []
    ncol = max(len(r) for r in rows)
    rows = [r + [""] * (ncol - len(r)) for r in rows]
    used = [c for c in range(ncol) if any(r[c] != "" for r in rows)]
    if not used:
        return []
    lo, hi = used[0], used[-1]
    return [r[lo:hi + 1] for r in rows]

def read_xlsx(data):
    ensure("openpyxl")
    import openpyxl
    wbv = openpyxl.load_workbook(io.BytesIO(data), data_only=True)
    try:
        wbf = openpyxl.load_workbook(io.BytesIO(data), data_only=False)
    except Exception:
        wbf = None
    out = []
    for name in wbv.sheetnames:
        wsv = wbv[name]
        wsf = wbf[name] if (wbf is not None and name in wbf.sheetnames) else None
        hidden = getattr(wsv, "sheet_state", "visible") != "visible"
        mr = min(wsv.max_row or 0, SCAN_ROWS)
        mc = min(wsv.max_column or 0, SCAN_COLS)
        if mr == 0 or mc == 0:
            continue
        fill = {}
        try:
            for rng in wsv.merged_cells.ranges:
                tl = wsv.cell(rng.min_row, rng.min_col).value
                if tl is None:
                    continue
                for rr in range(rng.min_row, min(rng.max_row, mr) + 1):
                    for cc in range(rng.min_col, min(rng.max_col, mc) + 1):
                        fill[(rr, cc)] = tl
        except Exception:
            pass
        frows = None
        if wsf is not None:
            try:
                frows = list(wsf.iter_rows(min_row=1, max_row=mr, min_col=1, max_col=mc))
            except Exception:
                frows = None
        matrix = []
        ri = 0
        for row in wsv.iter_rows(min_row=1, max_row=mr, min_col=1, max_col=mc):
            ri += 1
            line = []
            ci = 0
            for cell in row:
                ci += 1
                v = cell.value
                if (ri, ci) in fill and fill[(ri, ci)] is not None:
                    v = fill[(ri, ci)]
                if v is None and frows is not None:
                    try:
                        fv = frows[ri - 1][ci - 1].value
                        if isinstance(fv, str) and fv.startswith("="):
                            v = fv
                    except Exception:
                        pass
                line.append(fmt_cell(v, getattr(cell, "number_format", "")))
            matrix.append(line)
        grid = trim(matrix)
        if grid:
            out.append({"name": str(name), "hidden": hidden, "grid": grid})
    return out

def read_xls(data):
    ensure("xlrd")
    import xlrd
    book = xlrd.open_workbook(file_contents=data)
    out = []
    for sh in book.sheets():
        if sh.nrows == 0:
            continue
        matrix = []
        for r in range(min(sh.nrows, SCAN_ROWS)):
            matrix.append([fmt_cell(sh.cell_value(r, c)) for c in range(min(sh.ncols, SCAN_COLS))])
        grid = trim(matrix)
        if grid:
            out.append({"name": str(sh.name), "hidden": False, "grid": grid})
    return out

def read_csv(data):
    import pandas as pd
    text = None
    for enc in ("utf-8-sig", "utf-8", "latin-1"):
        try:
            text = data.decode(enc)
            break
        except Exception:
            continue
    if text is None:
        text = data.decode("utf-8", errors="replace")
    sep = "\t" if EXT == "tsv" else None
    df = pd.read_csv(io.StringIO(text), sep=sep, engine="python", header=None, dtype=str, keep_default_na=False)
    matrix = [["" if v is None else str(v) for v in row] for row in df.values.tolist()]
    grid = trim(matrix)
    return [{"name": "Sheet1", "hidden": False, "grid": grid}] if grid else []

ORDER = {
    "xlsx": [read_xlsx, read_xls, read_csv],
    "xlsm": [read_xlsx, read_xls, read_csv],
    "xls": [read_xls, read_xlsx, read_csv],
    "tsv": [read_csv, read_xlsx],
    "csv": [read_csv, read_xlsx],
}.get(EXT, [read_csv, read_xlsx, read_xls])

raw = None
err = None
for reader in ORDER:
    try:
        raw = reader(DATA)
        break
    except Exception as e:
        err = "%s: %s" % (type(e).__name__, e)
        raw = None

def md_table(grid):
    if not grid:
        return "(no readable rows)"
    ncol = max(len(r) for r in grid)
    grid = [r + [""] * (ncol - len(r)) for r in grid]
    look = min(8, len(grid))
    # The real header row has the most DISTINCT labels; a merged banner repeats one
    # value across the row, so distinct-count skips it and treats it as context.
    hdr = max(range(look), key=lambda i: len(set(c for c in grid[i] if c != "")))
    lines = []
    for i in range(hdr):
        seen = []
        for c in grid[i]:
            if c != "" and (not seen or seen[-1] != c):
                seen.append(c)
        ctx = " ".join(seen)
        if ctx:
            lines.append("> " + esc(ctx))
    lines.append("| " + " | ".join(esc(c) for c in grid[hdr]) + " |")
    lines.append("| " + " | ".join(["---"] * ncol) + " |")
    for r in grid[hdr + 1:]:
        lines.append("| " + " | ".join(esc(c) for c in r) + " |")
    return "\n".join(lines)

def build(cap):
    sheets_out = []
    md_parts = []
    for s in raw:
        g = s["grid"]
        nrows = len(g)
        ncols = max((len(r) for r in g), default=0)
        truncated = nrows > cap or ncols > MAX_COLS
        capped = [r[:MAX_COLS] for r in g[:cap]]
        sheets_out.append({
            "name": s["name"], "hidden": s["hidden"], "n_rows": nrows,
            "n_cols": min(ncols, MAX_COLS), "rows": capped, "truncated": truncated,
        })
        title = "## %s%s  (%d rows x %d cols)%s" % (
            s["name"], " (hidden)" if s["hidden"] else "", nrows, ncols,
            "  [showing first %d rows]" % cap if truncated else "")
        md_parts.append(title + "\n\n" + md_table(capped))
    return sheets_out, "\n\n".join(md_parts)

if raw is None:
    result = {"ok": False, "error": err or "Could not read the file.", "markdown": "", "structured": {"kind": "tabular", "sheets": []}}
elif not raw:
    result = {"ok": True, "error": None, "markdown": "(no readable tabular content found)", "structured": {"kind": "tabular", "sheets": []}}
else:
    cap = MAX_ROWS
    while True:
        sheets_out, md = build(cap)
        if len(json.dumps(sheets_out)) <= SIZE_CAP or cap <= 20:
            break
        cap = cap // 2
    result = {"ok": True, "error": None, "markdown": md, "structured": {"kind": "tabular", "sheets": sheets_out}}

print(json.dumps(result))
`.trim();

// Parse a spreadsheet/CSV into per-sheet Markdown + exact structured cells. Throws
// on a parse failure (caller marks the document parse_status='failed').
export async function parseTabularInE2B(
  bytes: Buffer | Uint8Array,
  filename: string,
): Promise<TabularResult> {
  const b64 = Buffer.from(bytes).toString("base64");
  const ext = extOf(filename);
  const code = PY.replace("__FILE_B64__", b64).replace("__EXT__", ext);
  const out = await runPythonJson<PyOut>(code, { timeoutMs: 180_000 });
  if (!out.ok) throw new Error(out.error ?? "Could not read the spreadsheet.");
  return { markdown: out.markdown, structured: out.structured };
}
