import { randomUUID } from "node:crypto";
import {
  currentThingSchema, messageCardSchema, pageSourceSchema, postMessageSchema,
  type CurrentThing, type MessageCard, type PageSource, type PostMessage, type SendMessageRequest,
} from "../../shared/studio";
import type { PoolClient } from "pg";
import { pool } from "../db";
import { AppError } from "../errors";

type Row = Record<string, unknown>;
const iso = (value: unknown) => (value as Date).toISOString();

// ---------- Messages ----------

export type MessageContext = {
  slide?: number | null; press?: SendMessageRequest["press"];
  /** The page an idea came from; opened before anything is said about it. */
  url?: string;
  /** For Kely's message: it asked something, and the language it was written in. */
  asked?: true; language?: string;
};
export type StoredMessage = PostMessage & { context: MessageContext; handled: boolean };

const messageFromRow = (row: Row): StoredMessage => ({
  ...postMessageSchema.parse({ id: row.id, author: row.author, text: row.text, assetIds: row.asset_ids, card: row.card, createdAt: iso(row.created_at) }),
  context: row.context as MessageContext,
  handled: row.author === "kely" || row.handled_at !== null,
});

export async function addMessage(ownerId: string, postId: string, input: { author: PostMessage["author"]; text: string; assetIds?: string[]; context?: MessageContext; card?: MessageCard | null }, client: Pick<PoolClient, "query"> = pool): Promise<StoredMessage> {
  const { rows: [row] } = await client.query(
    "INSERT INTO studio_message(id,owner_id,post_id,author,text,asset_ids,context,card) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *",
    [randomUUID(), ownerId, postId, input.author, input.text.slice(0, 4000), JSON.stringify(input.assetIds ?? []), JSON.stringify(input.context ?? {}), input.card ? JSON.stringify(messageCardSchema.parse(input.card)) : null],
  );
  return messageFromRow(row);
}

export async function listMessages(ownerId: string, postId: string): Promise<StoredMessage[]> {
  const { rows } = await pool.query("SELECT * FROM studio_message WHERE owner_id=$1 AND post_id=$2 ORDER BY position", [ownerId, postId]);
  return rows.map(messageFromRow);
}

export async function markHandled(ownerId: string, messageIds: string[]) {
  await pool.query("UPDATE studio_message SET handled_at=now() WHERE owner_id=$1 AND id=ANY($2::uuid[]) AND handled_at IS NULL", [ownerId, messageIds]);
}

/** Settles a card once; false when it was settled already, so a second press does nothing. */
export async function settleCard(ownerId: string, messageId: string, card: MessageCard): Promise<boolean> {
  const { rowCount } = await pool.query(
    "UPDATE studio_message SET card=$3 WHERE owner_id=$1 AND id=$2 AND card IS NOT NULL AND NOT card ? 'chosen' AND NOT card ? 'undone'",
    [ownerId, messageId, JSON.stringify(messageCardSchema.parse(card))],
  );
  return rowCount === 1;
}

// ---------- Turns ----------

/** A turn that has shown no life for this long was lost with its process. */
export const TURN_LOST_AFTER_SECONDS = 240;

/** Makes `turnId` the one worker on this conversation; false while another is at work. */
export async function claimTurn(ownerId: string, postId: string, turnId: string): Promise<boolean> {
  const { rowCount } = await pool.query(
    "UPDATE studio_post SET turn_id=$3,turn_at=now() WHERE id=$2 AND owner_id=$1 AND (turn_id IS NULL OR turn_id=$3 OR turn_at < now() - make_interval(secs => $4))",
    [ownerId, postId, turnId, TURN_LOST_AFTER_SECONDS],
  );
  return rowCount === 1;
}

/** Keeps a long turn alive; throws once another worker has taken the conversation over. */
export async function beatTurn(ownerId: string, postId: string, turnId: string) {
  const { rowCount } = await pool.query("UPDATE studio_post SET turn_at=now() WHERE id=$2 AND owner_id=$1 AND turn_id=$3", [ownerId, postId, turnId]);
  if (!rowCount) throw new AppError("stale_run", "A newer turn has taken over.", 409);
}

/**
 * Ends the turn unless an owner's message is still open. A message written at the same moment either sees the turn
 * ended and starts its own, or is seen here and keeps this one going.
 */
export async function endTurn(ownerId: string, postId: string, turnId: string, force = false): Promise<boolean> {
  const { rowCount } = await pool.query(
    `UPDATE studio_post SET turn_id=NULL,turn_at=NULL WHERE id=$2 AND owner_id=$1 AND turn_id=$3
     AND ($4 OR NOT EXISTS (SELECT 1 FROM studio_message WHERE owner_id=$1 AND post_id=$2 AND author='owner' AND handled_at IS NULL))`,
    [ownerId, postId, turnId, force],
  );
  return rowCount === 1;
}

export async function isThinking(ownerId: string, postId: string): Promise<boolean> {
  const { rows: [row] } = await pool.query("SELECT turn_id IS NOT NULL AND turn_at >= now() - make_interval(secs => $3) AS thinking FROM studio_post WHERE owner_id=$1 AND id=$2", [ownerId, postId, TURN_LOST_AFTER_SECONDS]);
  return Boolean(row?.thinking);
}

// ---------- Pages ----------

const sourceFromRow = (row: Row): PageSource => pageSourceSchema.parse({
  id: row.id, brandId: row.brand_id, postId: row.post_id, url: row.url, title: row.title, opened: row.opened, things: row.things, checkedAt: iso(row.checked_at),
});

export async function addSource(ownerId: string, input: { brandId: string; postId?: string | null; url: string; title: string; opened: boolean; things: CurrentThing[] }): Promise<PageSource> {
  const { rows: [row] } = await pool.query(
    "INSERT INTO studio_source(id,owner_id,brand_id,post_id,url,title,opened,things) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *",
    [randomUUID(), ownerId, input.brandId, input.postId ?? null, input.url, input.title.slice(0, 300), input.opened, JSON.stringify(currentThingSchema.array().max(20).parse(input.things))],
  );
  return sourceFromRow(row);
}

/** The latest check of each page, newest first: for one post, for everything Kely opened for a brand, or only what it read to know the brand itself. */
export async function listSources(ownerId: string, scope: { postId: string } | { brandId: string; ofBrand?: true }): Promise<PageSource[]> {
  const [column, value] = "postId" in scope ? ["post_id", scope.postId] : ["brand_id", scope.brandId];
  const own = "ofBrand" in scope && scope.ofBrand ? " AND post_id IS NULL" : "";
  const { rows } = await pool.query(
    `SELECT * FROM (SELECT DISTINCT ON (url) * FROM studio_source WHERE owner_id=$1 AND ${column}=$2${own} ORDER BY url, checked_at DESC) latest ORDER BY checked_at DESC LIMIT 50`,
    [ownerId, value],
  );
  return rows.map(sourceFromRow);
}

// ---------- Versions for other networks ----------

/** Every post of the same family except this one: the original and what was made from it. */
export async function listVersions(ownerId: string, postId: string): Promise<{ id: string; platform: string }[]> {
  const { rows } = await pool.query(
    `SELECT other.id, other.platform FROM studio_post self JOIN studio_post other ON other.owner_id=self.owner_id
       AND coalesce(other.version_of,other.id)=coalesce(self.version_of,self.id) AND other.id<>self.id
     WHERE self.owner_id=$1 AND self.id=$2 ORDER BY other.created_at`, [ownerId, postId]);
  return rows as { id: string; platform: string }[];
}
