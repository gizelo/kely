import { z, ZodError } from "zod";
import {
  analyzeBrandRequestSchema, answersRequestSchema, chooseRequestSchema, createBrandRequestSchema, createPostRequestSchema, exportQuerySchema,
  generateRequestSchema, listPostsQuerySchema, questionsRequestSchema, renderRequestSchema, textRequestSchema, updateAssetRequestSchema, updateBrandRequestSchema,
  type BrandStatus,
} from "../../shared/studio";
import { auth } from "../auth";
import { enforceRateLimit } from "../beta-access";
import { config } from "../config";
import { AppError, requireCondition } from "../errors";
import { allowedLocalHost, allowedRequestOrigin } from "../request-boundary";
import type { StudioUser } from "./background";
import { analyzeBrand, updateBrandAsset, uploadBrandAsset } from "./brand/handlers";
import { chooseVariant, generateVariants, prepareQuestions, saveAnswers, updateFinalText } from "./post/handlers";
import { spendSummary } from "./spend";
import { appendEvent, brandView, createBrand, createPost, listBrands, listPosts, postView, readAssetBytes, requireBrand, updateBrand } from "./store";
import { exportPost, renderSlides } from "./visual/handlers";
import { generateIllustration, illustrationQuote } from "./visual/illustration";
import { updatePostImage, uploadPostImage } from "./visual/uploads";

// Larger than the September API's 24 kB because a brand carries up to 20 example posts.
const BODY_LIMIT = 128_000;
const uuid = z.uuid();

async function body(request: Request): Promise<unknown> {
  requireCondition((Number(request.headers.get("content-length")) || 0) <= BODY_LIMIT, "body_too_large", "The request is too large.", 413);
  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (reader) {
    const chunk = await reader.read();
    if (chunk.done) break;
    total += chunk.value.byteLength;
    if (total > BODY_LIMIT) { await reader.cancel(); throw new AppError("body_too_large", "The request is too large.", 413); }
    chunks.push(chunk.value);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  if (text.trim() === "") return {};
  try { return JSON.parse(text); } catch { throw new AppError("invalid_json", "Send a valid JSON request."); }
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

async function patchBrand(user: StudioUser, brandId: string, input: z.infer<typeof updateBrandRequestSchema>) {
  const current = await requireBrand(user.id, brandId);
  const { confirm, ...patch } = input;
  const touchesReview = confirm || patch.brief || patch.kit;
  const from: BrandStatus[] = touchesReview ? ["review", "ready"] : ["draft", "review", "ready", "failed"];
  if (confirm) requireCondition((patch.brief ?? current.brief) && (patch.kit ?? current.kit), "invalid_state", "Analyse the brand before confirming it.", 409);
  const brand = await updateBrand(user.id, brandId, { ...patch, ...(confirm ? { status: "ready" as const } : {}) }, from);
  if (confirm) await appendEvent(user.id, { brandId, type: "brand_confirmed", payload: { canned: brand.canned } });
  return { brand };
}

export async function handleStudioApi(request: Request, path: string[]): Promise<Response> {
  try {
    const url = new URL(request.url);
    requireCondition(allowedLocalHost(request), "origin_denied", "The request host is not allowed.", 403);
    if (request.method !== "GET") requireCondition(allowedRequestOrigin(request), "origin_denied", "The request origin is not allowed.", 403);
    const user = await viewer(request);
    if (config.cloud && request.method !== "GET") await enforceRateLimit(`studio-write:${user.id}`, 30);
    const method = request.method;
    const [resource, id, action, ...rest] = path;
    requireCondition(rest.length === 0, "not_found", "That endpoint is not available.", 404);
    const query = () => Object.fromEntries(url.searchParams);
    let result: unknown;

    if (resource === "brands") {
      if (!id && method === "GET") result = { brands: await listBrands(user.id) };
      else if (!id && method === "POST") result = { brand: await createBrand(user.id, createBrandRequestSchema.parse(await body(request))) };
      else if (id) {
        uuid.parse(id);
        if (!action && method === "GET") result = { brand: await brandView(user.id, id) };
        else if (!action && method === "PATCH") result = await patchBrand(user, id, updateBrandRequestSchema.parse(await body(request)));
        else if (action === "analyze" && method === "POST") result = await analyzeBrand(user, id, analyzeBrandRequestSchema.parse(await body(request)));
        else if (action === "assets" && method === "POST") result = await uploadBrandAsset(user, id, request);
      }
    } else if (resource === "posts") {
      if (!id && method === "GET") result = { posts: await listPosts(user.id, listPostsQuerySchema.parse(query()).brandId) };
      else if (!id && method === "POST") {
        const input = createPostRequestSchema.parse(await body(request));
        const brand = await requireBrand(user.id, input.brandId);
        requireCondition(brand.status === "ready", "brand_not_ready", "Confirm the brand before creating posts for it.", 409);
        const post = await createPost(user.id, input);
        await appendEvent(user.id, { postId: post.id, brandId: post.brandId, type: "post_created", payload: { job: post.job, platform: post.platform } });
        result = { post: await postView(user.id, post.id) };
      } else if (id) {
        uuid.parse(id);
        if (!action && method === "GET") result = { post: await postView(user.id, id) };
        else if (action === "questions" && method === "POST") result = await prepareQuestions(user, id, questionsRequestSchema.parse(await body(request)));
        else if (action === "answers" && method === "POST") result = await saveAnswers(user, id, answersRequestSchema.parse(await body(request)));
        else if (action === "generate" && method === "POST") result = await generateVariants(user, id, generateRequestSchema.parse(await body(request)));
        else if (action === "choose" && method === "POST") result = await chooseVariant(user, id, chooseRequestSchema.parse(await body(request)));
        else if (action === "text" && method === "PATCH") result = await updateFinalText(user, id, textRequestSchema.parse(await body(request)));
        else if (action === "render" && method === "POST") result = await renderSlides(user, id, renderRequestSchema.parse(await body(request)));
        else if (action === "assets" && method === "POST") result = await uploadPostImage(user, id, request);
        else if (action === "assets" && method === "PATCH") result = await updatePostImage(user, id, await body(request));
        else if (action === "illustration" && method === "GET") result = await illustrationQuote(user, id);
        else if (action === "illustration" && method === "POST") result = await generateIllustration(user, id, await body(request));
        else if (action === "export" && method === "GET") {
          const exported = await exportPost(user, id, exportQuerySchema.parse(query()));
          return file(exported.bytes, exported.contentType, exported.filename);
        }
      }
    } else if (resource === "assets" && id && !action && method === "GET") {
      const { asset, bytes } = await readAssetBytes(user.id, uuid.parse(id));
      return file(bytes, asset.contentType);
    } else if (resource === "assets" && id && !action && method === "PATCH") {
      result = await updateBrandAsset(user, uuid.parse(id), updateAssetRequestSchema.parse(await body(request)));
    } else if (resource === "spend" && !id && method === "GET") result = { spend: await spendSummary(user.id) };

    requireCondition(result !== undefined, "not_found", "That endpoint is not available.", 404);
    return Response.json(result, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof ZodError) return Response.json({ error: { code: "invalid_input", message: "Check the required fields and their allowed lengths." } }, { status: 400 });
    if (error instanceof AppError) return Response.json({ error: { code: error.code, message: error.message } }, { status: error.status });
    const diagnostic = error && typeof error === "object" ? {
      name: error instanceof Error ? error.name : "UnknownError",
      ...("code" in error && typeof error.code === "string" && /^[0-9A-Z]{5}$/u.test(error.code) ? { code: error.code } : {}),
      ...("constraint" in error && typeof error.constraint === "string" && /^[a-z0-9_]{1,120}$/u.test(error.constraint) ? { constraint: error.constraint } : {}),
    } : { name: "UnknownError" };
    console.error("Studio request failed; no credentials or request bodies are logged.", diagnostic);
    return Response.json({ error: { code: "server_error", message: "The studio could not complete this request. Your saved work is preserved." } }, { status: 500 });
  }
}
