"use client";

import { Icon } from "../icons";
import { BrandMark, Problem } from "../ui";
import { calendarDay, currentThings, dayOf, isMaking, makingLine, siteHost, titleOf, withoutGaps, type AssetVM, type BrandRef, type PostVM } from "../view";
import { SourceLink } from "./cards";

/** The owner's photos and the ones Kely found for this very post. */
const picturesOf = (post: PostVM): AssetVM[] => post.assets.filter(asset => (asset.kind === "photo" || asset.kind === "image") && !asset.meta.hidden && !asset.meta.from && !asset.meta.use);

/** The post while it is being made: its caption as soon as there is one, and a quiet place where the picture will come. */
export function Making({ post, brand }: { post: PostVM; brand: BrandRef }) {
  const making = isMaking(post);
  const text = withoutGaps(post.finalText ?? post.draft?.text ?? "");
  const [picture] = picturesOf(post);
  return (
    <div className="post-making">
      <div className="post-byline"><BrandMark brand={brand} /><b>{brand.name}</b></div>
      <div className={`post-canvas${making ? " is-making" : ""}`}>
        {picture && <img src={picture.url} alt={picture.meta.subject || picture.meta.label || "Photo for this post"} />}
        <div role="status">
          <b>{making ? makingLine(post) : "The picture isn’t made yet"}</b>
          {making && <span>It takes a minute or two. You can close this page.</span>}
        </div>
      </div>
      {text ? <p className="post-text">{text}</p> : <div className="k-bones" aria-hidden="true"><i /><i /><i style={{ width: "68%" }} /></div>}
    </div>
  );
}

/** Before anything is made: what Kely has to work with. */
export function Gathered({ post, brand }: { post: PostVM; brand: BrandRef }) {
  const pictures = picturesOf(post);
  const today = new Date().toISOString().slice(0, 10);
  if (!pictures.length && !post.sources.length) return (
    <div className="post-paper">
      <div className="post-byline"><BrandMark brand={brand} /><b>{brand.name}</b></div>
      <strong>{titleOf(post)}</strong>
      <div className="k-bones" aria-hidden="true"><i /><i /><i style={{ width: "68%" }} /></div>
    </div>
  );
  return (
    <div className="post-making">
      <h2>What I have so far</h2>
      {pictures.length > 0 && <div className="post-pictures">{pictures.slice(0, 6).map(({ id, url, meta }) => <img key={id} src={url} alt={meta.subject || meta.label || "Photo for this post"} />)}</div>}
      {post.sources.length > 0 && <ul className="post-sources">{post.sources.map(source => (
        <li key={source.id}>
          <SourceLink url={source.url}>{source.title || siteHost(source.url)}</SourceLink>
          {source.opened ? <small suppressHydrationWarning>{siteHost(source.url)}, checked {dayOf(source.checkedAt)}</small>
            : <Problem small live={false}>This page didn’t open, so I won’t rely on it.</Problem>}
          {currentThings([source], today).slice(0, 4).map((thing, index) => <p key={index}><Icon name="check" size={15} /><span>{thing.claim}{thing.ends && <small>until {calendarDay(thing.ends)}</small>}</span></p>)}
        </li>
      ))}</ul>}
    </div>
  );
}
