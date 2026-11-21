import { AppError } from "../errors";
import type { StepError } from "../../shared/studio";
import { updateBrand, updatePost } from "./store";

export type StudioUser = { id: string; name: string; email: string };

function stepError(step: StepError["step"], error: unknown): StepError {
  if (error instanceof AppError && /^[a-z][a-z_]{0,59}$/u.test(error.code)) return { step, code: error.code, message: error.message.slice(0, 500) || "This step failed." };
  return { step, code: "step_failed", message: "This step failed. Your earlier work is kept; start the step again when ready." };
}

function report(label: string, error: unknown) {
  console.error(`Studio ${label} failed; no request bodies or credentials are logged.`, { name: error instanceof Error ? error.name : "UnknownError", code: error instanceof AppError ? error.code : undefined });
}

/**
 * Runs `work` after the request has returned. The post must already be in the step's in-progress status;
 * if `work` throws, the post moves to failed with the step recorded so the user can start it again.
 */
export function runPostStepInBackground(ownerId: string, postId: string, step: StepError["step"], work: () => Promise<void>) {
  void (async () => {
    try {
      await work();
    } catch (error) {
      report(`post ${step}`, error);
      await updatePost(ownerId, postId, { status: "failed", error: stepError(step, error) }, ["generating", "rendering"]).catch(() => undefined);
    }
  })();
}

export function runBrandStepInBackground(ownerId: string, brandId: string, work: () => Promise<void>) {
  void (async () => {
    try {
      await work();
    } catch (error) {
      report("brand analysis", error);
      await updateBrand(ownerId, brandId, { status: "failed", error: stepError("analyze", error) }, ["analyzing"]).catch(() => undefined);
    }
  })();
}

/**
 * The statuses a step may start from: `from`, plus `failed` when the recorded failure is this same step.
 * Pass the result to updatePost/updateBrand as the guard so the transition stays atomic.
 */
export function startableFrom<S extends string>(current: { status: S | "failed"; error: StepError | null }, from: readonly S[], step: StepError["step"]): (S | "failed")[] {
  const allowed: (S | "failed")[] = [...from];
  if (current.status === "failed" && current.error?.step === step) allowed.push("failed");
  if (!allowed.includes(current.status)) throw new AppError("invalid_state", `This step is not available while the item is ${current.status.replaceAll("_", " ")}.`, 409);
  return allowed;
}

export const pause = (milliseconds: number) => new Promise(resolve => setTimeout(resolve, milliseconds));

/** For a step that runs inside the request: records the failure on the post, then rethrows so the caller sees it. */
export async function failPostStep<T>(ownerId: string, postId: string, step: StepError["step"], work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof AppError && ["not_found", "invalid_state", "invalid_input"].includes(error.code)) throw error;
    report(`post ${step}`, error);
    await updatePost(ownerId, postId, { status: "failed", error: stepError(step, error) }).catch(() => undefined);
    throw error;
  }
}
