import { PLATFORMS } from "../../../shared/studio";
import { Icon, PLATFORM_ICON } from "../icons";
import { titleOf, type PostVM } from "../view";

export const POST_STAGES = ["Idea", "Details", "Text", "Slides"] as const;
export type PostStage = (typeof POST_STAGES)[number];

/** The post's title and where it stands between the idea and the slides. A finished stage opens when `open` has a way to it. */
export function PostHead({ post, at, done, open }: { post: PostVM; at: PostStage; done: boolean; open: Partial<Record<PostStage, () => void>> }) {
  const now = POST_STAGES.indexOf(at);
  return (
    <div className="k-head">
      <h1><Icon name={PLATFORM_ICON[post.platform]} size={26} /><span className="k-visually-hidden">{PLATFORMS[post.platform]} post: </span>{titleOf(post)}</h1>
      <ol className="k-path" aria-label="Stages of this post">
        {POST_STAGES.map((stage, index) => {
          const state = index < now || (done && index === now) ? "done" : index === now ? "now" : "todo";
          const go = open[stage];
          const face = <><i aria-hidden="true">{state === "done" ? <Icon name="check" size={16} /> : index + 1}</i>{stage}</>;
          return (
            <li key={stage} className={`is-${state}`} aria-current={index === now ? "step" : undefined}>
              {go && index !== now ? <button type="button" onClick={go}>{face}</button> : <span>{face}</span>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
