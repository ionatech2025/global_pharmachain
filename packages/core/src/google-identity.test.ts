import { describe, expect, test } from "bun:test";
import { googleIsAuthoritative } from "./google-identity";

describe("Google is authoritative for an address", () => {
  test("a verified Gmail address", () => {
    expect(googleIsAuthoritative({ email: "jane@gmail.com", email_verified: true })).toBe(true);
    expect(googleIsAuthoritative({ email: "Jane@GMail.com", email_verified: true })).toBe(true);
  });

  test("a verified Workspace address", () => {
    expect(
      googleIsAuthoritative({
        email: "jane@kampalapharma.co.ug",
        email_verified: true,
        hd: "kampalapharma.co.ug",
      }),
    ).toBe(true);
  });

  test("not an unverified address, Gmail or Workspace", () => {
    expect(googleIsAuthoritative({ email: "jane@gmail.com", email_verified: false })).toBe(false);
    expect(googleIsAuthoritative({ email: "jane@gmail.com" })).toBe(false);
    expect(
      googleIsAuthoritative({ email: "jane@acme.com", email_verified: false, hd: "acme.com" }),
    ).toBe(false);
  });

  test("not a verified address on another provider's domain", () => {
    // A Google account made with a Yahoo address: Google checked it once, at sign-up.
    expect(googleIsAuthoritative({ email: "jane@yahoo.com", email_verified: true })).toBe(false);
    expect(googleIsAuthoritative({ email: "jane@gmail.com.evil.io", email_verified: true })).toBe(
      false,
    );
  });
});
