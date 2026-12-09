import { googleIsAuthoritative } from "@pharmachain/core";
import { createRemoteJWKSet, type JWTPayload, type JWTVerifyGetKey, jwtVerify } from "jose";
import { env } from "../env";

export type GoogleIdTokenResult =
  | { ok: true; email: string; name: string }
  | { ok: false; reason: "disabled" | "invalid" | "not_authoritative"; email?: string };

const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"];

// Made on first use and kept for the life of the instance: it caches Google's
// signing keys, so most verifications fetch nothing.
let googleKeys: JWTVerifyGetKey | undefined;
function googleSigningKeys(): JWTVerifyGetKey {
  googleKeys ??= createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));
  return googleKeys;
}

/**
 * Checks an ID token from Google Identity Services: Google's signature, issued
 * by Google to this deployment's client ID, unexpired, and naming an address
 * Google is authoritative for. Answers with a result rather than throwing, so
 * each caller picks its own HTTP status.
 */
export async function verifyGoogleIdToken(
  idToken: string,
  opts: { audience?: string; keys?: JWTVerifyGetKey } = {},
): Promise<GoogleIdTokenResult> {
  const audience = opts.audience ?? env.GOOGLE_CLIENT_ID;
  if (!audience) return { ok: false, reason: "disabled" };

  let payload: JWTPayload;
  try {
    ({ payload } = await jwtVerify(idToken, opts.keys ?? googleSigningKeys(), {
      issuer: GOOGLE_ISSUERS,
      audience,
    }));
  } catch {
    return { ok: false, reason: "invalid" };
  }

  if (typeof payload.email !== "string") return { ok: false, reason: "invalid" };
  const email = payload.email.toLowerCase();
  const authoritative = googleIsAuthoritative({
    email,
    email_verified: payload.email_verified === true,
    ...(typeof payload.hd === "string" ? { hd: payload.hd } : {}),
  });
  if (!authoritative) return { ok: false, reason: "not_authoritative", email };
  return { ok: true, email, name: typeof payload.name === "string" ? payload.name : "" };
}
