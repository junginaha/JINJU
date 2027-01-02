import assert from "node:assert/strict";
import test from "node:test";
import { isQsapiensOwnerRequest, validQsapiensClaims } from "../lib/qsapiens-owner";

const now = Math.floor(Date.now() / 1000);
const good = {
  iss: "https://oidc.vercel.com/junginaha-1839s-projects",
  aud: "https://vercel.com/junginaha-1839s-projects",
  owner_id: "team_TtFO3SBqOHjT52hU4Un5OsZu",
  project_id: "prj_JEMa4EYUxBARXrpBQAhEY1pgxZbq",
  environment: "production",
  nbf: now - 5,
  exp: now + 3600,
};

test("accepts only the production deployment of the owner site", () => {
  assert.equal(validQsapiensClaims(good), true);
  for (const change of [
    { iss: "https://oidc.vercel.com/someone-else" }, { aud: "https://vercel.com/someone-else" },
    { owner_id: "team_x" }, { project_id: "prj_x" }, { environment: "preview" }, { exp: now - 1 }, { exp: undefined }, { nbf: now + 600 },
  ]) assert.equal(validQsapiensClaims({ ...good, ...change }), false);
});

test("checks the signature and the allowed admin paths", async () => {
  const pair = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"],
  ) as CryptoKeyPair;
  const jwk = { ...await crypto.subtle.exportKey("jwk", pair.publicKey), kid: "k1" };
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const body = `${part({ alg: "RS256", kid: "k1" })}.${part(good)}`;
  const signature = Buffer.from(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, new TextEncoder().encode(body))).toString("base64url");
  const ask = (path: string, token: string) => isQsapiensOwnerRequest(new Request(`https://xn--o55b9n.kr${path}`, { headers: { authorization: `Bearer ${token}` } }));
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => Response.json({ keys: [jwk] })) as typeof fetch;
  try {
    assert.equal(await ask("/api/admin/content", `${body}.${signature}`), true);
    assert.equal(await ask("/api/admin/setup", `${body}.${signature}`), false);
    assert.equal(await ask("/api/admin/content", `${part({ alg: "none", kid: "k1" })}.${part(good)}.${signature}`), false);
    const forged = `${part({ alg: "RS256", kid: "k1" })}.${part({ ...good, exp: now + 7200 })}`;
    assert.equal(await ask("/api/admin/content", `${forged}.${signature}`), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
