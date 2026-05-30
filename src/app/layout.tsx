import type { Metadata } from "next";
import { geist, geistMono, inter, playfairDisplay } from "./fonts";
import "./globals.css";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://app.vcosai.com";
const siteTitle = "VCOS";
const siteDescription = "The operating system for AI-first venture capital.";
const ogImageUrl = "/images/brand/og-image.png";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: siteTitle,
    template: "%s · VCOS",
  },
  description: siteDescription,
  applicationName: "VCOS",
  openGraph: {
    title: siteTitle,
    description: siteDescription,
    url: "/",
    images: [ogImageUrl],
    type: "website",
    siteName: "VCOS",
  },
  twitter: {
    card: "summary_large_image",
    title: siteTitle,
    description: siteDescription,
    images: [ogImageUrl],
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${geist.variable} ${geistMono.variable} ${playfairDisplay.variable} ${inter.variable} h-full`}
    >
      <body className="font-sans antialiased min-h-full flex flex-col">{children}</body>
    </html>
  );
}
