"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

// While Pulse is still reading an update (received -> parsing -> parsed ->
// extracting), refresh the server data every 5s. Renders nothing and stops
// by itself the moment `active` goes false.
export function PulsePoller({ active }: { active: boolean }) {
  const router = useRouter();

  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => router.refresh(), 5_000);
    return () => clearInterval(id);
  }, [active, router]);

  return null;
}
