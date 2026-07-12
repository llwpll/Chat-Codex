import test from "node:test";
import assert from "node:assert/strict";
import {
  OPENCLAW_WEIXIN_REFERENCE_VERSION,
  WeixinApiClient,
  classifyWeixinFetchError,
  redactWeixinUrl,
  type FetchLike,
} from "../../src/channels/weixin/weixin-api.js";

test("Weixin API defaults to the openclaw-weixin 2.4.6 reference", () => {
  assert.equal(OPENCLAW_WEIXIN_REFERENCE_VERSION, "2.4.6");
});

test("classifyWeixinFetchError distinguishes common network failures", () => {
  const dns = new Error("fetch failed", { cause: Object.assign(new Error("getaddrinfo ENOTFOUND"), { code: "ENOTFOUND" }) });
  const refused = new Error("fetch failed", { cause: Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }) });
  const timeout = Object.assign(new Error("aborted"), { name: "AbortError" });
  const tls = new Error("fetch failed", { cause: Object.assign(new Error("certificate failure"), { code: "DEPTH_ZERO_SELF_SIGNED_CERT" }) });

  assert.deepEqual(classifyWeixinFetchError(dns), {
    type: "dns",
    description: "DNS resolution failed, check DNS configuration",
    code: "ENOTFOUND",
  });
  assert.equal(classifyWeixinFetchError(refused).type, "tcp");
  assert.equal(classifyWeixinFetchError(timeout).type, "timeout");
  assert.equal(classifyWeixinFetchError(tls).type, "tls");
});

test("redactWeixinUrl hides sensitive query values", () => {
  const redacted = redactWeixinUrl("https://example.test/upload?encrypted_query_param=secret&qrcode=qr-value&filekey=public-id");
  assert.doesNotMatch(redacted, /secret|qr-value|public-id/);
  assert.match(redacted, /%5Bredacted%5D/);
});

test("Weixin API reports classified fetch diagnostics without leaking URL credentials", async () => {
  const fetchImpl: FetchLike = async () => {
    throw new Error("fetch failed", {
      cause: Object.assign(new Error("getaddrinfo ENOTFOUND"), { code: "ENOTFOUND" }),
    });
  };
  const api = new WeixinApiClient({ baseUrl: "https://example.test", fetch: fetchImpl });

  await assert.rejects(
    api.getQrStatus({ qrcode: "private-qr" }),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /type=dns/);
      assert.match(error.message, /code=ENOTFOUND/);
      assert.doesNotMatch(error.message, /private-qr/);
      return true;
    },
  );
});
