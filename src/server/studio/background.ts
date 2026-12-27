import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { AppError } from "../errors";
import { STEP_STAGES, type PostStatus, type ProgressStep, type StepError, type StepProgress } from "../../shared/studio";
import { setStepProgress, StaleRun, touchBrandRun, touchPostRun, updateBrand, updatePost } from "./store";

export type StudioUser = { id: string; name: string; email: string };

type StepIds = { step: string; postId?: string; brandId?: string; runId?: string; sqlState?: string; constraint?: string };

function stepError(step: StepError["step"], error: unknown): StepError {
  if (error instanceof AppError && /^[a-z][a-z_]{0,59}$/u.test(error.code)) return { step, code: error.code, message: error.message.slice(0, 500) || "This step failed." };
  return { step, code: "step_failed", message: "This step failed. Your earlier work is kept; start the step again when ready." };
}

/** Logs a failure with what is needed to find it again. Messages are truncated; never pass an error that embeds request content or a key. */
export function logFailure(label: string, ids: StepIds, error: unknown) {
  console.error(`Studio ${label} failed.`, {
    ...ids,
    name: error instanceof Error ? error.name : "UnknownError",
    code: error instanceof AppError ? error.code : undefined,
    message: error instanceof Error ? error.message.slice(0, 1000) : String(error).slice(0, 1000),
    stack: error instanceof Error && !(error instanceof AppError) ? error.stack?.split("\n").slice(0, 8).join("\n") : undefined,
  });
}

/** Keeps a running step's progress in memory and writes each change in order, so parallel drafts never write an older count over a newer one. */
class ProgressWriter {
  private queue: Promise<void> = Promise.resolve();
  constructor(private readonly write: (progress: StepProgress) => Promise<void>, private state: StepProgress) {}

  stage(stage: string, counts: Record<string, number> = {}) {
    const done = this.state.stage === stage ? this.state.done : [...new Set([...this.state.done, this.state.stage])];
    this.state = { ...this.state, stage, done, counts: { ...this.state.counts, ...counts } };
    this.flush();
  }

  count(key: string, by = 1) {
    this.state = { ...this.state, counts: { ...this.state.counts, [key]: (this.state.counts[key] ?? 0) + by } };
    this.flush();
  }

  private flush() {
    const snapshot = this.state;
    this.queue = this.queue.then(() => this.write(snapshot)).catch(error => logFailure("recording step progress", { step: snapshot.step }, error));
  }

  /** Resolves once every progress write queued so far has been made. */
  drained() {
    return this.queue;
  }
}

const running = new Set<Promise<void>>();

function track(step: Promise<void>): Promise<void> {
  running.add(step);
  void step.finally(() => running.delete(step));
  return step;
}

/** Resolves when no background step of this process is running, including steps started while it waits. */
export async function stepsIdle(): Promise<void> {
  while (running.size) await Promise.all(running);
}

type ActiveRun = { beat: () => Promise<void>; progress?: ProgressWriter };
const activeRun = new AsyncLocalStorage<ActiveRun>();

/**
 * Inside a background step: refreshes the item's `updated_at` so the interrupted sweep leaves it alone, or throws
 * StaleRun once a newer run owns the item. Outside a step it does nothing.
 */
export async function heartbeat() {
  await activeRun.getStore()?.beat();
}

/** The progress a step starts with; store it in the same update that moves the item to its running status. */
export function startProgress(step: ProgressStep, extra: Partial<Pick<StepProgress, "stage" | "done" | "counts">> = {}): StepProgress {
  return { step, startedAt: new Date().toISOString(), stage: STEP_STAGES[step][0], done: [], counts: {}, ...extra };
}

/** Inside a background step: the step has moved to `stage`. Outside a step, or without progress, it does nothing. */
export function reportStage(stage: string, counts?: Record<string, number>) {
  activeRun.getStore()?.progress?.stage(stage, counts);
}

/** Inside a background step: one more of `key` is done (a draft written, a picture made). */
export function reportCount(key: string, by = 1) {
  activeRun.getStore()?.progress?.count(key, by);
}

export const newRunId = () => randomUUID();

const RUNNING = { generate: "generating", render: "rendering" } as const satisfies Partial<Record<StepError["step"], PostStatus>>;

/**
 * Runs `work` after the request has returned. The post must already be in the step's running status with `runId`;
 * every write the work makes passes `runId`, so a run that was taken over stops instead of overwriting the newer one.
 * If `work` fails, the post moves to failed with the step recorded so the user can start it again. The returned promise
 * never rejects and settles after the step's last write; handlers do not await it (see stepsIdle).
 */
export function runPostStepInBackground(ownerId: string, postId: string, runId: string, step: keyof typeof RUNNING, work: () => Promise<void>, progress?: StepProgress): Promise<void> {
  const status = RUNNING[step];
  const ids = { step, postId, runId };
  const writer = progress ? new ProgressWriter(next => setStepProgress(ownerId, { postId }, runId, next), progress) : undefined;
  return track(activeRun.run({ beat: () => touchPostRun(ownerId, postId, runId, status), progress: writer }, async () => {
    try {
      await work();
    } catch (error) {
      if (error instanceof StaleRun) { console.info("Studio step stopped: a newer run took over.", ids); return; }
      logFailure(`post ${step}`, ids, error);
      await updatePost(ownerId, postId, { status: "failed", error: stepError(step, error), progress: null }, [status], runId)
        .catch(failure => { if (!(failure instanceof StaleRun)) logFailure("recording a post failure", ids, failure); });
    } finally {
      await writer?.drained();
    }
  }));
}

/**
 * Like runPostStepInBackground for the brand analysis. With `keep`, a brand that an earlier reading finished returns to
 * that status with the failure recorded instead of becoming failed: a confirmed one still takes new posts, and one being
 * checked can still be confirmed.
 */
export function runBrandStepInBackground(ownerId: string, brandId: string, runId: string, work: () => Promise<void>, options: { progress?: StepProgress; keep?: "ready" | "review" } = {}): Promise<void> {
  const ids = { step: "analyze", brandId, runId };
  const writer = options.progress ? new ProgressWriter(next => setStepProgress(ownerId, { brandId }, runId, next), options.progress) : undefined;
  return track(activeRun.run({ beat: () => touchBrandRun(ownerId, brandId, runId), progress: writer }, async () => {
    try {
      await work();
    } catch (error) {
      if (error instanceof StaleRun) { console.info("Studio step stopped: a newer run took over.", ids); return; }
      logFailure("brand analysis", ids, error);
      await updateBrand(ownerId, brandId, { status: options.keep ?? "failed", error: stepError("analyze", error), progress: null }, ["analyzing"], runId)
        .catch(failure => { if (!(failure instanceof StaleRun)) logFailure("recording a brand failure", ids, failure); });
    } finally {
      await writer?.drained();
    }
  }));
}

/**
 * The statuses a step may start from: `from`, plus `failed` when the recorded failure is one of `recoversFrom` (a
 * step, or later steps whose failure leaves this one's input intact). Pass the result to updatePost/updateBrand as
 * the guard so the transition stays atomic.
 */
export function startableFrom<S extends string>(current: { status: S | "failed"; error: StepError | null }, from: readonly S[], recoversFrom: StepError["step"] | readonly StepError["step"][]): (S | "failed")[] {
  const steps: readonly StepError["step"][] = typeof recoversFrom === "string" ? [recoversFrom] : recoversFrom;
  const allowed: (S | "failed")[] = [...from];
  if (current.status === "failed" && current.error && steps.includes(current.error.step)) allowed.push("failed");
  if (!allowed.includes(current.status)) throw new AppError("invalid_state", `This step is not available while the item is ${current.status.replaceAll("_", " ")}.`, 409);
  return allowed;
}

export const pause = (milliseconds: number) => new Promise(resolve => setTimeout(resolve, milliseconds));

/**
 * For a step that runs inside the request: records the failure on the post while it is still in one of `from`,
 * then rethrows so the caller sees it.
 */
export async function failPostStep<T>(ownerId: string, postId: string, step: StepError["step"], from: readonly PostStatus[], work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof AppError && ["not_found", "invalid_state", "invalid_input"].includes(error.code)) throw error;
    logFailure(`post ${step}`, { step, postId }, error);
    await updatePost(ownerId, postId, { status: "failed", error: stepError(step, error) }, from)
      .catch(failure => logFailure("recording a post failure", { step, postId }, failure));
    throw error;
  }
}
