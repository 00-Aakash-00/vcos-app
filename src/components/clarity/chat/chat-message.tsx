"use client";

import { ExternalLink, FileText } from "lucide-react";
import { Markdown } from "@/components/clarity/investment/markdown";
import { monoFont } from "@/lib/brand-styles";
import type { ChatCitation, ChatMessageView } from "@/lib/clarity/chat/schemas";
import { timeAgo } from "./format";

// One source chip under an answer. Web sources open; everything else is a
// labeled provenance pill (deep-linking into tabs is deliberately out of scope).
function SourceChip({ citation }: { citation: ChatCitation }) {
  const cls =
    "inline-flex h-5 max-w-[260px] items-center gap-1 truncate rounded-full border border-black/15 px-2 text-[10px] text-black/50";
  if (citation.kind === "web" && citation.ref) {
    return (
      <a
        href={citation.ref}
        target="_blank"
        rel="noopener noreferrer"
        className={`${cls} transition-colors hover:border-black/30 hover:text-black`}
        style={monoFont}
      >
        <ExternalLink size={10} strokeWidth={1.5} aria-hidden="true" />
        <span className="truncate">{citation.label}</span>
      </a>
    );
  }
  return (
    <span className={cls} style={monoFont} title={citation.label}>
      <FileText size={10} strokeWidth={1.5} aria-hidden="true" />
      <span className="truncate">{citation.label}</span>
    </span>
  );
}

// Editorial exchange entry: mono eyebrow (YOU / CLARITY), full-width content,
// dashed divider. No chat-app bubbles.
export function ChatMessage({ message }: { message: ChatMessageView }) {
  const isUser = message.role === "user";
  return (
    <div className="border-black/15 border-b border-dashed py-5 last:border-b-0">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <span className="text-[10px] text-black/45 uppercase tracking-[0.25em]" style={monoFont}>
          {isUser ? "You" : "Clarity"}
        </span>
        <span className="text-[10px] text-black/35 tabular-nums" style={monoFont}>
          {timeAgo(message.createdAt)}
        </span>
      </div>
      {isUser ? (
        <p className="whitespace-pre-wrap text-[15px] text-black leading-snug">{message.content}</p>
      ) : (
        <Markdown>{message.content ?? ""}</Markdown>
      )}
      {!isUser && message.citations.length > 0 ? (
        <div className="mt-3">
          <p
            className="mb-1.5 text-[9px] text-black/40 uppercase tracking-[0.25em]"
            style={monoFont}
          >
            Sources
          </p>
          <div className="flex flex-wrap gap-1.5">
            {message.citations.map((c) => (
              <SourceChip key={`${c.kind}:${c.ref ?? c.label}`} citation={c} />
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

// The just-sent question, rendered instantly while the server confirms it.
export function OptimisticUserMessage({ content, failed }: { content: string; failed: boolean }) {
  return (
    <div className="border-black/15 border-b border-dashed py-5 last:border-b-0">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <span className="text-[10px] text-black/45 uppercase tracking-[0.25em]" style={monoFont}>
          You
        </span>
        <span className="text-[10px] text-black/35 uppercase tracking-[0.15em]" style={monoFont}>
          {failed ? "failed" : "sending"}
        </span>
      </div>
      <p className="whitespace-pre-wrap text-[15px] text-black leading-snug">{content}</p>
    </div>
  );
}
