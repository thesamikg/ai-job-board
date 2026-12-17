import { timingSafeEqual } from "node:crypto";

export function requireSyncToken(env = process.env) {
  const token = String(env.JOB_SYNC_TOKEN || "");
  if (Buffer.byteLength(token, "utf8") < 32) {
    throw new Error("JOB_SYNC_TOKEN must contain at least 32 bytes.");
  }
  if (/replace-with|placeholder|change-?me/i.test(token)) {
    throw new Error("JOB_SYNC_TOKEN must be a generated secret, not an example placeholder.");
  }
  return token;
}

export function hasValidBearerToken(request, expectedToken) {
  const authorization = String(request?.headers?.get?.("authorization") || "");
  const providedToken = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  const provided = Buffer.from(providedToken, "utf8");
  const expected = Buffer.from(String(expectedToken || ""), "utf8");
  return provided.length === expected.length && provided.length > 0 && timingSafeEqual(provided, expected);
}
