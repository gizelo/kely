import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { z } from "zod";
import { redeemAccessCode } from "./studio/access-code";

/** POST /sign-in/code. A personal code opens its account on any device; the route decides whether codes are accepted at all. */
export const accessCode = () => ({
  id: "access-code",
  endpoints: {
    signInCode: createAuthEndpoint("/sign-in/code", { method: "POST", body: z.object({ code: z.string().max(100) }).strict() }, async ctx => {
      const userId = await redeemAccessCode(ctx.body.code);
      const user = userId ? await ctx.context.internalAdapter.findUserById(userId) : null;
      if (!user) throw new APIError("UNAUTHORIZED", { code: "CODE_INVALID", message: "That code doesn't work. Check it for typos, or ask whoever gave it to you." });
      const session = await ctx.context.internalAdapter.createSession(user.id);
      await setSessionCookie(ctx, { session, user });
      return ctx.json({ ok: true });
    }),
  },
}) satisfies BetterAuthPlugin;
