import { Icon } from "../icons";
import { Steps, type Stage } from "../ui";
import type { AssetVM, BrandVM } from "../view";
import { brandImages, hostOf } from "./parts";

/** Only show real, reusable images. A screenshot is a reference, never a business photo. */
export function Highlights({ assets }: { assets: AssetVM[] }) {
  const photos = brandImages(assets).filter(asset => !asset.meta.hidden).slice(0, 3);
  if (!photos.length) return null;
  return (
    <div className="ob-highlights" aria-hidden="true">
      {photos.map(asset => <img key={asset.id} src={asset.url} alt="" />)}
    </div>
  );
}

export function Reading({ brand, assets }: { brand: BrandVM; assets: AssetVM[] }) {
  const host = hostOf(brand.website);
  const progress = brand.progress;
  const pages = progress?.counts?.pages;
  const facts = progress?.counts?.facts;
  const steps = [
    ...(host ? [
      ["pages", "Reading your site…", pages ? `Read ${pages} ${pages === 1 ? "page" : "pages"}` : "Checked your site"],
      ["pictures", "Looking for photos and brand colors…", "Checked your photos and brand colors"],
    ] : []),
    ["facts", "Checking the details about your business…", facts ? `Found ${facts} details about your business` : "Checked your business details"],
    ["brief", "Getting a feel for your writing style…", "Reviewed your writing style"],
  ];
  const complete = steps.filter(([id]) => progress?.done.includes(id));
  const active = steps.find(([id]) => progress?.stage === id);
  const stages: Stage[] = [
    ...complete.map(([, , label]) => ({ label, state: "done" as const })),
    { label: active?.[1] ?? (host ? "Opening your site…" : "Reading your description…"), state: "now" },
  ];
  return (
    <section className="ob-reading" aria-label="Business analysis">
      <h1>Getting to know {brand.name}</h1>
      {host && <a className="ob-host" href={brand.website} target="_blank" rel="noopener noreferrer">
        <Icon name="globe" size={18} /><span>{host}</span><Icon name="outside" size={16} />
      </a>}
      <progress aria-label="Analysis steps completed" value={complete.length || undefined} max={steps.length} />
      <div className="ob-progress">
        <Steps stages={stages} />
        <Highlights assets={assets} />
      </div>
    </section>
  );
}
