import type { Asset, Brand } from "../../../shared/studio";
import { StudioRequestError } from "../api";

export const UPLOAD_LIMIT_BYTES = 10 * 1024 * 1024;
export const PHOTO_TYPES = "image/png,image/jpeg,image/webp";
export const LOGO_TYPES = "image/png,image/jpeg,image/webp,image/svg+xml";

export async function uploadBrandImage(brandId: string, kind: "logo" | "photo", file: File): Promise<{ asset: Asset; brand: Brand }> {
  if (file.size > UPLOAD_LIMIT_BYTES) throw new StudioRequestError(413, "body_too_large", `${file.name} is larger than 10 MB.`);
  const form = new FormData();
  form.set("kind", kind);
  form.set("file", file);
  const response = await fetch(`/api/studio/brands/${brandId}/assets`, { method: "POST", body: form, credentials: "same-origin", cache: "no-store" });
  const value = await response.json().catch(() => null);
  if (!response.ok) throw new StudioRequestError(response.status, value?.error?.code ?? "upload_failed", value?.error?.message ?? `${file.name} could not be uploaded.`);
  return value as { asset: Asset; brand: Brand };
}
