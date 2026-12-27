import { addressWords, type BrandStyle, type CritiqueSpan, type Language, type Platform } from "../../../shared/studio";

const WORDS: Record<Platform, Record<BrandStyle["length"], [number, number]>> = {
  linkedin: { short: [60, 120], medium: [120, 220], long: [220, 350] },
  instagram: { short: [30, 70], medium: [60, 140], long: [140, 250] },
};

export const lengthRange = (style: BrandStyle, platform: Platform) => WORDS[platform][style.length];
export const wordCount = (text: string) => (text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) ?? []).length;
const HASHTAGS: Record<Platform, string> = { linkedin: "two or three", instagram: "three to five" };
const FIRST_PERSON_EXAMPLES: Partial<Record<string, string>> = { de: "\"ich\", \"mich\", \"mein\"", uk: "\"я\", \"мені\", \"мій\", and verbs in the first person singular" };
const ADDRESS_RULES: Partial<Record<string, Record<NonNullable<BrandStyle["address"]>, string>>> = {
  de: { formal: "Address readers formally with Sie (Ihnen, Ihr).", informal: "Address readers informally with du, or ihr for a group." },
  uk: { formal: "Address readers with ви (вас, ваш), lower case, and verbs to match.", informal: "Address one reader informally with ти (тебе, твій), and verbs to match." },
};

/** Who the interview is with, as the prompts name them. */
export const speaker = (style: BrandStyle) => (style.person === "founder" ? "the founder" : "the person answering for the company");

/** The owner's style settings as prompt lines. Placed in the shared context, so every step of a generation sees the same rules. */
export function styleLines(style: BrandStyle, platform: Platform, language: Language, brandName: string): string[] {
  const lines = [
    "## Style set by the brand owner",
    "These settings are the brand's own choice for every post. Where the example posts do something different on these points, follow the settings; take rhythm, vocabulary, sentence length, line breaks and how posts open and close from the examples.",
  ];
  if (style.person === "company") {
    lines.push(
      `- Person: the posts speak as the company, with "we", "our" or "${brandName}". Never use the first person singular (${FIRST_PERSON_EXAMPLES[language] ?? "\"I\", \"me\", \"my\", or their equivalents and verb forms"}), except inside a quotation the material attributes to a named person.`,
      `- Interview answers are written by one person at the company, often in the first person. When a post uses them, re-voice them as the company, attributing each fact no more specifically than the answer does:`,
      `  - What the company or its team did, decided, built, saw in its work or measured becomes "we" or "${brandName}" ("I rebuilt the onboarding" becomes "we rebuilt the onboarding").`,
      "  - What the person lived privately (a friend, a family member, their own week, something that happened to them outside the company) is not the company's experience: a company has no friends or family. Keep the fact and tell it as something the team came across, or as a situation people face, never more specific than the answer. \"I watched a friend sell USDT through P2P three times in one week\" becomes \"Someone close to our team sold USDT through P2P three times in one week\" or \"Selling USDT through P2P three times in one week just to pay for groceries is a real week for some people\". It never becomes \"we saw a friend\" or \"our friend\".",
      "  - Call people customers, users, clients or patients only where the answer says they are. Never invent a customer, a name or a number to make a story fit the company voice.",
      "  - Do not name or describe the person who answered, and do not call them the founder, unless the material does.",
    );
  } else {
    lines.push(
      "- Person: the posts speak as the person who answered the interview, in the first person singular (\"I\", \"my\"). Use \"we\" only for what the team does together, and the brand name where the post refers to the company.",
    );
  }
  const words = addressWords(language);
  if (style.address && words) {
    const rule = ADDRESS_RULES[language]?.[style.address];
    lines.push(`- Form of address: ${rule ?? `Address readers ${style.address === "formal" ? "formally" : "informally"} with "${words[style.address]}", with pronouns and verbs to match.`}`);
  }
  lines.push(
    style.emoji === "none" ? "- Emoji: none at all." : "- Emoji: at most three in the whole post, only where they add meaning; never as bullet points and never more than one per line.",
    style.hashtags === "none"
      ? "- Hashtags: none."
      : `- Hashtags: ${HASHTAGS[platform]} on the last line, specific to the post's topic or the brand; no generic tags such as #business or #success.`,
    `- Length: ${WORDS[platform][style.length][0]} to ${WORDS[platform][style.length][1]} words. Reach the lower bound with concrete detail from the material; if the material honestly cannot carry it, stay shorter rather than add filler.`,
  );
  return lines;
}

// ---------- Deterministic check of the final text ----------

// Languages without an entry rely on the critic alone.
const FIRST_PERSON: Partial<Record<string, RegExp>> = {
  en: /(?<![\p{L}'’])(?:I|I['’](?:m|ve|d|ll)|[Mm]e|[Mm]y|[Mm]ine|[Mm]yself)(?![\p{L}'’])/u,
  de: /(?<!\p{L})(?:ich|mich|mir|mein|meine|meinen|meinem|meiner|meines)(?!\p{L})/iu,
  uk: /(?<!\p{L})(?:я|мене|мені|мною|мій|моя|моє|мої|мого|моєї|моєму|моїй|мою|моїм|моїх|моїми|моєю)(?!\p{L})/iu,
};
// Quoted words belong to whoever is quoted, and placeholders are notes to the owner; neither is the post's own voice.
const NOT_OWN_VOICE = /«[^»]*»|„[^“”]*[“”]|“[^”]*”|"[^"\n]*"|\[NEEDS:[^\]]*\]/gu;
// © ® ™ and arrows are Extended_Pictographic too, but they are ordinary typography in a post.
const EMOJI = /(?:[\u{1F000}-\u{1FAFF}]|[\u{2600}-\u{27BF}]|[\u{2B00}-\u{2BFF}])[\u{FE0F}\u{1F3FB}-\u{1F3FF}]*(?:\u{200D}\p{Extended_Pictographic}[\u{FE0F}]?)*/gu;
const HASHTAG = /(?<![\p{L}\p{N}&#])#(?=[\p{L}\p{N}_]*\p{L})[\p{L}\p{N}_]+/gu;

function sentences(text: string): string[] {
  return text.split("\n").flatMap(line => line.split(/(?<=[.!?…])\s+/u)).map(item => item.trim()).filter(Boolean);
}

export function firstPersonSentences(text: string, language: Language): string[] {
  const pattern = FIRST_PERSON[language];
  return pattern ? [...new Set(sentences(text).filter(sentence => pattern.test(sentence.replace(NOT_OWN_VOICE, " "))))] : [];
}

// "our friend", "we watched a friend": the company voice claiming someone's private life. A net under the prompt rule, not a parser.
const COMPANY_PRIVATE_LIFE: Partial<Record<string, RegExp>> = {
  en: /\b(?:our|we\s+\p{L}+\s+(?:a|our))\s+(?:(?:close|good|old|best)\s+)?(?:friend|wife|husband|girlfriend|boyfriend|mother|mom|mum|father|dad|sister|brother|son|daughter|cousin|neighbou?r)s?\b/iu,
  de: /(?<!\p{L})(?:unser(?:e|en|em|er)?|wir\s+\p{L}+\s+(?:eine?n?|unsere?n?))\s+(?:gute[nr]?\s+)?(?:Freund(?:in)?|Frau|Mann|Mutter|Vater|Schwester|Bruder|Sohn|Tochter|Nachbar(?:in)?)(?!\p{L})/iu,
  uk: /(?<!\p{L})наш(?:а|ого|ої|ому|ій|у|им|ою)?\s+(?:друг|подруг|дружин|чоловік|мам|матір|тат|батьк|сестр|брат|син|доньк|дочк|сусід)\p{L}{0,3}(?!\p{L})/iu,
};

export type StyleSpan = Pick<CritiqueSpan, "text" | "reason" | "replacement">;

/**
 * Spans of the text that break the brand's style. First-person sentences under `person: "company"` need a rewrite
 * (replacement null); emoji and hashtags the settings do not allow are removed outright (replacement "").
 */
export function styleViolations(text: string, style: BrandStyle, language: Language): StyleSpan[] {
  const found: StyleSpan[] = [];
  if (style.person === "company") {
    const firstPerson = firstPersonSentences(text, language);
    const privateLife = COMPANY_PRIVATE_LIFE[language];
    for (const sentence of firstPerson) found.push({ text: sentence, reason: "First person singular, but the brand speaks as the company.", replacement: null });
    for (const sentence of sentences(text)) {
      if (firstPerson.includes(sentence) || !privateLife?.test(sentence.replace(NOT_OWN_VOICE, " "))) continue;
      found.push({ text: sentence, reason: "The company voice claims someone's private life (a friend or family member); tell it as something the team came across, no more specific than the answer.", replacement: null });
    }
  }
  if (style.emoji === "none") for (const match of text.matchAll(EMOJI)) found.push({ text: match[0], reason: "Emoji, but the brand uses none.", replacement: "" });
  if (style.hashtags === "none") for (const match of text.matchAll(HASHTAG)) found.push({ text: match[0], reason: "Hashtag, but the brand uses none.", replacement: "" });
  return found;
}
