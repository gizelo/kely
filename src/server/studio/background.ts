import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { AppError } from "../errors";
import type { PostStatus, StepError } from "../../shared/studio";
import { StaleRun, touchBrandRun, touchPostRun, updateBrand, updatePost } from "./store";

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

const activeRun = new AsyncLocalStorage<() => Promise<void>>();

/**
 * Inside a background step: refreshes the item's `updated_at` so the interrupted sweep leaves it alone, or throws
 * StaleRun once a newer run owns the item. Outside a step it does nothing.
 */
export async function heartbeat() {
  await activeRun.getStore()?.();
}

export const newRunId = () => randomUUID();

const RUNNING = { generate: "generating", render: "rendering" } as const satisfies Partial<Record<StepError["step"], PostStatus>>;

/**
 * Runs `work` after the request has returned. The post must already be in the step's running status with `runId`;
 * every write the work makes passes `runId`, so a run that was taken over stops instead of overwriting the newer one.
 * If `work` fails, the post moves to failed with the step recorded so the user can start it again. The returned promise
 * never rejects; handlers do not await it.
 */
export function runPostStepInBackground(ownerId: string, postId: string, runId: string, step: keyof typeof RUNNING, work: () => Promise<void>): Promise<void> {
  const status = RUNNING[step];
  const ids = { step, postId, runId };
  return activeRun.run(() => touchPostRun(ownerId, postId, runId, status), async () => {
    try {
      await work();
    } catch (error) {
      if (error instanceof StaleRun) { console.info("Studio step stopped: a newer run took over.", ids); return; }
      logFailure(`post ${step}`, ids, error);
      await updatePost(ownerId, postId, { status: "failed", error: stepError(step, error) }, [status], runId)
        .catch(failure => { if (!(failure instanceof StaleRun)) logFailure("recording a post failure", ids, failure); });
    }
  });
}

export function runBrandStepInBackground(ownerId: string, brandId: string, runId: string, work: () => Promise<void>): Promise<void> {
  const ids = { step: "analyze", brandId, runId };
  return activeRun.run(() => touchBrandRun(ownerId, brandId, runId), async () => {
    try {
      await work();
    } catch (error) {
      if (error instanceof StaleRun) { console.info("Studio step stopped: a newer run took over.", ids); return; }
      logFailure("brand analysis", ids, error);
      await updateBrand(ownerId, brandId, { status: "failed", error: stepError("analyze", error) }, ["analyzing"], runId)
        .catch(failure => { if (!(failure instanceof StaleRun)) logFailure("recording a brand failure", ids, failure); });
    }
  });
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
