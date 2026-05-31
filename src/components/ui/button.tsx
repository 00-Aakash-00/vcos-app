import { Loader2 } from "lucide-react";
import { type ButtonHTMLAttributes, forwardRef, type ReactNode } from "react";

type Variant = "primary" | "secondary" | "danger" | "ghost";

// Brand buttons: 6px radius, h-11, no shadows. Danger inverts to near-black on
// hover instead of introducing an off-palette red.
const VARIANTS: Record<Variant, string> = {
  primary: "border border-transparent bg-black text-white hover:bg-gray-800",
  secondary: "border border-black/15 bg-transparent text-black hover:bg-black/5",
  danger:
    "border border-black/40 bg-transparent text-black hover:border-transparent hover:bg-[#0a0a0a] hover:text-white",
  ghost: "border border-transparent bg-transparent text-black/70 hover:bg-black/5 hover:text-black",
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  loading?: boolean;
  fullWidth?: boolean;
  children: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = "primary",
    loading = false,
    fullWidth = false,
    className = "",
    children,
    disabled,
    ...props
  },
  ref,
) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={`inline-flex h-11 items-center justify-center gap-2 rounded-md px-5 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${VARIANTS[variant]} ${fullWidth ? "w-full" : ""} ${className}`}
      {...props}
    >
      {loading ? (
        <Loader2 size={16} strokeWidth={1.5} className="animate-spin" aria-hidden="true" />
      ) : (
        children
      )}
    </button>
  );
});
