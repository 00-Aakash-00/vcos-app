import { AlertCircle } from "lucide-react";

// Inline form error: dashed frame, no color fill. Used by auth + settings forms.
export function FormError({ children }: { children: string }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-2 border border-dashed border-black/25 bg-black/[0.02] px-3 py-2.5 text-xs leading-snug text-black/70"
    >
      <AlertCircle
        size={14}
        strokeWidth={1.5}
        className="mt-0.5 shrink-0 text-black/40"
        aria-hidden="true"
      />
      <span>{children}</span>
    </div>
  );
}
