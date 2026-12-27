import type {
  AnalyzeBrandRequest, AnotherVersionRequest, Answer, Asset, AssetResponse, Brand, BrandResponse, BrandListResponse, CreateBrandRequest, CreatePostRequest, ExportFormat,
  IllustrationQuote, IllustrationRequest, PostJob, PostListResponse, PostStyle, PostResponse, RenderRequest, UpdateAssetRequest, UpdateBrandRequest,
} from "../../shared/studio";

/** GET/POST brands/:id/references and POST brands/:id/post-style. */
export type ReferencesView = { references: Asset[]; postStyle: PostStyle | null; stale: boolean };

export const UPLOAD_LIMIT_BYTES = 10 * 1024 * 1024;
export const PHOTO_TYPES = "image/png,image/jpeg,image/webp";
export const LOGO_TYPES = "image/png,image/jpeg,image/webp,image/svg+xml";

export class StudioRequestError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

const UNREACHABLE = "Kely couldn't be reached. Your saved work is still there; try again in a moment.";

async function send<T>(method: "GET" | "POST" | "PATCH", path: string, body?: unknown): Promise<T> {
  const isForm = body instanceof FormData;
  const response = await fetch(path, {
    method,
    credentials: "same-origin",
    cache: "no-store",
    headers: body === undefined || isForm ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
  }).catch(() => null);
  if (!response) throw new StudioRequestError(0, "unreachable", UNREACHABLE);
  const value = await response.json().catch(() => null);
  if (!response.ok) {
    const error = value?.error;
    // Better Auth answers with { code, message } at the top level; the studio API nests it under `error`.
    throw new StudioRequestError(response.status, error?.code ?? value?.code ?? "request_failed", error?.message ?? value?.message ?? UNREACHABLE);
  }
  return value as T;
}

function fileForm(file: File, fields: Record<string, string>): FormData {
  if (file.size > UPLOAD_LIMIT_BYTES) throw new StudioRequestError(413, "body_too_large", `${file.name} is larger than 10 MB. Add PNG, JPEG or WebP pictures up to 10 MB.`);
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  form.set("file", file);
  return form;
}

const studio = (path: string) => `/api/studio/${path}`;

/** The one client for the studio API and the account endpoints it needs. */
export const api = {
  requestAccess: () => send<unknown>("POST", studio("membership"), {}),
  upgradeGuest: (input: {email: string; password: string}) => send<unknown>("POST", "/api/auth/upgrade-guest", input),
  signUp: (input: { name: string; email: string; password: string }) => send<unknown>("POST", "/api/auth/sign-up/email", input),
  signIn: (input: { email: string; password: string }) => send<unknown>("POST", "/api/auth/sign-in/email", input),
  signInWithCode: (code: string) => send<unknown>("POST", "/api/auth/sign-in/code", { code }),
  signOut: () => send<unknown>("POST", "/api/auth/sign-out", {}),
  /** Starts a guest account bound to this browser; a visitor who already has a session keeps it. */
  startGuest: () => send<unknown>("POST", "/api/auth/sign-in/anonymous", {}),

  listBrands: () => send<BrandListResponse>("GET", studio("brands")),
  createBrand: (input: CreateBrandRequest) => send<{ brand: Brand }>("POST", studio("brands"), input),
  getBrand: (brandId: string) => send<BrandResponse>("GET", studio(`brands/${brandId}`)),
  updateBrand: (brandId: string, input: UpdateBrandRequest) => send<BrandResponse>("PATCH", studio(`brands/${brandId}`), input),
  analyzeBrand: (brandId: string, input: AnalyzeBrandRequest = {}) => send<BrandResponse>("POST", studio(`brands/${brandId}/analyze`), input),
  uploadBrandImage: (brandId: string, kind: "logo" | "photo", file: File) => send<{ asset: Asset } & BrandResponse>("POST", studio(`brands/${brandId}/assets`), fileForm(file, { kind })),
  listReferences: (brandId: string) => send<ReferencesView>("GET", studio(`brands/${brandId}/references`)),
  uploadReference: (brandId: string, file: File) => send<ReferencesView>("POST", studio(`brands/${brandId}/references`), fileForm(file, {})),
  readPostStyle: (brandId: string) => send<ReferencesView>("POST", studio(`brands/${brandId}/post-style`), {}),
  updateAsset: (assetId: string, input: UpdateAssetRequest) => send<AssetResponse>("PATCH", studio(`assets/${assetId}`), input),

  listPosts: (brandId: string) => send<PostListResponse>("GET", studio(`posts?${new URLSearchParams({ brandId })}`)),
  createPost: (input: CreatePostRequest) => send<PostResponse>("POST", studio("posts"), input),
  getPost: (postId: string) => send<PostResponse>("GET", studio(`posts/${postId}`)),
  updatePost: (postId: string, job: PostJob) => send<PostResponse>("PATCH", studio(`posts/${postId}`), { job }),
  prepareQuestions: (postId: string) => send<PostResponse>("POST", studio(`posts/${postId}/questions`), {}),
  swapQuestion: (postId: string, questionId: string) => send<PostResponse>("POST", studio(`posts/${postId}/questions/${questionId}/swap`), {}),
  anotherVersion: (postId: string, input: AnotherVersionRequest = {}) => send<PostResponse>("POST", studio(`posts/${postId}/variants`), input),
  saveAnswers: (postId: string, answers: Answer[]) => send<PostResponse>("POST", studio(`posts/${postId}/answers`), { answers }),
  generate: (postId: string) => send<PostResponse>("POST", studio(`posts/${postId}/generate`), {}),
  choose: (postId: string, variantId: string, withPictures: boolean) => send<PostResponse>("POST", studio(`posts/${postId}/choose`), { variantId, withPictures }),
  updateText: (postId: string, text: string, was?: string) => send<PostResponse>("PATCH", studio(`posts/${postId}/text`), { text, was }),
  render: (postId: string, input: RenderRequest = {}) => send<PostResponse>("POST", studio(`posts/${postId}/render`), input),
  illustrationQuote: (postId: string) => send<{ quote: IllustrationQuote }>("GET", studio(`posts/${postId}/illustration`)),
  generateIllustration: (postId: string, input: IllustrationRequest) => send<PostResponse>("POST", studio(`posts/${postId}/illustration`), input),
  /** Changes the drawn slides as asked in the owner's words; one paid call, a limited number per post. */
  undoChange: (postId: string) => send<PostResponse>("POST", studio(`posts/${postId}/undo`), {}),
  reviseCaption: (postId: string, request: string) => send<PostResponse>("POST", studio(`posts/${postId}/revise-caption`), { request }),
  reviseSlides: (postId: string, request: string, slide: number | null, assetId?: string) => send<PostResponse>("POST", studio(`posts/${postId}/revise-slides`), { request, slide: slide ?? undefined, assetId }),
  uploadPostImage: (postId: string, file: File) => send<PostResponse & {asset: Asset}>("POST", studio(`posts/${postId}/assets`), fileForm(file, {})),
  hidePostImage: (postId: string, assetId: string) => send<PostResponse>("PATCH", studio(`posts/${postId}/assets`), { assetId, hidden: true }),
  exportUrl: (postId: string, format: ExportFormat, slide?: number) => studio(`posts/${postId}/export?format=${format}${slide === undefined ? "" : `&slide=${slide}`}`),
};

/** False for a damaged file, before anything is created or sent. */
export const isReadablePhoto = (file: File) => createImageBitmap(file).then(bitmap => { bitmap.close(); return true; }, () => false);

export const messageOf = (failure: unknown) => (failure instanceof Error ? failure.message : UNREACHABLE);
