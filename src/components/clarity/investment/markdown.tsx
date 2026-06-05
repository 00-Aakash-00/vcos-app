"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { monoFont } from "@/lib/brand-styles";
import { sanitizeModelText } from "@/lib/clarity/text";

// Renders the agents' Markdown analysis/memo to the VCOS brand: editorial type,
// dashed-bordered tables, mono numerals, ink. Links open in a new tab. Every model
// surface goes through here, so it is also the render-time guard that scrubs any
// leaked tool-call / transcript artifact (defends data stored before the fix).
export function Markdown({ children }: { children: string }) {
  const clean = sanitizeModelText(children);
  return (
    <div className="text-sm leading-relaxed text-black/75">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: ({ children }) => (
            <h3 className="mt-5 mb-2 font-medium text-base text-black tracking-tight">
              {children}
            </h3>
          ),
          h2: ({ children }) => (
            <h4
              className="mt-5 mb-2 text-[10px] text-black/45 uppercase tracking-[0.25em]"
              style={monoFont}
            >
              {children}
            </h4>
          ),
          h3: ({ children }) => (
            <h5 className="mt-4 mb-1.5 font-medium text-black text-sm">{children}</h5>
          ),
          p: ({ children }) => <p className="mb-3">{children}</p>,
          ul: ({ children }) => (
            <ul className="mb-3 ml-4 flex list-disc flex-col gap-1">{children}</ul>
          ),
          ol: ({ children }) => (
            <ol className="mb-3 ml-4 flex list-decimal flex-col gap-1">{children}</ol>
          ),
          li: ({ children }) => <li className="pl-1">{children}</li>,
          strong: ({ children }) => (
            <strong className="font-semibold text-black">{children}</strong>
          ),
          em: ({ children }) => <em className="italic">{children}</em>,
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="text-black underline decoration-black/30 underline-offset-2 transition-colors hover:decoration-black"
            >
              {children}
            </a>
          ),
          code: ({ children }) => (
            <code
              className="rounded bg-black/[0.05] px-1 py-0.5 text-[0.85em] text-black"
              style={monoFont}
            >
              {children}
            </code>
          ),
          blockquote: ({ children }) => (
            <blockquote className="my-3 border-black/15 border-l-2 pl-3 text-black/60">
              {children}
            </blockquote>
          ),
          hr: () => <hr className="my-4 border-black/15 border-dashed" />,
          table: ({ children }) => (
            <div className="my-3 overflow-x-auto">
              <table className="w-full border-collapse border border-black/25 border-dashed text-sm">
                {children}
              </table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="border-black/25 border-b border-dashed bg-black/[0.02]">
              {children}
            </thead>
          ),
          th: ({ children }) => (
            <th
              className="border-black/15 border-r border-dashed px-3 py-2 text-left text-[10px] text-black/45 uppercase tracking-[0.15em] last:border-r-0"
              style={monoFont}
            >
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="border-black/10 border-t border-r border-dashed px-3 py-2 tabular-nums last:border-r-0">
              {children}
            </td>
          ),
        }}
      >
        {clean}
      </ReactMarkdown>
    </div>
  );
}
