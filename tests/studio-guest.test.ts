import assert from "node:assert/strict";
import { test } from "node:test";
import { guestClientKey } from "../src/server/studio/guest";

const key = (forwarded: string) => guestClientKey(new Request("http://localhost/", { headers: { "x-forwarded-for": forwarded } }));

test("the guest limit counts an IPv6 client by its /64 and a mapped IPv4 address as itself", () => {
  assert.equal(key("2001:db8:1:2::1"), key("2001:0db8:0001:0002:ffff::9"));
  assert.notEqual(key("2001:db8:1:2::1"), key("2001:db8:1:3::1"));
  assert.equal(key("::ffff:203.0.113.4"), key("203.0.113.4"));
  assert.equal(key("198.51.100.7, 203.0.113.4"), key("203.0.113.4"));
});
