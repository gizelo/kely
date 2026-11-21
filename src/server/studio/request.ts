import type { z } from "zod";
import { AppError } from "../errors";

/**
 * Validates a request body or query. Only input from the request goes through here: a ZodError anywhere else is a
 * server fault and must surface as a 500, not as a message asking the user to fix their input.
 */
export function parseRequest<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const checked = schema.safeParse(input);
  if (checked.success) return checked.data;
  const fields = [...new Set(checked.error.issues.map(issue => issue.path.join(".")).filter(Boolean))].slice(0, 5);
  throw new AppError("invalid_input", `Check the required fields and their allowed lengths${fields.length ? ` (${fields.join(", ")})` : ""}.`, 400);
}

/** Reads the body, refusing it by Content-Length and again while it streams, so an oversized body is never held whole. */
export async function readBounded(request: Request, limit: number, tooLarge: string): Promise<Buffer> {
  if ((Number(request.headers.get("content-length")) || 0) > limit) throw new AppError("body_too_large", tooLarge, 413);
  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (reader) {
    const chunk = await reader.read();
    if (chunk.done) break;
    total += chunk.value.byteLength;
    if (total > limit) { await reader.cancel(); throw new AppError("body_too_large", tooLarge, 413); }
    chunks.push(chunk.value);
  }
  return Buffer.concat(chunks);
}

export async function readJson(request: Request, limit: number): Promise<unknown> {
  const text = (await readBounded(request, limit, "The request is too large.")).toString("utf8");
  if (text.trim() === "") return {};
  try { return JSON.parse(text); } catch { throw new AppError("invalid_json", "Send a valid JSON request."); }
}

/** A multipart upload: the form envelope may add `envelope` bytes on top of the file limit. */
export async function readForm(request: Request, fileLimit: number, envelope = 64 * 1024): Promise<FormData> {
  const type = request.headers.get("content-type") ?? "";
  if (!/^multipart\/form-data;\s*boundary=/iu.test(type)) throw new AppError("invalid_input", "Send the image as a multipart form.", 415);
  const raw = await readBounded(request, fileLimit + envelope, "Images can be at most 10 MB.");
  return new Response(new Uint8Array(raw), { headers: { "content-type": type } }).formData().catch(() => { throw new AppError("invalid_input", "The upload could not be read."); });
}
