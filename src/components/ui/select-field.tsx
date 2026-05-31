import { ChevronDown } from "lucide-react";
import { forwardRef, type SelectHTMLAttributes, useId } from "react";
import { monoFont } from "@/lib/brand-styles";

interface SelectFieldProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  options: { value: string; label: string }[];
}

// Styled native <select> (accessible, no extra deps). Optional mono label.
export const SelectField = forwardRef<HTMLSelectElement, SelectFieldProps>(function SelectField(
  { label, options, className = "", id, ...props },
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
      <div className="relative">
        <select
          ref={ref}
          id={fieldId}
          className={`h-11 w-full appearance-none border border-dashed border-black/25 bg-transparent pr-9 pl-3 text-sm text-black outline-none transition-colors focus:border-black/40 disabled:opacity-50 ${className}`}
          {...props}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <ChevronDown
          size={14}
          strokeWidth={1.5}
          aria-hidden="true"
          className="-translate-y-1/2 pointer-events-none absolute top-1/2 right-3 text-black/40"
        />
      </div>
    </div>
  );
});
