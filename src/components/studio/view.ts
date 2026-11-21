import { brandStyle, type Angle, type Asset, type Brand, type BrandFact, type BrandStyle, type CritiqueSpan, type Draft, type Post, type PostView, type Question, type Variant } from "../../shared/studio";

/**
 * What the screens use from a post. Pages map the server view into this shape before it reaches the browser, so the
 * pipeline's internals (angle checks, critique reasons, rejected angles) are not part of the interface's contract.
 */
export type VariantVM = Pick<Variant, "id" | "position" | "text" | "canned"> & {
  angle: Pick<Angle, "idea" | "hook" | "ref_id" | "ref_quote" | "form">;
  draft: Pick<Draft, "used_refs" | "length_note" | "set_note">;
  spans: Pick<CritiqueSpan, "id" | "text" | "replacement" | "applied">[];
};
export type AssetVM = Pick<Asset, "id" | "kind" | "url" | "meta">;
export type PostVM = Pick<Post, "id" | "brandId" | "platform" | "job" | "idea" | "status" | "questions" | "answers" | "chosenVariantId" | "finalText" | "slides" | "error" | "canned" | "withPictures" | "createdAt" | "updatedAt"> & {
  variants: VariantVM[];
  assets: AssetVM[];
};
export type PostRowVM = Pick<Post, "id" | "idea" | "platform" | "status" | "questions" | "answers" | "error" | "createdAt" | "updatedAt">;
export type BrandVM = Omit<Brand, "examples"> & { exampleCount: number; voiceSample: string | null };

export function toPostVM(post: PostView): PostVM {
  return {
    id: post.id, brandId: post.brandId, platform: post.platform, job: post.job, idea: post.idea, status: post.status, questions: post.questions, answers: post.answers,
    chosenVariantId: post.chosenVariantId, finalText: post.finalText, slides: post.slides, error: post.error, canned: post.canned, withPictures: post.withPictures,
    createdAt: post.createdAt, updatedAt: post.updatedAt,
    variants: post.variants.map(variant => ({
      id: variant.id, position: variant.position, text: variant.text, canned: variant.canned,
      angle: { idea: variant.angle.idea, hook: variant.angle.hook, ref_id: variant.angle.ref_id, ref_quote: variant.angle.ref_quote, form: variant.angle.form },
      draft: { used_refs: variant.draft.used_refs, length_note: variant.draft.length_note, set_note: variant.draft.set_note },
      spans: variant.spans.map(span => ({ id: span.id, text: span.text, replacement: span.replacement, applied: span.applied })),
    })),
    assets: post.assets.map(asset => ({ id: asset.id, kind: asset.kind, url: asset.url, meta: asset.meta })),
  };
}

export const toPostRowVM = (post: Post): PostRowVM => ({
  id: post.id, idea: post.idea, platform: post.platform, status: post.status, questions: post.questions, answers: post.answers, error: post.error, createdAt: post.createdAt, updatedAt: post.updatedAt,
});

/** What a post screen needs from its brand. */
export type BrandForPost = { id: string; name: string; facts: BrandFact[]; style: BrandStyle };
export const brandForPost = (brand: Pick<Brand, "id" | "name" | "facts" | "language" | "kit">): BrandForPost => ({ id: brand.id, name: brand.name, facts: brand.facts, style: brandStyle(brand) });

export function toBrandVM(brand: Brand): BrandVM {
  const { examples, ...rest } = brand;
  const sample = examples.find(example => example.text.trim())?.text.trim() ?? null;
  return { ...rest, exampleCount: examples.length, voiceSample: sample ? firstSentences(sample, 220) : null };
}

// ---------- Text ----------

export function firstSentences(text: string, max: number): string {
  const flat = text.replace(/\s+/gu, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  return end > max * 0.4 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(" ") > 0 ? cut.lastIndexOf(" ") : max).trim()}…`;
}

/** A short title for lists and headings: the idea's first clause. */
export function postTitle(idea: string): string {
  const first = idea.replace(/\s+/gu, " ").trim().split(/(?<=[.!?])\s|:\s|\s[—–]\s/u)[0] ?? idea;
  return first.length <= 64 ? first.replace(/[.:]$/u, "") : `${first.slice(0, first.lastIndexOf(" ", 62) > 20 ? first.lastIndexOf(" ", 62) : 62)}…`;
}

export const wordCount = (text: string) => (text.trim().match(/\S+/gu) ?? []).length;

export const NEEDS = /\[NEEDS:\s*([^\]]*)\]/gu;
export type Gap = { token: string; ask: string };
export const gapsIn = (text: string): Gap[] => [...text.matchAll(NEEDS)].map(match => ({ token: match[0], ask: match[1].trim() || "a detail only you know" }));

/** Replaces one gap with the owner's words, or drops it, and tidies the spacing it leaves behind. */
export function fillGap(text: string, token: string, value: string): string {
  const index = text.indexOf(token);
  if (index < 0) return text;
  const next = `${text.slice(0, index)}${value.trim()}${text.slice(index + token.length)}`;
  return next.replace(/[ \t]{2,}/gu, " ").replace(/ +([,.;:!?])/gu, "$1").replace(/\(\s*\)/gu, "").replace(/[ \t]+\n/gu, "\n");
}

export const paragraphs = (text: string) => text.split(/\n{2,}|\n(?=\S)/u).map(part => part.trim()).filter(Boolean);

// ---------- Questions ----------

const answerOf = (post: Pick<Post, "answers">, questionId: string) => post.answers.find(answer => answer.questionId === questionId);
export const isAnswered = (post: Pick<Post, "answers">, question: Question) => {
  const answer = answerOf(post, question.id);
  return Boolean(answer && !answer.skipped && answer.answer.trim());
};
export const answerText = (post: Pick<Post, "answers">, questionId: string) => answerOf(post, questionId)?.answer ?? "";
export const answeredCount = (post: Pick<Post, "questions" | "answers">) => post.questions.filter(question => isAnswered(post, question)).length;

// ---------- Variants ----------

const FORM_LABELS: Record<NonNullable<Angle["form"]>, string> = {
  story: "The story",
  steps: "Step by step",
  result_first: "The result first",
  problem_solution: "Problem and fix",
  detail_zoom: "One detail up close",
  opinion: "The opinion",
};
export const angleLabel = (variant: VariantVM) => (variant.angle.form ? FORM_LABELS[variant.angle.form] : `Version ${variant.position + 1}`);
export const useLabel = (variant: VariantVM) => (variant.angle.form ? `Use ${FORM_LABELS[variant.angle.form].replace(/^The /u, "the ").replace(/^(Step|Problem|One)/u, word => word.toLowerCase())}` : "Use this one");

export type SourceRef = { ref: string; title: string; quote: string; href?: string };

const hostPath = (url: string) => {
  try { const parsed = new URL(url); return `${parsed.hostname.replace(/^www\./u, "")}${parsed.pathname === "/" ? "" : parsed.pathname}`; } catch { return url; }
};

/** Where a reference in a draft comes from: one of the owner's answers or a fact quoted from the site. */
export function sourceOf(ref: string, post: Pick<Post, "questions" | "answers">, facts: BrandFact[]): SourceRef | null {
  if (ref.startsWith("I")) {
    const questionId = `Q${ref.slice(1)}`;
    const index = post.questions.findIndex(question => question.id === questionId);
    const answer = answerText(post, questionId);
    if (index < 0 || !answer) return null;
    return { ref, title: `Your answer ${index + 1}`, quote: answer };
  }
  const fact = facts.find(item => item.id === ref);
  if (!fact) return null;
  if (fact.source === "user") return { ref, title: "What you told Kely", quote: fact.claim };
  return { ref, title: `From ${hostPath(fact.url)}`, quote: fact.quote, href: fact.url };
}

/** The angle's own reference first, then every other reference the draft used, each once. */
export function sourcesOf(variant: VariantVM, post: Pick<Post, "questions" | "answers">, facts: BrandFact[]): SourceRef[] {
  const refs = [variant.angle.ref_id, ...variant.draft.used_refs.filter(ref => ref !== variant.angle.ref_id)];
  return [...new Set(refs)].flatMap(ref => sourceOf(ref, post, facts) ?? []).slice(0, 5);
}

export const factHost = hostPath;

// ---------- Statuses ----------

export type StatusTone = "pick" | "busy" | "ready" | "stopped" | "draft";

export function postStatus(post: PostRowVM): { tone: StatusTone; label: string } {
  switch (post.status) {
    case "draft": return { tone: "draft", label: "Preparing the questions" };
    case "questions_ready": return { tone: "draft", label: `Waiting for your answers · ${answeredCount(post)} of ${post.questions.length}` };
    case "generating": return { tone: "busy", label: "Writing three versions" };
    case "variants_ready": return { tone: "pick", label: "Pick one of three" };
    case "text_final": return { tone: "pick", label: "Slides not drawn yet" };
    case "rendering": return { tone: "busy", label: "Drawing the slides" };
    case "ready": return { tone: "ready", label: "Ready to download" };
    case "failed": {
      const step = post.error?.step;
      return { tone: "stopped", label: step === "questions" ? "Questions stopped · try again" : step === "generate" ? "Writing stopped · try again" : step === "render" ? "Slides stopped · try again" : "Stopped · try again" };
    }
  }
}

const DAY = 86_400_000;
export function when(iso: string, now = Date.now()): string {
  const date = new Date(iso);
  const today = new Date(now);
  const time = date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  if (date.toDateString() === today.toDateString()) return `today, ${time}`;
  if (date.toDateString() === new Date(now - DAY).toDateString()) return "yesterday";
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

// ---------- Sites ----------

/** "fieldnote.app/x" or "https://www.fieldnote.app" → "https://fieldnote.app/x"; null when it can't be an address. */
export function normaliseSite(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;
  const withScheme = /^https?:\/\//iu.test(raw) ? raw : `https://${raw}`;
  try {
    const url = new URL(withScheme);
    if (!/^https?:$/u.test(url.protocol) || !url.hostname.includes(".") || /\s/u.test(raw)) return null;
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

export const initials = (name: string, email: string) => {
  const parts = name.trim().split(/\s+/u).filter(Boolean);
  const letters = parts.length >= 2 ? `${parts[0][0]}${parts[parts.length - 1][0]}` : (parts[0] ?? email).slice(0, 2);
  return letters.toUpperCase();
};

export const MAX_FACTS = 60;

/**
 * Owner-supplied lines become facts in the owner's own words; long paragraphs are split at sentence ends. Ids take the
 * free numbers among F1–F99, so removing and adding facts never runs out of ids.
 */
export function linesToFacts(text: string, existing: BrandFact[], website: string, userFactUrl: string): BrandFact[] {
  const lines = text.split(/\n+/u).flatMap(line => (line.length <= 400 ? [line] : line.split(/(?<=[.!?])\s+/u))).map(line => line.trim().slice(0, 400)).filter(line => line.length >= 3);
  const used = new Set(existing.map(fact => fact.id));
  const free = Array.from({ length: 99 }, (_, index) => `F${index + 1}`).filter(id => !used.has(id));
  return lines.slice(0, Math.min(free.length, MAX_FACTS - existing.length)).map((claim, index) => ({ id: free[index], claim, quote: claim, url: website || userFactUrl, source: "user" as const }));
}

/** Lines that would become facts, to tell the owner when some do not fit. */
export const factLineCount = (text: string) => text.split(/\n+/u).flatMap(line => (line.length <= 400 ? [line] : line.split(/(?<=[.!?])\s+/u))).filter(line => line.trim().length >= 3).length;
