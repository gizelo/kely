import Link from "next/link";
import type { ReactNode } from "react";
import { Bar } from "./shell";

export function ProblemPage({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <div className="k-page">
      <Bar home="/studio" />
      <main id="main" className="k-problem">
        <h1>{title}</h1>
        <p>{text}</p>
        {children}
      </main>
    </div>
  );
}

export function NotFoundScreen() {
  return (
    <ProblemPage title="This page isn’t here" text="The link may be old, or it belongs to another account.">
      <Link className="k-btn" href="/studio">Go to my posts</Link>
    </ProblemPage>
  );
}
