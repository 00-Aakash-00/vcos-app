import { forwardRef, type InputHTMLAttributes, useId } from "react";
import { monoFont } from "@/lib/brand-styles";

interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: string;
}

// Mono uppercase label over a dashed-border input. The orange focus ring comes
// from the global :focus-visible rule in globals.css (the one transient accent).
export const TextField = forwardRef<HTMLInputElement, TextFieldProps>(function TextField(
  { label, hint, className = "", id, ...props },
  ref,
) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  return (
    <div className="flex flex-col gap-2">
      <label
        htmlFor={fieldId}
        className="text-[10px] uppercase tracking-[0.25em] text-black/45"
        style={monoFont}
      >
        {label}
      </label>
      <input
        ref={ref}
        id={fieldId}
        className={`h-11 w-full border border-dashed border-black/25 bg-transparent px-3 text-sm text-black outline-none transition-colors placeholder:text-black/35 focus:border-black/40 disabled:opacity-50 ${className}`}
        {...props}
      />
      {hint ? <p className="text-xs leading-snug text-black/45">{hint}</p> : null}
    </div>
  );
});
