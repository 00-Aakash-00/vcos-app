import type { CSSProperties } from "react";

export const monoFont: CSSProperties = { fontFamily: "var(--font-mono)" };

export const serifFont: CSSProperties = { fontFamily: "var(--font-serif)" };

export const gradientAccentStyle: CSSProperties = {
  "--bg-size": "300%",
  backgroundSize: "300% 100%",
} as CSSProperties;

export const gradientSerifAccentStyle: CSSProperties = {
  "--bg-size": "300%",
  backgroundSize: "300% 100%",
  fontFamily: "var(--font-serif)",
} as CSSProperties;

export const gradientTextClassName =
  "animate-gradient bg-gradient-to-r from-[#ffaa40] via-[#9c40ff] to-[#ffaa40] bg-clip-text text-transparent";
