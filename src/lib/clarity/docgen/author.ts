// Authors VC documents as clean Markdown at high reasoning effort. The DD report /
// investment context + the user's notes drive it; iteration revises the prior draft
// while preserving its structure. Stored as Markdown (content) and rendered to docx
// in E2B (render.ts).

import { generateDeepText } from "@/lib/ai/sdk";
import { cleanDashes, sanitizeModelText } from "@/lib/clarity/text";

export type DocKind = "memo" | "mou" | "loi" | "term_sheet";

interface DocSpec {
  title: string;
  system: string;
  structure: string;
}

const DOC_SPECS: Record<DocKind, DocSpec> = {
  memo: {
    title: "Investment Memo",
    system:
      "You are a venture-capital partner writing a formal Investment Committee memo. Use precise VC vocabulary (thesis, TAM/SAM/SOM, ARR/NRR/GRR, CAC/LTV, pre and post-money valuation, ownership, option pool, pro-rata, MOIC/IRR, liquidation preference). Be specific and decisive, grounded strictly in the provided diligence; do not invent facts. Write in plain, active voice. Never use em dashes.",
    structure:
      "Use these sections as ## headings: Summary and Recommendation; Company and Thesis; Market and Timing; Product and Technology; Traction and Metrics; Team; Competition and Moat; Business Model and Unit Economics; Deal Terms; Returns Analysis; Risks and Mitigants; Recommendation and Next Steps.",
  },
  mou: {
    title: "Memorandum of Understanding",
    system:
      "You are venture-investor's counsel drafting a NON-BINDING Memorandum of Understanding for a proposed investment. Use correct deal vocabulary (instrument: SAFE, convertible note, or priced equity; valuation cap; discount; pre and post-money; ownership; pro-rata; no-shop/exclusivity; confidentiality; conditions precedent including due diligence; governing law). Make explicit that it is non-binding except the specified sections (exclusivity and confidentiality). Write in plain, active voice. Never use em dashes.",
    structure:
      "Use these sections as ## headings: Parties; Background; Proposed Investment (amount, instrument, valuation, ownership); Key Terms; Conditions Precedent; Exclusivity and No-Shop; Confidentiality; Non-Binding Effect; Term and Expiration; Governing Law; Signatures (with a signature block for each party).",
  },
  term_sheet: {
    title: "Term Sheet",
    system:
      "You are venture-investor's counsel drafting a NON-BINDING term sheet for a priced equity financing. The deal terms are FIXED and provided as a clause table: transcribe every provided value exactly; do not change, add, or omit any term. Use correct deal vocabulary. Make explicit that the term sheet is non-binding except the exclusivity and expenses sections. Write in plain, active voice. Never use em dashes.",
    structure:
      "Use these sections as ## headings: Offering Terms (investor, amount, valuation, security); Charter Provisions (dividends, liquidation preference, participation, anti-dilution, redemption); Capitalization (option pool and timing); Governance (board composition, protective provisions, drag-along); Founder Matters (vesting, acceleration, co-sale); Investor Rights (pro-rata, registration rights, information rights); Other Matters (exclusivity/no-shop, expenses, conditions to closing). Include a Markdown table summarizing the key economic terms, and end with: This term sheet is a DRAFT, non-binding except as stated, prepared for negotiation purposes.",
  },
  loi: {
    title: "Letter of Intent",
    system:
      "You are venture-investor's counsel drafting a NON-BINDING Letter of Intent for a proposed investment. Use correct deal vocabulary (instrument; valuation cap and discount or pre and post-money; ownership; pro-rata; exclusivity; confidentiality; conditions precedent including due diligence; governing law). Make explicit that it is non-binding except the specified sections. Write in plain, active voice. Never use em dashes.",
    structure:
      "Format as a letter: date, addressee, and a salutation, then numbered terms covering the proposed investment (amount, instrument, valuation, ownership), key terms, conditions precedent, exclusivity, confidentiality, the non-binding statement, expiration, and governing law, then a closing and signature blocks.",
  },
};

export function docTitle(kind: DocKind): string {
  return DOC_SPECS[kind].title;
}

export async function authorDocument(opts: {
  kind: DocKind;
  context: string;
  notes: string;
  prior?: string;
  feedback?: string;
}): Promise<string> {
  const spec = DOC_SPECS[opts.kind];
  const base = `INVESTMENT CONTEXT\n${opts.context}\n\nUSER NOTES AND TERMS\n${opts.notes.trim() || "(none provided)"}`;

  const prompt =
    opts.prior && opts.feedback
      ? `${base}\n\nThe current draft is below. Revise it per the feedback, PRESERVING the overall structure and section headings; change only what the feedback asks for.\n\nFEEDBACK\n${opts.feedback}\n\nCURRENT DRAFT\n${opts.prior}\n\nReturn the full revised document in clean Markdown.`
      : `${base}\n\nWrite a complete, professional ${spec.title} in clean Markdown. Start with a level-1 title. ${spec.structure}\nBe thorough and specific. Where a required figure is unknown, write a clear placeholder like [to be confirmed]. Use **bold** for key terms and figures, and a Markdown table for any term sheet. Never use em dashes.`;

  const { text } = await generateDeepText({
    system: spec.system,
    prompt,
    maxOutputTokens: 32_000,
  });
  return sanitizeModelText(
    cleanDashes(text || `# ${spec.title}\n\nGeneration failed. Please try again.`),
  );
}
