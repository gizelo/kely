import type {
  AnalyzeBrandRequest, AnswersRequest, AssetResponse, BrandListResponse, BrandResponse, CreateBrandRequest, CreatePostRequest, PostListResponse, PostResponse,
  RenderRequest, SpendResponse, UpdateAssetRequest, UpdateBrandRequest,
} from "../../shared/studio";

export class StudioRequestError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

async function call<T>(method: "GET" | "POST" | "PATCH", path: string, body?: unknown): Promise<T> {
  const response = await fetch(`/api/studio/${path}`, {
    method,
    credentials: "same-origin",
    cache: "no-store",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const value = await response.json().catch(() => null);
  if (!response.ok) throw new StudioRequestError(response.status, value?.error?.code ?? "request_failed", value?.error?.message ?? "The studio could not be reached. Your saved work is still there.");
  return value as T;
}

export const studioApi = {
  listBrands: () => call<BrandListResponse>("GET", "brands"),
  createBrand: (input: CreateBrandRequest) => call<BrandResponse>("POST", "brands", input),
  getBrand: (brandId: string) => call<BrandResponse>("GET", `brands/${brandId}`),
  updateBrand: (brandId: string, input: UpdateBrandRequest) => call<BrandResponse>("PATCH", `brands/${brandId}`, input),
  analyzeBrand: (brandId: string, input: AnalyzeBrandRequest = {}) => call<BrandResponse>("POST", `brands/${brandId}/analyze`, input),
  updateAsset: (assetId: string, input: UpdateAssetRequest) => call<AssetResponse>("PATCH", `assets/${assetId}`, input),
  listPosts: (brandId?: string) => call<PostListResponse>("GET", brandId ? `posts?brandId=${encodeURIComponent(brandId)}` : "posts"),
  createPost: (input: CreatePostRequest) => call<PostResponse>("POST", "posts", input),
  getPost: (postId: string) => call<PostResponse>("GET", `posts/${postId}`),
  prepareQuestions: (postId: string) => call<PostResponse>("POST", `posts/${postId}/questions`, {}),
  saveAnswers: (postId: string, input: AnswersRequest) => call<PostResponse>("POST", `posts/${postId}/answers`, input),
  generate: (postId: string) => call<PostResponse>("POST", `posts/${postId}/generate`, {}),
  choose: (postId: string, variantId: string) => call<PostResponse>("POST", `posts/${postId}/choose`, { variantId }),
  updateText: (postId: string, text: string) => call<PostResponse>("PATCH", `posts/${postId}/text`, { text }),
  render: (postId: string, input: RenderRequest = {}) => call<PostResponse>("POST", `posts/${postId}/render`, input),
  exportUrl: (postId: string, format: "png" | "zip" | "pdf" | "caption", slide?: number) => `/api/studio/posts/${postId}/export?format=${format}${slide === undefined ? "" : `&slide=${slide}`}`,
  spend: () => call<SpendResponse>("GET", "spend"),
};
