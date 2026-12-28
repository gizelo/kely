import type { ExportFormat } from "../../../shared/studio";
import { api } from "../client";
import type { PostVM } from "../view";

/** Clipboard first; embedded or non-secure pages can refuse it, so a hidden textarea and execCommand follow. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    try { return document.execCommand("copy"); }
    catch { return false; }
    finally { area.remove(); }
  }
}

type Download = { href: string; label: string };

/** One main download per platform: a PDF document for a LinkedIn carousel, PNGs for Instagram, a PNG for a single image. */
export function downloadsFor(post: PostVM, count: number): { main: Download; more: Download[]; how: string } {
  const url = (format: ExportFormat, slide?: number) => api.exportUrl(post.id, format, slide);
  const zip = { href: url("zip"), label: "Everything in one ZIP" };
  const pdf = { href: url("pdf"), label: "PDF" };
  const caption = { href: url("caption"), label: "Text as TXT" };
  const pngs = Array.from({ length: count }, (_, index) => ({ href: url("png", index), label: count === 1 ? "PNG" : `Picture ${index + 1} as PNG` }));
  if (count === 1) return { main: { href: pngs[0]?.href ?? "", label: "Download image" }, more: [pdf, zip, caption], how: "Add the image to a post and paste the text." };
  return post.platform === "linkedin"
    ? { main: { href: pdf.href, label: "Download PDF" }, more: [zip, caption, ...pngs], how: "On LinkedIn, upload the PDF as a document and paste the text above it." }
    : { main: { href: zip.href, label: "Download images" }, more: [pdf, caption, ...pngs], how: "On Instagram, post the pictures from the ZIP as a carousel, in order, and paste the text." };
}

/** Validate the export before offering signup. A JSON error must never navigate away from the editor. */
export async function downloadFile(href: string) {
  const response = await fetch(href, { credentials: "same-origin", cache: "no-store" });
  const name = response.headers.get("content-disposition")?.match(/filename="([\w.-]+)"/u)?.[1];
  if (!response.ok || !name) throw new Error("Export failed");
  const file = await response.blob();
  if (!file.size) throw new Error("Empty export");
  const link = document.createElement("a");
  link.download = name;
  link.href = URL.createObjectURL(file);
  document.body.append(link);
  try { link.click(); }
  finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  }
}
