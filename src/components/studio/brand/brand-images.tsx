"use client";

import { useState } from "react";
import type { Asset, UpdateAssetRequest } from "../../../shared/studio";
import { studioApi } from "../api";

const hostOf = (url: string | undefined) => { try { return url ? new URL(url).hostname.replace(/^www\./u, "") : ""; } catch { return ""; } };

function ImageTile({ asset, onChange }: { asset: Asset; onChange: (asset: Asset) => void }) {
  const fromSite = asset.kind === "image";
  const [label, setLabel] = useState(asset.meta.label === "upload" ? "" : asset.meta.label ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const hidden = Boolean(asset.meta.hidden);

  async function save(input: UpdateAssetRequest) {
    setSaving(true);
    setError("");
    try {
      onChange((await studioApi.updateAsset(asset.id, input)).asset);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const saveLabel = () => {
    const next = label.trim();
    if (next && next !== asset.meta.label) void save({ label: next.slice(0, 200) });
  };

  return (
    <li className="brand-image" data-hidden={hidden || undefined}>
      <img src={asset.url} alt={asset.meta.label && asset.meta.label !== "upload" ? asset.meta.label : fromSite ? "Image from your site" : "Your photo"} />
      <div className="brand-image-body">
        <span className="brand-tag" data-kind={fromSite ? "site" : "user"}>{fromSite ? `From ${hostOf(asset.meta.url) || "your site"}` : "Uploaded by you"}</span>
        <input aria-label="What this image shows" placeholder="What it shows, e.g. “Our team at the Leipzig roastery”" maxLength={200} value={label} disabled={saving} onChange={event => setLabel(event.target.value)} onBlur={saveLabel} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); saveLabel(); } }} />
        <button type="button" className="brand-link" disabled={saving} onClick={() => void save({ hidden: !hidden })}>{hidden ? "Use on slides again" : "Don’t use on slides"}</button>
        {hidden && <span className="brand-hint">{asset.meta.hiddenBy === "model" ? `Kely left this off slides: ${asset.meta.hiddenReason ?? "it looks decorative."}` : "Not used on slides."}</span>}
        {asset.meta.context && asset.meta.context !== asset.meta.label && <span className="brand-hint">Next to it on the site: “{asset.meta.context}”</span>}
        {error && <span className="studio-alert" role="alert">{error}</span>}
      </div>
    </li>
  );
}

/** The brand's uploaded photos and the images collected from its site; each can be described or left off slides. */
export function BrandImages({ assets, onAssets }: { assets: Asset[]; onAssets?: (assets: Asset[]) => void }) {
  const images = [...assets.filter(asset => asset.kind === "photo"), ...assets.filter(asset => asset.kind === "image" && asset.meta.source === "site")];
  if (images.length === 0) return <p className="studio-muted">No images yet. Upload a few photos, or add your website and analyse again to collect images from it.</p>;
  return (
    <ul className="brand-images">
      {images.map(asset => <ImageTile key={`${asset.id}:${asset.meta.label ?? ""}`} asset={asset} onChange={next => onAssets?.(assets.map(item => (item.id === next.id ? next : item)))} />)}
    </ul>
  );
}
