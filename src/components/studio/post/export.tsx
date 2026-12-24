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
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}

type Download = { href: string; label: string };

/** One main download per platform: a PDF document for a LinkedIn carousel, PNGs for Instagram, a PNG for a single image. */
export function downloadsFor(post: PostVM, count: number): { main: Download; more: Download[]; how: string } {
  const url = (format: ExportFormat, slide?: number) => api.exportUrl(post.id, format, slide);
  const zip = { href: url("zip"), label: "Everything in one ZIP" };
  const pdf = { href: url("pdf"), label: "PDF" };
  const caption = { href: url("caption"), label: "Text as TXT" };
  const pngs = Array.from({ length: count }, (_, index) => ({ href: url("png", index), label: count === 1 ? "PNG" : `Slide ${index + 1} as PNG` }));
  if (count === 1) return { main: { href: pngs[0]?.href ?? "", label: "Download the image" }, more: [pdf, zip, caption], how: "Add the image to a post and paste the text." };
  return post.platform === "linkedin"
    ? { main: { href: pdf.href, label: "Download slides" }, more: [zip, caption, ...pngs], how: "On LinkedIn, upload the PDF as a document and paste the text above it." }
    : { main: { href: zip.href, label: "Download slides" }, more: [pdf, caption, ...pngs], how: "On Instagram, post the pictures from the ZIP as a carousel, in order, and paste the text." };
}
