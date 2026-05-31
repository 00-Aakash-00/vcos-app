import type { ReactNode } from "react";

interface SettingCardProps {
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
}

// Framed settings card: dashed border, sharp corners, body + optional footer
// bar (right-aligned actions, like Stripe/Vercel settings).
export function SettingCard({ title, description, children, footer }: SettingCardProps) {
  return (
    <section className="border border-dashed border-black/25 bg-background">
      <div className="p-6">
        <h2 className="text-lg font-medium tracking-tight text-black">{title}</h2>
        {description ? (
          <p className="mt-1 text-sm leading-snug text-black/55">{description}</p>
        ) : null}
        <div className="mt-5">{children}</div>
      </div>
      {footer ? (
        <div className="flex items-center justify-end gap-3 border-black/25 border-t border-dashed bg-black/[0.015] px-6 py-3.5">
          {footer}
        </div>
      ) : null}
    </section>
  );
}
