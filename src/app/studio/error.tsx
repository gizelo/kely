"use client";

import { ProblemPage } from "@/components/studio/problem-page";
import { Button } from "@/components/studio/ui";

export default function StudioError({ reset }: { reset: () => void }) {
  return (
    <ProblemPage title="Something went wrong" text="Your work is saved. Try opening the page again.">
      <Button onClick={reset}>Try again</Button>
    </ProblemPage>
  );
}
