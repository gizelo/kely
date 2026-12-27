"use client";

import type { ReactNode } from "react";
import { PLATFORMS, type MessageCard, type Platform } from "../../../shared/studio";
import { Icon } from "../icons";
import { PLATFORM_OPTIONS } from "../platform";
import { Select } from "../select";
import { Button } from "../ui";
import { assetUrl, siteHost, type PostVM } from "../view";

export type CardActions = {
  press: (messageId: string, value: string, label: string) => void;
  undo: (changeId: string) => void;
  setPlatform: (platform: Platform) => void;
};
type CardProps = CardActions & { post: PostVM; messageId: string; card: MessageCard; open: boolean; busy: boolean };

const Chosen = ({ children }: { children: ReactNode }) => <p className="post-chosen"><Icon name="check" size={16} />{children}</p>;

export const SourceLink = ({ url, children }: { url: string; children?: ReactNode }) =>
  <a className="post-source" href={url} target="_blank" rel="noreferrer noopener">{children ?? siteHost(url)}<Icon name="outside" size={13} /></a>;

export function Pictures({ post, assetIds }: { post: PostVM; assetIds: string[] }) {
  if (!assetIds.length) return null;
  return <div className="post-pictures">{assetIds.map(id => {
    const meta = post.assets.find(asset => asset.id === id)?.meta;
    return <img key={id} src={assetUrl(id)} alt={meta?.subject || meta?.label || "Photo for this post"} />;
  })}</div>;
}

/** What can be pressed under one of Kely's messages, or what was chosen there. */
export function Card({ post, messageId, card, open, busy, press, undo, setPlatform }: CardProps) {
  const choice = (value: string, label: string, plain = true) =>
    <Button key={value} variant={plain ? "plain" : "primary"} small disabled={busy} onClick={() => press(messageId, value, label)}>{label}</Button>;
  switch (card.kind) {
    // The press itself follows as the owner's words.
    case "options": return open && <div className="post-options">{card.options.map(option => choice(option.value, option.label))}</div>;
    case "brief": return (
      <section className="post-card" aria-label="What goes into this post">
        <h2>{card.title}</h2>
        <Pictures post={post} assetIds={card.assetIds} />
        <ul>{card.points.map((point, index) => <li key={index}>{point.text}{point.url && <SourceLink url={point.url} />}</li>)}</ul>
        {open ? <div className="post-options">
          <Select label="Post for" value={post.platform} options={PLATFORM_OPTIONS} disabled={busy} onChange={value => setPlatform(value as Platform)} />
          {choice("make", "Make the post", false)}
        </div> : card.chosen && <Chosen>For {PLATFORMS[post.platform]}</Chosen>}
      </section>
    );
    case "conflict": return (
      <section className="post-card" aria-label={`Which is right: ${card.about}`}>
        <h2>{card.about}</h2>
        <dl>
          <div className={card.chosen === "owner" ? "is-chosen" : undefined}><dt>You said</dt><dd>{card.owner}</dd></div>
          <div className={card.chosen === "page" ? "is-chosen" : undefined}><dt>The page says</dt><dd>{card.page}<SourceLink url={card.url} /></dd></div>
        </dl>
        {card.chosen ? <Chosen>{card.chosen === "owner" ? "As you said" : "As on the page"}</Chosen>
          : open && <div className="post-options">{choice("owner", "Use what I said")}{choice("page", "Use the page")}</div>}
      </section>
    );
    case "remember": return (
      <section className="post-card" aria-label="Remember this">
        {card.was && <p className="post-was"><span className="k-visually-hidden">Until now: </span>{card.was}</p>}
        <p><b>{card.now}</b></p>
        {card.chosen ? <Chosen>{card.chosen === "always" ? "Remembered for all posts" : "Only for this post"}</Chosen>
          : open && <div className="post-options">{choice("always", "Remember for all posts")}{choice("post", "Only this post")}</div>}
      </section>
    );
    case "consent": return (
      <section className="post-card" aria-label="May this photo be published">
        <Pictures post={post} assetIds={card.assetIds} />
        {card.chosen ? <Chosen>{card.chosen === "yes" ? "They agreed" : "Left out"}</Chosen>
          : open && <div className="post-options">{choice("yes", "Yes, they agreed")}{choice("no", "No, leave it out")}</div>}
      </section>
    );
    case "change": return card.undone ? <Chosen>Undone</Chosen> : open && <Button variant="plain" small icon="undo" disabled={busy} onClick={() => undo(card.changeId)}>Undo this change</Button>;
    case "ready": return null;
    case "failed": return open && choice("retry", "Try again");
  }
}
