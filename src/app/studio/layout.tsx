import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./studio.css";

export const metadata: Metadata = { title: "Kely Studio" };

export default function StudioLayout({ children }: { children: ReactNode }) {
  return <div className="studio">{children}</div>;
}
