import Image from "next/image";
import type { ReactNode } from "react";
import { Toaster } from "@/components/ui/toaster";

// Minimal centered shell for the invite-accept page (no dashboard chrome).
export default function InviteLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh w-full flex-col items-center justify-center px-6 py-12">
      <Image
        src="/images/brand/icon.png"
        alt="VCOS"
        width={40}
        height={40}
        className="mb-8 h-10 w-10 object-contain"
        priority
      />
      <div className="w-full max-w-md">{children}</div>
      <Toaster />
    </div>
  );
}
