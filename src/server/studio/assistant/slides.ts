import { isPlan, type PostSlides } from "../../../shared/studio";
import { slidesView } from "../store";

/** The words on each slide, however the slides were made. */
export function slideWords(slides: PostSlides | null): string[][] {
  const view = slidesView(slides);
  if (!view) return [];
  return isPlan(view) ? view.slides.map(slide => Object.values(slide.slots).flat()) : view.texts;
}
