import type { StepProgress } from "../../shared/studio";
import type { Stage } from "./ui";

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

function mark(progress: StepProgress | null, id: string): Stage["state"] {
  if (!progress) return "todo";
  if (progress.done.includes(id)) return "done";
  return progress.stage === id ? "now" : "todo";
}

/** The real stages of a step, worded for the owner, marked from what the step has recorded. */
export function stagesFor(step: StepProgress["step"], progress: StepProgress | null, brandName: string): Stage[] {
  const counts = progress?.counts ?? {};
  if (step === "generate") {
    return [
      { label: (counts.version ?? 1) > 1 ? "Find another way to tell it and write it" : `Choose the one thing worth saying and write it as ${brandName} would`, state: mark(progress, "write") },
      { label: "Check every claim against your answers and site, and cut stock phrases", state: mark(progress, "check") },
    ];
  }
  if (step === "analyze") {
    return [
      { label: mark(progress, "pages") === "done" ? `Opened ${plural(counts.pages ?? 0, "page")}` : "Open the home page and the pages it links to", state: mark(progress, "pages") },
      { label: "Take the colours, logo and pictures", state: mark(progress, "pictures") },
      { label: "Pick out facts I can quote, each with its page", state: mark(progress, "facts") },
      { label: mark(progress, "brief") === "now" ? `Kept ${plural(counts.facts ?? 0, "fact")}; writing down how ${brandName} sounds` : `Write down how ${brandName} sounds`, state: mark(progress, "brief") },
    ];
  }
  const stages: Stage[] = counts.reuse
    ? [{ label: "Kept the slides' design", state: "done" }]
    : [{ label: mark(progress, "plan") === "done" ? `Designed ${plural(counts.slides ?? 0, "slide")} from your text and brand` : "Design each slide from your text and brand", state: mark(progress, "plan") }];
  if (counts.wanted) stages.push({ label: `Draw ${plural(counts.wanted, "picture")} in your colours${mark(progress, "pictures") === "now" ? ` (${counts.made ?? 0} of ${counts.wanted} done)` : ""}`, state: mark(progress, "pictures") });
  else if (counts.generated) stages.push({ label: `Make ${plural(counts.generated, "picture")} in your brand's style`, state: mark(progress, "pictures") });
  stages.push({ label: counts.reuse ? "Draw the slides and check them" : "Draw the slides, look at them and fix what is wrong", state: mark(progress, "render") });
  return stages;
}

export const startedAtOf = (progress: StepProgress | null) => (progress ? Date.parse(progress.startedAt) : null);
