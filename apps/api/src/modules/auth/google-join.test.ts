import { describe, expect, test } from "bun:test";
import { googleJoinRefusal } from "./google-join";

const proven = new Date("2026-12-01T00:00:00Z");

describe("googleJoinRefusal", () => {
  test("no account", () => {
    expect(googleJoinRefusal(null)).toBe("NO_ACCOUNT");
  });

  test("an account that is not active counts as none", () => {
    expect(googleJoinRefusal({ status: "DEACTIVATED", emailVerifiedAt: proven })).toBe(
      "NO_ACCOUNT",
    );
  });

  test("an account registered with a password and never confirmed", () => {
    expect(googleJoinRefusal({ status: "ACTIVE", emailVerifiedAt: null })).toBe(
      "EMAIL_UNCONFIRMED",
    );
  });

  test("an account whose address was proven", () => {
    expect(googleJoinRefusal({ status: "ACTIVE", emailVerifiedAt: proven })).toBeNull();
  });
});
