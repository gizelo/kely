import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { anonymous } from "better-auth/plugins/anonymous";
import { accessCode } from "./access-code-plugin";
import { guestAccount } from "./auth-guest";
import { config, localAuthSecret } from "./config";
import { db } from "./db";
import * as schema from "./db/schema";
import { studioSignupEnabled } from "./studio/env";

export const auth = betterAuth({
  appName: "Kely",
  baseURL: config.baseUrl,
  secret: localAuthSecret(),
  telemetry: { enabled: false },
  trustedOrigins: config.origins,
  database: drizzleAdapter(db, { provider: "pg", schema }),
  emailAndPassword: { enabled: true, minPasswordLength: 10, requireEmailVerification: false, disableSignUp: !studioSignupEnabled() },
  // The guest endpoint is opened only by KELY_STUDIO_GUEST in the auth route. A guest's brands and posts reference the
  // user row without cascade, so the row is never deleted, not even when the guest later signs in with an email.
  plugins: [anonymous({ disableDeleteAnonymousUser: true, emailDomainName: "guest.kely.invalid", generateName: () => "Guest" }), accessCode(), guestAccount()],
  // The auth route limits code sign-ins and studio/guest.ts guest creation, both per client; Better Auth's in-memory limiter would pool every visitor behind a
  // proxy into one 3-per-10-seconds bucket, because it reads no client address from a multi-entry X-Forwarded-For.
  rateLimit: { customRules: { "/sign-in/anonymous": false, "/sign-in/code": false } },
  advanced: { useSecureCookies: config.cloud },
});
