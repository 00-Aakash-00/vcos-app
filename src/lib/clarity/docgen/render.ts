// Render Markdown to a .docx in E2B using python-docx (the library the Anthropic
// docx skill uses for new documents). A line-by-line Markdown parser handles
// headings, bullets, numbered lists, tables, and **bold** inline; US Letter page.
// The script prints the base64 of the .docx as its last stdout line.

import { runPython } from "@/lib/clarity/e2b";

const PY_DOCX = `
import base64, re, subprocess, sys
subprocess.run([sys.executable, "-m", "pip", "install", "-q", "python-docx"], check=False)
from docx import Document
from docx.shared import Inches

md = base64.b64decode("__MD_B64__").decode("utf-8")
doc = Document()
sec = doc.sections[0]
sec.page_width = Inches(8.5)
sec.page_height = Inches(11)
sec.left_margin = sec.right_margin = Inches(1)
sec.top_margin = sec.bottom_margin = Inches(1)

def add_inline(p, text):
    for part in re.split(r"(\\*\\*[^*]+\\*\\*)", text):
        if part.startswith("**") and part.endswith("**"):
            p.add_run(part[2:-2]).bold = True
        else:
            p.add_run(part)

lines = md.split("\\n")
i = 0
while i < len(lines):
    line = lines[i].rstrip()
    s = line.strip()
    if not s:
        i += 1; continue
    if line.startswith("# "):
        doc.add_heading(line[2:].strip(), 0)
    elif line.startswith("## "):
        doc.add_heading(line[3:].strip(), 1)
    elif line.startswith("### "):
        doc.add_heading(line[4:].strip(), 2)
    elif re.match(r"^\\s*[-*]\\s+", line):
        add_inline(doc.add_paragraph(style="List Bullet"), re.sub(r"^\\s*[-*]\\s+", "", line))
    elif re.match(r"^\\s*\\d+\\.\\s+", line):
        add_inline(doc.add_paragraph(style="List Number"), re.sub(r"^\\s*\\d+\\.\\s+", "", line))
    elif s.startswith("|") and s.count("|") >= 2:
        rows = []
        while i < len(lines) and lines[i].strip().startswith("|"):
            inner = lines[i].strip().strip("|")
            if not re.match(r"^[\\s:|-]+$", inner):
                rows.append([c.strip().replace("**", "") for c in inner.split("|")])
            i += 1
        if rows:
            ncol = max(len(r) for r in rows)
            t = doc.add_table(rows=0, cols=ncol)
            t.style = "Table Grid"
            for r in rows:
                cells = t.add_row().cells
                for j in range(ncol):
                    cells[j].text = r[j] if j < len(r) else ""
        continue
    else:
        add_inline(doc.add_paragraph(), line)
    i += 1

doc.save("/tmp/out.docx")
with open("/tmp/out.docx", "rb") as f:
    print(base64.b64encode(f.read()).decode("ascii"))
`.trim();

export async function renderMarkdownToDocx(markdown: string): Promise<Buffer> {
  const b64 = Buffer.from(markdown, "utf8").toString("base64");
  const ex = await runPython(PY_DOCX.replace("__MD_B64__", b64), { timeoutMs: 120_000 });
  if (ex.error) throw new Error(`docx render failed: ${ex.error}`);
  const out =
    ex.stdout
      .trim()
      .split("\n")
      .filter((l) => l.trim())
      .at(-1) ?? "";
  if (!out) throw new Error("docx render produced no output");
  return Buffer.from(out, "base64");
}
