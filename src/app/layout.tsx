import type { Metadata } from "next";
import { Alegreya, Alegreya_Sans } from "next/font/google";
import type { ReactNode } from "react";
import "./kely.css";

const serif = Alegreya({ subsets: ["latin", "cyrillic"], style: ["normal", "italic"], weight: "variable", display: "swap", variable: "--font-alegreya" });
const sans = Alegreya_Sans({ subsets: ["latin", "cyrillic"], style: ["normal", "italic"], weight: ["400", "500", "700", "800"], display: "swap", variable: "--font-alegreya-sans" });

export const metadata: Metadata = {
  title: "Kely",
  description: "Kely reads your site, asks you three questions about what really happened, and hands back three different posts with slides set in your brand.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${serif.variable} ${sans.variable}`}>
      <body>{children}</body>
    </html>
  );
}
