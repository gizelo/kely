import sharp from "sharp";
import type { Brand, BrandKit } from "../../../shared/studio";
import { resolveFont } from "./fonts";
import type { RenderBrand } from "./markup";
import type { Resource } from "./renderer";

export const FALLBACK_KIT: Omit<BrandKit, "logo" | "handle"> = {
  colors: { background: "#FAF9F5", surface: "#ECE7FF", text: "#19191D", accent: "#6146ED" },
  fonts: { heading: "Manrope", body: "Inter" },
  look: "editorial",
};

const LOGO_TYPES = new Set(["image/svg+xml", "image/png", "image/jpeg", "image/webp"]);

/**
 * SVG logos are drawn as a mask filled with the slide's text colour, so they follow every tone and no SVG
 * markup is ever inserted into the page. Raster logos are shown as uploaded.
 */
export async function renderBrand(brand: Pick<Brand, "name" | "kit">, logo: Resource | null): Promise<{ brand: RenderBrand; logo: Resource | null }> {
  const kit = brand.kit;
  const colors = kit?.colors ?? FALLBACK_KIT.colors;
  const fonts = kit?.fonts ?? FALLBACK_KIT.fonts;
  let renderLogo: RenderBrand["logo"] = null;
  let resource: Resource | null = null;
  if (logo && LOGO_TYPES.has(logo.contentType)) {
    const meta = await sharp(logo.body).metadata().catch(() => null);
    if (meta?.width && meta.height) {
      renderLogo = { mode: logo.contentType === "image/svg+xml" ? "mask" : "image", aspect: meta.width / meta.height, lightOnly: kit?.logo.lightOnly ?? false };
      resource = logo;
    }
  }
  return {
    brand: {
      colors,
      heading: resolveFont(fonts.heading, "heading"),
      body: resolveFont(fonts.body, "body"),
      handle: kit?.handle ?? "",
      wordmark: kit?.logo.wordmark || brand.name,
      logo: renderLogo,
    },
    logo: resource,
  };
}
