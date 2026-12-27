const slide = /\bslides?\b|слайд[аеуыіихів]*/giu;
const multiple = /\bslides\b|(?:all|every|each) slide|всех? слайд|кажд\S* слайд|слайд(?:ы|ах|ів|и)|(?:slide|слайд[аеу]?)\s*#?\s*\d+\s*(?:and|и|,|[-–])\s*\d+/iu;
const words = ["first|перв", "second|втор", "third|трет", "fourth|четв", "fifth|пят", "sixth|шест"];

/** Preserve explicit multi-slide requests and use the visible slide for implicit changes. */
export function revisionScope(text: string, target: string, count: number) {
  if (multiple.test(text) || (text.match(slide)?.length ?? 0) > 1) return { index: null, request: text };
  const number = /(?:\bslide|слайд[аеу]?)\s*#?\s*(\d+)|(\d+)(?:st|nd|rd|th|[- ]?й|[- ]?ом)?\s*(?:slide|слайд)/iu.exec(text);
  const ordinal = words.findIndex(word => new RegExp(`(?:${word})[^ ]* (?:slide|слайд)`, "iu").test(text));
  const index = number ? Number(number[1] ?? number[2]) - 1 : ordinal >= 0 ? ordinal
    : /last slide|последн\S* слайд/iu.test(text) ? count - 1 : target === "all" ? null : Number(target);
  if (index !== null && (index < 0 || index >= count)) return null;
  const where = index === null ? "On every slide" : `On slide ${index + 1} only`;
  return { index, request: `${where}: ${text}` };
}

/** Do not spend a change on the wrong surface when the owner could mean either. */
export function revisionTarget(text: string): "caption" | "slides" | "ask" {
  const visual = /\b(slides?|photos?|images?|pictures?|headlines?|titles?|fonts?|colou?rs?|background|layout|cover|design)\b|слайд|заголов|фото|картин|изображ|шрифт|дизайн|світлин|зображен|portada|diapositiva|imagen|foto\b/iu.test(text);
  const caption = /\b(captions?|post (?:text|copy)|hashtags?|copywriting|pie de foto|descripción)\b|подпис[ьи]|описан|текст(?:е|а)? (?:для )?(?:поста|посту|дописа|допису)|підпис|опис допис|хештег|хэштег/iu.test(text);
  if (caption && !visual) return "caption";
  if (caption || !visual && /\b(?:shorten|shorter|longer|rewrite|rephrase|translate|tone|more personal|more direct|the text|text)\b|сократ|короче|покороче|длиннее|перепиш|перевед|текст|коротш|más corto/iu.test(text)) return "ask";
  return "slides";
}
