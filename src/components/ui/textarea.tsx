import { forwardRef, type TextareaHTMLAttributes, useId } from "react";
import { monoFont } from "@/lib/brand-styles";

interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  hint?: string;
}

// Mono uppercase label over a dashed-border textarea. Matches TextField; the
// orange focus ring comes from the global :focus-visible rule in globals.css.
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { label, hint, className = "", id, ...props },
  ref,
) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  return (
    <div className="flex flex-col gap-2">
      {label ? (
        <label
          htmlFor={fieldId}
          className="text-[10px] uppercase tracking-[0.25em] text-black/45"
          style={monoFont}
        >
          {label}
        </label>
      ) : null}
      <textarea
        ref={ref}
        id={fieldId}
        className={`w-full resize-y border border-dashed border-black/25 bg-transparent px-3 py-2.5 text-sm leading-relaxed text-black outline-none transition-colors placeholder:text-black/35 focus:border-black/40 disabled:opacity-50 ${className}`}
        {...props}
      />
      {hint ? <p className="text-xs leading-snug text-black/45">{hint}</p> : null}
    </div>
  );
});
