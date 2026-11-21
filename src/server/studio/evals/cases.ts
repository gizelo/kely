import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import {
  brandBriefSchema, brandExampleSchema, brandFactSchema, languageSchema, platformSchema, postJobSchema, questionIdSchema, questionPurposeSchema,
  type Answer, type Brand, type Question,
} from "../../../shared/studio";

export const CASES_DIR = path.resolve(process.cwd(), "src/server/studio/evals/cases");

export const evalCaseSchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/u),
  source: z.string(),
  complete: z.boolean(),
  incomplete: z.string().nullable(),
  brand: z.object({
    name: z.string().min(1).max(100),
    website: z.string().max(2000),
    language: languageSchema,
    facts: z.array(brandFactSchema).max(60),
    examples: z.array(brandExampleSchema).max(20),
    brief: brandBriefSchema.nullable(),
    constraints: z.array(z.string()),
  }).strict(),
  platform: platformSchema,
  job: postJobSchema,
  idea: z.string().min(1).max(2000),
  interview: z.array(z.object({ id: questionIdSchema, purpose: questionPurposeSchema, question: z.string().min(1), answer: z.string() }).strict()).max(6),
}).strict().superRefine((value, context) => {
  if (value.complete && (value.interview.length === 0 || !value.brand.brief)) context.addIssue({ code: "custom", message: "A complete case needs interview answers and a brief." });
  if (!value.complete && !value.incomplete) context.addIssue({ code: "custom", message: "An incomplete case must say what is missing." });
});
export type EvalCase = z.infer<typeof evalCaseSchema>;

export function loadCases(dir = CASES_DIR): EvalCase[] {
  return readdirSync(dir).filter(name => name.endsWith(".json")).sort().map(name => {
    const parsed = evalCaseSchema.safeParse(JSON.parse(readFileSync(path.join(dir, name), "utf8")));
    if (!parsed.success) throw new Error(`Eval case ${name}: ${parsed.error.issues.map(issue => `${issue.path.join(".")} ${issue.message}`).join("; ")}`);
    return parsed.data;
  });
}

/** The case's brand as the pipeline sees it, for cost estimates that run before any row exists. */
export function caseBrand(evalCase: EvalCase): Brand {
  const now = new Date(0).toISOString();
  return {
    id: "00000000-0000-4000-8000-000000000000", name: evalCase.brand.name, website: evalCase.brand.website, language: evalCase.brand.language,
    facts: evalCase.brand.facts, examples: evalCase.brand.examples, brief: evalCase.brand.brief, kit: null, status: "ready", error: null, canned: false, progress: null,
    createdAt: now, updatedAt: now,
  };
}

export function caseInterview(evalCase: EvalCase): { questions: Question[]; answers: Answer[] } {
  return {
    questions: evalCase.interview.map(item => ({ id: item.id, question: item.question, purpose: item.purpose, use: "Material for the post." })),
    answers: evalCase.interview.map(item => (item.answer.trim() ? { questionId: item.id, answer: item.answer } : { questionId: item.id, answer: "", skipped: true })),
  };
}
