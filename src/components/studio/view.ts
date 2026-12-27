import { brandStyle, gapsIn as sharedGaps, isAnswered, isDesign, type Angle, type Asset, type Brand, type BrandFact, type BrandView, type BrandStyle, type CritiqueSpan, type Draft, type ListedPost, type Post, type PostView, type Question, type Variant } from "../../shared/studio";

/**
 * What the screens use from a post. Pages map the server view into this shape before it reaches the browser, so the
 * pipeline's internals (angle checks, critique reasons, rejected angles) are not part of the interface's contract.
 */
export type VariantVM = Pick<Variant, "id" | "position" | "text" | "canned" | "createdAt"> & {
  angle: Pick<Angle, "idea" | "hook" | "ref_id" | "ref_quote" | "form" | "reader">;
  draft: Pick<Draft, "used_refs" | "length_note" | "set_note">;
  spans: Pick<CritiqueSpan, "id" | "text" | "replacement" | "applied">[];
};
export type AssetVM = Pick<Asset, "id" | "kind" | "url" | "meta">;
export type PostVM = Pick<Post, "id" | "brandId" | "platform" | "job" | "jobInferred" | "title" | "progress" | "idea" | "status" | "questions" | "answers" | "chosenVariantId" | "finalText" | "error" | "canned" | "withPictures" | "createdAt" | "updatedAt"> & Pick<PostView, "slides" | "slideChanges" | "changes" | "canUndo" | "trial"> & {
  variants: VariantVM[];
  assets: (AssetVM & Pick<Asset, "createdAt">)[];
};
export type PostRowVM = Pick<Post, "id" | "idea" | "title" | "platform" | "status" | "questions" | "answers" | "error" | "progress" | "createdAt" | "updatedAt"> & { cover: string | null };
export type BrandVM = Omit<BrandView, "examples"> & { exampleCount: number; voiceSample: string | null };

export function toPostVM(post: PostView): PostVM {
  return {
    changes: post.changes, canUndo: post.canUndo, trial: post.trial,
    id: post.id, brandId: post.brandId, platform: post.platform, job: post.job, jobInferred: post.jobInferred, title: post.title, progress: post.progress,
    idea: post.idea, status: post.status, questions: post.questions, answers: post.answers,
    chosenVariantId: post.chosenVariantId, finalText: post.finalText, slides: post.slides, slideChanges: post.slideChanges, error: post.error, canned: post.canned, withPictures: post.withPictures,
    createdAt: post.createdAt, updatedAt: post.updatedAt,
    variants: post.variants.map(variant => ({
      id: variant.id, position: variant.position, text: variant.text, canned: variant.canned, createdAt: variant.createdAt,
      angle: { idea: variant.angle.idea, hook: variant.angle.hook, ref_id: variant.angle.ref_id, ref_quote: variant.angle.ref_quote, form: variant.angle.form, reader: variant.angle.reader },
      draft: { used_refs: variant.draft.used_refs, length_note: variant.draft.length_note, set_note: variant.draft.set_note },
      spans: variant.spans.map(span => ({ id: span.id, text: span.text, replacement: span.replacement, applied: span.applied })),
    })),
    assets: post.assets.map(asset => ({ id: asset.id, kind: asset.kind, url: asset.url, meta: asset.meta, createdAt: asset.createdAt })),
  };
}

export const toPostRowVM = (post: ListedPost): PostRowVM => ({
  id: post.id, idea: post.idea, title: post.title, platform: post.platform, status: post.status, questions: post.questions, answers: post.answers, error: post.error,
  progress: post.progress, createdAt: post.createdAt, updatedAt: post.updatedAt, cover: post.slides?.assetIds[0] ? `/api/studio/assets/${post.slides.assetIds[0]}` : null,
});

export type BrandRef = { id: string; name: string; logoUrl: string | null };
export const brandRef = (brand: Pick<Brand, "id" | "name" | "kit">): BrandRef => ({ id: brand.id, name: brand.name, logoUrl: brand.kit?.logo.assetId ? `/api/studio/assets/${brand.kit.logo.assetId}` : null });

/** What a post screen needs from its brand. */
export type BrandForPost = BrandRef & { pictures?: AssetVM[]; facts: BrandFact[]; style: BrandStyle };
export const brandForPost = (brand: Pick<Brand, "id" | "name" | "facts" | "language" | "kit">): BrandForPost => ({ ...brandRef(brand), facts: brand.facts, style: brandStyle(brand) });

export function toBrandVM(brand: BrandView): BrandVM {
  const { examples, ...rest } = brand;
  const sample = examples.find(example => example.text.trim())?.text.trim() ?? null;
  return { ...rest, exampleCount: examples.length, voiceSample: sample ? firstSentences(sample, 220) : null };
}

/** Whether any slide shows a photo or a graphic. For a designed set only the server knows, since the markup stays there. */
export function showsPictures(slides: PostVM["slides"]): boolean {
  if (!slides) return false;
  return isDesign(slides) ? slides.pictures === true : slides.slides.some(slide => slide.image);
}

// ---------- Text ----------

export function firstSentences(text: string, max: number): string {
  const flat = text.replace(/\s+/gu, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  return end > max * 0.4 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(" ") > 0 ? cut.lastIndexOf(" ") : max).trim()}…`;
}

/** The title Kely wrote with the questions, or the idea's first clause before that. */
export const titleOf = (post: Pick<Post, "title" | "idea">) => post.title || postTitle(post.idea);

export function postTitle(idea: string): string {
  const first = idea.replace(/\s+/gu, " ").trim().split(/(?<=[.!?])\s|:\s|\s[—–]\s/u)[0] ?? idea;
  return first.length <= 64 ? first.replace(/[.:]$/u, "") : `${first.slice(0, first.lastIndexOf(" ", 62) > 20 ? first.lastIndexOf(" ", 62) : 62)}…`;
}


export type Gap = { token: string; ask: string };
export const gapsIn = (text: string): Gap[] => sharedGaps(text).map(gap => ({ token: gap.token, ask: gap.ask || "a detail only you know" }));

/** Replaces one gap with the owner's words, or drops it, and tidies the spacing it leaves behind. */
export function fillGap(text: string, token: string, value: string): string {
  const index = text.indexOf(token);
  if (index < 0) return text;
  if (!value.trim()) {
    // Drop a standalone label whose only value was the missing detail.
    const start = text.lastIndexOf("\n", index) + 1;
    const end = text.indexOf("\n", index + token.length);
    const prefix = text.slice(start, index);
    const tail = text.slice(index + token.length, end < 0 ? undefined : end);
    if (/^[^.!?\n:]*:\s*$/u.test(prefix) && /^[\s.!?]*$/u.test(tail)) {
      return (text.slice(0, start) + (end < 0 ? "" : text.slice(end + 1))).trim();
    }
  }
  const next = `${text.slice(0, index)}${value.trim()}${text.slice(index + token.length)}`;
  return next.replace(/[ \t]{2,}/gu, " ").replace(/ +([,.;:!?])/gu, "$1").replace(/\(\s*\)/gu, "").replace(/[ \t]+\n/gu, "\n");
}

export const paragraphs = (text: string) => text.split(/\n{2,}|\n(?=\S)/u).map(part => part.trim()).filter(Boolean);

// ---------- Questions ----------

/** Answered or skipped: Kely has no reason to ask it again. */
export const isSettled = (post: Pick<Post, "answers">, question: Pick<Question, "id">) => isAnswered(post, question) || post.answers.some(answer => answer.questionId === question.id && answer.skipped);
export const answerText = (post: Pick<Post, "answers">, questionId: string) => post.answers.find(answer => answer.questionId === questionId)?.answer ?? "";
/** The whole sentence the owner finished: the question's opening and the answer after it. */
export const finishedSentence = (question: Pick<Question, "opening">, answer: string) => (question.opening ? `${question.opening} ${answer}` : answer);
export const answeredCount = (post: Pick<Post, "questions" | "answers">) => post.questions.filter(question => isAnswered(post, question)).length;

// ---------- Variants ----------

export type SourceRef = { ref: string; title: string; quote: string; href?: string };

const hostPath = (url: string) => {
  try { const parsed = new URL(url); return `${parsed.hostname.replace(/^www\./u, "")}${parsed.pathname === "/" ? "" : parsed.pathname}`; } catch { return url; }
};

/** Where a reference in a draft comes from: the idea itself, one of the owner's answers or a fact quoted from the site. */
export function sourceOf(ref: string, post: Pick<Post, "idea" | "questions" | "answers">, facts: BrandFact[]): SourceRef | null {
  if (ref === "I0") return { ref, title: "Your idea", quote: post.idea };
  if (ref.startsWith("I")) {
    const questionId = `Q${ref.slice(1)}`;
    const index = post.questions.findIndex(question => question.id === questionId);
    const answer = answerText(post, questionId);
    if (index < 0 || !answer) return null;
    return { ref, title: `Your answer ${index + 1}`, quote: finishedSentence(post.questions[index], answer) };
  }
  const fact = facts.find(item => item.id === ref);
  if (!fact) return null;
  if (fact.source === "user") return { ref, title: "What you told Kely", quote: fact.claim };
  return { ref, title: `From ${hostPath(fact.url)}`, quote: fact.quote, href: fact.url };
}

/** The angle's own reference first, then every other reference the draft used, each once. */
export function sourcesOf(variant: VariantVM, post: Pick<Post, "idea" | "questions" | "answers">, facts: BrandFact[]): SourceRef[] {
  const refs = [variant.angle.ref_id, ...variant.draft.used_refs.filter(ref => ref !== variant.angle.ref_id)];
  return [...new Set(refs)].flatMap(ref => sourceOf(ref, post, facts) ?? []).slice(0, 5);
}

// ---------- Statuses ----------

export function postStatus(post: PostRowVM): string {
  switch (post.status) {
    case "draft": return "Preparing the questions";
    case "questions_ready": return post.questions.length ? `${answeredCount(post)} of ${post.questions.length} details added` : "Ready to write";
    case "generating": return "Writing the post";
    case "variants_ready": return "Ready to review";
    case "text_final": return "Finish your post";
    case "rendering": return "Drawing the slides";
    case "ready": return "Ready to download";
    case "failed": {
      const step = post.error?.step;
      return step === "questions" ? "Questions stopped, try again" : step === "generate" ? "Writing stopped, try again" : step === "render" ? "Slides stopped, try again" : "Stopped, try again";
    }
  }
}

// ---------- Sites ----------

/** "fieldnote.app/x" or "https://www.fieldnote.app" → "https://fieldnote.app/x"; null when it can't be an address. */
export function normaliseSite(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;
  const withScheme = /^https?:\/\//iu.test(raw) ? raw : `https://${raw}`;
  try {
    const url = new URL(withScheme);
    if (!/^https?:$/u.test(url.protocol) || !url.hostname.includes(".") || url.username || /\s/u.test(raw)) return null;
    return url.href.replace(/\/$/u, "");
  } catch {
    return null;
  }
}

export const siteHost = (site: string) => {
  try { return new URL(site).hostname.replace(/^www\./u, ""); } catch { return site; }
};

/** A working name until the brand check: "fieldnote.app" → "Fieldnote", "my-shop.co.uk" → "My shop". */
export function nameFromSite(site: string): string {
  const label = siteHost(site).split(".")[0] ?? "";
  const words = label.replace(/[-_]+/gu, " ").trim();
  return words ? `${words[0].toUpperCase()}${words.slice(1)}`.slice(0, 100) : "My brand";
}

export { linesToFacts, MAX_FACTS, MIN_FACTS, sentenceLines } from "../../shared/studio";

/** The stored reason for a failed step, without the catch-all sentence that only repeats what the screen already says. */
export function errorDetail(error: { code: string; message: string } | null | undefined): string {
  return !error || error.code === "step_failed" ? "" : error.message;
}
