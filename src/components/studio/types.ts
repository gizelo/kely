import type { Brand, BrandResponse, PostResponse, PostView } from "../../shared/studio";

/**
 * Props every post panel receives from the workspace. `update` runs one request, applies the returned post,
 * shows any error and resumes polling; a panel never keeps its own copy of the post.
 */
export type PostPanelProps = {
  post: PostView;
  brand: Brand;
  busy: boolean;
  update: (work: () => Promise<PostResponse>) => Promise<void>;
};

export type BrandPanelProps = {
  brand: Brand;
  busy: boolean;
  update: (work: () => Promise<BrandResponse>) => Promise<void>;
};
