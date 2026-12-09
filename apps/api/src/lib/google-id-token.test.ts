import { beforeAll, describe, expect, test } from "bun:test";
import { createLocalJWKSet, exportJWK, generateKeyPair, type JWTVerifyGetKey, SignJWT } from "jose";

// env.ts parses process.env on import; give it what it requires, and no client ID, so
// the module is imported the way an unconfigured deployment would load it.
process.env.DATABASE_URL ??= "postgresql://localhost:5432/pharmachain";
process.env.AUTH_SECRET ??= "test-secret-at-least-16-chars";
delete process.env.GOOGLE_CLIENT_ID;
const { verifyGoogleIdToken } = await import("./google-id-token");

const AUDIENCE = "1234-test.apps.googleusercontent.com";
type KeyPair = Awaited<ReturnType<typeof generateKeyPair>>;
let google: KeyPair;
let stranger: KeyPair;
let keys: JWTVerifyGetKey;

beforeAll(async () => {
  google = await generateKeyPair("RS256");
  stranger = await generateKeyPair("RS256");
  keys = createLocalJWKSet({
    keys: [{ ...(await exportJWK(google.publicKey)), kid: "google-1", alg: "RS256" }],
  });
});

function idToken(
  claims: Record<string, unknown>,
  overrides: { iss?: string; aud?: string; exp?: number; signer?: KeyPair } = {},
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ email_verified: true, name: "Jane Mutebi", ...claims })
    .setProtectedHeader({ alg: "RS256", kid: "google-1" })
    .setIssuer(overrides.iss ?? "https://accounts.google.com")
    .setAudience(overrides.aud ?? AUDIENCE)
    .setSubject("110169484474386276334")
    .setIssuedAt(now - 60)
    .setExpirationTime(overrides.exp ?? now + 3600)
    .sign((overrides.signer ?? google).privateKey);
}

const verify = (token: string) => verifyGoogleIdToken(token, { audience: AUDIENCE, keys });

describe("verifyGoogleIdToken", () => {
  test("accepts a Gmail address and lowercases it", async () => {
    expect(await verify(await idToken({ email: "Jane.Mutebi@Gmail.com" }))).toEqual({
      ok: true,
      email: "jane.mutebi@gmail.com",
      name: "Jane Mutebi",
    });
  });

  test("accepts a Workspace address (hd claim)", async () => {
    const token = await idToken({ email: "jane@kampalapharma.co.ug", hd: "kampalapharma.co.ug" });
    expect(await verify(token)).toEqual({
      ok: true,
      email: "jane@kampalapharma.co.ug",
      name: "Jane Mutebi",
    });
  });

  test("accepts Google's issuer without the scheme", async () => {
    const token = await idToken({ email: "jane@gmail.com" }, { iss: "accounts.google.com" });
    expect((await verify(token)).ok).toBe(true);
  });

  test("refuses a token issued to another client", async () => {
    const token = await idToken(
      { email: "jane@gmail.com" },
      { aud: "other.apps.googleusercontent.com" },
    );
    expect(await verify(token)).toEqual({ ok: false, reason: "invalid" });
  });

  test("refuses a token from another issuer", async () => {
    const token = await idToken({ email: "jane@gmail.com" }, { iss: "https://evil.example" });
    expect(await verify(token)).toEqual({ ok: false, reason: "invalid" });
  });

  test("refuses an expired token", async () => {
    const token = await idToken(
      { email: "jane@gmail.com" },
      { exp: Math.floor(Date.now() / 1000) - 60 },
    );
    expect(await verify(token)).toEqual({ ok: false, reason: "invalid" });
  });

  test("refuses a token signed by a key that is not Google's", async () => {
    const token = await idToken({ email: "jane@gmail.com" }, { signer: stranger });
    expect(await verify(token)).toEqual({ ok: false, reason: "invalid" });
  });

  test("refuses garbage", async () => {
    expect(await verify("not.a.jwt")).toEqual({ ok: false, reason: "invalid" });
  });

  test("refuses an address Google has not verified", async () => {
    const token = await idToken({ email: "jane@gmail.com", email_verified: false });
    expect(await verify(token)).toEqual({
      ok: false,
      reason: "not_authoritative",
      email: "jane@gmail.com",
    });
  });

  test("refuses an address on a domain Google does not run", async () => {
    const token = await idToken({ email: "Jane@Yahoo.com" });
    expect(await verify(token)).toEqual({
      ok: false,
      reason: "not_authoritative",
      email: "jane@yahoo.com",
    });
  });

  test("is off when no client ID is configured", async () => {
    const token = await idToken({ email: "jane@gmail.com" });
    expect(await verifyGoogleIdToken(token, { keys })).toEqual({ ok: false, reason: "disabled" });
  });
});
