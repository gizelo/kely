"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Asset, Brand, BrandResponse } from "../../../shared/studio";
import { studioApi } from "../api";
import { CannedNotice, StatusBadge } from "../status";
import { BrandReviewPanel } from "./brand-review-panel";

/** The brand page: polls while the analysis runs and keeps the brand's uploaded images next to the review. */
export function BrandFlow({ initial, initialAssets }: { initial: Brand; initialAssets: Asset[] }) {
  const [brand, setBrand] = useState(initial);
  const [assets, setAssets] = useState(initialAssets);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const router = useRouter();
  const wasAnalyzing = useRef(initial.status === "analyzing");

  useEffect(() => setAssets(initialAssets), [initialAssets]);

  // The analysis adds the site logo and images; reload the server-side asset list once it ends.
  useEffect(() => {
    if (brand.status === "analyzing") wasAnalyzing.current = true;
    else if (wasAnalyzing.current) {
      wasAnalyzing.current = false;
      router.refresh();
    }
  }, [brand.status, router]);

  const update = useCallback(async (work: () => Promise<BrandResponse>) => {
    setBusy(true);
    setError("");
    try {
      setBrand((await work()).brand);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (brand.status !== "analyzing") return;
    const timer = setTimeout(() => void studioApi.getBrand(brand.id).then(next => setBrand(next.brand)).catch(() => undefined), 1500);
    return () => clearTimeout(timer);
  }, [brand]);

  return (
    <>
      <h1>{brand.name}</h1>
      <p className="studio-lead"><StatusBadge status={brand.status} /> {brand.website || "No website"}</p>
      <CannedNotice canned={brand.canned} />
      {error && <p className="studio-alert" role="alert">{error}</p>}
      <BrandReviewPanel brand={brand} busy={busy} update={update} assets={assets} onAssets={setAssets} />
    </>
  );
}
