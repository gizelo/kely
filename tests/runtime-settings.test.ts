import assert from "node:assert/strict";
import { test } from "node:test";
import { runtimeSettings } from "../src/server/runtime-settings";

test("cloud requires one exact HTTPS origin and a persistent secret, without a localhost fallback", () => {
  const env = { KELY_RUNTIME: "cloud", KELY_BASE_URL: "https://kely-beta.example.test", KELY_DATABASE_URL: "postgresql://fixture", KELY_AUTH_SECRET: "fixture-secret-not-a-real-credential-123" };
  assert.deepEqual(runtimeSettings(env), { cloud: true, baseUrl: env.KELY_BASE_URL, origins: [env.KELY_BASE_URL] });
  assert.throws(() => runtimeSettings({ ...env, KELY_BASE_URL: "http://localhost:3130" }));
  assert.throws(() => runtimeSettings({ ...env, KELY_BASE_URL: `${env.KELY_BASE_URL}/arbitrary` }));
  assert.throws(() => runtimeSettings({ ...env, KELY_AUTH_SECRET: undefined }));
  assert.throws(() => runtimeSettings({ ...env, KELY_AUTH_SECRET: "too-short" }));
  assert.throws(() => runtimeSettings({ ...env, KELY_DATABASE_URL: undefined }));
});
