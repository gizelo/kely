import type { ReactNode } from "react";
import "../globals.css";

/** September pages keep their own stylesheet; the root layout carries only Kely Saffron. */
export default function SeptemberLayout({ children }: { children: ReactNode }) {
  return children;
}
