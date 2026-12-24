import type { Metadata } from "next";
import { Gabarito } from "next/font/google";
import type { ReactNode } from "react";
import "./kely.css";

// Gabarito has no Cyrillic, and Next's own fallback face comes in one weight, so other scripts go to the system font instead.
const gabarito = Gabarito({ subsets: ["latin", "latin-ext"], weight: "variable", display: "swap", variable: "--font-gabarito", adjustFontFallback: false });

export const metadata: Metadata = {
  title: "Kely",
  description: "Kely reads your site, asks what only you know, and gives you a post with slides in your brand.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={gabarito.variable}>
      <body>{children}</body>
    </html>
  );
}
