import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/server/auth";
import { allowedLocalHost, allowedRequestOrigin, localHostDenied } from "@/server/request-boundary";
import { config } from "@/server/config";
import { accessRateKey, clientRateKey, enforceRateLimit } from "@/server/rate-limit";
import { AppError } from "@/server/errors";
import { studioCodesEnabled, studioGuestEnabled, studioSignupEnabled } from "@/server/studio/env";
import { grantGuest, guestClientKey } from "@/server/studio/guest";
import { pruneUnreachableGuestsOccasionally } from "@/server/studio/retention";

const handlers = toNextJsHandler(auth);

function replay(request: Request, body: string) {
  return new Request(request.url, { method: request.method, headers: request.headers, body });
}

export function GET(request: Request) {
  return allowedLocalHost(request) ? handlers.GET(request) : localHostDenied();
}

const GUEST_PATH = "/api/auth/sign-in/anonymous";
const CODE_PATH = "/api/auth/sign-in/code";
const RENAME_PATH = "/api/auth/update-user";
const PASSWORD_PATH = "/api/auth/change-password";

function failure(error: unknown) {
  if (!(error instanceof AppError)) {
    const failure = error as { name?: unknown; message?: unknown; code?: unknown };
    console.error("Kely account access failed.", {
      name: typeof failure?.name === "string" ? failure.name : "UnknownError",
      code: typeof failure?.code === "string" ? failure.code : undefined,
    });
  }
  return Response.json({ code: error instanceof AppError ? error.code : "unavailable", message: error instanceof AppError ? error.message : "Account access is temporarily unavailable." }, { status: error instanceof AppError ? error.status : 503 });
}

/** A visitor who already has any session keeps it: a guest is never minted over a signed-in account or another guest. */
async function startGuest(request: Request) {
  if (!studioGuestEnabled()) return Response.json({ code: "GUEST_CLOSED", message: "Trying Kely without an account is closed on this server." }, { status: 403 });
  try {
    if (await auth.api.getSession({ headers: request.headers })) return Response.json({ existing: true });
    await grantGuest(guestClientKey(request));
    pruneUnreachableGuestsOccasionally();
    // The endpoint takes no input, so the visitor's body is never read.
    const headers = new Headers(request.headers);
    headers.delete("content-length");
    headers.set("content-type", "application/json");
    return await handlers.POST(new Request(request.url, { method: "POST", headers, body: "{}" }));
  } catch (error) {
    return failure(error);
  }
}

async function signInWithCode(request: Request) {
  if (!studioCodesEnabled()) return Response.json({ code: "CODES_CLOSED", message: "Codes are not used on this server." }, { status: 403 });
  try {
    await enforceRateLimit(clientRateKey("code", request), 10);
    await enforceRateLimit("code-global", 60);
    const body = await readSmallBody(request);
    return body === null ? tooLarge() : await handlers.POST(replay(request, body));
  } catch (error) {
    return failure(error);
  }
}

/** The signed-in person's own name and password. The library would also take a picture with the name, so only the name goes on. */
async function changeAccount(request: Request, pathname: string) {
  try {
    await enforceRateLimit(clientRateKey("account", request), 10);
    const body = await readSmallBody(request);
    if (body === null) return tooLarge();
    if (pathname !== RENAME_PATH) return await handlers.POST(replay(request, body));
    let name: unknown;
    try { name = JSON.parse(body)?.name; } catch { /* Refused below. */ }
    if (typeof name !== "string" || !name.trim() || name.length > 100) return Response.json({ message: "Enter a name of up to 100 characters." }, { status: 400 });
    return await handlers.POST(replay(request, JSON.stringify({ name: name.trim() })));
  } catch (error) {
    return failure(error);
  }
}

const tooLarge = () => Response.json({ message: "Request too large." }, { status: 413 });

/** The body as text, or null above 8 KB. */
async function readSmallBody(request: Request): Promise<string | null> {
  const reader = request.body?.getReader();
  let size = 0;
  const chunks: Uint8Array[] = [];
  while (reader) {
    const next = await reader.read();
    if (next.done) break;
    size += next.value.byteLength;
    if (size > 8192) { await reader.cancel(); return null; }
    chunks.push(next.value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function POST(request: Request) {
  if (!allowedLocalHost(request) || !allowedRequestOrigin(request)) return localHostDenied();
  const pathname = new URL(request.url).pathname;
  if (pathname === GUEST_PATH) return startGuest(request);
  if (pathname === CODE_PATH) return signInWithCode(request);
  if (pathname === RENAME_PATH || pathname === PASSWORD_PATH) return changeAccount(request, pathname);
  const isSignUp = pathname === "/api/auth/sign-up/email";
  const isUpgrade = pathname === "/api/auth/upgrade-guest";
  if (((isSignUp || isUpgrade) && (!studioSignupEnabled() || studioCodesEnabled())) || (isUpgrade && !studioGuestEnabled())) {
    return Response.json({ message: "Account creation is currently closed." }, { status: 403 });
  }
  const isEmail = pathname === "/api/auth/sign-in/email" || isSignUp;
  if (!config.cloud && !isUpgrade && !isEmail) return handlers.POST(request);
  if (!isEmail && !isUpgrade && pathname !== "/api/auth/sign-out") return localHostDenied();
  try {
    const body = await readSmallBody(request);
    if (body === null) return tooLarge();
    let forwarded = body;
    if (isEmail || isUpgrade) {
      let input;
      try { input = JSON.parse(body); } catch { return Response.json({ message: "Check your sign-in details." }, { status: 400 }); }
      if (typeof input?.email !== "string" || input.email.length > 254) return Response.json({ message: "Check your sign-in details." }, { status: 400 });
      await enforceRateLimit(accessRateKey("sign-in", input.email), 10);
      await enforceRateLimit(clientRateKey("sign-in", request), 30);
      await enforceRateLimit("sign-in-global", 300);
      // `leaveGuest` is the visitor’s own choice on the sign-in page, which says the guest work stays behind.
      const { leaveGuest, ...fields } = input;
      forwarded = JSON.stringify(fields);
      if (isEmail && (isSignUp || leaveGuest !== true) && (await auth.api.getSession({ headers: request.headers }))?.user.isAnonymous) {
        return Response.json({ code: "SAVE_GUEST_FIRST", message: "Save this guest workspace before switching accounts." }, { status: 409 });
      }
    }
    return handlers.POST(replay(request, forwarded));
  } catch (error) {
    return failure(error);
  }
}
