// 운영자 통합 관리 화면(qsapiens.com/admin)이 보내는 요청을 확인한다.
// 비밀번호를 나눠 갖지 않고, Vercel이 그 사이트의 운영 배포에만 발급하는 2시간짜리 서명으로 확인한다.
// 글·신고 관리 세 주소에서만 받으며, 운영자 계정을 만드는 주소(setup) 등에서는 받지 않는다.
const ISSUER = "https://oidc.vercel.com/junginaha-1839s-projects";
const AUDIENCE = "https://vercel.com/junginaha-1839s-projects";
const OWNER_ID = "team_TtFO3SBqOHjT52hU4Un5OsZu";
const QSAPIENS_PROJECT = "prj_JEMa4EYUxBARXrpBQAhEY1pgxZbq";
const ALLOWED_PATHS = new Set(["/api/admin/posts", "/api/admin/content", "/api/admin/feedback"]);

type Claims = {
  iss?: string; aud?: string | string[]; exp?: number; nbf?: number;
  owner_id?: string; project_id?: string; environment?: string;
};
type Jwk = JsonWebKey & { kid?: string };

let keyCache: { expiresAt: number; keys: Jwk[] } | null = null;

export function validQsapiensClaims(claims: Claims, nowSeconds = Math.floor(Date.now() / 1000)) {
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  return claims.iss === ISSUER
    && audiences.includes(AUDIENCE)
    && claims.owner_id === OWNER_ID
    && claims.project_id === QSAPIENS_PROJECT
    && claims.environment === "production"
    && typeof claims.exp === "number" && claims.exp > nowSeconds
    && (claims.nbf === undefined || claims.nbf <= nowSeconds + 30);
}

async function signingKeys() {
  if (keyCache && keyCache.expiresAt > Date.now()) return keyCache.keys;
  const response = await fetch(`${ISSUER}/.well-known/jwks`, { signal: AbortSignal.timeout(5_000) });
  if (!response.ok) throw new Error("vercel_oidc_keys_unavailable");
  const result = await response.json() as { keys?: Jwk[] };
  if (!Array.isArray(result.keys) || !result.keys.length) throw new Error("vercel_oidc_keys_missing");
  keyCache = { keys: result.keys, expiresAt: Date.now() + 10 * 60_000 };
  return result.keys;
}

export async function isQsapiensOwnerRequest(request: Request) {
  const authorization = request.headers.get("authorization") || "";
  if (!authorization.startsWith("Bearer ") || !ALLOWED_PATHS.has(new URL(request.url).pathname)) return false;
  const parts = authorization.slice(7).split(".");
  if (parts.length !== 3) return false;
  try {
    const header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8")) as { alg?: string; kid?: string };
    const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as Claims;
    if (header.alg !== "RS256" || !header.kid || !validQsapiensClaims(claims)) return false;
    const jwk = (await signingKeys()).find((key) => key.kid === header.kid && key.kty === "RSA");
    if (!jwk) return false;
    const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    return await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5", key, Buffer.from(parts[2], "base64url"), new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
    );
  } catch {
    return false;
  }
}
