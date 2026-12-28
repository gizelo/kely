import { PLATFORMS, type Platform, type Post } from "../../../shared/studio";
import { AppError } from "../../errors";
import type { StudioUser } from "../background";
import { listMessages, listVersions } from "../conversation-store";
import { createVersion, insertAssets, listAssets, readAssetBytes, requirePost } from "../store";
import { photosToUse } from "./make";
import { languageOf, readState, storeBriefing } from "./state";
import { inLanguage, say } from "./tell";
import { make } from "./turn";

/**
 * Makes a finished post again for another network, as a post of its own. Asking twice gives the same one. The new post
 * is stored together with what the original was made from, its agreed content and photos, or not at all.
 */
export async function makeVersion(user: StudioUser, postId: string, platform: Platform, language?: string): Promise<Post> {
  const original = await requirePost(user.id, postId);
  if (original.status !== "ready") throw new AppError("invalid_state", "Finish this post first, then I can make it for another network.", 409);
  const existing = original.platform === platform ? original : (await listVersions(user.id, postId)).find(other => other.platform === platform);
  if (existing) return requirePost(user.id, existing.id);

  const { briefing, ...state } = await readState(user, original.id);
  const photos = photosToUse({ ...state, briefing }, await listAssets(user.id, { postId: original.id }));
  const copies = await Promise.all(photos.map(async ({ id, kind, contentType, meta: { from: _origin, unconfirmed: _confirmed, ...meta } }) => ({ kind, contentType, meta, bytes: (await readAssetBytes(user.id, id)).bytes })));
  const to = { ownerId: user.id, language: language ?? languageOf(await listMessages(user.id, original.id)) };
  const text = await inLanguage({ ...to, postId }, `I'm making the ${PLATFORMS[platform]} version of your ${PLATFORMS[original.platform]} post, from the same facts${copies.length ? " and photos" : ""}.`);
  const { post, made } = await createVersion(user.id, original, platform, async (client, version) => {
    const assets = await insertAssets(client, user.id, copies.map(copy => ({ ...copy, postId: version.id })));
    await storeBriefing(user.id, version.id, { title: briefing?.title ?? original.title ?? "", subject: briefing?.subject ?? "", points: briefing?.points ?? [], accepted: briefing?.accepted, assetIds: assets.map(asset => asset.id), twin: original.id }, client);
    await say({ ...to, postId: version.id }, text, null, {}, client);
  });
  if (made) await make(user, post.id);
  return requirePost(user.id, post.id);
}
