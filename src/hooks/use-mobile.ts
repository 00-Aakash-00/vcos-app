"use client";

import { useEffect, useState } from "react";

// SSR-safe media-query hook. Returns false on the server and first client paint,
// then corrects to the real value after mount (and updates on viewport changes).
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(false);

  useEffect(() => {
    const mql = window.matchMedia(query);
    const onChange = () => setMatches(mql.matches);
    onChange();
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, [query]);

  return matches;
}

/** True on phone-sized viewports (< 768px). */
export function useIsMobile(): boolean {
  return useMediaQuery("(max-width: 767px)");
}

/** True below the desktop sidebar breakpoint (< 1024px). */
export function useIsBelowDesktop(): boolean {
  return useMediaQuery("(max-width: 1023px)");
}
