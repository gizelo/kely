import { suggestIdeas } from "./brand/ideas";
import { z } from "zod";
import {
  analyzeBrandRequestSchema, answersRequestSchema, chooseRequestSchema, createBrandRequestSchema, createPostRequestSchema, exportQuerySchema,
  generateRequestSchema, illustrationRequestSchema, listPostsQuerySchema, postImageUpdateSchema, questionIdSchema, questionsRequestSchema, renderRequestSchema,
  anotherVersionRequestSchema, sendMessageRequestSchema, undoRequestSchema, versionRequestSchema, emptyRequestSchema, changeRequestSchema, swapQuestionRequestSchema, textRequestSchema, updateAssetRequestSchema, updateBrandRequestSchema, updatePostRequestSchema,
} from "../../shared/studio";
import { auth } from "../auth";
import { enforceRateLimit } from "../rate-limit";
import { config } from "../config";
import { AppError, requireCondition } from "../errors";
import { allowedLocalHost, allowedRequestOrigin } from "../request-boundary";
import { logFailure, type StudioUser } from "./background";
import { analyzeBrand, updateBrandAsset, updateBrandDetails, uploadBrandAsset } from "./brand/handlers";
import { listReferences, rerunPostStyle, uploadReference } from "./brand/post-style";
import { addVersion, chooseVariant, generateVariants, prepareQuestions, saveAnswers, startPost, swapRequiredQuestion, updateFinalText, updatePostDetails } from "./post/handlers";
import { sendMessage, startVersion } from "./assistant/handlers";
import { requestMembership } from "./membership";
import { changePost, undoChange } from "./post/changes";
import { ownerSpend } from "./spend";
import { parseRequest, readJson } from "./request";
import { brandView, createBrand, deleteBrand, failStepsInterruptedBefore, listBrands, listPosts, postView, readAssetBytes } from "./store";
import { exportPost, renderSlides } from "./visual/handlers";
import { generateIllustration, illustrationQuote } from "./visual/illustration";
import { updatePostImage, uploadPostImage } from "./visual/uploads";

// A brand carries up to 20 example posts.
const BODY_LIMIT = 128_000;
const uuid = z.uuid();

let bootSweep: Promise<void> | undefined;

// During an overlapping deploy the old process may still finish a step; one model call plus its heartbeat fits in this margin.
const PREVIOUS_PROCESS_GRACE_MS = 200_000;

/** Steps that were running when the previous process stopped can never finish; the first request of a process fails them. */
function sweepInterruptedOnce(): Promise<void> {
  bootSweep ??= failStepsInterruptedBefore(new Date(performance.timeOrigin - PREVIOUS_PROCESS_GRACE_MS))
    .then(swept => { if (swept.posts || swept.brands) console.info("Studio marked steps interrupted by the previous process.", swept); })
    .catch(error => { bootSweep = undefined; logFailure("interrupted-step sweep", { step: "boot" }, error); });
  return bootSweep;
}

async function viewer(request: Request): Promise<StudioUser> {
  const session = await auth.api.getSession({ headers: request.headers });
  requireCondition(session, "unauthenticated", "Sign in to use the studio.", 401);
  return { id: session.user.id, name: session.user.name, email: session.user.email };
}

function file(bytes: Buffer, contentType: string, filename?: string) {
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      ...(contentType === "image/svg+xml" ? { "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox" } : {}),
      ...(filename ? { "Content-Disposition": `attachment; filename="${filename}"` } : {}),
    },
  });
}

export async function handleStudioApi(request: Request, path: string[]): Promise<Response> {
  try {
    const url = new URL(request.url);
    requireCondition(allowedLocalHost(request), "origin_denied", "The request host is not allowed.", 403);
    if (request.method !== "GET") requireCondition(allowedRequestOrigin(request), "origin_denied", "The request origin is not allowed.", 403);
    const user = await viewer(request);
    await sweepInterruptedOnce();
    if (config.cloud && request.method !== "GET") await enforceRateLimit(`studio-write:${user.id}`, 30);
    const method = request.method;
    const [resource, id, action, sub, subAction, ...rest] = path;
    const deep = resource === "posts" && action === "questions" && subAction === "swap";
    requireCondition(rest.length === 0 && (sub === undefined || deep), "not_found", "That endpoint is not available.", 404);
    const query = () => Object.fromEntries(url.searchParams);
    const bodyOf = async <S extends z.ZodType>(schema: S) => parseRequest(schema, await readJson(request, BODY_LIMIT));
    let result: unknown;

    if (resource === "brands") {
      if (!id && method === "GET") result = { brands: await listBrands(user.id) };
      else if (!id && method === "POST") result = { brand: await createBrand(user.id, await bodyOf(createBrandRequestSchema)) };
      else if (id) {
        parseRequest(uuid, id);
        if (!action && method === "GET") result = { brand: await brandView(user.id, id) };
        else if (!action && method === "PATCH") result = await updateBrandDetails(user, id, await bodyOf(updateBrandRequestSchema));
        else if (!action && method === "DELETE") {
          await deleteBrand(user.id, id);
          result = { deleted: true };
        } else if (action === "analyze" && method === "POST") result = await analyzeBrand(user, id, await bodyOf(analyzeBrandRequestSchema));
        else if (action === "ideas" && method === "POST") result = await suggestIdeas(user, id);
        else if (action === "assets" && method === "POST") result = await uploadBrandAsset(user, id, request);
        else if (action === "references" && method === "GET") result = await listReferences(user, id);
        else if (action === "references" && method === "POST") result = await uploadReference(user, id, request);
        else if (action === "post-style" && method === "POST") result = await rerunPostStyle(user, id);
      }
    } else if (resource === "posts") {
      if (!id && method === "GET") result = { posts: await listPosts(user.id, parseRequest(listPostsQuerySchema, query()).brandId) };
      else if (!id && method === "POST") {
        result = await startPost(user, await bodyOf(createPostRequestSchema));
      } else if (id) {
        parseRequest(uuid, id);
        if (!action && method === "GET") result = { post: await postView(user.id, id) };
        else if (!action && method === "PATCH") result = await updatePostDetails(user, id, await bodyOf(updatePostRequestSchema));
        else if (deep && method === "POST") {
          await bodyOf(swapQuestionRequestSchema);
          result = await swapRequiredQuestion(user, id, parseRequest(questionIdSchema, sub));
        } else if (action === "variants" && method === "POST") {
          result = await addVersion(user, id, await bodyOf(anotherVersionRequestSchema));
        } else if (action === "questions" && method === "POST") result = await prepareQuestions(user, id, await bodyOf(questionsRequestSchema));
        else if (action === "answers" && method === "POST") result = await saveAnswers(user, id, await bodyOf(answersRequestSchema));
        else if (action === "generate" && method === "POST") result = await generateVariants(user, id, await bodyOf(generateRequestSchema));
        else if (action === "choose" && method === "POST") result = await chooseVariant(user, id, await bodyOf(chooseRequestSchema));
        else if (action === "text" && method === "PATCH") result = await updateFinalText(user, id, await bodyOf(textRequestSchema));
        else if (action === "render" && method === "POST") result = await renderSlides(user, id, await bodyOf(renderRequestSchema));
        else if (action === "change" && method === "POST") result = await changePost(user, id, await bodyOf(changeRequestSchema));
        else if (action === "messages" && method === "POST") result = await sendMessage(user, id, await bodyOf(sendMessageRequestSchema));
        else if (action === "version" && method === "POST") result = await startVersion(user, id, await bodyOf(versionRequestSchema));
        else if (action === "undo" && method === "POST") {
          result = await undoChange(user, id, (await bodyOf(undoRequestSchema)).changeId);
        } else if (action === "assets" && method === "POST") result = await uploadPostImage(user, id, request);
        else if (action === "assets" && method === "PATCH") result = await updatePostImage(user, id, await bodyOf(postImageUpdateSchema));
        else if (action === "illustration" && method === "GET") result = await illustrationQuote(user, id);
        else if (action === "illustration" && method === "POST") result = await generateIllustration(user, id, await bodyOf(illustrationRequestSchema));
        else if (action === "export" && method === "GET") {
          const exported = await exportPost(user, id, parseRequest(exportQuerySchema, query()));
          return file(exported.bytes, exported.contentType, exported.filename);
        }
      }
    } else if (resource === "assets" && id && !action && method === "GET") {
      const { asset, bytes } = await readAssetBytes(user.id, parseRequest(uuid, id));
      return file(bytes, asset.contentType);
    } else if (resource === "assets" && id && !action && method === "PATCH") {
      result = await updateBrandAsset(user, parseRequest(uuid, id), await bodyOf(updateAssetRequestSchema));
    } else if (resource === "spend" && !id && method === "GET") result = { spend: await ownerSpend(user.id) };
    else if (resource === "membership" && !id && method === "POST") {
      await bodyOf(emptyRequestSchema);
      result = await requestMembership(user);
    }

    requireCondition(result !== undefined, "not_found", "That endpoint is not available.", 404);
    return Response.json(result, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof AppError) {
      if (error.status >= 500) logFailure("request", { step: `${request.method} ${path.slice(0, 3).join("/")}` }, error);
      return Response.json({ error: { code: error.code, message: error.message } }, { status: error.status });
    }
    const sql = error && typeof error === "object" ? {
      ...("code" in error && typeof error.code === "string" && /^[0-9A-Z]{5}$/u.test(error.code) ? { sqlState: error.code } : {}),
      ...("constraint" in error && typeof error.constraint === "string" && /^[a-z0-9_]{1,120}$/u.test(error.constraint) ? { constraint: error.constraint } : {}),
    } : {};
    logFailure("request", { step: `${request.method} ${path.slice(0, 3).join("/")}`, ...sql }, error);
    return Response.json({ error: { code: "server_error", message: "The studio could not complete this request. Your saved work is preserved." } }, { status: 500 });
  }
}
