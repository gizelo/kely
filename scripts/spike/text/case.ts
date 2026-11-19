import { existsSync, readFileSync } from "node:fs";
import { basename, resolve } from "node:path";

export const LANGUAGES = { en: "English", de: "German", ru: "Russian" } as const;
export type Language = keyof typeof LANGUAGES;
export const PLATFORMS = { linkedin: "LinkedIn", instagram: "Instagram" } as const;
export type Platform = keyof typeof PLATFORMS;
export const JOBS = ["launch", "case", "hiring", "sales", "expertise", "update"] as const;
export type Job = (typeof JOBS)[number];

export type Fact = { id: string; claim: string; url: string; quote: string };
export type ExamplePost = { text: string; url: string };
export type InterviewItem = { question: string; answer: string };

export type SpikeCase = {
  slug: string;
  brand: string;
  website: string;
  platform: Platform;
  language: Language;
  job: Job;
  idea: string;
  constraints: string[];
  facts: Fact[];
  examples: ExamplePost[];
  interview: InterviewItem[];
};

export const CASES_DIR = resolve(process.cwd(), "scripts/spike/cases");

function fail(path: string, message: string): never {
  throw new Error(`Case file ${path}: ${message}`);
}

function text(value: unknown, path: string, field: string, allowEmpty = false): string {
  if (typeof value !== "string" || (!allowEmpty && value.trim() === "")) fail(path, `${field} must be a${allowEmpty ? "" : " non-empty"} string`);
  return value;
}

function list(value: unknown, path: string, field: string): unknown[] {
  if (!Array.isArray(value)) fail(path, `${field} must be an array`);
  return value;
}

export function caseFilePath(nameOrPath: string): string {
  if (nameOrPath.endsWith(".json")) return resolve(process.cwd(), nameOrPath);
  return resolve(CASES_DIR, `${nameOrPath}.json`);
}

export function loadCase(nameOrPath: string): SpikeCase {
  const path = caseFilePath(nameOrPath);
  if (!existsSync(path)) fail(path, "not found");
  const raw = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
  const platform = text(raw.platform, path, "platform");
  if (!Object.hasOwn(PLATFORMS, platform)) fail(path, `platform must be one of ${Object.keys(PLATFORMS).join(", ")}`);
  const language = text(raw.language, path, "language");
  if (!Object.hasOwn(LANGUAGES, language)) fail(path, `language must be one of ${Object.keys(LANGUAGES).join(", ")}`);
  const job = text(raw.job, path, "job");
  if (!(JOBS as readonly string[]).includes(job)) fail(path, `job must be one of ${JOBS.join(", ")}`);
  const facts = list(raw.facts, path, "facts").map((item, index) => {
    const fact = item as Record<string, unknown>;
    return {
      id: `F${index + 1}`,
      claim: text(fact.claim, path, `facts[${index}].claim`),
      url: text(fact.url, path, `facts[${index}].url`),
      quote: text(fact.quote, path, `facts[${index}].quote`),
    };
  });
  const examples = list(raw.examples, path, "examples").map((item, index) => {
    const example = item as Record<string, unknown>;
    return { text: text(example.text, path, `examples[${index}].text`), url: text(example.url, path, `examples[${index}].url`) };
  });
  const interview = list(raw.interview, path, "interview").map((item, index) => {
    const pair = item as Record<string, unknown>;
    return { question: text(pair.question, path, `interview[${index}].question`), answer: text(pair.answer, path, `interview[${index}].answer`, true) };
  });
  const constraints = raw.constraints === undefined ? [] : list(raw.constraints, path, "constraints").map((item, index) => text(item, path, `constraints[${index}]`));
  return {
    slug: basename(path, ".json"),
    brand: text(raw.brand, path, "brand"),
    website: text(raw.website, path, "website"),
    platform: platform as Platform,
    language: language as Language,
    job: job as Job,
    idea: text(raw.idea, path, "idea"),
    constraints,
    facts,
    examples,
    interview,
  };
}

export function answeredInterview(spikeCase: SpikeCase): InterviewItem[] {
  return spikeCase.interview.filter((item) => item.answer.trim() !== "");
}
