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
    if (progress?.rewriting) {
      return [{ label: `Writing this version again on the same angle in ${brandName}'s voice, checking every claim`, state: counts.written ? "done" : "now" }];
    }
    const written = counts.written ?? 0;
    const kept = counts.kept ?? 3;
    return [
      { label: mark(progress, "angles") === "done" ? `Found ${plural(counts.angles ?? 0, "angle")} in your three answers` : "Find angles in your three answers", state: mark(progress, "angles") },
      { label: mark(progress, "filter") === "done" ? `Kept ${kept} that rest on different answers` : "Keep three that rest on different answers", state: mark(progress, "filter") },
      { label: `Draft them in ${brandName}'s voice, cut stock phrases and check every claim against your answers and site${mark(progress, "drafts") === "now" ? ` · ${written} of ${kept} done` : ""}`, state: mark(progress, "drafts") },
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
    ? [{ label: "Kept the slide plan", state: "done" }]
    : [{ label: mark(progress, "plan") === "done" ? `Laid out ${plural(counts.slides ?? 0, "slide")} from your text` : "Lay out each slide from your text", state: mark(progress, "plan") }];
  if (counts.wanted) stages.push({ label: `Draw ${plural(counts.wanted, "picture")} in your colours${mark(progress, "pictures") === "now" ? ` · ${counts.made ?? 0} of ${counts.wanted} done` : ""}`, state: mark(progress, "pictures") });
  stages.push({ label: "Set the slides in your colours and type, then check them for overflow, contrast and margins", state: mark(progress, "render") });
  return stages;
}

export const startedAtOf = (progress: StepProgress | null) => (progress ? Date.parse(progress.startedAt) : null);
