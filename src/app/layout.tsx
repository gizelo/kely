import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./kely.css";
import "./onboarding.css";
import "./access.css";
import "./workspace.css";

export const metadata: Metadata = {
  title: "Kely",
  description: "Kely reads your site, asks what only you know, and gives you a post with slides in your brand.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
