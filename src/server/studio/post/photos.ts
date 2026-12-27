import { listAssets } from "../store";

/** Captions and interview questions can use the existing upload analysis without another vision call. */
export async function photoHints(ownerId: string, postId: string) {
  const assets = await listAssets(ownerId, { postId });
  const shown = assets.filter(asset => asset.kind === "photo" && !asset.meta.hidden && !asset.meta.from);
  return {
    photos: shown.filter(asset => asset.meta.use !== "example").map(asset => asset.meta.labelBy ? asset.meta.label?.slice(0, 250) : null),
    reads: shown.flatMap(asset => asset.meta.reads ?? []),
  };
}
