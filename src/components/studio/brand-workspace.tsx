"use client";

import { useCallback, useEffect, useState } from "react";
import type { Brand, BrandResponse } from "../../shared/studio";
import { studioApi } from "./api";
import { BrandReviewPanel } from "./brand/brand-review-panel";
import { CannedNotice, StatusBadge } from "./status";

export function BrandWorkspace({ initial }: { initial: Brand }) {
  const [brand, setBrand] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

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
      <p className="studio-lead"><StatusBadge status={brand.status} /> {brand.website}</p>
      <CannedNotice canned={brand.canned} />
      {error && <p className="studio-alert" role="alert">{error}</p>}
      {brand.status === "failed" && brand.error && <p className="studio-alert" role="alert">{brand.error.message}</p>}
      <BrandReviewPanel brand={brand} busy={busy} update={update} />
    </>
  );
}
