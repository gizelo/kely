import assert from "node:assert/strict";
import test from "node:test";
import { POST } from "../src/app/api/auth/[...all]/route";
import { clientRateKey } from "../src/server/rate-limit";
import { allowedLocalHost } from "../src/server/request-boundary";

test("email sign-up is closed server-side unless KELY_STUDIO_SIGNUP opens it", async () => {
  const response = await POST(new Request("http://localhost:3130/api/auth/sign-up/email", {
    method: "POST",
    headers: { host: "localhost:3130", origin: "http://localhost:3130", "content-type": "application/json" },
    body: JSON.stringify({ email: "new@example.test", name: "New", password: "password-long-enough" }),
  }));
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { message: "Account creation is currently closed." });
});

test("client limiter uses the proxy-appended address rather than a spoofable first value", () => {
  const request = new Request("http://localhost:3130", { headers: { "x-forwarded-for": "spoofed, 203.0.113.8" } });
  assert.equal(clientRateKey("sign-in", request), clientRateKey("sign-in", new Request("http://localhost:3130", { headers: { "x-real-ip": "203.0.113.8" } })));
});

test("behind further trusted proxies the client is counted that many entries before the last", () => {
  process.env.KELY_TRUSTED_PROXY_HOPS = "1";
  try {
    const behind = new Request("http://localhost:3130", { headers: { "x-forwarded-for": "spoofed, 203.0.113.8, 172.68.0.1" } });
    const otherEdge = new Request("http://localhost:3130", { headers: { "x-forwarded-for": "203.0.113.8, 172.68.9.9" } });
    assert.equal(clientRateKey("sign-in", behind), clientRateKey("sign-in", otherEdge));
  } finally {
    delete process.env.KELY_TRUSTED_PROXY_HOPS;
  }
});

test("host check reads the raw Host header rather than the request URL", () => {
  assert.equal(allowedLocalHost(new Request("http://localhost:3130/api/studio/brands", { headers: { host: "foreign.example:3130" } })), false);
  assert.equal(allowedLocalHost(new Request("http://localhost:3130/api/studio/brands", { headers: { host: "localhost:3130" } })), true);
});
