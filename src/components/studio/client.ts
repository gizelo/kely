import type {
  AnalyzeBrandRequest, Asset, AssetResponse, Brand, BrandIdeasResponse, BrandResponse, BrandListResponse, CreateBrandRequest, CreatePostRequest, ExportFormat,
  Platform, PostListResponse, PostStyle, PostResponse, RenderRequest, SendMessageRequest, UpdateAssetRequest, UpdateBrandRequest,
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

async function send<T>(method: "GET" | "POST" | "PATCH" | "DELETE", path: string, body?: unknown): Promise<T> {
  const isForm = body instanceof FormData;
  const response = await fetch(path, {
    method,
    credentials: "same-origin",
    cache: "no-store",
    headers: body === undefined || isForm ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
  }).catch(() => null);
  if (!response) throw new StudioRequestError(0, "unreachable", UNREACHABLE);
  return answer<T>(response.status, await response.json().catch(() => null));
}

function answer<T>(status: number, value: { error?: { code?: string; message?: string }; code?: string; message?: string } | null): T {
  if (status < 200 || status > 299) {
    // Better Auth answers with { code, message } at the top level; the studio API nests it under `error`.
    throw new StudioRequestError(status, value?.error?.code ?? value?.code ?? "request_failed", value?.error?.message ?? value?.message ?? UNREACHABLE);
  }
  return value as T;
}

/** `fetch` cannot say how much of a file has been sent. */
function upload<T>(path: string, form: FormData, onProgress: (share: number) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", path);
    request.responseType = "json";
    request.upload.onprogress = event => { if (event.lengthComputable) onProgress(event.loaded / event.total); };
    request.onerror = () => reject(new StudioRequestError(0, "unreachable", UNREACHABLE));
    request.onload = () => { try { resolve(answer<T>(request.status, request.response)); } catch (failure) { reject(failure); } };
    request.send(form);
  });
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
  signIn: (input: { email: string; password: string; leaveGuest?: true }) => send<unknown>("POST", "/api/auth/sign-in/email", input),
  signInWithCode: (code: string) => send<unknown>("POST", "/api/auth/sign-in/code", { code }),
  signOut: () => send<unknown>("POST", "/api/auth/sign-out", {}),
  rename: (name: string) => send<unknown>("POST", "/api/auth/update-user", { name }),
  changePassword: (input: { currentPassword: string; newPassword: string }) => send<unknown>("POST", "/api/auth/change-password", { ...input, revokeOtherSessions: true }),
  /** Starts a guest account bound to this browser; a visitor who already has a session keeps it. */
  startGuest: () => send<unknown>("POST", "/api/auth/sign-in/anonymous", {}),

  listBrands: () => send<BrandListResponse>("GET", studio("brands")),
  createBrand: (input: CreateBrandRequest) => send<{ brand: Brand }>("POST", studio("brands"), input),
  getBrand: (brandId: string) => send<BrandResponse>("GET", studio(`brands/${brandId}`)),
  suggestIdeas: (brandId: string) => send<BrandIdeasResponse>("POST", studio(`brands/${brandId}/ideas`), {}),
  updateBrand: (brandId: string, input: UpdateBrandRequest) => send<BrandResponse>("PATCH", studio(`brands/${brandId}`), input),
  deleteBrand: (brandId: string) => send<unknown>("DELETE", studio(`brands/${brandId}`)),
  analyzeBrand: (brandId: string, input: AnalyzeBrandRequest = {}) => send<BrandResponse>("POST", studio(`brands/${brandId}/analyze`), input),
  uploadBrandImage: (brandId: string, kind: "logo" | "photo", file: File) => send<{ asset: Asset } & BrandResponse>("POST", studio(`brands/${brandId}/assets`), fileForm(file, { kind })),
  listReferences: (brandId: string) => send<ReferencesView>("GET", studio(`brands/${brandId}/references`)),
  uploadReference: (brandId: string, file: File) => send<ReferencesView>("POST", studio(`brands/${brandId}/references`), fileForm(file, {})),
  readPostStyle: (brandId: string) => send<ReferencesView>("POST", studio(`brands/${brandId}/post-style`), {}),
  updateAsset: (assetId: string, input: UpdateAssetRequest) => send<AssetResponse>("PATCH", studio(`assets/${assetId}`), input),

  listPosts: (brandId: string) => send<PostListResponse>("GET", studio(`posts?${new URLSearchParams({ brandId })}`)),
  /** With `wait` Kely starts only when the first message arrives, so photos can be added before it. */
  createPost: (input: CreatePostRequest & { url?: string; wait?: true }) => send<PostResponse>("POST", studio("posts"), input),
  getPost: (postId: string) => send<PostResponse>("GET", studio(`posts/${postId}`)),
  updatePost: (postId: string, input: { platform: Platform }) => send<PostResponse>("PATCH", studio(`posts/${postId}`), input),
  sendMessage: (postId: string, input: SendMessageRequest) => send<PostResponse>("POST", studio(`posts/${postId}/messages`), input),
  /** The same post for another network: a new post, which the answer holds. */
  makeVersion: (postId: string, platform: Platform) => send<PostResponse>("POST", studio(`posts/${postId}/version`), { platform }),
  updateText: (postId: string, text: string, was?: string) => send<PostResponse>("PATCH", studio(`posts/${postId}/text`), { text, was }),
  render: (postId: string, input: RenderRequest = {}) => send<PostResponse>("POST", studio(`posts/${postId}/render`), input),
  undoChange: (postId: string, changeId: string) => send<PostResponse>("POST", studio(`posts/${postId}/undo`), { changeId }),
  /** `said` are the words sent with the picture; they tell what it is for. `onProgress` gets the share sent, 0 to 1. */
  uploadPostImage: (postId: string, file: File, said: string, onProgress: (share: number) => void) => upload<PostResponse & { asset: Asset }>(studio(`posts/${postId}/assets`), fileForm(file, { said }), onProgress),
  hidePostImage: (postId: string, assetId: string) => send<PostResponse>("PATCH", studio(`posts/${postId}/assets`), { assetId, hidden: true }),
  exportUrl: (postId: string, format: ExportFormat, slide?: number) => studio(`posts/${postId}/export?format=${format}${slide === undefined ? "" : `&slide=${slide}`}`),
};

/** False for a damaged file, before anything is created or sent. */
export const isReadablePhoto = (file: File) => createImageBitmap(file).then(bitmap => { bitmap.close(); return true; }, () => false);

export const messageOf = (failure: unknown) => (failure instanceof Error ? failure.message : UNREACHABLE);
