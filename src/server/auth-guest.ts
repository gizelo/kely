import { randomBytes, randomUUID } from "node:crypto";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint, sensitiveSessionMiddleware } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { z } from "zod";
import { transaction } from "./db";
import { studioCodesEnabled, studioGuestEnabled, studioSignupEnabled } from "./studio/env";

const expired = () => new APIError("CONFLICT", {
  code: "GUEST_CHANGED",
  message: "This guest session has changed. Reload the page or sign in with the email you used.",
});

/** Keep the same owner across all businesses, files, usage and in-flight work. Never merge by email. */
export const guestAccount = () => ({
  id: "guest-account",
  endpoints: {
    upgradeGuest: createAuthEndpoint("/upgrade-guest", {
      method: "POST",
      use: [sensitiveSessionMiddleware],
      body: z.object({
        email: z.string().trim().toLowerCase().max(254).pipe(z.email()).refine(value => !value.endsWith(".invalid")),
        password: z.string().min(10).max(128),
      }).strict(),
    }, async ctx => {
      if (!studioSignupEnabled() || !studioGuestEnabled() || studioCodesEnabled()) {
        throw new APIError("FORBIDDEN", { code: "SIGNUP_CLOSED", message: "Account creation is currently closed." });
      }
      const { session, user } = ctx.context.session;
      if (!("isAnonymous" in user && user.isAnonymous)) throw expired();
      const { email, password } = ctx.body;
      const hash = await ctx.context.password.hash(password);
      const name = email.split("@")[0].slice(0, 100);
      const token = randomBytes(32).toString("base64url");
      const now = new Date();
      const expiresAt = new Date(now.getTime() + ctx.context.sessionConfig.expiresIn * 1000);
      try {
        await transaction(async client => {
          // A second tab cannot overwrite the winning credential. A collision rolls back everything.
          const owner = await client.query(
            'UPDATE "user" SET email=$2, name=$3, email_verified=false, is_anonymous=false, updated_at=$4 WHERE id=$1 AND is_anonymous',
            [user.id, email, name, now],
          );
          if (!owner.rowCount) throw expired();
          await client.query(
            "INSERT INTO account(id,user_id,account_id,provider_id,password) VALUES($1,$2,$2,'credential',$3)",
            [randomUUID(), user.id, hash],
          );
          // An old guest cookie must never open the newly registered account.
          const rotated = await client.query(
            "UPDATE session SET token=$4, expires_at=$5, updated_at=$6 WHERE id=$1 AND user_id=$2 AND token=$3 AND expires_at>now()",
            [session.id, user.id, session.token, token, expiresAt, now],
          );
          if (!rotated.rowCount) throw expired();
          await client.query("DELETE FROM session WHERE user_id=$1 AND id<>$2", [user.id, session.id]);
        });
      } catch (error) {
        if (error instanceof APIError) throw error;
        if ((error as { constraint?: string }).constraint === "user_email_key") {
          throw new APIError("CONFLICT", { code: "EMAIL_ALREADY_EXISTS", message: "That email is in use. Try another email to keep this work separate." });
        }
        throw new APIError("INTERNAL_SERVER_ERROR", { code: "SIGNUP_UNAVAILABLE", message: "We couldn't save your account. Please try again." });
      }
      const registered = { ...user, name, email, isAnonymous: false, emailVerified: false, updatedAt: now };
      await setSessionCookie(ctx, { user: registered, session: { ...session, token, expiresAt, updatedAt: now } });
      return ctx.json({ ok: true });
    }),
  },
}) satisfies BetterAuthPlugin;
