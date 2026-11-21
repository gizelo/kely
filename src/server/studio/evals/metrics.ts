import { pool } from "../../db";
import type { SlideCheck } from "../../../shared/studio";
import { normalisedEditDistance } from "../post/measure";
import { EVENT } from "./records";

export type MetricsPost = {
  id: string;
  createdAt: Date;
  chosenPosition: number | null;
  chosenText: string | null;
  finalText: string | null;
  firstReadyAt: Date | null;
  generations: number;
  regenerations: number;
  slideChecks: SlideCheck[][] | null;
};

export type ProductMetrics = {
  posts: number;
  chosenPosition: { current: Record<string, number>; allChoices: Record<string, number> };
  editDistance: { n: number; median: number | null; mean: number | null; unchanged: number };
  regeneration: { postsGenerated: number; postsRegenerated: number; share: number | null; regenerationsPerGeneration: number | null };
  timeToReady: { n: number; medianMinutes: number | null; p90Minutes: number | null };
  slides: { slides: number; withoutErrors: number; withoutWarnings: number; share: number | null };
};

function quantile(sorted: number[], q: number): number | null {
  if (!sorted.length) return null;
  const at = (sorted.length - 1) * q;
  const low = Math.floor(at);
  const high = Math.ceil(at);
  return Number((sorted[low] + (sorted[high] - sorted[low]) * (at - low)).toFixed(4));
}

const share = (part: number, whole: number) => (whole ? Number((part / whole).toFixed(4)) : null);

function tally(values: number[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const value of values) counts[String(value)] = (counts[String(value)] ?? 0) + 1;
  return counts;
}

export function summarise(posts: MetricsPost[], choicePositions: number[]): ProductMetrics {
  const edits = posts.flatMap(post => (post.chosenText !== null && post.finalText !== null ? [normalisedEditDistance(post.chosenText, post.finalText)] : [])).sort((a, b) => a - b);
  const generated = posts.filter(post => post.generations > 0);
  const minutes = posts.flatMap(post => (post.firstReadyAt ? [(post.firstReadyAt.getTime() - post.createdAt.getTime()) / 60_000] : [])).sort((a, b) => a - b);
  const slides = posts.flatMap(post => post.slideChecks ?? []);
  const withoutErrors = slides.filter(checks => !checks.some(check => check.severity === "error")).length;
  const totalGenerations = generated.reduce((sum, post) => sum + post.generations, 0);
  return {
    posts: posts.length,
    chosenPosition: { current: tally(posts.flatMap(post => (post.chosenPosition === null ? [] : [post.chosenPosition]))), allChoices: tally(choicePositions) },
    editDistance: {
      n: edits.length,
      median: quantile(edits, 0.5),
      mean: edits.length ? Number((edits.reduce((sum, value) => sum + value, 0) / edits.length).toFixed(4)) : null,
      unchanged: edits.filter(value => value === 0).length,
    },
    regeneration: {
      postsGenerated: generated.length,
      postsRegenerated: generated.filter(post => post.regenerations > 0).length,
      share: share(generated.filter(post => post.regenerations > 0).length, generated.length),
      regenerationsPerGeneration: share(generated.reduce((sum, post) => sum + post.regenerations, 0), totalGenerations),
    },
    timeToReady: { n: minutes.length, medianMinutes: quantile(minutes, 0.5), p90Minutes: quantile(minutes, 0.9) },
    slides: {
      slides: slides.length,
      withoutErrors,
      withoutWarnings: slides.filter(checks => !checks.some(check => check.severity !== "info")).length,
      share: share(withoutErrors, slides.length),
    },
  };
}

export type MetricsScope = { ownerId: string | null; includeCanned: boolean };

// Posts made by the regression runner are measurement, not product use, and are always left out.
export async function loadMetrics(scope: MetricsScope): Promise<ProductMetrics> {
  const { rows } = await pool.query<{
    id: string; created_at: Date; chosen_position: number | null; chosen_text: string | null; final_text: string | null;
    first_ready_at: Date | null; generations: string; regenerations: string; checks: SlideCheck[][] | null;
  }>(
    `SELECT p.id, p.created_at, v.position AS chosen_position, v.text AS chosen_text, p.final_text, p.slides->'checks' AS checks,
       (SELECT min(e.created_at) FROM studio_event e WHERE e.owner_id=p.owner_id AND e.post_id=p.id AND e.type='slides_rendered') AS first_ready_at,
       (SELECT count(*) FROM studio_event e WHERE e.owner_id=p.owner_id AND e.post_id=p.id AND e.type='variants_generated')::text AS generations,
       (SELECT count(*) FROM studio_event e WHERE e.owner_id=p.owner_id AND e.post_id=p.id AND e.type='variants_regenerated')::text AS regenerations
     FROM studio_post p
     LEFT JOIN studio_variant v ON v.id=p.chosen_variant_id AND v.owner_id=p.owner_id
     WHERE ($1::text IS NULL OR p.owner_id=$1) AND ($2 OR NOT p.canned)
       AND NOT EXISTS (SELECT 1 FROM studio_event e WHERE e.owner_id=p.owner_id AND e.post_id=p.id AND e.type=$3)`,
    [scope.ownerId, scope.includeCanned, EVENT.caseRun],
  );
  const ids = rows.map(row => row.id);
  const { rows: choices } = await pool.query<{ position: number }>(
    "SELECT (payload->>'position')::int AS position FROM studio_event WHERE type='variant_chosen' AND post_id = ANY($1::uuid[]) AND payload ? 'position'",
    [ids],
  );
  return summarise(rows.map(row => ({
    id: row.id, createdAt: row.created_at, chosenPosition: row.chosen_position, chosenText: row.chosen_text, finalText: row.final_text,
    firstReadyAt: row.first_ready_at, generations: Number(row.generations), regenerations: Number(row.regenerations), slideChecks: row.checks,
  })), choices.map(choice => choice.position));
}

export function metricsText(metrics: ProductMetrics): string {
  const pct = (value: number | null) => (value === null ? "—" : `${(value * 100).toFixed(0)}%`);
  const num = (value: number | null, unit = "") => (value === null ? "—" : `${value}${unit}`);
  const positions = (counts: Record<string, number>) => ["0", "1", "2"].map(position => `#${Number(position) + 1}: ${counts[position] ?? 0}`).join(", ");
  return [
    `Posts measured: ${metrics.posts}`,
    `Chosen variant position (current choice): ${positions(metrics.chosenPosition.current)}`,
    `Chosen variant position (every choice, including changes of mind): ${positions(metrics.chosenPosition.allChoices)}`,
    `Edit distance chosen variant → final text (word-level, 0 = untouched, 1 = rewritten): n=${metrics.editDistance.n}, median ${num(metrics.editDistance.median)}, mean ${num(metrics.editDistance.mean)}, untouched ${metrics.editDistance.unchanged}`,
    `Regenerations: ${metrics.regeneration.postsRegenerated} of ${metrics.regeneration.postsGenerated} generated posts asked again (${pct(metrics.regeneration.share)}); ${num(metrics.regeneration.regenerationsPerGeneration)} regenerations per generation run`,
    `Time from post creation to first ready: n=${metrics.timeToReady.n}, median ${num(metrics.timeToReady.medianMinutes, " min")}, p90 ${num(metrics.timeToReady.p90Minutes, " min")}`,
    `Slides passing the code checks (no error): ${metrics.slides.withoutErrors} of ${metrics.slides.slides} (${pct(metrics.slides.share)}); without warnings ${metrics.slides.withoutWarnings}`,
  ].join("\n");
}
