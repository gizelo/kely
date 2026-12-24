import type { Metadata } from "next";
import { Gabarito } from "next/font/google";
import type { ReactNode } from "react";
import "./kely.css";

const gabarito = Gabarito({ subsets: ["latin", "latin-ext"], weight: "variable", display: "swap", variable: "--font-gabarito" });

export const metadata: Metadata = {
  title: "Kely",
  description: "Kely reads your site, asks you to finish three sentences, and gives you a post with slides in your brand.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={gabarito.variable}>
      <body>{children}</body>
    </html>
  );
}
