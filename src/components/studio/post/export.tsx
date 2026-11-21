"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { PLATFORMS, type ExportFormat } from "../../../shared/studio";
import { api } from "../client";
import { Icon, KelySays, Note, Toast } from "../ui";
import { wordCount, type PostVM } from "../view";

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
function downloadsFor(post: PostVM, count: number): { main: Download; more: Download[] } {
  const url = (format: ExportFormat, slide?: number) => api.exportUrl(post.id, format, slide);
  const slides = `${count} slide${count === 1 ? "" : "s"}`;
  const zip = { href: url("zip"), label: `All files · ZIP, ${slides} and caption` };
  const pdf = { href: url("pdf"), label: `LinkedIn · PDF, ${slides}` };
  const caption = { href: url("caption"), label: "Caption · TXT" };
  const pngs = Array.from({ length: count }, (_, index) => ({ href: url("png", index), label: count === 1 ? "Image · PNG" : `Slide ${index + 1} · PNG` }));
  if (post.platform === "linkedin") {
    return count > 1
      ? { main: { href: pdf.href, label: `Download for LinkedIn · PDF, ${slides}` }, more: [zip, caption, ...pngs] }
      : { main: { href: pngs[0].href, label: "Download for LinkedIn · PNG" }, more: [pdf, caption] };
  }
  return count > 1
    ? { main: { href: zip.href, label: `Download for Instagram · ${count} PNG, 1080×1350` }, more: [pdf, caption, ...pngs] }
    : { main: { href: pngs[0].href, label: "Download for Instagram · PNG, 1080×1350" }, more: [zip, caption] };
}

export function Export({ post, onBack }: { post: PostVM; onBack: () => void }) {
  const [toast, setToast] = useState("");
  const clear = useCallback(() => setToast(""), []);
  const plan = post.slides;
  const count = plan?.assetIds.length ?? 0;
  const text = post.finalText ?? "";
  const { main, more } = downloadsFor(post, count);
  const errors = plan?.checks?.flat().filter(check => check.severity === "error").length ?? 0;
  const platform = PLATFORMS[post.platform];
  const how = post.platform === "linkedin"
    ? count > 1 ? `Ready for LinkedIn: the caption and a ${count}-page PDF. Upload the PDF as a document post and paste the caption above it.` : "Ready for LinkedIn: the caption and one image. Add the image to a post and paste the caption above it."
    : count > 1 ? `Ready for Instagram: the caption and ${count} slides at 1080×1350. Post them as a carousel in this order and paste the caption.` : "Ready for Instagram: the caption and one image at 1080×1350.";

  return (
    <>
      <KelySays>{how}</KelySays>
      <section className="s-sheet s-stack" style={{ gap: 20 }} aria-label="Download">
        <div className="s-row" style={{ gap: 12 }}>
          <a className="k-btn k-btn-primary k-btn-large" href={main.href} download><Icon name="download" />{main.label}</a>
          <button type="button" className="k-btn k-btn-secondary k-btn-large" onClick={() => void copyText(text).then(ok => setToast(ok ? `Caption copied. Paste it into ${platform}.` : "Copy didn't work here. Download the caption as TXT below."))}><Icon name="copy" />Copy caption</button>
        </div>
        {errors > 0 && <Note>{errors === 1 ? "One check still flags a problem on the slides." : `${errors} checks still flag problems on the slides.`} Look at them before you post, or go back and plan the slides again.</Note>}
        <div className="s-split" style={{ gridTemplateColumns: "minmax(0, 1.2fr) minmax(0, 1fr)" }}>
          <div className="s-stack" style={{ gap: 8 }}>
            <span className="caption muted">Caption · {wordCount(text)} words</span>
            <div className="s-caption-preview" tabIndex={0} aria-label="Caption">{text}</div>
          </div>
          <div className="s-stack" style={{ gap: 8 }}>
            <span className="caption muted">Slides · 1080 × 1350</span>
            <div className="k-slides-row" tabIndex={0} aria-label="Slides">
              {plan?.assetIds.map((id, index) => {
                const asset = post.assets.find(item => item.id === id);
                return asset ? <div key={id} className="k-slide-frame"><img src={asset.url} alt={`Slide ${index + 1} of ${count}`} /></div> : null;
              })}
            </div>
          </div>
        </div>
        <details className="s-details">
          <summary className="s-label-row ui-label">Other formats</summary>
          <div className="s-row" style={{ paddingTop: 12 }}>{more.map(item => <a key={item.href} className="k-btn k-btn-quiet k-btn-small" href={item.href} download>{item.label}</a>)}</div>
        </details>
      </section>
      <div className="s-row is-between">
        <button type="button" className="k-link" onClick={onBack}>Back to editing</button>
        <Link className="k-btn k-btn-secondary" href="/studio">Start the next post</Link>
      </div>
      <Toast message={toast} onDone={clear} />
    </>
  );
}
