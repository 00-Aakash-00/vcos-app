import localFont from "next/font/local";

export const geist = localFont({
  src: "../../public/fonts/geist/caa3a2e1cccd8315-s.p.16t1db8_9y2o~.woff2",
  variable: "--font-geist",
  weight: "100 900",
  style: "normal",
  display: "swap",
  adjustFontFallback: "Arial",
  preload: true,
  declarations: [
    { prop: "ascent-override", value: "95.94%" },
    { prop: "descent-override", value: "28.16%" },
    { prop: "line-gap-override", value: "0%" },
    { prop: "size-adjust", value: "104.76%" },
  ],
});

export const geistMono = localFont({
  src: "../../public/fonts/geist-mono/797e433ab948586e-s.p.0.q-h669a_dqa.woff2",
  variable: "--font-geist-mono",
  weight: "100 900",
  style: "normal",
  display: "swap",
  adjustFontFallback: "Arial",
  preload: false,
  declarations: [
    { prop: "ascent-override", value: "74.67%" },
    { prop: "descent-override", value: "21.92%" },
    { prop: "line-gap-override", value: "0%" },
    { prop: "size-adjust", value: "134.59%" },
  ],
});

export const inter = localFont({
  src: "../../public/fonts/inter/83afe278b6a6bb3c-s.p.0q-301v4kxxnr.woff2",
  variable: "--font-inter",
  weight: "100 900",
  style: "normal",
  display: "swap",
  adjustFontFallback: "Arial",
  preload: true,
  declarations: [
    { prop: "ascent-override", value: "90.44%" },
    { prop: "descent-override", value: "22.52%" },
    { prop: "line-gap-override", value: "0%" },
    { prop: "size-adjust", value: "107.12%" },
  ],
});

export const playfairDisplay = localFont({
  src: "../../public/fonts/playfair-display/70e3db2de7f94926-s.p.0~0iy9faq3424.woff2",
  variable: "--font-playfair",
  weight: "400 900",
  style: "italic",
  display: "swap",
  adjustFontFallback: "Times New Roman",
  preload: true,
  declarations: [
    { prop: "ascent-override", value: "97.25%" },
    { prop: "descent-override", value: "22.56%" },
    { prop: "line-gap-override", value: "0%" },
    { prop: "size-adjust", value: "111.26%" },
  ],
});
