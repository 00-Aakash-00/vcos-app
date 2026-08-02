"use client";

import { ArrowRight, ExternalLink, Pencil, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Drawer } from "vaul";
import { AttachmentRow } from "@/components/clarity/attachment-download";
import { DocumentViewer } from "@/components/clarity/document-viewer";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { TextField } from "@/components/ui/text-field";
import { Textarea } from "@/components/ui/textarea";
import { useIsMobile } from "@/hooks/use-mobile";
import { monoFont } from "@/lib/brand-styles";
import {
  deleteInboundDeal,
  moveToDiligence as moveToDiligenceAction,
  saveProfileEdits,
  updateProfileStatus,
} from "@/lib/inbound/deal-actions";
import type { InboundAttachmentRef, InboundDeal } from "@/lib/inbound/deals";
import type { Cell, CompanyProfileCells } from "@/lib/inbound/types";
import { fileMessageInPulse } from "@/lib/pulse/actions";
import { type AssignableMember, FitPanel } from "./fit-panel";
import {
  cellEditValue,
  cellText,
  DRAWER_FIELDS,
  EDIT_FIELDS,
  formatConfidence,
  formatReceived,
  SOURCE_LABEL,
  statusBadge,
} from "./inbound-format";
import { InboundStatusPill } from "./inbound-status-pill";

interface InboundDrawerProps {
  deal: InboundDeal | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  thesisReady: boolean;
  members: AssignableMember[];
}

// A single read-mode field cell: the value with a provenance badge (FOUND /
// INFERRED / CONFIRMED) and evidence-on-hover, or an explicit UNKNOWN chip.
// Evidence is surfaced two ways: a native title (always works, incl. touch) and an
// inline reveal on hover/focus via CSS group state (no JS, reduced-motion safe).
// The value is a real <button> so the reveal is keyboard-reachable.
function FieldCell({ label, cell }: { label: string; cell: Cell<unknown> | undefined }) {
  const value = cellText(cell);
  const inferred = cell?.status === "inferred";
  const evidence = cell?.evidence?.trim() || null;
  const source = cell?.source ?? null;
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
        <div className="group/cell flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            {evidence ? (
              <button
                type="button"
                className={`cursor-help rounded-sm text-left text-sm text-black ${inferred ? "italic" : ""}`}
                title={`Evidence: ${evidence}`}
              >
                {value}
              </button>
            ) : (
              <span className={`text-sm text-black ${inferred ? "italic" : ""}`}>{value}</span>
            )}

            {badge ? (
              <span
                className={`inline-flex h-4 items-center rounded-full border px-1.5 text-[9px] uppercase tracking-[0.15em] ${badge.className}`}
                style={monoFont}
              >
                {badge.label}
              </span>
            ) : null}
          </div>

          {/* Evidence revealed inline on hover/focus via a grid-rows height animation
              (no overlay => never collides with adjacent cells). Motion-reduce safe. */}
          {evidence ? (
            <div className="grid grid-rows-[0fr] transition-[grid-template-rows] duration-200 ease-out group-hover/cell:grid-rows-[1fr] group-focus-within/cell:grid-rows-[1fr] motion-reduce:transition-none">
              <div className="overflow-hidden">
                <div className="mt-1 border-black/15 border-l-2 pl-2.5">
                  <span
                    className="block text-[9px] uppercase tracking-[0.25em] text-black/40"
                    style={monoFont}
                  >
                    Evidence{source ? ` · ${source}` : ""}
                  </span>
                  <p className="mt-0.5 text-xs leading-snug text-black/55">“{evidence}”</p>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

// Forwarding-chain stepper: "Maya Chen → Bob Partner → You". Maps the chain in
// order (oldest -> sender) and appends "You" (the receiving mailbox).
function ForwardingChain({ deal }: { deal: InboundDeal }) {
  const hops = deal.forwardingChain;
  if (hops.length === 0) return null;

  const nodes = hops.map((hop) => ({
    label: hop.name ?? hop.email,
    role: hop.role,
  }));

  return (
    <div className="border-b border-dashed border-black/25 px-5 py-5">
      <p className="mb-3 text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
        Forwarding chain
      </p>
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-2">
        {nodes.map((node, i) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: hops are positional and may share labels
            key={`${node.label}-${i}`}
            className="flex items-center gap-1.5"
          >
            <span className="flex flex-col">
              <span className="text-xs text-black" style={monoFont}>
                {node.label}
              </span>
              <span
                className="text-[9px] uppercase tracking-[0.15em] text-black/35"
                style={monoFont}
              >
                {node.role}
              </span>
            </span>
            <ArrowRight size={13} strokeWidth={1.5} aria-hidden="true" className="text-black/40" />
          </span>
        ))}
        <span className="flex flex-col">
          <span className="text-xs font-medium text-black" style={monoFont}>
            You
          </span>
          <span className="text-[9px] uppercase tracking-[0.15em] text-black/35" style={monoFont}>
            mailbox
          </span>
        </span>
      </div>
    </div>
  );
}

// Edit-mode form: every editable field as an input (missing fields show empty, so
// the reviewer can ADD information). Controlled by the `draft` record; the parent
// owns save/cancel.
function EditForm({
  cells,
  draft,
  onChange,
}: {
  cells: CompanyProfileCells | null;
  draft: Record<string, string>;
  onChange: (key: string, value: string) => void;
}) {
  return (
    <div className="flex flex-col gap-5 px-5 py-5">
      {EDIT_FIELDS.map((field) => {
        const value = draft[field.key] ?? cellEditValue(cells?.[field.cellKey]);
        if (field.kind === "textarea") {
          return (
            <Textarea
              key={field.key}
              label={field.label}
              hint={field.hint}
              rows={field.key === "elevator_pitch" ? 3 : 2}
              value={value}
              onChange={(e) => onChange(field.key, e.target.value)}
            />
          );
        }
        return (
          <TextField
            key={field.key}
            label={field.label}
            hint={field.hint}
            type={field.kind === "number" ? "number" : "text"}
            inputMode={field.kind === "number" ? "numeric" : undefined}
            value={value}
            onChange={(e) => onChange(field.key, e.target.value)}
          />
        );
      })}
    </div>
  );
}

export function InboundDrawer({
  deal,
  open,
  onOpenChange,
  thesisReady,
  members,
}: InboundDrawerProps) {
  const isMobile = useIsMobile();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [editing, setEditing] = useState(false);
  // Reviewer's working copy, keyed by edit-field key. Seeded from the cells when
  // entering edit mode (see seed()); only changed keys are sent on save.
  const [draft, setDraft] = useState<Record<string, string>>({});
  const seedRef = useRef<Record<string, string>>({});
  const [viewerAttachment, setViewerAttachment] = useState<InboundAttachmentRef | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const cells: CompanyProfileCells | null = deal?.cells ?? null;

  // Leave edit mode whenever the open deal changes or the drawer closes, so a
  // stale draft never bleeds across pitches.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset is keyed on identity/open, not draft
  useEffect(() => {
    setEditing(false);
    setDraft({});
  }, [deal?.id, open]);

  function startEditing() {
    const seed: Record<string, string> = {};
    for (const field of EDIT_FIELDS) {
      seed[field.key] = cellEditValue(cells?.[field.cellKey]);
    }
    seedRef.current = seed;
    setDraft(seed);
    setEditing(true);
  }

  function cancelEditing() {
    setDraft({});
    setEditing(false);
  }

  async function saveEdits() {
    if (!deal) return;
    // Only send fields the reviewer actually changed against the seed.
    const edits: Record<string, string> = {};
    for (const field of EDIT_FIELDS) {
      const next = draft[field.key] ?? "";
      if (next !== (seedRef.current[field.key] ?? "")) edits[field.key] = next;
    }
    if (Object.keys(edits).length === 0) {
      setEditing(false);
      return;
    }
    setPending(true);
    try {
      const result = await saveProfileEdits(deal.id, edits);
      if (result.ok) {
        toast("Profile updated");
        setEditing(false);
        setDraft({});
        router.refresh();
      } else {
        toast.error(result.error);
      }
    } catch {
      toast.error("Something went wrong. Please try again.");
    } finally {
      setPending(false);
    }
  }

  // Bottom sheet on phones, right-side panel on tablet/desktop.
  const contentClass = isMobile
    ? "fixed inset-x-0 bottom-0 z-50 flex max-h-[92dvh] flex-col border-t border-dashed border-black/25 bg-background outline-none"
    : "fixed top-0 right-0 bottom-0 z-50 flex w-[460px] max-w-[92vw] flex-col border-l border-dashed border-black/25 bg-background outline-none";

  const pitchCell = cells?.elevator_pitch ?? null;
  const pitch = deal?.elevatorPitch ?? deal?.description ?? null;
  const pitchInferred = pitchCell?.status === "inferred";
  const pitchBadge = statusBadge(pitchCell?.status);
  const inDiligence = deal?.status === "diligence";
  const confidence = deal ? formatConfidence(deal.confidence) : null;

  async function run(label: string, fn: () => Promise<{ ok: boolean; error?: string }>) {
    if (!deal) return;
    setPending(true);
    try {
      const result = await fn();
      if (result.ok) {
        toast(label);
        onOpenChange(false);
        router.refresh();
      } else {
        toast.error(result.error ?? "Something went wrong.");
      }
    } catch {
      toast.error("Something went wrong. Please try again.");
    } finally {
      setPending(false);
    }
  }

  async function onDelete() {
    if (!deal) return;
    setPending(true);
    try {
      const result = await deleteInboundDeal(deal.id);
      if (result.ok) {
        toast("Deal deleted");
        setConfirmingDelete(false);
        onOpenChange(false);
        router.refresh();
      } else {
        toast.error(result.error);
      }
    } catch {
      toast.error("Something went wrong. Please try again.");
    } finally {
      setPending(false);
    }
  }

  const updateDraft = (key: string, value: string) => setDraft((d) => ({ ...d, [key]: value }));

  return (
    <>
      <Drawer.Root
        direction={isMobile ? "bottom" : "right"}
        open={open}
        onOpenChange={onOpenChange}
      >
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 z-40 bg-black/40" />
          <Drawer.Content
            className={contentClass}
            // Radix listens for Escape in the capture phase, so without this one press
            // closes the drawer out from under an open preview or confirm. Let the
            // layered overlay take the key; it closes itself and the drawer stays.
            onEscapeKeyDown={(e) => {
              if (viewerAttachment || confirmingDelete) e.preventDefault();
            }}
          >
            {deal ? (
              <>
                {isMobile ? (
                  <Drawer.Handle className="mt-3 mb-1 h-1 w-10 shrink-0 rounded-full bg-black/15" />
                ) : null}

                <div className="shrink-0 border-b border-dashed border-black/25 px-5 py-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Drawer.Title className="text-xl font-medium tracking-tight text-black">
                        {deal.company ?? "Untitled pitch"}
                      </Drawer.Title>
                      <Drawer.Description className="sr-only">
                        Inbound pitch detail and the extracted company profile.
                      </Drawer.Description>
                      <div
                        className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] uppercase tracking-[0.2em] text-black/45 tabular-nums"
                        style={monoFont}
                      >
                        <span>{formatReceived(deal.receivedAt)}</span>
                        {deal.website ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <a
                              href={deal.website}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-black/55 normal-case tracking-normal transition-colors hover:text-black"
                            >
                              {deal.domain ?? "website"}
                              <ExternalLink size={11} strokeWidth={1.5} aria-hidden="true" />
                            </a>
                          </>
                        ) : null}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {!editing ? (
                        <>
                          <button
                            type="button"
                            onClick={startEditing}
                            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-black/25 bg-transparent px-2.5 text-xs font-medium text-black transition-[transform,background-color] hover:bg-black/5 active:scale-[0.98]"
                          >
                            <Pencil size={13} strokeWidth={1.5} aria-hidden="true" />
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={pending}
                            onClick={() => setConfirmingDelete(true)}
                            aria-label="Delete deal"
                            title="Delete this deal"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-black/45 transition-colors hover:bg-red-500/10 hover:text-red-600 active:scale-[0.97] disabled:opacity-45"
                          >
                            <Trash2 size={15} strokeWidth={1.5} aria-hidden="true" />
                          </button>
                        </>
                      ) : null}
                      <Drawer.Close
                        aria-label="Close pitch detail"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md text-black/50 transition-colors hover:bg-black/5 hover:text-black active:scale-[0.97]"
                      >
                        <X size={16} strokeWidth={1.5} />
                      </Drawer.Close>
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <InboundStatusPill status={deal.status} />
                      <span
                        className="inline-flex h-5 items-center whitespace-nowrap rounded-full border border-black/15 px-2 text-[10px] uppercase tracking-[0.15em] text-black/45"
                        style={monoFont}
                      >
                        {SOURCE_LABEL[deal.source]}
                      </span>
                    </div>
                    {/* Confidence is a mean over the fields the extractor found, so on
                        its own it reads highest on the thinnest pitches. Coverage always
                        rides with it: how much of the profile is real is the partner's
                        first question. */}
                    <div
                      className="flex flex-col items-end gap-1 text-[10px] uppercase tracking-[0.2em] text-black/45 tabular-nums"
                      style={monoFont}
                    >
                      {confidence ? <span>{confidence} confidence</span> : null}
                      <span>
                        {deal.fieldsGrounded} of {deal.fieldsTotal} fields
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto">
                  {editing ? (
                    <EditForm cells={cells} draft={draft} onChange={updateDraft} />
                  ) : (
                    <>
                      {/* Thesis fit: the score, the evidence, and the partner's tools. */}
                      <FitPanel deal={deal} thesisReady={thesisReady} members={members} />

                      {/* Elevator pitch, rendered prominently. */}
                      <div className="border-b border-dashed border-black/25 px-5 py-5">
                        <p
                          className="mb-2 flex items-center gap-2 text-[10px] uppercase tracking-[0.25em] text-black/45"
                          style={monoFont}
                        >
                          Elevator pitch
                          {pitchBadge ? (
                            <span
                              className={`inline-flex h-4 items-center rounded-full border px-1.5 text-[9px] tracking-[0.15em] ${pitchBadge.className}`}
                            >
                              {pitchBadge.label}
                            </span>
                          ) : null}
                        </p>
                        {pitch ? (
                          <p
                            className={`text-base leading-snug text-black ${pitchInferred ? "italic" : ""}`}
                          >
                            {pitch}
                          </p>
                        ) : (
                          <p className="text-sm text-black/40">No elevator pitch extracted yet.</p>
                        )}
                      </div>

                      {/* Field grid, every cell sourced from deal.cells. */}
                      <dl className="grid grid-cols-2 border-b border-dashed border-black/25">
                        {DRAWER_FIELDS.map((field) => (
                          <FieldCell
                            key={field.key}
                            label={field.label}
                            cell={cells?.[field.key]}
                          />
                        ))}
                      </dl>

                      {/* Attachments (Clarity case): View opens the document viewer. */}
                      {deal.attachments.length > 0 ? (
                        <div className="border-b border-dashed border-black/25 px-5 py-5">
                          <p
                            className="mb-3 text-[10px] uppercase tracking-[0.25em] text-black/45"
                            style={monoFont}
                          >
                            Attachments
                            <span className="ml-2 text-black/35 tabular-nums">
                              {deal.attachments.length}
                            </span>
                          </p>
                          <div className="flex flex-col gap-2">
                            {deal.attachments.map((att) => (
                              <AttachmentRow
                                key={att.id}
                                attachment={att}
                                onView={setViewerAttachment}
                              />
                            ))}
                          </div>
                        </div>
                      ) : null}

                      {/* Team. */}
                      {deal.people.length > 0 ? (
                        <div className="border-b border-dashed border-black/25 px-5 py-5">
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
                                {person.role ? (
                                  <span className="text-black/55"> . {person.role}</span>
                                ) : null}
                              </li>
                            ))}
                          </ul>
                        </div>
                      ) : null}

                      <ForwardingChain deal={deal} />
                    </>
                  )}
                </div>

                {editing ? (
                  <div className="mt-auto flex shrink-0 gap-2 border-t border-dashed border-black/25 px-5 py-4">
                    <button
                      type="button"
                      disabled={pending}
                      onClick={saveEdits}
                      className="inline-flex h-11 flex-1 items-center justify-center rounded-md bg-black px-4 text-sm font-medium text-white transition-[transform,background-color] hover:bg-black/85 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      Save changes
                    </button>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={cancelEditing}
                      className="inline-flex h-11 items-center justify-center rounded-md border border-black/25 bg-transparent px-5 text-sm font-medium text-black transition-[transform,background-color] hover:bg-black/5 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <div className="mt-auto flex shrink-0 flex-col gap-2 border-t border-dashed border-black/25 px-5 py-4 sm:flex-row">
                    {deal.messageId ? (
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() =>
                          run("Filed in Pulse as a founder update", () =>
                            fileMessageInPulse(deal.messageId as string),
                          )
                        }
                        className="inline-flex h-11 items-center justify-center rounded-md border border-transparent bg-transparent px-3 text-xs font-medium text-black/55 transition-[transform,background-color,color] hover:bg-black/5 hover:text-black active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 sm:order-last"
                        title="This email is a portfolio update, not a pitch. File it in Pulse; the deal stays here."
                      >
                        File in Pulse
                      </button>
                    ) : null}
                    {!inDiligence ? (
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() =>
                          run("Moved to diligence", () => moveToDiligenceAction(deal.id))
                        }
                        className="inline-flex h-11 w-full items-center justify-center rounded-md bg-black px-4 text-sm font-medium text-white transition-[transform,background-color] hover:bg-black/85 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 sm:flex-1"
                      >
                        Move to diligence
                      </button>
                    ) : null}
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={pending || deal.status === "reviewing"}
                        onClick={() =>
                          run("Marked reviewing", () => updateProfileStatus(deal.id, "reviewing"))
                        }
                        className="inline-flex h-11 flex-1 items-center justify-center rounded-md border border-black/25 bg-transparent px-4 text-sm font-medium text-black transition-[transform,background-color] hover:bg-black/5 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 sm:flex-none"
                      >
                        Mark reviewing
                      </button>
                      <button
                        type="button"
                        disabled={pending || deal.status === "passed"}
                        onClick={() =>
                          run("Pitch passed", () => updateProfileStatus(deal.id, "passed"))
                        }
                        className="inline-flex h-11 flex-1 items-center justify-center rounded-md border border-black/25 bg-transparent px-4 text-sm font-medium text-black transition-[transform,background-color] hover:bg-black/5 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 sm:flex-none"
                      >
                        Pass
                      </button>
                    </div>
                  </div>
                )}
              </>
            ) : null}
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      <DocumentViewer
        attachment={viewerAttachment}
        open={viewerAttachment !== null}
        onClose={() => setViewerAttachment(null)}
      />

      <ConfirmDialog
        open={confirmingDelete}
        onClose={() => setConfirmingDelete(false)}
        onConfirm={onDelete}
        title="Delete this deal?"
        body={`This permanently removes ${deal?.company ?? "this pitch"} and everything tied to it: the inbound message, attachments, diligence, and scores. This cannot be undone.`}
        confirmLabel="Delete deal"
        pending={pending}
        danger
      />
    </>
  );
}
