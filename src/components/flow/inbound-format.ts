import type { DealSource, InboundAttachmentRef, InboundStatus } from "@/lib/inbound/deals";
import type { Cell, CompanyProfileCells, FieldStatus } from "@/lib/inbound/types";

// Presentation helpers shared by the inbound Flow + Clarity surfaces. Kept tiny
// and pure so both the server table and the client drawer can lean on them.

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Single placeholder glyph for "no value" (a hyphen-minus, never an em dash:
// em dashes are banned in visible copy and the quality gate greps for them).
export const DASH = "-";

// Format an ISO timestamp as a terse "Mon D" (the receivedAt column / drawer meta).
// Parsed off the date portion so server and client markup always agree.
export function formatReceived(iso: string): string {
  const date = iso.slice(0, 10).split("-");
  const month = Number(date[1]);
  const day = Number(date[2]);
  if (!month || !day) return DASH;
  return `${MONTHS[month - 1]} ${day}`;
}

// 0-1 confidence -> "82%", or null when the extractor reported no confidence.
export function formatConfidence(confidence: number): string | null {
  if (!Number.isFinite(confidence) || confidence <= 0) return null;
  return `${Math.round(confidence * 100)}%`;
}

// Ink-only status pill metadata. No color fills (accent discipline): the single
// orange lives on focus rings / the confidence bar, never in repeating cells.
export const INBOUND_STATUS_META: Record<
  InboundStatus,
  { label: string; tone: "neutral" | "strong" | "muted" }
> = {
  extracting: { label: "Extracting", tone: "neutral" },
  extracted: { label: "New", tone: "neutral" },
  reviewing: { label: "Reviewing", tone: "strong" },
  diligence: { label: "Diligence", tone: "strong" },
  passed: { label: "Passed", tone: "muted" },
  failed: { label: "Failed", tone: "muted" },
};

// How a deal arrived. Surfaced as a small mono chip in the drawer header (and the
// list where it fits): where the pitch came from, in plain words.
export const SOURCE_LABEL: Record<DealSource, string> = {
  email: "From email",
  manual: "Manually added",
  website: "From website",
  api: "From API",
};

// Render an industry Cell value (string[]) as a readable comma list.
export function industryLabel(cell: Cell<string[]> | undefined): string | null {
  if (!cell || cell.status === "missing" || !Array.isArray(cell.value)) return null;
  const list = cell.value.filter((v) => typeof v === "string" && v.trim().length > 0);
  return list.length > 0 ? list.join(", ") : null;
}

// Coerce any Cell's value to a display string. Arrays join, numbers stringify,
// strings pass through. Returns null when missing/empty so the caller can show
// an explicit UNKNOWN chip instead of a blank that looks answered.
export function cellText(cell: Cell<unknown> | undefined): string | null {
  if (!cell || cell.status === "missing" || cell.value == null) return null;
  const { value } = cell;
  if (Array.isArray(value)) {
    const list = value.filter((v) => v != null && String(v).trim().length > 0).map(String);
    return list.length > 0 ? list.join(", ") : null;
  }
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : null;
  const text = String(value).trim();
  return text.length > 0 ? text : null;
}

// The drawer field grid, in display order. `key` indexes deal.cells.
export const DRAWER_FIELDS: { key: keyof CompanyProfileCells; label: string }[] = [
  { key: "industry", label: "Industry" },
  { key: "business_model", label: "Business model" },
  { key: "stage", label: "Stage" },
  { key: "location", label: "Location" },
  { key: "funding_ask", label: "Funding ask" },
  { key: "revenue", label: "Revenue" },
  { key: "traction", label: "Traction" },
  { key: "founded_year", label: "Founded" },
  { key: "headcount", label: "Headcount" },
];

// Provenance badge for a Cell status. `confirmed` is a human-set value: a filled
// ink chip, distinct from the outlined FOUND/INFERRED suggestions. Returns null
// for missing (the caller renders an explicit UNKNOWN chip instead).
export function statusBadge(
  status: FieldStatus | undefined,
): { label: string; className: string } | null {
  switch (status) {
    case "confirmed":
      return { label: "Confirmed", className: "border-transparent bg-black text-white" };
    case "found":
      return { label: "Found", className: "border-black/25 text-black/55" };
    case "inferred":
      return { label: "Inferred", className: "border-black/15 text-black/40" };
    default:
      return null;
  }
}

// How each editable field renders in edit mode. `key` is the edits-record key the
// saveProfileEdits action expects; `cellKey` indexes deal.cells for the current value.
export type EditInputKind = "text" | "textarea" | "number" | "industry";

export interface EditFieldConfig {
  key: string;
  cellKey: keyof CompanyProfileCells;
  label: string;
  kind: EditInputKind;
  hint?: string;
}

// Edit-mode fields in drawer order: name + pitch up top, then the grid. industry
// is comma text; founded_year/headcount are numbers; pitch/description/traction
// are multi-line.
export const EDIT_FIELDS: EditFieldConfig[] = [
  { key: "company_name", cellKey: "company_name", label: "Company name", kind: "text" },
  { key: "elevator_pitch", cellKey: "elevator_pitch", label: "Elevator pitch", kind: "textarea" },
  {
    key: "company_description",
    cellKey: "company_description",
    label: "Description",
    kind: "textarea",
  },
  { key: "website", cellKey: "website", label: "Website", kind: "text" },
  {
    key: "industry",
    cellKey: "industry",
    label: "Industry",
    kind: "industry",
    hint: "Comma-separated.",
  },
  { key: "business_model", cellKey: "business_model", label: "Business model", kind: "text" },
  { key: "stage", cellKey: "stage", label: "Stage", kind: "text" },
  { key: "location", cellKey: "location", label: "Location", kind: "text" },
  { key: "funding_ask", cellKey: "funding_ask", label: "Funding ask", kind: "text" },
  { key: "revenue", cellKey: "revenue", label: "Revenue", kind: "text" },
  { key: "traction", cellKey: "traction", label: "Traction", kind: "textarea" },
  { key: "founded_year", cellKey: "founded_year", label: "Founded year", kind: "number" },
  { key: "headcount", cellKey: "headcount", label: "Headcount", kind: "number" },
];

// A Cell's current value as the editable string the inputs expect (industry joins
// with ", "; numbers stringify; missing -> ""). Mirrors how saveProfileEdits parses.
export function cellEditValue(cell: Cell<unknown> | undefined): string {
  return cellText(cell) ?? "";
}

// True when the attachment should preview inline (browsers render PDFs in an iframe;
// other formats like .pptx cannot be shown inline).
export function isPdfAttachment(att: Pick<InboundAttachmentRef, "contentType" | "filename">) {
  const type = att.contentType?.toLowerCase() ?? "";
  const name = att.filename?.toLowerCase() ?? "";
  return type.includes("pdf") || name.endsWith(".pdf");
}
